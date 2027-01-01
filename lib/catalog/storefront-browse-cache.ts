"use client";

import type { Product } from "@/lib/types";

export type StorefrontBrowseSubcategoryItem = {
  name: string;
  slug: string;
  sort_order: number;
};

export type StorefrontBrowseCacheEntry = {
  products: Product[];
  total: number;
  loadedPage: number;
  totalPages: number;
  scrollTop: number;
  availableSubcategories: StorefrontBrowseSubcategoryItem[];
  savedAt: number;
};

const MAX_BROWSE_CACHE_ENTRIES = 120;
const BROWSE_CACHE_TTL_MS = 1_800_000; // 30 minutes

const browseCache = new Map<string, StorefrontBrowseCacheEntry>();

export function buildStorefrontBrowseCacheKey(parts: {
  routeBasePath: string;
  categoryId: string;
  subcategory: string;
  keyword: string;
  inStockOnly: boolean;
  sortMode: string;
}): string {
  return JSON.stringify([
    parts.routeBasePath || "",
    parts.categoryId || "",
    (parts.subcategory || "").trim().toLowerCase(),
    (parts.keyword || "").trim().toLowerCase(),
    Boolean(parts.inStockOnly),
    parts.sortMode || "recommended",
  ]);
}

export function getStorefrontBrowseCache(
  key: string,
  now = Date.now()
): StorefrontBrowseCacheEntry | undefined {
  const entry = browseCache.get(key);
  if (!entry) return undefined;
  if (now - entry.savedAt > BROWSE_CACHE_TTL_MS) {
    browseCache.delete(key);
    return undefined;
  }
  // Refresh LRU order on read
  browseCache.delete(key);
  browseCache.set(key, entry);
  return entry;
}

export function setStorefrontBrowseCache(
  key: string,
  entry: Omit<StorefrontBrowseCacheEntry, "savedAt"> & { savedAt?: number }
): void {
  const stored: StorefrontBrowseCacheEntry = {
    ...entry,
    savedAt: entry.savedAt ?? Date.now(),
  };
  browseCache.delete(key);
  browseCache.set(key, stored);
  while (browseCache.size > MAX_BROWSE_CACHE_ENTRIES) {
    const oldest = browseCache.keys().next().value;
    if (oldest !== undefined) browseCache.delete(oldest);
    else break;
  }
}

export function updateStorefrontBrowseScrollTop(key: string, scrollTop: number): void {
  const entry = browseCache.get(key);
  if (!entry) return;
  entry.scrollTop = Math.max(0, Number.isFinite(scrollTop) ? scrollTop : 0);
}

export function clearStorefrontBrowseCache(): void {
  browseCache.clear();
}
