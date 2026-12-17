import { invalidateServerCache } from "@/lib/cache/server-memory-cache";

// Egress guard: invalidateDashboardSummaryCache() still clears it on relevant admin mutations.
const CACHE_TTL_MS = 120_000;

let summaryCache: { expiresAt: number; payload: unknown } | null = null;

export function getDashboardSummaryCache<T>(): T | null {
  if (summaryCache && summaryCache.expiresAt > Date.now()) {
    return summaryCache.payload as T;
  }
  return null;
}

export function setDashboardSummaryCache(payload: unknown): void {
  summaryCache = {
    expiresAt: Date.now() + CACHE_TTL_MS,
    payload,
  };
}

/**
 * Clears ONLY the fast dashboard summary cache ("dashboard" namespace).
 * Intentionally does NOT invalidate "dashboard_series" so ordinary ticket / order
 * mutations do not punch through the heavy 5-minute dashboard series cache.
 */
export function invalidateDashboardSummaryCache(): void {
  summaryCache = null;
  invalidateServerCache("dashboard");
}

/**
 * Explicitly clears both fast summary and heavy series / finance summary caches.
 * Use only when a full dashboard cache reset is explicitly requested.
 */
export function invalidateDashboardAllCaches(): void {
  summaryCache = null;
  invalidateServerCache(["dashboard", "dashboard_series"]);
}
