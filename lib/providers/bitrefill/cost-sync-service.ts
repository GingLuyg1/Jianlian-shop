import "server-only";

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail } from "@/lib/email/provider";
import {
  createBitrefillLiveClient,
  resolveBitrefillPackageUsdCost,
} from "./live-client.mjs";
import { createBitrefillClient } from "./client-core.mjs";
import {
  buildBitrefillFailureMetadata,
  buildBitrefillSuccessMetadata,
  clearBitrefillAutoUnlisted,
  isBitrefillFailedRetryDue,
  markBitrefillAutoUnlisted,
} from "./availability-sync-policy.mjs";
import { loadLatestRechargeDailyRate } from "@/lib/payments/recharge-rate-service";
import { resolveSupplierAlertRecipient } from "@/lib/providers/core/supplier-alert-recipient";
import { createExclusiveTaskRunner } from "./sync-lease.mjs";

const ALERT_COOLDOWN_MS = 30 * 60 * 1000;
const SIM_SERVICE_CATEGORY_ID = "94319387-0291-4e58-b9fd-e25fbdfbfaf1";
const lastCostAlertAt = new Map<string, number>();

export type BitrefillCostAnomalyKind =
  | "COST_CAP_EXCEEDED"
  | "GLOBAL_LIMIT_EXCEEDED"
  | "MARGIN_NEGATIVE"
  | "PRICE_DRIFT_CIRCUIT_BREAKER"
  | "UPSTREAM_FETCH_FAILED"
  | "UPSTREAM_OUT_OF_STOCK"
  | "UPSTREAM_PRODUCT_DELISTED"
  | "UPSTREAM_PACKAGE_UNAVAILABLE"
  | "QUOTE_STALE_AUTO_UNLISTED";

export type BitrefillCostAnomaly = {
  kind: BitrefillCostAnomalyKind;
  skuId: string;
  skuTitle: string;
  supplierProductId: string;
  supplierSku: string;
  currentMaxUnitCostUsd: number | null;
  liveUsdCost: number | null;
  currentRetailCny: number;
  liveCostCny: number | null;
  detail: string;
};

export type BitrefillCostSyncItem = {
  skuId: string;
  productId: string;
  skuTitle: string;
  supplierProductId: string;
  supplierSku: string;
  currentMaxUnitCostUsd: number | null;
  recommendedMaxUnitCostUsd: number | null;
  liveUsdCost: number | null;
  currentRetailCny: number;
  recommendedRetailCny: number | null;
  updated: boolean;
  anomaly: BitrefillCostAnomalyKind | null;
  detail: string;
};

export type BitrefillPriceAdjustment = {
  skuId: string;
  productId: string;
  skuTitle: string;
  previousRetailCny: number;
  nextRetailCny: number;
  liveUsdCost: number;
  driftPercent: number;
};

export type BitrefillAvailabilityTransition = {
  action: "unlisted" | "relisted";
  skuId: string;
  productId: string;
  skuTitle: string;
  supplierProductId: string;
  supplierSku: string;
  reason: string;
};

export type BitrefillCostSyncReport = {
  scope: "all" | "failed";
  mode: "dry_run" | "apply";
  updateRetailPrice: boolean;
  usdCnyRate: number;
  rateSource: string;
  capBufferPercent: number;
  markupPercent: number;
  simMarkupPercent: number;
  maxPriceDriftPercent: number;
  scannedSkus: number;
  updatedSkus: number;
  retailUpdatedSkus: number;
  anomalyCount: number;
  emailAlertSent: boolean;
  priceReportSent: boolean;
  availabilityNoticeSent: boolean;
  availabilityUnlistedSkus: number;
  quoteStaleUnlistedSkus: number;
  relistedSkus: number;
  retryDeferredSkus: number;
  anomalies: BitrefillCostAnomaly[];
  priceAdjustments: BitrefillPriceAdjustment[];
  items: BitrefillCostSyncItem[];
  checkedAt: string;
};

export type BitrefillCostSyncOptions = {
  mode?: "dry_run" | "apply";
  updateRetailPrice?: boolean;
  capBufferPercent?: number;
  markupPercent?: number;
  simMarkupPercent?: number;
  maxPriceDriftPercent?: number;
  notifyOnAnomaly?: boolean;
  scope?: "all" | "failed";
};

const runBitrefillSyncExclusive = createExclusiveTaskRunner<BitrefillCostSyncReport>(
  "BITREFILL_COST_SYNC_ALREADY_RUNNING"
);

