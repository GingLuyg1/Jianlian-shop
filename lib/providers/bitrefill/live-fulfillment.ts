import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createBitrefillLiveClient,
  resolveBitrefillPackageUsdCost,
} from "./live-client.mjs";
import { zeroSupplierSummary } from "../core/supplier-router-core.mjs";
import { resolveEffectivePaidUnitCny } from "../core/effective-paid-unit.mjs";
import type { SupplierFulfillmentSummary } from "../core/types";
import { notifySupplierInsufficientBalance } from "../core/supplier-balance-alert";
import { resolveStorefrontUsdtRate } from "../../payments/storefront-usdt-rate";
import { notifyBitrefillCostAnomaly } from "./cost-sync-service";
import {
  BITREFILL_DAILY_SPEND_COUNTED_STATUSES,
  BITREFILL_MAX_ORDER_QUANTITY,
  evaluateBitrefillDailySpendCap,
  evaluateBitrefillDailyUnitCap,
  getBeijingDayStartIso,
  parseBitrefillDailyLimitUnits,
  parseBitrefillDailyLimitUsd,
} from "./daily-spend-cap.mjs";

const AUTO_DELIVERY_TYPES = new Set(["automatic", "auto", "card", "account", "auto_delivery"]);
const DEFAULT_POLL_DELAYS_MS = [2000, 2500, 3000, 3000, 3500, 3500, 4000, 4000, 4500];
const BITREFILL_MAX_CART_ITEMS = BITREFILL_MAX_ORDER_QUANTITY;
export const BITREFILL_LINK_ONLY_ERROR_CODE = "BITREFILL_LINK_ONLY_REDEMPTION_MANUAL_REVIEW";
export const BITREFILL_ESIM_LPA_MISSING_ERROR_CODE = "BITREFILL_ESIM_LPA_MISSING_MANUAL_REVIEW";

export type BitrefillDeliveryKind = "esim_new" | null;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function normalizeBitrefillDeliveryKind(raw: unknown): BitrefillDeliveryKind {
  return String(raw ?? "").trim().toLowerCase() === "esim_new" ? "esim_new" : null;
}

export function assertBitrefillRecipientTypeAllowed(
  detail: { recipientType?: unknown; hasRequiredRecipientFields?: unknown } | null | undefined,
  options?: { deliveryKind?: string | null }
): void {
  const normalized = String(detail?.recipientType ?? "").trim().toLowerCase();
  if (normalized === "none") return;
  if (
    normalizeBitrefillDeliveryKind(options?.deliveryKind) === "esim_new"
    && normalized === "mixed"
    && detail?.hasRequiredRecipientFields !== true
  ) {
    return;
  }
  const suffix = detail?.hasRequiredRecipientFields === true && normalized === "mixed"
    ? "mixed_requires_recipient_fields"
    : normalized || "unknown";
  throw new Error(`BITREFILL_UNSUPPORTED_RECIPIENT_TYPE:${suffix}`);
}

type BitrefillOrderCandidate = {
  orderId: string;
  orderItemId: string;
  productId: string;
  skuId: string | null;
  quantity: number;
  unitPriceCny: number;
  listedUnitPriceCny: number;
  lineTotalCny: number;
  effectiveDiscountRatio: number;
  discountApplied: boolean;
  supplierProductId: string;
  supplierSku: string;
  maxUnitCostUsd: number | null;
  deliveryKind: BitrefillDeliveryKind;
  bindingRaw: Record<string, unknown>;
};

function createBitrefillLogicalKey(orderId: string, orderItemId: string) {
  return `jianlian:${orderId}:${orderItemId}`;
}

function getUsdCnyRate(env: NodeJS.ProcessEnv): number {
  const raw = Number(env.BITREFILL_USD_CNY_RATE ?? env.CNY_USDT_FIXED_RATE ?? 7.0);
  return Number.isFinite(raw) && raw > 0 ? raw : 7.0;
}

async function resolveLiveBitrefillUsdCnyRate(
  service: SupabaseClient,
  env: NodeJS.ProcessEnv
): Promise<number> {
  // Prefer the exact daily Binance C2C / recharge_daily_rates rate used to price Bitrefill SKUs
  // so recorded supplier CNY cost matches retail pricing & real USDT settlement cost.
  try {
    const resolved = await resolveStorefrontUsdtRate({ service });
    if (Number.isFinite(resolved?.rate) && resolved.rate >= 5 && resolved.rate <= 12) {
      return resolved.rate;
    }
  } catch {
    // Fall back to explicit env rate when DB/network lookup fails
  }
  return getUsdCnyRate(env);
}

function isLiveEnabled(env: NodeJS.ProcessEnv): boolean {
  return (
    env.SUPPLIER_AUTO_PURCHASE_ENABLED === "true"
    && env.BITREFILL_REAL_PURCHASE_ENABLED === "true"
    && Boolean(env.BITREFILL_API_KEY?.trim())
  );
}

export async function loadBitrefillDailyUsage(
  service: SupabaseClient,
  dayStartIso: string
): Promise<{ spentTodayUsd: number; purchasedUnitsToday: number }> {
  const { data: attempts, error: attemptsErr } = await service
    .from("supplier_purchase_attempts")
    .select("id")
    .eq("supplier", "bitrefill")
    .in("status", [...BITREFILL_DAILY_SPEND_COUNTED_STATUSES])
    .gte("created_at", dayStartIso);
  if (attemptsErr) {
    throw new Error(`BITREFILL_DAILY_SPEND_QUERY_FAILED:${attemptsErr.message}`);
  }
  const attemptIds = (attempts ?? []).map((row) => String(row.id)).filter(Boolean);
  if (attemptIds.length === 0) return { spentTodayUsd: 0, purchasedUnitsToday: 0 };

  let totalCents = 0;
  let totalUnits = 0;
  const CHUNK_SIZE = 200;
  for (let i = 0; i < attemptIds.length; i += CHUNK_SIZE) {
    const chunk = attemptIds.slice(i, i + CHUNK_SIZE);
    const { data: items, error: itemsErr } = await service
      .from("supplier_purchase_attempt_items")
      .select("quoted_unit_cost,frozen_currency")
      .in("attempt_id", chunk);
    if (itemsErr) {
      throw new Error(`BITREFILL_DAILY_SPEND_ITEMS_FAILED:${itemsErr.message}`);
    }
    for (const item of items ?? []) {
      totalUnits += 1;
      if (String(item.frozen_currency ?? "USD").toUpperCase() !== "USD") continue;
      const unitCost = Number(item.quoted_unit_cost ?? 0);
      if (Number.isFinite(unitCost) && unitCost > 0) {
        totalCents += Math.round(unitCost * 100);
      }
    }
  }
  return {
    spentTodayUsd: Number((totalCents / 100).toFixed(2)),
    purchasedUnitsToday: totalUnits,
  };
}

export async function loadBitrefillSpentTodayUsd(service: SupabaseClient, dayStartIso: string): Promise<number> {
  const usage = await loadBitrefillDailyUsage(service, dayStartIso);
  return usage.spentTodayUsd;
}

