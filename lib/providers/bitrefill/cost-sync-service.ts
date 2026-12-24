import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { sendTelegramAdminHtmlAlert } from "@/lib/notifications/telegram";
import {
  createBitrefillLiveClient,
  resolveBitrefillPackageUsdCost,
} from "./live-client.mjs";
import { loadLatestRechargeDailyRate } from "@/lib/payments/recharge-rate-service";
import { invalidateStorefrontUsdtRateCache } from "@/lib/payments/storefront-usdt-rate";
import {
  evaluateBitrefillDailySpendCap,
  evaluateBitrefillDailyUnitCap,
  getBeijingDayStartIso,
  parseBitrefillDailyLimitUnits,
  parseBitrefillDailyLimitUsd,
} from "./daily-spend-cap.mjs";
import { loadBitrefillDailyUsage } from "./live-fulfillment";
import {
  formatBitrefillSingleAnomalyTelegramHtml,
  formatBitrefillSyncTelegramHtml,
} from "./telegram-report-formatter.mjs";
import {
  ceilRateToTenth,
  fetchBinanceC2cUsdtCnyBuyRate,
} from "./binance-c2c-rate.mjs";

const ALERT_COOLDOWN_MS = 30 * 60 * 1000;
const SIM_SERVICE_CATEGORY_ID = "94319387-0291-4e58-b9fd-e25fbdfbfaf1";
const BITREFILL_DEFAULT_RESTOCK_QTY = 99;
const lastCostAlertAt = new Map<string, number>();

export type BitrefillCostAnomalyKind =
  | "COST_CAP_EXCEEDED"
  | "GLOBAL_LIMIT_EXCEEDED"
  | "MARGIN_NEGATIVE"
  | "PRICE_DRIFT_CIRCUIT_BREAKER"
  | "OUT_OF_STOCK"
  | "UPSTREAM_FETCH_FAILED"
  | "UNSUPPORTED_RECIPIENT_TYPE"
  | "LINK_ONLY_REDEMPTION"
  | "ESIM_LPA_MISSING";

export type BitrefillCostAnomaly = {
  kind: BitrefillCostAnomalyKind;
  skuId: string;
  productName?: string;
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
  productName?: string;
  skuTitle: string;
  previousRetailCny: number;
  nextRetailCny: number;
  liveUsdCost: number;
  driftPercent: number;
};

export type BitrefillStockAdjustment = {
  skuId: string;
  productId: string;
  productName?: string;
  skuTitle: string;
  previousStatus: string;
  nextStatus: string;
  previousStock: number;
  nextStock: number;
  reason: string;
};

export type BitrefillDailySpendStatus = {
  resetTimezone: string;
  dayStartIso: string;
  dailyLimitUsd: number | null;
  spentTodayUsd: number;
  remainingUsd: number | null;
  utilizationPercent: number | null;
  limitReached: boolean;
  dailyLimitUnits: number | null;
  purchasedUnitsToday: number;
  remainingUnits: number | null;
  unitLimitReached: boolean;
};

export type BitrefillCostSyncReport = {
  mode: "dry_run" | "apply";
  updateRetailPrice: boolean;
  syncStock: boolean;
  usdCnyRate: number;
  rateSource: string;
  capBufferPercent: number;
  markupPercent: number;
  simMarkupPercent: number;
  maxPriceDriftPercent: number;
  scannedSkus: number;
  updatedSkus: number;
  retailUpdatedSkus: number;
  stockSyncedSkus: number;
  outOfStockSkus: number;
  restockedSkus: number;
  anomalyCount: number;
  failedProductIds: string[];
  failedProductTotalCount: number;
  emailAlertSent: boolean;
  priceReportSent: boolean;
  dailySpendCap: BitrefillDailySpendStatus;
  anomalies: BitrefillCostAnomaly[];
  priceAdjustments: BitrefillPriceAdjustment[];
  stockAdjustments: BitrefillStockAdjustment[];
  items: BitrefillCostSyncItem[];
  checkedAt: string;
};