export async function notifyBitrefillCostAnomaly(input: {
  reason: string;
  usdCnyRate?: number;
  anomalies: BitrefillCostAnomaly[];
  orderId?: string | null;
}): Promise<boolean> {
  if (!input.anomalies.length) return false;
  try {
    const alertRecipient = resolveSupplierAlertRecipient();
    if (!alertRecipient) return false;
    const key = `bitrefill_cost:${input.orderId ? `order:${input.orderId}` : "sync"}`;
    const now = Date.now();
    const prev = lastCostAlertAt.get(key) ?? 0;
    if (now - prev < ALERT_COOLDOWN_MS) return false;
    lastCostAlertAt.set(key, now);

    const timeDisplay = new Date(now).toLocaleString("zh-CN", {
      timeZone: "Asia/Shanghai",
      hour12: false,
    });
    const rowsHtml = input.anomalies
      .slice(0, 25)
      .map(
        (item) =>
          `<tr>
            <td style="padding:6px 8px;border-bottom:1px solid #f0e4d7;">${escapeHtml(item.skuTitle)}</td>
            <td style="padding:6px 8px;border-bottom:1px solid #f0e4d7;"><code>${escapeHtml(item.kind)}</code></td>
            <td style="padding:6px 8px;border-bottom:1px solid #f0e4d7;">${item.liveUsdCost != null ? `$${item.liveUsdCost.toFixed(2)}` : "—"} / 上限 ${item.currentMaxUnitCostUsd != null ? `$${item.currentMaxUnitCostUsd.toFixed(2)}` : "未设"}</td>
            <td style="padding:6px 8px;border-bottom:1px solid #f0e4d7;">¥${item.currentRetailCny.toFixed(2)}</td>
          </tr>`
      )
      .join("");

    const subject = `【Jianlian Shop 成本风控告警】Bitrefill 发现 ${input.anomalies.length} 项成本/汇率异常`;
    const html = `
      <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:660px;margin:0 auto;padding:24px;border:1px solid #f0e4d7;border-radius:14px;background:#fffcf8;color:#1f2329;">
        <h2 style="margin:0 0 12px;font-size:18px;color:#c2571a;">⚠️ Bitrefill 实时汇率 / 成本风控告警</h2>
        <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#4e5969;">
          触发原因：<strong>${escapeHtml(input.reason)}</strong>${input.usdCnyRate ? ` · 参考汇率：1 USD = ¥${input.usdCnyRate.toFixed(2)}` : ""}${input.orderId ? ` · 订单：<code>${escapeHtml(input.orderId)}</code>` : ""}
        </p>
        <table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #f2e8dc;font-size:12px;">
          <thead>
            <tr style="background:#fff5eb;text-align:left;">
              <th style="padding:8px;">SKU</th>
              <th style="padding:8px;">异常类型</th>
              <th style="padding:8px;">实时成本 / 风控上限</th>
              <th style="padding:8px;">当前售价</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <p style="margin:14px 0 0;font-size:12px;color:#86909c;">
          检测时间：${timeDisplay}（北京时间）。可在后台「供应商管理 → Bitrefill」一键同步最新成本上限与售价，防止自动发卡被 <code>supplier_max_unit_cost</code> 拦截。
        </p>
      </div>
    `;
    const text = [
      subject,
      `触发原因：${input.reason}`,
      ...input.anomalies.slice(0, 25).map(
        (item) => `- ${item.skuTitle} [${item.kind}] liveUsd=${item.liveUsdCost ?? "N/A"} capUsd=${item.currentMaxUnitCostUsd ?? "N/A"} retailCny=¥${item.currentRetailCny.toFixed(2)} (${item.detail})`
      ),
      `检测时间：${timeDisplay}`,
    ].join("\n");

    const result = await sendEmail({
      to: alertRecipient,
      subject,
      html,
      text,
      templateCode: "admin_system_alert",
      businessType: "admin",
      businessId: input.orderId ?? null,
      idempotencyKey: `bitrefill-cost-alert:${Math.floor(now / ALERT_COOLDOWN_MS)}:${input.anomalies.length}`,
    });
    return result.status === "sent";
  } catch (err) {
    console.error("[BitrefillCostSync] alert email failed", err);
    return false;
  }
}

