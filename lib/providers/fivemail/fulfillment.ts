import "server-only";

import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  allocateFivemailEmail,
  FivemailError,
  getCachedFivemailShopStockMap,
  isFivemailAutoPurchaseEnabled,
} from "./client";
import {
  evaluateFivemailProfitGuard,
  extractFivemailSeparatorFromNote,
  FIVEMAIL_DEFAULT_USDT_CNY_RATE,
  formatFivemailDeliveryLine,
} from "./pricing.mjs";
import { resolveEffectivePaidUnitCny } from "../core/effective-paid-unit.mjs";
import { zeroSupplierSummary } from "../core/supplier-router-core.mjs";
import {
  isSupplierInsufficientBalanceError,
  notifySupplierInsufficientBalance,
} from "../core/supplier-balance-alert";
import { autoRefundOrderToBalance } from "../../orders/auto-refund-to-balance";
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

function roundCny(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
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
    .select("id,order_no,user_id,status,payment_status,customer_note,total_amount,subtotal,discount_amount,addon_amount")
    .eq("id", orderId)
    .maybeSingle();

  if (orderError || !order) return summary;
  if (String(order.payment_status) !== "paid") return summary;
  if (["cancelled", "expired", "refunded"].includes(String(order.status))) return summary;

  const { data: items, error: itemsError } = await service
    .from("order_items")
    .select("id,product_id,sku_id,sku_title,product_name,quantity,unit_price,line_total,delivery_type,delivery_status,product_snapshot")
    .eq("order_id", orderId)
    .order("created_at", { ascending: true });

  if (itemsError || !Array.isArray(items) || items.length === 0) return summary;

  const orderTotalCny = Number((order as { total_amount?: unknown }).total_amount ?? 0);
  const orderAddonCny = Math.max(0, Number((order as { addon_amount?: unknown }).addon_amount ?? 0) || 0);
  const orderProductPaidCap =
    Number.isFinite(orderTotalCny) && orderTotalCny > 0
      ? roundCny(Math.max(0, orderTotalCny - orderAddonCny))
      : 0;
  const orderLinesTotalCny = roundCny(
    items.reduce((sum, entry) => {
      const lt = Number((entry as { line_total?: unknown }).line_total ?? 0);
      if (Number.isFinite(lt) && lt > 0) return sum + lt;
      const up = Number((entry as { unit_price?: unknown }).unit_price ?? 0);
      const q = Math.max(1, Number(entry.quantity ?? 1) || 1);
      return sum + (Number.isFinite(up) && up > 0 ? up * q : 0);
    }, 0)
  );
  // Coupon/discount proportion applied uniformly across product lines (addons excluded)
  const effectiveDiscountRatio =
    orderProductPaidCap > 0 && orderLinesTotalCny > 0
      ? Math.min(1, orderProductPaidCap / orderLinesTotalCny)
      : 1;
  let orderDeliveredMailboxesCount = items.reduce(
    (sum, entry) => sum + (entry.delivery_status === "delivered" ? Math.max(1, Number(entry.quantity ?? 1) || 1) : 0),
    0
  );

  const separator = extractFivemailSeparatorFromNote(order.customer_note);
  const origin = resolvePublicSiteOrigin();
  const isMultiItemOrder = items.length > 1;
  let orderSeqOffset = 0;

  for (const item of items) {
    const rawQty = Math.trunc(Number(item.quantity ?? 1) || 1);
    const itemQty = Math.max(1, rawQty);
    const currentSeqOffset = orderSeqOffset;
    orderSeqOffset += itemQty;

    if (item.delivery_status === "delivered") continue;
    const snapshot = asRecord(item.product_snapshot);
    const binding = asRecord(snapshot.supplier_binding);
    if (String(binding.supplier ?? "").trim() !== "fivemail") continue;

    if (rawQty > 200) {
      summary.failed += 1;
      summary.lastErrorCode = "FIVEMAIL_QUANTITY_LIMIT_EXCEEDED";
      continue;
    }

    const serviceCode = String(
      binding.supplier_product_id ?? binding.supplier_sku ?? binding.product_code ?? ""
    ).trim();
    const bindingSku =
      binding.supplier_sku !== undefined && binding.supplier_sku !== null && String(binding.supplier_sku).trim() !== ""
        ? String(binding.supplier_sku).trim()
        : null;
    const quantity = itemQty;
    const orderItemId = String(item.id);
    const serviceDisplayName = String(
      (item as { sku_title?: unknown }).sku_title || item.product_name || serviceCode
    )
      .replace(/\s*[（(]\s*g_(?:api|account)_[a-z0-9_-]+\s*[)）]\s*/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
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
        summary.lastErrorCode = `FIVEMAIL_CLAIM_${claim.status.toUpperCase() || "UNCERTAIN"}`;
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

    let allocatedCountForItem = 0;

    try {
      const readCanonicalMailboxesFromDb = async () => {
        let query = service
          .from("api_otp_mailboxes")
          .select("seq_no,email,public_token,separator")
          .eq("order_id", orderId)
          .order("seq_no", { ascending: true });
        if (isMultiItemOrder) {
          query = query.eq("order_item_id", orderItemId);
        }
        const { data: rows, error: readErr } = await query;
        if (readErr) {
          throw new Error(`API_OTP_MAILBOX_READ_FAILED:${readErr.code ?? "UNKNOWN"}`);
        }
        const map = new Map<number, ExistingMailboxRow>();
        for (const row of (rows ?? []) as ExistingMailboxRow[]) {
          map.set(Number(row.seq_no), row);
        }
        return map;
      };

      // 1. 读取已落库邮箱，避免重试时重复向 5mail 扣费（多项目合并单按 order_item_id + 全局 seqOffset 隔离）
      let existingMap = await readCanonicalMailboxesFromDb();
      allocatedCountForItem = existingMap.size;

      const missingSeqs: number[] = [];
      for (let idx = 1; idx <= quantity; idx += 1) {
        const globalSeq = currentSeqOffset + idx;
        if (!existingMap.has(globalSeq)) missingSeqs.push(globalSeq);
      }

      // 1.5 采购前实时成本防倒挂熔断（仅在需要向 5mail 新申领邮箱时检查）
      if (missingSeqs.length > 0) {
        const paidBreakdown = resolveEffectivePaidUnitCny({
          order,
          items,
          targetItem: item,
        });
        const effectiveUnitPaidCny = paidBreakdown.effectiveUnitPaidCny;
        const [svcGuardRes, liveStockMap] = await Promise.all([
          service
            .from("fivemail_services")
            .select("upstream_price_usd,exchange_rate")
            .eq("code", serviceCode)
            .maybeSingle(),
          getCachedFivemailShopStockMap({ force: false, timeoutMs: 3000 }),
        ]);
        const liveEntry = liveStockMap?.get(serviceCode);
        const rawLiveUsd = Number(liveEntry?.price ?? 0);
        const rawDbUsd = Number(svcGuardRes?.data?.upstream_price_usd ?? 0);
        const upstreamUnitUsd = rawLiveUsd > 0 ? rawLiveUsd : rawDbUsd;
        const rawRate = Number(svcGuardRes?.data?.exchange_rate ?? 0);
        const usdtCnyRate =
          Number.isFinite(rawRate) && rawRate >= 5 && rawRate <= 12
            ? rawRate
            : FIVEMAIL_DEFAULT_USDT_CNY_RATE;
        if (effectiveUnitPaidCny <= 0 || upstreamUnitUsd > 0) {
          const guard = evaluateFivemailProfitGuard({
            upstreamUnitUsd,
            usdtCnyRate,
            effectiveUnitPaidCny,
          });
          if (!guard.allowed) {
            throw new FivemailError(
              "FIVEMAIL_COST_EXCEEDS_PAID_PRICE",
              "上游实时成本超出实付单价，已中止采购并自动退回实付金额",
              { status: 409 }
            );
          }
        }
      }

      // 2. 受控并发向 5mail 申请原生 Gmail
      let lastError: unknown = null;
      let attemptedUpsert = false;
      for (let i = 0; i < missingSeqs.length; i += ALLOCATION_CONCURRENCY) {
        const batch = missingSeqs.slice(i, i + ALLOCATION_CONCURRENCY);
        const results = await Promise.allSettled(
          batch.map(async (globalSeq) => {
            const allocated = await allocateFivemailEmail(serviceCode);
            const publicToken = generatePublicOtpToken();
            attemptedUpsert = true;
            const { error: insertError } = await service.from("api_otp_mailboxes").upsert(
              {
                order_id: orderId,
                order_item_id: orderItemId,
                order_no: String(order.order_no),
                user_id: String(order.user_id),
                service_code: serviceCode,
                service_name: serviceDisplayName,
                seq_no: globalSeq,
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
          })
        );
        for (const r of results) {
          if (r.status === "rejected") lastError = r.reason;
        }
        if (lastError) break;
      }

      // 2.5 批次写入后回查 DB `api_otp_mailboxes` 作为 `public_token` 与 `email` 的唯一事实源，
      //     彻底杜绝 `ignoreDuplicates: true` 并发冲突导致的交付令牌与库内记录错配。
      if (attemptedUpsert) {
        existingMap = await readCanonicalMailboxesFromDb();
        allocatedCountForItem = existingMap.size;
      }

      const zeroServiceStock = async () => {
        const zeroNowIso = new Date().toISOString();
        const tasks: Array<PromiseLike<unknown>> = [
          service.from("fivemail_services").update({ stock: 0, updated_at: zeroNowIso }).eq("code", serviceCode),
        ];
        if (item.sku_id) {
          tasks.push(service.from("product_skus").update({ stock: 0, updated_at: zeroNowIso }).eq("id", String(item.sku_id)));
        }
        await Promise.allSettled(tasks);
      };

      const isDeterministicStockout =
        lastError instanceof FivemailError &&
        (lastError.code === "FIVEMAIL_OUT_OF_STOCK" || lastError.code === "FIVEMAIL_PROJECT_DISABLED");

      // 3. 验证全量邮箱齐备；若批量单部分出号后遇到上游明确缺货（101/204），交付已出号部分并自动退差价至余额
      if (existingMap.size < quantity) {
        if (isDeterministicStockout && existingMap.size > 0) {
          await zeroServiceStock();

          const partialLines: string[] = [];
          for (let idx = 1; idx <= quantity; idx += 1) {
            const globalSeq = currentSeqOffset + idx;
            const row = existingMap.get(globalSeq);
            if (!row) continue;
            partialLines.push(
              formatFivemailDeliveryLine({
                email: row.email,
                publicToken: row.public_token,
                separator: row.separator || separator,
                origin,
              })
            );
          }

          const deliveredCount = partialLines.length;
          const missingCount = Math.max(0, quantity - deliveredCount);
          const { data: svcRow } = await service
            .from("fivemail_services")
            .select("upstream_price_usd,exchange_rate")
            .eq("code", serviceCode)
            .maybeSingle();
          const unitCostCny =
            svcRow && Number.isFinite(Number(svcRow.upstream_price_usd)) && Number.isFinite(Number(svcRow.exchange_rate))
              ? Number((Number(svcRow.upstream_price_usd) * Number(svcRow.exchange_rate)).toFixed(4))
              : null;
          const totalCostCny = unitCostCny !== null ? Number((unitCostCny * deliveredCount).toFixed(4)) : null;

          await recordOutcome({
            state: "FULFILLED",
            retryable: false,
            code: null,
            orderCode: `fivemail_${String(order.order_no)}`,
            deliveredContent: partialLines.join("\n"),
            supplierTotalPrice: totalCostCny,
            supplierUnitPrice: unitCostCny,
          });

          const unitPriceCny = Number((item as { unit_price?: unknown }).unit_price ?? 0);
          const lineTotalCny = Number((item as { line_total?: unknown }).line_total ?? 0);
          const rawDiff = roundCny(unitPriceCny * missingCount);
          const boundedRawDiff = lineTotalCny > 0 ? Math.min(lineTotalCny, rawDiff) : rawDiff;
          let partialRefundAmount = roundCny(boundedRawDiff * effectiveDiscountRatio);
          orderDeliveredMailboxesCount += deliveredCount;

          // 当订单存在已出号邮箱（deliveredCount > 0）时，严格将部分缺货退款封顶在 < orderProductPaidCap，
          // 防止整单被标为 `refunded` 从而误吊销已交付邮箱的 `/api/otp/<token>` 链接！
          if (orderDeliveredMailboxesCount > 0 && orderProductPaidCap > 0) {
            const strictPartialCeiling = roundCny(Math.max(0, orderProductPaidCap - 0.01));
            partialRefundAmount = Math.min(partialRefundAmount, strictPartialCeiling);
          }

          if (missingCount > 0 && partialRefundAmount > 0) {
            await autoRefundOrderToBalance(service, {
              orderId,
              amount: partialRefundAmount,
              requestId: `AUTO-OOS-RF:${orderId}:${orderItemId}`,
              reason: `上游 ${serviceDisplayName} 库存不足，已交付 ${deliveredCount} 件，缺货 ${missingCount} 件自动退差价至站内余额`,
              userVisibleNote: `上游通道（${serviceDisplayName}）库存不足，已成功交付 ${deliveredCount} 件，未出号的 ${missingCount} 件差价 ¥${partialRefundAmount.toFixed(2)} 已自动退回至您的站内余额`,
            });
          }

          await service
            .from("order_items")
            .update({
              delivered_quantity: deliveredCount,
              delivery_failure_reason: "FIVEMAIL_PARTIAL_OUT_OF_STOCK_REFUNDED",
            })
            .eq("id", orderItemId);

          summary.fulfilled += 1;
          continue;
        }

        throw lastError ?? new FivemailError("FIVEMAIL_PARTIAL_ALLOCATION", "部分邮箱分配未完成，已进入补偿队列", { status: 503 });
      }

      // 4. 按 seq_no 组装脱敏交付内容（仅暴露 Jianlian 中转链接，绝不暴露上游 token）
      const orderedLines: string[] = [];
      for (let idx = 1; idx <= quantity; idx += 1) {
        const globalSeq = currentSeqOffset + idx;
        const row = existingMap.get(globalSeq)!;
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
      orderDeliveredMailboxesCount += orderedLines.length;
      summary.fulfilled += 1;
    } catch (error) {
      const isFmErr = error instanceof FivemailError;
      const code = isFmErr
        ? error.code
        : error instanceof Error && /^[A-Z0-9_:-]{3,80}$/.test(error.message)
          ? error.message
          : "FIVEMAIL_FULFILLMENT_ERROR";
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
      summary.lastErrorCode = code;

      // 上游实时成本超出实付单价熔断（不清空库存，0 出号时按实付商品净额自动退回站内余额）
      if (code === "FIVEMAIL_COST_EXCEEDS_PAID_PRICE" && allocatedCountForItem === 0 && !claim.orderCode) {
        const lineTotalCny = Number((item as { line_total?: unknown }).line_total ?? 0);
        const unitPriceCny = Number((item as { unit_price?: unknown }).unit_price ?? 0);
        const rawLineAmt = lineTotalCny > 0 ? lineTotalCny : roundCny(unitPriceCny * quantity);
        let refundAmt = roundCny(rawLineAmt * effectiveDiscountRatio);
        if (orderProductPaidCap > 0) {
          refundAmt = Math.min(refundAmt, orderProductPaidCap);
          if (orderDeliveredMailboxesCount > 0) {
            const strictPartialCeiling = roundCny(Math.max(0, orderProductPaidCap - 0.01));
            refundAmt = Math.min(refundAmt, strictPartialCeiling);
          }
        }
        if (refundAmt > 0) {
          await autoRefundOrderToBalance(service, {
            orderId,
            amount: refundAmt,
            requestId: `AUTO-COST-GUARD-RF:${orderId}:${orderItemId}`,
            reason: `上游 ${serviceDisplayName} 实时成本波动超出实付单价（${code}），自动退回实付商品净额至客户站内余额`,
            userVisibleNote: `上游通道（${serviceDisplayName}）实时价格波动超出实付金额，已中止采购并将实付金额 ¥${refundAmt.toFixed(2)} 自动退回您的站内余额，请刷新最新报价后重试`,
          });
        }
      }

      // 上游明确返回缺货 (101) 或通道停用 (204) 时：
      // 1. 立刻将本地实时库存归零，防止后续买家拍到缺货项目；
      // 2. 若本明细 0 出号（确保上游 0 扣费），立即按实付商品净额折扣比例自动幂等退回对应金额至客户站内余额，绝不重复补发。
      if (code === "FIVEMAIL_OUT_OF_STOCK" || code === "FIVEMAIL_PROJECT_DISABLED") {
        const zeroNowIso = new Date().toISOString();
        const zeroTasks: Array<PromiseLike<unknown>> = [
          service.from("fivemail_services").update({ stock: 0, updated_at: zeroNowIso }).eq("code", serviceCode),
        ];
        if (item.sku_id) {
          zeroTasks.push(service.from("product_skus").update({ stock: 0, updated_at: zeroNowIso }).eq("id", String(item.sku_id)));
        }
        await Promise.allSettled(zeroTasks);

        if (allocatedCountForItem === 0 && !claim.orderCode) {
          const lineTotalCny = Number((item as { line_total?: unknown }).line_total ?? 0);
          const unitPriceCny = Number((item as { unit_price?: unknown }).unit_price ?? 0);
          const rawLineAmt = lineTotalCny > 0 ? lineTotalCny : roundCny(unitPriceCny * quantity);
          let refundAmt = roundCny(rawLineAmt * effectiveDiscountRatio);
          if (orderProductPaidCap > 0) {
            refundAmt = Math.min(refundAmt, orderProductPaidCap);
            if (orderDeliveredMailboxesCount > 0) {
              const strictPartialCeiling = roundCny(Math.max(0, orderProductPaidCap - 0.01));
              refundAmt = Math.min(refundAmt, strictPartialCeiling);
            }
          }
          if (refundAmt > 0) {
            await autoRefundOrderToBalance(service, {
              orderId,
              amount: refundAmt,
              requestId: `AUTO-OOS-RF:${orderId}:${orderItemId}`,
              reason: `上游 ${serviceDisplayName} 暂时缺货（${code}），自动退回实付商品净额至客户站内余额`,
              userVisibleNote: `上游通道（${serviceDisplayName}）当前暂时缺货，实付金额 ¥${refundAmt.toFixed(2)} 已自动退回您的站内余额，可直接换购其他商品`,
            });
          }
        }
      }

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
