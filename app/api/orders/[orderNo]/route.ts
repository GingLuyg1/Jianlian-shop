import { NextResponse } from "next/server";
import { syncSharedSkuCodeInventory } from "@/lib/products/sku-summary";

import { getOrderErrorMessage, getUserOrderByNo } from "@/lib/orders/order-queries";
import { loadAuthorizedOrderReceiptSplits } from "@/lib/orders/receipt-split-server";
import { canUserCancelOrder } from "@/lib/orders/order-status";
import type { OrderRecord } from "@/lib/orders/order-types";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { hasGuestOrderAccess } from "@/lib/security/guest-order-cookie";
import { checkRateLimit, getUserRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getUserBep20UnderpaymentWalletCredit } from "@/lib/payments/bep20-underpayment-user";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    orderNo: string;
  }>;
};

function jsonError(message: string, status: number, code?: string) {
  return NextResponse.json({ error: message, ...(code ? { code } : {}) }, { status });
}

const BEP20_CANCEL_BLOCKING_STATUSES = new Set([
  "confirming",
  "verified",
  "completing",
  "manual_review",
  "underpaid",
  "payment_failed",
  "paid",
]);

const USDT_CHAIN_PAYMENT_METHODS = new Set(["usdt_bep20", "usdt_trc20"]);

async function assertBep20OrderCancelable(order: OrderRecord) {
  const paymentMethod = String(order.payment_method ?? "").toLowerCase();
  if (!USDT_CHAIN_PAYMENT_METHODS.has(paymentMethod)) {
    return { ok: true as const };
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return {
      ok: false as const,
      status: 503,
      code: "BEP20_CANCEL_CHECK_UNAVAILABLE",
      message: "无法确认链上支付状态，请稍后重试。",
    };
  }

  const { data: sessions, error: sessionError } = await service
    .from("chain_payment_sessions")
    .select("id,status,submitted_tx_hash,manual_review_decision")
    .eq("order_id", order.id)
    .in("payment_method", ["usdt_bep20", "usdt_trc20"])
    .order("created_at", { ascending: false })
    .limit(10);

  if (sessionError) {
    return {
      ok: false as const,
      status: 503,
      code: "BEP20_CANCEL_CHECK_FAILED",
      message: "无法确认链上支付状态，请稍后重试。",
    };
  }

  const blockingSession = (sessions ?? []).find((session) => {
    const status = String(session.status ?? "").trim();
    return BEP20_CANCEL_BLOCKING_STATUSES.has(status);
  });

  if (blockingSession) {
    return {
      ok: false as const,
      status: 409,
      code: "BEP20_PAYMENT_IN_PROGRESS",
      message: "该订单已有链上支付处理记录，暂不能取消。",
    };
  }

  const { data: claims, error: claimError } = await service
    .from("chain_transaction_claims")
    .select("id")
    .eq("order_id", order.id)
    .limit(1);

  if (claimError) {
    return {
      ok: false as const,
      status: 503,
      code: "BEP20_CANCEL_CHECK_FAILED",
      message: "无法确认链上支付状态，请稍后重试。",
    };
  }

  if ((claims ?? []).length > 0) {
    return {
      ok: false as const,
      status: 409,
      code: "BEP20_TRANSACTION_CLAIMED",
      message: "该订单已有链上交易记录，暂不能取消。",
    };
  }

  return { ok: true as const };
}

