import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { autoRefundOrderToBalance } from "@/lib/orders/auto-refund-to-balance";
import {
  buyFivesimActivation,
  checkFivesimOrder,
  FivesimError,
  isFivesimAutoPurchaseEnabled,
  type FivesimOrderSnapshot,
  type FivesimSmsEntry,
} from "./client";
import { getFivesimCountryLabel, getFivesimProductLabel } from "./pricing.mjs";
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

/**
 * 未收到短信的全球接码取消或超时后，幂等原子全额退回客户站内余额。
 * - 先在 temp_phone_activations 上检查无短信且未退款，乐观锁抢占后再调用 `autoRefundOrderToBalance`（DB 幂等）。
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

  const refundAmount = Number(Number(activation.sell_price_cny ?? 0).toFixed(2));
  if (!Number.isFinite(refundAmount) || refundAmount <= 0) {
    return { refunded: false, error: "INVALID_REFUND_AMOUNT" };
  }

  const res = await autoRefundOrderToBalance(service, {
    orderId: activation.order_id,
    amount: refundAmount,
    requestId: `TEMP-PHONE-RF:${activation.order_id}`,
    reason: input.reason,
    userVisibleNote: input.userVisibleNote,
  });

  if (!res.ok) {
    return { refunded: false, error: res.error ?? "AUTO_REFUND_FAILED" };
  }

  const nowIso = new Date().toISOString();
  await service
    .from("temp_phone_activations")
    .update({
      refunded: true,
      refund_reason: input.reason.slice(0, 200),
      refunded_at: nowIso,
      refund_transaction_no: res.transactionNo ?? null,
      updated_at: nowIso,
    })
    .eq("id", activation.id)
    .eq("refunded", false);

  return {
    refunded: true,
    amount: res.refundAmount ?? refundAmount,
    transactionNo: res.transactionNo ?? null,
  };
}

/**
 * 同步 5sim 上游激活状态与短信验证码；若上游已超时/取消/禁用且 0 短信，自动幂等全额退回站内余额。
 */
export async function syncTempPhoneActivationWithUpstream(
  service: SupabaseClient,
  activation: TempPhoneActivationRow,
  upstreamSnapshot?: FivesimOrderSnapshot
): Promise<{
  activation: TempPhoneActivationRow;
  autoRefunded: boolean;
}> {
  const snap = upstreamSnapshot ?? (await checkFivesimOrder(activation.upstream_order_id));
  const nowIso = new Date().toISOString();
  const hasSms = snap.sms.length > 0;
  const nextStatus = hasSms && snap.status === "pending" ? "received" : snap.status;

  const patch: Record<string, unknown> = {
    status: nextStatus,
    upstream_status: snap.upstreamStatus,
    sms_messages: snap.sms,
    latest_code: snap.latestCode ?? activation.latest_code,
    expires_at: snap.expiresAt ?? activation.expires_at,
    last_polled_at: nowIso,
    updated_at: nowIso,
  };
  if (hasSms && !activation.received_at) {
    patch.received_at = nowIso;
  }

  const { data: updated } = await service
    .from("temp_phone_activations")
    .update(patch)
    .eq("id", activation.id)
    .select("*")
    .maybeSingle();

  let current: TempPhoneActivationRow = (updated as TempPhoneActivationRow | null) ?? {
    ...activation,
    status: nextStatus,
    upstream_status: snap.upstreamStatus,
    sms_messages: snap.sms,
    latest_code: snap.latestCode ?? activation.latest_code,
    last_polled_at: nowIso,
  };

  let autoRefunded = false;
  if (
    !current.refunded &&
    !hasSms &&
    !current.latest_code &&
    ["timeout", "canceled", "banned"].includes(current.status)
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

  return { activation: current, autoRefunded };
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
    .select("id,order_no,user_id,payment_status,status,total_amount,customer_email")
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
    const sellPriceCny = Number(Number(item.line_total ?? item.unit_price ?? order.total_amount ?? 0).toFixed(2));

    if (!country || !productCode) {
      summary.failed += 1;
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
      continue;
    }

    let claim: SupplierClaim;
    try {
      claim = parseClaim(claimRaw);
    } catch {
      summary.uncertain += 1;
      continue;
    }

    if (claim.action === "NONE") {
      if (["FULFILLED", "DELIVERED"].includes(claim.status.toUpperCase())) summary.fulfilled += 1;
      else summary.uncertain += 1;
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
        const allocated = await buyFivesimActivation({
          country,
          operator,
          product: productCode,
        });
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
          throw new Error(`TEMP_PHONE_ACTIVATION_INSERT_FAILED:${insertErr.code ?? "UNKNOWN"}`);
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
      const code = isFsErr ? error.code : "FIVESIM_FULFILLMENT_ERROR";
      const deterministicFailure =
        isFsErr &&
        [
          "FIVESIM_NO_FREE_PHONES",
          "FIVESIM_INSUFFICIENT_BALANCE",
          "FIVESIM_RATING_RESTRICTED",
          "FIVESIM_BAD_COUNTRY",
          "FIVESIM_BAD_OPERATOR",
          "FIVESIM_BAD_PRODUCT",
        ].includes(error.code);
      const retryable = !deterministicFailure;
      const outcomeState: "UNCERTAIN" | "FAILED" = retryable ? "UNCERTAIN" : "FAILED";

      try {
        await recordOutcome({
          state: outcomeState,
          retryable,
          code,
          orderCode: claim.orderCode || null,
          deliveredContent: null,
          supplierTotalPrice: null,
          supplierUnitPrice: null,
        });
      } catch {
        // Keep moving to refund/alert
      }

      if (outcomeState === "UNCERTAIN") summary.uncertain += 1;
      else summary.failed += 1;

      // 上游明确无号/余额不足/拒单且未扣取号码时，自动全额退回用户站内余额
      if (deterministicFailure && !claim.orderCode && sellPriceCny > 0) {
        await autoRefundOrderToBalance(service, {
          orderId,
          amount: sellPriceCny,
          requestId: `TEMP-PHONE-OOS-RF:${orderId}`,
          reason: `全球接码（${countryLabel} · ${productLabel}）取号失败（${code}），自动全额退回客户站内余额`,
          userVisibleNote: `全球接码（${countryLabel} · ${productLabel}）当前通道暂无可用号码，实付金额 ¥${sellPriceCny.toFixed(2)} 已自动全额退回您的站内余额，请更换其他国家/运营商重试`,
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
