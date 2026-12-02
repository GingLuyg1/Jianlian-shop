import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { createBep20PaymentSession, getBep20ErrorMessage } from "@/lib/payments/bep20-chain-service";
import { createTrc20PaymentSession, getTrc20ErrorMessage } from "@/lib/payments/trc20-chain-service";
import { hasGuestOrderAccess } from "@/lib/security/guest-order-cookie";
import { checkRateLimit, getBusinessRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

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

  if (order.payment_method !== targetChain) {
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
    }

    const { data: updatedOrder, error: updOrderErr } = await service
      .from("orders")
      .update({
        payment_method: targetChain,
        updated_at: nowIso,
      })
      .eq("id", order.id)
      .eq("status", "pending_payment")
      .eq("payment_status", "unpaid")
      .select("id,payment_method")
      .maybeSingle();

    if (updOrderErr || !updatedOrder) {
      return NextResponse.json({ error: "订单支付网络更新失败，请刷新后重试" }, { status: 409 });
    }
  }

  try {
    const session =
      targetChain === "usdt_trc20"
        ? await createTrc20PaymentSession(orderNo, authData.user.id)
        : await createBep20PaymentSession(orderNo, authData.user.id);

    return NextResponse.json({
      ok: true,
      orderNo,
      paymentMethod: targetChain,
      session,
    });
  } catch (error) {
    const msg =
      targetChain === "usdt_trc20" ? getTrc20ErrorMessage(error) : getBep20ErrorMessage(error);
    const status =
      typeof (error as { status?: unknown })?.status === "number"
        ? Number((error as { status: number }).status)
        : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
