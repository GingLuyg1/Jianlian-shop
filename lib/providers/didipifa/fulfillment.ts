import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  createDidipifaClient,
  DidipifaError,
  isDidipifaAutoPurchaseEnabled,
  type DidipifaOrderResult,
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

function formatDidipifaCards(result: DidipifaOrderResult): string | null {
  const cleaned = result.cards.map((c) => c.trim()).filter(Boolean);
  if (cleaned.length === 0) return null;
  return cleaned.join("\n");
}

function parseNumericMoney(value: string | null): number | null {
  if (!value) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function parsePositiveMoney(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export async function fulfillDidipifaOrderWithSupabase(
  service: SupabaseClient,
  orderId: string,
  triggerSource: string,
): Promise<SupplierFulfillmentSummary> {
  const summary = zeroSupplierSummary();
  if (process.env.SUPPLIER_AUTO_PURCHASE_ENABLED !== "true" || !isDidipifaAutoPurchaseEnabled()) {
    return summary;
  }

  const { data: order, error: orderError } = await service
    .from("orders")
    .select("id,payment_status,status,refund_status,customer_email,total_amount,subtotal,discount_amount,addon_amount")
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

  const didipifaItems = (items ?? []).filter((item) => {
    if (item.delivery_status === "delivered") return false;
    const snap = asRecord(item.product_snapshot);
    const binding = asRecord(snap.supplier_binding);
    return (
      binding.fulfillment_source === "supplier" &&
      String(binding.supplier ?? "").trim() === "didipifa"
    );
  });

  if (didipifaItems.length === 0) return summary;

  const client = createDidipifaClient();

  for (const item of didipifaItems) {
    summary.handled += 1;
    const orderItemId = String(item.id);
    const quantity = Number(item.quantity);
    const snap = asRecord(item.product_snapshot);
    const binding = asRecord(snap.supplier_binding);
    const rawGoodsId = binding.supplier_product_id ?? binding.product_id ?? binding.goods_id;
    const rawSku = binding.supplier_sku ?? binding.sku ?? null;
    const goodsId = Number(rawGoodsId);
    const requestId = `jianlian:${orderId}:${orderItemId}`;

    if (!Number.isSafeInteger(goodsId) || goodsId < 1 || !Number.isSafeInteger(quantity) || quantity < 1) {
      summary.failed += 1;
      summary.lastErrorCode = "DIDIPIFA_BINDING_INVALID";
      continue;
    }

    let claim: SupplierClaim;
    try {
      const { data: claimData, error: claimError } = await service.rpc("claim_supplier_fulfillment", {
        p_supplier: "didipifa",
        p_order_id: orderId,
        p_order_item_id: orderItemId,
        p_request_id: requestId,
        p_supplier_product_id: String(goodsId),
        p_supplier_sku: rawSku ? String(rawSku).trim() || null : null,
        p_trigger_source: triggerSource,
      });
      if (claimError) {
        console.error("[Didipifa] claim_supplier_fulfillment failed", {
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
        summary.lastErrorCode = `DIDIPIFA_CLAIM_${claim.status.toUpperCase() || "UNCERTAIN"}`;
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
        p_supplier: "didipifa",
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
        console.error("[Didipifa] record_supplier_fulfillment_outcome failed", {
          orderId,
          orderItemId,
          state: input.state,
          message: error.message,
        });
        throw new Error("SUPPLIER_OUTCOME_WRITE_FAILED");
      }
    };

    try {
      let result: DidipifaOrderResult;
      if (claim.action === "QUERY" && claim.orderCode) {
        result = await client.getOrder(claim.orderCode);
      } else {
        // Cost-drift circuit breaker (Fail-Closed): ALWAYS verify live upstream unit price
        // against frozen supplier_max_unit_cost and the order's actual NET PAID unit price (post-coupon, ex-addon).
        const rawMaxCost = binding.supplier_max_unit_cost ?? binding.max_unit_cost;
        const maxUnitCost = parsePositiveMoney(rawMaxCost);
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
            code: "DIDIPIFA_COST_CAP_UNAVAILABLE",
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
                reason: "滴滴批发网成本护栏拦截（DIDIPIFA_COST_CAP_UNAVAILABLE），整单未发货自动退回站内余额",
                userVisibleNote: "因通道价格波动触发防亏保护，订单未发货，实付金额已自动全额退回您的站内余额",
              });
            } catch (refundErr) {
              console.warn("[Didipifa] auto-refund after cost cap block failed", { orderId, orderItemId, refundErr });
            }
          }
          summary.failed += 1;
          summary.lastErrorCode = "DIDIPIFA_COST_CAP_UNAVAILABLE";
          continue;
        }
        const detail = await client.getProduct(goodsId);
        const realtimeUnitCost = parsePositiveMoney(detail.price);
        if (realtimeUnitCost === null || realtimeUnitCost > effectiveMaxCost + 0.0001) {
          const costErrCode =
            realtimeUnitCost === null ? "DIDIPIFA_REALTIME_PRICE_MISSING" : "DIDIPIFA_UNIT_COST_EXCEEDED";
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
                reason: `滴滴批发网成本护栏拦截（${costErrCode}），整单未发货自动退回站内余额`,
                userVisibleNote: "因通道实时成本变动触发防亏保护，订单未发货，实付金额已自动全额退回您的站内余额",
              });
            } catch (refundErr) {
              console.warn("[Didipifa] auto-refund after cost cap block failed", { orderId, orderItemId, refundErr });
            }
          }
          summary.failed += 1;
          summary.lastErrorCode = costErrCode;
          continue;
        }
        // Didipifa POST /orders is strictly idempotent on request_id, so re-submitting
        // with the exact same request_id safely replays the existing order without double-charging.
        result = await client.createOrder({
          goodsId,
          quantity,
          requestId,
        });
      }

      const content = formatDidipifaCards(result);
      const totalPrice = parseNumericMoney(result.totalAmount);
      const unitPrice = totalPrice !== null && quantity > 0 ? Number((totalPrice / quantity).toFixed(4)) : null;
      const statusLower = String(result.status ?? "").trim().toLowerCase();

      if (["failed", "cancelled", "canceled", "refunded", "closed"].includes(statusLower)) {
        const failedCode = `DIDIPIFA_ORDER_${statusLower.toUpperCase()}`;
        await recordOutcome({
          state: "FAILED",
          retryable: false,
          code: failedCode,
          orderCode: result.orderSn || claim.orderCode || null,
          deliveredContent: null,
          supplierTotalPrice: totalPrice,
          supplierUnitPrice: unitPrice,
        });
        summary.failed += 1;
        summary.lastErrorCode = failedCode;
      } else if (statusLower === "completed" && content) {
        await recordOutcome({
          state: "FULFILLED",
          retryable: false,
          code: null,
          orderCode: result.orderSn || claim.orderCode || requestId,
          deliveredContent: content,
          supplierTotalPrice: totalPrice,
          supplierUnitPrice: unitPrice,
        });
        summary.fulfilled += 1;

        // Post-purchase low-balance alert (< ¥20 default), non-blocking so delivery never stalls
        const lowBalanceThreshold = Number(process.env.DIDIPIFA_LOW_BALANCE_THRESHOLD_CNY) || 20;
        void client
          .getBalance()
          .then((bal) => {
            const numericBalance = Number(bal.balance);
            if (Number.isFinite(numericBalance) && numericBalance < lowBalanceThreshold) {
              return notifySupplierInsufficientBalance({
                supplierCode: "didipifa",
                supplierName: "滴滴批发网",
                availableBalance: bal.balance,
                currency: bal.currency || "CNY",
                reason: `LOW_BALANCE_THRESHOLD (< ${lowBalanceThreshold} CNY)`,
              });
            }
          })
          .catch(() => {
            // Non-fatal: balance alert check must never impact fulfilled delivery
          });
      } else {
        const pendingCode = content ? "DIDIPIFA_ORDER_PENDING" : "DIDIPIFA_CARDS_EMPTY";
        await recordOutcome({
          state: "UNCERTAIN",
          retryable: true,
          code: pendingCode,
          orderCode: result.orderSn || claim.orderCode || null,
          deliveredContent: null,
          supplierTotalPrice: totalPrice,
          supplierUnitPrice: unitPrice,
        });
        summary.uncertain += 1;
        summary.lastErrorCode = pendingCode;
      }
    } catch (error) {
      const isDidipifaErr = error instanceof DidipifaError;
      const code = isDidipifaErr ? error.code : "DIDIPIFA_PURCHASE_ERROR";
      const retryable = isDidipifaErr
        ? [
            "DIDIPIFA_TIMEOUT",
            "DIDIPIFA_NETWORK_ERROR",
            "DIDIPIFA_RATE_LIMITED",
            "DIDIPIFA_IDEMPOTENCY_CONFLICT",
          ].includes(error.code) || error.status >= 500
        : true;
      const state: "UNCERTAIN" | "FAILED" = retryable ? "UNCERTAIN" : "FAILED";

      try {
        await recordOutcome({
          state,
          retryable,
          code,
          orderCode: claim.orderCode || null,
          deliveredContent: null,
          supplierTotalPrice: null,
          supplierUnitPrice: null,
        });
      } catch {
        // Preserve summary accounting even if outcome write fails
      }

      if (state === "UNCERTAIN") summary.uncertain += 1;
      else summary.failed += 1;
      summary.lastErrorCode = code;

      if (isSupplierInsufficientBalanceError(error) || code === "DIDIPIFA_PURCHASE_FAILED") {
        void notifySupplierInsufficientBalance({
          supplierCode: "didipifa",
          supplierName: "滴滴批发网",
          orderId,
          orderItemId,
          productId: String(goodsId),
          reason: code,
        });
      }
    }
  }

  return summary;
}