export async function notifyBitrefillPriceSyncSummary(input: {
  usdCnyRate: number;
  markupPercent: number;
  simMarkupPercent?: number;
  maxPriceDriftPercent: number;
  adjustments: BitrefillPriceAdjustment[];
  anomalyCount: number;
}): Promise<boolean> {
  if (!input.adjustments.length) return false;
  try {
    const alertRecipient = resolveSupplierAlertRecipient();
    if (!alertRecipient) return false;
    const now = Date.now();
    const timeDisplay = new Date(now).toLocaleString("zh-CN", {
      timeZone: "Asia/Shanghai",
      hour12: false,
    });
    const rowsHtml = input.adjustments
      .slice(0, 40)
      .map((item) => {
        const direction = item.nextRetailCny > item.previousRetailCny ? "↑ 上浮" : "↓ 下调";
        const color = item.nextRetailCny > item.previousRetailCny ? "#c2571a" : "#15803d";
        return `<tr>
          <td style="padding:6px 8px;border-bottom:1px solid #f0e4d7;">${escapeHtml(item.skuTitle)}</td>
          <td style="padding:6px 8px;border-bottom:1px solid #f0e4d7;">$${item.liveUsdCost.toFixed(2)}</td>
          <td style="padding:6px 8px;border-bottom:1px solid #f0e4d7;">¥${item.previousRetailCny.toFixed(2)} → <strong style="color:${color};">¥${item.nextRetailCny.toFixed(2)}</strong></td>
          <td style="padding:6px 8px;border-bottom:1px solid #f0e4d7;color:${color};">${direction} ${Math.abs(item.driftPercent).toFixed(1)}%</td>
        </tr>`;
      })
      .join("");

    const subject = `【Jianlian Shop 售价联动简报】Bitrefill 本次自动联动调价 ${input.adjustments.length} 个 SKU`;
    const html = `
      <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:680px;margin:0 auto;padding:24px;border:1px solid #e7edf5;border-radius:14px;background:#fafcff;color:#1f2329;">
        <h2 style="margin:0 0 12px;font-size:18px;color:#0f4c81;">Bitrefill 价格自动联动调价简报</h2>
        <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#4e5969;">
          参考汇率：<strong>1 USD = ¥${input.usdCnyRate.toFixed(4)}</strong> · 加价规则：<strong>礼品卡 +${input.markupPercent}% / SIM 卡服务 +${input.simMarkupPercent ?? 12}%</strong> · 单次熔断阈值：<strong>±${input.maxPriceDriftPercent}%</strong>${input.anomalyCount > 0 ? ` · 另有 <strong>${input.anomalyCount}</strong> 项异常已拦截跳过` : ""}
        </p>
        <table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e5ebf3;font-size:12px;">
          <thead>
            <tr style="background:#f3f7fc;text-align:left;">
              <th style="padding:8px;">SKU</th>
              <th style="padding:8px;">实时成本</th>
              <th style="padding:8px;">售价变更</th>
              <th style="padding:8px;">变动幅度</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <p style="margin:14px 0 0;font-size:12px;color:#86909c;">执行时间：${timeDisplay}（北京时间）。</p>
      </div>
    `;
    const text = [
      subject,
      `汇率：1 USD = ¥${input.usdCnyRate.toFixed(2)}，加价率：+${input.markupPercent}%，熔断：±${input.maxPriceDriftPercent}%`,
      ...input.adjustments.slice(0, 40).map(
        (item) => `- ${item.skuTitle}: ¥${item.previousRetailCny.toFixed(2)} -> ¥${item.nextRetailCny.toFixed(2)} (${item.driftPercent >= 0 ? "+" : ""}${item.driftPercent.toFixed(1)}%, live $${item.liveUsdCost.toFixed(2)})`
      ),
      `执行时间：${timeDisplay}`,
    ].join("\n");

    const result = await sendEmail({
      to: alertRecipient,
      subject,
      html,
      text,
      templateCode: "admin_system_alert",
      businessType: "admin",
      businessId: null,
      idempotencyKey: `bitrefill-price-sync:${Math.floor(now / (10 * 60 * 1000))}:${input.adjustments.length}`,
    });
    return result.status === "sent";
  } catch (err) {
    console.error("[BitrefillCostSync] price summary email failed", err);
    return false;
  }
}

