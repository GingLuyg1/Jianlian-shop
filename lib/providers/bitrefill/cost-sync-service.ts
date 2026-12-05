import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { notifyTelegramAdminAlert } from "@/lib/notifications/telegram";
import {
  createBitrefillLiveClient,
  resolveBitrefillPackageUsdCost,
} from "./live-client.mjs";
import { loadLatestRechargeDailyRate } from "@/lib/payments/recharge-rate-service";

const ALERT_COOLDOWN_MS = 30 * 60 * 1000;
const SIM_SERVICE_CATEGORY_ID = "94319387-0291-4e58-b9fd-e25fbdfbfaf1";
const lastCostAlertAt = new Map<string, number>();

export type BitrefillCostAnomalyKind =
  | "COST_CAP_EXCEEDED"
  | "GLOBAL_LIMIT_EXCEEDED"
  | "MARGIN_NEGATIVE"
  | "PRICE_DRIFT_CIRCUIT_BREAKER"
  | "UPSTREAM_FETCH_FAILED";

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

export type BitrefillCostSyncReport = {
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
  anomalies: BitrefillCostAnomaly[];
  priceAdjustments: BitrefillPriceAdjustment[];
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

    const details = input.anomalies.slice(0, 15).map((item) => ({
      label: item.skuTitle,
      value: `[${item.kind}] 成本 ${item.liveUsdCost != null ? `$${item.liveUsdCost.toFixed(2)}` : "N/A"} / 上限 ${item.currentMaxUnitCostUsd != null ? `$${item.currentMaxUnitCostUsd.toFixed(2)}` : "未设"} / 售价 ¥${item.currentRetailCny.toFixed(2)}`,
    }));
    if (input.anomalies.length > 15) {
      details.push({ label: "其余异常", value: `另有 ${input.anomalies.length - 15} 项未展开，请在后台查看` });
    }

    const res = await notifyTelegramAdminAlert({
      severity: "warning",
      category: "Bitrefill 成本风控",
      title: `Bitrefill 发现 ${input.anomalies.length} 项成本/汇率异常`,
      summary: `触发原因：${input.reason}${input.usdCnyRate ? ` · 参考汇率 1 USD = ¥${input.usdCnyRate.toFixed(2)}` : ""}${input.orderId ? ` · 订单 ${input.orderId}` : ""}`,
      details,
      actionHint: "请在后台「供应商管理 → Bitrefill」一键同步最新成本上限与售价。",
      timestamp: new Date(now),
    });
    return res.ok;
  } catch (err) {
    console.error("[BitrefillCostSync] Telegram alert failed", err);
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
    const now = Date.now();
    const details = input.adjustments.slice(0, 15).map((item) => {
      const direction = item.nextRetailCny > item.previousRetailCny ? "↑" : "↓";
      return {
        label: item.skuTitle,
        value: `¥${item.previousRetailCny.toFixed(2)} → ¥${item.nextRetailCny.toFixed(2)} (${direction}${Math.abs(item.driftPercent).toFixed(1)}%, $${item.liveUsdCost.toFixed(2)})`,
      };
    });
    if (input.adjustments.length > 15) {
      details.push({ label: "其余调价", value: `另有 ${input.adjustments.length - 15} 个 SKU 已同步` });
    }

    const res = await notifyTelegramAdminAlert({
      severity: "info",
      category: "Bitrefill 联动调价简报",
      title: `Bitrefill 自动联动调价 ${input.adjustments.length} 个 SKU`,
      summary: `参考汇率 1 USD = ¥${input.usdCnyRate.toFixed(4)} · 加价 +${input.markupPercent}% / SIM +${input.simMarkupPercent ?? 12}% · 熔断 ±${input.maxPriceDriftPercent}%${input.anomalyCount > 0 ? ` · 另有 ${input.anomalyCount} 项异常已拦截` : ""}`,
      details,
      timestamp: new Date(now),
    });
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
    capBufferPercent?: number;
    markupPercent?: number;
    simMarkupPercent?: number;
    maxPriceDriftPercent?: number;
    notifyOnAnomaly?: boolean;
  } = {},
  env: NodeJS.ProcessEnv = process.env
): Promise<BitrefillCostSyncReport> {
  const mode = options.mode === "apply" ? "apply" : "dry_run";
  const updateRetailPrice = Boolean(options.updateRetailPrice);
  const capBufferPercent = clampNumber(options.capBufferPercent, 5, 0, 30);
  const markupPercent = clampNumber(options.markupPercent, 10, 0, 100);
  const simMarkupPercent = clampNumber(options.simMarkupPercent, 12, 0, 100);
  const maxPriceDriftPercent = clampNumber(options.maxPriceDriftPercent, 15, 1, 50);
  const notifyOnAnomaly = options.notifyOnAnomaly !== false;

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
    metadata: Record<string, unknown> | null;
  }> = [];
  for (let offset = 0; offset < 10000; offset += 1000) {
    const { data: batch, error: skuError } = await service
      .from("product_skus")
      .select("id,product_id,sku_title,sku_code,price,status,metadata")
      .eq("status", "active")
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

  // Resolve parent category_id for each Bitrefill product so SIM 卡服务 applies simMarkupPercent (12%)
  // while Gift Cards & other Bitrefill categories apply markupPercent (10%) dynamically on every sync.
  const productCategoryMap = new Map<string, string>();
  const distinctProductIds = Array.from(new Set(bitrefillSkus.map((s) => String(s.product_id ?? "")).filter(Boolean)));
  for (let i = 0; i < distinctProductIds.length; i += 80) {
    const chunk = distinctProductIds.slice(i, i + 80);
    const { data: prodRows } = await service
      .from("products")
      .select("id,category_id")
      .in("id", chunk);
    for (const p of prodRows ?? []) {
      const pid = typeof p.id === "string" ? p.id : "";
      const cid = typeof p.category_id === "string" ? p.category_id : "";
      if (pid && cid) productCategoryMap.set(pid, cid);
    }
  }

  const apiKey = String(env.BITREFILL_API_KEY ?? "").trim();
  if (!apiKey) {
    throw new Error("BITREFILL_API_KEY_NOT_CONFIGURED");
  }
  const client = createBitrefillLiveClient({ apiKey });
  const detailCache = new Map<string, { detail?: Record<string, unknown>; error?: string }>();
  const items: BitrefillCostSyncItem[] = [];
  const anomalies: BitrefillCostAnomaly[] = [];
  const priceAdjustments: BitrefillPriceAdjustment[] = [];
  const affectedProductIds = new Set<string>();
  let updatedSkus = 0;
  let retailUpdatedSkus = 0;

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
      anomalies.push({
        kind: "UPSTREAM_FETCH_FAILED",
        skuId: String(row.id),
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

    let liveUsdCost: number;
    try {
      liveUsdCost = resolveBitrefillPackageUsdCost(cached.detail, supplierSku);
    } catch (err) {
      const detailText = err instanceof Error ? err.message : String(err);
      anomalies.push({
        kind: "UPSTREAM_FETCH_FAILED",
        skuId: String(row.id),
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

    if (mode === "apply" && (capNeedsUpdate || retailNeedsUpdate)) {
      const nextMetadata: Record<string, unknown> = {
        ...meta,
        supplier_max_unit_cost: recommendedMaxUnitCostUsd,
        supplier_last_synced_usd_cost: liveUsdCost,
        supplier_last_synced_cost_cny: liveCostCny,
        supplier_last_synced_rate: usdCnyRate,
        supplier_last_synced_at: new Date().toISOString(),
      };
      const patch: Record<string, unknown> = {
        metadata: nextMetadata,
        updated_at: new Date().toISOString(),
      };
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
        if (retailNeedsUpdate) {
          retailUpdatedSkus += 1;
          affectedProductIds.add(String(row.product_id));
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

  // Sync parent product display price to minimum active SKU price for affected products
  if (mode === "apply" && affectedProductIds.size > 0) {
    for (const productId of Array.from(affectedProductIds)) {
      try {
        const { data: productSkus } = await service
          .from("product_skus")
          .select("price")
          .eq("product_id", productId)
          .eq("status", "active");
        const prices = (productSkus ?? [])
          .map((s) => Number((s as { price?: unknown }).price ?? 0))
          .filter((p) => Number.isFinite(p) && p > 0);
        if (prices.length > 0) {
          const minPrice = Math.min(...prices);
          await service
            .from("products")
            .update({ price: minPrice, updated_at: new Date().toISOString() })
            .eq("id", productId);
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

  return {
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