export async function freezeBitrefillOrderBinding(
  service: SupabaseClient | null,
  input: { orderId: string; productId: string; skuId: string | null },
  env: NodeJS.ProcessEnv = process.env
): Promise<void> {
  if (!service || !isLiveEnabled(env)) return;

  const skuMeta = input.skuId
    ? ((await service.from("product_skus").select("metadata").eq("id", input.skuId).maybeSingle()).data?.metadata as Record<string, unknown> | null)
    : null;
  const prodMeta = (await service.from("products").select("metadata").eq("id", input.productId).maybeSingle()).data?.metadata as Record<string, unknown> | null;

  const supplier = String(skuMeta?.supplier ?? prodMeta?.supplier ?? "").trim();
  if (supplier !== "bitrefill") return;

  const autoEnabled = skuMeta?.supplier_auto_purchase_enabled ?? prodMeta?.supplier_auto_purchase_enabled;
  if (autoEnabled !== true) return;

  const supplierProductId = String(skuMeta?.supplier_product_id ?? prodMeta?.supplier_product_id ?? "").trim();
  const supplierSku = String(skuMeta?.supplier_sku ?? prodMeta?.supplier_sku ?? "").trim();
  if (!supplierProductId || !supplierSku) return;

  const maxUnitCost = skuMeta?.supplier_max_unit_cost ?? prodMeta?.supplier_max_unit_cost ?? null;
  const deliveryKind = normalizeBitrefillDeliveryKind(
    skuMeta?.bitrefill_delivery_kind ?? prodMeta?.bitrefill_delivery_kind
  );

  const { data: items } = await service
    .from("order_items")
    .select("id,product_snapshot")
    .eq("order_id", input.orderId);

  for (const item of items ?? []) {
    const snap = (item.product_snapshot && typeof item.product_snapshot === "object" && !Array.isArray(item.product_snapshot))
      ? (item.product_snapshot as Record<string, unknown>)
      : {};
    const existingBinding =
      snap.supplier_binding && typeof snap.supplier_binding === "object" && !Array.isArray(snap.supplier_binding)
        ? (snap.supplier_binding as Record<string, unknown>)
        : null;

    if (existingBinding) {
      // `create_order_with_item` RPC may pre-populate `supplier_binding` without `bitrefill_delivery_kind`.
      // Safely merge `bitrefill_delivery_kind: "esim_new"` ONLY when the pre-existing binding belongs to
      // Bitrefill AND matches this exact `supplierProductId`, preserving all other fields untouched.
      if (
        deliveryKind === "esim_new"
        && existingBinding.supplier === "bitrefill"
        && existingBinding.bitrefill_delivery_kind !== "esim_new"
        && String(existingBinding.supplier_product_id ?? "").trim() === supplierProductId
      ) {
        const mergedSnap = {
          ...snap,
          supplier_binding: {
            ...existingBinding,
            bitrefill_delivery_kind: "esim_new",
          },
        };
        await service.from("order_items").update({ product_snapshot: mergedSnap }).eq("id", item.id);
      }
      continue;
    }

    const nextSnap = {
      ...snap,
      supplier_binding: {
        fulfillment_source: "supplier",
        supplier: "bitrefill",
        website_product_id: input.productId,
        website_sku_id: input.skuId,
        supplier_product_id: supplierProductId,
        supplier_sku: supplierSku,
        supplier_currency: "USD",
        ...(maxUnitCost != null ? { supplier_max_unit_cost: maxUnitCost } : {}),
        ...(deliveryKind === "esim_new" ? { bitrefill_delivery_kind: "esim_new" } : {}),
        supplier_auto_purchase_enabled: true,
      },
    };
    await service.from("order_items").update({ product_snapshot: nextSnap }).eq("id", item.id);
  }
}

async function loadBitrefillCandidates(
  service: SupabaseClient,
  orderId: string
): Promise<BitrefillOrderCandidate[]> {
  const { data: order, error: orderErr } = await service
    .from("orders")
    .select("id,payment_status,status,refund_status,currency,total_amount,subtotal,discount_amount,addon_amount")
    .eq("id", orderId)
    .single();
  if (orderErr || !order) return [];
  if (
    order.payment_status !== "paid"
    || (order.refund_status && order.refund_status !== "none")
    || ["cancelled", "expired", "refunded", "failed"].includes(String(order.status ?? ""))
  ) {
    return [];
  }

  const { data: items, error: itemsErr } = await service
    .from("order_items")
    .select("id,order_id,product_id,sku_id,quantity,unit_price,line_total,delivery_type,delivery_status,product_snapshot")
    .eq("order_id", orderId)
    .order("id");
  if (itemsErr || !Array.isArray(items)) return [];

  const candidates: BitrefillOrderCandidate[] = [];
  for (const item of items) {
    if (!AUTO_DELIVERY_TYPES.has(String(item.delivery_type ?? ""))) continue;
    if (item.delivery_status === "delivered") continue;
    const binding = (item.product_snapshot as Record<string, unknown> | null)?.supplier_binding as
      | Record<string, unknown>
      | undefined;
    if (!binding || binding.supplier !== "bitrefill") continue;

    const supplierProductId = String(binding.supplier_product_id ?? binding.productId ?? "").trim();
    const supplierSku = String(binding.supplier_sku ?? binding.sku ?? "").trim();
    if (!supplierProductId || !supplierSku) continue;

    const maxCostRaw = binding.supplier_max_unit_cost ?? binding.maxUnitCost;
    const maxUnitCostUsd = maxCostRaw != null && Number.isFinite(Number(maxCostRaw)) && Number(maxCostRaw) > 0
      ? Number(maxCostRaw)
      : null;

    const deliveryKind = normalizeBitrefillDeliveryKind(binding.bitrefill_delivery_kind);

    const paidBreakdown = resolveEffectivePaidUnitCny({
      order,
      items,
      targetItem: item,
    });

    candidates.push({
      orderId,
      orderItemId: String(item.id),
      productId: String(item.product_id),
      skuId: item.sku_id ? String(item.sku_id) : null,
      quantity: Number(item.quantity ?? 1),
      unitPriceCny: paidBreakdown.effectiveUnitPaidCny,
      listedUnitPriceCny: paidBreakdown.listedUnitCny,
      lineTotalCny: Number(item.line_total ?? 0),
      effectiveDiscountRatio: paidBreakdown.discountRatio,
      discountApplied: paidBreakdown.discountApplied,
      supplierProductId,
      supplierSku,
      maxUnitCostUsd,
      deliveryKind,
      bindingRaw: binding,
    });
  }
  return candidates;
}

async function commitBitrefillDelivery(input: {
  service: SupabaseClient;
  orderId: string;
  orderItemId: string;
  requestId: string;
  attemptToken: string;
  attemptId: string;
  invoiceId: string;
  content: string;
  actualUsdCost: number | null;
  quantity: number;
  usdCnyRate: number;
}) {
  const totalCny = input.actualUsdCost != null
    ? Number((input.actualUsdCost * input.usdCnyRate).toFixed(4))
    : null;
  const unitCny = totalCny != null && input.quantity > 0
    ? Number((totalCny / input.quantity).toFixed(4))
    : null;

  const { data: outcome, error: rpcErr } = await input.service.rpc("record_supplier_fulfillment_outcome", {
    p_supplier: "bitrefill",
    p_order_id: input.orderId,
    p_order_item_id: input.orderItemId,
    p_request_id: input.requestId,
    p_attempt_token: input.attemptToken,
    p_status: "FULFILLED",
    p_retryable: false,
    p_error_code: null,
    p_provider_order_code: input.invoiceId,
    p_delivery_content: input.content,
    p_supplier_unit_price: unitCny,
    p_supplier_total_price: totalCny,
    p_trigger_source: "bitrefill_live_private_delivery",
  });
  if (rpcErr || !outcome || (outcome as { ok?: boolean }).ok !== true) {
    throw new Error(`BITREFILL_DELIVERY_COMMIT_FAILED:${rpcErr?.message ?? "UNKNOWN"}`);
  }

  // Multi-quantity Bitrefill orders pack all codes into one consolidated supplier_delivery row.
  // refresh_order_fulfillment_status counts order_deliveries rows (1 < quantity), which would
  // incorrectly revert order_items & orders back to "processing". Reconcile them explicitly.
  if (input.quantity > 1) {
    const nowIso = new Date().toISOString();
    try {
      await input.service
        .from("order_items")
        .update({
          delivery_status: "delivered",
          delivered_quantity: input.quantity,
          delivery_completed_at: nowIso,
          delivery_status_updated_at: nowIso,
          delivery_failure_reason: null,
        })
        .eq("id", input.orderItemId);

      const { data: allItems } = await input.service
        .from("order_items")
        .select("delivery_status")
        .eq("order_id", input.orderId);
      const everyDelivered =
        Array.isArray(allItems)
        && allItems.length > 0
        && allItems.every((row) => ["delivered", "not_required"].includes(String(row.delivery_status ?? "")));
      if (everyDelivered) {
        await input.service
          .from("orders")
          .update({
            status: "completed",
            fulfillment_status: "delivered",
            completed_at: nowIso,
            updated_at: nowIso,
          })
          .eq("id", input.orderId)
          .eq("payment_status", "paid");
      }
    } catch {
      // Delivery secret is already atomically committed above.
    }
  }

  // Best-effort finalize attempt status (direct UPDATE may be ACL-restricted in some profiles)
  try {
    await input.service
      .from("supplier_purchase_attempts")
      .update({ status: "SUCCEEDED" })
      .eq("supplier", "bitrefill")
      .eq("id", input.attemptId)
      .in("status", ["EXTERNAL_CREATED", "RECONCILING", "SUCCEEDED"]);
  } catch {
    // Delivery is already atomically committed above.
  }
}