export async function notifyBitrefillAvailabilityTransitions(input: {
  transitions: BitrefillAvailabilityTransition[];
}): Promise<boolean> {
  if (!input.transitions.length) return false;
  try {
    const alertRecipient = resolveSupplierAlertRecipient();
    if (!alertRecipient) return false;
    const now = Date.now();
    const unlistedCount = input.transitions.filter((item) => item.action === "unlisted").length;
    const relistedCount = input.transitions.length - unlistedCount;
    const timeDisplay = new Date(now).toLocaleString("zh-CN", {
      timeZone: "Asia/Shanghai",
      hour12: false,
    });
    const rowsHtml = input.transitions.slice(0, 50).map((item) => {
      const action = item.action === "unlisted" ? "自动下架" : "恢复上架";
      const color = item.action === "unlisted" ? "#b42318" : "#067647";
      return `<tr>
        <td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;">${escapeHtml(item.skuTitle)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;color:${color};font-weight:600;">${action}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;"><code>${escapeHtml(item.supplierProductId)}</code> / <code>${escapeHtml(item.supplierSku)}</code></td>
        <td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;"><code>${escapeHtml(item.reason)}</code></td>
      </tr>`;
    }).join("");
    const subject = `【Jianlian Shop 商品上下架通知】Bitrefill 下架 ${unlistedCount} 个，恢复 ${relistedCount} 个 SKU`;
    const html = `
      <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:720px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:14px;background:#fff;color:#1f2329;">
        <h2 style="margin:0 0 12px;font-size:18px;">Bitrefill 商品自动上下架通知</h2>
        <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#4b5563;">确认下架、无库存、套餐失效，或报价连续失败达到安全阈值时自动下架；上游恢复且报价重新验证成功后，仅恢复由同步任务自动下架的 SKU。</p>
        <table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e5e7eb;font-size:12px;">
          <thead><tr style="background:#f8fafc;text-align:left;"><th style="padding:8px;">SKU</th><th style="padding:8px;">动作</th><th style="padding:8px;">上游标识</th><th style="padding:8px;">原因</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <p style="margin:14px 0 0;font-size:12px;color:#6b7280;">执行时间：${timeDisplay}（北京时间）。本邮件不包含供应商凭证或交付内容。</p>
      </div>`;
    const text = [
      subject,
      ...input.transitions.slice(0, 50).map((item) =>
        `- ${item.skuTitle}: ${item.action === "unlisted" ? "自动下架" : "恢复上架"} [${item.reason}] ${item.supplierProductId}/${item.supplierSku}`
      ),
      `执行时间：${timeDisplay}`,
    ].join("\n");
    const fingerprint = createHash("sha256")
      .update(input.transitions.map((item) => `${item.action}:${item.skuId}:${item.reason}`).sort().join("|"))
      .digest("hex")
      .slice(0, 20);
    const result = await sendEmail({
      to: alertRecipient,
      subject,
      html,
      text,
      templateCode: "admin_system_alert",
      businessType: "admin",
      businessId: null,
      idempotencyKey: `bitrefill-availability:${Math.floor(now / (60 * 60 * 1000))}:${fingerprint}`,
    });
    return result.status === "sent";
  } catch (error) {
    console.error("[BitrefillCostSync] availability transition email failed", {
      message: error instanceof Error ? error.message : "UNKNOWN_ERROR",
    });
    return false;
  }
}

export function syncBitrefillCostsAndRates(
  service: SupabaseClient,
  options: BitrefillCostSyncOptions = {},
  env: NodeJS.ProcessEnv = process.env
): Promise<BitrefillCostSyncReport> {
  return runBitrefillSyncExclusive(() => runBitrefillCostsAndRates(service, options, env));
}

