import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { createBep20PaymentSession, getBep20ErrorMessage } from "@/lib/payments/bep20-chain-service";
import { createTrc20PaymentSession, getTrc20ErrorMessage } from "@/lib/payments/trc20-chain-service";
import { hasGuestOrderAccess } from "@/lib/security/guest-order-cookie";
import { checkRateLimit, getBusinessRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { assertUserBusinessAllowed, isAccountRestrictionError } from "@/lib/users/account-guard";

export const dynamic = "force-dynamic";

type UsdtChainCode = "usdt_bep20" | "usdt_trc20";

function isUsdtChainCode(value: unknown): value is UsdtChainCode {
  return value === "usdt_bep20" || value === "usdt_trc20";
}

export async function POST(
  request: Request,
  context: { params: Promise<{ orderNo: string }> }
) {
  if (!hasSupabaseServerConfig()) {
    return NextResponse.json({ error: "Supabase 环境变量未配置" }, { status: 503 });
  }

  const supabase = getSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return NextResponse.json({ error: "请先登录后再操作" }, { status: 401 });
  }

  const { orderNo: rawOrderNo } = await context.params;
  const orderNo = String(rawOrderNo ?? "").trim();
  if (!orderNo) {
    return NextResponse.json({ error: "缺少订单编号" }, { status: 400 });
  }

  if (isGuestAuthUser(authData.user) && !hasGuestOrderAccess(request, authData.user.id, orderNo)) {
    return NextResponse.json({ error: "订单不存在或无权操作" }, { status: 404 });
  }

  try {
    await assertUserBusinessAllowed(supabase, authData.user.id, "create_payment");
  } catch (guardErr) {
    if (isAccountRestrictionError(guardErr)) {
      return NextResponse.json(
        { error: guardErr.message || "当前账号状态暂不支持切换支付网络", code: guardErr.code },
        { status: guardErr.status }
      );
    }
    return NextResponse.json({ error: "账户状态校验失败，请稍后重试", code: "ACCOUNT_CHECK_FAILED" }, { status: 500 });
  }

  const rateLimit = checkRateLimit(
    "payment_session_create",
    getBusinessRateLimitKey(authData.user.id, orderNo, "usdt_switch_chain")
  );
  if (!rateLimit.allowed) return rateLimit.response!;

  const body = (await request.json().catch(() => null)) as { targetChain?: unknown; chain?: unknown } | null;
  const targetChain = body?.targetChain ?? body?.chain;
  if (!isUsdtChainCode(targetChain)) {
    return NextResponse.json({ error: "仅支持在 USDT-BEP20 与 USDT-TRC20 之间切换网络" }, { status: 400 });
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "服务端支付切链权限未配置" }, { status: 503 });
  }

  const { data: order, error: orderErr } = await service
    .from("orders")
    .select("id,order_no,user_id,status,payment_status,payment_method,payment_expires_at")
    .eq("order_no", orderNo)
    .eq("user_id", authData.user.id)
    .maybeSingle();

  if (orderErr) {
    return NextResponse.json({ error: "订单查询失败，请稍后重试" }, { status: 500 });
  }
  if (!order) {
    return NextResponse.json({ error: "订单不存在或无权操作" }, { status: 404 });
  }
  if (order.status !== "pending_payment" || order.payment_status !== "unpaid") {
    return NextResponse.json({ error: "当前订单状态不可切换支付网络" }, { status: 409 });
  }
  if (!isUsdtChainCode(order.payment_method)) {
    return NextResponse.json({ error: "仅 USDT 订单支持在付款页切换链网络" }, { status: 409 });
  }
  if (order.payment_expires_at && new Date(order.payment_expires_at).getTime() <= Date.now()) {
    return NextResponse.json({ error: "订单支付已超时，请重新下单" }, { status: 409 });
  }

  // Verify target channel is enabled and configured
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

  // Check existing chain sessions: fail closed if any tx hash was submitted or non-waiting active status exists
  const { data: existingSessions, error: sessErr } = await service
    .from("chain_payment_sessions")
    .select("id,status,submitted_tx_hash,payment_method")
    .eq("order_id", order.id);

  if (sessErr) {
    return NextResponse.json({ error: "链上会话检查失败，请稍后重试" }, { status: 500 });
  }

  const sessions = (existingSessions ?? []) as Array<{
    id: string;
    status: string;
    submitted_tx_hash: string | null;
    payment_method: string;
  }>;

  if (sessions.length >= 6 && order.payment_method !== targetChain) {
    return NextResponse.json(
      { error: "该订单切换支付网络次数已达上限，请直接完成支付或重新下单" },
      { status: 429 }
    );
  }

  const hasSubmittedOrProcessing = sessions.some(
    (s) =>
      Boolean(s.submitted_tx_hash) ||
      ["submitted", "confirming", "verified", "completing", "paid", "underpaid", "overpaid", "manual_review"].includes(
        String(s.status ?? "")
      )
  );
  if (hasSubmittedOrProcessing) {
    return NextResponse.json(
      { error: "该订单已有链上交易或正在核验，不支持切换网络" },
      { status: 409 }
    );
  }

  const previousChain = order.payment_method as UsdtChainCode;
  let switchedOrderMethod = false;
  let expiredOldChainSessionIds: string[] = [];
  let closedOldPaymentSessionIds: string[] = [];

  if (previousChain !== targetChain) {
    const nowIso = new Date().toISOString();
    const waitingIds = sessions
      .filter((s) => s.status === "waiting_payment" && !s.submitted_tx_hash)
      .map((s) => s.id);

    if (waitingIds.length > 0) {
      const { error: expireErr } = await service
        .from("chain_payment_sessions")
        .update({
          status: "expired",
          failure_reason: `switched_to_${targetChain}`,
          updated_at: nowIso,
        })
        .in("id", waitingIds)
        .eq("status", "waiting_payment")
        .is("submitted_tx_hash", null);

      if (expireErr) {
        return NextResponse.json({ error: "释放原链上支付单失败，请重试" }, { status: 500 });
      }
      expiredOldChainSessionIds = waitingIds;
    }

    // Must close active payment_sessions for previousChain BEFORE creating the target session,
    // because payment_sessions_active_business_unique enforces at most one pending/processing
    // session per (business_type, business_id) across all channels.
    const { data: closedPsRows, error: closePsErr } = await service
      .from("payment_sessions")
      .update({
        status: "closed",
        closed_at: nowIso,
        last_error: `switched_to_${targetChain}`,
        updated_at: nowIso,
      })
      .eq("business_type", "order")
      .eq("business_id", order.id)
      .eq("channel_code", previousChain)
      .in("status", ["pending", "processing"])
      .select("id");

    if (closePsErr) {
      if (expiredOldChainSessionIds.length > 0) {
        await service
          .from("chain_payment_sessions")
          .update({ status: "waiting_payment", failure_reason: null, updated_at: new Date().toISOString() })
          .in("id", expiredOldChainSessionIds)
          .eq("status", "expired")
          .eq("failure_reason", `switched_to_${targetChain}`);
      }
      return NextResponse.json({ error: "释放原支付会话失败，请重试" }, { status: 500 });
    }
    closedOldPaymentSessionIds = (closedPsRows ?? [])
      .map((row: { id?: string }) => String(row.id ?? ""))
      .filter(Boolean);

    const { data: updatedOrder, error: updOrderErr } = await service
      .from("orders")
      .update({
        payment_method: targetChain,
        updated_at: nowIso,
      })
      .eq("id", order.id)
      .eq("status", "pending_payment")
      .eq("payment_status", "unpaid")
      .eq("payment_method", previousChain)
      .select("id,payment_method")
      .maybeSingle();

    if (updOrderErr || !updatedOrder) {
      const revertIso = new Date().toISOString();
      if (expiredOldChainSessionIds.length > 0) {
        await service
          .from("chain_payment_sessions")
          .update({ status: "waiting_payment", failure_reason: null, updated_at: revertIso })
          .in("id", expiredOldChainSessionIds)
          .eq("status", "expired")
          .eq("failure_reason", `switched_to_${targetChain}`);
      }
      if (closedOldPaymentSessionIds.length > 0) {
        await service
          .from("payment_sessions")
          .update({ status: "pending", closed_at: null, last_error: null, updated_at: revertIso })
          .in("id", closedOldPaymentSessionIds)
          .eq("status", "closed")
          .eq("last_error", `switched_to_${targetChain}`);
      }
      return NextResponse.json({ error: "订单支付网络更新失败，请刷新后重试" }, { status: 409 });
    }
    switchedOrderMethod = true;
  }

  try {
    const session =
      targetChain === "usdt_trc20"
        ? await createTrc20PaymentSession(orderNo, authData.user.id)
        : await createBep20PaymentSession(orderNo, authData.user.id);

    // Cancel legacy pending order_payments for the old chain ONLY after the target session succeeds.
    if (previousChain !== targetChain) {
      const cleanupIso = new Date().toISOString();
      await service
        .from("order_payments")
        .update({
          status: "cancelled",
          updated_at: cleanupIso,
        })
        .eq("order_id", order.id)
        .eq("payment_method", previousChain)
        .in("status", ["pending", "waiting_payment", "created"]);
    }

    // Never extend the original order payment deadline when switching chains.
    const orderExpiresMs = order.payment_expires_at ? Date.parse(String(order.payment_expires_at)) : Number.NaN;
    const sessionExpiresMs = session?.expiresAt ? Date.parse(String(session.expiresAt)) : Number.NaN;
    if (
      Number.isFinite(orderExpiresMs) &&
      Number.isFinite(sessionExpiresMs) &&
      sessionExpiresMs > orderExpiresMs
    ) {
      const clampedIso = new Date(orderExpiresMs).toISOString();
      await service
        .from("chain_payment_sessions")
        .update({ expires_at: clampedIso, updated_at: new Date().toISOString() })
        .eq("order_id", order.id)
        .eq("payment_method", targetChain)
        .eq("status", "waiting_payment");
      await service
        .from("payment_sessions")
        .update({ expires_at: clampedIso, updated_at: new Date().toISOString() })
        .eq("business_type", "order")
        .eq("business_id", order.id)
        .eq("channel_code", targetChain)
        .in("status", ["pending", "waiting_payment", "created"]);
      session.expiresAt = clampedIso;
    }

    return NextResponse.json({
      ok: true,
      orderNo,
      paymentMethod: targetChain,
      session,
    });
  } catch (error) {
    console.error("[Orders switch-usdt-chain] failed:", {
      orderNo,
      previousChain,
      targetChain,
      error: error instanceof Error ? error.message : String(error),
    });
    // Compensate on target-chain creation failure (e.g. 503 amount slot exhausted) so the order stays usable on previousChain.
    if (switchedOrderMethod) {
      const rollbackIso = new Date().toISOString();
      await service
        .from("orders")
        .update({ payment_method: previousChain, updated_at: rollbackIso })
        .eq("id", order.id)
        .eq("status", "pending_payment")
        .eq("payment_status", "unpaid")
        .eq("payment_method", targetChain);
      if (expiredOldChainSessionIds.length > 0) {
        await service
          .from("chain_payment_sessions")
          .update({ status: "waiting_payment", failure_reason: null, updated_at: rollbackIso })
          .in("id", expiredOldChainSessionIds)
          .eq("status", "expired")
          .eq("failure_reason", `switched_to_${targetChain}`);
      }
      if (closedOldPaymentSessionIds.length > 0) {
        await service
          .from("payment_sessions")
          .update({ status: "pending", closed_at: null, last_error: null, updated_at: rollbackIso })
          .in("id", closedOldPaymentSessionIds)
          .eq("status", "closed")
          .eq("last_error", `switched_to_${targetChain}`);
      }
    }
    const msg =
      targetChain === "usdt_trc20" ? getTrc20ErrorMessage(error) : getBep20ErrorMessage(error);
    const status =
      typeof (error as { status?: unknown })?.status === "number"
        ? Number((error as { status: number }).status)
        : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
