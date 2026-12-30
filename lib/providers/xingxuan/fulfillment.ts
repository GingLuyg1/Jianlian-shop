import "server-only";

import { buildDownstreamOrderNo } from "./order-key";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  createXingxuanClient,
  isXingxuanAutoPurchaseEnabled,
  XingxuanError,
} from "./client";
import { zeroSupplierSummary } from "../core/supplier-router-core.mjs";
import { resolveEffectivePaidUnitCny } from "../core/effective-paid-unit.mjs";
import { autoRefundOrderToBalance } from "@/lib/orders/auto-refund-to-balance";
import {
  isSupplierInsufficientBalanceError,
  notifySupplierInsufficientBalance,
} from "../core/supplier-balance-alert";
import type { SupplierClaim, SupplierFulfillmentSummary } from "../core/types";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function parseClaim(value: unknown): SupplierClaim {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    throw new Error("SUPPLIER_CLAIM_INVALID");
  }
  const data = row as Record<string, unknown>;
  if (!["PURCHASE", "QUERY", "NONE"].includes(String(data.action))) {
    throw new Error("SUPPLIER_CLAIM_INVALID");
  }
  if (typeof data.request_id !== "string" || typeof data.status !== "string") {
    throw new Error("SUPPLIER_CLAIM_INVALID");
  }
  return {
    action: data.action as SupplierClaim["action"],
    requestId: data.request_id,
    attemptToken: typeof data.attempt_token === "string" ? data.attempt_token : null,
    status: data.status,
    orderCode: typeof data.provider_order_code === "string" ? data.provider_order_code : null,
  };
}

function parsePositiveMoney(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function extractMuseInviteCode(note: unknown): string | null {
  if (typeof note !== "string") return null;
  const trimmed = note.trim();
  if (!trimmed) return null;
  const labeled = trimmed.match(/Muse\s*邀请码[：:]\s*([A-Za-z0-9]{6})/i);
  if (labeled?.[1]) return labeled[1].toUpperCase();
  const direct = trimmed.match(/^[A-Za-z0-9]{6}$/);
  if (direct?.[0]) return direct[0].toUpperCase();
  return null;
}

function extractXingxuanDeliveryContent(raw: Record<string, unknown>): string | null {
  const order = Object.keys(asRecord(raw.order)).length > 0 ? asRecord(raw.order) : raw;
  const fulfillment = asRecord(order.fulfillment ?? raw.fulfillment);

  const directTexts = [
    fulfillment.payload,
    fulfillment.delivery_content,
    fulfillment.content,
    order.delivery_content,
    order.fulfillment_payload,
  ];
  for (const val of directTexts) {
    if (typeof val === "string" && val.trim()) return val.trim();
  }

  const listCandidates = [
    fulfillment.cards,
    fulfillment.codes,
    fulfillment.items,
    order.cards,
    order.codes,
    raw.cards,
  ];
  for (const list of listCandidates) {
    if (Array.isArray(list)) {
      const lines = list
        .map((entry) => {
          if (typeof entry === "string") return entry.trim();
          const obj = asRecord(entry);
          const candidate = obj.content ?? obj.card ?? obj.code ?? obj.payload ?? obj.value ?? obj.secret;
          return typeof candidate === "string" ? candidate.trim() : "";
        })
        .filter(Boolean);
      if (lines.length > 0) return lines.join("\n");
    }
  }

  const deliveryData = asRecord(fulfillment.delivery_data ?? order.delivery_data);
  if (Object.keys(deliveryData).length > 0) {
    const lines = Object.entries(deliveryData)
      .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "")
      .map(([k, v]) => `${k}: ${String(v).trim()}`);
    if (lines.length > 0) return lines.join("\n");
  }

  return null;
}