async function runBitrefillCostsAndRates(
  service: SupabaseClient,
  options: BitrefillCostSyncOptions,
  env: NodeJS.ProcessEnv
): Promise<BitrefillCostSyncReport> {
  const mode = options.mode === "apply" ? "apply" : "dry_run";
  const updateRetailPrice = Boolean(options.updateRetailPrice);
  const capBufferPercent = clampNumber(options.capBufferPercent, 5, 0, 30);
  const markupPercent = clampNumber(options.markupPercent, 10, 0, 100);
  const simMarkupPercent = clampNumber(options.simMarkupPercent, 12, 0, 100);
  const maxPriceDriftPercent = clampNumber(options.maxPriceDriftPercent, 15, 1, 50);
  const notifyOnAnomaly = options.notifyOnAnomaly !== false;
  const scope = options.scope === "failed" ? "failed" : "all";
  const syncStartedAt = Date.now();

  let usdCnyRate = Number(env.BITREFILL_USD_CNY_RATE ?? env.CNY_USDT_FIXED_RATE ?? 7.0);
  let rateSource = "env_fallback";
  try {
    const dailyRate = await loadLatestRechargeDailyRate(service);
    const parsedMarket = Number(dailyRate?.market_rate ?? 0);
    if (Number.isFinite(parsedMarket) && parsedMarket > 0) {
      usdCnyRate = parsedMarket;
      rateSource = `daily_rate:${dailyRate?.effective_date ?? "latest"}`;
    }
  } catch {
    // Keep env fallback when daily rate table is unavailable
  }
  if (!Number.isFinite(usdCnyRate) || usdCnyRate <= 0) usdCnyRate = 7.0;

  const skus: Array<{
    id: string;
    product_id: string;
    sku_title: string | null;
    sku_code: string | null;
    price: number | string | null;
    status: string | null;
    updated_at: string | null;
    metadata: Record<string, unknown> | null;
  }> = [];
  for (let offset = 0; offset < 10000; offset += 1000) {
    const { data: batch, error: skuError } = await service
      .from("product_skus")
      .select("id,product_id,sku_title,sku_code,price,status,updated_at,metadata")
      .contains("metadata", { supplier: "bitrefill" })
      .order("id", { ascending: true })
      .range(offset, offset + 999);
    if (skuError) throw new Error(skuError.message || JSON.stringify(skuError));
    const rows = (batch ?? []) as typeof skus;
    skus.push(...rows);
    if (rows.length < 1000) break;
  }

  let retryDeferredSkus = 0;
  const bitrefillSkus = (skus ?? []).filter((row) => {
    const meta = row.metadata as Record<string, unknown> | null;
    if (!meta || String(meta.supplier ?? "").trim() !== "bitrefill") return false;
    const managed = row.status === "active"
      || meta.supplier_auto_unlisted_by === "bitrefill_sync"
      || meta.supplier_auto_suspended_by === "bitrefill_sync";
    if (!managed) return false;
    if (scope !== "failed") return true;
    const due = isBitrefillFailedRetryDue(meta, syncStartedAt);
    if (!due) retryDeferredSkus += 1;
    return due;
  });

  // Resolve parent category_id for each Bitrefill product so SIM 卡服务 applies simMarkupPercent (12%)
  // while Gift Cards & other Bitrefill categories apply markupPercent (10%) dynamically on every sync.
  const productMap = new Map<string, { categoryId: string; status: string; metadata: Record<string, unknown> }>();
  const distinctProductIds = Array.from(new Set(bitrefillSkus.map((s) => String(s.product_id ?? "")).filter(Boolean)));
  for (let i = 0; i < distinctProductIds.length; i += 80) {
    const chunk = distinctProductIds.slice(i, i + 80);
    const { data: prodRows } = await service
      .from("products")
      .select("id,category_id,status,metadata")
      .in("id", chunk);
    for (const p of prodRows ?? []) {
      const pid = typeof p.id === "string" ? p.id : "";
      const cid = typeof p.category_id === "string" ? p.category_id : "";
      if (pid) productMap.set(pid, {
        categoryId: cid,
        status: typeof p.status === "string" ? p.status : "draft",
        metadata: p.metadata && typeof p.metadata === "object" && !Array.isArray(p.metadata)
          ? p.metadata as Record<string, unknown>
          : {},
      });
    }
  }

  const apiKey = String(env.BITREFILL_API_KEY ?? "").trim();
  if (!apiKey) {
    throw new Error("BITREFILL_API_KEY_NOT_CONFIGURED");
  }
  const client = createBitrefillLiveClient({ apiKey });
  const availabilityClient = createBitrefillClient({ authMode: "personal", apiKey, maxRetries: 3 });
  const detailCache = new Map<string, { detail?: Record<string, unknown>; error?: string }>();
  const availabilityFallbackCache = new Map<string, { state: "available" | "out_of_stock" | "delisted" | "unknown"; error?: string }>();
  const items: BitrefillCostSyncItem[] = [];
  const anomalies: BitrefillCostAnomaly[] = [];
  const priceAdjustments: BitrefillPriceAdjustment[] = [];
  const availabilityTransitions: BitrefillAvailabilityTransition[] = [];
  const affectedProductIds = new Set<string>();
  let updatedSkus = 0;
  let retailUpdatedSkus = 0;
  let availabilityUnlistedSkus = 0;
  let quoteStaleUnlistedSkus = 0;
  let relistedSkus = 0;

  async function resolveFallbackAvailability(supplierProductId: string): Promise<{
    state: "available" | "out_of_stock" | "delisted" | "unknown";
    error?: string;
  }> {
    const cached = availabilityFallbackCache.get(supplierProductId);
    if (cached) return cached;
    try {
      const result = await availabilityClient.getProduct(supplierProductId);
      const product = result.product as { inStock?: unknown };
      const state = product.inStock === true ? "available" as const : "out_of_stock" as const;
      const resolved = { state };
      availabilityFallbackCache.set(supplierProductId, resolved);
      return resolved;
    } catch (error) {
      const code = String((error as { code?: unknown })?.code ?? (error instanceof Error ? error.message : error));
      const state = code === "PRODUCT_NOT_FOUND" ? "delisted" as const : "unknown" as const;
      const resolved = { state, error: code };
      availabilityFallbackCache.set(supplierProductId, resolved);
      return resolved;
    }
  }

  async function recordFailedSku(input: {
    row: typeof skus[number];
    meta: Record<string, unknown>;
    skuTitle: string;
    supplierProductId: string;
    supplierSku: string;
    currentMaxUnitCostUsd: number | null;
    currentRetailCny: number;
    detailText: string;
    availability: "available" | "out_of_stock" | "delisted" | "package_unavailable" | "unknown";
  }) {
    const failure = buildBitrefillFailureMetadata(input.meta, {
      nowMs: syncStartedAt,
      errorCode: input.detailText,
      availability: input.availability,
    });
    const anomaly: BitrefillCostAnomalyKind = input.availability === "out_of_stock"
      ? "UPSTREAM_OUT_OF_STOCK"
      : input.availability === "delisted"
        ? "UPSTREAM_PRODUCT_DELISTED"
        : input.availability === "package_unavailable"
          ? "UPSTREAM_PACKAGE_UNAVAILABLE"
          : failure.shouldUnlist
            ? "QUOTE_STALE_AUTO_UNLISTED"
            : "UPSTREAM_FETCH_FAILED";
    let nextMetadata = failure.metadata as Record<string, unknown>;
    let nextStatus = input.row.status;
    let unlisted = false;
    let writeSucceeded = false;
    if (failure.shouldUnlist && input.row.status === "active") {
      nextMetadata = markBitrefillAutoUnlisted(nextMetadata, anomaly, input.row.status, syncStartedAt) as Record<string, unknown>;
      nextStatus = "inactive";
      unlisted = true;
    }

    if (mode === "apply") {
      const patch: Record<string, unknown> = {
        metadata: nextMetadata,
        updated_at: new Date(syncStartedAt).toISOString(),
      };
      if (nextStatus !== input.row.status) patch.status = nextStatus;
      const { error } = await service
        .from("product_skus")
        .update(patch)
        .eq("id", input.row.id)
        .eq("status", input.row.status);
      if (!error) {
        writeSucceeded = true;
        updatedSkus += 1;
        affectedProductIds.add(String(input.row.product_id));
        if (unlisted) {
          if (failure.immediateUnlist) availabilityUnlistedSkus += 1;
          else quoteStaleUnlistedSkus += 1;
          availabilityTransitions.push({
            action: "unlisted",
            skuId: String(input.row.id),
            productId: String(input.row.product_id),
            skuTitle: input.skuTitle,
            supplierProductId: input.supplierProductId,
            supplierSku: input.supplierSku,
            reason: anomaly,
          });
        }
      }
    }

    anomalies.push({
      kind: anomaly,
      skuId: String(input.row.id),
      skuTitle: input.skuTitle,
      supplierProductId: input.supplierProductId,
      supplierSku: input.supplierSku,
      currentMaxUnitCostUsd: input.currentMaxUnitCostUsd,
      liveUsdCost: null,
      currentRetailCny: input.currentRetailCny,
      liveCostCny: null,
      detail: input.detailText,
    });
    items.push({
      skuId: String(input.row.id),
      productId: String(input.row.product_id),
      skuTitle: input.skuTitle,
      supplierProductId: input.supplierProductId,
      supplierSku: input.supplierSku,
      currentMaxUnitCostUsd: input.currentMaxUnitCostUsd,
      recommendedMaxUnitCostUsd: null,
      liveUsdCost: null,
      currentRetailCny: input.currentRetailCny,
      recommendedRetailCny: null,
      updated: writeSucceeded,
      anomaly,
      detail: input.detailText,
    });
  }

  for (const row of bitrefillSkus) {
    const meta = (row.metadata && typeof row.metadata === "object" ? row.metadata : {}) as Record<string, unknown>;
    const supplierProductId = String(meta.supplier_product_id ?? "").trim();
    const supplierSku = String(meta.supplier_sku ?? "").trim();
    const skuTitle = String(row.sku_title ?? row.sku_code ?? row.id);
    const currentRetailCny = Number(row.price ?? 0);
    const currentMaxUnitCostUsd =
      meta.supplier_max_unit_cost != null && Number.isFinite(Number(meta.supplier_max_unit_cost))
        ? Number(meta.supplier_max_unit_cost)
        : null;

    if (!supplierProductId || !supplierSku) continue;

    if (!detailCache.has(supplierProductId)) {
      if (detailCache.size > 0) {
        await sleepMs(220);
      }
      let fetchedDetail: Record<string, unknown> | undefined;
      let lastErrMsg: string | undefined;
      for (let attempt = 0; attempt <= 3; attempt += 1) {
        try {
          const detail = await client.getProductDetail(supplierProductId);
          fetchedDetail = detail as Record<string, unknown>;
          lastErrMsg = undefined;
          break;
        } catch (err) {
          lastErrMsg = err instanceof Error ? err.message : String(err);
          const isRateLimited = /429|rate|too many/i.test(lastErrMsg);
          if (!isRateLimited || attempt === 3) break;
          await sleepMs(800 * (attempt + 1) + attempt * 500);
        }
      }
      detailCache.set(
        supplierProductId,
        fetchedDetail ? { detail: fetchedDetail } : { error: lastErrMsg ?? "upstream detail unavailable" }
      );
    }

    const cached = detailCache.get(supplierProductId)!;
    if (!cached.detail || cached.error) {
      const detailText = cached.error ?? "upstream detail unavailable";
      const fallback = await resolveFallbackAvailability(supplierProductId);
      await recordFailedSku({
        row,
        meta,
        skuTitle,
        supplierProductId,
        supplierSku,
        currentMaxUnitCostUsd,
        currentRetailCny,
        detailText: fallback.error ? `${detailText};${fallback.error}` : detailText,
        availability: fallback.state,
      });
      continue;
    }

    let liveUsdCost: number;
    try {
      liveUsdCost = resolveBitrefillPackageUsdCost(cached.detail, supplierSku);
    } catch (err) {
      const detailText = err instanceof Error ? err.message : String(err);
      const availability = detailText === "BITREFILL_PRODUCT_OUT_OF_STOCK"
        ? "out_of_stock" as const
        : detailText === "BITREFILL_PACKAGE_UNAVAILABLE"
          ? "package_unavailable" as const
          : cached.detail.inStock === true
            ? "available" as const
            : "unknown" as const;
      await recordFailedSku({
        row,
        meta,
        skuTitle,
        supplierProductId,
        supplierSku,
        currentMaxUnitCostUsd,
        currentRetailCny,
        detailText,
        availability,
      });
      continue;
    }

    const isSimServiceSku = productMap.get(String(row.product_id))?.categoryId === SIM_SERVICE_CATEGORY_ID;
    const effectiveMarkupPercent = isSimServiceSku ? simMarkupPercent : markupPercent;
    const recommendedMaxUnitCostUsd = Math.ceil(liveUsdCost * (1 + capBufferPercent / 100) * 100) / 100;
    const liveCostCny = Math.round(liveUsdCost * usdCnyRate * 100) / 100;
    const recommendedRetailCny = Math.round(liveCostCny * (1 + effectiveMarkupPercent / 100) * 100) / 100;
    const rawDriftPercent =
      currentRetailCny > 0
        ? ((recommendedRetailCny - currentRetailCny) / currentRetailCny) * 100
        : 0;
    const circuitBreakerTriggered =
      updateRetailPrice &&
      currentRetailCny > 0 &&
      Math.abs(rawDriftPercent) > maxPriceDriftPercent;

    let anomaly: BitrefillCostAnomalyKind | null = null;
    let detailText = "ok";
    if (circuitBreakerTriggered) {
      anomaly = "PRICE_DRIFT_CIRCUIT_BREAKER";
      detailText = `建议售价 ¥${recommendedRetailCny.toFixed(2)} 相对现价 ¥${currentRetailCny.toFixed(2)} 变动 ${rawDriftPercent >= 0 ? "+" : ""}${rawDriftPercent.toFixed(1)}%，超过 ±${maxPriceDriftPercent}% 熔断阈值，已跳过自动改价`;
    } else if (currentMaxUnitCostUsd !== null && liveUsdCost > currentMaxUnitCostUsd) {
      anomaly = "COST_CAP_EXCEEDED";
      detailText = `实时成本 $${liveUsdCost.toFixed(2)} 已高于风控上限 $${currentMaxUnitCostUsd.toFixed(2)}`;
    } else if (currentRetailCny > 0 && currentRetailCny < liveCostCny) {
      anomaly = "MARGIN_NEGATIVE";
      detailText = `当前售价 ¥${currentRetailCny.toFixed(2)} 低于折算成本 ¥${liveCostCny.toFixed(2)}`;
    }

    if (anomaly) {
      anomalies.push({
        kind: anomaly,
        skuId: String(row.id),
        skuTitle,
        supplierProductId,
        supplierSku,
        currentMaxUnitCostUsd,
        liveUsdCost,
        currentRetailCny,
        liveCostCny,
        detail: detailText,
      });
    }

    let updated = false;
    const retailNeedsUpdate =
      updateRetailPrice &&
      !circuitBreakerTriggered &&
      recommendedRetailCny > 0 &&
      Math.abs(recommendedRetailCny - currentRetailCny) >= 0.01;
    const autoUnlisted = meta.supplier_auto_unlisted_by === "bitrefill_sync"
      || meta.supplier_auto_suspended_by === "bitrefill_sync";
    const statusNeedsUpdate = autoUnlisted && row.status !== "active";

    if (mode === "apply") {
      let nextMetadata: Record<string, unknown> = {
        ...buildBitrefillSuccessMetadata(meta, { nowMs: syncStartedAt }),
        supplier_max_unit_cost: recommendedMaxUnitCostUsd,
        supplier_last_synced_usd_cost: liveUsdCost,
        supplier_last_synced_cost_cny: liveCostCny,
        supplier_last_synced_rate: usdCnyRate,
        supplier_last_synced_at: new Date(syncStartedAt).toISOString(),
      };
      if (autoUnlisted) nextMetadata = clearBitrefillAutoUnlisted(nextMetadata) as Record<string, unknown>;
      const patch: Record<string, unknown> = {
        metadata: nextMetadata,
        updated_at: new Date(syncStartedAt).toISOString(),
      };
      if (retailNeedsUpdate) {
        nextMetadata.supplier_previous_retail_cny = currentRetailCny;
        nextMetadata.supplier_markup_percent = effectiveMarkupPercent;
        nextMetadata.pricing_margin_pct = effectiveMarkupPercent;
        nextMetadata.usd_cost = Math.round(liveUsdCost * 10000) / 10000;
        nextMetadata.usd_cny_rate = usdCnyRate;
        nextMetadata.supplier_retail_synced_at = new Date(syncStartedAt).toISOString();
        patch.price = recommendedRetailCny;
      }
      if (statusNeedsUpdate) patch.status = "active";
      const { error: updateErr } = await service
        .from("product_skus")
        .update(patch)
        .eq("id", row.id)
        .eq("status", row.status);
      if (!updateErr) {
        updated = true;
        updatedSkus += 1;
        affectedProductIds.add(String(row.product_id));
        if (statusNeedsUpdate) {
          relistedSkus += 1;
          availabilityTransitions.push({
            action: "relisted",
            skuId: String(row.id),
            productId: String(row.product_id),
            skuTitle,
            supplierProductId,
            supplierSku,
            reason: "UPSTREAM_AVAILABLE_AND_QUOTE_VERIFIED",
          });
        }
        if (retailNeedsUpdate) {
          retailUpdatedSkus += 1;
          priceAdjustments.push({
            skuId: String(row.id),
            productId: String(row.product_id),
            skuTitle,
            previousRetailCny: currentRetailCny,
            nextRetailCny: recommendedRetailCny,
            liveUsdCost,
            driftPercent: Math.round(rawDriftPercent * 10) / 10,
          });
        }
      }
    }

    items.push({
      skuId: String(row.id),
      productId: String(row.product_id),
      skuTitle,
      supplierProductId,
      supplierSku,
      currentMaxUnitCostUsd,
      recommendedMaxUnitCostUsd,
      liveUsdCost,
      currentRetailCny,
      recommendedRetailCny,
      updated,
      anomaly,
      detail: detailText,
    });
  }

  // Sync parent display/status from the actual post-write SKU state. A product is
  // only restored when this worker was the actor that unlisted it.
  if (mode === "apply" && affectedProductIds.size > 0) {
    for (const productId of Array.from(affectedProductIds)) {
      try {
        const { data: productSkus } = await service
          .from("product_skus")
          .select("price,status,metadata")
          .eq("product_id", productId);
        const activeSkus = (productSkus ?? []).filter((sku) => sku.status === "active");
        const prices = activeSkus
          .map((s) => Number((s as { price?: unknown }).price ?? 0))
          .filter((p) => Number.isFinite(p) && p > 0);
        const parent = productMap.get(productId);
        const parentPatch: Record<string, unknown> = {};
        if (prices.length > 0) {
          parentPatch.price = Math.min(...prices);
          if (
            parent?.status === "inactive"
            && (parent.metadata.supplier_auto_unlisted_by === "bitrefill_sync"
              || parent.metadata.supplier_auto_suspended_by === "bitrefill_sync")
          ) {
            parentPatch.status = "active";
            parentPatch.metadata = clearBitrefillAutoUnlisted(parent.metadata);
          }
        } else if (parent?.status === "active") {
          parentPatch.status = "inactive";
          parentPatch.metadata = markBitrefillAutoUnlisted(
            parent.metadata,
            "ALL_ACTIVE_SKUS_UNAVAILABLE",
            parent.status,
            syncStartedAt
          );
        }
        if (Object.keys(parentPatch).length > 0) {
          parentPatch.updated_at = new Date(syncStartedAt).toISOString();
          await service.from("products").update(parentPatch).eq("id", productId);
        }
      } catch {
        // Keep SKU updates intact even if parent display price sync fails
      }
    }
  }

  let emailAlertSent = false;
  if (notifyOnAnomaly && anomalies.length > 0) {
    emailAlertSent = await notifyBitrefillCostAnomaly({
      reason: mode === "apply" ? "Bitrefill 成本/售价联动同步发现异常" : "Bitrefill 定时/手动成本巡检发现异常",
      usdCnyRate,
      anomalies,
    });
  }

  let priceReportSent = false;
  if (mode === "apply" && priceAdjustments.length > 0) {
    priceReportSent = await notifyBitrefillPriceSyncSummary({
      usdCnyRate,
      markupPercent,
      simMarkupPercent,
      maxPriceDriftPercent,
      adjustments: priceAdjustments,
      anomalyCount: anomalies.length,
    });
  }

  let availabilityNoticeSent = false;
  if (mode === "apply" && availabilityTransitions.length > 0) {
    availabilityNoticeSent = await notifyBitrefillAvailabilityTransitions({
      transitions: availabilityTransitions,
    });
  }

  return {
    scope,
    mode,
    updateRetailPrice,
    usdCnyRate,
    rateSource,
    capBufferPercent,
    markupPercent,
    simMarkupPercent,
    maxPriceDriftPercent,
    scannedSkus: bitrefillSkus.length,
    updatedSkus,
    retailUpdatedSkus,
    anomalyCount: anomalies.length,
    emailAlertSent,
    priceReportSent,
    availabilityNoticeSent,
    availabilityUnlistedSkus,
    quoteStaleUnlistedSkus,
    relistedSkus,
    retryDeferredSkus,
    anomalies,
    priceAdjustments,
    items,
    checkedAt: new Date().toISOString(),
  };
}

function sleepMs(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clampNumber(value: unknown, fallback: number, min: number, max: number) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
