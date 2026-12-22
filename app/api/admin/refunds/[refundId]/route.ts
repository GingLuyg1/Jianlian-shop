import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { normalizeRefundError } from "@/lib/refunds/refund-utils";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ refundId: string }> };

const ADMIN_REFUND_DETAIL_SELECT = [
  "id,refund_no,order_id,user_id,status,reason_code,reason_detail,requested_amount,approved_amount,currency,refund_method,provider_status,review_note,user_visible_note,provider_refund_id,reviewed_by,reviewed_at,completed_at,failed_at,created_at,updated_at",
  "orders(id,order_no,status,payment_status,fulfillment_status,payment_method,total_amount,addon_amount,refunded_amount,refund_status,currency,customer_email,created_at,paid_at,order_items(id,product_id,product_name,sku_title,sku_code,quantity,unit_price,line_total,delivery_type,delivery_status))",
  "profiles(email,display_name)",
  "refund_status_logs(id,from_status,to_status,action,note,operator_id,created_at)",
].join(",");

const LEGACY_REFUND_REVIEW_DISABLED_MESSAGE =
  "「售后退款」已收口为纯只读退款记录台账，旧版审核/改状态写接口已停用；请统一前往「订单管理 → 订单详情」发起或补录订单退款。";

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

/**
 * Legacy refund_requests PATCH write endpoint is intentionally disabled (410 Gone).
 * Reason: calling the legacy refund review RPC bypassed non-refundable
 * addon_amount caps, SNPay query-reconciliation locks, and balance_credited_ledger_pending
 * guards. All order refunds must go through POST /api/admin/orders/[orderId]/refund.
 */
export async function PATCH(request: Request, context: RouteContext) {
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) return admin.response;
  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "refund_patch"));
  if (!limit.allowed) return limit.response!;
  const { refundId } = await context.params;

  await writeAdminAuditLog({
    request,
    admin: { id: admin.user.id, email: admin.user.email },
    action: "refund_legacy_patch_disabled",
    module: "orders",
    targetType: "refund",
    targetId: refundId,
    result: "denied",
    errorCode: "LEGACY_REFUND_REVIEW_DISABLED",
    errorMessage: LEGACY_REFUND_REVIEW_DISABLED_MESSAGE,
  });

  return json(
    {
      error: LEGACY_REFUND_REVIEW_DISABLED_MESSAGE,
      code: "LEGACY_REFUND_REVIEW_DISABLED",
    },
    { status: 410 }
  );
}
