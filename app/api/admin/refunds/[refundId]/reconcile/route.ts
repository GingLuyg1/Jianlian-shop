import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { invalidateDashboardSummaryCache } from "@/lib/admin/dashboard-summary-cache";
import { computeOrderRefundableProductCap, isValueAddedServiceSchemaMissing } from "@/lib/addons/value-added-service";
import { invalidateServerCache } from "@/lib/cache/server-memory-cache";
import { notifyTelegramRefund } from "@/lib/notifications/telegram";
import { closeUndeliveredRecordsForRefundedOrder } from "@/lib/orders/refund-closure";
import { checkRateLimit, getAdminRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ refundId: string }>;
};

type ReconcileAction = "confirm_external_succeeded" | "mark_external_failed";
type ExternalChannel = "alipay" | "wechat" | "usdt" | "other";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EXTERNAL_CHANNEL_LABELS: Record<ExternalChannel, string> = {
  alipay: "支付宝原路退回",
  wechat: "微信原路退回",
  usdt: "USDT 原路退回",
  other: "外部渠道原路退回",
};

function isMissingFinalizeRefundRpcError(err: { code?: string; message?: string } | null | undefined): boolean {
  const code = String(err?.code ?? "");
  const msg = String(err?.message ?? "").toLowerCase();
  return code === "42883" || code === "PGRST202" || msg.includes("could not find the function");
}

function resolveExternalChannel(
  rawChannel: unknown,
  providerStatus: string | null | undefined,
  paymentMethod: string | null | undefined
): ExternalChannel {
  const explicit = String(rawChannel ?? "").trim().toLowerCase();
  if (explicit === "alipay" || explicit === "wechat" || explicit === "usdt" || explicit === "other") {
    return explicit;
  }
  const ps = String(providerStatus ?? "").trim().toLowerCase();
  if (ps.includes("alipay")) return "alipay";
  if (ps.includes("wechat") || ps.includes("wxpay")) return "wechat";
  if (ps.includes("usdt") || ps.includes("bep20")) return "usdt";
  const pm = String(paymentMethod ?? "").trim().toLowerCase();
  if (pm.startsWith("alipay")) return "alipay";
  if (pm.startsWith("wechat") || pm.startsWith("wxpay")) return "wechat";
  if (pm.startsWith("usdt")) return "usdt";
  return "other";
}

