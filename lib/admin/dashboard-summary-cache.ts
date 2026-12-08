import { invalidateServerCache } from "@/lib/cache/server-memory-cache";

const CACHE_TTL_MS = 30_000;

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

export function invalidateDashboardSummaryCache(): void {
  summaryCache = null;
  invalidateServerCache("dashboard");
}
