import "server-only";

import { resolveStorefrontUsdtRate } from "@/lib/payments/storefront-usdt-rate";

export interface SupplierUsdRateResult {
  rate: number;
  source: string;
}

const DEFAULT_USD_CNY_RATE = 7.2;

/**
 * Resolve the active USD/CNY conversion rate for USD-denominated suppliers
 * (5mail, 5SIM, Bitrefill). Never falls back to a stale hardcoded 7.0 when
 * the daily Binance C2C / DB / env rate (CNY_USDT_FIXED_RATE=7.2) is available.
 */
export async function resolveSupplierUsdCnyRate(): Promise<SupplierUsdRateResult> {
  try {
    const resolved = await resolveStorefrontUsdtRate();
    if (Number.isFinite(resolved?.rate) && resolved.rate >= 5 && resolved.rate <= 12) {
      return {
        rate: Number(resolved.rate.toFixed(4)),
        source: String(resolved.source || "storefront_usdt_rate"),
      };
    }
  } catch {
    // Fall through to env rate
  }
  const envCandidates: Array<{ key: string; raw: string | undefined }> = [
    { key: "BITREFILL_USD_CNY_RATE", raw: process.env.BITREFILL_USD_CNY_RATE },
    { key: "CNY_USDT_FIXED_RATE", raw: process.env.CNY_USDT_FIXED_RATE },
  ];
  for (const candidate of envCandidates) {
    const parsed = Number(candidate.raw);
    if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 12) {
      return {
        rate: Number(parsed.toFixed(4)),
        source: candidate.key,
      };
    }
  }
  return {
    rate: DEFAULT_USD_CNY_RATE,
    source: "default_fallback",
  };
}
