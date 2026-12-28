import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  createEsimaccessClient,
  EsimaccessError,
  isEsimaccessAutoPurchaseEnabled,
  isEsimaccessConfigured,
} from "./client";
import {
  buildEsimaccessRequestId,
  ESIMACCESS_SUPPLIER_CODE,
  evaluateEsimaccessDailySpendCap,
  evaluateEsimaccessProfitGuard,
  formatEsimaccessDeliveryBlocks,
  getBeijingDayStartIso,
  isValidEsimaccessPackageCode,
  parseEsimaccessDailyLimitUsd,
  parseEsimaccessFxRate,
  parseEsimaccessLowBalanceThresholdUsd,
  parseEsimaccessMaxOrderQuantity,
  parsePositiveNumber,
} from "./protocol.mjs";
import { resolveEffectivePaidUnitCny } from "../core/effective-paid-unit.mjs";
import {
  isSupplierInsufficientBalanceError,
  notifySupplierInsufficientBalance,
} from "../core/supplier-balance-alert";
import { zeroSupplierSummary } from "../core/supplier-router-core.mjs";
import type { SupplierClaim, SupplierFulfillmentSummary } from "../core/types";

const SHORT_POLL_DELAYS_MS = [1200, 2000, 3000];
const DAILY_COUNTED_STATUSES = ["PENDING", "PROCESSING", "SUBMITTING", "FULFILLED", "UNCERTAIN", "RECONCILIATION"];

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const DAILY_SPEND_QUERY_LIMIT = 500;
const AMOUNT_SCALE = 10_000;

async function loadTodayEsimaccessSpendUsd(service: SupabaseClient): Promise<number> {
  const dayStartIso = getBeijingDayStartIso();
  const { data, error } = await service
    .from("supplier_fulfillment_requests")
    .select("supplier_total_price,status,created_at")
    .eq("supplier", ESIMACCESS_SUPPLIER_CODE)
    .in("status", DAILY_COUNTED_STATUSES)
    .gte("created_at", dayStartIso)
    .limit(DAILY_SPEND_QUERY_LIMIT);
  if (error) {
    throw new Error("ESIMACCESS_DAILY_SPEND_QUERY_FAILED");
  }
  const rows = data ?? [];
  if (rows.length >= DAILY_SPEND_QUERY_LIMIT) {
    // Fail-closed: avoid silent truncation under high volume
    throw new Error("ESIMACCESS_DAILY_SPEND_SCAN_TRUNCATED");
  }
  let totalRaw = 0;
  for (const row of rows) {
    const num = Number((row as Record<string, unknown>).supplier_total_price ?? 0);
    if (Number.isFinite(num) && num > 0) {
      totalRaw += Math.round(num * AMOUNT_SCALE);
    }
  }
  return totalRaw / AMOUNT_SCALE;
}

async function recordEsimaccessOutcome(
  service: SupabaseClient,
  input: {
    orderId: string;
    orderItemId: string;
    requestId: string;
    attemptToken: string | null;
    state: "FULFILLED" | "FAILED" | "UNCERTAIN";
    retryable: boolean;
    code: string | null;
    orderCode: string | null;
    deliveredContent: string | null;
    supplierUnitPrice: number | null;
    supplierTotalPrice: number | null;
    triggerSource: string;
  },
) {
  const { error } = await service.rpc("record_supplier_fulfillment_outcome", {
    p_supplier: ESIMACCESS_SUPPLIER_CODE,
    p_order_id: input.orderId,
    p_order_item_id: input.orderItemId,
    p_request_id: input.requestId,
    p_attempt_token: input.attemptToken,
    p_status: input.state,
    p_retryable: input.retryable,
    p_error_code: input.code,
    p_provider_order_code: input.orderCode,
    p_delivery_content: input.deliveredContent,
    p_supplier_unit_price: input.supplierUnitPrice,
    p_supplier_total_price: input.supplierTotalPrice,
    p_trigger_source: input.triggerSource,
  });
  if (error) {
    console.error("[EsimAccess] record_supplier_fulfillment_outcome failed", {
      orderId: input.orderId,
      orderItemId: input.orderItemId,
      state: input.state,
      message: error.message,
    });
    throw new Error("SUPPLIER_OUTCOME_WRITE_FAILED");
  }
}