export async function notifyBitrefillCostAnomaly(input: {
  reason: string;
  usdCnyRate?: number;
  anomalies: BitrefillCostAnomaly[];
  orderId?: string | null;
}): Promise<boolean> {
  if (!input.anomalies.length) return false;
  try {
    const key = `bitrefill_cost:${input.orderId ? `order:${input.orderId}` : "sync"}`;
    const now = Date.now();
    const prev = lastCostAlertAt.get(key) ?? 0;
    if (now - prev < ALERT_COOLDOWN_MS) return false;
    lastCostAlertAt.set(key, now);

    const html = formatBitrefillSingleAnomalyTelegramHtml({
      reason: input.reason,
      usdCnyRate: input.usdCnyRate,
      orderId: input.orderId,
      anomalies: input.anomalies,
      timestamp: new Date(now),
    });
    const res = await sendTelegramAdminHtmlAlert(html);
    return res.ok;
  } catch (err) {
    console.error("[BitrefillCostSync] Telegram alert failed", err);
    return false;
  }
}

export async function notifyBitrefillPriceSyncSummary(input: {
  mode?: "dry_run" | "apply";
  usdCnyRate: number;
  markupPercent: number;
  simMarkupPercent?: number;
  maxPriceDriftPercent: number;
  scannedSkus?: number;
  adjustments: BitrefillPriceAdjustment[];
  stockAdjustments?: BitrefillStockAdjustment[];
  anomalies?: BitrefillCostAnomaly[];
  failedProductIds?: string[];
  dailySpendCap?: BitrefillDailySpendStatus | null;
  anomalyCount: number;
}): Promise<boolean> {
  if (!input.adjustments.length && !(input.stockAdjustments?.length) && !(input.anomalies?.length)) {
    return false;
  }
  try {
    const html = formatBitrefillSyncTelegramHtml({
      mode: input.mode ?? "apply",
      usdCnyRate: input.usdCnyRate,
      markupPercent: input.markupPercent,
      simMarkupPercent: input.simMarkupPercent ?? 12,
      maxPriceDriftPercent: input.maxPriceDriftPercent,
      scannedSkus: input.scannedSkus ?? input.adjustments.length,
      priceAdjustments: input.adjustments,
      stockAdjustments: input.stockAdjustments ?? [],
      anomalies: input.anomalies ?? [],
      failedProductIds: input.failedProductIds ?? [],
      dailySpendCap: input.dailySpendCap ?? null,
      checkedAt: new Date(),
    });
    const res = await sendTelegramAdminHtmlAlert(html);
    return res.ok;
  } catch (err) {
    console.error("[BitrefillCostSync] price summary Telegram alert failed", err);
    return false;
  }
}

