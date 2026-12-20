"use client";

import type { PublicProductRow } from "@/lib/supabase/public-catalog";
import type { Product } from "@/lib/types";

// Public listing projection for a fast visual shell only. Never purchase authority.
const TTL = 120_000;
const entries = new Map<string, { product: PublicProductRow; savedAt: number }>();
const STORAGE_PREFIX = "jianlian_product_preview_";
const LAYOUT_HINT_PREFIX = "jianlian_checkout_layout_";

export type CheckoutLayoutHint = {
  hasSkus: boolean;
  skuCount: number | null;
  isShipping: boolean;
  hideProductSales: boolean;
};

const layoutHints = new Map<string, { hint: CheckoutLayoutHint; savedAt: number }>();

function safeLayoutSessionGet(key: string): { hint: CheckoutLayoutHint; savedAt: number } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(LAYOUT_HINT_PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function safeLayoutSessionSet(key: string, data: { hint: CheckoutLayoutHint; savedAt: number }) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(LAYOUT_HINT_PREFIX + key, JSON.stringify(data));
  } catch {
    /* Safe fallback if quota exceeded */
  }
}

function isGiftCardLikeRow(row: PublicProductRow | null | undefined): boolean {
  if (!row) return false;
  const meta = (row.metadata as Record<string, unknown> | null) ?? null;
  const categorySlug = String(meta?.categorySlug ?? "").trim().toLowerCase();
  const categoryId = String(row.category_id ?? meta?.categoryId ?? "").trim();
  if (categoryId === "94319387-0291-4e58-b9fd-e25fbdfbfaf1" || categorySlug === "balance") {
    return true;
  }
  return /礼品卡|充值卡|话费充值|sim\s*卡服务|gift-?card|recharge-?card|itunes/i.test(
    `${String(meta?.categoryLabel ?? "")} ${categorySlug} ${row.name ?? ""} ${row.slug ?? ""}`
  );
}

export function rememberCheckoutLayoutHint(
  keys: Array<string | null | undefined>,
  hint: CheckoutLayoutHint,
  now = Date.now()
) {
  const entry = { hint, savedAt: now };
  for (const rawKey of keys) {
    const key = String(rawKey ?? "").trim();
    if (!key) continue;
    layoutHints.delete(key);
    layoutHints.set(key, entry);
    safeLayoutSessionSet(key, entry);
  }
  while (layoutHints.size > 120) layoutHints.delete(layoutHints.keys().next().value!);
}

export function peekCheckoutLayoutHint(id: string | null | undefined, now = Date.now()): CheckoutLayoutHint | null {
  const key = String(id ?? "").trim();
  if (!key) return null;
  const mem = layoutHints.get(key);
  if (mem && now - mem.savedAt < TTL * 10) {
    return mem.hint;
  }
  const stored = safeLayoutSessionGet(key);
  if (stored && now - stored.savedAt < TTL * 10) {
    layoutHints.set(key, stored);
    return stored.hint;
  }
  return null;
}

export function inferCheckoutLayoutHint(
  id: string | null | undefined,
  fallbackRow?: PublicProductRow | null
): CheckoutLayoutHint {
  const cached = peekCheckoutLayoutHint(id);
  const previewRow = fallbackRow ?? (id ? peekPublicProductPreviewFromStorage(id) : null);

  if (cached) {
    return cached;
  }
  if (previewRow) {
    const deliveryRaw = String(previewRow.delivery_type ?? "").trim().toLowerCase();
    const meta = (previewRow.metadata as Record<string, unknown> | null) ?? null;
    const rawSkuCount = Number(meta?.skuCount ?? NaN);
    const knownSkuCount = Number.isFinite(rawSkuCount) && rawSkuCount >= 0 ? Math.floor(rawSkuCount) : null;
    return {
      hasSkus: Boolean(previewRow.has_skus),
      skuCount: previewRow.has_skus ? knownSkuCount : 0,
      isShipping: deliveryRaw === "shipping" || deliveryRaw === "physical" || deliveryRaw === "logistics",
      hideProductSales: isGiftCardLikeRow(previewRow),
    };
  }
  return {
    hasSkus: false,
    skuCount: null,
    isShipping: false,
    hideProductSales: false,
  };
}

