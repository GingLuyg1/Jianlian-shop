import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DEFAULT_STOREFRONT_USDT_RATE,
  isValidUsdtCnyRate,
  normalizeUsdtCnyRate,
  type StorefrontUsdtRateMeta,
} from "@/lib/i18n/storefront-currency";
import {
  currentShanghaiDate,
  deriveOrderUsdtRateFromMarket,
  loadLatestRechargeDailyRate,
} from "@/lib/payments/recharge-rate-service";
import {
  ceilRateToTenth,
  fetchBinanceC2cUsdtCnyBuyRate,
} from "@/lib/providers/bitrefill/binance-c2c-rate.mjs";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

const CACHE_TTL_MS = 10 * 60 * 1000;
const LIVE_BINANCE_RETRY_COOLDOWN_MS = 10 * 60 * 1000;
const LIVE_BINANCE_TIMEOUT_MS = 2500;

let cachedRateEntry: {
  shanghaiDate: string;
  expiresAt: number;
  value: StorefrontUsdtRateMeta;
} | null = null;

let inflightRatePromise: Promise<StorefrontUsdtRateMeta> | null = null;
let liveBinanceCooldownUntil = 0;

function toShanghaiDateString(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return currentShanghaiDate(parsed);
}

function parseTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export function invalidateStorefrontUsdtRateCache() {
  cachedRateEntry = null;
  liveBinanceCooldownUntil = 0;
}

/**
 * Resolve the storefront's daily USD/USDT <-> CNY display rate linked to our backend
 * Binance C2C daily pricing pipeline.
 *
 * Priority:
 * 1. Backend daily Binance C2C synced rate in Supabase (`fivemail_services.exchange_rate`
 *    written by `/api/internal/fivemail/sync` via `fetchBinanceC2cUsdtCnyBuyRate`) when fresh for today.
 * 2. Live Binance C2C P2P merchant median buy rate rounded up to 0.1 (`fetchBinanceC2cUsdtCnyBuyRate`)
 *    with a short 2.5s timeout + failure cooldown so unreachable local networks never stall requests.
 * 3. Latest backend DB rate across `account_recharge_daily_rates` (`deriveOrderUsdtRateFromMarket`,
 *    matching live BEP20/TRC20 checkout rate) and `fivemail_services` / Bitrefill SKU metadata.
 * 4. Environment fallback (`BITREFILL_USD_CNY_RATE` / `CNY_USDT_FIXED_RATE`) -> default 7.0.
 */
