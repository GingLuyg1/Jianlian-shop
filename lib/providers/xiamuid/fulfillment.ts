import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { buildDownstreamOrderNo } from "@/lib/providers/xingxuan/order-key";
import { autoRefundOrderToBalance } from "@/lib/orders/auto-refund-to-balance";
import { sanitizeCustomerDeliveryText } from "@/lib/orders/sanitize-customer-delivery";
import { resolveEffectivePaidUnitCny } from "../core/effective-paid-unit.mjs";
import {
  isSupplierInsufficientBalanceError,
  notifySupplierInsufficientBalance,
} from "../core/supplier-balance-alert";
import { zeroSupplierSummary } from "../core/supplier-router-core.mjs";
import type { SupplierClaim, SupplierFulfillmentSummary } from "../core/types";
import {
  createXiamuidClient,
  isXiamuidAutoPurchaseEnabled,
  XiamuidError,
  type XiamuidSkuVariant,
} from "./client";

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

export function extractXiamuidDeliveryContent(raw: Record<string, unknown>): string | null {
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

function extractOrderMeta(raw: Record<string, unknown>) {
  const order = Object.keys(asRecord(raw.order)).length > 0 ? asRecord(raw.order) : raw;
  const orderId = order.order_id ?? order.id ?? raw.order_id ?? raw.id;
  const status = String(order.status ?? raw.status ?? "").trim().toLowerCase();
  const totalRaw = order.total_amount ?? order.total_price ?? order.paid_amount ?? raw.total_amount ?? raw.total_price;
  const totalNum = Number(totalRaw);
  const totalPrice = Number.isFinite(totalNum) && totalNum >= 0 ? Number(totalNum.toFixed(4)) : null;

  return {
    upstreamOrderId: orderId !== null && orderId !== undefined && String(orderId).trim() ? String(orderId).trim() : null,
    status,
    totalPrice,
    content: extractXiamuidDeliveryContent(raw),
  };
}

function isVariantOutOfStock(variant: XiamuidSkuVariant, quantity: number): boolean {
  const stockStatus = String(variant.stockStatus ?? "").trim().toLowerCase();
  if (["out_of_stock", "sold_out", "empty", "unavailable"].includes(stockStatus)) {
    return true;
  }
  if (stockStatus === "unlimited") {
    return false;
  }
  if (variant.stockQuantity !== null && variant.stockQuantity !== undefined) {
    const qty = Number(variant.stockQuantity);
    if (Number.isFinite(qty) && qty >= 0 && qty < quantity) {
      return true;
    }
  }
  return false;
}

async function tryAutoRefundSingleItemOrder(
  service: SupabaseClient,
  input: {
    orderId: string;
    orderItemId: string;
    totalItemsCount: number;
    orderTotalAmount: unknown;
    requestId: string;
    reason: string;
    userVisibleNote: string;
  },
) {
  const totalAmount = Number(input.orderTotalAmount ?? 0);
  if (input.totalItemsCount !== 1 || !Number.isFinite(totalAmount) || totalAmount <= 0) {
    return;
  }
  try {
    await autoRefundOrderToBalance(service, {
      orderId: input.orderId,
      amount: totalAmount,
      requestId: input.requestId,
      reason: input.reason,
      userVisibleNote: input.userVisibleNote,
    });
  } catch (refundErr) {
    console.warn("[Xiamuid] auto-refund failed", {
      orderId: input.orderId,
      orderItemId: input.orderItemId,
      requestId: input.requestId,
      message: refundErr instanceof Error ? refundErr.message : "unknown",
    });
  }
}

export async function fulfillXiamuidOrderWithSupabase(
  service: SupabaseClient,
  orderId: string,
  triggerSource: string,
): Promise<SupplierFulfillmentSummary> {
  const summary = zeroSupplierSummary();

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

  const xiamuidItems = (items ?? []).filter((item) => {
    if (item.delivery_status === "delivered") return false;
    const snap = asRecord(item.product_snapshot);
    const binding = asRecord(snap.supplier_binding);
    return (
      binding.fulfillment_source === "supplier" &&
      String(binding.supplier ?? "").trim() === "xiamuid"
    );
  });

  if (xiamuidItems.length === 0) return summary;

  // Fail-closed: default disabled; never send external requests when gate is closed.
  if (!isXiamuidAutoPurchaseEnabled()) {
    summary.handled = xiamuidItems.length;
    summary.uncertain = xiamuidItems.length;
    summary.lastErrorCode = "XIAMUID_AUTO_PURCHASE_DISABLED";
    return summary;
  }

  const client = createXiamuidClient();

  for (const item of xiamuidItems) {
    summary.handled += 1;
    const orderItemId = String(item.id);
    const quantity = Number(item.quantity);
    const snap = asRecord(item.product_snapshot);
    const binding = asRecord(snap.supplier_binding);
    const rawProductId = binding.supplier_product_id ?? binding.product_id;
    const rawSkuId = binding.supplier_sku ?? binding.supplier_sku_id ?? binding.sku;
    const skuId = Number(rawSkuId);
    const requestId = `jianlian:${orderId}:${orderItemId}`;

    if (
      !rawProductId ||
      !Number.isSafeInteger(skuId) ||
      skuId < 1 ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1
    ) {
      summary.failed += 1;
      summary.lastErrorCode = "XIAMUID_BINDING_INVALID";
      continue;
    }

    // Per-item fail-closed gate: global env flag alone must never trigger purchase on items kept disabled.
    if (binding.supplier_auto_purchase_enabled !== true) {
      summary.uncertain += 1;
      summary.lastErrorCode = "XIAMUID_ITEM_AUTO_PURCHASE_DISABLED";
      continue;
    }

    let claim: SupplierClaim;
    try {
      const { data: claimData, error: claimError } = await service.rpc("claim_supplier_fulfillment", {
        p_supplier: "xiamuid",
        p_order_id: orderId,
        p_order_item_id: orderItemId,
        p_request_id: requestId,
        p_supplier_product_id: String(rawProductId).trim(),
        p_supplier_sku: String(rawSkuId).trim(),
        p_trigger_source: triggerSource,
      });
      if (claimError) {
        console.error("[Xiamuid] claim_supplier_fulfillment failed", {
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
        summary.lastErrorCode = `XIAMUID_CLAIM_${claim.status.toUpperCase() || "UNCERTAIN"}`;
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
        p_supplier: "xiamuid",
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
        console.error("[Xiamuid] record_supplier_fulfillment_outcome failed", {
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
          summary.lastErrorCode = "XIAMUID_ORDER_ID_INVALID";
          continue;
        }
        rawResponse = await client.getOrder(claim.orderCode);
      } else {
        // Cost-drift circuit breaker (Fail-Closed): ALWAYS verify live upstream SKU unit price
        // (never fall back to parent detail.price) against frozen supplier_max_unit_cost and net paid unit price.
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
            code: "XIAMUID_COST_CAP_UNAVAILABLE",
            orderCode: null,
            deliveredContent: null,
            supplierTotalPrice: null,
            supplierUnitPrice: null,
          });
          await tryAutoRefundSingleItemOrder(service, {
            orderId,
            orderItemId,
            totalItemsCount: items.length,
            orderTotalAmount: order.total_amount,
            requestId: `AUTO-COST-RF:${orderId}:${orderItemId}`,
            reason: "下木供应链成本护栏拦截（XIAMUID_COST_CAP_UNAVAILABLE），整单未发货自动退回站内余额",
            userVisibleNote: "因通道价格波动触发防亏保护，订单未发货，实付金额已自动全额退回您的站内余额",
          });
          summary.failed += 1;
          summary.lastErrorCode = "XIAMUID_COST_CAP_UNAVAILABLE";
          continue;
        }

        const detail = await client.getProduct(String(rawProductId).trim());
        const matchedVariant = Array.isArray(detail.skuVariants)
          ? detail.skuVariants.find(
              (v) => String(v.id ?? "") === String(skuId) && v.isActive !== false
            )
          : null;
        if (!matchedVariant) {
          await recordOutcome({
            state: "FAILED",
            retryable: false,
            code: "XIAMUID_SKU_NOT_FOUND",
            orderCode: null,
            deliveredContent: null,
            supplierTotalPrice: null,
            supplierUnitPrice: null,
          });
          await tryAutoRefundSingleItemOrder(service, {
            orderId,
            orderItemId,
            totalItemsCount: items.length,
            orderTotalAmount: order.total_amount,
            requestId: `AUTO-SUPPLIER-RF:${orderId}:${orderItemId}`,
            reason: "下木供应链规格已下架或不存在（XIAMUID_SKU_NOT_FOUND），整单未发货自动退回站内余额",
            userVisibleNote: "因当前规格暂不可用，订单未发货，实付金额已自动全额退回您的站内余额",
          });
          summary.failed += 1;
          summary.lastErrorCode = "XIAMUID_SKU_NOT_FOUND";
          continue;
        }

        if (isVariantOutOfStock(matchedVariant, quantity)) {
          await recordOutcome({
            state: "FAILED",
            retryable: false,
            code: "XIAMUID_OUT_OF_STOCK",
            orderCode: null,
            deliveredContent: null,
            supplierTotalPrice: null,
            supplierUnitPrice: parsePositiveMoney(matchedVariant.price),
          });
          await tryAutoRefundSingleItemOrder(service, {
            orderId,
            orderItemId,
            totalItemsCount: items.length,
            orderTotalAmount: order.total_amount,
            requestId: `AUTO-SUPPLIER-RF:${orderId}:${orderItemId}`,
            reason: "下木供应链实时库存不足（XIAMUID_OUT_OF_STOCK），整单未发货自动退回站内余额",
            userVisibleNote: "因当前商品实时库存不足，订单未发货，实付金额已自动全额退回您的站内余额",
          });
          summary.failed += 1;
          summary.lastErrorCode = "XIAMUID_OUT_OF_STOCK";
          continue;
        }

        const realtimeUnitCost = parsePositiveMoney(matchedVariant.price);
        if (realtimeUnitCost === null || realtimeUnitCost > effectiveMaxCost + 0.0001) {
          const costErrCode =
            realtimeUnitCost === null ? "XIAMUID_REALTIME_PRICE_MISSING" : "XIAMUID_UNIT_COST_EXCEEDED";
          await recordOutcome({
            state: "FAILED",
            retryable: false,
            code: costErrCode,
            orderCode: null,
            deliveredContent: null,
            supplierTotalPrice: null,
            supplierUnitPrice: realtimeUnitCost,
          });
          await tryAutoRefundSingleItemOrder(service, {
            orderId,
            orderItemId,
            totalItemsCount: items.length,
            orderTotalAmount: order.total_amount,
            requestId: `AUTO-COST-RF:${orderId}:${orderItemId}`,
            reason: `下木供应链成本护栏拦截（${costErrCode}），整单未发货自动退回站内余额`,
            userVisibleNote: "因通道实时成本变动触发防亏保护，订单未发货，实付金额已自动全额退回您的站内余额",
          });
          summary.failed += 1;
          summary.lastErrorCode = costErrCode;
          continue;
        }

        rawResponse = await client.createOrder({
          skuId,
          quantity,
          downstreamOrderNo: buildDownstreamOrderNo(orderId, orderItemId),
        });
      }

      const meta = extractOrderMeta(rawResponse);
      if (meta.upstreamOrderId) knownOrderCode = meta.upstreamOrderId;
      const unitPrice =
        meta.totalPrice !== null && quantity > 0 ? Number((meta.totalPrice / quantity).toFixed(4)) : null;

      const isFailedStatus = ["failed", "cancelled", "refunded"].includes(meta.status);
      const resolvedOrderCode = meta.upstreamOrderId || claim.orderCode || buildDownstreamOrderNo(orderId, orderItemId);

      if (isFailedStatus) {
        const failedCode = `XIAMUID_ORDER_${meta.status.toUpperCase()}`;
        await recordOutcome({
          state: "FAILED",
          retryable: false,
          code: failedCode,
          orderCode: meta.upstreamOrderId || claim.orderCode || null,
          deliveredContent: null,
          supplierTotalPrice: meta.totalPrice,
          supplierUnitPrice: unitPrice,
        });
        await tryAutoRefundSingleItemOrder(service, {
          orderId,
          orderItemId,
          totalItemsCount: items.length,
          orderTotalAmount: order.total_amount,
          requestId: `AUTO-SUPPLIER-RF:${orderId}:${orderItemId}`,
          reason: `下木供应链订单明确失败（${failedCode}），整单未发货自动退回站内余额`,
          userVisibleNote: "因通道出货失败，订单未发货，实付金额已自动全额退回您的站内余额",
        });
        summary.failed += 1;
        summary.lastErrorCode = failedCode;
      } else if (meta.content) {
        const sanitizedContent = sanitizeCustomerDeliveryText(meta.content);
        if (!sanitizedContent || !sanitizedContent.trim()) {
          await recordOutcome({
            state: "UNCERTAIN",
            retryable: false,
            code: "XIAMUID_DELIVERY_CONTENT_EMPTY_AFTER_SANITIZE",
            orderCode: resolvedOrderCode,
            deliveredContent: null,
            supplierTotalPrice: meta.totalPrice,
            supplierUnitPrice: unitPrice,
          });
          summary.uncertain += 1;
          summary.lastErrorCode = "XIAMUID_DELIVERY_CONTENT_EMPTY_AFTER_SANITIZE";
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

        // Post-purchase low-balance alert (< ¥20 default), non-blocking so delivery never stalls.
        const lowBalanceThreshold = Number(process.env.XIAMUID_LOW_BALANCE_THRESHOLD_CNY) || 20;
        void client
          .getBalance()
          .then((bal) => {
            const numericBalance = Number(bal.balance);
            if (Number.isFinite(numericBalance) && numericBalance < lowBalanceThreshold) {
              return notifySupplierInsufficientBalance({
                supplierCode: "xiamuid",
                supplierName: "下木供应链",
                availableBalance: bal.balance,
                currency: bal.currency || "CNY",
                reason: `LOW_BALANCE_THRESHOLD (< ${lowBalanceThreshold} CNY)`,
              });
            }
          })
          .catch(() => {
            // Non-fatal: balance alert check must never impact fulfilled delivery.
          });
      } else {
        await recordOutcome({
          state: "UNCERTAIN",
          retryable: Boolean(meta.upstreamOrderId || claim.orderCode),
          code: "XIAMUID_DELIVERY_PENDING",
          orderCode: meta.upstreamOrderId || claim.orderCode || null,
          deliveredContent: null,
          supplierTotalPrice: meta.totalPrice,
          supplierUnitPrice: unitPrice,
        });
        summary.uncertain += 1;
        summary.lastErrorCode = "XIAMUID_DELIVERY_PENDING";
      }
    } catch (error) {
      const isXmErr = error instanceof XiamuidError;
      if (isXmErr && error.upstreamOrderId && !knownOrderCode) knownOrderCode = error.upstreamOrderId;
      const code = isXmErr ? error.code : "XIAMUID_PURCHASE_ERROR";
      const retryable = isXmErr
        ? [
            "XIAMUID_TIMEOUT",
            "XIAMUID_NETWORK_ERROR",
            "XIAMUID_PAYMENT_OUTCOME_UNKNOWN",
            "XIAMUID_IDEMPOTENCY_CONFLICT",
          ].includes(error.code) ||
          error.status === 408 ||
          error.status === 429 ||
          error.status >= 500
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

      if (state === "FAILED" && !knownOrderCode) {
        await tryAutoRefundSingleItemOrder(service, {
          orderId,
          orderItemId,
          totalItemsCount: items.length,
          orderTotalAmount: order.total_amount,
          requestId: `AUTO-SUPPLIER-RF:${orderId}:${orderItemId}`,
          reason: `下木供应链明确拒单（${code}），整单未发货自动退回站内余额`,
          userVisibleNote: "因通道暂不可用未能出货，订单未发货，实付金额已自动全额退回您的站内余额",
        });
      }

      if (state === "UNCERTAIN") summary.uncertain += 1;
      else summary.failed += 1;
      summary.lastErrorCode = code;

      if (isSupplierInsufficientBalanceError(error) || /BALANCE|INSUFFICIENT/i.test(code)) {
        void notifySupplierInsufficientBalance({
          supplierCode: "xiamuid",
          supplierName: "下木供应链",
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