function safeSessionGet(key: string): { product: PublicProductRow; savedAt: number } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function safeSessionSet(key: string, data: { product: PublicProductRow; savedAt: number }) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(data));
  } catch {
    /* Safe fallback if quota exceeded */
  }
}

export function rememberPublicProductPreview(row: PublicProductRow, now = Date.now()) {
  const product: PublicProductRow = {
    id: row.id,
    slug: row.slug,
    category_id: row.category_id,
    name: row.name,
    short_description: row.short_description,
    description: null,
    image_url: row.image_url,
    price: row.price,
    original_price: row.original_price,
    stock: row.stock,
    has_skus: row.has_skus,
    delivery_type: row.delivery_type,
    status: row.status,
    sort_order: row.sort_order,
    sales_count: row.sales_count ?? null,
    metadata: row.metadata ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };

  const entry = { product, savedAt: now };

  for (const key of [row.id, row.slug].filter(Boolean) as string[]) {
    entries.delete(key);
    entries.set(key, entry);
    safeSessionSet(key, entry);
  }
  while (entries.size > 80) entries.delete(entries.keys().next().value!);
}

export function peekPublicProductPreview(id: string, now = Date.now()): PublicProductRow | null {
  if (!id) return null;
  const entry = entries.get(id);
  if (entry && now - entry.savedAt < TTL) {
    return entry.product;
  }
  if (entry) entries.delete(id);
  return null;
}

export function peekPublicProductPreviewFromStorage(id: string, now = Date.now()): PublicProductRow | null {
  const inMemory = peekPublicProductPreview(id, now);
  if (inMemory) return inMemory;
  const stored = safeSessionGet(id);
  if (stored && now - stored.savedAt < TTL) {
    entries.set(id, stored);
    return stored.product;
  }
  return null;
}

export function rememberProductCardPreview(product: Product, now = Date.now()) {
  const deliveryType =
    product.productType === "physical"
      ? "shipping"
      : product.deliveryMethod === "hybrid"
        ? "manual"
        : "automatic";
  rememberPublicProductPreview(
    {
      id: product.id,
      slug: product.slug || product.id,
      category_id:
        typeof product.metadata?.categoryId === "string" && product.metadata.categoryId.trim()
          ? product.metadata.categoryId.trim()
          : null,
      name: product.name,
      short_description: product.description || null,
      description: product.detail || product.description || null,
      image_url: product.imageUrl ?? null,
      price: Number(product.price ?? 0),
      original_price: product.originalPrice ?? null,
      stock: Number(product.stock ?? 0),
      has_skus: Boolean(product.metadata?.hasSkus),
      delivery_type: deliveryType,
      status: product.listingStatus === "active" ? "active" : "sold_out",
      sort_order: Number(product.sortOrder ?? 0),
      sales_count: Number(product.metadata?.salesCount ?? 0) || null,
      metadata: {
        ...((product.metadata as Record<string, unknown> | null) ?? {}),
        ...(product.categoryLabel ? { categoryLabel: product.categoryLabel } : {}),
        ...(product.category ? { category: product.category } : {}),
      },
      created_at: product.createdAt ?? null,
      updated_at: product.updatedAt ?? null,
    },
    now
  );
}

export function clearPublicProductPreviews() {
  entries.clear();
  if (typeof window !== "undefined") {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const k = window.sessionStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) keysToRemove.push(k);
      }
      keysToRemove.forEach((k) => window.sessionStorage.removeItem(k));
    } catch {
      /* Safe ignore */
    }
  }
}
