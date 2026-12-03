import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { checkRateLimit, getBusinessRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { assertUserBusinessAllowed, isAccountRestrictionError } from "@/lib/users/account-guard";

export const dynamic = "force-dynamic";

type UsdtChainCode = "usdt_bep20" | "usdt_trc20";

function isUsdtChainCode(value: unknown): value is UsdtChainCode {
  return value === "usdt_bep20" || value === "usdt_trc20";
}

/**
 * Safely closes an unpaid, unmatched USDT recharge session so the client
 * can immediately create a fresh recharge on the target chain using the
 * canonical POST /api/recharges pipeline (preserving AML risk checks,
 * daily rate locking, and immutable payment_sessions pinning).
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ rechargeNo: string }> }
) {
  if (!hasSupabaseServerConfig()) {
    return NextResponse.json({ error: "Supabase 环境变量未配置" }, { status: 503 });
  }

  const supabase = getSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return NextResponse.json({ error: "请先登录后再操作" }, { status: 401 });
  }
  if (isGuestAuthUser(authData.user)) {
    return NextResponse.json({ error: "游客不支持账号充值操作" }, { status: 403 });
  }

  const { rechargeNo: rawNo } = await context.params;
  const rechargeNo = String(rawNo ?? "").trim();
  if (!rechargeNo) {
    return NextResponse.json({ error: "缺少充值单号" }, { status: 400 });
  }

  try {
    await assertUserBusinessAllowed(supabase, authData.user.id, "create_recharge");
  } catch (guardErr) {
    if (isAccountRestrictionError(guardErr)) {
      return NextResponse.json(
        { error: guardErr.message || "当前账号状态暂不支持切换充值网络", code: guardErr.code },
        { status: guardErr.status }
      );
    }
    return NextResponse.json({ error: "账户状态校验失败，请稍后重试", code: "ACCOUNT_CHECK_FAILED" }, { status: 500 });
  }

  const rateLimit = checkRateLimit(
    "payment_session_create",
    getBusinessRateLimitKey(authData.user.id, rechargeNo, "recharge_usdt_switch_chain")
  );
  if (!rateLimit.allowed) return rateLimit.response!;

  const body = (await request.json().catch(() => null)) as { targetChain?: unknown; chain?: unknown } | null;
  const targetChain = body?.targetChain ?? body?.chain;
  if (!isUsdtChainCode(targetChain)) {
    return NextResponse.json({ error: "仅支持在 USDT-BEP20 与 USDT-TRC20 之间切换网络" }, { status: 400 });
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "服务端充值切链权限未配置" }, { status: 503 });
  }

  const { data: recharge, error: recErr } = await service
    .from("account_recharges")
    .select(
      "id,recharge_no,user_id,channel,channel_code,status,amount,requested_amount,requested_cny_amount,expires_at,matched_at,match_method,paid_at"
    )
    .eq("recharge_no", rechargeNo)
    .eq("user_id", authData.user.id)
    .maybeSingle();

  if (recErr) {
    console.error("[RechargeSwitchChain] recharge lookup failed", {
      rechargeNo,
      code: recErr.code ?? null,
      message: recErr.message ?? "",
    });
    return NextResponse.json({ error: "充值单查询失败，请稍后重试" }, { status: 500 });
  }
  if (!recharge) {
    return NextResponse.json({ error: "充值单不存在或无权操作" }, { status: 404 });
  }

  const currentChain = String(recharge.channel_code ?? recharge.channel ?? "").trim();
  if (!isUsdtChainCode(currentChain)) {
    return NextResponse.json({ error: "仅 USDT 充值单支持切换链网络" }, { status: 409 });
  }
  if (currentChain === targetChain) {
    return NextResponse.json({
      ok: true,
      alreadyOnTarget: true,
      rechargeNo,
      targetChain,
    });
  }

  const statusLower = String(recharge.status ?? "").toLowerCase();
  if (!["pending", "waiting_payment"].includes(statusLower)) {
    return NextResponse.json({ error: "当前充值单状态不可切换网络" }, { status: 409 });
  }
  if (recharge.matched_at || recharge.paid_at) {
    return NextResponse.json({ error: "该充值单已匹配链上交易，不支持切换网络" }, { status: 409 });
  }
  if (recharge.expires_at && new Date(recharge.expires_at).getTime() <= Date.now()) {
    return NextResponse.json({ error: "充值单已超时，请重新发起充值" }, { status: 409 });
  }

  const since15mIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { count: recentExpiredUsdtCount } = await service
    .from("account_recharges")
    .select("id", { count: "exact", head: true })
    .eq("user_id", authData.user.id)
    .in("channel_code", ["usdt_bep20", "usdt_trc20"])
    .eq("status", "expired")
    .gte("created_at", since15mIso);
  if (Number(recentExpiredUsdtCount ?? 0) >= 5) {
    return NextResponse.json(
      { error: "15 分钟内切换充值网络次数已达上限，请直接完成当前充值或稍后再试" },
      { status: 429 }
    );
  }

  const { data: channelRow } = await service
    .from("payment_channels")
    .select("code,channel,enabled,configured")
    .or(`code.eq.${targetChain},channel.eq.${targetChain}`)
    .maybeSingle();

  if (!channelRow || !channelRow.enabled || !channelRow.configured) {
    return NextResponse.json(
      { error: `${targetChain === "usdt_trc20" ? "USDT-TRC20" : "USDT-BEP20"} 通道暂未开放，无法切换` },
      { status: 409 }
    );
  }

  // Verify no linked payment_session is already paid/confirming/manual_review
  const { data: linkedSessions } = await service
    .from("payment_sessions")
    .select("id,status,provider_transaction_id")
    .eq("business_id", recharge.id)
    .in("business_type", ["recharge", "account_recharge"]);

  const sessions = (linkedSessions ?? []) as Array<{
    id: string;
    status: string;
    provider_transaction_id: string | null;
  }>;
  const blockedSession = sessions.some(
    (s) =>
      Boolean(s.provider_transaction_id) ||
      ["paid", "confirming", "verified", "completing", "manual_review"].includes(String(s.status ?? "").toLowerCase())
  );
  if (blockedSession) {
    return NextResponse.json({ error: "该充值单已有链上核验记录，不支持切换网络" }, { status: 409 });
  }

  const nowIso = new Date().toISOString();
  const { error: closeRechargeErr } = await service
    .from("account_recharges")
    .update({
      status: "expired",
      updated_at: nowIso,
    })
    .eq("id", recharge.id)
    .in("status", ["pending", "waiting_payment"])
    .is("matched_at", null)
    .is("paid_at", null);

  if (closeRechargeErr) {
    console.error("[RechargeSwitchChain] failed to close old recharge", {
      rechargeNo,
      code: closeRechargeErr.code ?? null,
      message: closeRechargeErr.message ?? "",
    });
    return NextResponse.json({ error: "释放原充值单失败，请重试" }, { status: 500 });
  }

  if (sessions.length > 0) {
    const closeableIds = sessions
      .filter((s) => ["pending", "waiting_payment", "created"].includes(String(s.status ?? "").toLowerCase()))
      .map((s) => s.id);
    if (closeableIds.length > 0) {
      await service
        .from("payment_sessions")
        .update({
          status: "closed",
          last_error: `switched_to_${targetChain}`,
          updated_at: nowIso,
        })
        .in("id", closeableIds);
    }
  }

  const cnyAmount = Number(recharge.requested_cny_amount ?? recharge.requested_amount ?? recharge.amount ?? 0);
  return NextResponse.json({
    ok: true,
    closedRechargeNo: rechargeNo,
    targetChain,
    requestedCnyAmount: Number.isFinite(cnyAmount) && cnyAmount > 0 ? String(cnyAmount) : null,
    customerNote: "",
  });
}
