import { NextResponse } from "next/server";

import { fetchBinanceC2cUsdtCnyBuyRate } from "@/lib/providers/bitrefill/binance-c2c-rate.mjs";
import {
  getCachedFivesimBalance,
  getCachedFivesimCountries,
  getCachedFivesimProductPrices,
  isFivesimAutoPurchaseEnabled,
  isFivesimConfigured,
} from "@/lib/providers/fivesim/client";
import {
  computeFivesimRetailPrice,
  FIVESIM_DEFAULT_USDT_CNY_RATE,
  FIVESIM_POPULAR_PRODUCTS,
  getFivesimCountryLabel,
  getFivesimProductLabel,
  resolveFivesimPricingPolicy,
  sortTempPhoneCatalogOffers,
} from "@/lib/providers/fivesim/pricing.mjs";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

const RATE_CACHE_TTL_MS = 10 * 60 * 1000;
const FORCE_REFRESH_COOLDOWN_MS = 5000;
const lastForceRefreshByProduct = new Map<string, number>();

function canUseForceRefresh(product: string): boolean {
  const now = Date.now();
  const prev = lastForceRefreshByProduct.get(product) ?? 0;
  if (now - prev < FORCE_REFRESH_COOLDOWN_MS) return false;
  lastForceRefreshByProduct.set(product, now);
  return true;
}
let cachedUsdtRate: { rate: number; expiresAt: number } | null = null;

async function resolveUsdtCnyRate(): Promise<number> {
  if (cachedUsdtRate && Date.now() < cachedUsdtRate.expiresAt) {
    return cachedUsdtRate.rate;
  }
  const fixed = Number(process.env.CNY_USDT_FIXED_RATE ?? "");
  let fallback =
    Number.isFinite(fixed) && fixed >= 5 && fixed <= 12
      ? fixed
      : FIVESIM_DEFAULT_USDT_CNY_RATE;
  try {
    const live = await fetchBinanceC2cUsdtCnyBuyRate({ timeoutMs: 4000 });
    if (Number.isFinite(live.roundedRate) && live.roundedRate >= 5 && live.roundedRate <= 12) {
      fallback = live.roundedRate;
    }
  } catch {
    // Keep fallback
  }
  cachedUsdtRate = { rate: fallback, expiresAt: Date.now() + RATE_CACHE_TTL_MS };
  return fallback;
}

/**
 * 全球接码（5SIM）公开实时目录与报价接口
 * - 查询参数：?product=telegram（默认 telegram）&country=（可选过滤）&inStockOnly=true
 * - 返回热门应用列表 + 所选应用下所有国家/运营商的实时库存、历史接码成功率、站内 CNY 零售价（不暴露上游成本价与凭证）
 */
export async function GET(request: Request) {
  const rateLimit = checkRateLimit("catalog_read", `temp_phone_catalog:${getRequestSourceKey(request)}`);
  if (!rateLimit.allowed) return rateLimit.response!;

  const url = new URL(request.url);
  const rawProduct = String(url.searchParams.get("product") ?? "telegram").trim().toLowerCase();
  const product = /^[a-z0-9][a-z0-9_-]{0,40}$/.test(rawProduct) ? rawProduct : "telegram";
  const rawCountry = String(url.searchParams.get("country") ?? "").trim().toLowerCase();
  const country = rawCountry && /^[a-z0-9][a-z0-9_-]{0,40}$/.test(rawCountry) ? rawCountry : "";
  const inStockOnly = url.searchParams.get("inStockOnly") !== "false";
  const wantsForceRefresh =
    url.searchParams.get("force") === "1" ||
    url.searchParams.get("refresh") === "1" ||
    url.searchParams.get("force") === "true";
  const forceRefresh = wantsForceRefresh && canUseForceRefresh(product);

  const configured = isFivesimConfigured();
  const autoPurchaseReady = isFivesimAutoPurchaseEnabled();
  const pricingPolicy = resolveFivesimPricingPolicy(process.env);

  try {
    const [usdtCnyRate, countriesMap, quotes, upstreamBalance] = await Promise.all([
      resolveUsdtCnyRate(),
      getCachedFivesimCountries({ timeoutMs: 6000 }),
      getCachedFivesimProductPrices({
        product,
        country: country || undefined,
        force: forceRefresh,
        timeoutMs: 8000,
      }),
      autoPurchaseReady
        ? getCachedFivesimBalance({ force: forceRefresh, timeoutMs: 3500 })
        : Promise.resolve(null),
    ]);

    const upstreamBalanceKnown = upstreamBalance !== null;
    const upstreamBalanceOk = !upstreamBalanceKnown || upstreamBalance >= 0.05;

    const offers = sortTempPhoneCatalogOffers(
      quotes
        .filter((q) => (!inStockOnly ? true : q.count > 0))
        .map((q) => {
          const pricing = computeFivesimRetailPrice({
            upstreamCostUsd: q.cost,
            usdtCnyRate,
            ...pricingPolicy,
          });
          const countryMeta = countriesMap.get(q.country);
          const affordable = !upstreamBalanceKnown || upstreamBalance + 1e-6 >= q.cost;
          return {
            country: q.country,
            countryLabel: getFivesimCountryLabel(q.country, countryMeta?.textEn ?? q.country),
            countryEn: countryMeta?.textEn ?? q.country,
            iso: countryMeta?.iso ?? "",
            prefix: countryMeta?.prefix ?? "",
            operator: q.operator,
            product: q.product,
            productLabel: getFivesimProductLabel(q.product),
            stock: affordable ? q.count : 0,
            rate: q.rate,
            sellPriceCny: pricing.sellPriceCny,
          };
        })
        .filter((o) => (!inStockOnly ? true : o.stock > 0))
    );

    return NextResponse.json(
      {
        configured,
        autoPurchaseReady,
        upstreamBalanceOk,
        product,
        productLabel: getFivesimProductLabel(product),
        popularProducts: FIVESIM_POPULAR_PRODUCTS,
        totalOffers: offers.length,
        availableOffers: offers.filter((o) => o.stock > 0).length,
        updatedAt: new Date().toISOString(),
        offers: offers.slice(0, 300),
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err) {
    console.error("[TempPhone Catalog] failed", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      {
        error: "全球接码实时目录读取失败，请稍后重试",
        configured,
        autoPurchaseReady,
        popularProducts: FIVESIM_POPULAR_PRODUCTS,
        offers: [],
      },
      { status: 503 }
    );
  }
}