export async function GET(request: Request, context: RouteContext) {
  try {
    if (!hasSupabaseServerConfig()) {
      return jsonError("Supabase server configuration is missing.", 500);
    }

    const supabase = getSupabaseServerClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return jsonError("Please sign in first.", 401);
    }

    const requestedOrderNo = (await context.params).orderNo;
    const isGuest = isGuestAuthUser(user);
    if (isGuest && !hasGuestOrderAccess(request, user.id, requestedOrderNo)) {
      return jsonError("Order does not exist or you do not have permission to view it.", 404);
    }

    const orderReader = (isGuest ? getSupabaseServiceRoleClient() : null) ?? supabase;
    let order = await getUserOrderByNo(orderReader, user.id, requestedOrderNo);
    if (!order) {
      return jsonError("Order does not exist or you do not have permission to view it.", 404);
    }

    // Active fallback verification for SNPay when user returns to /payment or refreshes /account/orders
    if (
      order.payment_status === "unpaid"
      && order.status === "pending_payment"
      && process.env.SNPAY_RECONCILIATION_EXECUTE_ENABLED === "true"
    ) {
      try {
        const service = getSupabaseServiceRoleClient();
        if (service) {
          const { data: snpaySession } = await service
            .from("payment_sessions")
            .select("id")
            .eq("business_id", order.id)
            .eq("business_type", "order")
            .eq("provider", "snpay")
            .in("status", ["pending", "processing"])
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (snpaySession?.id) {
            const { reconcileSnpaySession } = await import("@/lib/payments/snpay-reconciliation-service");
            const rec = await reconcileSnpaySession({
              sessionId: String(snpaySession.id),
              execute: true,
              interactive: true,
            });
            if (rec.completed || rec.paid) {
              const refreshed = await getUserOrderByNo(orderReader, user.id, order.order_no);
              if (refreshed) order = refreshed;
            }
          }
        }
      } catch {
        // Best-effort active check; never break order loading
      }
    }

    const [walletCredit, splitFulfillments] = await Promise.all([
      getUserBep20UnderpaymentWalletCredit(order.id, user.id),
      loadAuthorizedOrderReceiptSplits([order]),
    ]);
    return NextResponse.json({
      order: {
        ...order,
        bep20_underpayment_wallet_credit: walletCredit,
        receipt_split_fulfillment: splitFulfillments.get(String(order.id)) ?? null,
      },
    });
  } catch (error) {
    console.error("[Orders] detail failed", error);
    return jsonError(getOrderErrorMessage(error, "Order details could not be loaded."), 500);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    if (!hasSupabaseServerConfig()) {
      return jsonError("Supabase server configuration is missing.", 500);
    }

    const supabase = getSupabaseServerClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return jsonError("Please sign in first.", 401);
    }

    const requestedOrderNo = (await context.params).orderNo;
    const isGuest = isGuestAuthUser(user);
    if (isGuest && !hasGuestOrderAccess(request, user.id, requestedOrderNo)) {
      return jsonError("Order does not exist or you do not have permission to view it.", 404);
    }

    const cancelLimit = checkRateLimit("order_create", getUserRateLimitKey(user.id, "order_cancel"));
    if (!cancelLimit.allowed) return cancelLimit.response!;

    const orderReader = (isGuest ? getSupabaseServiceRoleClient() : null) ?? supabase;
    const order = await getUserOrderByNo(orderReader, user.id, requestedOrderNo);
    if (!order) {
      return jsonError("Order does not exist or you do not have permission to view it.", 404);
    }

    const { data: allowCancelSetting } = await supabase.rpc("get_site_setting_boolean", {
      p_setting_key: "allow_user_cancel_pending_order",
      p_default: true,
    });

    if (allowCancelSetting === false) {
      return jsonError("User cancellation is currently disabled. Please contact support.", 400);
    }

    if (!canUserCancelOrder(order.status)) {
      return jsonError("This order status cannot be cancelled by the user.", 400, "ORDER_NOT_CANCELLABLE");
    }

    const bep20CancelGuard = await assertBep20OrderCancelable(order);
    if (!bep20CancelGuard.ok) {
      return jsonError(bep20CancelGuard.message, bep20CancelGuard.status, bep20CancelGuard.code);
    }

    const body = (await request.json().catch(() => null)) as { reason?: string | null } | null;
    const reason = String(body?.reason ?? "user_cancelled").trim().slice(0, 120) || "user_cancelled";

    const { data: cancelResult, error: cancelError } = await supabase.rpc("cancel_unpaid_order", {
      p_order_id: order.id,
      p_reason: reason,
    });

    if (cancelError) {
      return jsonError(getOrderErrorMessage(cancelError, "Order cancellation failed."), 400);
    }

    const result = cancelResult && typeof cancelResult === "object" ? (cancelResult as Record<string, unknown>) : {};
    if (result.ok === false) {
      const code = typeof result.code === "string" ? result.code : "ORDER_CANCEL_FAILED";
      const status = code === "ORDER_NOT_FOUND" ? 404 : 400;
      return jsonError(typeof result.message === "string" ? result.message : "Order cancellation failed.", status, code);
    }

    const serviceForSync = getSupabaseServiceRoleClient();
    if (serviceForSync && Array.isArray(order.order_items)) {
      const skuIds = order.order_items
        .map((item) => String(item.sku_id ?? "").trim())
        .filter(Boolean);
      if (skuIds.length > 0) {
        await syncSharedSkuCodeInventory(serviceForSync, skuIds);
      }
    }

    return NextResponse.json({ ok: true, result });
  } catch (error) {
    console.error("[Orders] cancel failed", error);
    return jsonError(getOrderErrorMessage(error, "Order cancellation failed."), 500);
  }
}