async function pollEsimProfilesShort(
  client: ReturnType<typeof createEsimaccessClient>,
  orderNo: string,
  expectedCount: number,
) {
  let latest = await client.queryProfiles({ orderNo, pageNum: 1, pageSize: Math.max(20, expectedCount) });
  let formatted = formatEsimaccessDeliveryBlocks(latest, expectedCount);
  if (formatted.ok || formatted.status === "invalid") {
    return { profiles: latest, formatted };
  }
  for (const delayMs of SHORT_POLL_DELAYS_MS) {
    await sleep(delayMs);
    latest = await client.queryProfiles({ orderNo, pageNum: 1, pageSize: Math.max(20, expectedCount) });
    formatted = formatEsimaccessDeliveryBlocks(latest, expectedCount);
    if (formatted.ok || formatted.status === "invalid") {
      return { profiles: latest, formatted };
    }
  }
  return { profiles: latest, formatted };
}

async function maybeNotifyLowBalance(client: ReturnType<typeof createEsimaccessClient>) {
  const threshold = parseEsimaccessLowBalanceThresholdUsd();
  if (threshold <= 0) return;
  try {
    const bal = await client.getBalance();
    const numericBalance = Number(bal.balance);
    if (Number.isFinite(numericBalance) && numericBalance < threshold) {
      await notifySupplierInsufficientBalance({
        supplierCode: ESIMACCESS_SUPPLIER_CODE,
        supplierName: "红茶 eSIM Access",
        availableBalance: bal.balance,
        currency: bal.currency || "USD",
        reason: `LOW_BALANCE_THRESHOLD (< ${threshold} USD)`,
      });
    }
  } catch {
    // Non-fatal: balance alert must never interrupt fulfilled delivery
  }
}

