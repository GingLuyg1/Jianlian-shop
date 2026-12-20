"use client";

import { getChildCategories, searchPublicCatalogProducts, type CatalogProductQuery, type CatalogProductResult, type PublicCategory } from "@/lib/supabase/public-catalog";
import {
  findVisibleStorefrontPrimaryCategory,
  parseDynamicCategorySlugFromHref,
} from "@/lib/catalog/visible-storefront-category-routes";
import { buildPublicProductCountKey, rememberPublicProductCount } from "@/lib/catalog/public-product-count-cache";
import { rememberPublicProductPreview, clearPublicProductPreviews } from "@/lib/catalog/public-product-preview";
import { resolveProductImageSrc } from "@/components/products/product-ui";

const preloadedImageUrls = new Set<string>();
function preloadProductImages(
  products: Array<{
    id?: string | null;
    slug?: string | null;
    name?: string | null;
    image_url?: string | null;
    category_path?: string | null;
  }> | undefined
) {
  if (typeof window === "undefined" || !Array.isArray(products) || products.length === 0) return;
  for (const product of products) {
    const raw = product.image_url?.trim();
    const src = resolveProductImageSrc(raw, product);
    if (!src || preloadedImageUrls.has(src)) continue;
    preloadedImageUrls.add(src);
    const img = new window.Image();
    img.decoding = "async";
    img.src = src;
  }
}

// Public listing data only. Neither prices nor stock in this cache authorize a purchase.
// Paint cached rows for up to 30 minutes and revalidate on access after 15 seconds.
const PRODUCT_FRESH_TTL_MS = 15_000;
const STALE_MAX_AGE_MS = 1_800_000;
const MAX_ENTRIES = 120;
type PageEntry = { result?: CatalogProductResult; promise?: Promise<CatalogProductResult>; savedAt: number };
const entries = new Map<string, PageEntry>();
let backgroundInFlight = 0;
const categoryToRoute = new Map([
  ["/products/sim-cards", "sim-cards"],
  ["/products/gift-cards", "gift-cards"],
  ["/products/digital-accounts", "digital-accounts"],
  ["/products/ai-membership", "ai-membership"],
]);

export function publicProductQueryKey(query: CatalogProductQuery) {
  return JSON.stringify([
    query.primaryCategoryId ?? "", query.secondaryCategoryId ?? "", query.subcategory?.trim() ?? "",
    query.sort ?? "recommended", Boolean(query.inStockOnly),
    query.keyword?.trim() ?? "", query.page ?? 1, query.pageSize ?? 20, query.excludeId ?? "",
  ]);
}

function cacheState(entry: PageEntry | undefined, now = Date.now()) {
  if (!entry?.result) return "missing";
  const age = now - entry.savedAt;
  if (age < PRODUCT_FRESH_TTL_MS) return "fresh";
  return age < STALE_MAX_AGE_MS ? "stale" : "expired";
}

export function peekPublicProductPage(query: CatalogProductQuery, now = Date.now()) {
  const entry = entries.get(publicProductQueryKey(query));
  const state = cacheState(entry, now);
  return state === "fresh" || state === "stale" ? entry?.result : undefined;
}

function refreshPublicProductPage(
  query: CatalogProductQuery,
  key: string,
  entry: PageEntry = { savedAt: 0 },
  options: { signal?: AbortSignal } = {}
) {
  // When an abortable live-search request is issued, run it with its own AbortSignal
  // so stale keystrokes cancel cleanly without aborting shared background prefetches.
  if (options.signal) {
    const abortablePromise = searchPublicCatalogProducts(query, { signal: options.signal }).then((result) => {
      result.products.forEach((product) => rememberPublicProductPreview(product));
      preloadProductImages(result.products);
      const nextEntry: PageEntry = { result, savedAt: Date.now() };
      entries.delete(key);
      entries.set(key, nextEntry);
      while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);
      return result;
    });
    return abortablePromise;
  }

  if (entry.promise) return entry.promise;
  const promise = searchPublicCatalogProducts(query).then((result) => {
    if (entries.get(key) === entry) {
      result.products.forEach((product) => rememberPublicProductPreview(product));
      preloadProductImages(result.products);
      entry.result = result;
      entry.savedAt = Date.now();
      entry.promise = undefined;
      entries.delete(key);
      entries.set(key, entry);
      while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);
    }
    return result;
  }).catch((error: unknown) => {
    if (entries.get(key) === entry) {
      entry.promise = undefined;
      const state = cacheState(entry);
      if (state === "expired" || state === "missing") entries.delete(key);
    }
    throw error;
  });
  entry.promise = promise;
  entries.set(key, entry);
  return promise;
}

