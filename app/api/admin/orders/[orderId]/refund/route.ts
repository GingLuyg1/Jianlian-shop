import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { invalidateDashboardSummaryCache } from "@/lib/admin/dashboard-summary-cache";
import { closeUndeliveredRecordsForRefundedOrder } from "@/lib/orders/refund-closure";
import { computeOrderRefundableProductCap, isValueAddedServiceSchemaMissing } from "@/lib/addons/value-added-service";
import { notifyTelegramRefund } from "@/lib/notifications/telegram";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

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
    refundMethod?: "balance" | "external";
    externalChannel?: "alipay" | "wechat" | "usdt" | "other";
    providerRefundId?: string;
  } | null;

  const refundMethod: "balance" | "external" =
    body?.refundMethod === "external" ? "external" : "balance";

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

    if (!orderCapErr && orderCapRow) {
      const cap = computeOrderRefundableProductCap(orderCapRow as Record<string, unknown>);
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
      if (!orderUserId) {
        return NextResponse.json({ error: "该游客订单暂无关联账户 ID，请在「售后退款」或财务备注中登记。" }, { status: 400 });
      }
      const cap = computeOrderRefundableProductCap(orderRow);
      if (cap.remainingRefundable <= 0) {
        return NextResponse.json({ error: "该订单商品金额已全额退完，不可重复登记退款。" }, { status: 409 });
      }
      const refundAmount = Number((parsedAmount ?? cap.remainingRefundable).toFixed(2));
      if (refundAmount <= 0 || refundAmount > cap.remainingRefundable + 0.0001) {
        return NextResponse.json({ error: `退款金额超出当前可退上限 ¥${cap.remainingRefundable.toFixed(2)}。` }, { status: 400 });
      }

      // Idempotency check by client_request_id
      const { data: existingRefund } = await serviceClient
        .from("refund_requests")
        .select("id,refund_no,approved_amount,status,provider_refund_id,provider_status")
        .eq("user_id", orderUserId)
        .eq("client_request_id", requestId)
        .maybeSingle();
      if (existingRefund) {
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
        // Rollback order state if refund_requests insert failed
        await serviceClient
          .from("orders")
          .update({
            refunded_amount: orderRow.refunded_amount ?? 0,
            refund_status: orderRow.refund_status ?? "none",
            status: orderRow.status,
            payment_status: orderRow.payment_status,
            updated_at: new Date().toISOString(),
          })
          .eq("id", orderId);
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