export async function fulfillEsimaccessOrderWithSupabase(
  service: SupabaseClient,
  orderId: string,
  triggerSource: string,
): Promise<SupplierFulfillmentSummary> {
  const summary = zeroSupplierSummary();
  // Default OFF (1A): requires both global toggle and ESIMACCESS_PURCHASE_ENABLED=true
  if (
    process.env.SUPPLIER_AUTO_PURCHASE_ENABLED !== "true"
    || !isEsimaccessAutoPurchaseEnabled()
    || !isEsimaccessConfigured()
  ) {
    return summary;
  }

  const { data: order, error: orderError } = await service
    .from("orders")
    .select("id,payment_status,status,refund_status,customer_email,total_amount,subtotal,discount_amount,addon_amount")
    .eq("id", orderId)
    .maybeSingle();
  if (orderError || !order) throw new Error("SUPPLIER_ORDER_READ_FAILED");
  if (
    order.payment_status !== "paid"
    || (order.refund_status && order.refund_status !== "none")
    || ["cancelled", "expired", "refunded", "failed"].includes(String(order.status))
  ) {
    return summary;
  }

  const { data: items, error: itemError } = await service
    .from("order_items")
    .select("id,order_id,quantity,unit_price,line_total,delivery_type,delivery_status,product_snapshot")
    .eq("order_id", orderId);
  if (itemError) throw new Error("SUPPLIER_ITEMS_READ_FAILED");

  const targetItems = (items ?? []).filter((item) => {
    if (item.delivery_status === "delivered") return false;
    const snap = asRecord(item.product_snapshot);
    const binding = asRecord(snap.supplier_binding);
    return (
      binding.fulfillment_source === "supplier"
      && String(binding.supplier ?? "").trim() === ESIMACCESS_SUPPLIER_CODE
    );
  });

  if (targetItems.length === 0) return summary;

  const client = createEsimaccessClient();
  const fxRate = parseEsimaccessFxRate();
  const maxQty = parseEsimaccessMaxOrderQuantity();
  const dailyLimitUsd = parseEsimaccessDailyLimitUsd();

  for (const item of targetItems) {
    summary.handled += 1;
    const orderItemId = String(item.id);
    const quantity = Number(item.quantity);
    const snap = asRecord(item.product_snapshot);
    const binding = asRecord(snap.supplier_binding);
    const packageCode = String(binding.supplier_product_id ?? binding.supplier_sku ?? "").trim();
    const requestId = buildEsimaccessRequestId(orderId, orderItemId);

    if (!isValidEsimaccessPackageCode(packageCode) || !Number.isSafeInteger(quantity) || quantity < 1) {
      summary.failed += 1;
      summary.lastErrorCode = "ESIMACCESS_BINDING_INVALID";
      continue;
    }
    if (quantity > maxQty) {
      summary.failed += 1;
      summary.lastErrorCode = "ESIMACCESS_QUANTITY_LIMIT_EXCEEDED";
      continue;
    }

    let claim: SupplierClaim;
    try {
      const { data: claimData, error: claimError } = await service.rpc("claim_supplier_fulfillment", {
        p_supplier: ESIMACCESS_SUPPLIER_CODE,
        p_order_id: orderId,
        p_order_item_id: orderItemId,
        p_request_id: requestId,
        p_supplier_product_id: packageCode,
        p_supplier_sku: packageCode,
        p_trigger_source: triggerSource,
      });
      if (claimError) throw new Error("SUPPLIER_CLAIM_FAILED");
      claim = parseClaim(claimData);
    } catch (claimErr) {
      summary.failed += 1;
      summary.lastErrorCode = claimErr instanceof Error ? claimErr.message : "SUPPLIER_CLAIM_FAILED";
      continue;
    }

    if (claim.action === "NONE") {
      if (["FULFILLED", "DELIVERED"].includes(claim.status.toUpperCase())) {
        summary.fulfilled += 1;
      } else {
        summary.uncertain += 1;
        summary.lastErrorCode = `ESIMACCESS_CLAIM_${claim.status.toUpperCase() || "UNCERTAIN"}`;
      }
      continue;
    }

    let knownOrderNo: string | null = claim.orderCode;
    let knownUnitUsd: number | null = null;
    let knownTotalUsd: number | null = null;

    try {
      if (claim.action === "QUERY" && claim.orderCode) {
        knownOrderNo = claim.orderCode;
      } else {
        // 1. Live package price check
        const pkgs = await client.listPackages({ packageCode, fxRate });
        const matchedPkg = pkgs.find((p) => p.packageCode === packageCode);
        if (!matchedPkg || !matchedPkg.priceUsd || !matchedPkg.priceRaw) {
          await recordEsimaccessOutcome(service, {
            orderId,
            orderItemId,
            requestId,
            attemptToken: claim.attemptToken,
            state: "FAILED",
            retryable: false,
            code: "ESIMACCESS_PACKAGE_NOT_FOUND",
            orderCode: null,
            deliveredContent: null,
            supplierUnitPrice: null,
            supplierTotalPrice: null,
            triggerSource,
          });
          summary.failed += 1;
          summary.lastErrorCode = "ESIMACCESS_PACKAGE_NOT_FOUND";
          continue;
        }

        const liveCostUsd = Number(matchedPkg.priceUsd);
        const proposedTotalUsd = Number((liveCostUsd * quantity).toFixed(4));
        knownUnitUsd = liveCostUsd;
        knownTotalUsd = proposedTotalUsd;

        // 2. Post-coupon net paid profit guard (fail-closed)
        const paidBreakdown = resolveEffectivePaidUnitCny({ order, items, targetItem: item });
        const maxUnitCostUsd = parsePositiveNumber(binding.supplier_max_unit_cost ?? binding.max_unit_cost);
        const profitGuard = evaluateEsimaccessProfitGuard({
          effectivePaidUnitCny: paidBreakdown.effectiveUnitPaidCny,
          liveCostUsd,
          fxRate,
          maxUnitCostUsd,
        });
        if (!profitGuard.allowed) {
          await recordEsimaccessOutcome(service, {
            orderId,
            orderItemId,
            requestId,
            attemptToken: claim.attemptToken,
            state: "FAILED",
            retryable: false,
            code: profitGuard.code,
            orderCode: null,
            deliveredContent: null,
            supplierUnitPrice: liveCostUsd,
            supplierTotalPrice: proposedTotalUsd,
            triggerSource,
          });
          summary.failed += 1;
          summary.lastErrorCode = profitGuard.code;
          continue;
        }

        // 3. Daily spend cap (Beijing day window)
        const spentUsdToday = await loadTodayEsimaccessSpendUsd(service);
        const dailyCap = evaluateEsimaccessDailySpendCap({
          spentUsdToday,
          proposedCostUsd: proposedTotalUsd,
          dailyLimitUsd,
        });
        if (!dailyCap.allowed) {
          await recordEsimaccessOutcome(service, {
            orderId,
            orderItemId,
            requestId,
            attemptToken: claim.attemptToken,
            state: "FAILED",
            retryable: false,
            code: dailyCap.code,
            orderCode: null,
            deliveredContent: null,
            supplierUnitPrice: liveCostUsd,
            supplierTotalPrice: proposedTotalUsd,
            triggerSource,
          });
          summary.failed += 1;
          summary.lastErrorCode = dailyCap.code;
          continue;
        }

        // 4. Live balance check + low-balance alert
        const bal = await client.getBalance();
        const availableUsd = Number(bal.balance);
        if (!Number.isFinite(availableUsd) || availableUsd + 0.0001 < proposedTotalUsd) {
          await notifySupplierInsufficientBalance({
            supplierCode: ESIMACCESS_SUPPLIER_CODE,
            supplierName: "红茶 eSIM Access",
            availableBalance: bal.balance,
            currency: bal.currency || "USD",
            orderId,
            reason: `INSUFFICIENT_FOR_ORDER (need $${proposedTotalUsd.toFixed(4)})`,
          });
          await recordEsimaccessOutcome(service, {
            orderId,
            orderItemId,
            requestId,
            attemptToken: claim.attemptToken,
            state: "FAILED",
            retryable: false,
            code: "ESIMACCESS_INSUFFICIENT_BALANCE",
            orderCode: null,
            deliveredContent: null,
            supplierUnitPrice: liveCostUsd,
            supplierTotalPrice: proposedTotalUsd,
            triggerSource,
          });
          summary.failed += 1;
          summary.lastErrorCode = "ESIMACCESS_INSUFFICIENT_BALANCE";
          continue;
        }

        // 5. Place order with deterministic transactionId (never double-charge)
        const orderRes = await client.orderProfiles({
          transactionId: requestId,
          packageCode,
          count: quantity,
          priceRaw: matchedPkg.priceRaw,
        });
        knownOrderNo = orderRes.orderNo;
        if (orderRes.amountUsd) {
          knownTotalUsd = Number(orderRes.amountUsd);
          knownUnitUsd = quantity > 0 ? Number((knownTotalUsd / quantity).toFixed(4)) : liveCostUsd;
        }
      }

      if (!knownOrderNo) {
        throw new Error("ESIMACCESS_ORDER_NO_MISSING");
      }

      // 6. Short poll /esim/query; never expose qrCodeUrl
      const { formatted } = await pollEsimProfilesShort(client, knownOrderNo, quantity);
      if (formatted.ok && formatted.content) {
        await recordEsimaccessOutcome(service, {
          orderId,
          orderItemId,
          requestId,
          attemptToken: claim.attemptToken,
          state: "FULFILLED",
          retryable: false,
          code: null,
          orderCode: knownOrderNo,
          deliveredContent: formatted.content,
          supplierUnitPrice: knownUnitUsd,
          supplierTotalPrice: knownTotalUsd,
          triggerSource,
        });
        summary.fulfilled += 1;
        void maybeNotifyLowBalance(client);
      } else if (formatted.status === "invalid") {
        // Fail-closed: upstream returned profile(s) without clean white-label LPA
        await recordEsimaccessOutcome(service, {
          orderId,
          orderItemId,
          requestId,
          attemptToken: claim.attemptToken,
          state: "UNCERTAIN",
          retryable: false,
          code: formatted.errorCode || "ESIM_LPA_MISSING",
          orderCode: knownOrderNo,
          deliveredContent: null,
          supplierUnitPrice: knownUnitUsd,
          supplierTotalPrice: knownTotalUsd,
          triggerSource,
        });
        summary.uncertain += 1;
        summary.lastErrorCode = formatted.errorCode || "ESIM_LPA_MISSING";
      } else {
        // Async provisioning still running — keep UNCERTAIN/retryable for webhook or reconcile job
        await recordEsimaccessOutcome(service, {
          orderId,
          orderItemId,
          requestId,
          attemptToken: claim.attemptToken,
          state: "UNCERTAIN",
          retryable: true,
          code: formatted.errorCode || "ESIM_PROFILES_PENDING",
          orderCode: knownOrderNo,
          deliveredContent: null,
          supplierUnitPrice: knownUnitUsd,
          supplierTotalPrice: knownTotalUsd,
          triggerSource,
        });
        summary.uncertain += 1;
        summary.lastErrorCode = formatted.errorCode || "ESIM_PROFILES_PENDING";
      }
    } catch (err) {
      const code =
        err instanceof EsimaccessError
          ? err.code
          : err instanceof Error
            ? err.message
            : "ESIMACCESS_FULFILLMENT_ERROR";
      if (isSupplierInsufficientBalanceError(code) || code === "ESIMACCESS_INSUFFICIENT_BALANCE") {
        void maybeNotifyLowBalance(client);
      }
      const hasOrderNo = Boolean(knownOrderNo);
      const isRetryable = hasOrderNo || (err instanceof EsimaccessError && err.retryable);
      await recordEsimaccessOutcome(service, {
        orderId,
        orderItemId,
        requestId,
        attemptToken: claim.attemptToken,
        state: hasOrderNo || isRetryable ? "UNCERTAIN" : "FAILED",
        retryable: isRetryable,
        code,
        orderCode: knownOrderNo,
        deliveredContent: null,
        supplierUnitPrice: knownUnitUsd,
        supplierTotalPrice: knownTotalUsd,
        triggerSource,
      }).catch(() => undefined);
      if (hasOrderNo || isRetryable) summary.uncertain += 1;
      else summary.failed += 1;
      summary.lastErrorCode = code;
    }
  }

  return summary;
}