export async function syncBitrefillCostsAndRates(
  service: SupabaseClient,
  options: {
    mode?: "dry_run" | "apply";
    updateRetailPrice?: boolean;
    syncStock?: boolean;
    stockOnly?: boolean;
    beforeCatalog?: () => Promise<void>;
    capBufferPercent?: number;
    markupPercent?: number;
    simMarkupPercent?: number;
    maxPriceDriftPercent?: number;
    notifyOnAnomaly?: boolean;
    client?: ReturnType<typeof createBitrefillLiveClient>;
  } = {},
  env: NodeJS.ProcessEnv = process.env
): Promise<BitrefillCostSyncReport> {
  const mode = options.mode === "apply" ? "apply" : "dry_run";
  const stockOnly = options.stockOnly === true;
  const updateRetailPrice = !stockOnly && Boolean(options.updateRetailPrice);
  const syncStock = options.syncStock !== false;
  const capBufferPercent = clampNumber(options.capBufferPercent, 5, 0, 30);
  const markupPercent = clampNumber(options.markupPercent, 13.5, 0, 100);
  const simMarkupPercent = clampNumber(options.simMarkupPercent, 13.5, 0, 100);
  const maxPriceDriftPercent = clampNumber(options.maxPriceDriftPercent, 15, 1, 90);
  const notifyOnAnomaly = options.notifyOnAnomaly !== false;

  const dayStartIso = getBeijingDayStartIso();
  let dailyLimitUsd: number | null = null;
  let dailyLimitUnits: number | null = null;
  let spentTodayUsd = 0;
  let purchasedUnitsToday = 0;
  try {
    dailyLimitUsd = parseBitrefillDailyLimitUsd(env);
    dailyLimitUnits = parseBitrefillDailyLimitUnits(env);
    const usage = await loadBitrefillDailyUsage(service, dayStartIso);
    spentTodayUsd = usage.spentTodayUsd;
    purchasedUnitsToday = usage.purchasedUnitsToday;
  } catch {
    // Keep non-blocking telemetry in sync report; live fulfillment remains fail-closed
  }
  const dailyCapEval = evaluateBitrefillDailySpendCap({
    dailyLimitUsd,
    spentTodayUsd,
    orderUsdCost: 0,
  });
  const dailyUnitEval = evaluateBitrefillDailyUnitCap({
    dailyLimitUnits,
    purchasedUnitsToday,
    orderUnits: 0,
  });
  const dailySpendCap: BitrefillDailySpendStatus = {
    resetTimezone: "Asia/Shanghai (UTC+8 00:00)",
    dayStartIso,
    dailyLimitUsd,
    spentTodayUsd: dailyCapEval.spentTodayUsd,
    remainingUsd: dailyCapEval.remainingUsd,
    utilizationPercent:
      dailyLimitUsd && dailyLimitUsd > 0
        ? Math.round((dailyCapEval.spentTodayUsd / dailyLimitUsd) * 1000) / 10
        : null,
    limitReached:
      dailyLimitUsd !== null && dailyCapEval.spentTodayUsd >= dailyLimitUsd,
    dailyLimitUnits,
    purchasedUnitsToday: dailyUnitEval.purchasedUnitsToday,
    remainingUnits: dailyUnitEval.remainingUnits,
    unitLimitReached:
      dailyLimitUnits !== null && dailyUnitEval.purchasedUnitsToday >= dailyLimitUnits,
  };

  const envFallbackRaw = Number(env.BITREFILL_USD_CNY_RATE ?? env.CNY_USDT_FIXED_RATE ?? 7.0);
  let usdCnyRate = ceilRateToTenth(envFallbackRaw) ?? 7.0;
  let rateSource = `env_fallback:raw=${Number.isFinite(envFallbackRaw) ? envFallbackRaw : 7.0}->ceil=${usdCnyRate.toFixed(1)}`;
  let resolvedFromBinance = false;

  if (!stockOnly) try {
    const c2c = await fetchBinanceC2cUsdtCnyBuyRate({ timeoutMs: 8000 });
    usdCnyRate = c2c.roundedRate;
    rateSource = c2c.source;
    resolvedFromBinance = true;
  } catch {
    // Fallback to daily_rate table (still rounded up to 0.1) if Binance C2C is unreachable
  }

  if (!stockOnly && !resolvedFromBinance) {
    try {
      const dailyRate = await loadLatestRechargeDailyRate(service);
      const parsedMarket = Number(dailyRate?.market_rate ?? 0);
      const ceiled = ceilRateToTenth(parsedMarket);
      if (ceiled && ceiled > 0) {
        usdCnyRate = ceiled;
        rateSource = `daily_rate:${dailyRate?.effective_date ?? "latest"}:raw=${parsedMarket}->ceil=${ceiled.toFixed(1)}`;
      }
    } catch {
      // Keep env fallback when daily rate table is unavailable
    }
  }
  if (!Number.isFinite(usdCnyRate) || usdCnyRate <= 0) usdCnyRate = 7.0;

  await options.beforeCatalog?.();
  const skus: Array<{
    id: string;
    product_id: string;
    sku_title: string | null;
    sku_code: string | null;
    price: number | string | null;
    stock: number | null;
    status: string | null;
    metadata: Record<string, unknown> | null;
  }> = [];
  for (let offset = 0; offset < 10000; offset += 1000) {
    const { data: batch, error: skuError } = await service
      .from("product_skus")
      .select("id,product_id,sku_title,sku_code,price,stock,status,metadata")
      .in("status", ["active", "sold_out"])
      .contains("metadata", { supplier: "bitrefill" })
      .order("id", { ascending: true })
      .range(offset, offset + 999);
    if (skuError) throw new Error(skuError.message || JSON.stringify(skuError));
    const rows = (batch ?? []) as typeof skus;
    skus.push(...rows);
    if (rows.length < 1000) break;
  }

  const bitrefillSkus = (skus ?? []).filter((row) => {
    const meta = row.metadata as Record<string, unknown> | null;
    return meta && String(meta.supplier ?? "").trim() === "bitrefill";
  });

  // Resolve parent category_id for each Bitrefill product (both Gift Cards & SIM/Topup now default to unified 13.5% markup).
  const productCategoryMap = new Map<string, string>();
  const productNameMap = new Map<string, string>();
  const distinctProductIds = Array.from(new Set(bitrefillSkus.map((s) => String(s.product_id ?? "")).filter(Boolean)));
  for (let i = 0; i < distinctProductIds.length; i += 80) {
    const chunk = distinctProductIds.slice(i, i + 80);
    const { data: prodRows } = await service
      .from("products")
      .select("id,category_id,name")
      .in("id", chunk);
    for (const p of prodRows ?? []) {
      const pid = typeof p.id === "string" ? p.id : "";
      const cid = typeof p.category_id === "string" ? p.category_id : "";
      const pname = typeof (p as { name?: unknown }).name === "string" ? String((p as { name?: unknown }).name).trim() : "";
      if (pid && cid) productCategoryMap.set(pid, cid);
      if (pid && pname) productNameMap.set(pid, pname);
    }
  }

  const apiKey = String(env.BITREFILL_API_KEY ?? "").trim();
  if (!options.client && !apiKey) {
    throw new Error("BITREFILL_API_KEY_NOT_CONFIGURED");
  }
  const client = options.client ?? createBitrefillLiveClient({ apiKey });
  const detailCache = new Map<string, { detail?: Record<string, unknown>; error?: string }>();
  const items: BitrefillCostSyncItem[] = [];
  const anomalies: BitrefillCostAnomaly[] = [];
  const priceAdjustments: BitrefillPriceAdjustment[] = [];
  const stockAdjustments: BitrefillStockAdjustment[] = [];
  const affectedProductIds = new Set<string>();
  let updatedSkus = 0;
  let retailUpdatedSkus = 0;
  let stockSyncedSkus = 0;
  let outOfStockSkus = 0;
  let restockedSkus = 0;

  // 自适应限流退避与冷却：避免 220ms 固定高频连续撞出百余条 HTTP 429
  let pacingMs = 420;
  let consecutiveRateLimitedProducts = 0;
  let consecutiveOkProducts = 0;

  // 第一遍按去重后的 supplierProductId 拉取上游详情；若某个商品触发 429 限流，记录下来在全量扫完后冷却 30 秒统一补扫一次
  const uniqueProductIds: string[] = [];
  const seenProductIds = new Set<string>();
  for (const row of bitrefillSkus) {
    const meta = (row.metadata && typeof row.metadata === "object" ? row.metadata : {}) as Record<string, unknown>;
    const supplierProductId = String(meta.supplier_product_id ?? "").trim();
    const supplierSku = String(meta.supplier_sku ?? "").trim();
    if (!supplierProductId || !supplierSku || seenProductIds.has(supplierProductId)) continue;
    seenProductIds.add(supplierProductId);
    uniqueProductIds.push(supplierProductId);
  }

  const fetchOneProductDetail = async (supplierProductId: string, maxAttempts: number) => {
    let fetchedDetail: Record<string, unknown> | undefined;
    let lastErrMsg: string | undefined;
    let hitRateLimit = false;
    for (let attempt = 0; attempt <= maxAttempts; attempt += 1) {
      try {
        const detail = await client.getProductDetail(supplierProductId);
        fetchedDetail = detail as Record<string, unknown>;
        lastErrMsg = undefined;
        break;
      } catch (err) {
        lastErrMsg = err instanceof Error ? err.message : String(err);
        const isRateLimited = /429|rate|too many/i.test(lastErrMsg);
        if (isRateLimited) {
          hitRateLimit = true;
          pacingMs = Math.min(2_500, Math.max(pacingMs + 250, Math.round(pacingMs * 1.45)));
        }
        if (!isRateLimited || attempt === maxAttempts) break;
        const backoffMs = Math.min(30_000, 4_000 * (attempt + 1) + attempt * 4_000);
        await sleepMs(backoffMs);
      }
    }
    return { fetchedDetail, lastErrMsg, hitRateLimit };
  };

  const rateLimitedRetryIds: string[] = [];
  for (let idx = 0; idx < uniqueProductIds.length; idx += 1) {
    const supplierProductId = uniqueProductIds[idx];
    if (idx > 0) {
      await sleepMs(pacingMs);
    }
    const { fetchedDetail, lastErrMsg, hitRateLimit } = await fetchOneProductDetail(supplierProductId, 3);
    if (fetchedDetail) {
      detailCache.set(supplierProductId, { detail: fetchedDetail });
      consecutiveRateLimitedProducts = 0;
      consecutiveOkProducts += 1;
      if (consecutiveOkProducts >= 10 && pacingMs > 420) {
        pacingMs = Math.max(420, pacingMs - 150);
        consecutiveOkProducts = 0;
      }
    } else {
      detailCache.set(supplierProductId, { error: lastErrMsg ?? "upstream detail unavailable" });
      if (hitRateLimit) {
        rateLimitedRetryIds.push(supplierProductId);
        consecutiveOkProducts = 0;
        consecutiveRateLimitedProducts += 1;
        // 连续 2 个不同商品撞限流时，主动暂停 30 秒让上游限流令牌桶彻底冷却
        if (consecutiveRateLimitedProducts >= 2) {
          await sleepMs(30_000);
          consecutiveRateLimitedProducts = 0;
        }
      }
    }
  }

  // 二次自愈补扫：本轮有 429 限流失败商品时，先冷却 30 秒再慢速补扫一次，避免整批漏更
  if (rateLimitedRetryIds.length > 0) {
    await sleepMs(30_000);
    const retryPacingMs = Math.max(1_200, pacingMs);
    for (let idx = 0; idx < rateLimitedRetryIds.length; idx += 1) {
      const supplierProductId = rateLimitedRetryIds[idx];
      if (idx > 0) {
        await sleepMs(retryPacingMs);
      }
      const { fetchedDetail, lastErrMsg } = await fetchOneProductDetail(supplierProductId, 2);
      if (fetchedDetail) {
        detailCache.set(supplierProductId, { detail: fetchedDetail });
      } else if (lastErrMsg) {
        detailCache.set(supplierProductId, { error: lastErrMsg });
      }
    }
  }

  for (const row of bitrefillSkus) {
    const meta = (row.metadata && typeof row.metadata === "object" ? row.metadata : {}) as Record<string, unknown>;
    const supplierProductId = String(meta.supplier_product_id ?? "").trim();
    const supplierSku = String(meta.supplier_sku ?? "").trim();
    const skuTitle = String(row.sku_title ?? row.sku_code ?? row.id);
    const productName = productNameMap.get(String(row.product_id)) ?? "";
    const currentRetailCny = Number(row.price ?? 0);
    const currentMaxUnitCostUsd =
      meta.supplier_max_unit_cost != null && Number.isFinite(Number(meta.supplier_max_unit_cost))
        ? Number(meta.supplier_max_unit_cost)
        : null;

    if (!supplierProductId || !supplierSku) continue;

    const cached = detailCache.get(supplierProductId) ?? { error: "upstream detail unavailable" };
    if (!cached.detail || cached.error) {
      const detailText = cached.error ?? "upstream detail unavailable";
      anomalies.push({
        kind: "UPSTREAM_FETCH_FAILED",
        skuId: String(row.id),
        productName,
        skuTitle,
        supplierProductId,
        supplierSku,
        currentMaxUnitCostUsd,
        liveUsdCost: null,
        currentRetailCny,
        liveCostCny: null,
        detail: detailText,
      });
      items.push({
        skuId: String(row.id),
        productId: String(row.product_id),
        skuTitle,
        supplierProductId,
        supplierSku,
        currentMaxUnitCostUsd,
        recommendedMaxUnitCostUsd: null,
        liveUsdCost: null,
        currentRetailCny,
        recommendedRetailCny: null,
        updated: false,
        anomaly: "UPSTREAM_FETCH_FAILED",
        detail: detailText,
      });
      continue;
    }

    const currentStatus = String(row.status ?? "active");
    const currentStock = Number.isFinite(Number(row.stock)) ? Number(row.stock) : 0;

    let liveUsdCost: number;
    try {
      if ((cached.detail as { inStock?: boolean }).inStock === false) {
        throw new Error("BITREFILL_PRODUCT_OUT_OF_STOCK");
      }
      liveUsdCost = resolveBitrefillPackageUsdCost(cached.detail, supplierSku);
    } catch (err) {
      const detailText = err instanceof Error ? err.message : String(err);
      const isOutOfStock =
        detailText.includes("OUT_OF_STOCK") ||
        detailText.includes("PACKAGE_NOT_FOUND") ||
        detailText.includes("PACKAGE_UNAVAILABLE") ||
        detailText.includes("NO_PACKAGES");
      const anomalyKind: BitrefillCostAnomalyKind = isOutOfStock ? "OUT_OF_STOCK" : "UPSTREAM_FETCH_FAILED";
      const friendlyDetail = isOutOfStock
        ? `上游 Bitrefill 当前无货或该面额已下架 (${detailText})`
        : detailText;

      let stockMarkedSoldOut = false;
      if (isOutOfStock && syncStock && mode === "apply" && (currentStatus === "active" || currentStock > 0)) {
        const nextMetadata: Record<string, unknown> = {
          ...meta,
          supplier_stock_status: "out_of_stock",
          supplier_stock_synced_at: new Date().toISOString(),
          supplier_stock_reason: detailText,
        };
        const { error: oosErr } = await service
          .from("product_skus")
          .update({
            status: "sold_out",
            stock: 0,
            metadata: nextMetadata,
            updated_at: new Date().toISOString(),
          })
          .eq("id", row.id).eq("status", currentStatus).eq("stock", currentStock).select("id").single();
        if (stockOnly && oosErr) throw new Error("BIT_STOCK_WRITE_FAILED");
        if (!oosErr) {
          stockMarkedSoldOut = true;
          updatedSkus += 1;
          stockSyncedSkus += 1;
          outOfStockSkus += 1;
          affectedProductIds.add(String(row.product_id));
          stockAdjustments.push({
            skuId: String(row.id),
            productId: String(row.product_id),
            productName,
            skuTitle,
            previousStatus: currentStatus,
            nextStatus: "sold_out",
            previousStock: currentStock,
            nextStock: 0,
            reason: friendlyDetail,
          });
        }
      }

      if (!isOutOfStock || currentStatus === "active") {
        anomalies.push({
          kind: anomalyKind,
          skuId: String(row.id),
          productName,
          skuTitle,
          supplierProductId,
          supplierSku,
          currentMaxUnitCostUsd,
          liveUsdCost: null,
          currentRetailCny,
          liveCostCny: null,
          detail: friendlyDetail,
        });
      }
      items.push({
        skuId: String(row.id),
        productId: String(row.product_id),
        skuTitle,
        supplierProductId,
        supplierSku,
        currentMaxUnitCostUsd,
        recommendedMaxUnitCostUsd: null,
        liveUsdCost: null,
        currentRetailCny,
        recommendedRetailCny: null,
        updated: stockMarkedSoldOut,
        anomaly: anomalyKind,
        detail: friendlyDetail,
      });
      continue;
    }

    if (stockOnly) {
      if (syncStock && mode === "apply" && (currentStatus === "sold_out" || currentStock <= 0)) {
        const { error } = await service.from("product_skus").update({
          stock: BITREFILL_DEFAULT_RESTOCK_QTY, status: "active",
          metadata: { ...meta, supplier_stock_status: "in_stock", supplier_stock_reason: null,
            supplier_stock_synced_at: new Date().toISOString() },
          updated_at: new Date().toISOString(),
        }).eq("id", row.id).eq("status", currentStatus).eq("stock", currentStock).select("id").single();
        if (error) throw new Error("BIT_STOCK_WRITE_FAILED");
        affectedProductIds.add(String(row.product_id));
        updatedSkus++;
        stockSyncedSkus++;
        restockedSkus++;
      }
      continue;
    }

    const isSimServiceSku = productCategoryMap.get(String(row.product_id)) === SIM_SERVICE_CATEGORY_ID;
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
        productName,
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
    const capNeedsUpdate =
      currentMaxUnitCostUsd === null || Math.abs(recommendedMaxUnitCostUsd - currentMaxUnitCostUsd) >= 0.01;
    const retailNeedsUpdate =
      updateRetailPrice &&
      !circuitBreakerTriggered &&
      recommendedRetailCny > 0 &&
      Math.abs(recommendedRetailCny - currentRetailCny) >= 0.01;
    const stockNeedsRestock = syncStock && (currentStatus === "sold_out" || currentStock <= 0);

    if (mode === "apply" && (capNeedsUpdate || retailNeedsUpdate || stockNeedsRestock)) {
      const nextMetadata: Record<string, unknown> = {
        ...meta,
        supplier_max_unit_cost: recommendedMaxUnitCostUsd,
        supplier_cost: String(Math.round(liveUsdCost * 10000) / 10000),
        supplier_cost_cny: String(Number(liveCostCny.toFixed(2))),
        usd_cost: Math.round(liveUsdCost * 10000) / 10000,
        usd_cny_rate: usdCnyRate,
        supplier_last_synced_usd_cost: liveUsdCost,
        supplier_last_synced_cost_cny: liveCostCny,
        supplier_last_synced_rate: usdCnyRate,
        supplier_last_synced_at: new Date().toISOString(),
        ...(syncStock ? { supplier_stock_status: "in_stock",
          supplier_stock_synced_at: new Date().toISOString() } : {}),
      };
      const patch: Record<string, unknown> = {
        metadata: nextMetadata,
        updated_at: new Date().toISOString(),
      };
      if (stockNeedsRestock) {
        patch.status = "active";
        patch.stock = BITREFILL_DEFAULT_RESTOCK_QTY;
      }
      if (retailNeedsUpdate) {
        nextMetadata.supplier_previous_retail_cny = currentRetailCny;
        nextMetadata.supplier_markup_percent = effectiveMarkupPercent;
        nextMetadata.pricing_margin_pct = effectiveMarkupPercent;
        nextMetadata.usd_cost = Math.round(liveUsdCost * 10000) / 10000;
        nextMetadata.usd_cny_rate = usdCnyRate;
        nextMetadata.supplier_retail_synced_at = new Date().toISOString();
        patch.price = recommendedRetailCny;
      }
      const { error: updateErr } = await service.from("product_skus").update(patch).eq("id", row.id);
      if (!updateErr) {
        updated = true;
        updatedSkus += 1;
        if (stockNeedsRestock) {
          stockSyncedSkus += 1;
          restockedSkus += 1;
          affectedProductIds.add(String(row.product_id));
          stockAdjustments.push({
            skuId: String(row.id),
            productId: String(row.product_id),
            productName,
            skuTitle,
            previousStatus: currentStatus,
            nextStatus: "active",
            previousStock: currentStock,
            nextStock: BITREFILL_DEFAULT_RESTOCK_QTY,
            reason: "上游 Bitrefill 已恢复有货，自动恢复在售",
          });
        }
        if (retailNeedsUpdate) {
          retailUpdatedSkus += 1;
          affectedProductIds.add(String(row.product_id));
          priceAdjustments.push({
            skuId: String(row.id),
            productId: String(row.product_id),
            productName,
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

  // Sync parent product display price & aggregated active stock for affected products
  if (mode === "apply" && affectedProductIds.size > 0) {
    for (const productId of Array.from(affectedProductIds)) {
      try {
        const { data: productSkus, error: aggregateReadError } = await service
          .from("product_skus")
          .select("price,stock,status")
          .eq("product_id", productId)
          .eq("status", "active");
        if (aggregateReadError || !productSkus) throw new Error("BIT_STOCK_READ_FAILED");
        const activeRows = (productSkus ?? []) as Array<{ price?: unknown; stock?: unknown }>;
        const prices = activeRows
          .map((s) => Number(s.price ?? 0))
          .filter((p) => Number.isFinite(p) && p > 0);
        const totalStock = activeRows.reduce((sum, s) => {
          const qty = Number(s.stock ?? 0);
          return sum + (Number.isFinite(qty) && qty > 0 ? qty : 0);
        }, 0);
        const prodPatch: Record<string, unknown> = {
          ...(syncStock ? { stock: totalStock } : {}),
          updated_at: new Date().toISOString(),
        };
        if (!stockOnly && prices.length > 0) {
          prodPatch.price = Math.min(...prices);
        }
        const { error } = await service.from("products").update(prodPatch).eq("id", productId);
        if (error) throw new Error("BIT_PARENT_WRITE_FAILED");
      } catch (error) {
        if (stockOnly) throw error;
        // Keep SKU updates intact even if parent display price/stock sync fails
      }
    }
  }

  const allFailedProductIds = Array.from(
    new Set(
      [
        ...Array.from(detailCache.entries())
          .filter(([, entry]) => Boolean(entry.error || !entry.detail))
          .map(([pid]) => pid),
        ...anomalies
          .filter((a) => a.kind === "UPSTREAM_FETCH_FAILED")
          .map((a) => a.supplierProductId),
      ]
        .map((pid) => String(pid ?? "").trim())
        .filter((pid) => /^[A-Za-z0-9._-]{1,120}$/.test(pid))
    )
  );
  const failedProductIds = allFailedProductIds.slice(0, 20);
  const failedProductTotalCount = allFailedProductIds.length;

  console.info("[BitrefillCostSync] summary", {
    mode,
    stockOnly,
    scannedSkus: bitrefillSkus.length,
    uniqueProducts: uniqueProductIds.length,
    updatedSkus,
    retailUpdatedSkus,
    stockSyncedSkus,
    outOfStockSkus,
    restockedSkus,
    anomalyCount: anomalies.length,
    failedProductTotalCount,
    failedProductIds,
  });

  let emailAlertSent = false;
  let priceReportSent = false;
  const shouldSendUnifiedSummary =
    (mode === "apply" && (priceAdjustments.length > 0 || stockAdjustments.length > 0)) ||
    (notifyOnAnomaly && anomalies.length > 0);
  if (!stockOnly && shouldSendUnifiedSummary) {
    priceReportSent = await notifyBitrefillPriceSyncSummary({
      mode,
      usdCnyRate,
      markupPercent,
      simMarkupPercent,
      maxPriceDriftPercent,
      scannedSkus: bitrefillSkus.length,
      adjustments: priceAdjustments,
      stockAdjustments,
      anomalies,
      failedProductIds,
      dailySpendCap,
      anomalyCount: anomalies.length,
    });
    emailAlertSent = priceReportSent && anomalies.length > 0;
  }

  if (!stockOnly && mode === "apply") {
    invalidateStorefrontUsdtRateCache();
  }

  return {
    mode,
    updateRetailPrice,
    syncStock,
    usdCnyRate,
    rateSource,
    capBufferPercent,
    markupPercent,
    simMarkupPercent,
    maxPriceDriftPercent,
    scannedSkus: bitrefillSkus.length,
    updatedSkus,
    retailUpdatedSkus,
    stockSyncedSkus,
    outOfStockSkus,
    restockedSkus,
    anomalyCount: anomalies.length,
    failedProductIds,
    failedProductTotalCount,
    emailAlertSent,
    priceReportSent,
    dailySpendCap,
    anomalies,
    priceAdjustments,
    stockAdjustments,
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