async function recordBitrefillNonFulfilledOutcome(input: {
  service: SupabaseClient;
  orderId: string;
  orderItemId: string;
  requestId: string;
  attemptToken: string;
  status: "FAILED" | "UNCERTAIN";
  retryable: boolean;
  errorCode: string;
  invoiceId?: string | null;
  triggerSource?: string;
}) {
  try {
    const { error } = await input.service.rpc("record_supplier_fulfillment_outcome", {
      p_supplier: "bitrefill",
      p_order_id: input.orderId,
      p_order_item_id: input.orderItemId,
      p_request_id: input.requestId,
      p_attempt_token: input.attemptToken,
      p_status: input.status,
      p_retryable: input.retryable,
      p_error_code: input.errorCode.slice(0, 120),
      p_provider_order_code: input.invoiceId ?? null,
      p_delivery_content: null,
      p_supplier_unit_price: null,
      p_supplier_total_price: null,
      p_trigger_source: input.triggerSource ?? "bitrefill_live_private_delivery",
    });
    if (error) {
      console.error("[Bitrefill] record_supplier_fulfillment_outcome failed", {
        orderId: input.orderId,
        orderItemId: input.orderItemId,
        status: input.status,
        message: error.message,
      });
    }
  } catch (err) {
    console.error("[Bitrefill] record_supplier_fulfillment_outcome threw", {
      orderId: input.orderId,
      orderItemId: input.orderItemId,
      status: input.status,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

async function handleBitrefillLinkOnlyRedemption(input: {
  service: SupabaseClient;
  candidate: BitrefillOrderCandidate;
  requestId: string;
  attemptToken: string;
  invoiceId: string;
  triggerSource: string;
  usdCnyRate: number;
  liveUsdCost?: number | null;
  liveCostCny?: number | null;
}): Promise<void> {
  void notifyBitrefillCostAnomaly({
    reason: "外链型卡单快速止损：上游仅返回领码链接无纯 PIN，已中止轮询并转人工复核",
    usdCnyRate: input.usdCnyRate,
    orderId: input.candidate.orderId,
    anomalies: [
      {
        kind: "LINK_ONLY_REDEMPTION",
        skuId: input.candidate.skuId ?? input.candidate.productId,
        skuTitle: `${input.candidate.supplierProductId} / ${input.candidate.supplierSku}`,
        supplierProductId: input.candidate.supplierProductId,
        supplierSku: input.candidate.supplierSku,
        currentMaxUnitCostUsd: input.candidate.maxUnitCostUsd,
        liveUsdCost: input.liveUsdCost ?? null,
        currentRetailCny: input.candidate.lineTotalCny,
        liveCostCny: input.liveCostCny ?? null,
        detail: "上游订单已交付但仅包含外链领码凭证，无可用纯 code/pin；已拦截外链透传并进入人工复核",
      },
    ],
  });
  try {
    await input.service.rpc("write_delivery_log", {
      p_order_id: input.candidate.orderId,
      p_order_item_id: input.candidate.orderItemId,
      p_inventory_id: null,
      p_trigger_source: input.triggerSource,
      p_event_type: "delivery_failed",
      p_message: "上游返回仅含外链领码凭证（无可用纯兑换码/PIN），为防外链泄漏已立即中止轮询并转人工复核",
      p_detail: {
        supplier: "bitrefill",
        reason: BITREFILL_LINK_ONLY_ERROR_CODE,
        has_external_link: true,
        external_invoice_id: input.invoiceId,
        manual_review_required: true,
      },
    });
  } catch {
    // Best-effort delivery log
  }
  await recordBitrefillNonFulfilledOutcome({
    service: input.service,
    orderId: input.candidate.orderId,
    orderItemId: input.candidate.orderItemId,
    requestId: input.requestId,
    attemptToken: input.attemptToken,
    status: "UNCERTAIN",
    retryable: false,
    errorCode: BITREFILL_LINK_ONLY_ERROR_CODE,
    invoiceId: input.invoiceId,
    triggerSource: input.triggerSource,
  });
}

async function handleBitrefillEsimLpaMissing(input: {
  service: SupabaseClient;
  candidate: BitrefillOrderCandidate;
  requestId: string;
  attemptToken: string;
  invoiceId: string;
  triggerSource: string;
  usdCnyRate: number;
  liveUsdCost?: number | null;
  liveCostCny?: number | null;
}): Promise<void> {
  void notifyBitrefillCostAnomaly({
    reason: "eSIM 发码完整性门禁拦截：上游已交付但缺少有效 GSMA LPA 激活串，已中止轮询并转人工复核",
    usdCnyRate: input.usdCnyRate,
    orderId: input.candidate.orderId,
    anomalies: [
      {
        kind: "ESIM_LPA_MISSING",
        skuId: input.candidate.skuId ?? input.candidate.productId,
        skuTitle: `${input.candidate.supplierProductId} / ${input.candidate.supplierSku}`,
        supplierProductId: input.candidate.supplierProductId,
        supplierSku: input.candidate.supplierSku,
        currentMaxUnitCostUsd: input.candidate.maxUnitCostUsd,
        liveUsdCost: input.liveUsdCost ?? null,
        currentRetailCny: input.candidate.lineTotalCny,
        liveCostCny: input.liveCostCny ?? null,
        detail: "上游 eSIM 订单缺少有效 LPA:1$<SM-DP+>$<ActivationCode>，已拒绝降级裸码或少发并转人工复核",
      },
    ],
  });
  try {
    await input.service.rpc("write_delivery_log", {
      p_order_id: input.candidate.orderId,
      p_order_item_id: input.candidate.orderItemId,
      p_inventory_id: null,
      p_trigger_source: input.triggerSource,
      p_event_type: "delivery_failed",
      p_message: "上游 eSIM 交付内容缺少完整 GSMA LPA 激活串，已拦截自动发货并转人工核查",
      p_detail: {
        supplier: "bitrefill",
        reason: BITREFILL_ESIM_LPA_MISSING_ERROR_CODE,
        delivery_kind: "esim_new",
        external_invoice_id: input.invoiceId,
        manual_review_required: true,
      },
    });
  } catch {
    // Best-effort delivery log
  }
  await recordBitrefillNonFulfilledOutcome({
    service: input.service,
    orderId: input.candidate.orderId,
    orderItemId: input.candidate.orderItemId,
    requestId: input.requestId,
    attemptToken: input.attemptToken,
    status: "UNCERTAIN",
    retryable: false,
    errorCode: BITREFILL_ESIM_LPA_MISSING_ERROR_CODE,
    invoiceId: input.invoiceId,
    triggerSource: input.triggerSource,
  });
}

export async function reconcileBitrefillOrder(
  service: SupabaseClient,
  orderId: string,
  env: NodeJS.ProcessEnv = process.env,
  options?: {
    client?: ReturnType<typeof createBitrefillLiveClient>;
    triggerSource?: string;
  }
): Promise<SupplierFulfillmentSummary> {
  const summary = zeroSupplierSummary();
  if (!options?.client && !env.BITREFILL_API_KEY?.trim()) return summary;

  const candidates = await loadBitrefillCandidates(service, orderId);
  if (!candidates.length) return summary;

  const client = options?.client ?? createBitrefillLiveClient({ apiKey: env.BITREFILL_API_KEY! });
  const triggerSource = options?.triggerSource ?? "reconcile_bitrefill_order";
  const usdCnyRate = await resolveLiveBitrefillUsdCnyRate(service, env);

  for (const candidate of candidates) {
    const logicalKey = createBitrefillLogicalKey(candidate.orderId, candidate.orderItemId);
    const { data: attempt } = await service
      .from("supplier_purchase_attempts")
      .select("id,status,external_invoice_id,logical_request_key")
      .eq("supplier", "bitrefill")
      .eq("logical_request_key", logicalKey)
      .maybeSingle();

    if (!attempt) continue;
    summary.handled++;
    if (attempt.status === "SUCCEEDED") {
      summary.fulfilled++;
      continue;
    }
    if (!attempt.external_invoice_id) {
      summary.uncertain++;
      summary.lastErrorCode = "BITREFILL_INVOICE_ID_MISSING";
      continue;
    }

    const { data: root } = await service
      .from("supplier_fulfillment_requests")
      .select("id,request_id,attempt_token,status")
      .eq("order_item_id", candidate.orderItemId)
      .eq("supplier", "bitrefill")
      .maybeSingle();

    if (!root?.attempt_token) {
      summary.uncertain++;
      summary.lastErrorCode = "BITREFILL_ROOT_TOKEN_MISSING";
      continue;
    }

    try {
      const result = await client.fetchDeliverables(
        String(attempt.external_invoice_id),
        candidate.deliveryKind ? { deliveryKind: candidate.deliveryKind } : undefined
      );
      if (result.delivered && result.content) {
        await commitBitrefillDelivery({
          service,
          orderId: candidate.orderId,
          orderItemId: candidate.orderItemId,
          requestId: String(root.request_id),
          attemptToken: String(root.attempt_token),
          attemptId: String(attempt.id),
          invoiceId: String(attempt.external_invoice_id),
          content: result.content,
          actualUsdCost: result.actualUsdCost,
          quantity: candidate.quantity,
          usdCnyRate,
        });
        summary.fulfilled++;
      } else if (result.status === "link_only_redemption") {
        const liveUsdCost = typeof result.actualUsdCost === "number" && result.actualUsdCost > 0 ? result.actualUsdCost : null;
        await handleBitrefillLinkOnlyRedemption({
          service,
          candidate,
          requestId: String(root.request_id),
          attemptToken: String(root.attempt_token),
          invoiceId: String(attempt.external_invoice_id),
          triggerSource,
          usdCnyRate,
          liveUsdCost,
          liveCostCny: liveUsdCost !== null ? Number((liveUsdCost * usdCnyRate).toFixed(2)) : null,
        });
        summary.uncertain++;
        summary.lastErrorCode = BITREFILL_LINK_ONLY_ERROR_CODE;
      } else if (result.status === "esim_lpa_missing") {
        const liveUsdCost = typeof result.actualUsdCost === "number" && result.actualUsdCost > 0 ? result.actualUsdCost : null;
        await handleBitrefillEsimLpaMissing({
          service,
          candidate,
          requestId: String(root.request_id),
          attemptToken: String(root.attempt_token),
          invoiceId: String(attempt.external_invoice_id),
          triggerSource,
          usdCnyRate,
          liveUsdCost,
          liveCostCny: liveUsdCost !== null ? Number((liveUsdCost * usdCnyRate).toFixed(2)) : null,
        });
        summary.uncertain++;
        summary.lastErrorCode = BITREFILL_ESIM_LPA_MISSING_ERROR_CODE;
      } else {
        summary.uncertain++;
        summary.lastErrorCode = result.failed ? "BITREFILL_INVOICE_FAILED" : "BITREFILL_DELIVERY_PENDING";
      }
    } catch (err) {
      summary.uncertain++;
      summary.lastErrorCode = err instanceof Error ? err.message : "BITREFILL_RECONCILE_FAILED";
    }
  }

  return summary;
}

export async function fulfillBitrefillLiveOrderWithSupabase(
  service: SupabaseClient,
  orderId: string,
  triggerSource: string,
  env: NodeJS.ProcessEnv = process.env,
  options?: {
    client?: ReturnType<typeof createBitrefillLiveClient>;
    pollDelaysMs?: number[];
  }
): Promise<SupplierFulfillmentSummary> {
  const summary = zeroSupplierSummary();
  if (!options?.client && !isLiveEnabled(env)) return summary;

  const candidates = await loadBitrefillCandidates(service, orderId);
  if (!candidates.length) return summary;

  const client = options?.client ?? createBitrefillLiveClient({ apiKey: env.BITREFILL_API_KEY! });
  const pollDelaysMs = options?.pollDelaysMs ?? DEFAULT_POLL_DELAYS_MS;
  const usdCnyRate = await resolveLiveBitrefillUsdCnyRate(service, env);

  for (const candidate of candidates) {
    summary.handled++;
    const logicalKey = createBitrefillLogicalKey(candidate.orderId, candidate.orderItemId);
    let claimedRoot: { requestId: string; attemptToken: string } | null = null;
    let outcomeRecorded = false;

    try {
      // 1. If an attempt already exists, reconcile only — NEVER double-submit
      const { data: existingAttempt } = await service
        .from("supplier_purchase_attempts")
        .select("id,status,external_invoice_id")
        .eq("supplier", "bitrefill")
        .eq("logical_request_key", logicalKey)
        .maybeSingle();

      if (existingAttempt) {
        if (existingAttempt.status === "SUCCEEDED") {
          summary.fulfilled++;
          continue;
        }
        if (existingAttempt.external_invoice_id) {
          const rec = await reconcileBitrefillOrder(service, orderId, env, {
            client: options?.client,
            triggerSource,
          });
          if (rec.fulfilled > 0) summary.fulfilled++;
          else {
            summary.uncertain++;
            summary.lastErrorCode = rec.lastErrorCode ?? "BITREFILL_RECONCILE_PENDING";
          }
          continue;
        }
        summary.uncertain++;
        summary.lastErrorCode = `BITREFILL_ATTEMPT_${String(existingAttempt.status ?? "UNCERTAIN").toUpperCase()}`;
        continue;
      }

      // 2. Fresh pre-submit checks: cart size cap, product stock, USD price, cost cap, USD wallet balance
      if (!Number.isSafeInteger(candidate.quantity) || candidate.quantity < 1 || candidate.quantity > BITREFILL_MAX_CART_ITEMS) {
        try {
          await service.rpc("write_delivery_log", {
            p_order_id: candidate.orderId,
            p_order_item_id: candidate.orderItemId,
            p_inventory_id: null,
            p_trigger_source: triggerSource,
            p_event_type: "delivery_failed",
            p_message: `Bitrefill 单次自动采购上限 ${BITREFILL_MAX_CART_ITEMS} 张（本单 ${candidate.quantity} 张），已暂挂待人工分批交付`,
            p_detail: {
              supplier: "bitrefill",
              reason: "BITREFILL_QUANTITY_OUT_OF_RANGE",
              quantity: candidate.quantity,
              max_cart_items: BITREFILL_MAX_CART_ITEMS,
            },
          });
        } catch {
          // Best-effort delivery log
        }
        throw new Error(`BITREFILL_QUANTITY_OUT_OF_RANGE:${candidate.quantity}>${BITREFILL_MAX_CART_ITEMS}`);
      }

      const detail = await client.getProductDetail(candidate.supplierProductId);

      // Hard pre-purchase gate:
      // - Default: ONLY recipientType === "none" (pure PIN/voucher) is permitted.
      // - Exception (server-frozen metadata only): bitrefill_delivery_kind === "esim_new" additionally allows
      //   recipientType === "mixed" when the product has no mandatory recipient input fields (new eSIM issued without refill_input).
      // Rejects phone_number direct top-ups, account/email refills, and all non-esim_new mixed items BEFORE any claim or buy-products call.
      try {
        assertBitrefillRecipientTypeAllowed(detail, { deliveryKind: candidate.deliveryKind });
      } catch (gateErr) {
        const normalizedRecipientType = String(detail.recipientType ?? "").trim().toLowerCase();
        const reasonCode = gateErr instanceof Error
          ? gateErr.message
          : `BITREFILL_UNSUPPORTED_RECIPIENT_TYPE:${normalizedRecipientType || "unknown"}`;
        void notifyBitrefillCostAnomaly({
          reason: `自动采购门禁拦截：商品 recipient_type=${normalizedRecipientType || "unknown"} 不符合当前发货模式要求`,
          usdCnyRate,
          orderId: candidate.orderId,
          anomalies: [
            {
              kind: "UNSUPPORTED_RECIPIENT_TYPE",
              skuId: candidate.skuId ?? candidate.productId,
              skuTitle: `${candidate.supplierProductId} / ${candidate.supplierSku}`,
              supplierProductId: candidate.supplierProductId,
              supplierSku: candidate.supplierSku,
              currentMaxUnitCostUsd: candidate.maxUnitCostUsd,
              liveUsdCost: null,
              currentRetailCny: candidate.lineTotalCny,
              liveCostCny: null,
              detail: `商品 recipient_type=${normalizedRecipientType || "unknown"}（delivery_kind=${candidate.deliveryKind ?? "pin_only"}）不允许自动采购`,
            },
          ],
        });
        try {
          await service.rpc("write_delivery_log", {
            p_order_id: candidate.orderId,
            p_order_item_id: candidate.orderItemId,
            p_inventory_id: null,
            p_trigger_source: triggerSource,
            p_event_type: "delivery_failed",
            p_message: `Bitrefill 门禁拦截：该商品 recipient_type=${normalizedRecipientType || "unknown"} 不符合自动采购安全条件，已中止自动采购转人工处理`,
            p_detail: {
              supplier: "bitrefill",
              reason: reasonCode,
              recipient_type: normalizedRecipientType || "unknown",
              delivery_kind: candidate.deliveryKind ?? "pin_only",
              supplier_product_id: candidate.supplierProductId,
              manual_fallback: true,
            },
          });
        } catch {
          // Best-effort delivery log
        }
        throw new Error(reasonCode);
      }

      const unitUsdCost = resolveBitrefillPackageUsdCost(detail, candidate.supplierSku);
      const totalUsdCost = Number((unitUsdCost * candidate.quantity).toFixed(2));

      if (candidate.maxUnitCostUsd != null && unitUsdCost > candidate.maxUnitCostUsd) {
        void notifyBitrefillCostAnomaly({
          reason: "自动采购触发单件成本上限拦截 (supplier_max_unit_cost)",
          usdCnyRate,
          orderId: candidate.orderId,
          anomalies: [
            {
              kind: "COST_CAP_EXCEEDED",
              skuId: candidate.skuId ?? candidate.productId,
              skuTitle: `${candidate.supplierProductId} / ${candidate.supplierSku}`,
              supplierProductId: candidate.supplierProductId,
              supplierSku: candidate.supplierSku,
              currentMaxUnitCostUsd: candidate.maxUnitCostUsd,
              liveUsdCost: unitUsdCost,
              currentRetailCny: candidate.lineTotalCny,
              liveCostCny: Number((unitUsdCost * usdCnyRate).toFixed(2)),
              detail: `实时单价 $${unitUsdCost} 超过上限 $${candidate.maxUnitCostUsd}`,
            },
          ],
        });
        try {
          await service.rpc("write_delivery_log", {
            p_order_id: candidate.orderId,
            p_order_item_id: candidate.orderItemId,
            p_inventory_id: null,
            p_trigger_source: triggerSource,
            p_event_type: "delivery_failed",
            p_message: `Bitrefill 实时单价 $${unitUsdCost.toFixed(2)} 高于风控上限 $${candidate.maxUnitCostUsd.toFixed(2)}，已暂挂待人工处理`,
            p_detail: {
              supplier: "bitrefill",
              reason: "BITREFILL_UNIT_COST_EXCEEDED",
              unit_usd_cost: unitUsdCost,
              max_unit_cost_usd: candidate.maxUnitCostUsd,
            },
          });
        } catch {
          // Best-effort delivery log
        }
        throw new Error(`BITREFILL_UNIT_COST_EXCEEDED:${unitUsdCost}>${candidate.maxUnitCostUsd}`);
      }

      const retailUnitCny = candidate.discountApplied
        ? candidate.unitPriceCny
        : candidate.unitPriceCny > 0
          ? candidate.unitPriceCny
          : candidate.quantity > 0
            ? candidate.lineTotalCny / candidate.quantity
            : 0;
      const liveCostCny = Number((unitUsdCost * usdCnyRate).toFixed(4));
      if (retailUnitCny <= 0) {
        try {
          await service.rpc("write_delivery_log", {
            p_order_id: candidate.orderId,
            p_order_item_id: candidate.orderItemId,
            p_inventory_id: null,
            p_trigger_source: triggerSource,
            p_event_type: "delivery_failed",
            p_message: "Bitrefill 订单实付单价为 0 或异常，已中止自动采购转人工处理",
            p_detail: {
              supplier: "bitrefill",
              reason: "BITREFILL_COST_CAP_UNAVAILABLE",
              unit_usd_cost: unitUsdCost,
              usd_cny_rate: usdCnyRate,
              live_cost_cny: liveCostCny,
              retail_unit_cny: retailUnitCny,
              listed_unit_cny: candidate.listedUnitPriceCny,
              discount_ratio: candidate.effectiveDiscountRatio,
            },
          });
        } catch {
          // Best-effort delivery log
        }
        throw new Error("BITREFILL_COST_CAP_UNAVAILABLE");
      }
      if (liveCostCny > retailUnitCny + 0.01) {
        void notifyBitrefillCostAnomaly({
          reason: "自动采购触发实付单价防亏红线拦截 (liveCostCny > effectiveUnitPaidCny)",
          usdCnyRate,
          orderId: candidate.orderId,
          anomalies: [
            {
              kind: "COST_CAP_EXCEEDED",
              skuId: candidate.skuId ?? candidate.productId,
              skuTitle: `${candidate.supplierProductId} / ${candidate.supplierSku}`,
              supplierProductId: candidate.supplierProductId,
              supplierSku: candidate.supplierSku,
              currentMaxUnitCostUsd: candidate.maxUnitCostUsd,
              liveUsdCost: unitUsdCost,
              currentRetailCny: retailUnitCny,
              liveCostCny: Number(liveCostCny.toFixed(2)),
              detail: `折合成本 ¥${liveCostCny.toFixed(2)} 高于订单实付单价 ¥${retailUnitCny.toFixed(2)}（标价 ¥${candidate.listedUnitPriceCny.toFixed(2)}，折扣系数 ${candidate.effectiveDiscountRatio}）`,
            },
          ],
        });
        try {
          await service.rpc("write_delivery_log", {
            p_order_id: candidate.orderId,
            p_order_item_id: candidate.orderItemId,
            p_inventory_id: null,
            p_trigger_source: triggerSource,
            p_event_type: "delivery_failed",
            p_message: `Bitrefill 折合成本 ¥${liveCostCny.toFixed(2)} 高于实付单价 ¥${retailUnitCny.toFixed(2)}，已中止自动采购转人工处理`,
            p_detail: {
              supplier: "bitrefill",
              reason: "BITREFILL_UNIT_COST_EXCEEDS_RETAIL",
              unit_usd_cost: unitUsdCost,
              usd_cny_rate: usdCnyRate,
              live_cost_cny: liveCostCny,
              retail_unit_cny: retailUnitCny,
              listed_unit_cny: candidate.listedUnitPriceCny,
              discount_ratio: candidate.effectiveDiscountRatio,
            },
          });
        } catch {
          // Best-effort delivery log
        }
        throw new Error(`BITREFILL_UNIT_COST_EXCEEDS_RETAIL:${liveCostCny.toFixed(2)}>${retailUnitCny.toFixed(2)}`);
      }

      const dailyLimitUsd = parseBitrefillDailyLimitUsd(env);
      const dailyLimitUnits = parseBitrefillDailyLimitUnits(env);
      if (dailyLimitUsd !== null || dailyLimitUnits !== null) {
        const dayStartIso = getBeijingDayStartIso();
        const dailyUsage = await loadBitrefillDailyUsage(service, dayStartIso);
        if (dailyLimitUsd !== null) {
          const capCheck = evaluateBitrefillDailySpendCap({
            dailyLimitUsd,
            spentTodayUsd: dailyUsage.spentTodayUsd,
            orderUsdCost: totalUsdCost,
          });
          if (!capCheck.allowed) {
            void notifyBitrefillCostAnomaly({
              reason: "自动采购触发每日采购金额上限拦截 (BITREFILL_DAILY_PURCHASE_LIMIT_USD)",
              usdCnyRate: getUsdCnyRate(env),
              orderId: candidate.orderId,
              anomalies: [
                {
                  kind: "COST_CAP_EXCEEDED",
                  skuId: candidate.skuId ?? candidate.productId,
                  skuTitle: `${candidate.supplierProductId} / ${candidate.supplierSku}`,
                  supplierProductId: candidate.supplierProductId,
                  supplierSku: candidate.supplierSku,
                  currentMaxUnitCostUsd: dailyLimitUsd,
                  liveUsdCost: capCheck.projectedUsd,
                  currentRetailCny: candidate.lineTotalCny,
                  liveCostCny: Number((totalUsdCost * getUsdCnyRate(env)).toFixed(2)),
                  detail: `今日已采购 $${capCheck.spentTodayUsd.toFixed(2)} + 本单 $${totalUsdCost.toFixed(2)} 超过每日上限 $${dailyLimitUsd.toFixed(2)}`,
                },
              ],
            });
            try {
              await service.rpc("write_delivery_log", {
                p_order_id: candidate.orderId,
                p_order_item_id: candidate.orderItemId,
                p_inventory_id: null,
                p_trigger_source: triggerSource,
                p_event_type: "delivery_failed",
                p_message: `Bitrefill 今日自动采购已达上限（今日已用 $${capCheck.spentTodayUsd.toFixed(2)}，本单需 $${totalUsdCost.toFixed(2)}，每日上限 $${dailyLimitUsd.toFixed(2)}），已暂挂待人工处理`,
                p_detail: {
                  supplier: "bitrefill",
                  reason: "BITREFILL_DAILY_LIMIT_EXCEEDED",
                  daily_limit_usd: dailyLimitUsd,
                  spent_today_usd: capCheck.spentTodayUsd,
                  purchased_units_today: dailyUsage.purchasedUnitsToday,
                  order_usd_cost: totalUsdCost,
                  projected_usd: capCheck.projectedUsd,
                  day_start_iso: dayStartIso,
                },
              });
            } catch {
              // Best-effort delivery log
            }
            throw new Error(
              `BITREFILL_DAILY_LIMIT_EXCEEDED:${capCheck.projectedUsd.toFixed(2)}>${dailyLimitUsd.toFixed(2)}`
            );
          }
        }
        if (dailyLimitUnits !== null) {
          const unitCapCheck = evaluateBitrefillDailyUnitCap({
            dailyLimitUnits,
            purchasedUnitsToday: dailyUsage.purchasedUnitsToday,
            orderUnits: candidate.quantity,
          });
          if (!unitCapCheck.allowed) {
            void notifyBitrefillCostAnomaly({
              reason: "自动采购触发每日采购张数上限拦截 (BITREFILL_DAILY_PURCHASE_LIMIT_UNITS)",
              usdCnyRate: getUsdCnyRate(env),
              orderId: candidate.orderId,
              anomalies: [
                {
                  kind: "GLOBAL_LIMIT_EXCEEDED",
                  skuId: candidate.skuId ?? candidate.productId,
                  skuTitle: `${candidate.supplierProductId} / ${candidate.supplierSku}`,
                  supplierProductId: candidate.supplierProductId,
                  supplierSku: candidate.supplierSku,
                  currentMaxUnitCostUsd: candidate.maxUnitCostUsd,
                  liveUsdCost: unitUsdCost,
                  currentRetailCny: candidate.lineTotalCny,
                  liveCostCny: Number((totalUsdCost * getUsdCnyRate(env)).toFixed(2)),
                  detail: `今日已采购 ${unitCapCheck.purchasedUnitsToday} 张 + 本单 ${candidate.quantity} 张 超过每日上限 ${dailyLimitUnits} 张（北京时间 00:00 重置）`,
                },
              ],
            });
            try {
              await service.rpc("write_delivery_log", {
                p_order_id: candidate.orderId,
                p_order_item_id: candidate.orderItemId,
                p_inventory_id: null,
                p_trigger_source: triggerSource,
                p_event_type: "delivery_failed",
                p_message: `Bitrefill 今日自动采购张数已达上限（今日已采购 ${unitCapCheck.purchasedUnitsToday} 张，本单 ${candidate.quantity} 张，每日上限 ${dailyLimitUnits} 张），已暂挂待人工处理`,
                p_detail: {
                  supplier: "bitrefill",
                  reason: "BITREFILL_DAILY_UNITS_LIMIT_EXCEEDED",
                  daily_limit_units: dailyLimitUnits,
                  purchased_units_today: unitCapCheck.purchasedUnitsToday,
                  order_units: candidate.quantity,
                  projected_units: unitCapCheck.projectedUnits,
                  day_start_iso: dayStartIso,
                },
              });
            } catch {
              // Best-effort delivery log
            }
            throw new Error(
              `BITREFILL_DAILY_UNITS_LIMIT_EXCEEDED:${unitCapCheck.projectedUnits}>${dailyLimitUnits}`
            );
          }
        }
      }

      const balance = await client.readUsdBalance();
      if (balance.availableUsd + 1e-9 < totalUsdCost) {
        void notifySupplierInsufficientBalance({
          supplierCode: "bitrefill",
          supplierName: "Bitrefill",
          orderId: candidate.orderId,
          orderItemId: candidate.orderItemId,
          productId: candidate.supplierProductId,
          reason: `USD_BALANCE_${balance.amountText}_LT_${totalUsdCost.toFixed(2)}`,
        });
        try {
          await service.rpc("write_delivery_log", {
            p_order_id: candidate.orderId,
            p_order_item_id: candidate.orderItemId,
            p_inventory_id: null,
            p_trigger_source: triggerSource,
            p_event_type: "delivery_failed",
            p_message: `Bitrefill 钱包余额不足（可用 $${balance.amountText}，本单需 $${totalUsdCost.toFixed(2)}），已暂挂待人工交付`,
            p_detail: {
              supplier: "bitrefill",
              reason: "BITREFILL_BALANCE_INSUFFICIENT",
              available_usd: balance.availableUsd,
              required_usd: totalUsdCost,
              manual_fallback: true,
            },
          });
        } catch {
          // Best-effort delivery log
        }
        throw new Error(`BITREFILL_INSUFFICIENT_BALANCE:${balance.amountText}<${totalUsdCost.toFixed(2)}`);
      }

      // 3. Claim root & immutable purchase attempt before external network write
      const marker = `bitrefill_live:${String(triggerSource).replace(/[^A-Za-z0-9_:-]/g, "_").slice(0, 48)}`;
      const { data: claimRootData, error: claimRootErr } = await service.rpc("claim_supplier_fulfillment", {
        p_supplier: "bitrefill",
        p_order_id: candidate.orderId,
        p_order_item_id: candidate.orderItemId,
        p_request_id: logicalKey,
        p_supplier_product_id: candidate.supplierProductId,
        p_supplier_sku: candidate.supplierSku,
        p_trigger_source: marker,
      });
      if (claimRootErr) throw new Error(`BITREFILL_CLAIM_ROOT_FAILED:${claimRootErr.message}`);

      const claimRootResult =
        claimRootData && typeof claimRootData === "object"
          ? (claimRootData as {
              action?: string;
              status?: string;
              request_id?: string;
              attempt_token?: string | null;
              provider_order_code?: string | null;
            })
          : null;
      const claimAction = String(claimRootResult?.action ?? "").toUpperCase();
      const claimStatus = String(claimRootResult?.status ?? "").toUpperCase();

      // Strictly gate external purchases on exclusive DB claim ownership (fail-closed against concurrent races).
      if (claimAction !== "PURCHASE") {
        if (claimStatus === "FULFILLED") {
          summary.fulfilled++;
          continue;
        }
        if (claimAction === "QUERY" && claimRootResult?.provider_order_code) {
          const rec = await reconcileBitrefillOrder(service, orderId, env);
          if (rec.fulfilled > 0) summary.fulfilled++;
          else if (rec.failed > 0) {
            summary.failed++;
            summary.lastErrorCode = rec.lastErrorCode ?? "BITREFILL_RECONCILE_FAILED";
          } else {
            summary.uncertain++;
            summary.lastErrorCode = rec.lastErrorCode ?? "BITREFILL_RECONCILE_PENDING";
          }
          continue;
        }
        if (claimStatus === "PURCHASING") {
          // Another worker currently holds the exclusive purchase lock; never submit a second Bitrefill order.
          console.info("[Bitrefill] skipping concurrent purchase already in progress", {
            orderId: candidate.orderId,
            orderItemId: candidate.orderItemId,
            triggerSource,
          });
          continue;
        }
        if (claimStatus === "UNCERTAIN" || claimStatus === "RECONCILIATION") {
          summary.uncertain++;
          summary.lastErrorCode = `BITREFILL_ROOT_${claimStatus}`;
          continue;
        }
        summary.failed++;
        summary.lastErrorCode = `BITREFILL_CLAIM_REJECTED:${claimAction || "UNKNOWN"}:${claimStatus || "UNKNOWN"}`;
        continue;
      }

      const { data: root, error: rootReadErr } = await service
        .from("supplier_fulfillment_requests")
        .select("id,status,request_id,attempt_token")
        .eq("order_item_id", candidate.orderItemId)
        .eq("supplier", "bitrefill")
        .single();
      const claimedAttemptToken = String(claimRootResult?.attempt_token ?? root?.attempt_token ?? "");
      if (rootReadErr || !root?.id || !claimedAttemptToken) {
        throw new Error("BITREFILL_ROOT_READ_FAILED");
      }
      claimedRoot = {
        requestId: String(root.request_id),
        attemptToken: claimedAttemptToken,
      };

      const semanticHash = createHash("sha256")
        .update(JSON.stringify({
          supplier: "bitrefill",
          orderId: candidate.orderId,
          orderItemId: candidate.orderItemId,
          productId: candidate.supplierProductId,
          sku: candidate.supplierSku,
          quantity: candidate.quantity,
        }))
        .digest("hex");

      const maxUnitCostForItem = Math.max(unitUsdCost, candidate.maxUnitCostUsd ?? unitUsdCost);
      const faceValText = String(candidate.supplierSku).trim();
      const validFaceVal = /^(0|[1-9][0-9]*)(\.[0-9]{1,6})?$/.test(faceValText) ? faceValText : null;

      const units = Array.from({ length: candidate.quantity }, (_, idx) => ({
        fulfillment_request_id: root.id,
        order_item_id: candidate.orderItemId,
        unit_index: idx + 1,
        frozen_product_id: candidate.supplierProductId,
        frozen_package_id: candidate.supplierSku,
        frozen_currency: "USD",
        frozen_face_value: validFaceVal,
        quoted_unit_cost: unitUsdCost.toFixed(6),
        max_unit_cost: maxUnitCostForItem.toFixed(6),
      }));

      const { data: claimData, error: attemptErr } = await service.rpc("internal_supplier_purchase_claim", {
        p_supplier: "bitrefill",
        p_logical_key: logicalKey,
        p_semantic_hash: semanticHash,
        p_items: units,
      });
      if (attemptErr || !claimData) {
        throw new Error(`BITREFILL_ATTEMPT_CLAIM_FAILED:${attemptErr?.message ?? "UNKNOWN"}`);
      }

      const claimOutcome = String((claimData as { result?: string }).result ?? "").toUpperCase();
      const attemptId = String((claimData as { attempt_id?: string; id?: string }).attempt_id ?? (claimData as { id?: string }).id ?? "");
      if (!attemptId) throw new Error("BITREFILL_ATTEMPT_ID_MISSING");
      if (claimOutcome && claimOutcome !== "CLAIMED") {
        // Attempt was already claimed by a concurrent worker — never submit a duplicate external purchase.
        outcomeRecorded = true;
        console.info("[Bitrefill] skipping duplicate attempt claim", {
          orderId: candidate.orderId,
          attemptId,
          claimOutcome,
        });
        continue;
      }

      // Transition CLAIMED -> SUBMITTING before external POST (strictly require TRANSITIONED result)
      const { data: subData, error: subErr } = await service.rpc("internal_supplier_purchase_transition", {
        p_attempt_id: attemptId,
        p_expected_status: "CLAIMED",
        p_next_status: "SUBMITTING",
        p_external_invoice_id: null,
      });
      if (subErr) throw new Error(`BITREFILL_TRANSITION_SUBMITTING_FAILED:${subErr.message}`);
      const subOutcome = String((subData as { result?: string } | null)?.result ?? "").toUpperCase();
      if (subOutcome && subOutcome !== "TRANSITIONED") {
        outcomeRecorded = true;
        console.info("[Bitrefill] skipping external purchase due to transition state conflict", {
          orderId: candidate.orderId,
          attemptId,
          subOutcome,
        });
        continue;
      }

      // 4. Execute single MCP buy-products USD balance purchase
      let purchased: { invoiceId: string; uncertain: boolean };
      try {
        purchased = await client.purchaseWithUsdBalance({
          productId: candidate.supplierProductId,
          packageValue: candidate.supplierSku,
          quantity: candidate.quantity,
        });
      } catch (buyErr) {
        const msg = buyErr instanceof Error ? buyErr.message : "BITREFILL_BUY_FAILED";
        console.error("[Bitrefill] buy-products failed", {
          orderId: candidate.orderId,
          productId: candidate.supplierProductId,
          sku: candidate.supplierSku,
          code: msg,
        });
        await service.rpc("internal_supplier_purchase_transition", {
          p_attempt_id: attemptId,
          p_expected_status: "SUBMITTING",
          p_next_status: "UNCERTAIN",
          p_external_invoice_id: null,
        });
        await recordBitrefillNonFulfilledOutcome({
          service,
          orderId: candidate.orderId,
          orderItemId: candidate.orderItemId,
          requestId: claimedRoot.requestId,
          attemptToken: claimedRoot.attemptToken,
          status: "UNCERTAIN",
          retryable: true,
          errorCode: msg,
          invoiceId: null,
          triggerSource,
        });
        outcomeRecorded = true;
        summary.uncertain++;
        summary.lastErrorCode = msg;
        continue;
      }

      // 5. Persist external invoice ID immediately
      await service.rpc("internal_supplier_purchase_transition", {
        p_attempt_id: attemptId,
        p_expected_status: "SUBMITTING",
        p_next_status: "EXTERNAL_CREATED",
        p_external_invoice_id: purchased.invoiceId,
      });

      // 6. Poll REST GET /v2/invoices/{invoiceId} until delivered (bounded window)
      let delivered = false;
      let deliveryFailed = false;
      let linkOnlyRedemption = false;
      let esimLpaMissing = false;
      let failedErrorCode = "BITREFILL_DELIVERY_FAILED";
      for (let i = 0; i <= pollDelaysMs.length; i++) {
        if (i > 0) await sleep(pollDelaysMs[i - 1]);
        try {
          const res = await client.fetchDeliverables(
            purchased.invoiceId,
            candidate.deliveryKind ? { deliveryKind: candidate.deliveryKind } : undefined
          );
          if (res.delivered && res.content) {
            await commitBitrefillDelivery({
              service,
              orderId: candidate.orderId,
              orderItemId: candidate.orderItemId,
              requestId: claimedRoot.requestId,
              attemptToken: claimedRoot.attemptToken,
              attemptId,
              invoiceId: purchased.invoiceId,
              content: res.content,
              actualUsdCost: res.actualUsdCost ?? totalUsdCost,
              quantity: candidate.quantity,
              usdCnyRate,
            });
            delivered = true;
            outcomeRecorded = true;
            summary.fulfilled++;
            break;
          }
          if (res.status === "link_only_redemption") {
            // Fast fail-stop: upstream already delivered an external link with no usable code/pin or LPA.
            // Abort remaining poll delays immediately and escalate to manual review without leaking any link.
            linkOnlyRedemption = true;
            break;
          }
          if (res.status === "esim_lpa_missing") {
            // Fast fail-stop: upstream marked eSIM delivered without a valid GSMA LPA URI.
            esimLpaMissing = true;
            break;
          }
          if (res.failed) {
            deliveryFailed = true;
            const rawErr = (res as { error?: unknown; status?: unknown }).error ?? (res as { status?: unknown }).status;
            failedErrorCode = rawErr ? `BITREFILL_DELIVERY_FAILED:${String(rawErr)}` : "BITREFILL_DELIVERY_FAILED";
            break;
          }
        } catch {
          // Keep polling within bounded window
        }
      }

      if (linkOnlyRedemption) {
        await handleBitrefillLinkOnlyRedemption({
          service,
          candidate,
          requestId: claimedRoot.requestId,
          attemptToken: claimedRoot.attemptToken,
          invoiceId: purchased.invoiceId,
          triggerSource,
          usdCnyRate,
          liveUsdCost: unitUsdCost,
          liveCostCny: Number((totalUsdCost * usdCnyRate).toFixed(2)),
        });
        outcomeRecorded = true;
        summary.uncertain++;
        summary.lastErrorCode = BITREFILL_LINK_ONLY_ERROR_CODE;
      } else if (esimLpaMissing) {
        await handleBitrefillEsimLpaMissing({
          service,
          candidate,
          requestId: claimedRoot.requestId,
          attemptToken: claimedRoot.attemptToken,
          invoiceId: purchased.invoiceId,
          triggerSource,
          usdCnyRate,
          liveUsdCost: unitUsdCost,
          liveCostCny: Number((totalUsdCost * usdCnyRate).toFixed(2)),
        });
        outcomeRecorded = true;
        summary.uncertain++;
        summary.lastErrorCode = BITREFILL_ESIM_LPA_MISSING_ERROR_CODE;
      } else if (deliveryFailed) {
        await recordBitrefillNonFulfilledOutcome({
          service,
          orderId: candidate.orderId,
          orderItemId: candidate.orderItemId,
          requestId: claimedRoot.requestId,
          attemptToken: claimedRoot.attemptToken,
          status: "FAILED",
          retryable: false,
          errorCode: failedErrorCode,
          invoiceId: purchased.invoiceId,
          triggerSource,
        });
        outcomeRecorded = true;
        try {
          await service
            .from("supplier_purchase_attempts")
            .update({ status: "FAILED" })
            .eq("supplier", "bitrefill")
            .eq("id", attemptId)
            .in("status", ["EXTERNAL_CREATED", "RECONCILING"]);
        } catch {
          // Best-effort attempt finalization
        }
        summary.failed++;
        summary.lastErrorCode = failedErrorCode;
      } else if (!delivered) {
        await recordBitrefillNonFulfilledOutcome({
          service,
          orderId: candidate.orderId,
          orderItemId: candidate.orderItemId,
          requestId: claimedRoot.requestId,
          attemptToken: claimedRoot.attemptToken,
          status: "UNCERTAIN",
          retryable: true,
          errorCode: "BITREFILL_DELIVERY_PENDING",
          invoiceId: purchased.invoiceId,
          triggerSource,
        });
        outcomeRecorded = true;
        summary.uncertain++;
        summary.lastErrorCode = "BITREFILL_DELIVERY_PENDING";
      }
    } catch (err) {
      const errorCode = err instanceof Error ? err.message : String(err);
      console.error("[Bitrefill] fulfillment error", {
        orderId: candidate.orderId,
        productId: candidate.supplierProductId,
        sku: candidate.supplierSku,
        error: errorCode,
      });
      if (claimedRoot && !outcomeRecorded) {
        await recordBitrefillNonFulfilledOutcome({
          service,
          orderId: candidate.orderId,
          orderItemId: candidate.orderItemId,
          requestId: claimedRoot.requestId,
          attemptToken: claimedRoot.attemptToken,
          status: "FAILED",
          retryable: true,
          errorCode,
          invoiceId: null,
          triggerSource,
        });
        outcomeRecorded = true;
      }
      summary.failed++;
      summary.lastErrorCode = errorCode;
    }
  }

  return summary;
}
