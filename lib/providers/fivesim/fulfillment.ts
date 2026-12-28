import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { autoRefundOrderToBalance } from "@/lib/orders/auto-refund-to-balance";
import {
  buyFivesimActivation,
  cancelFivesimOrder,
  checkFivesimOrder,
  FivesimError,
  getCachedFivesimProductPrices,
  isFivesimAutoPurchaseEnabled,
  type FivesimOrderSnapshot,
  type FivesimSmsEntry,
} from "./client";
import {
  computeFivesimMaxAllowedUpstreamUsd,
  evaluateFivesimLiveQuoteGuard,
  getFivesimCountryLabel,
  getFivesimProductLabel,
} from "./pricing.mjs";
import { resolveEffectivePaidUnitCny } from "../core/effective-paid-unit.mjs";
import { zeroSupplierSummary } from "../core/supplier-router-core.mjs";
import {
  isSupplierInsufficientBalanceError,
  notifySupplierInsufficientBalance,
} from "../core/supplier-balance-alert";
import type { SupplierClaim, SupplierFulfillmentSummary } from "../core/types";

export type TempPhoneActivationRow = {
  id: string;
  order_id: string;
  order_item_id: string | null;
  order_no: string;
  user_id: string;
  provider: string;
  upstream_order_id: string;
  phone: string;
  country: string;
  country_label: string;
  operator: string;
  product_code: string;
  product_label: string;
  status: string;
  upstream_status: string;
  upstream_cost_usd: number;
  exchange_rate: number;
  sell_price_cny: number;
  sms_messages: FivesimSmsEntry[];
  latest_code: string | null;
  received_at: string | null;
  expires_at: string | null;
  refunded: boolean;
  refund_reason: string | null;
  refunded_at: string | null;
  refund_transaction_no: string | null;
  last_polled_at: string | null;
  created_at: string;
  updated_at: string;
};

export const TEMP_PHONE_PUBLIC_SELECT =
  "id,order_id,order_no,phone,country,country_label,operator,product_code,product_label,status,upstream_status,sell_price_cny,sms_messages,latest_code,received_at,expires_at,refunded,refund_reason,refunded_at,last_polled_at,created_at,updated_at";

export type TempPhonePublicActivation = {
  id: string;
  order_id: string;
  order_no: string;
  phone: string;
  country: string;
  country_label: string;
  operator: string;
  product_code: string;
  product_label: string;
  status: string;
  upstream_status: string;
  sell_price_cny: number;
  sms_messages: FivesimSmsEntry[];
  latest_code: string | null;
  received_at: string | null;
  expires_at: string | null;
  refunded: boolean;
  refund_reason: string | null;
  refunded_at: string | null;
  last_polled_at: string | null;
  created_at: string;
  updated_at: string;
};

export function sanitizeTempPhoneActivationForClient(
  row: Partial<TempPhoneActivationRow> | null | undefined
): TempPhonePublicActivation | null {
  if (!row || !row.id) return null;
  return {
    id: String(row.id),
    order_id: String(row.order_id ?? ""),
    order_no: String(row.order_no ?? ""),
    phone: String(row.phone ?? ""),
    country: String(row.country ?? ""),
    country_label: String(row.country_label ?? ""),
    operator: String(row.operator ?? ""),
    product_code: String(row.product_code ?? ""),
    product_label: String(row.product_label ?? ""),
    status: String(row.status ?? "pending"),
    upstream_status: String(row.upstream_status ?? ""),
    sell_price_cny: Number(row.sell_price_cny ?? 0),
    sms_messages: Array.isArray(row.sms_messages) ? row.sms_messages : [],
    latest_code: row.latest_code ?? null,
    received_at: row.received_at ?? null,
    expires_at: row.expires_at ?? null,
    refunded: Boolean(row.refunded),
    refund_reason: row.refund_reason ?? null,
    refunded_at: row.refunded_at ?? null,
    last_polled_at: row.last_polled_at ?? null,
    created_at: String(row.created_at ?? ""),
    updated_at: String(row.updated_at ?? ""),
  };
}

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
  return {
    action: data.action as SupplierClaim["action"],
    requestId: String(data.request_id ?? ""),
    attemptToken: typeof data.attempt_token === "string" ? data.attempt_token : null,
    status: String(data.status ?? ""),
    orderCode: typeof data.provider_order_code === "string" ? data.provider_order_code : null,
  };
}

const REFUNDABLE_ACTIVATION_STATUSES = ["canceled", "timeout", "banned"] as const;

