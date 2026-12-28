export declare const FIVESIM_DEFAULT_USDT_CNY_RATE: number;
export declare const FIVESIM_DEFAULT_MARKUP_MULTIPLIER: number;
export declare const FIVESIM_DEFAULT_MIN_MARKUP_CNY: number;
export declare const FIVESIM_DEFAULT_MIN_SELL_PRICE_CNY: number;

export interface FivesimPricingPolicy {
  multiplier: number;
  minMarkupCny: number;
  minSellPriceCny: number;
}

export interface FivesimRetailPriceResult {
  upstreamCostUsd: number;
  usdtCnyRate: number;
  baseCostCny: number;
  sellPriceCny: number;
  markupCny: number;
  multiplier: number;
}

export interface FivesimPopularProduct {
  code: string;
  name: string;
  category: string;
  isHot: boolean;
  aliases: string[];
}

export declare function resolveFivesimPricingPolicy(
  env?: Record<string, string | undefined>
): FivesimPricingPolicy;

export declare function computeFivesimRetailPrice(input: {
  upstreamCostUsd: number | string;
  usdtCnyRate?: number;
  multiplier?: number;
  minMarkupCny?: number;
  minSellPriceCny?: number;
}): FivesimRetailPriceResult;

export declare const FIVESIM_POPULAR_PRODUCTS: ReadonlyArray<FivesimPopularProduct>;
export declare const FIVESIM_COUNTRY_LABELS: Record<
  string,
  { zh: string; iso: string; prefix: string }
>;
export declare function getFivesimCountryLabel(countryCode: string, fallbackEn?: string): string;
export declare function getFivesimProductLabel(productCode: string): string;
export declare function sortTempPhoneCatalogOffers<
  T extends { stock: number; rate: number | null; sellPriceCny: number }
>(offers: readonly T[]): T[];

export declare function computeFivesimMaxAllowedUpstreamUsd(input: {
  effectivePaidCny: number | string;
  exchangeRate?: number | string;
}): number;

export declare function evaluateFivesimLiveQuoteGuard(input: {
  quotes: ReadonlyArray<{ operator?: string; cost?: number | string; count?: number | string }>;
  operator?: string;
  maxAllowedUpstreamUsd: number | string;
}): {
  allowed: boolean;
  code: null | "FIVESIM_PROFIT_GUARD_BLOCKED" | "FIVESIM_COST_EXCEEDS_PAID_PRICE";
  liveCostUsd: number | null;
  reason?: string;
};