/**
 * Reconciles pending/uncertain eSIM Access fulfillment records strictly by
 * querying the authoritative /api/v1/open/esim/query API (never trusting webhook body data).
 */
export async function reconcileEsimaccessOrderWithSupabase(
  service: SupabaseClient,
  input?: {
    orderNo?: string | null;
    transactionId?: string | null;
    limit?: number;
    dryRun?: boolean;
    triggerSource?: string;
  },
): Promise<{
  scanned: number;
  fulfilled: number;
  pending: number;
  failed: number;
  skipped: number;
}> {
  const result = { scanned: 0, fulfilled: 0, pending: 0, failed: 0, skipped: 0 };
  if (!isEsimaccessConfigured()) {
    return result;
  }

  const limit = Math.max(1, Math.min(Number(input?.limit ?? 20) || 20, 50));
  let query = service
    .from("supplier_fulfillment_requests")
    .select("order_id,order_item_id,request_id,provider_order_code,status,supplier_product_id,supplier_unit_price,supplier_total_price")
    .eq("supplier", ESIMACCESS_SUPPLIER_CODE)
    .in("status", ["UNCERTAIN", "PENDING", "PROCESSING", "RECONCILIATION"])
    .not("provider_order_code", "is", null)
    .order("updated_at", { ascending: true })
    .limit(limit);

  if (input?.orderNo) {
    query = query.eq("provider_order_code", input.orderNo.trim());
  } else if (input?.transactionId) {
    query = query.eq("request_id", input.transactionId.trim());
  }

  const { data: rows, error } = await query;
  if (error) {
    throw new Error("ESIMACCESS_RECONCILE_QUERY_FAILED");
  }
  const records = rows ?? [];
  if (input?.dryRun) {
    return { ...result, scanned: records.length, skipped: records.length };
  }

  const client = createEsimaccessClient();
  const triggerSource = input?.triggerSource ?? "esimaccess_reconcile";

  for (const raw of records) {
    const row = raw as Record<string, unknown>;
    result.scanned += 1;
    const orderId = String(row.order_id ?? "").trim();
    const orderItemId = String(row.order_item_id ?? "").trim();
    const requestId = String(row.request_id ?? "").trim();
    const orderNo = String(row.provider_order_code ?? "").trim();
    const productCode = String(row.supplier_product_id ?? "").trim();

    if (!orderId || !orderItemId || !requestId || !orderNo) {
      result.skipped += 1;
      continue;
    }

    try {
      const { data: itemRow } = await service
        .from("order_items")
        .select("quantity,delivery_status")
        .eq("id", orderItemId)
        .eq("order_id", orderId)
        .maybeSingle();
      if (!itemRow || itemRow.delivery_status === "delivered") {
        result.skipped += 1;
        continue;
      }

      const quantity = Math.max(1, Number(itemRow.quantity) || 1);
      const { data: claimData, error: claimError } = await service.rpc("claim_supplier_fulfillment", {
        p_supplier: ESIMACCESS_SUPPLIER_CODE,
        p_order_id: orderId,
        p_order_item_id: orderItemId,
        p_request_id: requestId,
        p_supplier_product_id: productCode || null,
        p_supplier_sku: productCode || null,
        p_trigger_source: triggerSource,
      });
      if (claimError) {
        result.skipped += 1;
        continue;
      }
      const claim = parseClaim(claimData);
      if (claim.action !== "QUERY" || !claim.attemptToken) {
        result.skipped += 1;
        continue;
      }

      const profiles = await client.queryProfiles({ orderNo, pageNum: 1, pageSize: Math.max(20, quantity) });
      const formatted = formatEsimaccessDeliveryBlocks(profiles, quantity);

      if (formatted.ok && formatted.content) {
        await recordEsimaccessOutcome(service, {
          orderId,
          orderItemId,
          requestId,
          attemptToken: claim.attemptToken,
          state: "FULFILLED",
          retryable: false,
          code: null,
          orderCode: orderNo,
          deliveredContent: formatted.content,
          supplierUnitPrice: parsePositiveNumber(row.supplier_unit_price),
          supplierTotalPrice: parsePositiveNumber(row.supplier_total_price),
          triggerSource,
        });
        result.fulfilled += 1;
      } else if (formatted.status === "invalid") {
        await recordEsimaccessOutcome(service, {
          orderId,
          orderItemId,
          requestId,
          attemptToken: claim.attemptToken,
          state: "UNCERTAIN",
          retryable: false,
          code: formatted.errorCode || "ESIM_LPA_MISSING",
          orderCode: orderNo,
          deliveredContent: null,
          supplierUnitPrice: parsePositiveNumber(row.supplier_unit_price),
          supplierTotalPrice: parsePositiveNumber(row.supplier_total_price),
          triggerSource,
        });
        result.failed += 1;
      } else {
        await recordEsimaccessOutcome(service, {
          orderId,
          orderItemId,
          requestId,
          attemptToken: claim.attemptToken,
          state: "UNCERTAIN",
          retryable: true,
          code: formatted.errorCode || "ESIM_PROFILES_PENDING",
          orderCode: orderNo,
          deliveredContent: null,
          supplierUnitPrice: parsePositiveNumber(row.supplier_unit_price),
          supplierTotalPrice: parsePositiveNumber(row.supplier_total_price),
          triggerSource,
        });
        result.pending += 1;
      }
    } catch {
      result.failed += 1;
    }
  }

  return result;
}