const XINGXUAN_MAILBOX_URL_RE =
  /(?<![a-z0-9./?&=:#;!,~$*+])https:\/\/xingxuanai\.shop\/a\/(?:(?!----)[a-z0-9._%+-])+@[a-z0-9.-]+\.[a-z]{2,}(?=$|[\s"'<>|,;，。；】）)\]]|----)/gi;
const XINGXUAN_DELIVERY_EMAIL_RE =
  /(?<![a-z0-9./?&=;%#!,~$*+])(?:(?!----)[a-z0-9._%+-])+@[a-z0-9.-]+\.[a-z]{2,}(?=$|[\s"'<>|,;，。；：:】）)\]]|----)/gi;
const XINGXUAN_NON_MAILBOX_URL_RE =
  /https?:\/\/(?:[a-z0-9-]+\.)*(?:xingxuan\.si|xingxuanai\.shop)(?:(?!----)[^\s"'<>|【】])*/gi;

function isInsideUrlSegment(source: string, offset: number): boolean {
  const before = source.slice(0, offset);
  const segStart = Math.max(
    before.lastIndexOf(" "),
    before.lastIndexOf("\t"),
    before.lastIndexOf("----") >= 0 ? before.lastIndexOf("----") + 3 : -1,
    before.lastIndexOf("【"),
    before.lastIndexOf("】"),
    before.lastIndexOf("："),
    before.lastIndexOf("|"),
    before.lastIndexOf(",")
  );
  const segment = before.slice(segStart + 1);
  return /(?:https?:\/\/|\/\/|\bwww\.)/i.test(segment);
}

export function sanitizeXingxuanDeliveryContent(raw: string): string {
  const preserved: string[] = [];
  const stash = (match: string) => `__JL_XX_KEEP_${preserved.push(match) - 1}__`;

  let cleaned = raw
    .replace(/<[^>]+>/g, " ")
    .replace(XINGXUAN_MAILBOX_URL_RE, stash)
    .replace(XINGXUAN_DELIVERY_EMAIL_RE, (match, offset: number, source: string) =>
      isInsideUrlSegment(source, offset) ? match : stash(match)
    )
    .replace(XINGXUAN_NON_MAILBOX_URL_RE, "")
    .replace(/星选\s*AI|星选/gi, "")
    .replace(/__JL_XX_KEEP_(\d+)__/g, (_, i) => preserved[Number(i)] ?? "");

  cleaned = cleaned
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned;
}

function sanitizeCustomerDeliveryContent(raw: string): string {
  return sanitizeXingxuanDeliveryContent(raw);
}

function buildMuseBoostCustomerReceipt(input: {
  inviteCode: string;
  quantity: number;
  completed: boolean;
}): string {
  const headline = input.completed
    ? "自动助力任务已提交执行"
    : "自动助力任务已进入自动队列执行";
  return [
    headline,
    `邀请码：${input.inviteCode}`,
    `助力次数：${input.quantity} 次（${input.quantity * 10} 亿 Token）`,
    "说明：助力将按队列陆续自动到账，无需额外兑换操作，请留意 Muse 账户 Token 余额变化。",
  ].join("\n");
}

function extractXingxuanOrderMeta(raw: Record<string, unknown>) {
  const order = Object.keys(asRecord(raw.order)).length > 0 ? asRecord(raw.order) : raw;
  const orderId =
    order.order_id ??
    order.id ??
    order.order_no ??
    raw.order_id ??
    raw.order_no ??
    null;
  const status = String(order.status ?? raw.status ?? "").trim().toLowerCase();
  const totalRaw = order.total_amount ?? order.amount ?? raw.total_amount ?? raw.amount;
  const totalNum = Number(totalRaw);
  const totalPrice = Number.isFinite(totalNum) && totalNum >= 0 ? totalNum : null;
  return {
    upstreamOrderId: orderId !== null && orderId !== undefined && String(orderId).trim() ? String(orderId).trim() : null,
    status,
    totalPrice,
    content: extractXingxuanDeliveryContent(raw),
  };
}

export async function fulfillXingxuanOrderWithSupabase(
  service: SupabaseClient,
  orderId: string,
  triggerSource: string,
): Promise<SupplierFulfillmentSummary> {
  const summary = zeroSupplierSummary();
  if (process.env.SUPPLIER_AUTO_PURCHASE_ENABLED !== "true" || !isXingxuanAutoPurchaseEnabled()) {
    return summary;
  }

  const { data: order, error: orderError } = await service
    .from("orders")
    .select("id,payment_status,status,refund_status,customer_email,customer_note,total_amount,subtotal,discount_amount,addon_amount")
    .eq("id", orderId)
    .maybeSingle();
  if (orderError || !order) throw new Error("SUPPLIER_ORDER_READ_FAILED");
  if (
    order.payment_status !== "paid" ||
    (order.refund_status && order.refund_status !== "none") ||
    ["cancelled", "expired", "refunded", "failed"].includes(String(order.status))
  ) {
    return summary;
  }

  const { data: items, error: itemError } = await service
    .from("order_items")
    .select("id,order_id,quantity,unit_price,line_total,delivery_type,delivery_status,product_snapshot")
    .eq("order_id", orderId);
  if (itemError) throw new Error("SUPPLIER_ITEMS_READ_FAILED");

  const xingxuanItems = (items ?? []).filter((item) => {
    if (item.delivery_status === "delivered") return false;
    const snap = asRecord(item.product_snapshot);
    const binding = asRecord(snap.supplier_binding);
    return (
      binding.fulfillment_source === "supplier" &&
      String(binding.supplier ?? "").trim() === "xingxuan"
    );
  });

  if (xingxuanItems.length === 0) return summary;

  const client = createXingxuanClient();

  for (const item of xingxuanItems) {
    summary.handled += 1;
    const orderItemId = String(item.id);
    const quantity = Number(item.quantity);
    const snap = asRecord(item.product_snapshot);
    const binding = asRecord(snap.supplier_binding);
    const rawProductId = binding.supplier_product_id ?? binding.product_id;
    const rawSkuId = binding.supplier_sku ?? binding.supplier_sku_id ?? binding.sku;
    const skuId = Number(rawSkuId);
    const requestId = `jianlian:${orderId}:${orderItemId}`;

    if (!Number.isSafeInteger(skuId) || skuId < 1 || !Number.isSafeInteger(quantity) || quantity < 1) {
      summary.failed += 1;
      summary.lastErrorCode = "XINGXUAN_BINDING_INVALID";
      continue;
    }

    const inputsMapping = asRecord(binding.inputs_mapping ?? binding.supplier_inputs_mapping);
    let manualFormData: Record<string, unknown> | undefined = undefined;
    if ("invite_code" in inputsMapping || skuId === 2422) {
      const inviteCode = extractMuseInviteCode(order.customer_note);
      if (!inviteCode) {
        summary.needsInput += 1;
        summary.lastErrorCode = "XINGXUAN_INVITE_CODE_REQUIRED";
        continue;
      }
      manualFormData = { invite_code: inviteCode };
    }

    let claim: SupplierClaim;
    try {
      const { data: claimData, error: claimError } = await service.rpc("claim_supplier_fulfillment", {
        p_supplier: "xingxuan",
        p_order_id: orderId,
        p_order_item_id: orderItemId,
        p_request_id: requestId,
        p_supplier_product_id: String(rawProductId ?? skuId).trim(),
        p_supplier_sku: String(rawSkuId ?? skuId).trim(),
        p_trigger_source: triggerSource,
      });
      if (claimError) {
        console.error("[Xingxuan] claim_supplier_fulfillment failed", {
          orderId,
          orderItemId,
          message: claimError.message,
        });
        throw new Error("SUPPLIER_CLAIM_FAILED");
      }
      claim = parseClaim(claimData);
    } catch (claimErr) {
      summary.failed += 1;
      summary.lastErrorCode = claimErr instanceof Error && claimErr.message ? claimErr.message : "SUPPLIER_CLAIM_FAILED";
      continue;
    }

    if (claim.action === "NONE") {
      if (["FULFILLED", "DELIVERED"].includes(claim.status.toUpperCase())) {
        summary.fulfilled += 1;
      } else {
        summary.uncertain += 1;
        summary.lastErrorCode = `XINGXUAN_CLAIM_${claim.status.toUpperCase() || "UNCERTAIN"}`;
      }
      continue;
    }

    const recordOutcome = async (input: {
      state: "FULFILLED" | "FAILED" | "UNCERTAIN";
      retryable: boolean;
      code: string | null;
      orderCode: string | null;
      deliveredContent: string | null;
      supplierTotalPrice: number | null;
      supplierUnitPrice: number | null;
    }) => {
      const { error } = await service.rpc("record_supplier_fulfillment_outcome", {
        p_supplier: "xingxuan",
        p_order_id: orderId,
        p_order_item_id: orderItemId,
        p_request_id: requestId,
        p_attempt_token: claim.attemptToken,
        p_status: input.state,
        p_retryable: input.retryable,
        p_error_code: input.code,
        p_provider_order_code: input.orderCode,
        p_delivery_content: input.deliveredContent,
        p_supplier_unit_price: input.supplierUnitPrice,
        p_supplier_total_price: input.supplierTotalPrice,
        p_trigger_source: triggerSource,
      });
      if (error) {
        console.error("[Xingxuan] record_supplier_fulfillment_outcome failed", {
          orderId,
          orderItemId,
          state: input.state,
          message: error.message,
        });
        throw new Error("SUPPLIER_OUTCOME_WRITE_FAILED");
      }
    };

    let knownOrderCode = claim.orderCode || null;
    try {
      let rawResponse: Record<string, unknown>;
      if (claim.action === "QUERY") {
        if (!claim.orderCode || !/^[0-9]{1,32}$/.test(claim.orderCode)) {
          summary.uncertain += 1;
          summary.lastErrorCode = "XINGXUAN_ORDER_ID_INVALID";
          continue;
        }
        rawResponse = await client.getOrder(claim.orderCode);
      } else {
        // Cost-drift circuit breaker (Fail-Closed): ALWAYS verify live upstream SKU unit price
        // (never fall back to parent detail.price) against frozen supplier_max_unit_cost and order NET PAID unit price.
        const maxUnitCost = parsePositiveMoney(binding.supplier_max_unit_cost ?? binding.max_unit_cost);
        const paidBreakdown = resolveEffectivePaidUnitCny({
          order,
          items,
          targetItem: item,
        });
        const effectivePaidUnitCny = paidBreakdown.effectiveUnitPaidCny;
        const effectiveMaxCost =
          effectivePaidUnitCny <= 0
            ? null
            : maxUnitCost !== null
              ? Math.min(maxUnitCost, effectivePaidUnitCny)
              : effectivePaidUnitCny;
        if (effectiveMaxCost === null) {
          await recordOutcome({
            state: "FAILED",
            retryable: false,
            code: "XINGXUAN_COST_CAP_UNAVAILABLE",
            orderCode: null,
            deliveredContent: null,
            supplierTotalPrice: null,
            supplierUnitPrice: null,
          });
          if (items.length === 1 && Number(order.total_amount ?? 0) > 0) {
            try {
              await autoRefundOrderToBalance(service, {
                orderId,
                amount: Number(order.total_amount),
                requestId: `AUTO-COST-RF:${orderId}:${orderItemId}`,
                reason: "星选AI 成本护栏拦截（XINGXUAN_COST_CAP_UNAVAILABLE），整单未发货自动退回站内余额",
                userVisibleNote: "因通道价格波动触发防亏保护，订单未发货，实付金额已自动全额退回您的站内余额",
              });
            } catch (refundErr) {
              console.warn("[Xingxuan] auto-refund after cost cap block failed", { orderId, orderItemId, refundErr });
            }
          }
          summary.failed += 1;
          summary.lastErrorCode = "XINGXUAN_COST_CAP_UNAVAILABLE";
          continue;
        }
        const detail = await client.getProduct(String(rawProductId ?? skuId).trim());
        const matchedVariant = Array.isArray(detail.skuVariants)
          ? detail.skuVariants.find(
              (v) => String(v.id ?? "") === String(skuId) && v.isActive !== false
            )
          : null;
        if (!matchedVariant) {
          await recordOutcome({
            state: "FAILED",
            retryable: false,
            code: "XINGXUAN_SKU_NOT_FOUND",
            orderCode: null,
            deliveredContent: null,
            supplierTotalPrice: null,
            supplierUnitPrice: null,
          });
          summary.failed += 1;
          summary.lastErrorCode = "XINGXUAN_SKU_NOT_FOUND";
          continue;
        }
        const realtimeUnitCost = parsePositiveMoney(matchedVariant.price);
        if (realtimeUnitCost === null || realtimeUnitCost > effectiveMaxCost + 0.0001) {
          const costErrCode =
            realtimeUnitCost === null ? "XINGXUAN_REALTIME_PRICE_MISSING" : "XINGXUAN_UNIT_COST_EXCEEDED";
          await recordOutcome({
            state: "FAILED",
            retryable: false,
            code: costErrCode,
            orderCode: null,
            deliveredContent: null,
            supplierTotalPrice: null,
            supplierUnitPrice: realtimeUnitCost,
          });
          if (items.length === 1 && Number(order.total_amount ?? 0) > 0) {
            try {
              await autoRefundOrderToBalance(service, {
                orderId,
                amount: Number(order.total_amount),
                requestId: `AUTO-COST-RF:${orderId}:${orderItemId}`,
                reason: `星选AI 成本护栏拦截（${costErrCode}），整单未发货自动退回站内余额`,
                userVisibleNote: "因通道实时成本变动触发防亏保护，订单未发货，实付金额已自动全额退回您的站内余额",
              });
            } catch (refundErr) {
              console.warn("[Xingxuan] auto-refund after cost cap block failed", { orderId, orderItemId, refundErr });
            }
          }
          summary.failed += 1;
          summary.lastErrorCode = costErrCode;
          continue;
        }
        rawResponse = await client.createOrder({
          skuId,
          quantity,
          downstreamOrderNo: buildDownstreamOrderNo(orderId, orderItemId),
          ...(manualFormData ? { manualFormData } : {}),
        });
      }

      let meta = extractXingxuanOrderMeta(rawResponse);

      if (claim.action === "QUERY" && meta.upstreamOrderId && meta.upstreamOrderId !== claim.orderCode) {
        throw new XingxuanError("XINGXUAN_ORDER_ID_INVALID", "星选AI 返回订单不匹配");
      }
      knownOrderCode = meta.upstreamOrderId || knownOrderCode;

      // Brief single poll if upstream created the order and auto-delivery is finishing asynchronously
      if (
        meta.upstreamOrderId &&
        /^[0-9]+$/.test(meta.upstreamOrderId) &&
        !meta.content &&
        !["completed", "delivered", "failed", "cancelled", "refunded"].includes(meta.status)
      ) {
        await new Promise((resolve) => setTimeout(resolve, 1800));
        const polled = await client.getOrder(meta.upstreamOrderId).catch(() => null);
        if (polled) {
          const next = extractXingxuanOrderMeta(polled);
          if (next.upstreamOrderId === meta.upstreamOrderId) meta = next;
        }
      }

      const unitPrice =
        meta.totalPrice !== null && quantity > 0
          ? Number((meta.totalPrice / quantity).toFixed(4))
          : null;

      // For queued services like Muse invite boost (manualFormData), upstream may return
      // status=paid/processing/queued with an order_id and no card key; mark FULFILLED with tracking summary
      // once upstream accepts the order.
      const isFailedStatus = ["failed", "cancelled", "refunded"].includes(meta.status);
      const isCompletedStatus = ["completed", "delivered", "finished", "success"].includes(meta.status);
      const isQueuedBoost = Boolean(manualFormData?.invite_code) && /^[0-9]{1,32}$/.test(meta.upstreamOrderId ?? "");
      const resolvedOrderCode = meta.upstreamOrderId || claim.orderCode || buildDownstreamOrderNo(orderId, orderItemId);

      if (isFailedStatus) {
        const failedCode = `XINGXUAN_ORDER_${meta.status.toUpperCase()}`;
        await recordOutcome({
          state: "FAILED",
          retryable: false,
          code: failedCode,
          orderCode: meta.upstreamOrderId || claim.orderCode || null,
          deliveredContent: null,
          supplierTotalPrice: meta.totalPrice,
          supplierUnitPrice: unitPrice,
        });
        summary.failed += 1;
        summary.lastErrorCode = failedCode;
      } else if (
        isQueuedBoost &&
        (isCompletedStatus || ["paid", "processing", "delivering", "queued"].includes(meta.status))
      ) {
        // Always return clean white-label customer receipt for Muse invite boost;
        // never expose supplier brand, domain, raw upstream HTML, or upstream order IDs to buyers.
        const boostReceipt = buildMuseBoostCustomerReceipt({
          inviteCode: String(manualFormData?.invite_code ?? ""),
          quantity,
          completed: isCompletedStatus,
        });
        await recordOutcome({
          state: "FULFILLED",
          retryable: false,
          code: null,
          orderCode: resolvedOrderCode,
          deliveredContent: boostReceipt,
          supplierTotalPrice: meta.totalPrice,
          supplierUnitPrice: unitPrice,
        });
        summary.fulfilled += 1;
      } else if (!manualFormData?.invite_code && meta.content) {
        const sanitizedContent = sanitizeCustomerDeliveryContent(meta.content);
        if (!sanitizedContent) {
          await recordOutcome({
            state: "UNCERTAIN",
            retryable: false,
            code: "XINGXUAN_DELIVERY_CONTENT_EMPTY_AFTER_SANITIZE",
            orderCode: resolvedOrderCode,
            deliveredContent: null,
            supplierTotalPrice: meta.totalPrice,
            supplierUnitPrice: unitPrice,
          });
          summary.uncertain += 1;
          summary.lastErrorCode = "XINGXUAN_DELIVERY_CONTENT_EMPTY_AFTER_SANITIZE";
          continue;
        }
        await recordOutcome({
          state: "FULFILLED",
          retryable: false,
          code: null,
          orderCode: resolvedOrderCode,
          deliveredContent: sanitizedContent,
          supplierTotalPrice: meta.totalPrice,
          supplierUnitPrice: unitPrice,
        });
        summary.fulfilled += 1;
      } else {
        const pendingCode = manualFormData?.invite_code ? "XINGXUAN_ORDER_PENDING" : "XINGXUAN_DELIVERY_PENDING";
        await recordOutcome({
          state: "UNCERTAIN",
          retryable: Boolean(meta.upstreamOrderId || claim.orderCode),
          code: pendingCode,
          orderCode: meta.upstreamOrderId || claim.orderCode || null,
          deliveredContent: null,
          supplierTotalPrice: meta.totalPrice,
          supplierUnitPrice: unitPrice,
        });
        summary.uncertain += 1;
        summary.lastErrorCode = pendingCode;
      }
    } catch (error) {
      const isXxErr = error instanceof XingxuanError;
      if (isXxErr && error.upstreamOrderId && !knownOrderCode) knownOrderCode = error.upstreamOrderId;
      const code = isXxErr ? error.code : "XINGXUAN_PURCHASE_ERROR";
      const retryable = isXxErr
        ? [
            "XINGXUAN_TIMEOUT",
            "XINGXUAN_NETWORK_ERROR",
            "XINGXUAN_PAYMENT_OUTCOME_UNKNOWN",
            "XINGXUAN_IDEMPOTENCY_CONFLICT",
          ].includes(error.code) || error.status >= 500
        : true;
      const state: "UNCERTAIN" | "FAILED" = retryable ? "UNCERTAIN" : "FAILED";

      try {
        await recordOutcome({
          state,
          retryable: retryable && /^[1-9][0-9]{0,31}$/.test(knownOrderCode ?? ""),
          code,
          orderCode: knownOrderCode,
          deliveredContent: null,
          supplierTotalPrice: null,
          supplierUnitPrice: null,
        });
      } catch {
        // Preserve summary accounting
      }

      if (state === "UNCERTAIN") summary.uncertain += 1;
      else summary.failed += 1;
      summary.lastErrorCode = code;

      if (isSupplierInsufficientBalanceError(error) || /BALANCE|INSUFFICIENT/i.test(code)) {
        void notifySupplierInsufficientBalance({
          supplierCode: "xingxuan",
          supplierName: "星选AI",
          orderId,
          orderItemId,
          productId: String(rawProductId ?? skuId),
          reason: code,
        });
      }
    }
  }

  return summary;
}
