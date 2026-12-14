import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { insertRecharge } from "@/lib/payments/recharge-creation-service";
import { calculateExpectedUsdtAmount, parseRequestedCnyAmount } from "@/lib/payments/recharge-rate.mjs";
import { loadCurrentRechargeDailyRate } from "@/lib/payments/recharge-rate-service";
import { normalizeChannelRow, normalizeRechargeRow } from "@/lib/payments/recharge-utils";
import { checkRateLimit, getBusinessRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { assertUserBusinessAllowed, isAccountRestrictionError } from "@/lib/users/account-guard";

export const dynamic = "force-dynamic";

type UsdtChainCode = "usdt_bep20" | "usdt_trc20";

const RECHARGE_DETAIL_SELECT =
  "id,recharge_no,channel,channel_code,channel_name,currency,settlement_currency,network,amount,requested_amount,fee_amount,payable_amount,received_amount,credited_amount,payment_address,payment_token_contract,requested_cny_amount,expected_usdt_amount,actual_received_usdt,credited_cny_amount,locked_market_rate,locked_settlement_rate,rate_source,rate_effective_date,rate_locked_at,expires_at,matched_at,match_method,status,created_at,paid_at";

function isUsdtChainCode(value: unknown): value is UsdtChainCode {
  return value === "usdt_bep20" || value === "usdt_trc20";
}

function extractReservedFingerprintAmount(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = (value as Record<string, unknown>).expectedUsdtAmount;
  if (typeof raw === "string" && /^\d+\.\d{4}$/.test(raw)) return raw;
  return null;
}

/**
 * Seamlessly switches an unpaid, unmatched USDT recharge session to the target
 * chain in a single server-side round trip while strictly preserving the
 * original `expires_at` deadline (never resetting or extending the countdown).
 * The old recharge is closed ONLY after the new target-chain recharge succeeds.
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
      "id,recharge_no,user_id,user_email,channel,channel_code,status,amount,requested_amount,requested_cny_amount,locked_market_rate,locked_settlement_rate,rate_source,rate_effective_date,rate_effective_at,customer_note,created_at,expires_at,matched_at,match_method,paid_at"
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
  const originalExpiresAt = recharge.expires_at ? String(recharge.expires_at) : null;
  if (!originalExpiresAt || new Date(originalExpiresAt).getTime() <= Date.now()) {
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
  if (Number(recentExpiredUsdtCount ?? 0) >= 8) {
    return NextResponse.json(
      { error: "15 分钟内切换充值网络次数已达上限，请直接完成当前充值或稍后再试" },
      { status: 429 }
    );
  }

  const { data: channelRow } = await service
    .from("payment_channels")
    .select(
      "channel,code,enabled,configured,display_name,currency,network,min_amount,minimum_amount,fee_rate,provider,provider_name,public_config,sort_order"
    )
    .or(`code.eq.${targetChain},channel.eq.${targetChain}`)
    .maybeSingle();

  if (!channelRow || !channelRow.enabled || !channelRow.configured) {
    return NextResponse.json(
      { error: `${targetChain === "usdt_trc20" ? "USDT-TRC20" : "USDT-BEP20"} 通道暂未开放，无法切换` },
      { status: 409 }
    );
  }

  const normalizedChannel = normalizeChannelRow(channelRow as Record<string, unknown>);
  const paymentAddress = normalizedChannel?.manualPayment?.payment_address ?? "";
  if (!normalizedChannel || !paymentAddress) {
    return NextResponse.json(
      { error: `${targetChain === "usdt_trc20" ? "USDT-TRC20" : "USDT-BEP20"} 收款地址配置不完整` },
      { status: 503 }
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

  const rawCnyAmount = recharge.requested_cny_amount ?? recharge.requested_amount ?? recharge.amount ?? 0;
  const requestedCnyAmount = parseRequestedCnyAmount(String(rawCnyAmount));
  const cnyAmount = Number(requestedCnyAmount ?? rawCnyAmount);
  if (!requestedCnyAmount || !Number.isFinite(cnyAmount) || cnyAmount <= 0) {
    return NextResponse.json({ error: "原充值单金额无效，无法切换网络" }, { status: 409 });
  }

  // Reuse original locked rate snapshot when available so CNY/USDT pricing stays consistent across chains
  let marketRate = recharge.locked_market_rate ? String(recharge.locked_market_rate) : "";
  let settlementRate = recharge.locked_settlement_rate ? String(recharge.locked_settlement_rate) : "";
  let rateSource = recharge.rate_source ? String(recharge.rate_source) : "";
  let rateEffectiveDate = recharge.rate_effective_date ? String(recharge.rate_effective_date) : "";
  let rateEffectiveAt = recharge.rate_effective_at ? String(recharge.rate_effective_at) : new Date().toISOString();

  if (!settlementRate) {
    const rate = await loadCurrentRechargeDailyRate(service).catch(() => null);
    if (!rate) {
      return NextResponse.json({ error: "当日汇率暂不可用，请稍后重试" }, { status: 503 });
    }
    marketRate = String(rate.market_rate);
    settlementRate = String(rate.settlement_rate);
    rateSource = String(rate.source);
    rateEffectiveDate = String(rate.effective_date);
    rateEffectiveAt = String(rate.effective_at);
  }

  const theoreticalUsdtAmount = calculateExpectedUsdtAmount(requestedCnyAmount, settlementRate);
  if (!theoreticalUsdtAmount) {
    return NextResponse.json({ error: "目标链金额计算失败，请稍后重试" }, { status: 500 });
  }

  // 1. Reserve target chain fingerprint FIRST using the original expires_at (never extending countdown).
  const newRechargeId = randomUUID();
  const { data: reservation, error: reservationError } = await service.rpc(
    "reserve_account_recharge_usdt_fingerprint_v3",
    {
      p_recharge_id: newRechargeId,
      p_payment_address: paymentAddress,
      p_theoretical_usdt: theoreticalUsdtAmount,
      p_minimum_usdt: normalizedChannel.minimumAmount,
      p_maximum_usdt: 0,
      p_expires_at: originalExpiresAt,
    }
  );
  if (reservationError) {
    console.error("[RechargeSwitchChain] target fingerprint reservation failed", {
      rechargeNo,
      targetChain,
      message: reservationError.message ?? "",
    });
    return NextResponse.json({ error: "目标网络收款通道繁忙，请稍后重试" }, { status: 503 });
  }
  const expectedUsdtAmount = extractReservedFingerprintAmount(reservation);
  if (!expectedUsdtAmount) {
    return NextResponse.json({ error: "目标网络支付指纹暂不可用，请稍后重试" }, { status: 503 });
  }

  // 2. Insert new target-chain recharge keeping original created_at & expires_at intact.
  const customerNote = typeof recharge.customer_note === "string" ? recharge.customer_note : "";
  const originalCreatedAt = recharge.created_at ? String(recharge.created_at) : null;
  let newRechargeNo: string;
  try {
    newRechargeNo = await insertRecharge(service, {
      rechargeId: newRechargeId,
      createdAt: originalCreatedAt,
      expiresAt: originalExpiresAt,
      userId: authData.user.id,
      userEmail: (recharge.user_email as string | null) ?? authData.user.email ?? null,
      channel: normalizedChannel,
      amount: cnyAmount,
      fee: 0,
      payableAmount: cnyAmount,
      clientRequestId: `switch_${rechargeNo}_${targetChain}_${randomUUID().slice(0, 8)}`,
      customerNote,
      rateSnapshot: {
        requestedCnyAmount,
        expectedUsdtAmount,
        marketRate: marketRate || settlementRate,
        settlementRate,
        source: rateSource || "locked_switch",
        effectiveDate: rateEffectiveDate || new Date().toISOString().slice(0, 10),
        effectiveAt: rateEffectiveAt,
      },
    });
  } catch (insertError) {
    try {
      await service.rpc("release_orphan_account_recharge_usdt_fingerprint_v3", {
        p_recharge_id: newRechargeId,
      });
    } catch {
      // best-effort cleanup
    }
    console.error("[RechargeSwitchChain] failed to insert target recharge", {
      rechargeNo,
      targetChain,
      message: insertError instanceof Error ? insertError.message : String(insertError),
    });
    return NextResponse.json({ error: "创建新网络充值单失败，原充值单仍可继续使用" }, { status: 500 });
  }

  // 3. Close old recharge & sessions ONLY after the new recharge is persisted.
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
    console.error("[RechargeSwitchChain] warning: old recharge close error after switch", {
      rechargeNo,
      newRechargeNo,
      code: closeRechargeErr.code ?? null,
      message: closeRechargeErr.message ?? "",
    });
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

  // 4. Return the complete normalized new recharge so the client swaps seamlessly without reload flicker.
  const { data: newRow } = await service
    .from("account_recharges")
    .select(RECHARGE_DETAIL_SELECT)
    .eq("recharge_no", newRechargeNo)
    .eq("user_id", authData.user.id)
    .maybeSingle();

  return NextResponse.json({
    ok: true,
    closedRechargeNo: rechargeNo,
    newRechargeNo,
    targetChain,
    requestedCnyAmount,
    customerNote,
    expiresAt: originalExpiresAt,
    recharge: newRow ? normalizeRechargeRow(newRow as Record<string, unknown>) : null,
  });
}
