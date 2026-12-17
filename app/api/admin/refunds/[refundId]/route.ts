import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { invalidateDashboardSummaryCache } from "@/lib/admin/dashboard-summary-cache";
import { invalidateServerCache } from "@/lib/cache/server-memory-cache";
import { closeUndeliveredRecordsForRefundedOrder } from "@/lib/orders/refund-closure";
import { notifyTelegramRefund } from "@/lib/notifications/telegram";
import { REFUND_ACTION_LABELS, normalizeRefundError } from "@/lib/refunds/refund-utils";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ refundId: string }> };
type Row = Record<string, unknown>;

const ADMIN_REFUND_DETAIL_SELECT = [
  "id,refund_no,order_id,user_id,status,reason_code,reason_detail,requested_amount,approved_amount,currency,refund_method,review_note,user_visible_note,provider_refund_id,reviewed_by,reviewed_at,completed_at,failed_at,created_at,updated_at",
  "orders(id,order_no,status,payment_status,fulfillment_status,payment_method,total_amount,currency,customer_email,created_at,paid_at,order_items(id,product_id,product_name,sku_title,sku_code,quantity,unit_price,line_total,delivery_type,delivery_status))",
  "profiles(email,display_name)",
  "refund_status_logs(id,from_status,to_status,action,note,operator_id,created_at)",
].join(",");

function json(body: unknown, init?: ResponseInit) {
  return NextResponse.json(body, init);
}

