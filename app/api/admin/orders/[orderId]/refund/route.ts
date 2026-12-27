import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { invalidateDashboardSummaryCache } from "@/lib/admin/dashboard-summary-cache";
import { invalidateServerCache } from "@/lib/cache/server-memory-cache";
import { closeUndeliveredRecordsForRefundedOrder } from "@/lib/orders/refund-closure";
import { computeOrderRefundableProductCap, isValueAddedServiceSchemaMissing } from "@/lib/addons/value-added-service";
import { notifyTelegramRefund } from "@/lib/notifications/telegram";
import {
  querySnpayRefund,
  refundSnpayPayment,
  SnpayProviderError,
} from "@/lib/payments/providers/snpay";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { dispatchAgentWebhookForOrder } from "@/lib/v1/agent-webhook-service";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ orderId: string }>;
};

function mapDirectRefundError(rawMessage: string): { message: string; status: number } {
  const msg = rawMessage || "";
  if (msg.includes("REFUND_ADMIN_PERMISSION_DENIED")) return { message: "无退款操作权限。", status: 403 };
  if (msg.includes("REFUND_REASON_REQUIRED")) return { message: "请填写退款原因。", status: 400 };
  if (msg.includes("REFUND_ORDER_NOT_FOUND")) return { message: "订单不存在。", status: 404 };
  if (msg.includes("REFUND_ORDER_NOT_PAID")) return { message: "仅已支付订单可发起退款。", status: 400 };
  if (msg.includes("REFUND_ORDER_NO_USER_ACCOUNT")) return { message: "该订单未关联用户账户，无法退回账户余额。", status: 400 };
  if (msg.includes("REFUND_GUEST_USER_NOT_ALLOWED")) {
    return { message: "游客账号订单不支持退回站内余额，请核查后登记外部原路退款。", status: 400 };
  }
  if (msg.includes("REFUND_REQUEST_ID_CONFLICT")) {
    return { message: "该退款请求幂等号已被其他订单占用，请刷新页面后重试。", status: 409 };
  }
  if (msg.includes("REFUND_ORDER_ALREADY_REFUNDED")) return { message: "该订单已全额退款，不可重复退款。", status: 409 };
  if (msg.includes("REFUND_AMOUNT_EXCEEDS_REFUNDABLE")) {
    return { message: "退款金额超出商品当前可退上限（增值服务费不参与退款）。", status: 400 };
  }
  if (msg.includes("REFUND_USER_PROFILE_NOT_FOUND")) return { message: "未找到订单对应的客户账户资料。", status: 404 };
  if (msg.includes("super_admin_direct_order_refund") || msg.includes("could not find the function")) {
    return { message: "订单退款数据库函数尚未初始化，请先在 Supabase SQL Editor 执行最新 Migration。", status: 503 };
  }
  return { message: "订单退款执行失败，请稍后重试。", status: 500 };
}

const EXTERNAL_CHANNEL_LABELS: Record<string, string> = {
  alipay: "支付宝原路退回",
  wechat: "微信原路退回",
  usdt: "USDT 原路退回",
  other: "外部渠道原路退回",
};

const SNPAY_PRE_SEND_DEFINITIVE_FAILURE_CODES = new Set([
  "SNPAY_NOT_CONFIGURED",
  "SNPAY_KEY_FILE_UNREADABLE",
  "SNPAY_CONFIGURATION_INVALID",
  "SNPAY_URL_INVALID",
  "SNPAY_MERCHANT_ID_MISSING",
  "SNPAY_PRIVATE_KEY_MISSING",
  "SNPAY_PLATFORM_KEY_MISSING",
  "SNPAY_API_BASE_MISSING",
  "SNPAY_API_BASE_INVALID",
  "SNPAY_FETCH_UNAVAILABLE",
  "SNPAY_SIGNING_FAILED",
  "SNPAY_REFUND_ORDER_MISSING",
  "SNPAY_OUT_REFUND_NO_INVALID",
  "SNPAY_AMOUNT_INVALID",
]);

function isDefinitiveSnpayRefundFailure(error: unknown): boolean {
  if (!(error instanceof SnpayProviderError)) return false;
  if (SNPAY_PRE_SEND_DEFINITIVE_FAILURE_CODES.has(error.code)) {
    return true;
  }
  return error.code === "SNPAY_API_REJECTED" && error.providerErrorResponseSignatureVerified === true;
}

async function hasOrderDeliveredAnyItem(
  client: NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>>,
  orderId: string
): Promise<boolean> {
  try {
    const [delivRes, itemRes] = await Promise.all([
      client
        .from("order_deliveries")
        .select("id")
        .eq("order_id", orderId)
        .eq("delivery_status", "delivered")
        .limit(1),
      client
        .from("order_items")
        .select("id")
        .eq("order_id", orderId)
        .eq("delivery_status", "delivered")
        .limit(1),
    ]);
    if (Array.isArray(delivRes.data) && delivRes.data.length > 0) return true;
    if (Array.isArray(itemRes.data) && itemRes.data.length > 0) return true;
    return false;
  } catch {
    // Fail conservative: assume delivered when query fails so addon_amount is not over-refunded.
    return true;
  }
}

function isMissingFinalizeRefundRpcError(err: { code?: string; message?: string } | null | undefined): boolean {
  const code = String(err?.code ?? "");
  const msg = String(err?.message ?? "").toLowerCase();
  return code === "42883" || code === "PGRST202" || msg.includes("could not find the function");
}

async function applyOrderRefundWithCas(
  serviceClient: NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>>,
  orderId: string,
  refundAmount: number,
  completedIso: string,
  hasAnyDelivered = true
): Promise<
  | {
      ok: true;
      newRefunded: number;
      fullyRefunded: boolean;
      nextOrderStatus: string;
      nextPaymentStatus: "refunded" | "partially_refunded";
      nextRefundStatus: "full" | "partial";
    }
  | { ok: false; error: string }
> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { data: freshOrder, error: readErr } = await serviceClient
      .from("orders")
      .select("id,status,payment_status,total_amount,addon_amount,refunded_amount,refund_status")
      .eq("id", orderId)
      .maybeSingle();

    if (readErr || !freshOrder) {
      return { ok: false, error: readErr?.message ?? "ORDER_NOT_FOUND" };
    }

    const freshCap = computeOrderRefundableProductCap(freshOrder as Record<string, unknown>, { hasAnyDelivered });
    const currentRefunded = Number(freshOrder.refunded_amount ?? 0);
    if (
      String(freshOrder.status ?? "").trim().toLowerCase() === "refunded" ||
      String(freshOrder.payment_status ?? "").trim().toLowerCase() === "refunded" ||
      String(freshOrder.refund_status ?? "").trim().toLowerCase() === "full"
    ) {
      return { ok: false, error: "REFUND_ORDER_ALREADY_REFUNDED" };
    }
    const newRefunded = Number((currentRefunded + refundAmount).toFixed(2));
    if (newRefunded > freshCap.productCap + 0.0001) {
      return { ok: false, error: "REFUND_AMOUNT_EXCEEDS_REFUNDABLE" };
    }
    const fullyRefunded = newRefunded >= freshCap.productCap - 0.0001;
    const nextOrderStatus = fullyRefunded ? "refunded" : String(freshOrder.status ?? "processing");
    const nextPaymentStatus: "refunded" | "partially_refunded" = fullyRefunded ? "refunded" : "partially_refunded";
    const nextRefundStatus: "full" | "partial" = fullyRefunded ? "full" : "partial";

    const { data: updatedRows, error: updateErr } = await serviceClient
      .from("orders")
      .update({
        refunded_amount: newRefunded,
        refund_status: nextRefundStatus,
        status: nextOrderStatus,
        payment_status: nextPaymentStatus,
        updated_at: completedIso,
      })
      .eq("id", orderId)
      .eq("refunded_amount", freshOrder.refunded_amount ?? 0)
      .select("id");

    if (updateErr) {
      return { ok: false, error: updateErr.message };
    }
    if (Array.isArray(updatedRows) && updatedRows.length === 1) {
      return {
        ok: true,
        newRefunded,
        fullyRefunded,
        nextOrderStatus,
        nextPaymentStatus,
        nextRefundStatus,
      };
    }
  }
  return { ok: false, error: "ORDER_REFUND_CAS_CONFLICT" };
}

