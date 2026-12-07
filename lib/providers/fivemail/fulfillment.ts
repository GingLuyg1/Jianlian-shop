import "server-only";

import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  allocateFivemailEmail,
  FivemailError,
  isFivemailAutoPurchaseEnabled,
} from "./client";
import {
  extractFivemailSeparatorFromNote,
  formatFivemailDeliveryLine,
} from "./pricing.mjs";
import { zeroSupplierSummary } from "../core/supplier-router-core.mjs";
import {
  isSupplierInsufficientBalanceError,
  notifySupplierInsufficientBalance,
} from "../core/supplier-balance-alert";
import type { SupplierClaim, SupplierFulfillmentSummary } from "../core/types";

const ALLOCATION_CONCURRENCY = 5;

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

function resolvePublicSiteOrigin(): string {
  const raw = String(process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.jianlian.shop").trim();
  return /^https?:\/\//i.test(raw) ? raw.replace(/\/+$/, "") : "https://www.jianlian.shop";
}

function generatePublicOtpToken(): string {
  return crypto.randomBytes(16).toString("hex");
}

type ExistingMailboxRow = {
  seq_no: number;
  email: string;
  public_token: string;
  separator: string | null;
};

/**
 * 5mail.io 订单自动发货处理器：
 * 1. 通过 DB 原子锁 `claim_supplier_fulfillment` 防并发双发；
 * 2. 检查 `api_otp_mailboxes` 中已落库的邮箱（支持断点续发，避免重复扣费）；
 * 3. 按并发上限 5 向 5mail 申请缺失的原生 Gmail；
 * 4. 为每条邮箱生成高熵不可预测 `public_token`，写入 `api_otp_mailboxes`（严禁把上游 token/uid 返回买家）；
 * 5. 组装 `邮箱<sep>https://www.jianlian.shop/api/otp/<public_token>` 写回 canonical `order_deliveries`！
 */
export async function fulfillFivemailOrderWithSupabase(
  service: SupabaseClient,
  orderId: string,
  triggerSource = "server"
): Promise<SupplierFulfillmentSummary> {
  const summary = zeroSupplierSummary();
  if (!isFivemailAutoPurchaseEnabled()) return summary;

  const { data: order, error: orderError } = await service
    .from("orders")
    .select("id,order_no,user_id,status,payment_status,customer_note")
    .eq("id", orderId)
    .maybeSingle();

  if (orderError || !order) return summary;
  if (String(order.payment_status) !== "paid") return summary;
  if (["cancelled", "expired", "refunded"].includes(String(order.status))) return summary;

  const { data: items, error: itemsError } = await service
    .from("order_items")
    .select("id,product_id,sku_id,product_name,quantity,delivery_type,delivery_status,product_snapshot")
    .eq("order_id", orderId);

  if (itemsError || !Array.isArray(items) || items.length === 0) return summary;

  const separator = extractFivemailSeparatorFromNote(order.customer_note);
  const origin = resolvePublicSiteOrigin();

  for (const item of items) {
    if (item.delivery_status === "delivered") continue;
    const snapshot = asRecord(item.product_snapshot);
    const binding = asRecord(snapshot.supplier_binding);
    if (String(binding.supplier ?? "").trim() !== "fivemail") continue;

    const serviceCode = String(
      binding.supplier_product_id ?? binding.supplier_sku ?? binding.product_code ?? ""
    ).trim();
    const bindingSku =
      binding.supplier_sku !== undefined && binding.supplier_sku !== null && String(binding.supplier_sku).trim() !== ""
        ? String(binding.supplier_sku).trim()
        : null;
    const quantity = Math.max(1, Math.min(200, Number(item.quantity ?? 1) || 1));
    const orderItemId = String(item.id);
    if (!serviceCode) continue;

    summary.handled += 1;
    const requestId = `jianlian:${orderId}:${orderItemId}`;

    const { data: claimRaw, error: claimError } = await service.rpc("claim_supplier_fulfillment", {
      p_supplier: "fivemail",
      p_order_id: orderId,
      p_order_item_id: orderItemId,
      p_request_id: requestId,
      p_supplier_product_id: serviceCode,
      p_supplier_sku: bindingSku,
      p_trigger_source: triggerSource,
    });
    if (claimError) {
      console.error("[5mail] claim_supplier_fulfillment failed", {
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
        p_supplier: "fivemail",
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
        console.error("[5mail] record_supplier_fulfillment_outcome failed", {
          orderId,
          orderItemId,
          state: input.state,
          message: outcomeError.message,
        });
        throw new Error("SUPPLIER_OUTCOME_WRITE_FAILED");
      }
    };

    try {
      // 1. 读取已落库邮箱，避免重试时重复向 5mail 扣费
      const { data: existingRows } = await service
        .from("api_otp_mailboxes")
        .select("seq_no,email,public_token,separator")
        .eq("order_id", orderId)
        .order("seq_no", { ascending: true });

      const existingMap = new Map<number, ExistingMailboxRow>();
      for (const row of (existingRows ?? []) as ExistingMailboxRow[]) {
        existingMap.set(Number(row.seq_no), row);
      }

      const missingSeqs: number[] = [];
      for (let seq = 1; seq <= quantity; seq += 1) {
        if (!existingMap.has(seq)) missingSeqs.push(seq);
      }

      // 2. 受控并发向 5mail 申请原生 Gmail
      let lastError: unknown = null;
      for (let i = 0; i < missingSeqs.length; i += ALLOCATION_CONCURRENCY) {
        const batch = missingSeqs.slice(i, i + ALLOCATION_CONCURRENCY);
        const results = await Promise.allSettled(
          batch.map(async (seq) => {
            const allocated = await allocateFivemailEmail(serviceCode);
            const publicToken = generatePublicOtpToken();
            const { error: insertError } = await service.from("api_otp_mailboxes").upsert(
              {
                order_id: orderId,
                order_item_id: orderItemId,
                order_no: String(order.order_no),
                user_id: String(order.user_id),
                service_code: serviceCode,
                service_name: String(item.product_name || serviceCode),
                seq_no: seq,
                upstream_uid: allocated.uid,
                upstream_url: allocated.url,
                email: allocated.account,
                public_token: publicToken,
                separator,
                otp_status: "waiting",
              },
              { onConflict: "order_id,seq_no", ignoreDuplicates: true }
            );
            if (insertError) throw new Error(`API_OTP_MAILBOX_INSERT_FAILED:${insertError.code ?? "UNKNOWN"}`);
            existingMap.set(seq, {
              seq_no: seq,
              email: allocated.account,
              public_token: publicToken,
              separator,
            });
          })
        );
        for (const r of results) {
          if (r.status === "rejected") lastError = r.reason;
        }
        if (lastError) break;
      }

      // 3. 验证全量邮箱齐备
      if (existingMap.size < quantity) {
        throw lastError ?? new FivemailError("FIVEMAIL_PARTIAL_ALLOCATION", "部分邮箱分配未完成，已进入补偿队列", { status: 503 });
      }

      // 4. 按 seq_no 组装脱敏交付内容（仅暴露简联中转链接，绝不暴露上游 token）
      const orderedLines: string[] = [];
      for (let seq = 1; seq <= quantity; seq += 1) {
        const row = existingMap.get(seq)!;
        orderedLines.push(
          formatFivemailDeliveryLine({
            email: row.email,
            publicToken: row.public_token,
            separator: row.separator || separator,
            origin,
          })
        );
      }

      // 估算上游成本（CNY）用于财务核算
      const { data: svcRow } = await service
        .from("fivemail_services")
        .select("upstream_price_usd,exchange_rate")
        .eq("code", serviceCode)
        .maybeSingle();
      const unitCostCny =
        svcRow && Number.isFinite(Number(svcRow.upstream_price_usd)) && Number.isFinite(Number(svcRow.exchange_rate))
          ? Number((Number(svcRow.upstream_price_usd) * Number(svcRow.exchange_rate)).toFixed(4))
          : null;
      const totalCostCny = unitCostCny !== null ? Number((unitCostCny * quantity).toFixed(4)) : null;

      await recordOutcome({
        state: "FULFILLED",
        retryable: false,
        code: null,
        orderCode: `fivemail_${String(order.order_no)}`,
        deliveredContent: orderedLines.join("\n"),
        supplierTotalPrice: totalCostCny,
        supplierUnitPrice: unitCostCny,
      });
      summary.fulfilled += 1;
    } catch (error) {
      const isFmErr = error instanceof FivemailError;
      const code = isFmErr ? error.code : "FIVEMAIL_FULFILLMENT_ERROR";
      const retryable = isFmErr
        ? ["FIVEMAIL_TIMEOUT", "FIVEMAIL_NETWORK_ERROR", "FIVEMAIL_UPSTREAM_ERROR", "FIVEMAIL_PARTIAL_ALLOCATION"].includes(error.code)
        : true;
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
        // Preserve accounting
      }

      if (outcomeState === "UNCERTAIN") summary.uncertain += 1;
      else summary.failed += 1;

      if (isSupplierInsufficientBalanceError(error) || code === "FIVEMAIL_INSUFFICIENT_BALANCE") {
        void notifySupplierInsufficientBalance({
          supplierCode: "fivemail",
          supplierName: "5mail.io API 接码",
          orderId,
          orderItemId,
          productId: serviceCode,
          reason: code,
        });
      }
    }
  }

  return summary;
}