function smsMessagesSignature(messages: FivesimSmsEntry[] | null | undefined): string {
  if (!Array.isArray(messages) || messages.length === 0) return "[]";
  return JSON.stringify(
    messages.map((m) => ({
      code: m?.code ?? null,
      text: m?.text ?? null,
      sender: m?.sender ?? null,
      date: m?.date ?? null,
    }))
  );
}

/**
 * 未收到短信的全球接码取消或超时后，幂等原子全额退回客户站内余额。
 * - 先在 temp_phone_activations 上用条件更新原子占位（确认 refunded=false、latest_code IS NULL、status IN ('canceled','timeout','banned') 且无短信），
 *   再调用 `autoRefundOrderToBalance`（DB 幂等）；若退款失败则回滚占位。
 */
export async function refundTempPhoneActivationIfEligible(
  service: SupabaseClient,
  activation: TempPhoneActivationRow,
  input: { reason: string; userVisibleNote: string }
): Promise<{
  refunded: boolean;
  alreadyRefunded?: boolean;
  amount?: number;
  transactionNo?: string | null;
  error?: string;
}> {
  if (activation.refunded) {
    return {
      refunded: true,
      alreadyRefunded: true,
      amount: Number(activation.sell_price_cny ?? 0),
      transactionNo: activation.refund_transaction_no ?? null,
    };
  }
  const existingSms = Array.isArray(activation.sms_messages) ? activation.sms_messages : [];
  if (existingSms.length > 0 || activation.latest_code) {
    return { refunded: false, error: "SMS_ALREADY_RECEIVED" };
  }
  if (!REFUNDABLE_ACTIVATION_STATUSES.includes(activation.status as (typeof REFUNDABLE_ACTIVATION_STATUSES)[number])) {
    return { refunded: false, error: "STATUS_NOT_REFUNDABLE" };
  }

  const refundAmount = Number(Number(activation.sell_price_cny ?? 0).toFixed(2));
  if (!Number.isFinite(refundAmount) || refundAmount <= 0) {
    return { refunded: false, error: "INVALID_REFUND_AMOUNT" };
  }

  const rollbackClaim = async () => {
    await service
      .from("temp_phone_activations")
      .update({
        refunded: false,
        refund_reason: null,
        refunded_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", activation.id)
      .eq("refunded", true)
      .is("refund_transaction_no", null);
  };

  // Atomic conditional DB claim BEFORE calling autoRefundOrderToBalance so concurrent cancel/poll/reconcile workers cannot race
  const claimAtIso = new Date().toISOString();
  const { data: claimedRows, error: claimErr } = await service
    .from("temp_phone_activations")
    .update({
      refunded: true,
      refund_reason: input.reason.slice(0, 200),
      refunded_at: claimAtIso,
      updated_at: claimAtIso,
    })
    .eq("id", activation.id)
    .eq("refunded", false)
    .is("latest_code", null)
    .in("status", [...REFUNDABLE_ACTIVATION_STATUSES])
    .select("id,sms_messages,latest_code,status,refund_transaction_no");

  if (claimErr) {
    return { refunded: false, error: "REFUND_CLAIM_FAILED" };
  }

  if (!Array.isArray(claimedRows) || claimedRows.length !== 1) {
    const { data: latestRow } = await service
      .from("temp_phone_activations")
      .select("refunded,refund_transaction_no,sms_messages,latest_code,status")
      .eq("id", activation.id)
      .maybeSingle();
    if (latestRow && Boolean((latestRow as { refunded?: unknown }).refunded)) {
      return {
        refunded: true,
        alreadyRefunded: true,
        amount: refundAmount,
        transactionNo: ((latestRow as { refund_transaction_no?: string | null }).refund_transaction_no) ?? null,
      };
    }
    const latestSms = Array.isArray((latestRow as { sms_messages?: unknown } | null)?.sms_messages)
      ? ((latestRow as { sms_messages: unknown[] }).sms_messages)
      : [];
    if (latestSms.length > 0 || (latestRow as { latest_code?: unknown } | null)?.latest_code) {
      return { refunded: false, error: "SMS_ALREADY_RECEIVED" };
    }
    return { refunded: false, error: "REFUND_NOT_ELIGIBLE" };
  }

  const claimedRow = claimedRows[0] as { sms_messages?: unknown; latest_code?: unknown };
  if (
    (Array.isArray(claimedRow.sms_messages) && claimedRow.sms_messages.length > 0) ||
    Boolean(claimedRow.latest_code)
  ) {
    await rollbackClaim().catch(() => undefined);
    return { refunded: false, error: "SMS_ALREADY_RECEIVED" };
  }

  let res: Awaited<ReturnType<typeof autoRefundOrderToBalance>>;
  try {
    res = await autoRefundOrderToBalance(service, {
      orderId: activation.order_id,
      amount: refundAmount,
      requestId: `TEMP-PHONE-RF:${activation.order_id}`,
      reason: input.reason,
      userVisibleNote: input.userVisibleNote,
      suppressTelegramNotify: true,
    });
  } catch (err) {
    await rollbackClaim().catch(() => undefined);
    return { refunded: false, error: err instanceof Error ? err.message : "AUTO_REFUND_FAILED" };
  }

  if (!res.ok) {
    await rollbackClaim().catch(() => undefined);
    return { refunded: false, error: res.error ?? "AUTO_REFUND_FAILED" };
  }

  const finalizeIso = new Date().toISOString();
  await service
    .from("temp_phone_activations")
    .update({
      refund_transaction_no: res.transactionNo ?? null,
      updated_at: finalizeIso,
    })
    .eq("id", activation.id)
    .eq("refunded", true);

  return {
    refunded: true,
    alreadyRefunded: res.idempotent === true,
    amount: res.refundAmount ?? refundAmount,
    transactionNo: res.transactionNo ?? null,
  };
}

/**
 * 同步 5sim 上游激活状态与短信验证码；
 * - 仅当 status / upstream_status / sms_messages / latest_code / expires_at / received_at 发生真实跃迁时才 UPDATE DB（Egress 止血）；
 * - 若上游已超时/取消/禁用且 0 短信，自动幂等全额退回站内余额。
 */
export async function syncTempPhoneActivationWithUpstream(
  service: SupabaseClient,
  activation: TempPhoneActivationRow,
  upstreamSnapshot?: FivesimOrderSnapshot
): Promise<{
  activation: TempPhoneActivationRow;
  autoRefunded: boolean;
  dbUpdated: boolean;
}> {
  const snap = upstreamSnapshot ?? (await checkFivesimOrder(activation.upstream_order_id));
  const nowIso = new Date().toISOString();
  const hasSms = snap.sms.length > 0;
  const nextStatus = hasSms && snap.status === "pending" ? "received" : snap.status;
  const nextUpstreamStatus = snap.upstreamStatus || activation.upstream_status;
  const nextLatestCode = snap.latestCode ?? activation.latest_code;
  const nextExpiresAt = snap.expiresAt ?? activation.expires_at;
  const nextReceivedAt = hasSms && !activation.received_at ? nowIso : activation.received_at;

  const statusChanged = nextStatus !== activation.status;
  const upstreamStatusChanged = nextUpstreamStatus !== activation.upstream_status;
  const smsChanged = smsMessagesSignature(snap.sms) !== smsMessagesSignature(activation.sms_messages);
  const codeChanged = (nextLatestCode ?? null) !== (activation.latest_code ?? null);
  const expiresChanged = (nextExpiresAt ?? null) !== (activation.expires_at ?? null);
  const receivedAtChanged = (nextReceivedAt ?? null) !== (activation.received_at ?? null);
  const hasMeaningfulChange =
    statusChanged || upstreamStatusChanged || smsChanged || codeChanged || expiresChanged || receivedAtChanged;

  let current: TempPhoneActivationRow = activation;
  let dbUpdated = false;

  if (hasMeaningfulChange) {
    const patch: Record<string, unknown> = {
      status: nextStatus,
      upstream_status: nextUpstreamStatus,
      sms_messages: snap.sms,
      latest_code: nextLatestCode,
      expires_at: nextExpiresAt,
      last_polled_at: nowIso,
      updated_at: nowIso,
    };
    if (receivedAtChanged && nextReceivedAt) {
      patch.received_at = nextReceivedAt;
    }

    const { data: updated, error: updateErr } = await service
      .from("temp_phone_activations")
      .update(patch)
      .eq("id", activation.id)
      .select("*")
      .maybeSingle();

    if (!updateErr) {
      dbUpdated = true;
    }
    current = (updated as TempPhoneActivationRow | null) ?? {
      ...activation,
      status: nextStatus,
      upstream_status: nextUpstreamStatus,
      sms_messages: snap.sms,
      latest_code: nextLatestCode,
      expires_at: nextExpiresAt,
      received_at: nextReceivedAt,
      last_polled_at: nowIso,
      updated_at: nowIso,
    };
  }

  let autoRefunded = false;
  if (
    !current.refunded &&
    !hasSms &&
    !current.latest_code &&
    REFUNDABLE_ACTIVATION_STATUSES.includes(current.status as (typeof REFUNDABLE_ACTIVATION_STATUSES)[number])
  ) {
    const label = `${current.country_label || current.country} · ${current.product_label || current.product_code}`;
    const refundRes = await refundTempPhoneActivationIfEligible(service, current, {
      reason: `全球接码未收到短信（${current.upstream_status}），自动全额退回客户站内余额`,
      userVisibleNote: `全球接码（${label}，${current.phone}）在有效期内未收到验证码，实付金额 ¥${Number(current.sell_price_cny).toFixed(2)} 已自动全额退回您的站内余额`,
    });
    if (refundRes.refunded) {
      autoRefunded = !refundRes.alreadyRefunded;
      const { data: refreshed } = await service
        .from("temp_phone_activations")
        .select("*")
        .eq("id", activation.id)
        .maybeSingle();
      if (refreshed) current = refreshed as TempPhoneActivationRow;
    }
  }

  return { activation: current, autoRefunded, dbUpdated };
}

export type ReconcilePendingTempPhoneBatchResult = {
  ok: boolean;
  dryRun: boolean;
  scanned: number;
  eligible: number;
  synced: number;
  autoRefunded: number;
  failed: number;
  items: Array<{
    id: string;
    orderNo: string;
    previousStatus: string;
    nextStatus: string;
    autoRefunded: boolean;
    dbUpdated: boolean;
    error?: string;
  }>;
};

/**
 * 定时巡检处于 `pending` 且已过 `expires_at` 或长时间未同步的 5SIM 激活单：
 * 即使买家关闭页面不再轮询，超时未收码也能及时同步上游终态并自动全额退回站内余额。
 */
export async function reconcilePendingTempPhoneActivationsBatch(
  service: SupabaseClient,
  options: {
    limit?: number;
    dryRun?: boolean;
    staleSyncSeconds?: number;
    nowMs?: number;
  } = {}
): Promise<ReconcilePendingTempPhoneBatchResult> {
  const limit = Math.max(1, Math.min(Math.trunc(options.limit ?? 20) || 20, 50));
  const dryRun = options.dryRun === true;
  const staleSyncMs = Math.max(30, Math.trunc(options.staleSyncSeconds ?? 180) || 180) * 1000;
  const nowMs = options.nowMs ?? Date.now();
  const staleCutoffMs = nowMs - staleSyncMs;

  const isDueForReconcile = (row: TempPhoneActivationRow): boolean => {
    const expMs = Date.parse(String(row.expires_at ?? ""));
    if (Number.isFinite(expMs) && expMs <= nowMs) return true;
    const lastSyncRef = row.last_polled_at || row.updated_at || row.created_at;
    const lastSyncMs = Date.parse(String(lastSyncRef ?? ""));
    return Number.isFinite(lastSyncMs) && lastSyncMs <= staleCutoffMs;
  };

  // Primary scan strictly filters status='pending' so PostgreSQL always hits
  // idx_temp_phone_activations_pending_expires and can never be starved by legacy rows.
  const { data: pendingRows, error } = await service
    .from("temp_phone_activations")
    .select("*")
    .eq("status", "pending")
    .eq("refunded", false)
    .order("expires_at", { ascending: true, nullsFirst: false })
    .limit(limit * 2);

  if (error) {
    throw new Error(`TEMP_PHONE_RECONCILE_SCAN_FAILED:${error.message}`);
  }

  const primaryPending = ((pendingRows ?? []) as TempPhoneActivationRow[]).filter(
    (row) => row.status === "pending" && !row.refunded
  );
  const eligiblePending = primaryPending.filter(isDueForReconcile).slice(0, limit);

  // Secondary bounded sweep for legacy rows mistakenly persisted as "received" with 0 SMS
  // (only fills remaining budget after primary pending rows, and filters empty sms_messages in SQL when supported).
  const remainingSlots = Math.max(0, limit - eligiblePending.length);
  let legacyZeroSms: TempPhoneActivationRow[] = [];
  if (remainingSlots > 0) {
    const legacyBaseQuery = service
      .from("temp_phone_activations")
      .select("*")
      .eq("status", "received")
      .eq("refunded", false)
      .is("latest_code", null);
    const legacyFilteredQuery =
      typeof (legacyBaseQuery as { filter?: unknown }).filter === "function"
        ? (
            legacyBaseQuery as {
              filter: (column: string, operator: string, value: string) => typeof legacyBaseQuery;
            }
          ).filter("sms_messages", "eq", "[]")
        : legacyBaseQuery;
    const { data: legacyRows, error: legacyError } = await legacyFilteredQuery
      .order("expires_at", { ascending: true, nullsFirst: false })
      .limit(remainingSlots * 2);

    if (legacyError) {
      throw new Error(`TEMP_PHONE_RECONCILE_LEGACY_SCAN_FAILED:${legacyError.message}`);
    }

    const seenIds = new Set(primaryPending.map((row) => String(row.id)));
    legacyZeroSms = ((legacyRows ?? []) as TempPhoneActivationRow[]).filter((row) => {
      if (seenIds.has(String(row.id))) return false;
      if (row.status !== "received" || row.refunded) return false;
      const hasSms = Array.isArray(row.sms_messages) && row.sms_messages.length > 0;
      return !row.latest_code && !hasSms;
    });
  }

  const allPending = [...primaryPending, ...legacyZeroSms];
  const eligibleRows = [
    ...eligiblePending,
    ...legacyZeroSms.filter(isDueForReconcile).slice(0, remainingSlots),
  ];

  const items: ReconcilePendingTempPhoneBatchResult["items"] = [];
  let synced = 0;
  let autoRefunded = 0;
  let failed = 0;

  if (dryRun) {
    for (const row of eligibleRows) {
      items.push({
        id: String(row.id),
        orderNo: String(row.order_no ?? ""),
        previousStatus: String(row.status ?? "pending"),
        nextStatus: String(row.status ?? "pending"),
        autoRefunded: false,
        dbUpdated: false,
      });
    }
    return {
      ok: true,
      dryRun: true,
      scanned: allPending.length,
      eligible: eligibleRows.length,
      synced: 0,
      autoRefunded: 0,
      failed: 0,
      items,
    };
  }

  for (const row of eligibleRows) {
    try {
      const res = await syncTempPhoneActivationWithUpstream(service, row);
      synced += 1;
      if (res.autoRefunded) autoRefunded += 1;
      items.push({
        id: String(row.id),
        orderNo: String(row.order_no ?? ""),
        previousStatus: String(row.status ?? "pending"),
        nextStatus: String(res.activation.status ?? "pending"),
        autoRefunded: res.autoRefunded,
        dbUpdated: res.dbUpdated,
      });
    } catch (err) {
      failed += 1;
      items.push({
        id: String(row.id),
        orderNo: String(row.order_no ?? ""),
        previousStatus: String(row.status ?? "pending"),
        nextStatus: String(row.status ?? "pending"),
        autoRefunded: false,
        dbUpdated: false,
        error: err instanceof FivesimError ? err.code : err instanceof Error ? err.message : "SYNC_FAILED",
      });
    }
  }

  return {
    ok: failed === 0,
    dryRun: false,
    scanned: allPending.length,
    eligible: eligibleRows.length,
    synced,
    autoRefunded,
    failed,
    items,
  };
}

/**
 * 统一供应商履约处理器：当订单支付成功后（余额/支付宝/微信/USDT），自动向 5sim 取号并写入 `temp_phone_activations`。
 * - 若 5sim 明确无号 / 余额不足 / 拒单，自动全额退回用户站内余额，避免收款不出号。
 */
export async function fulfillFivesimOrderWithSupabase(
  service: SupabaseClient,
  orderId: string,
  triggerSource: string
): Promise<SupplierFulfillmentSummary> {
  const summary = zeroSupplierSummary();
  if (!isFivesimAutoPurchaseEnabled()) {
    return summary;
  }

  const { data: order, error: orderError } = await service
    .from("orders")
    .select("id,order_no,user_id,payment_status,status,total_amount,subtotal,discount_amount,addon_amount,customer_email")
    .eq("id", orderId)
    .maybeSingle();

  if (orderError || !order) throw new Error("SUPPLIER_ORDER_READ_FAILED");
  if (
    order.payment_status !== "paid" ||
    ["cancelled", "expired", "refunded", "failed"].includes(String(order.status))
  ) {
    return summary;
  }

  const { data: items, error: itemError } = await service
    .from("order_items")
    .select("id,order_id,product_id,sku_id,product_name,sku_title,quantity,unit_price,line_total,delivery_type,delivery_status,product_snapshot")
    .eq("order_id", orderId);

  if (itemError) throw new Error("SUPPLIER_ITEMS_READ_FAILED");

  const fivesimItems = (items ?? []).filter((item) => {
    if (item.delivery_status === "delivered") return false;
    const snap = asRecord(item.product_snapshot);
    const binding = asRecord(snap.supplier_binding);
    return (
      binding.fulfillment_source === "supplier" &&
      String(binding.supplier ?? "").trim() === "fivesim"
    );
  });

  if (fivesimItems.length === 0) return summary;

  for (const item of fivesimItems) {
    const orderItemId = String(item.id);
    const snap = asRecord(item.product_snapshot);
    const binding = asRecord(snap.supplier_binding);
    const country = String(binding.country ?? "").trim().toLowerCase();
    const operator = String(binding.operator ?? "any").trim().toLowerCase() || "any";
    const productCode = String(binding.product_code ?? binding.supplier_product_id ?? "").trim().toLowerCase();
    const countryLabel = String(binding.country_label ?? getFivesimCountryLabel(country));
    const productLabel = String(binding.product_label ?? getFivesimProductLabel(productCode));
    const exchangeRate = Number(binding.exchange_rate ?? 7.2);
    const paidBreakdown = resolveEffectivePaidUnitCny({
      order,
      items,
      targetItem: item,
    });
    const effectivePaidCny = paidBreakdown.effectiveUnitPaidCny;
    const rawLineCny = Number(Number(item.line_total ?? item.unit_price ?? order.total_amount ?? 0).toFixed(2));
    const sellPriceCny = Number(
      Math.min(
        rawLineCny > 0 ? rawLineCny : effectivePaidCny,
        Number(order.total_amount ?? rawLineCny) >= 0 ? Number(order.total_amount ?? rawLineCny) : rawLineCny,
        effectivePaidCny > 0 ? effectivePaidCny * Math.max(1, Math.trunc(Number(item.quantity ?? 1) || 1)) : 0
      ).toFixed(2)
    );

    if (!country || !productCode) {
      summary.failed += 1;
      summary.lastErrorCode = "FIVESIM_BINDING_INVALID";
      continue;
    }

    summary.handled += 1;
    const requestId = `jianlian:${orderId}:${orderItemId}`;
    const supplierProductId =
      typeof binding.supplier_product_id === "string" && binding.supplier_product_id.trim()
        ? binding.supplier_product_id.trim()
        : `${country}:${operator}:${productCode}`;
    const supplierSku =
      typeof binding.supplier_sku === "string" && binding.supplier_sku.trim()
        ? binding.supplier_sku.trim()
        : null;

    const { data: claimRaw, error: claimError } = await service.rpc("claim_supplier_fulfillment", {
      p_supplier: "fivesim",
      p_order_id: orderId,
      p_order_item_id: orderItemId,
      p_request_id: requestId,
      p_supplier_product_id: supplierProductId,
      p_supplier_sku: supplierSku,
      p_trigger_source: triggerSource,
    });

    if (claimError) {
      console.error("[5sim] claim_supplier_fulfillment failed", {
        orderId,
        orderItemId,
        message: claimError.message,
      });
      summary.uncertain += 1;
      summary.lastErrorCode = "SUPPLIER_CLAIM_FAILED";
      continue;
    }

    let claim: SupplierClaim;
    try {
      claim = parseClaim(claimRaw);
    } catch {
      summary.uncertain += 1;
      summary.lastErrorCode = "SUPPLIER_CLAIM_INVALID";
      continue;
    }

    if (claim.action === "NONE") {
      if (["FULFILLED", "DELIVERED"].includes(claim.status.toUpperCase())) summary.fulfilled += 1;
      else {
        summary.uncertain += 1;
        summary.lastErrorCode = `FIVESIM_CLAIM_${claim.status.toUpperCase() || "UNCERTAIN"}`;
      }
      continue;
    }

    const recordOutcome = async (input: {
      state: "FULFILLED" | "UNCERTAIN" | "FAILED";
      retryable: boolean;
      code: string | null;
      orderCode: string | null;
      deliveredContent: string | null;
      supplierTotalPrice: number | null;
      supplierUnitPrice: number | null;
    }) => {
      const { error: outcomeError } = await service.rpc("record_supplier_fulfillment_outcome", {
        p_supplier: "fivesim",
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
      if (outcomeError) {
        console.error("[5sim] record_supplier_fulfillment_outcome failed", {
          orderId,
          orderItemId,
          state: input.state,
          message: outcomeError.message,
        });
        throw new Error("SUPPLIER_OUTCOME_WRITE_FAILED");
      }
    };

    let allocatedUpstreamOrderId: string | null = null;
    try {
      // 1. Fail-closed DB readiness & idempotency check BEFORE spending upstream balance
      const { data: existingActivation, error: existingActivationErr } = await service
        .from("temp_phone_activations")
        .select("*")
        .eq("order_id", orderId)
        .maybeSingle();

      if (existingActivationErr) {
        console.error("[5sim] temp_phone_activations precheck failed; aborting upstream purchase", {
          orderId,
          code: existingActivationErr.code,
          message: existingActivationErr.message,
        });
        throw new FivesimError(
          "TEMP_PHONE_SCHEMA_UNAVAILABLE",
          "全球接码记录表暂不可用，已中止向上游取号以防扣费丢单",
          503
        );
      }

      let phone = existingActivation?.phone ? String(existingActivation.phone) : "";
      let upstreamOrderId = existingActivation?.upstream_order_id ? String(existingActivation.upstream_order_id) : "";
      let upstreamCostUsd = Number(existingActivation?.upstream_cost_usd ?? binding.upstream_cost_usd ?? 0);

      if (!existingActivation) {
        const maxAllowedUpstreamUsd = computeFivesimMaxAllowedUpstreamUsd({
          effectivePaidCny,
          exchangeRate,
        });
        if (maxAllowedUpstreamUsd <= 0) {
          throw new FivesimError(
            "FIVESIM_PROFIT_GUARD_BLOCKED",
            "实付金额异常或不足以覆盖上游通道，已中止取号",
            409
          );
        }

        const liveQuotes = await getCachedFivesimProductPrices({
          country,
          product: productCode,
          force: true,
          timeoutMs: 4500,
        }).catch(() => []);
        const quoteGuard = evaluateFivesimLiveQuoteGuard({
          quotes: liveQuotes,
          operator,
          maxAllowedUpstreamUsd,
        });
        if (!quoteGuard.allowed) {
          throw new FivesimError(
            quoteGuard.code || "FIVESIM_COST_EXCEEDS_PAID_PRICE",
            "当前通道实时价格波动超出订单实付金额，已中止取号",
            409
          );
        }

        const allocated = await buyFivesimActivation({
          country,
          operator,
          product: productCode,
          maxPrice: maxAllowedUpstreamUsd,
        });
        if (allocated.price > maxAllowedUpstreamUsd + 1e-6) {
          console.warn("[5sim] upstream_price_exceeded_cap", {
            orderId,
            orderItemId,
            upstreamOrderId: allocated.id,
            allocatedPrice: allocated.price,
            maxAllowedUpstreamUsd,
            effectivePaidCny,
          });
        }
        allocatedUpstreamOrderId = allocated.id;
        phone = allocated.phone;
        upstreamOrderId = allocated.id;
        upstreamCostUsd = allocated.price > 0 ? allocated.price : Number(binding.upstream_cost_usd ?? 0);

        const { error: insertErr } = await service.from("temp_phone_activations").upsert(
          {
            order_id: orderId,
            order_item_id: orderItemId,
            order_no: String(order.order_no),
            user_id: String(order.user_id),
            provider: "fivesim",
            upstream_order_id: allocated.id,
            phone: allocated.phone,
            country: allocated.country || country,
            country_label: countryLabel,
            operator: allocated.operator || operator,
            product_code: allocated.product || productCode,
            product_label: productLabel,
            status: allocated.status,
            upstream_status: allocated.upstreamStatus,
            upstream_cost_usd: upstreamCostUsd,
            exchange_rate: Number.isFinite(exchangeRate) && exchangeRate > 0 ? exchangeRate : 7.2,
            sell_price_cny: sellPriceCny,
            sms_messages: allocated.sms,
            latest_code: allocated.latestCode,
            expires_at: allocated.expiresAt,
          },
          { onConflict: "order_id", ignoreDuplicates: true }
        );

        if (insertErr) {
          await cancelFivesimOrder(allocated.id).catch(() => undefined);
          throw new Error(`TEMP_PHONE_ACTIVATION_INSERT_FAILED:${insertErr.code ?? "UNKNOWN"}`);
        }

        // Re-read persisted row from DB as the single source of truth so onConflict(ignoreDuplicates)
        // never causes order_deliveries to display a different phone than temp_phone_activations.
        const { data: persistedActivation, error: persistedErr } = await service
          .from("temp_phone_activations")
          .select("phone,upstream_order_id,upstream_cost_usd")
          .eq("order_id", orderId)
          .maybeSingle();

        if (persistedErr || !persistedActivation?.upstream_order_id || !persistedActivation?.phone) {
          await cancelFivesimOrder(allocated.id).catch(() => undefined);
          throw new Error("TEMP_PHONE_ACTIVATION_VERIFY_FAILED");
        }

        const persistedUpstreamId = String(persistedActivation.upstream_order_id);
        if (persistedUpstreamId !== allocated.id) {
          // Another worker won the unique order_id slot; release our duplicate upstream allocation best-effort.
          await cancelFivesimOrder(allocated.id).catch(() => undefined);
        }
        phone = String(persistedActivation.phone);
        upstreamOrderId = persistedUpstreamId;
        const persistedCost = Number(persistedActivation.upstream_cost_usd ?? 0);
        if (Number.isFinite(persistedCost) && persistedCost > 0) {
          upstreamCostUsd = persistedCost;
        }
      }

      const unitCostCny =
        Number.isFinite(upstreamCostUsd) && upstreamCostUsd > 0 && Number.isFinite(exchangeRate)
          ? Number((upstreamCostUsd * exchangeRate).toFixed(4))
          : null;

      await recordOutcome({
        state: "FULFILLED",
        retryable: false,
        code: null,
        orderCode: `fivesim_${upstreamOrderId}`,
        deliveredContent: `全球接码：${phone}\n应用：${productLabel}（${countryLabel} / ${operator}）\n请前往「全球接码」工作台实时接收短信验证码；未收到短信可取消自动全额退回站内余额。`,
        supplierTotalPrice: unitCostCny,
        supplierUnitPrice: unitCostCny,
      });
      summary.fulfilled += 1;
    } catch (error) {
      const isFsErr = error instanceof FivesimError;
      const rawErrCode =
        isFsErr
          ? error.code
          : error instanceof Error && /^[A-Z0-9_:-]{3,80}$/.test(error.message)
            ? error.message
            : "FIVESIM_FULFILLMENT_ERROR";
      const code = rawErrCode;
      const deterministicFailure =
        isFsErr &&
        !allocatedUpstreamOrderId &&
        [
          "FIVESIM_NO_FREE_PHONES",
          "FIVESIM_INSUFFICIENT_BALANCE",
          "FIVESIM_RATING_RESTRICTED",
          "FIVESIM_BAD_COUNTRY",
          "FIVESIM_BAD_OPERATOR",
          "FIVESIM_BAD_PRODUCT",
          "FIVESIM_COST_EXCEEDS_PAID_PRICE",
          "FIVESIM_PROFIT_GUARD_BLOCKED",
        ].includes(error.code);
      const retryable = !deterministicFailure;
      const outcomeState: "UNCERTAIN" | "FAILED" = retryable ? "UNCERTAIN" : "FAILED";
      const recordedOrderCode = allocatedUpstreamOrderId
        ? `fivesim_${allocatedUpstreamOrderId}`
        : claim.orderCode || null;

      try {
        await recordOutcome({
          state: outcomeState,
          retryable,
          code,
          orderCode: recordedOrderCode,
          deliveredContent: null,
          supplierTotalPrice: null,
          supplierUnitPrice: null,
        });
      } catch {
        // Keep moving to refund/alert
      }

      if (outcomeState === "UNCERTAIN") summary.uncertain += 1;
      else summary.failed += 1;
      summary.lastErrorCode = code;

      // 上游明确无号/余额不足/成本超限/拒单且未扣取号码时，自动全额退回用户站内余额
      const refundAmountCny =
        effectivePaidCny > 0
          ? Number(Math.min(sellPriceCny > 0 ? sellPriceCny : effectivePaidCny, effectivePaidCny).toFixed(2))
          : sellPriceCny;
      if (deterministicFailure && !claim.orderCode && !allocatedUpstreamOrderId && refundAmountCny > 0) {
        const isPriceDrift = code === "FIVESIM_COST_EXCEEDS_PAID_PRICE" || code === "FIVESIM_PROFIT_GUARD_BLOCKED";
        await autoRefundOrderToBalance(service, {
          orderId,
          amount: refundAmountCny,
          requestId: isPriceDrift ? `TEMP-PHONE-PRICE-RF:${orderId}` : `TEMP-PHONE-OOS-RF:${orderId}`,
          reason: isPriceDrift
            ? `全球接码（${countryLabel} · ${productLabel}）实时成本超出实付金额（${code}），自动全额退回客户站内余额`
            : `全球接码（${countryLabel} · ${productLabel}）取号失败（${code}），自动全额退回客户站内余额`,
          userVisibleNote: isPriceDrift
            ? `全球接码（${countryLabel} · ${productLabel}）当前通道实时价格波动超出实付金额，已中止取号并将实付金额 ¥${refundAmountCny.toFixed(2)} 自动退回您的站内余额，请刷新最新报价后重试`
            : `全球接码（${countryLabel} · ${productLabel}）当前通道暂无可用号码，实付金额 ¥${refundAmountCny.toFixed(2)} 已自动全额退回您的站内余额，请更换其他国家/运营商重试`,
          suppressTelegramNotify: true,
        });
      }

      if (isSupplierInsufficientBalanceError(error) || code === "FIVESIM_INSUFFICIENT_BALANCE") {
        void notifySupplierInsufficientBalance({
          supplierCode: "fivesim",
          supplierName: "5SIM 全球接码",
          orderId,
          orderItemId,
          productId: `${country}:${operator}:${productCode}`,
          reason: code,
        });
      }
    }
  }

  return summary;
}