function resolveExternalChannel(rawChannel: unknown, paymentMethod: string | null | undefined): "alipay" | "wechat" | "usdt" | "other" {
  const explicit = String(rawChannel ?? "").trim().toLowerCase();
  if (explicit === "alipay" || explicit === "wechat" || explicit === "usdt" || explicit === "other") {
    return explicit;
  }
  const pm = String(paymentMethod ?? "").trim().toLowerCase();
  if (pm.startsWith("alipay")) return "alipay";
  if (pm.startsWith("wechat")) return "wechat";
  if (pm.startsWith("usdt")) return "usdt";
  return "other";
}

function formatActiveRefundBlockError(activeRow: Record<string, unknown>, targetMethod: "balance" | "external"): string {
  const refundNo = String(activeRow.refund_no ?? "").trim() || "处理中退款单";
  const providerStatus = String(activeRow.provider_status ?? "").trim();
  const reviewNote = typeof activeRow.review_note === "string" ? activeRow.review_note.trim() : "";
  if (providerStatus === "balance_credited_ledger_pending") {
    return `该订单已有余额已入账待核补流水的退款单 ${refundNo}，严禁重复${targetMethod === "balance" ? "退回余额" : "登记退款"}，请先核查财务流水。`;
  }
  if (providerStatus === "snpay_uncertain_query_required" || providerStatus.startsWith("snpay_")) {
    const detail = reviewNote ? `（原因：${reviewNote.slice(0, 120)}）` : "";
    return `该订单已有处理中/未确认的德云付退款单 ${refundNo}${detail}，为防重复退款已阻止继续${targetMethod === "balance" ? "退回余额" : "补录原路退回"}；请先核实德云付商户后台或点击「德云付一键原路退回」触发原单反查收敛状态。`;
  }
  return `该订单已有处理中的退款单 ${refundNo}，为防重复退款已阻止继续${targetMethod === "balance" ? "退回余额" : "补录退款"}，请先核实原退款单状态。`;
}

type ActiveInFlightCheckResult =
  | { ok: true; active: Record<string, unknown> | null }
  | { ok: false; error: string };

