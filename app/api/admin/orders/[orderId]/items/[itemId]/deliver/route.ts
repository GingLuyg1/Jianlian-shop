import { NextResponse } from "next/server";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { getServerAdminContext } from "@/lib/auth/require-admin";
import { sendOrderDeliveryEmail } from "@/lib/email/order-delivery-email";
import { normalizeOrderItemDeliveryType } from "@/lib/orders/order-fulfillment-status";
import { getOrderErrorMessage } from "@/lib/orders/order-queries";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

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
      return json({ error: admin.message }, { status: admin.status });
    }
    auditAdmin = { id: admin.user.id, email: admin.user.email };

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
    if (orderRow.payment_status !== "paid") {
      return json({ error: "订单未支付，不能发货" }, { status: 409 });
    }
    if (["cancelled", "expired", "refunded", "failed"].includes(String(orderRow.status ?? ""))) {
      return json({ error: "订单已取消、过期、退款或失败，无法发货" }, { status: 409 });
    }

    const normalizedType = normalizeOrderItemDeliveryType(itemRow.delivery_type);
    let deliveryRecord: { id?: string } | null = null;

    if (normalizedType === "manual_delivery") {
      const { data, error } = await serviceClient.rpc("admin_deliver_order_item_manual", {
        p_order_id: orderId,
        p_order_item_id: itemId,
        p_delivery_content: deliveryContent,
        p_delivery_note: deliveryNote,
      });

      if (error) {
        const message = sanitizeDeliverError(error);
        await writeAdminAuditLog({
          request,
          admin: auditAdmin,
          action: "deliver_order_item",
          module: "delivery",
          targetType: "order_item",
          targetId: itemId,
          result: "failed",
          errorCode: typeof error.code === "string" ? error.code : null,
          errorMessage: message,
          metadata: { order_id: orderId, has_delivery_content: true },
        });
        return json({ error: message }, { status: 400 });
      }
      deliveryRecord = (data as { id?: string } | null) ?? null;
    } else {
      // Allow admin manual fulfillment override for auto_delivery / physical items that are still pending or failed
      const currentDeliveryStatus = String(itemRow.delivery_status ?? "");
      const { data: existingDelivered } = await serviceClient
        .from("order_deliveries")
        .select("id")
        .eq("order_item_id", itemId)
        .eq("delivery_status", "delivered")
        .limit(1);

      if (
        ["delivered", "not_required"].includes(currentDeliveryStatus) ||
        (Array.isArray(existingDelivered) && existingDelivered.length > 0)
      ) {
        return json({ error: "该订单项已发货完成，不支持重复提交" }, { status: 409 });
      }

      const nowIso = new Date().toISOString();
      const { data: insertedDelivery, error: insertDeliveryErr } = await serviceClient
        .from("order_deliveries")
        .insert({
          order_id: orderId,
          order_item_id: itemId,
          user_id: orderRow.user_id,
          product_id: itemRow.product_id,
          sku_id: itemRow.sku_id,
          delivery_type: "manual_delivery",
          encrypted_content: "stored_in_private_table",
          delivery_status: "delivered",
          delivered_at: nowIso,
          delivery_note: deliveryNote,
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select("id,order_id,order_item_id,delivery_type,delivery_status,delivered_at,delivery_note")
        .single();

      if (insertDeliveryErr || !insertedDelivery?.id) {
        const message = sanitizeDeliverError(insertDeliveryErr);
        await writeAdminAuditLog({
          request,
          admin: auditAdmin,
          action: "deliver_order_item",
          module: "delivery",
          targetType: "order_item",
          targetId: itemId,
          result: "failed",
          errorMessage: message,
          metadata: { order_id: orderId, override_from: normalizedType },
        });
        return json({ error: message }, { status: 500 });
      }

      const { error: secretErr } = await serviceClient.from("digital_delivery_secrets").insert({
        delivery_id: insertedDelivery.id,
        content: deliveryContent,
      });

      if (secretErr) {
        await serviceClient.from("order_deliveries").delete().eq("id", insertedDelivery.id);
        const message = sanitizeDeliverError(secretErr);
        await writeAdminAuditLog({
          request,
          admin: auditAdmin,
          action: "deliver_order_item",
          module: "delivery",
          targetType: "order_item",
          targetId: itemId,
          result: "failed",
          errorMessage: message,
          metadata: { order_id: orderId, override_from: normalizedType },
        });
        return json({ error: "发货内容写入失败，请重试" }, { status: 500 });
      }

      await serviceClient
        .from("order_items")
        .update({
          delivery_status: "delivered",
          delivered_quantity: Number(itemRow.quantity ?? 1) || 1,
          delivery_completed_at: nowIso,
          delivery_status_updated_at: nowIso,
          delivery_failure_reason: null,
        })
        .eq("id", itemId)
        .eq("order_id", orderId);

      try {
        await serviceClient.rpc("refresh_order_fulfillment_status", { p_order_id: orderId });
      } catch {
        // Non-fatal: order status consolidation below guarantees final status consistency
      }

      deliveryRecord = insertedDelivery;
    }

    // Consolidate "delivered" + "completed" into "completed" once all order items are fulfilled
    let orderCompleted = false;
    const { data: allItems } = await serviceClient
      .from("order_items")
      .select("id,delivery_status")
      .eq("order_id", orderId);

    const allFulfilled =
      Array.isArray(allItems) &&
      allItems.length > 0 &&
      allItems.every((entry) => ["delivered", "not_required"].includes(String(entry.delivery_status ?? "")));

    if (allFulfilled) {
      const nowIso = new Date().toISOString();
      const { error: completeErr } = await serviceClient
        .from("orders")
        .update({
          status: "completed",
          fulfillment_status: "delivered",
          completed_at: nowIso,
          processed_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", orderId)
        .eq("payment_status", "paid");

      if (!completeErr) {
        orderCompleted = true;
        if (String(orderRow.status ?? "") !== "completed") {
          await serviceClient.from("order_status_logs").insert({
            order_id: orderId,
            from_status: String(orderRow.status ?? "paid"),
            to_status: "completed",
            operator_id: admin.user.id,
            operator_type: "admin",
            note: "管理员手动发货完成，订单自动更新为已完成",
          });
        }
      }
    }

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
