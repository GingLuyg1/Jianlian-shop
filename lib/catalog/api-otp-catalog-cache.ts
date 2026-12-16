"use client";

export type CachedApiOtpCatalogItem = {
  code: string;
  name: string;
  category: string;
  badge: string;
  description: string;
  abbr: string;
  color: string;
  aliases: string[];
  sellPriceUsd: number;
  sellPriceCny: number;
  exchangeRate: number;
  stock: number;
  isHot: boolean;
  productId: string | null;
  skuId: string | null;
};

export type CachedApiOtpCatalogSnapshot = {
  source: "database" | "seed_preview";
  autoPurchaseReady: boolean;
  exchangeRate: number;
  totalCount: number;
  availableCount: number;
  upstreamBalanceOk?: boolean;
  updatedAt: string;
  items: CachedApiOtpCatalogItem[];
  fetchedAt: number;
};

const STORAGE_KEY = "jianlian_api_otp_catalog_cache_v1";
const SOFT_TTL_MS = 25_000;
const STORAGE_MAX_AGE_MS = 5 * 60 * 1000;

let memoryCache: CachedApiOtpCatalogSnapshot | null = null;
let inflight: Promise<CachedApiOtpCatalogSnapshot | null> | null = null;

function readStorageSnapshot(): CachedApiOtpCatalogSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedApiOtpCatalogSnapshot>;
    if (!parsed || !Array.isArray(parsed.items) || parsed.items.length === 0) return null;
    const fetchedAt = Number(parsed.fetchedAt ?? 0);
    if (!Number.isFinite(fetchedAt) || Date.now() - fetchedAt > STORAGE_MAX_AGE_MS) return null;
    return {
      source: parsed.source === "database" ? "database" : "seed_preview",
      autoPurchaseReady: Boolean(parsed.autoPurchaseReady),
      exchangeRate: Number(parsed.exchangeRate ?? 6.7),
      totalCount: Number(parsed.totalCount ?? parsed.items.length),
      availableCount: Number(
        parsed.availableCount ?? parsed.items.filter((i) => Number(i.stock ?? 0) > 0).length
      ),
      upstreamBalanceOk: parsed.upstreamBalanceOk !== false,
      updatedAt: String(parsed.updatedAt ?? new Date(fetchedAt).toISOString()),
      items: parsed.items,
      fetchedAt,
    };
  } catch {
    return null;
  }
}

function writeStorageSnapshot(snapshot: CachedApiOtpCatalogSnapshot) {
  if (typeof window === "undefined" || snapshot.items.length === 0) return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore quota errors
  }
}

// peek never touches sessionStorage so the first client render matches SSR
// and avoids React #418 hydration mismatches; storage is hydrated from effects only.
export function peekApiOtpCatalog(): CachedApiOtpCatalogSnapshot | null {
  if (memoryCache && memoryCache.items.length > 0) return memoryCache;
  return null;
}

export async function prefetchApiOtpCatalog(
  force = false
): Promise<CachedApiOtpCatalogSnapshot | null> {
  if (!memoryCache) {
    const restored = readStorageSnapshot();
    if (restored) {
      memoryCache = restored;
    }
  }
  const existing = peekApiOtpCatalog();
  if (!force && existing && Date.now() - existing.fetchedAt < SOFT_TTL_MS) {
    return existing;
  }
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      const res = await fetch("/api/api-otp/catalog", { cache: "no-store" });
      const payload = (await res.json().catch(() => null)) as {
        source?: "database" | "seed_preview";
        autoPurchaseReady?: boolean;
        exchangeRate?: number;
        totalCount?: number;
        availableCount?: number;
        upstreamBalanceOk?: boolean;
        updatedAt?: string;
        items?: CachedApiOtpCatalogItem[];
      } | null;

      if (!res.ok || !payload || !Array.isArray(payload.items)) {
        return existing;
      }

      const availableCount = Number.isFinite(Number(payload.availableCount))
        ? Number(payload.availableCount)
        : payload.items.filter((i) => Number(i.stock ?? 0) > 0).length;

      const next: CachedApiOtpCatalogSnapshot = {
        source: payload.source === "database" ? "database" : "seed_preview",
        autoPurchaseReady: Boolean(payload.autoPurchaseReady),
        exchangeRate: Number(payload.exchangeRate ?? 6.7),
        totalCount: Number(payload.totalCount ?? payload.items.length),
        availableCount,
        upstreamBalanceOk: payload.upstreamBalanceOk !== false,
        updatedAt: String(payload.updatedAt ?? new Date().toISOString()),
        items: payload.items,
        fetchedAt: Date.now(),
      };
      memoryCache = next;
      writeStorageSnapshot(next);
      return next;
    } catch {
      return existing;
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}