async function findActiveInFlightRefundForOrder(
  reader: ReturnType<typeof getSupabaseServiceRoleClient> | { from: (table: string) => any } | null,
  orderId: string
): Promise<ActiveInFlightCheckResult> {
  if (!reader) {
    return { ok: false, error: "ACTIVE_REFUND_READER_UNAVAILABLE" };
  }
  try {
    const { data, error } = await reader
      .from("refund_requests")
      .select("id,refund_no,status,refund_method,provider_status,reason_code,review_note,approved_amount,requested_amount")
      .eq("order_id", orderId)
      .in("status", ["requested", "reviewing", "approved", "processing"])
      .limit(1);
    if (error) {
      return { ok: false, error: String(error.message || error.code || "ACTIVE_REFUND_QUERY_ERROR") };
    }
    return {
      ok: true,
      active: Array.isArray(data) && data.length > 0 ? (data[0] as Record<string, unknown>) : null,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function POST(request: Request, context: RouteContext) {
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) return admin.response;

  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "order_direct_refund"));
  if (!limit.allowed) return limit.response!;

  const { orderId } = await context.params;
  if (!orderId || !/^[0-9a-f-]{36}$/i.test(orderId)) {
    return NextResponse.json({ error: "无效的订单 ID。" }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as {
    amount?: number | string | null;
    reason?: string;
    requestId?: string;
    refundMethod?: "balance" | "external" | "snpay_api";
    externalChannel?: "alipay" | "wechat" | "usdt" | "other";
    providerRefundId?: string;
  } | null;

  const refundMethod: "balance" | "external" | "snpay_api" =
    body?.refundMethod === "snpay_api"
      ? "snpay_api"
      : body?.refundMethod === "external"
        ? "external"
        : "balance";

  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  if (!reason) {
    return NextResponse.json({ error: "请填写退款原因。" }, { status: 400 });
  }

  const providerRefundId =
    typeof body?.providerRefundId === "string" && body.providerRefundId.trim().length > 0
      ? body.providerRefundId.trim().slice(0, 120)
      : null;

  let parsedAmount: number | null = null;
  if (body?.amount !== undefined && body?.amount !== null && String(body.amount).trim() !== "") {
    const n = Number(body.amount);
    if (!Number.isFinite(n) || n <= 0) {
      return NextResponse.json({ error: "退款金额必须是大于 0 的有效数字。" }, { status: 400 });
    }
    parsedAmount = Number(n.toFixed(2));
  }

  const requestId =
    typeof body?.requestId === "string" && body.requestId.trim().length > 0
      ? body.requestId.trim().slice(0, 80)
      : `ADMIN-RF-${orderId}-${crypto.randomUUID().slice(0, 8)}`;

  try {
    const serviceClient = getSupabaseServiceRoleClient();
    const reader = serviceClient ?? admin.supabase;
    const { data: orderCapRow, error: orderCapErr } = await reader
      .from("orders")
      .select("id,order_no,user_id,status,payment_status,payment_method,currency,total_amount,addon_amount,refunded_amount,refund_status")
      .eq("id", orderId)
      .maybeSingle();

    let hasAnyDelivered = true;
    if (!orderCapErr && orderCapRow) {
      hasAnyDelivered = await hasOrderDeliveredAnyItem(reader, orderId);
      const cap = computeOrderRefundableProductCap(orderCapRow as Record<string, unknown>, { hasAnyDelivered });
      if (parsedAmount !== null && parsedAmount > cap.remainingRefundable) {
        const message =
          cap.excludedAddonAmount > 0
            ? `退款金额 ¥${parsedAmount.toFixed(2)} 超出商品可退上限 ¥${cap.remainingRefundable.toFixed(2)}（已自动扣除不可退增值服务费 ¥${cap.excludedAddonAmount.toFixed(2)}）。`
            : `退款金额 ¥${parsedAmount.toFixed(2)} 超出当前可退上限 ¥${cap.remainingRefundable.toFixed(2)}。`;
        return NextResponse.json({ error: message, code: "REFUND_AMOUNT_EXCEEDS_PRODUCT_CAP" }, { status: 400 });
      }
    } else if (orderCapErr && !isValueAddedServiceSchemaMissing(orderCapErr)) {
      console.warn("[Admin Direct Refund] order cap precheck skipped", orderCapErr);
    }

    if (refundMethod === "snpay_api") {
      if (!serviceClient) {
        return NextResponse.json({ error: "服务端权限未配置，无法发起德云付原路退款。" }, { status: 503 });
      }
      if (!orderCapRow) {
        return NextResponse.json({ error: "订单不存在。" }, { status: 404 });
      }
      const orderRow = orderCapRow as Record<string, unknown>;
      const paymentStatus = String(orderRow.payment_status ?? "").trim().toLowerCase();
      const orderStatus = String(orderRow.status ?? "").trim().toLowerCase();
      if (!["paid", "partially_refunded"].includes(paymentStatus) || orderStatus === "refunded") {
        return NextResponse.json({ error: "仅已支付且未全额退款的订单可发起德云付原路退款。" }, { status: 400 });
      }
      const orderUserId = typeof orderRow.user_id === "string" && orderRow.user_id.trim() ? orderRow.user_id.trim() : null;
      const cap = computeOrderRefundableProductCap(orderRow, { hasAnyDelivered });
      if (cap.remainingRefundable <= 0) {
        return NextResponse.json({ error: "该订单商品金额已全额退完，不可重复退款。" }, { status: 409 });
      }
      const refundAmount = Number((parsedAmount ?? cap.remainingRefundable).toFixed(2));
      if (refundAmount <= 0 || refundAmount > cap.remainingRefundable + 0.0001) {
        return NextResponse.json({ error: `退款金额超出当前可退上限 ¥${cap.remainingRefundable.toFixed(2)}。` }, { status: 400 });
      }

      // Idempotency check (supports legacy guest orders with user_id = null via order_id + client_request_id)
      const existingRefundQuery = serviceClient
        .from("refund_requests")
        .select("id,refund_no,approved_amount,status,provider_refund_id,provider_status")
        .eq("client_request_id", requestId);
      const { data: existingRefund } = await (orderUserId
        ? existingRefundQuery.eq("user_id", orderUserId)
        : existingRefundQuery.eq("order_id", orderId).is("user_id", null)
      ).maybeSingle();
      if (existingRefund && existingRefund.status === "succeeded") {
        return NextResponse.json({
          ok: true,
          result: {
            ok: true,
            idempotent: true,
            refund_no: existingRefund.refund_no,
            order_no: orderRow.order_no,
            refund_amount: Number(existingRefund.approved_amount ?? refundAmount),
            refund_method: "snpay_api",
            provider_refund_id: existingRefund.provider_refund_id,
          },
        });
      }

      // Verify pinned SNPAY paid payment_session for this order
      const { data: snpaySessions, error: snpaySessionErr } = await serviceClient
        .from("payment_sessions")
        .select("id,session_no,provider,channel_code,status,provider_order_no,provider_transaction_id,payable_amount,currency")
        .eq("business_type", "order")
        .eq("business_id", orderId)
        .eq("provider", "snpay")
        .eq("status", "paid")
        .order("paid_at", { ascending: false })
        .limit(1);

      if (snpaySessionErr || !snpaySessions || snpaySessions.length === 0) {
        return NextResponse.json(
          { error: "未找到该订单对应的德云付（SNPAY）已支付会话，无法发起德云付原路退款。" },
          { status: 400 }
        );
      }
      const snpaySession = snpaySessions[0] as Record<string, unknown>;
      const tradeNo =
        typeof snpaySession.provider_order_no === "string" && snpaySession.provider_order_no.trim()
          ? snpaySession.provider_order_no.trim()
          : typeof snpaySession.provider_transaction_id === "string" && snpaySession.provider_transaction_id.trim()
            ? snpaySession.provider_transaction_id.trim()
            : null;
      const outTradeNo =
        typeof snpaySession.session_no === "string" && snpaySession.session_no.trim()
          ? snpaySession.session_no.trim()
          : null;
      if (!tradeNo && !outTradeNo) {
        return NextResponse.json({ error: "该德云付支付会话缺少平台订单号与商户会话号，无法发起原路退款。" }, { status: 400 });
      }
      const sessionPayable = Number(snpaySession.payable_amount ?? 0);
      if (sessionPayable > 0 && refundAmount > sessionPayable + 0.0001) {
        return NextResponse.json(
          { error: `退款金额 ¥${refundAmount.toFixed(2)} 超出德云付实收金额 ¥${sessionPayable.toFixed(2)}。` },
          { status: 400 }
        );
      }

      const externalChannel = resolveExternalChannel(
        body?.externalChannel,
        String(snpaySession.channel_code ?? orderRow.payment_method ?? "")
      );
      const channelLabel = EXTERNAL_CHANNEL_LABELS[externalChannel] ?? "德云付原路退回";
      const currency = String(orderRow.currency ?? "CNY");

      // Helper: finalize an already-confirmed SNPAY refund atomically with CAS on orders.refunded_amount
      const finalizeConfirmedSnpayRefund = async (input: {
        refundRecordId: string;
        refundNo: string;
        confirmedAmount: number;
        confirmedProviderRefundId: string;
        reduceMoney: number | null;
        reconciledViaQuery: boolean;
      }) => {
        const completedIso = new Date().toISOString();
        const providerStatusText = `external_${externalChannel}_refunded`;
        const reviewNoteText = `德云付 API ${channelLabel}成功（平台退款单号：${input.confirmedProviderRefundId}${input.reconciledViaQuery ? "，经反查确认" : ""}）：${reason}`.slice(0, 500);

        // Prefer single-transaction atomic RPC so refund_requests + orders + inventory release cannot diverge.
        const atomicRpc = await serviceClient.rpc("finalize_order_refund_atomic", {
          p_refund_request_id: input.refundRecordId,
          p_order_id: orderId,
          p_confirmed_amount: input.confirmedAmount,
          p_provider_refund_id: input.confirmedProviderRefundId,
          p_provider_status: providerStatusText,
          p_full_refund: false,
          p_note: reviewNoteText,
        });

        if (!atomicRpc.error && atomicRpc.data && typeof atomicRpc.data === "object") {
          const rpcData = atomicRpc.data as Record<string, unknown>;
          const isFull = Boolean(rpcData.full_refund);
          const totalRefundedVal = Number(rpcData.refunded_amount ?? input.confirmedAmount);
          const nextStatus = isFull ? "refunded" : String(orderRow.status ?? "processing");
          const nextPaymentStatus = isFull ? "refunded" : "partially_refunded";

          if (!Boolean(rpcData.idempotent)) {
            if (isFull) {
              await closeUndeliveredRecordsForRefundedOrder(serviceClient, {
                orderId,
                operatorId: admin.user.id,
                fromStatus: String(orderRow.status ?? ""),
                reason: reviewNoteText,
              });
            }

            try {
              await serviceClient.from("refund_status_logs").insert({
                refund_id: input.refundRecordId,
                order_id: orderId,
                from_status: "processing",
                to_status: "succeeded",
                operator_id: admin.user.id,
                operator_type: "admin",
                note: reviewNoteText,
              });
            } catch {
              // Best-effort status log
            }

            try {
              await serviceClient.rpc("sync_referral_commission_for_order", {
                p_order_id: orderId,
              });
            } catch {
              // Best-effort commission sync
            }

            invalidateDashboardSummaryCache();
            invalidateServerCache("admin_badges");

            void notifyTelegramRefund(
              {
                refundNo: input.refundNo,
                orderNo: String(orderRow.order_no ?? orderId),
                actionLabel: isFull
                  ? `德云付直连${channelLabel}（全额）`
                  : `德云付直连${channelLabel}（部分）`,
                amount: input.confirmedAmount,
                currency: String(orderRow.currency ?? "CNY"),
                refundMethod: "external",
                reason: `${reason}（德云付退款单号：${input.confirmedProviderRefundId}）`,
                operatorEmail: admin.user.email ?? null,
              },
              serviceClient
            ).catch(() => undefined);
          }

          await writeAdminAuditLog({
            request,
            admin: { id: admin.user.id, email: admin.user.email },
            action: "order_snpay_api_refund",
            module: "orders",
            targetType: "order",
            targetId: orderId,
            targetLabel: String(orderRow.order_no ?? orderId),
            result: "success",
            afterSummary: {
              refund_no: input.refundNo,
              provider_refund_id: input.confirmedProviderRefundId,
              refund_amount: input.confirmedAmount,
              total_refunded: totalRefundedVal,
              full_refund: isFull,
              atomic_rpc: true,
              reconciled_via_query: input.reconciledViaQuery,
            },
          });

          return NextResponse.json({
            ok: true,
            result: {
              ok: true,
              idempotent: Boolean(rpcData.idempotent),
              reconciled_via_query: input.reconciledViaQuery,
              refund_no: input.refundNo,
              order_no: String(orderRow.order_no ?? orderId),
              refund_amount: input.confirmedAmount,
              total_refunded: totalRefundedVal,
              refund_method: "snpay_api",
              provider_refund_id: input.confirmedProviderRefundId,
              order_status: nextStatus,
              payment_status: nextPaymentStatus,
              full_refund: isFull,
            },
          });
        }

        if (atomicRpc.error && !isMissingFinalizeRefundRpcError(atomicRpc.error)) {
          console.error("[Admin SNPAY Refund] finalize_order_refund_atomic failed", {
            orderId,
            refundId: input.refundRecordId,
            message: atomicRpc.error.message,
          });
          // Fail closed: NEVER fall back to non-atomic updates when the atomic RPC explicitly rejected the request.
          return NextResponse.json(
            {
              error: `原子退款落账被拒绝（退款单号 ${input.refundNo}）：${atomicRpc.error.message}。请刷新订单核对状态，切勿重复退款。`,
              code: "ATOMIC_REFUND_FINALIZE_REJECTED",
              refundNo: input.refundNo,
              providerRefundId: input.confirmedProviderRefundId,
            },
            { status: 409 }
          );
        }

        const { data: finalizedRows, error: refundFinalizeErr } = await serviceClient
          .from("refund_requests")
          .update({
            status: "succeeded",
            provider_refund_id: input.confirmedProviderRefundId,
            provider_status: providerStatusText,
            completed_at: completedIso,
            review_note: reviewNoteText,
          })
          .eq("id", input.refundRecordId)
          .eq("status", "processing")
          .select("id");

        if (refundFinalizeErr) {
          console.error("[Admin SNPAY Refund] failed to mark refund_requests succeeded", {
            orderId,
            refundId: input.refundRecordId,
            message: refundFinalizeErr.message,
          });
          return NextResponse.json(
            {
              error: `德云付已确认退款成功（退款单号 ${input.refundNo}），但更新本地退款单状态失败，请刷新订单核对后再操作，切勿重复退款。`,
              code: "REFUND_REQUEST_FINALIZE_FAILED",
              refundNo: input.refundNo,
              providerRefundId: input.confirmedProviderRefundId,
            },
            { status: 500 }
          );
        }

        if (!Array.isArray(finalizedRows) || finalizedRows.length !== 1) {
          // Another concurrent request already transitioned this processing refund_request to a terminal state.
          // Return idempotently and NEVER re-run applyOrderRefundWithCas (prevents double-adding orders.refunded_amount).
          const { data: latestOrder } = await serviceClient
            .from("orders")
            .select("refunded_amount,status,payment_status")
            .eq("id", orderId)
            .maybeSingle();
          const { data: latestRefund } = await serviceClient
            .from("refund_requests")
            .select("refund_no,approved_amount,provider_refund_id")
            .eq("id", input.refundRecordId)
            .maybeSingle();
          return NextResponse.json({
            ok: true,
            result: {
              ok: true,
              idempotent: true,
              reconciled_via_query: input.reconciledViaQuery,
              refund_no: String(latestRefund?.refund_no ?? input.refundNo),
              order_no: String(orderRow.order_no ?? orderId),
              refund_amount: Number(latestRefund?.approved_amount ?? input.confirmedAmount),
              total_refunded: Number(latestOrder?.refunded_amount ?? orderRow.refunded_amount ?? input.confirmedAmount),
              refund_method: "snpay_api",
              provider_refund_id: String(latestRefund?.provider_refund_id ?? input.confirmedProviderRefundId),
              order_status: String(latestOrder?.status ?? orderRow.status ?? ""),
              payment_status: String(latestOrder?.payment_status ?? orderRow.payment_status ?? ""),
            },
          });
        }

        const casRes = await applyOrderRefundWithCas(
          serviceClient,
          orderId,
          input.confirmedAmount,
          completedIso,
          hasAnyDelivered
        );
        if (!casRes.ok) {
          console.error("[Admin SNPAY Refund] orders CAS update failed after SNPAY refund succeeded", {
            orderId,
            refundNo: input.refundNo,
            error: casRes.error,
          });
          await writeAdminAuditLog({
            request,
            admin: { id: admin.user.id, email: admin.user.email },
            action: "order_snpay_api_refund",
            module: "orders",
            targetType: "order",
            targetId: orderId,
            targetLabel: String(orderRow.order_no ?? orderId),
            result: "partial",
            errorCode: "ORDER_REFUND_CAS_FAILED",
            errorMessage: casRes.error,
            metadata: {
              refundNo: input.refundNo,
              refundAmount: input.confirmedAmount,
              providerRefundId: input.confirmedProviderRefundId,
            },
          });
          return NextResponse.json(
            {
              error: `德云付已确认退款成功（退款单号 ${input.refundNo}），但同步订单累计退款金额发生并发冲突，请刷新订单后核对，切勿重复退款。`,
              code: "ORDER_REFUND_CAS_FAILED",
              refundNo: input.refundNo,
              providerRefundId: input.confirmedProviderRefundId,
            },
            { status: 500 }
          );
        }

        await serviceClient.from("refund_status_logs").insert({
          refund_id: input.refundRecordId,
          order_id: orderId,
          from_status: "processing",
          to_status: "succeeded",
          operator_id: admin.user.id,
          operator_type: "provider",
          note: `德云付 API ${channelLabel}成功（平台退款单号：${input.confirmedProviderRefundId}${input.reduceMoney !== null ? `，扣减商户余额 ¥${input.reduceMoney.toFixed(2)}` : ""}${input.reconciledViaQuery ? "，原单反查收敛" : ""}）：${reason}`,
        });

        await serviceClient
          .rpc("sync_referral_commission_for_order", { p_order_id: orderId })
          .then(() => undefined, () => undefined);

        if (casRes.fullyRefunded) {
          await closeUndeliveredRecordsForRefundedOrder(serviceClient, {
            orderId,
            operatorId: admin.user.id,
            reason: `德云付 API ${channelLabel}：${reason}`,
          });
        }
        invalidateDashboardSummaryCache();
        invalidateServerCache("admin_badges");

        const resultObj = {
          ok: true,
          idempotent: false,
          reconciled_via_query: input.reconciledViaQuery,
          refund_no: input.refundNo,
          order_no: String(orderRow.order_no ?? orderId),
          refund_amount: input.confirmedAmount,
          total_refunded: casRes.newRefunded,
          fully_refunded: casRes.fullyRefunded,
          order_status: casRes.nextOrderStatus,
          payment_status: casRes.nextPaymentStatus,
          refund_method: "snpay_api",
          external_channel: externalChannel,
          provider_refund_id: input.confirmedProviderRefundId,
          reduce_money: input.reduceMoney,
          currency,
        };

        void notifyTelegramRefund(
          {
            refundNo: input.refundNo,
            orderNo: resultObj.order_no,
            actionLabel: casRes.fullyRefunded
              ? `德云付直连${channelLabel}（全额）`
              : `德云付直连${channelLabel}（部分）`,
            amount: input.confirmedAmount,
            currency,
            refundMethod: "external",
            reason: `${reason}（德云付退款单号：${input.confirmedProviderRefundId}）`,
            operatorEmail: admin.user.email ?? null,
          },
          serviceClient
        ).catch(() => undefined);

        const audit = await writeAdminAuditLog({
          request,
          admin: { id: admin.user.id, email: admin.user.email },
          action: "order_snpay_api_refund",
          module: "orders",
          targetType: "order",
          targetId: orderId,
          targetLabel: resultObj.order_no,
          result: "success",
          afterSummary: resultObj,
          metadata: {
            refundAmount: input.confirmedAmount,
            reason,
            requestId,
            externalChannel,
            providerRefundId: input.confirmedProviderRefundId,
            reduceMoney: input.reduceMoney,
            reconciledViaQuery: input.reconciledViaQuery,
          },
        });

        return NextResponse.json({
          ok: true,
          result: resultObj,
          ...(audit.ok ? {} : { auditWarning: "德云付原路退款已成功，但审计日志写入失败，请复核。" }),
        });
      };

      // Step 0: If an in-flight SNPAY processing refund already exists on this order,
      // NEVER generate a new outRefundNo. Query SNPAY with the original refund_no to converge its state.
      const { data: activeProcessingRows, error: activeProcessingErr } = await serviceClient
        .from("refund_requests")
        .select("id,refund_no,approved_amount,status,provider_refund_id,provider_status,reason_code")
        .eq("order_id", orderId)
        .eq("status", "processing")
        .limit(1);

      if (activeProcessingErr) {
        const errMsg = "核查订单在途德云付退款状态失败，为防重复退款已阻止继续发起，请稍后重试。";
        await writeAdminAuditLog({
          request,
          admin: { id: admin.user.id, email: admin.user.email },
          action: "order_snpay_api_refund",
          module: "orders",
          targetType: "order",
          targetId: orderId,
          targetLabel: String(orderRow.order_no ?? orderId),
          result: "failed",
          errorCode: "REFUND_ACTIVE_CHECK_FAILED",
          errorMessage: activeProcessingErr.message ?? errMsg,
        });
        return NextResponse.json(
          { error: errMsg, code: "REFUND_ACTIVE_CHECK_FAILED" },
          { status: 503 }
        );
      }

      const activeProcessing =
        Array.isArray(activeProcessingRows) && activeProcessingRows.length > 0
          ? (activeProcessingRows[0] as Record<string, unknown>)
          : existingRefund && existingRefund.status === "processing"
            ? (existingRefund as Record<string, unknown>)
            : null;

      if (activeProcessing) {
        const activeProviderStatus = String(activeProcessing.provider_status ?? "");
        const activeReasonCode = String(activeProcessing.reason_code ?? "");
        const isSnpayInFlight =
          activeReasonCode === "admin_snpay_api_refund" ||
          activeProviderStatus.startsWith("snpay_");

        if (!isSnpayInFlight) {
          return NextResponse.json(
            { error: "该订单已有正在处理中的其他退款请求，请勿重复点击。", code: "REFUND_ALREADY_PROCESSING" },
            { status: 409 }
          );
        }

        const existingRefundNo = String(activeProcessing.refund_no ?? "").trim();
        const existingProviderRefundId =
          typeof activeProcessing.provider_refund_id === "string" && activeProcessing.provider_refund_id.trim()
            ? activeProcessing.provider_refund_id.trim()
            : null;
        const existingAmount = Number(activeProcessing.approved_amount ?? refundAmount);

        try {
          const queryRes = await querySnpayRefund({
            outRefundNo: existingRefundNo,
            refundNo: existingProviderRefundId,
            expectedTradeNo: tradeNo,
            expectedMoney: existingAmount,
          });

          if (queryRes.status === "succeeded") {
            return await finalizeConfirmedSnpayRefund({
              refundRecordId: String(activeProcessing.id),
              refundNo: existingRefundNo,
              confirmedAmount: existingAmount,
              confirmedProviderRefundId: queryRes.refundNo || existingProviderRefundId || existingRefundNo,
              reduceMoney: queryRes.reduceMoney,
              reconciledViaQuery: true,
            });
          }

          if (queryRes.status === "failed") {
            const failIso = new Date().toISOString();
            await serviceClient
              .from("refund_requests")
              .update({
                status: "failed",
                failed_at: failIso,
                provider_status: "snpay_query_confirmed_failed",
                review_note: `德云付反查确认原退款单 ${existingRefundNo} 失败，已释放锁`.slice(0, 500),
              })
              .eq("id", String(activeProcessing.id))
              .eq("status", "processing");
            await serviceClient.from("refund_status_logs").insert({
              refund_id: String(activeProcessing.id),
              order_id: orderId,
              from_status: "processing",
              to_status: "failed",
              operator_id: admin.user.id,
              operator_type: "provider",
              note: `德云付反查确认原退款单（${existingRefundNo}）失败，已关闭释放`,
            });
            await writeAdminAuditLog({
              request,
              admin: { id: admin.user.id, email: admin.user.email },
              action: "order_snpay_api_refund",
              module: "orders",
              targetType: "order",
              targetId: orderId,
              targetLabel: String(orderRow.order_no ?? orderId),
              result: "failed",
              errorCode: "SNPAY_QUERY_CONFIRMED_FAILED",
              errorMessage: `原退款单 ${existingRefundNo} 经反查确认失败`,
              metadata: { refundNo: existingRefundNo, refundAmount: existingAmount, tradeNo, outTradeNo },
            });
            return NextResponse.json(
              {
                error: `已向德云付核实原退款单 ${existingRefundNo} 确认失败并释放锁定，您现在可以重新发起退款。`,
                code: "SNPAY_QUERY_CONFIRMED_FAILED",
                refundNo: existingRefundNo,
              },
              { status: 409 }
            );
          }

          // status === "processing" | "unknown": keep locked!
          await serviceClient
            .from("refund_requests")
            .update({
              provider_status: "snpay_uncertain_query_required",
              review_note: `德云付反查原退款单 ${existingRefundNo} 状态为 ${queryRes.status}，保持锁定防止双退`.slice(0, 500),
            })
            .eq("id", String(activeProcessing.id))
            .eq("status", "processing");
          return NextResponse.json(
            {
              error: `原德云付退款单 ${existingRefundNo} 当前仍处于 ${queryRes.status === "processing" ? "处理中" : "未确认状态"}，已阻止重复创建退款单，请稍后重试反查。`,
              code: "SNPAY_REFUND_STILL_PROCESSING",
              refundNo: existingRefundNo,
              providerStatus: queryRes.status,
            },
            { status: 409 }
          );
        } catch (queryErr) {
          const qCode = queryErr instanceof SnpayProviderError ? queryErr.code : "SNPAY_REFUND_QUERY_FAILED";
          const qMsg =
            queryErr instanceof SnpayProviderError && queryErr.providerBusinessMessageSafe
              ? queryErr.providerBusinessMessageSafe
              : queryErr instanceof SnpayProviderError
                ? queryErr.message
                : "反查原退款单网络异常";
          return NextResponse.json(
            {
              error: `原德云付退款单 ${existingRefundNo} 状态未确认（反查异常：${qMsg}），已保持锁定防止重复退款，请稍后再试或核对德云付后台。`,
              code: "SNPAY_UNCERTAIN_QUERY_REQUIRED",
              queryErrorCode: qCode,
              refundNo: existingRefundNo,
            },
            { status: 409 }
          );
        }
      }

      const nowIso = new Date().toISOString();
      const stamp = nowIso.replace(/[-:T.Z]/g, "").slice(0, 14);
      const refundNo = `RF${stamp}${crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase()}`;

      // Step 1: Insert processing lock record first (enforced by refund_requests_active_order_unique)
      const { data: processingRefund, error: lockInsertErr } = await serviceClient
        .from("refund_requests")
        .insert({
          refund_no: refundNo,
          order_id: orderId,
          user_id: orderUserId,
          request_type: "refund",
          reason_code: "admin_snpay_api_refund",
          reason_detail: reason,
          requested_amount: refundAmount,
          approved_amount: refundAmount,
          currency,
          status: "processing",
          refund_method: "external",
          provider_status: `snpay_${externalChannel}_processing`,
          review_note: `德云付 API ${channelLabel}：${reason}`,
          user_visible_note: `管理员已发起${channelLabel}，资金将按原支付通道退回`,
          reviewed_by: admin.user.id,
          reviewed_at: nowIso,
          client_request_id: requestId,
        })
        .select("id,refund_no")
        .single();

      if (lockInsertErr || !processingRefund) {
        const isConflict = lockInsertErr?.code === "23505";
        return NextResponse.json(
          { error: isConflict ? "该订单已有正在处理中的退款请求，请勿重复点击。" : "创建德云付退款处理记录失败，请稍后重试。" },
          { status: isConflict ? 409 : 500 }
        );
      }

      // Step 2: Call official SNPAY V2 POST /api/pay/refund
      let snpayRes;
      try {
        snpayRes = await refundSnpayPayment({
          tradeNo,
          outTradeNo,
          money: refundAmount,
          outRefundNo: refundNo,
        });
      } catch (snpayErr) {
        const providerMsg =
          snpayErr instanceof SnpayProviderError
            ? snpayErr.providerBusinessMessageSafe
              ? `德云付拒绝退款：${snpayErr.providerBusinessMessageSafe}`
              : snpayErr.message
            : "德云付退款接口调用失败，请检查商户后台是否已开启「订单退款API接口」及余额是否充足。";
        const errCode = snpayErr instanceof SnpayProviderError ? snpayErr.code : "SNPAY_REFUND_FAILED";
        const definitiveFailure = isDefinitiveSnpayRefundFailure(snpayErr);

        if (definitiveFailure) {
          const failIso = new Date().toISOString();
          await serviceClient
            .from("refund_requests")
            .update({
              status: "failed",
              failed_at: failIso,
              provider_status: `snpay_failed:${errCode}`.slice(0, 64),
              review_note: `德云付 API 确定拒单（${errCode}）：${providerMsg}`.slice(0, 500),
            })
            .eq("id", processingRefund.id)
            .eq("status", "processing");
          await serviceClient.from("refund_status_logs").insert({
            refund_id: processingRefund.id,
            order_id: orderId,
            from_status: "processing",
            to_status: "failed",
            operator_id: admin.user.id,
            operator_type: "provider",
            note: providerMsg.slice(0, 500),
          });
          await writeAdminAuditLog({
            request,
            admin: { id: admin.user.id, email: admin.user.email },
            action: "order_snpay_api_refund",
            module: "orders",
            targetType: "order",
            targetId: orderId,
            targetLabel: String(orderRow.order_no ?? orderId),
            result: "failed",
            errorCode: errCode,
            errorMessage: providerMsg,
            metadata: { refundNo, refundAmount, tradeNo, outTradeNo, externalChannel, definitiveFailure: true },
          });
          return NextResponse.json({ error: providerMsg, code: errCode }, { status: 400 });
        }

        // CRITICAL: Timeout / network / HTTP 5xx / invalid signature / identity mismatch / unverified rejection
        // MUST keep status = 'processing' with provider_status = 'snpay_uncertain_query_required' so retry uses the same outRefundNo for query.
        await serviceClient
          .from("refund_requests")
          .update({
            provider_status: "snpay_uncertain_query_required",
            review_note: `德云付 API 退款结果未确认（${errCode}，已锁定待原单反查）：${providerMsg}`.slice(0, 500),
          })
          .eq("id", processingRefund.id)
          .eq("status", "processing");
        await serviceClient.from("refund_status_logs").insert({
          refund_id: processingRefund.id,
          order_id: orderId,
          from_status: "processing",
          to_status: "processing",
          operator_id: admin.user.id,
          operator_type: "provider",
          note: `SNPAY_UNCERTAIN_QUERY_REQUIRED (${errCode}): ${providerMsg}`.slice(0, 500),
        });
        await writeAdminAuditLog({
          request,
          admin: { id: admin.user.id, email: admin.user.email },
          action: "order_snpay_api_refund",
          module: "orders",
          targetType: "order",
          targetId: orderId,
          targetLabel: String(orderRow.order_no ?? orderId),
          result: "failed",
          errorCode: "SNPAY_UNCERTAIN_QUERY_REQUIRED",
          errorMessage: `${errCode}: ${providerMsg}`,
          metadata: { refundNo, refundAmount, tradeNo, outTradeNo, externalChannel, rawErrorCode: errCode, definitiveFailure: false },
        });
        return NextResponse.json(
          {
            error: `德云付退款请求未收到可信终态（${errCode}），退款单 ${refundNo} 已保持处理中锁定以防双退。请稍后重试以自动反查原退款单状态，或核对德云付商户后台。`,
            code: "SNPAY_UNCERTAIN_QUERY_REQUIRED",
            rawErrorCode: errCode,
            refundNo,
          },
          { status: 502 }
        );
      }

      // Step 3: SNPAY confirmed refund succeeded -> update refund_requests + orders atomically with CAS
      return await finalizeConfirmedSnpayRefund({
        refundRecordId: String(processingRefund.id),
        refundNo,
        confirmedAmount: refundAmount,
        confirmedProviderRefundId: snpayRes.refundNo || refundNo,
        reduceMoney: snpayRes.reduceMoney,
        reconciledViaQuery: false,
      });
    }

    if (refundMethod === "external") {
      if (!serviceClient) {
        return NextResponse.json({ error: "服务端权限未配置，无法登记外部原路退款。" }, { status: 503 });
      }
      if (!orderCapRow) {
        return NextResponse.json({ error: "订单不存在。" }, { status: 404 });
      }
      const orderRow = orderCapRow as Record<string, unknown>;
      const paymentStatus = String(orderRow.payment_status ?? "").trim().toLowerCase();
      const orderStatus = String(orderRow.status ?? "").trim().toLowerCase();
      if (!["paid", "partially_refunded"].includes(paymentStatus) || orderStatus === "refunded") {
        return NextResponse.json({ error: "仅已支付且未全额退款的订单可登记外部原路退款。" }, { status: 400 });
      }
      const orderUserId = typeof orderRow.user_id === "string" && orderRow.user_id.trim() ? orderRow.user_id.trim() : null;
      const cap = computeOrderRefundableProductCap(orderRow, { hasAnyDelivered });
      if (cap.remainingRefundable <= 0) {
        return NextResponse.json({ error: "该订单商品金额已全额退完，不可重复登记退款。" }, { status: 409 });
      }
      const refundAmount = Number((parsedAmount ?? cap.remainingRefundable).toFixed(2));
      if (refundAmount <= 0 || refundAmount > cap.remainingRefundable + 0.0001) {
        return NextResponse.json({ error: `退款金额超出当前可退上限 ¥${cap.remainingRefundable.toFixed(2)}。` }, { status: 400 });
      }

      // Idempotency check by client_request_id (supports legacy guest orders with user_id = null)
      const existingExtQuery = serviceClient
        .from("refund_requests")
        .select("id,refund_no,order_id,approved_amount,status,provider_refund_id,provider_status")
        .eq("client_request_id", requestId);
      const { data: existingRefund, error: existingRefundErr } = await (orderUserId
        ? existingExtQuery.eq("user_id", orderUserId)
        : existingExtQuery.eq("order_id", orderId).is("user_id", null)
      ).maybeSingle();
      if (existingRefundErr) {
        const errMsg = "核查外部退款幂等状态失败，为防重复登记已阻止操作，请稍后重试。";
        await writeAdminAuditLog({
          request,
          admin: { id: admin.user.id, email: admin.user.email },
          action: "order_external_refund_recorded",
          module: "orders",
          targetType: "order",
          targetId: orderId,
          targetLabel: String(orderRow.order_no ?? orderId),
          result: "failed",
          errorCode: "REFUND_IDEMPOTENCY_CHECK_FAILED",
          errorMessage: existingRefundErr.message ?? errMsg,
        });
        return NextResponse.json(
          { error: errMsg, code: "REFUND_IDEMPOTENCY_CHECK_FAILED" },
          { status: 503 }
        );
      }
      if (existingRefund) {
        if (String(existingRefund.order_id ?? "") !== orderId) {
          return NextResponse.json(
            { error: "该退款请求幂等号已被其他订单占用，请刷新页面后重试。", code: "REFUND_REQUEST_ID_CONFLICT" },
            { status: 409 }
          );
        }
        if (existingRefund.status === "succeeded") {
          return NextResponse.json({
            ok: true,
            result: {
              ok: true,
              idempotent: true,
              refund_no: existingRefund.refund_no,
              order_no: orderRow.order_no,
              refund_amount: Number(existingRefund.approved_amount ?? refundAmount),
              refund_method: "external",
            },
          });
        }
      }

      // Guard against duplicate refund while an active in-flight (requested/reviewing/approved/processing) refund exists (fail-closed)
      const activeExternalCheck = await findActiveInFlightRefundForOrder(serviceClient, orderId);
      if (!activeExternalCheck.ok) {
        const errMsg = "核查订单在途退款状态失败，为防重复退款已阻止补录，请稍后重试。";
        await writeAdminAuditLog({
          request,
          admin: { id: admin.user.id, email: admin.user.email },
          action: "order_external_refund_recorded",
          module: "orders",
          targetType: "order",
          targetId: orderId,
          targetLabel: String(orderRow.order_no ?? orderId),
          result: "failed",
          errorCode: "REFUND_ACTIVE_CHECK_FAILED",
          errorMessage: activeExternalCheck.error,
        });
        return NextResponse.json(
          { error: errMsg, code: "REFUND_ACTIVE_CHECK_FAILED" },
          { status: 503 }
        );
      }
      if (activeExternalCheck.active) {
        const blockMsg = formatActiveRefundBlockError(activeExternalCheck.active, "external");
        await writeAdminAuditLog({
          request,
          admin: { id: admin.user.id, email: admin.user.email },
          action: "order_external_refund_recorded",
          module: "orders",
          targetType: "order",
          targetId: orderId,
          targetLabel: String(orderRow.order_no ?? orderId),
          result: "denied",
          errorCode: "REFUND_ACTIVE_REQUEST_EXISTS",
          errorMessage: blockMsg,
          metadata: {
            activeRefundNo: activeExternalCheck.active.refund_no ?? null,
            activeStatus: activeExternalCheck.active.status ?? null,
            activeProviderStatus: activeExternalCheck.active.provider_status ?? null,
          },
        });
        return NextResponse.json(
          {
            error: blockMsg,
            code: "REFUND_ACTIVE_REQUEST_EXISTS",
            activeRefundNo: activeExternalCheck.active.refund_no ?? null,
          },
          { status: 409 }
        );
      }

      // Guard against duplicate provider_refund_id on another refund record
      if (providerRefundId) {
        const { data: dupProvider } = await serviceClient
          .from("refund_requests")
          .select("id,refund_no,order_id")
          .eq("provider_refund_id", providerRefundId)
          .maybeSingle();
        if (dupProvider) {
          return NextResponse.json(
            { error: `退款参考号 ${providerRefundId} 已被退款单 ${dupProvider.refund_no} 使用，请勿重复登记。` },
            { status: 409 }
          );
        }
      }

      const externalChannel = resolveExternalChannel(body?.externalChannel, String(orderRow.payment_method ?? ""));
      const channelLabel = EXTERNAL_CHANNEL_LABELS[externalChannel] ?? "外部渠道原路退回";
      const nowIso = new Date().toISOString();
      const stamp = nowIso.replace(/[-:T.Z]/g, "").slice(0, 14);
      const refundNo = `RF${stamp}${crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase()}`;
      const previousRefunded = Number(orderRow.refunded_amount ?? 0);
      const newRefunded = Number((previousRefunded + refundAmount).toFixed(2));
      const fullyRefunded = newRefunded >= cap.productCap - 0.0001;
      const nextOrderStatus = fullyRefunded ? "refunded" : String(orderRow.status ?? "processing");
      const nextPaymentStatus = fullyRefunded ? "refunded" : "partially_refunded";
      const nextRefundStatus = fullyRefunded ? "full" : "partial";
      const currency = String(orderRow.currency ?? "CNY");

      // Atomic optimistic update on orders first so concurrent clicks cannot double-record refunds
      const { data: updatedOrder, error: orderUpdateErr } = await serviceClient
        .from("orders")
        .update({
          refunded_amount: newRefunded,
          refund_status: nextRefundStatus,
          status: nextOrderStatus,
          payment_status: nextPaymentStatus,
          updated_at: nowIso,
        })
        .eq("id", orderId)
        .eq("refunded_amount", orderRow.refunded_amount ?? 0)
        .select("id,order_no,status,payment_status,refunded_amount,refund_status")
        .maybeSingle();

      if (orderUpdateErr || !updatedOrder) {
        return NextResponse.json(
          { error: "订单状态刚发生变更，请刷新订单详情后再操作。" },
          { status: 409 }
        );
      }

      const { data: insertedRefund, error: insertRefundErr } = await serviceClient
        .from("refund_requests")
        .insert({
          refund_no: refundNo,
          order_id: orderId,
          user_id: orderUserId,
          request_type: "refund",
          reason_code: "admin_external_refund",
          reason_detail: reason,
          requested_amount: refundAmount,
          approved_amount: refundAmount,
          currency,
          status: "succeeded",
          refund_method: "external",
          provider_refund_id: providerRefundId,
          provider_status: `external_${externalChannel}_refunded`,
          review_note: `${channelLabel}：${reason}`,
          user_visible_note: `管理员已完成${channelLabel}，资金将按原支付通道退回`,
          reviewed_by: admin.user.id,
          reviewed_at: nowIso,
          completed_at: nowIso,
          client_request_id: requestId,
        })
        .select("id,refund_no")
        .single();

      if (insertRefundErr || !insertedRefund) {
        // CAS-guarded rollback: only revert orders if refunded_amount still equals our newRefunded,
        // preventing overwriting a concurrent refund that committed in between.
        const { data: rolledBackOrder, error: rollbackErr } = await serviceClient
          .from("orders")
          .update({
            refunded_amount: orderRow.refunded_amount ?? 0,
            refund_status: orderRow.refund_status ?? "none",
            status: orderRow.status,
            payment_status: orderRow.payment_status,
            updated_at: new Date().toISOString(),
          })
          .eq("id", orderId)
          .eq("refunded_amount", newRefunded)
          .select("id")
          .maybeSingle();
        if (rollbackErr || !rolledBackOrder) {
          console.error("[Admin External Refund] CAS rollback skipped due to concurrent order update", {
            orderId,
            expectedRefunded: newRefunded,
            error: rollbackErr?.message ?? null,
          });
        }
        return NextResponse.json({ error: "登记外部原路退款失败，请稍后重试。" }, { status: 500 });
      }

      await serviceClient.from("refund_status_logs").insert({
        refund_id: insertedRefund.id,
        order_id: orderId,
        from_status: null,
        to_status: "succeeded",
        operator_id: admin.user.id,
        operator_type: "admin",
        note: `${channelLabel}${providerRefundId ? `（参考号：${providerRefundId}）` : ""}：${reason}`,
      });

      // Cancel any unsettled referral commission for this order
      await serviceClient.rpc("sync_referral_commission_for_order", { p_order_id: orderId }).then(() => undefined, () => undefined);

      if (fullyRefunded) {
        await closeUndeliveredRecordsForRefundedOrder(serviceClient, {
          orderId,
          operatorId: admin.user.id,
          reason: `${channelLabel}：${reason}`,
        });
      }
      invalidateDashboardSummaryCache();
      invalidateServerCache("admin_badges");

      const resultObj = {
        ok: true,
        idempotent: false,
        refund_no: refundNo,
        order_no: String(orderRow.order_no ?? orderId),
        refund_amount: refundAmount,
        total_refunded: newRefunded,
        fully_refunded: fullyRefunded,
        order_status: nextOrderStatus,
        payment_status: nextPaymentStatus,
        refund_method: "external",
        external_channel: externalChannel,
        provider_refund_id: providerRefundId,
        currency,
      };

      void notifyTelegramRefund(
        {
          refundNo,
          orderNo: resultObj.order_no,
          actionLabel: fullyRefunded ? `${channelLabel}（全额）` : `${channelLabel}（部分）`,
          amount: refundAmount,
          currency,
          refundMethod: "external",
          reason: providerRefundId ? `${reason}（参考号：${providerRefundId}）` : reason,
          operatorEmail: admin.user.email ?? null,
        },
        serviceClient
      ).catch(() => undefined);

      const audit = await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: "order_external_refund_recorded",
        module: "orders",
        targetType: "order",
        targetId: orderId,
        targetLabel: resultObj.order_no,
        result: "success",
        afterSummary: resultObj,
        metadata: { refundAmount, reason, requestId, externalChannel, hasProviderRefundId: Boolean(providerRefundId) },
      });

      return NextResponse.json({
        ok: true,
        result: resultObj,
        ...(audit.ok ? {} : { auditWarning: "外部原路退款已登记成功，但审计日志写入失败，请复核。" }),
      });
    }

    // Step 1 (balance): Check idempotency by client_request_id BEFORE active-lock check so legitimate retries still return idempotent:true
    const orderLabelForBalance = orderCapRow ? String((orderCapRow as Record<string, unknown>).order_no ?? orderId) : orderId;
    if (!reader) {
      const errMsg = "核查订单退款幂等状态失败，为防重复退款已阻止操作，请稍后重试。";
      await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: "order_direct_refund",
        module: "orders",
        targetType: "order",
        targetId: orderId,
        targetLabel: orderLabelForBalance,
        result: "failed",
        errorCode: "REFUND_ACTIVE_CHECK_FAILED",
        errorMessage: "BALANCE_REFUND_READER_UNAVAILABLE",
      });
      return NextResponse.json({ error: errMsg, code: "REFUND_ACTIVE_CHECK_FAILED" }, { status: 503 });
    }

    try {
      const { data: existingBalRefund, error: existingBalRefundErr } = await reader
        .from("refund_requests")
        .select("id,refund_no,order_id,approved_amount,status,refund_method,currency")
        .eq("client_request_id", requestId)
        .maybeSingle();
      if (existingBalRefundErr) {
        const errMsg = "核查余额退款幂等状态失败，为防重复退款已阻止操作，请稍后重试。";
        await writeAdminAuditLog({
          request,
          admin: { id: admin.user.id, email: admin.user.email },
          action: "order_direct_refund",
          module: "orders",
          targetType: "order",
          targetId: orderId,
          targetLabel: orderLabelForBalance,
          result: "failed",
          errorCode: "REFUND_IDEMPOTENCY_CHECK_FAILED",
          errorMessage: existingBalRefundErr.message ?? errMsg,
        });
        return NextResponse.json({ error: errMsg, code: "REFUND_IDEMPOTENCY_CHECK_FAILED" }, { status: 503 });
      }
      if (existingBalRefund) {
        if (String(existingBalRefund.order_id ?? "") !== orderId) {
          return NextResponse.json(
            { error: "该退款请求幂等号已被其他订单占用，请刷新页面后重试。", code: "REFUND_REQUEST_ID_CONFLICT" },
            { status: 409 }
          );
        }
        if (existingBalRefund.status === "succeeded") {
          return NextResponse.json({
            ok: true,
            result: {
              ok: true,
              idempotent: true,
              refund_no: existingBalRefund.refund_no,
              order_no: orderLabelForBalance,
              refund_amount: Number(existingBalRefund.approved_amount ?? parsedAmount ?? 0),
              refund_method: String(existingBalRefund.refund_method ?? "balance"),
              currency: String(existingBalRefund.currency ?? "CNY"),
            },
          });
        }
      }

      const { data: existingBalTx, error: existingBalTxErr } = await reader
        .from("balance_transactions")
        .select("id,transaction_no,amount,currency,metadata")
        .eq("business_type", "refund")
        .eq("business_id", requestId)
        .eq("status", "completed")
        .maybeSingle();
      if (existingBalTxErr) {
        const errMsg = "核查余额退款流水幂等状态失败，为防重复退款已阻止操作，请稍后重试。";
        await writeAdminAuditLog({
          request,
          admin: { id: admin.user.id, email: admin.user.email },
          action: "order_direct_refund",
          module: "orders",
          targetType: "order",
          targetId: orderId,
          targetLabel: orderLabelForBalance,
          result: "failed",
          errorCode: "REFUND_IDEMPOTENCY_CHECK_FAILED",
          errorMessage: existingBalTxErr.message ?? errMsg,
        });
        return NextResponse.json({ error: errMsg, code: "REFUND_IDEMPOTENCY_CHECK_FAILED" }, { status: 503 });
      }
      if (existingBalTx) {
        const meta =
          existingBalTx.metadata && typeof existingBalTx.metadata === "object"
            ? (existingBalTx.metadata as Record<string, unknown>)
            : null;
        if (meta?.order_id && String(meta.order_id) !== orderId) {
          return NextResponse.json(
            { error: "该退款请求幂等号已被其他订单占用，请刷新页面后重试。", code: "REFUND_REQUEST_ID_CONFLICT" },
            { status: 409 }
          );
        }
        return NextResponse.json({
          ok: true,
          result: {
            ok: true,
            idempotent: true,
            transaction_no: existingBalTx.transaction_no,
            order_no: orderLabelForBalance,
            refund_amount: Number(existingBalTx.amount ?? parsedAmount ?? 0),
            refund_method: "balance",
            currency: String(existingBalTx.currency ?? "CNY"),
          },
        });
      }
    } catch (idempErr) {
      const errMsg = "核查余额退款幂等状态异常，为防重复退款已阻止操作，请稍后重试。";
      await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: "order_direct_refund",
        module: "orders",
        targetType: "order",
        targetId: orderId,
        targetLabel: orderLabelForBalance,
        result: "failed",
        errorCode: "REFUND_IDEMPOTENCY_CHECK_FAILED",
        errorMessage: idempErr instanceof Error ? idempErr.message : String(idempErr),
      });
      return NextResponse.json({ error: errMsg, code: "REFUND_IDEMPOTENCY_CHECK_FAILED" }, { status: 503 });
    }

    // Step 2 (balance): Guard against double-refunding to user balance while an active in-flight refund exists (fail-closed)
    const activeBalanceCheck = await findActiveInFlightRefundForOrder(reader, orderId);
    if (!activeBalanceCheck.ok) {
      const errMsg = "核查订单在途退款状态失败，为防重复退款已阻止退回余额，请稍后重试。";
      await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: "order_direct_refund",
        module: "orders",
        targetType: "order",
        targetId: orderId,
        targetLabel: orderLabelForBalance,
        result: "failed",
        errorCode: "REFUND_ACTIVE_CHECK_FAILED",
        errorMessage: activeBalanceCheck.error,
      });
      return NextResponse.json(
        { error: errMsg, code: "REFUND_ACTIVE_CHECK_FAILED" },
        { status: 503 }
      );
    }
    if (activeBalanceCheck.active) {
      const blockMsg = formatActiveRefundBlockError(activeBalanceCheck.active, "balance");
      await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: "order_direct_refund",
        module: "orders",
        targetType: "order",
        targetId: orderId,
        targetLabel: orderLabelForBalance,
        result: "denied",
        errorCode: "REFUND_ACTIVE_REQUEST_EXISTS",
        errorMessage: blockMsg,
        metadata: {
          activeRefundNo: activeBalanceCheck.active.refund_no ?? null,
          activeStatus: activeBalanceCheck.active.status ?? null,
          activeProviderStatus: activeBalanceCheck.active.provider_status ?? null,
        },
      });
      return NextResponse.json(
        {
          error: blockMsg,
          code: "REFUND_ACTIVE_REQUEST_EXISTS",
          activeRefundNo: activeBalanceCheck.active.refund_no ?? null,
        },
        { status: 409 }
      );
    }

    const { data, error } = await admin.supabase.rpc("super_admin_direct_order_refund", {
      p_order_id: orderId,
      p_refund_amount: parsedAmount,
      p_reason: reason,
      p_request_id: requestId,
    });

    if (error) {
      const mapped = mapDirectRefundError(error.message ?? "");
      await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: "order_direct_refund",
        module: "orders",
        targetType: "order",
        targetId: orderId,
        result: "failed",
        errorCode: typeof error.code === "string" ? error.code : null,
        errorMessage: mapped.message,
        metadata: { parsedAmount, reason, requestId },
      });
      return NextResponse.json({ error: mapped.message }, { status: mapped.status });
    }

    const resultObj = (data ?? {}) as Record<string, unknown>;
    const fullyRefunded =
      resultObj.fully_refunded === true ||
      resultObj.full_refund === true ||
      resultObj.order_status === "refunded";
    if (fullyRefunded) {
      await closeUndeliveredRecordsForRefundedOrder(getSupabaseServiceRoleClient(), {
        orderId,
        operatorId: admin.user.id,
        reason,
      });
    }
    invalidateDashboardSummaryCache();
    invalidateServerCache("admin_badges");

    void notifyTelegramRefund(
      {
        refundNo: typeof resultObj.refund_no === "string" ? resultObj.refund_no : null,
        orderNo: typeof resultObj.order_no === "string" ? resultObj.order_no : orderId,
        actionLabel: fullyRefunded ? "管理员直退（全额退款）" : "管理员直退（部分退款）",
        amount: (resultObj.refund_amount ?? parsedAmount ?? null) as number | string | null,
        currency: typeof resultObj.currency === "string" ? resultObj.currency : "CNY",
        refundMethod: "balance",
        reason,
        operatorEmail: admin.user.email ?? null,
      },
      getSupabaseServiceRoleClient()
    ).catch(() => undefined);

    const webhookService = getSupabaseServiceRoleClient();
    const webhookUserId =
      orderCapRow && typeof (orderCapRow as { user_id?: unknown }).user_id === "string"
        ? String((orderCapRow as { user_id: string }).user_id)
        : "";
    if (webhookService && webhookUserId) {
      void dispatchAgentWebhookForOrder(webhookService, {
        userId: webhookUserId,
        orderId,
        orderNo: typeof resultObj.order_no === "string" ? resultObj.order_no : String((orderCapRow as { order_no?: unknown }).order_no ?? orderId),
        eventType: "order.refunded",
        refundAmount: Number(resultObj.refund_amount ?? parsedAmount ?? 0) || undefined,
        reason,
      }).catch(() => undefined);
    }

    const audit = await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "order_direct_refund",
      module: "orders",
      targetType: "order",
      targetId: orderId,
      targetLabel: typeof resultObj.order_no === "string" ? resultObj.order_no : null,
      result: "success",
      afterSummary: resultObj,
      metadata: { parsedAmount, reason, requestId },
    });

    return NextResponse.json({
      ok: true,
      result: resultObj,
      ...(audit.ok ? {} : { auditWarning: "退款已成功入账，但审计日志写入失败，请复核。" }),
    });
  } catch (err) {
    console.error("[Admin Direct Refund] unexpected error", err);
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "order_direct_refund",
      module: "orders",
      targetType: "order",
      targetId: orderId,
      result: "failed",
      errorMessage: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "退款执行异常，请稍后重试。" }, { status: 500 });
  }
}