export async function resolveStorefrontUsdtRate(options?: {
  service?: SupabaseClient | null;
  forceRefresh?: boolean;
}): Promise<StorefrontUsdtRateMeta> {
  const today = currentShanghaiDate();
  const now = Date.now();

  if (
    !options?.forceRefresh &&
    cachedRateEntry &&
    cachedRateEntry.shanghaiDate === today &&
    cachedRateEntry.expiresAt > now
  ) {
    return cachedRateEntry.value;
  }

  if (!options?.forceRefresh && inflightRatePromise) {
    return inflightRatePromise;
  }

  const run = (async (): Promise<StorefrontUsdtRateMeta> => {
    const service = options?.service ?? getSupabaseServiceRoleClient();

    let fivemailCandidate: { rate: number; date: string; updatedAt: string; ts: number } | null = null;
    let dailyRateCandidate: { rate: number; date: string; updatedAt: string | null; ts: number; source: string } | null = null;

    if (service) {
      const [fivemailRes, dailyRes] = await Promise.allSettled([
        service
          .from("fivemail_services")
          .select("exchange_rate,updated_at")
          .not("exchange_rate", "is", null)
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        loadLatestRechargeDailyRate(service, today),
      ]);

      if (fivemailRes.status === "fulfilled" && !fivemailRes.value.error && fivemailRes.value.data) {
        const row = fivemailRes.value.data as { exchange_rate?: number | string | null; updated_at?: string | null };
        const parsed = Number(row.exchange_rate);
        if (isValidUsdtCnyRate(parsed)) {
          const updatedAt = row.updated_at ? String(row.updated_at) : new Date().toISOString();
          const rowDate = toShanghaiDateString(updatedAt) ?? today;
          fivemailCandidate = {
            rate: normalizeUsdtCnyRate(parsed),
            date: rowDate,
            updatedAt,
            ts: parseTimestampMs(updatedAt),
          };
        }
      }

      if (dailyRes.status === "fulfilled" && dailyRes.value) {
        const row = dailyRes.value;
        const derived = deriveOrderUsdtRateFromMarket(row.market_rate);
        const parsed = Number(derived ?? "");
        if (isValidUsdtCnyRate(parsed)) {
          const updatedAt = row.effective_at || row.created_at || null;
          dailyRateCandidate = {
            rate: normalizeUsdtCnyRate(parsed),
            date: row.effective_date,
            updatedAt,
            ts: parseTimestampMs(updatedAt),
            source: `daily_order_rate:${row.effective_date}`,
          };
        }
      }
    }

    // 1. Fresh today's backend Binance C2C synced rate (written by backend daily sync)
    if (fivemailCandidate && fivemailCandidate.date === today) {
      return {
        rate: fivemailCandidate.rate,
        effectiveDate: fivemailCandidate.date,
        source: "binance_c2c_daily",
        updatedAt: fivemailCandidate.updatedAt,
      };
    }

    // 2. If today's Binance C2C sync hasn't landed yet, try live Binance C2C with short timeout
    if (Date.now() >= liveBinanceCooldownUntil) {
      try {
        const live = await fetchBinanceC2cUsdtCnyBuyRate({ timeoutMs: LIVE_BINANCE_TIMEOUT_MS });
        if (isValidUsdtCnyRate(live?.roundedRate)) {
          return {
            rate: normalizeUsdtCnyRate(live.roundedRate),
            effectiveDate: today,
            source: live.source || "binance_c2c_live",
            updatedAt: new Date().toISOString(),
          };
        }
      } catch {
        liveBinanceCooldownUntil = Date.now() + LIVE_BINANCE_RETRY_COOLDOWN_MS;
      }
    }

    // 3. Fallback to latest persisted backend rate (preferring today's daily order rate or freshest sync)
    if (dailyRateCandidate && dailyRateCandidate.date === today) {
      return {
        rate: dailyRateCandidate.rate,
        effectiveDate: dailyRateCandidate.date,
        source: dailyRateCandidate.source,
        updatedAt: dailyRateCandidate.updatedAt,
      };
    }

    if (fivemailCandidate && (!dailyRateCandidate || fivemailCandidate.ts >= dailyRateCandidate.ts)) {
      return {
        rate: fivemailCandidate.rate,
        effectiveDate: fivemailCandidate.date,
        source: "binance_c2c_cached",
        updatedAt: fivemailCandidate.updatedAt,
      };
    }

    if (dailyRateCandidate) {
      return {
        rate: dailyRateCandidate.rate,
        effectiveDate: dailyRateCandidate.date,
        source: dailyRateCandidate.source,
        updatedAt: dailyRateCandidate.updatedAt,
      };
    }

    // 4. Optional Bitrefill SKU metadata fallback when neither fivemail nor daily rates exist
    if (service) {
      try {
        const { data: skuRow } = await service
          .from("product_skus")
          .select("metadata,updated_at")
          .contains("metadata", { supplier: "bitrefill" })
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        const meta = (skuRow?.metadata ?? null) as Record<string, unknown> | null;
        const metaRate = Number(meta?.supplier_last_synced_rate ?? meta?.usd_cny_rate ?? "");
        if (isValidUsdtCnyRate(metaRate)) {
          const updatedAt = skuRow?.updated_at ? String(skuRow.updated_at) : null;
          return {
            rate: normalizeUsdtCnyRate(metaRate),
            effectiveDate: toShanghaiDateString(updatedAt) ?? today,
            source: "bitrefill_binance_c2c",
            updatedAt,
          };
        }
      } catch {
        // Fall through to env fallback
      }
    }

    const envRaw = Number(process.env.BITREFILL_USD_CNY_RATE ?? process.env.CNY_USDT_FIXED_RATE ?? "");
    const envCeiled = isValidUsdtCnyRate(envRaw) ? ceilRateToTenth(envRaw) : null;
    return {
      rate: normalizeUsdtCnyRate(envCeiled ?? DEFAULT_STOREFRONT_USDT_RATE),
      effectiveDate: today,
      source: envCeiled ? "env_fallback" : "default_fallback",
      updatedAt: null,
    };
  })();

  inflightRatePromise = run;
  try {
    const resolved = await run;
    cachedRateEntry = {
      shanghaiDate: today,
      expiresAt: Date.now() + CACHE_TTL_MS,
      value: resolved,
    };
    return resolved;
  } finally {
    if (inflightRatePromise === run) {
      inflightRatePromise = null;
    }
  }
}