export async function GET(_request: Request, context: RouteContext) {
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) return admin.response;
  const { refundId } = await context.params;
  const supabase = getSupabaseServiceRoleClient() ?? admin.supabase;

  try {
    const { data, error } = await supabase
      .from("refund_requests")
      .select(ADMIN_REFUND_DETAIL_SELECT)
      .eq("id", refundId)
      .maybeSingle();
    if (error) return json({ error: normalizeRefundError(error.message) }, { status: 503 });
    if (!data) return json({ error: "退款申请不存在。" }, { status: 404 });
    return json({ refund: data });
  } catch (error) {
    console.error("[Admin Refunds] detail failed", error);
    return json({ error: "退款详情读取失败，请稍后重试。" }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) return admin.response;
  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "refund_patch"));
  if (!limit.allowed) return limit.response!;
  const { refundId } = await context.params;
  const supabase = admin.supabase;

  const body = (await request.json().catch(() => null)) as
    | { action?: string; approvedAmount?: number; reviewNote?: string; userVisibleNote?: string; providerRefundId?: string; requestId?: string }
    | null;
  const action = body?.action?.trim();
  const reviewNote = body?.reviewNote?.trim();
  if (!action || !REFUND_ACTION_LABELS[action]) return json({ error: "退款操作不合法。" }, { status: 400 });
  if (!reviewNote) return json({ error: "请填写审核备注。" }, { status: 400 });

  try {
    const before = await supabase
      .from("refund_requests")
      .select("id,refund_no,status,requested_amount,approved_amount,refund_method,order_id,user_id,orders(payment_method)")
      .eq("id", refundId)
      .maybeSingle();
    if (before.error) return json({ error: normalizeRefundError(before.error.message) }, { status: 503 });
    if (!before.data) return json({ error: "退款申请不存在。" }, { status: 404 });

    const beforeRow = before.data as Row & { orders?: Row | Row[] | null };
    const orderRow = Array.isArray(beforeRow.orders) ? beforeRow.orders[0] : beforeRow.orders;
    const paymentMethod = String(orderRow?.payment_method ?? "");
    const refundMethod = String(beforeRow.refund_method ?? "");
    if (action === "approve_balance" && !(paymentMethod === "balance" && refundMethod === "balance")) {
      await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: "refund_approve_balance",
        module: "orders",
        targetType: "refund",
        targetId: refundId,
        targetLabel: String(beforeRow.refund_no ?? ""),
        result: "denied",
        errorMessage: "外部支付订单不能通过余额退款自动完成",
        metadata: { action, paymentMethod, refundMethod },
      });
      return json({ error: "外部支付订单不能通过余额退款自动完成，请登记人工处理或外部退款结果。" }, { status: 400 });
    }
    if (action === "complete_external" && (paymentMethod === "balance" || refundMethod === "balance")) {
      return json({ error: "余额支付订单请使用余额退款流程。" }, { status: 400 });
    }
    if (action === "complete_external" && !body?.providerRefundId?.trim()) {
      return json({ error: "请填写外部渠道真实退款参考号或交易摘要。" }, { status: 400 });
    }

    const { data, error } = await supabase.rpc("super_admin_process_refund_request", {
      p_refund_id: refundId,
      p_action: action,
      p_approved_amount: body?.approvedAmount ?? null,
      p_review_note: reviewNote,
      p_user_visible_note: body?.userVisibleNote ?? null,
      p_provider_refund_id: body?.providerRefundId ?? null,
      p_request_id: body?.requestId ?? crypto.randomUUID(),
    });

    if (error) {
      const message = normalizeRefundError(error.message);
      await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: `refund_${action}`,
        module: "orders",
        targetType: "refund",
        targetId: refundId,
        result: "failed",
        errorCode: typeof error.code === "string" ? error.code : null,
        errorMessage: message,
        metadata: { action, approvedAmount: body?.approvedAmount ?? null },
      });
      return json({ error: message }, { status: 400 });
    }

    const serviceClient = getSupabaseServiceRoleClient();
    const orderIdForRefund = typeof beforeRow.order_id === "string" ? beforeRow.order_id : "";
    if (serviceClient && orderIdForRefund && (action === "approve_balance" || action === "complete_external")) {
      const { data: refreshedOrder } = await serviceClient
        .from("orders")
        .select("status,payment_status")
        .eq("id", orderIdForRefund)
        .maybeSingle();
      if (refreshedOrder?.status === "refunded" || refreshedOrder?.payment_status === "refunded") {
        await closeUndeliveredRecordsForRefundedOrder(serviceClient, {
          orderId: orderIdForRefund,
          operatorId: admin.user.id,
          reason: reviewNote,
        });
      }
    }
    invalidateDashboardSummaryCache();
    invalidateServerCache("admin_badges");

    void notifyTelegramRefund(
      {
        refundNo: beforeRow.refund_no ? String(beforeRow.refund_no) : refundId,
        orderNo: orderIdForRefund || null,
        actionLabel: REFUND_ACTION_LABELS[action] || action,
        amount: (body?.approvedAmount ?? beforeRow.approved_amount ?? beforeRow.requested_amount ?? null) as number | string | null,
        currency: "CNY",
        refundMethod: refundMethod || null,
        reason: reviewNote,
        operatorEmail: admin.user.email ?? null,
      },
      serviceClient
    ).catch(() => undefined);

    const audit = await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: `refund_${action}`,
      module: "orders",
      targetType: "refund",
      targetId: refundId,
      targetLabel: beforeRow.refund_no ? String(beforeRow.refund_no) : null,
      result: "success",
      beforeSummary: beforeRow,
      afterSummary: data ?? null,
      metadata: { action, actionLabel: REFUND_ACTION_LABELS[action], hasProviderRefundId: Boolean(body?.providerRefundId) },
    });
    if (!audit.ok) {
      console.error("[Admin Refunds] audit log write failed after refund action", { refundId, action });
    }

    return json({
      result: data,
      ...(audit.ok ? {} : { auditWarning: "操作已生效，但审计日志写入失败，请通知管理员核查。" }),
    });
  } catch (error) {
    console.error("[Admin Refunds] process failed", error);
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: `refund_${action ?? "unknown"}`,
      module: "orders",
      targetType: "refund",
      targetId: refundId,
      result: "failed",
      errorMessage: error,
    });
    return json({ error: "退款操作失败，请稍后重试。" }, { status: 500 });
  }
}
