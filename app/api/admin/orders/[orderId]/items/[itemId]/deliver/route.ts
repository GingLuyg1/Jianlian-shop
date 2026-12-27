import { NextResponse } from "next/server";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { invalidateDashboardSummaryCache } from "@/lib/admin/dashboard-summary-cache";
import { adminAuthErrorResponse, checkAdminModulePermission, getServerAdminContext } from "@/lib/auth/require-admin";
import { sendOrderDeliveryEmail } from "@/lib/email/order-delivery-email";
import { normalizeOrderItemDeliveryType } from "@/lib/orders/order-fulfillment-status";
import { getOrderErrorMessage } from "@/lib/orders/order-queries";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { dispatchAgentWebhookForOrder } from "@/lib/v1/agent-webhook-service";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    orderId: string;
    itemId: string;
  }>;
};

type AuditAdmin = { id: string; email?: string | null };

function json(body: unknown, init?: ResponseInit) {
  const response = NextResponse.json(body, init);
  response.headers.set("Cache-Control", "no-store, max-age=0");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

function sanitizeDeliverError(error: unknown) {
  const message = getOrderErrorMessage(error, "手动发货失败");
  if (/Could not find|schema cache|PGRST|42883|42P01/i.test(message)) {
    return "订单项交付功能尚未完成数据库初始化，请先执行混合交付 migration。";
  }
  if (message.includes("empty") || message.includes("空")) return "发货内容不能为空";
  if (message.includes("paid") || message.includes("未支付")) return "订单未支付，不能发货";
  if (message.startsWith("该卡密")) return message;
  if (message.includes("duplicate") || message.includes("重复")) return "该订单项已发货完成，不支持重复提交";
  if (message.includes("not found") || message.includes("不存在")) return "订单或订单项不存在";
  return message || "手动发货失败";
}

export async function POST(request: Request, context: RouteContext) {
  let auditAdmin: AuditAdmin | undefined;
  const { orderId, itemId } = await context.params;
  try {
    const admin = await getServerAdminContext();
    if (!admin.ok) {
      await writeAdminAuditLog({
        request,
        action: "deliver_order_item",
        module: "delivery",
        targetType: "order_item",
        targetId: itemId,
        result: "denied",
        errorMessage: admin.message,
      });
      return adminAuthErrorResponse(admin);
    }
    auditAdmin = { id: admin.user.id, email: admin.user.email };
    const deliveryPermission = checkAdminModulePermission(admin.adminAuthorization, "orders.delivery");
    if (!deliveryPermission.ok) {
      await writeAdminAuditLog({
        request,
        admin: auditAdmin,
        action: "deliver_order_item",
        module: "delivery",
        targetType: "order_item",
        targetId: itemId,
        result: "denied",
        errorCode: "ADMIN_MODULE_PERMISSION_DENIED",
        errorMessage: deliveryPermission.message,
      });
      return json({ error: deliveryPermission.message }, { status: deliveryPermission.status });
    }

    const body = (await request.json().catch(() => null)) as { delivery_content?: string; delivery_note?: string | null } | null;
    const deliveryContent = body?.delivery_content?.trim() ?? "";
    const deliveryNote = body?.delivery_note?.trim() || null;
    if (!deliveryContent) {
      await writeAdminAuditLog({
        request,
        admin: auditAdmin,
        action: "deliver_order_item",
        module: "delivery",
        targetType: "order_item",
        targetId: itemId,
        result: "failed",
        errorCode: "empty_delivery_content",
        errorMessage: "发货内容不能为空",
        metadata: { order_id: orderId },
      });
      return json({ error: "发货内容不能为空" }, { status: 400 });
    }

    const serviceClient = getSupabaseServiceRoleClient();
    if (!serviceClient) {
      await writeAdminAuditLog({
        request,
        admin: auditAdmin,
        action: "deliver_order_item",
        module: "delivery",
        targetType: "order_item",
        targetId: itemId,
        result: "failed",
        errorCode: "service_role_unavailable",
        errorMessage: "服务端交付权限未配置",
        metadata: { order_id: orderId },
      });
      return json({ error: "服务端交付权限未配置" }, { status: 503 });
    }

    const [{ data: orderRow, error: orderErr }, { data: itemRow, error: itemErr }] = await Promise.all([
      serviceClient
        .from("orders")
        .select("id,user_id,order_no,status,payment_status,customer_email")
        .eq("id", orderId)
        .maybeSingle(),
      serviceClient
        .from("order_items")
        .select("id,order_id,product_id,sku_id,quantity,delivery_type,delivery_status")
        .eq("id", itemId)
        .eq("order_id", orderId)
        .maybeSingle(),
    ]);

    if (orderErr || !orderRow) {
      return json({ error: "订单不存在" }, { status: 404 });
    }
    if (itemErr || !itemRow) {
      return json({ error: "订单项不存在" }, { status: 404 });
    }
    if (!["paid", "partially_refunded"].includes(String(orderRow.payment_status ?? ""))) {
      return json({ error: "订单未支付，不能发货" }, { status: 409 });
    }
    if (["cancelled", "expired", "refunded", "failed"].includes(String(orderRow.status ?? ""))) {
      return json({ error: "订单已取消、过期、退款或失败，无法发货" }, { status: 409 });
    }

    const normalizedType = normalizeOrderItemDeliveryType(itemRow.delivery_type);
    const { data: atomicResult, error: atomicError } = await serviceClient.rpc(
      "admin_deliver_order_item_override",
      {
        p_order_id: orderId,
        p_order_item_id: itemId,
        p_delivery_content: deliveryContent,
        p_delivery_note: deliveryNote,
        p_operator_id: admin.user.id,
      }
    );

    if (atomicError) {
      const message = sanitizeDeliverError(atomicError);
      const isDuplicate =
        atomicError.code === "23505" ||
        message.includes("重复") ||
        message.includes("已发货完成");
      await writeAdminAuditLog({
        request,
        admin: auditAdmin,
        action: "deliver_order_item",
        module: "delivery",
        targetType: "order_item",
        targetId: itemId,
        result: "failed",
        errorCode: typeof atomicError.code === "string" ? atomicError.code : null,
        errorMessage: message,
        metadata: {
          order_id: orderId,
          override_from: normalizedType !== "manual_delivery" ? normalizedType : undefined,
          has_delivery_content: true,
        },
      });
      return json({ error: message }, { status: isDuplicate ? 409 : 400 });
    }

    const parsedAtomic =
      atomicResult && typeof atomicResult === "object"
        ? (atomicResult as { delivery?: { id?: string } | null; order_completed?: boolean })
        : {};
    const deliveryRecord = parsedAtomic.delivery ?? null;
    const orderCompleted = parsedAtomic.order_completed === true;

    const emailResult = await sendOrderDeliveryEmail(serviceClient, orderId, {
      includeFullContent: true,
      deliveryId: deliveryRecord?.id ? String(deliveryRecord.id) : undefined,
    }).catch(() => ({ sent: false, recipientEmail: null, reason: "send_failed" }));

    await writeAdminAuditLog({
      request,
      admin: auditAdmin,
      action: "deliver_order_item",
      module: "delivery",
      targetType: "order_item",
      targetId: itemId,
      result: "success",
      metadata: {
        order_id: orderId,
        override_from: normalizedType !== "manual_delivery" ? normalizedType : undefined,
        has_delivery_content: true,
        has_delivery_note: Boolean(deliveryNote),
        order_completed: orderCompleted,
        email_sent: emailResult.sent,
        email_reason: emailResult.reason ?? null,
      },
    });

    invalidateDashboardSummaryCache();

    // Non-blocking merchant webhook notification on manual delivery
    void serviceClient
      .from("orders")
      .select("user_id,order_no")
      .eq("id", orderId)
      .maybeSingle()
      .then(({ data: ord }) => {
        if (ord?.user_id && ord?.order_no) {
          return dispatchAgentWebhookForOrder(serviceClient, {
            userId: String(ord.user_id),
            orderId,
            orderNo: String(ord.order_no),
            eventType: "order.delivered",
          });
        }
        return undefined;
      }, () => undefined);

    return json({
      delivery: deliveryRecord,
      orderCompleted,
      emailSent: emailResult.sent,
      recipientEmail: emailResult.recipientEmail ?? null,
      emailReason: emailResult.reason ?? null,
    });
  } catch (error) {
    const message = sanitizeDeliverError(error);
    await writeAdminAuditLog({
      request,
      admin: auditAdmin,
      action: "deliver_order_item",
      module: "delivery",
      targetType: "order_item",
      targetId: itemId,
      result: "failed",
      errorMessage: message,
    });
    return json({ error: message }, { status: 500 });
  }
}