export function getPublicProductPage(
  query: CatalogProductQuery,
  force = false,
  options: { signal?: AbortSignal } = {}
): Promise<CatalogProductResult> {
  const key = publicProductQueryKey(query);
  const entry = entries.get(key);
  const state = cacheState(entry);
  if (!force && state === "fresh" && entry?.result) {
    // Refresh LRU recency on hit
    entries.delete(key);
    entries.set(key, entry);
    return Promise.resolve(entry.result);
  }

  const request = refreshPublicProductPage(query, key, entry, options);
  if (force || state !== "stale" || !entry) return request;

  return request.catch((error: unknown) => {
    if ((error as { name?: string })?.name === "AbortError") throw error;
    if (entries.get(key) === entry && cacheState(entry) === "stale" && entry.result) return entry.result;
    throw error;
  });
}

export function clearPublicProductPages() {
  entries.clear();
  clearPublicProductPreviews();
}

export function forgetPublicProductPage(query: CatalogProductQuery) {
  entries.delete(publicProductQueryKey(query));
}

function mayBackgroundPrefetch() {
  if (typeof document === "undefined" || document.visibilityState !== "visible") return false;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !connection?.saveData && !["slow-2g", "2g"].includes(connection?.effectiveType ?? "");
}

/** Secondary intent shares the existing public page cache and global budget. */
export async function prefetchPublicProductPage(query: CatalogProductQuery) {
  if (!mayBackgroundPrefetch() || backgroundInFlight >= 2) return false;
  const key = publicProductQueryKey(query);
  const entry = entries.get(key);
  if (cacheState(entry) === "fresh") return true;
  if (entry?.promise) return false;
  backgroundInFlight += 1;
  try { await refreshPublicProductPage(query, key, entry); return true; }
  catch { return false; }
  finally { backgroundInFlight -= 1; }
}

function resolveDefaultRouteTarget(href: string, rows: PublicCategory[]) {
  const [rawPath, rawQuery = ""] = String(href ?? "").split("#")[0].split("?");
  const cleanHref = rawPath || "";
  const dynamicSlug = parseDynamicCategorySlugFromHref(cleanHref);
  const productCategory = categoryToRoute.get(cleanHref) ?? (dynamicSlug ? `category/${dynamicSlug}` : undefined);
  if (!productCategory) return null;
  const primary = findVisibleStorefrontPrimaryCategory(cleanHref, rows);
  if (!primary) return null;
  const children = getChildCategories(rows, primary.id);
  const params = new URLSearchParams(rawQuery);
  const queryKey = cleanHref === "/products/sim-cards" || cleanHref === "/products/sms-code" ? "country" : "category";
  const requestedSlug = (params.get(queryKey) ?? params.get("category") ?? params.get("country") ?? "").trim().toLowerCase();
  const matchedChild = requestedSlug
    ? children.find(
        (child) =>
          child.slug.trim().toLowerCase() === requestedSlug ||
          child.id === requestedSlug ||
          child.name.trim().toLowerCase() === requestedSlug
      )
    : undefined;
  const targetChild = matchedChild ?? children[0];
  const selected = targetChild ?? primary;
  const query: CatalogProductQuery = {
    primaryCategoryId: primary.id,
    secondaryCategoryId: targetChild?.id ?? "",
    keyword: "",
    page: 1,
    pageSize: 500,
  };
  return { cleanHref, productCategory, selected, query };
}

export function peekDefaultPublicProductPage(href: string, rows: PublicCategory[] | null | undefined) {
  if (!rows) return undefined;
  const target = resolveDefaultRouteTarget(href, rows);
  if (!target) return undefined;
  return peekPublicProductPage(target.query);
}

export function prefetchDefaultPublicProductPage(href: string, rows: PublicCategory[], background = false) {
  const target = resolveDefaultRouteTarget(href, rows);
  if (!target || (background && (!mayBackgroundPrefetch() || backgroundInFlight >= 2))) return Promise.resolve(false);
  const { cleanHref, productCategory, selected, query } = target;
  const key = publicProductQueryKey(query);
  const entry = entries.get(key);
  if (background) backgroundInFlight += 1;
  const request = cacheState(entry) === "fresh" && entry?.result
    ? Promise.resolve(entry.result)
    : refreshPublicProductPage(query, key, entry);
  const requestedEntry = entries.get(key);
  return request.then((result) => {
    if (entries.get(key) !== requestedEntry) return false;
    // Count hints use the exact same filters and route identity as the page.
    rememberPublicProductCount(
      buildPublicProductCountKey(productCategory, selected.id, "", "", 1, 500),
      cleanHref,
      selected.id,
      result.products.length
    );
    return true;
  }).catch(() => false).finally(() => { if (background) backgroundInFlight -= 1; });
}