function appendReviewNote(existing: unknown, addition: string): string {
  const prev = typeof existing === "string" ? existing.trim() : "";
  const base = prev ? `${prev.slice(0, 260)}｜` : "";
  return `${base}${addition}`.slice(0, 500);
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

export async function POST(request: Request, context: RouteContext) {
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) return admin.response;

  const limit = checkRateLimit("admin_write", getAdminRateLimitKey(admin.user.id, "refund_reconcile"));
  if (!limit.allowed) return limit.response!;

  const { refundId } = await context.params;
  if (!refundId || !UUID_RE.test(refundId)) {
    return NextResponse.json({ error: "无效的退款单 ID。" }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as {
    action?: unknown;
    confirmText?: unknown;
    note?: unknown;
    providerRefundId?: unknown;
    externalChannel?: unknown;
  } | null;

  const actionRaw = String(body?.action ?? "").trim();
  if (actionRaw !== "confirm_external_succeeded" && actionRaw !== "mark_external_failed") {
    return NextResponse.json({ error: "不支持的人工核销操作类型。" }, { status: 400 });
  }
  const action: ReconcileAction = actionRaw;

  const confirmText = typeof body?.confirmText === "string" ? body.confirmText.trim() : "";
  if (confirmText !== "CONFIRM") {
    return NextResponse.json({ error: "请输入大写 CONFIRM 完成二次确认。" }, { status: 400 });
  }

  const note = typeof body?.note === "string" ? body.note.trim() : "";
  if (note.length < 2 || note.length > 300) {
    return NextResponse.json({ error: "请填写 2–300 字的核实说明。" }, { status: 400 });
  }

  const rawProviderRefundId = typeof body?.providerRefundId === "string" ? body.providerRefundId.trim() : "";
  const inputProviderRefundId = rawProviderRefundId ? rawProviderRefundId.slice(0, 120) : null;

  const serviceClient = getSupabaseServiceRoleClient();
  if (!serviceClient) {
    return NextResponse.json({ error: "服务端权限未配置，无法执行退款人工核销。" }, { status: 503 });
  }

  try {
    const { data: refundRow, error: refundReadErr } = await serviceClient
      .from("refund_requests")
      .select(
        "id,refund_no,order_id,status,refund_method,provider_status,provider_refund_id,requested_amount,approved_amount,currency,review_note"
      )
      .eq("id", refundId)
      .maybeSingle();

    if (refundReadErr) {
      return NextResponse.json({ error: "读取退款单状态失败，请稍后重试。" }, { status: 503 });
    }
    if (!refundRow) {
      return NextResponse.json({ error: "退款单不存在。" }, { status: 404 });
    }

    const refundNo = String(refundRow.refund_no ?? refundId);
    const orderId = String(refundRow.order_id ?? "");
    const currentStatus = String(refundRow.status ?? "").trim().toLowerCase();
    const refundMethod = String(refundRow.refund_method ?? "").trim().toLowerCase();
    const currentProviderStatus = String(refundRow.provider_status ?? "").trim();

    if (currentStatus !== "processing") {
      return NextResponse.json(
        { error: "仅「处理中」状态的退款单支持人工核销，请刷新页面核对最新状态。", code: "REFUND_NOT_PROCESSING" },
        { status: 409 }
      );
    }

    if (refundMethod !== "external" || currentProviderStatus === "balance_credited_ledger_pending") {
      return NextResponse.json(
        {
          error: "该退款单不是外部原路退款（或属于余额账本待核单），禁止使用外部人工核销，请核查财务流水。",
          code: "REFUND_METHOD_NOT_EXTERNAL",
        },
        { status: 409 }
      );
    }

    if (!orderId || !UUID_RE.test(orderId)) {
      return NextResponse.json({ error: "退款单未关联有效订单，无法核销。" }, { status: 409 });
    }

    const { data: orderRow, error: orderReadErr } = await serviceClient
      .from("orders")
      .select("id,order_no,status,payment_status,payment_method,currency,total_amount,addon_amount,refunded_amount,refund_status")
      .eq("id", orderId)
      .maybeSingle();

    if (orderReadErr && !isValueAddedServiceSchemaMissing(orderReadErr)) {
      return NextResponse.json({ error: "读取关联订单失败，请稍后重试。" }, { status: 503 });
    }
    if (!orderRow) {
      return NextResponse.json({ error: "关联订单不存在。" }, { status: 404 });
    }

    const orderNo = String(orderRow.order_no ?? orderId);
    const currency = String(refundRow.currency ?? orderRow.currency ?? "CNY");

    if (action === "mark_external_failed") {
      const nowIso = new Date().toISOString();
      const failNote = appendReviewNote(refundRow.review_note, `管理员人工核销标记失败并解锁：${note}`);

      const { data: updatedRows, error: failUpdateErr } = await serviceClient
        .from("refund_requests")
        .update({
          status: "failed",
          failed_at: nowIso,
          provider_status: "external_manual_marked_failed",
          review_note: failNote,
          updated_at: nowIso,
        })
        .eq("id", refundId)
        .eq("status", "processing")
        .eq("refund_method", "external")
        .or("provider_status.is.null,provider_status.neq.balance_credited_ledger_pending")
        .select("id,refund_no");

      if (failUpdateErr) {
        await writeAdminAuditLog({
          request,
          admin: { id: admin.user.id, email: admin.user.email },
          action: "refund_manual_reconcile_failed",
          module: "orders",
          targetType: "refund",
          targetId: refundId,
          targetLabel: refundNo,
          result: "failed",
          errorCode: "REFUND_FAIL_UPDATE_ERROR",
          errorMessage: failUpdateErr.message ?? "标记失败更新异常",
        });
        return NextResponse.json({ error: "标记退款失败并解锁出错，请稍后重试。" }, { status: 500 });
      }

      if (!Array.isArray(updatedRows) || updatedRows.length !== 1) {
        return NextResponse.json(
          { error: "该退款单状态已发生变化，请刷新列表后重新核对。", code: "REFUND_CONCURRENT_CONFLICT" },
          { status: 409 }
        );
      }

      try {
        await serviceClient.from("refund_status_logs").insert({
          refund_id: refundId,
          order_id: orderId,
          from_status: "processing",
          to_status: "failed",
          operator_id: admin.user.id,
          operator_type: "admin",
          note: failNote,
        });
      } catch {
        // Best-effort status log
      }

      invalidateDashboardSummaryCache();
      invalidateServerCache("admin_badges");

      const resultObj = {
        ok: true,
        refund_no: refundNo,
        order_no: orderNo,
        status: "failed",
        provider_status: "external_manual_marked_failed",
      };

      const audit = await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: "refund_manual_reconcile_failed",
        module: "orders",
        targetType: "refund",
        targetId: refundId,
        targetLabel: refundNo,
        result: "success",
        afterSummary: resultObj,
        metadata: { orderNo, note },
      });

      return NextResponse.json({
        ok: true,
        result: resultObj,
        ...(audit.ok ? {} : { auditWarning: "退款单已标记失败并解锁，但审计日志写入失败，请复核。" }),
      });
    }

    // action === "confirm_external_succeeded"
    const orderPaymentStatus = String(orderRow.payment_status ?? "").trim().toLowerCase();
    const orderStatus = String(orderRow.status ?? "").trim().toLowerCase();
    if (!["paid", "partially_refunded"].includes(orderPaymentStatus) || orderStatus === "refunded") {
      return NextResponse.json(
        { error: "关联订单已全额退款或非已支付状态，无法再次核销为已退款。", code: "ORDER_NOT_REFUNDABLE" },
        { status: 409 }
      );
    }

    const hasAnyDelivered = await hasOrderDeliveredAnyItem(serviceClient, orderId);
    const cap = computeOrderRefundableProductCap(orderRow as Record<string, unknown>, { hasAnyDelivered });
    const confirmedAmount = Number(Number(refundRow.approved_amount ?? refundRow.requested_amount ?? 0).toFixed(2));
    if (!Number.isFinite(confirmedAmount) || confirmedAmount <= 0) {
      return NextResponse.json({ error: "退款单金额无效，无法核销。" }, { status: 400 });
    }
    if (confirmedAmount > cap.remainingRefundable + 0.0001) {
      const message =
        cap.excludedAddonAmount > 0
          ? `核销金额 ¥${confirmedAmount.toFixed(2)} 超出商品可退上限 ¥${cap.remainingRefundable.toFixed(2)}（已自动扣除不可退增值服务费 ¥${cap.excludedAddonAmount.toFixed(2)}）。`
          : `核销金额 ¥${confirmedAmount.toFixed(2)} 超出当前订单可退上限 ¥${cap.remainingRefundable.toFixed(2)}。`;
      return NextResponse.json({ error: message, code: "REFUND_AMOUNT_EXCEEDS_PRODUCT_CAP" }, { status: 400 });
    }

    const existingProviderRefundId =
      typeof refundRow.provider_refund_id === "string" && refundRow.provider_refund_id.trim()
        ? refundRow.provider_refund_id.trim()
        : null;
    const finalProviderRefundId = inputProviderRefundId ?? existingProviderRefundId;

    if (finalProviderRefundId && finalProviderRefundId !== existingProviderRefundId) {
      const { data: dupRef, error: dupErr } = await serviceClient
        .from("refund_requests")
        .select("id,refund_no")
        .eq("provider_refund_id", finalProviderRefundId)
        .neq("id", refundId)
        .maybeSingle();
      if (dupErr) {
        return NextResponse.json({ error: "校验外部退款参考号唯一性失败，请稍后重试。" }, { status: 503 });
      }
      if (dupRef) {
        return NextResponse.json(
          { error: `退款参考号 ${finalProviderRefundId} 已被退款单 ${dupRef.refund_no} 使用，请勿重复核销。` },
          { status: 409 }
        );
      }
    }

    const externalChannel = resolveExternalChannel(
      body?.externalChannel,
      currentProviderStatus,
      typeof orderRow.payment_method === "string" ? orderRow.payment_method : null
    );
    const channelLabel = EXTERNAL_CHANNEL_LABELS[externalChannel];
    const providerStatusText = `external_${externalChannel}_refunded`;
    const isFullByCap = Number((Number(orderRow.refunded_amount ?? 0) + confirmedAmount).toFixed(2)) >= cap.productCap - 0.0001;
    const reconcileNote = appendReviewNote(
      refundRow.review_note,
      `管理员人工核销确认外部已退（${channelLabel}${finalProviderRefundId ? `，参考号：${finalProviderRefundId}` : ""}）：${note}`
    );

    const atomicRpc = await serviceClient.rpc("finalize_order_refund_atomic", {
      p_refund_request_id: refundId,
      p_order_id: orderId,
      p_confirmed_amount: confirmedAmount,
      p_provider_refund_id: finalProviderRefundId,
      p_provider_status: providerStatusText,
      p_full_refund: isFullByCap,
      p_note: reconcileNote,
    });

    if (atomicRpc.error) {
      if (isMissingFinalizeRefundRpcError(atomicRpc.error)) {
        await writeAdminAuditLog({
          request,
          admin: { id: admin.user.id, email: admin.user.email },
          action: "refund_manual_reconcile_succeeded",
          module: "orders",
          targetType: "refund",
          targetId: refundId,
          targetLabel: refundNo,
          result: "failed",
          errorCode: "REFUND_FINALIZE_RPC_UNAVAILABLE",
          errorMessage: atomicRpc.error.message ?? "finalize_order_refund_atomic unavailable",
        });
        return NextResponse.json(
          { error: "原子退款核销函数不可用，已拒绝非原子降级写入，请先检查数据库函数。", code: "REFUND_FINALIZE_RPC_UNAVAILABLE" },
          { status: 503 }
        );
      }

      await writeAdminAuditLog({
        request,
        admin: { id: admin.user.id, email: admin.user.email },
        action: "refund_manual_reconcile_succeeded",
        module: "orders",
        targetType: "refund",
        targetId: refundId,
        targetLabel: refundNo,
        result: "failed",
        errorCode: "ATOMIC_REFUND_FINALIZE_REJECTED",
        errorMessage: atomicRpc.error.message ?? "原子核销被拒绝",
      });
      return NextResponse.json(
        {
          error: `原子退款核销被拒绝（${refundNo}）：${atomicRpc.error.message}。请刷新核对状态，切勿重复退款。`,
          code: "ATOMIC_REFUND_FINALIZE_REJECTED",
        },
        { status: 409 }
      );
    }

    const rpcData = (atomicRpc.data ?? {}) as Record<string, unknown>;
    const isIdempotent = Boolean(rpcData.idempotent);
    const isFull = Boolean(rpcData.full_refund ?? isFullByCap);
    const totalRefundedVal = Number(rpcData.refunded_amount ?? Number(orderRow.refunded_amount ?? 0) + confirmedAmount);

    if (!isIdempotent) {
      try {
        await serviceClient
          .from("refund_requests")
          .update({ review_note: reconcileNote, updated_at: new Date().toISOString() })
          .eq("id", refundId)
          .eq("status", "succeeded");
      } catch {
        // Best-effort note update
      }

      if (isFull) {
        await closeUndeliveredRecordsForRefundedOrder(serviceClient, {
          orderId,
          operatorId: admin.user.id,
          fromStatus: String(orderRow.status ?? ""),
          reason: reconcileNote,
        });
      }

      try {
        await serviceClient.from("refund_status_logs").insert({
          refund_id: refundId,
          order_id: orderId,
          from_status: "processing",
          to_status: "succeeded",
          operator_id: admin.user.id,
          operator_type: "admin",
          note: reconcileNote,
        });
      } catch {
        // Best-effort status log
      }

      try {
        await serviceClient.rpc("sync_referral_commission_for_order", { p_order_id: orderId });
      } catch {
        // Best-effort commission sync
      }

      invalidateDashboardSummaryCache();
      invalidateServerCache("admin_badges");

      void notifyTelegramRefund(
        {
          refundNo,
          orderNo,
          actionLabel: isFull ? `人工核销${channelLabel}（全额）` : `人工核销${channelLabel}（部分）`,
          amount: confirmedAmount,
          currency,
          refundMethod: "external",
          reason: finalProviderRefundId ? `${note}（参考号：${finalProviderRefundId}）` : note,
          operatorEmail: admin.user.email ?? null,
        },
        serviceClient
      ).catch(() => undefined);
    }

    const resultObj = {
      ok: true,
      idempotent: isIdempotent,
      refund_no: refundNo,
      order_no: orderNo,
      status: "succeeded",
      refund_amount: confirmedAmount,
      total_refunded: totalRefundedVal,
      full_refund: isFull,
      provider_status: providerStatusText,
      provider_refund_id: finalProviderRefundId,
    };

    const audit = await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: "refund_manual_reconcile_succeeded",
      module: "orders",
      targetType: "refund",
      targetId: refundId,
      targetLabel: refundNo,
      result: "success",
      afterSummary: resultObj,
      metadata: { orderNo, note, externalChannel, hasProviderRefundId: Boolean(finalProviderRefundId) },
    });

    return NextResponse.json({
      ok: true,
      result: resultObj,
      ...(audit.ok ? {} : { auditWarning: "退款单已人工核销为已完成，但审计日志写入失败，请复核。" }),
    });
  } catch (err) {
    console.error("[Admin Refund Reconcile] unexpected error", err);
    await writeAdminAuditLog({
      request,
      admin: { id: admin.user.id, email: admin.user.email },
      action: action === "mark_external_failed" ? "refund_manual_reconcile_failed" : "refund_manual_reconcile_succeeded",
      module: "orders",
      targetType: "refund",
      targetId: refundId,
      result: "failed",
      errorMessage: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "退款人工核销执行异常，请稍后重试。" }, { status: 500 });
  }
}
