import "server-only";

import { cache } from "react";
import type { Metadata } from "next";

import { createKeyedTtlCache, createSingletonTtlCache } from "@/lib/cache/server-memory-cache";
import { getSupabasePublicAnonClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { isPreorderDeliveryMode } from "@/lib/products/delivery-and-stock";
import {
  buildEnglishProductSeoDescription,
  translateSeoTextToEnglish,
} from "@/lib/seo-i18n";
import {
  convertCnyToUsd,
  DEFAULT_STOREFRONT_USDT_RATE,
  normalizeUsdtCnyRate,
} from "@/lib/i18n/storefront-currency";
import {
  isSvgOrDataSvgImageUrl,
  resolveSeoRasterImageForSvg,
  resolveStructuredDataProductImagePath,
} from "@/lib/seo-product-image.mjs";
import {
  pickCanonicalActiveReplacement,
  stripTrailingRandomSlugSuffix,
  type CanonicalReplacementCandidate,
} from "@/lib/seo-redirects.mjs";
import {
  buildEffectiveCategoryVisibility,
  filterEffectivelyVisibleCategories,
  filterEffectivelyVisibleProducts,
  isProductEffectivelyVisible,
} from "@/lib/catalog/effective-category-visibility.mjs";
import {
  getDbProductSlugCandidates,
  pickPreferredProductRowBySlugCandidates,
  toPublicMerchantSku,
  toPublicProductSlug,
} from "@/lib/products/public-slug.mjs";
import {
  isHiddenCatalogCarrierProduct,
  isHiddenCatalogCarrierSlug,
} from "@/lib/seo/hidden-carrier-guard.mjs";

export { isHiddenCatalogCarrierProduct, isHiddenCatalogCarrierSlug };

export const SITE_URL = "https://www.jianlian.shop";
export const SITE_NAME = "Jianlian Shop";
export const SITE_DESCRIPTION =
  "Jianlian Shop 海外数字商品与跨境服务平台，提供 Apple Gift Card、Google Play 礼品卡、Steam 充值卡、ChatGPT/Claude/Gemini AI 会员、国际 SIM 卡与海外话费 PIN、多地区 Apple ID，7×24h 自动发货并附中文指引。";
export const SITE_DESCRIPTION_EN =
  "Shop Apple, Google Play & Steam gift cards, ChatGPT/Claude/Gemini AI plans, international SIM cards & top-up PINs, and Apple IDs with 24/7 auto-delivery.";
export const DEFAULT_OG_IMAGE = "/assets/og-cover-v2.png";
export const DEFAULT_OG_IMAGE_EN = "/assets/og-cover-en-v2.png";
const LEGACY_DEFAULT_OG_IMAGE = "/assets/og-cover.png";

function resolveDefaultOgImage(locale: SeoLocale = "zh-CN") {
  return locale === "en" ? DEFAULT_OG_IMAGE_EN : DEFAULT_OG_IMAGE;
}

function isSvgImageUrl(value: string) {
  return isSvgOrDataSvgImageUrl(value);
}

export function resolveStructuredDataProductImage(
  imageUrl: string | null | undefined,
  product?: { slug?: string | null; name?: string | null; categoryPath?: string | null },
  locale: SeoLocale = "zh-CN",
  categoryPath = ""
): string {
  const resolvedPath = resolveStructuredDataProductImagePath(
    imageUrl,
    product,
    locale,
    categoryPath
  );
  return absoluteUrl(resolvedPath);
}

export type SeoLocale = "zh-CN" | "en";

export type SeoProductSku = {
  id: string;
  product_id: string;
  sku_code: string | null;
  sku_title: string | null;
  price: number;
  original_price: number | null;
  stock: number;
  status: string;
  delivery_type: string | null;
  image_url: string | null;
  sort_order: number;
};

export type SeoProduct = {
  id: string;
  name: string;
  slug: string;
  short_description: string | null;
  description: string | null;
  image_url: string | null;
  price: number;
  original_price: number | null;
  stock: number;
  has_skus?: boolean | null;
  delivery_type?: string | null;
  metadata?: Record<string, unknown> | null;
  status: string;
  updated_at: string | null;
  category_id: string | null;
  effective_stock?: number;
  is_preorder?: boolean;
  initial_skus?: SeoProductSku[];
};

export type SeoCategory = {
  id: string;
  parent_id: string | null;
  level: number;
  name: string;
  slug: string;
  description: string | null;
  is_active: boolean | null;
  updated_at: string | null;
};

export function absoluteUrl(pathOrUrl: string | null | undefined) {
  const value = pathOrUrl?.trim();
  if (!value) return `${SITE_URL}${DEFAULT_OG_IMAGE}`;
  if (/^https?:\/\//i.test(value)) return value;
  return `${SITE_URL}${value.startsWith("/") ? value : `/${value}`}`;
}

export function buildPageMetadata(input: {
  title: string;
  description?: string | null;
  path?: string;
  image?: string | null;
  noIndex?: boolean;
  locale?: SeoLocale;
  alternatePaths?: { zhPath: string; enPath: string };
}): Metadata {
  const locale: SeoLocale = input.locale === "en" ? "en" : "zh-CN";
  const fallbackDesc = locale === "en" ? SITE_DESCRIPTION_EN : SITE_DESCRIPTION;
  const rawDescription = (input.description?.trim() || fallbackDesc)
    .replace(/\s+/g, " ")
    .slice(0, 160);
  const url = input.path === "./" ? "./" : absoluteUrl(input.path || "/");
  const defaultOgForLocale = resolveDefaultOgImage(locale);
  const trimmedImage = input.image?.trim() || "";
  const resolvedImagePath =
    !trimmedImage ||
    trimmedImage === DEFAULT_OG_IMAGE ||
    trimmedImage === DEFAULT_OG_IMAGE_EN ||
    trimmedImage === LEGACY_DEFAULT_OG_IMAGE
      ? defaultOgForLocale
      : trimmedImage === "/assets/jianlian-brand-logo.png"
        ? "/assets/jianlian-brand-logo-v2.png"
        : isSvgImageUrl(trimmedImage)
          ? resolveSeoRasterImageForSvg(trimmedImage) ?? defaultOgForLocale
          : /^data:/i.test(trimmedImage)
            ? defaultOgForLocale
            : trimmedImage;
  const isDefaultOg =
    resolvedImagePath === DEFAULT_OG_IMAGE || resolvedImagePath === DEFAULT_OG_IMAGE_EN;
  const image = absoluteUrl(resolvedImagePath);
  const formattedTitle =
    input.title.includes(SITE_NAME) ? input.title : `${input.title} | ${SITE_NAME}`;

  const languages = input.alternatePaths
    ? {
        "zh-CN": absoluteUrl(input.alternatePaths.zhPath),
        en: absoluteUrl(input.alternatePaths.enPath),
        "x-default": absoluteUrl(input.alternatePaths.zhPath),
      }
    : undefined;

  return {
    metadataBase: new URL(SITE_URL),
    title: { absolute: formattedTitle },
    description: rawDescription,
    alternates: languages ? { canonical: url, languages } : { canonical: url },
    robots: input.noIndex
      ? { index: false, follow: false, nocache: true }
      : { index: true, follow: true },
    openGraph: {
      type: "website",
      locale: locale === "en" ? "en_US" : "zh_CN",
      alternateLocale: locale === "en" ? ["zh_CN"] : ["en_US"],
      title: formattedTitle,
      description: rawDescription,
      url: url === "./" ? SITE_URL : url,
      siteName: SITE_NAME,
      images: [
        isDefaultOg
          ? { url: image, width: 1200, height: 630, alt: formattedTitle }
          : { url: image, alt: formattedTitle },
      ],
    },
    twitter: {
      card: isDefaultOg ? "summary_large_image" : "summary",
      title: formattedTitle,
      description: rawDescription,
      images: [image],
    },
  };
}

const seoProductMemoryCache = createKeyedTtlCache<SeoProduct | null>({
  ttlMs: 120_000,
  staleWhileRevalidateMs: 600_000,
  maxEntries: 600,
  namespaces: ["catalog", "seo"],
});

const seoCategoriesMemoryCache = createSingletonTtlCache<SeoCategory[]>({
  ttlMs: 300_000,
  staleWhileRevalidateMs: 600_000,
  namespaces: ["catalog", "seo"],
});

const seoSitemapProductsMemoryCache = createSingletonTtlCache<SeoProductSitemapEntry[]>({
  ttlMs: 600_000,
  namespaces: ["catalog", "seo"],
});

const seoCanonicalReplacementCache = createKeyedTtlCache<{ id: string; slug: string } | null>({
  ttlMs: 600_000,
  maxEntries: 300,
  namespaces: ["catalog", "seo"],
});

function isMetadataColumnOrPrivilegeError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; message?: unknown; details?: unknown };
  const code = String(record.code ?? "").trim();
  const message = `${String(record.message ?? "")} ${String(record.details ?? "")}`.toLowerCase();
  if (code === "42703" || code === "PGRST204" || code === "42501") {
    return true;
  }
  return message.includes("metadata") || message.includes("permission denied");
}

const SEO_PRODUCT_SELECT_WITH_METADATA =
  "id,name,slug,short_description,description,image_url,price,original_price,stock,has_skus,delivery_type,metadata,status,updated_at,category_id";
const SEO_PRODUCT_SELECT_PUBLIC =
  "id,name,slug,short_description,description,image_url,price,original_price,stock,has_skus,delivery_type,status,updated_at,category_id";
const SEO_SKU_SELECT_WITH_METADATA =
  "id,product_id,sku_code,sku_title,price,original_price,stock,status,delivery_type,image_url,sort_order,metadata";
const SEO_SKU_SELECT_PUBLIC =
  "id,product_id,sku_code,sku_title,price,original_price,stock,status,delivery_type,image_url,sort_order";

export const getSeoProduct = cache(async function getSeoProductImpl(identifier: string): Promise<SeoProduct | null> {
  if (!hasSupabaseServerConfig()) return null;
  let cleanId = identifier;
  try {
    cleanId = decodeURIComponent(identifier);
  } catch {
    cleanId = identifier;
  }
  const cacheKey = cleanId.trim().toLowerCase();
  if (!cacheKey) return null;

  return seoProductMemoryCache.getOrLoad(cacheKey, async () => {
    const serviceRoleClient = getSupabaseServiceRoleClient();
    const hasServiceRole = Boolean(serviceRoleClient);
    const supabase = serviceRoleClient ?? getSupabasePublicAnonClient();
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        cleanId
      );
    const slugCandidates = isUuid ? [] : getDbProductSlugCandidates(cleanId);
    let data: unknown = null;
    let lastError: unknown = null;
    let selectCols = hasServiceRole ? SEO_PRODUCT_SELECT_WITH_METADATA : SEO_PRODUCT_SELECT_PUBLIC;
    for (let attempt = 0; attempt < 2; attempt++) {
      const baseQuery = supabase.from("products").select(selectCols);
      if (isUuid) {
        const res = await baseQuery.eq("id", cleanId).limit(1).maybeSingle();
        if (!res.error) {
          data = res.data;
          lastError = null;
          break;
        }
        lastError = res.error;
      } else {
        const res =
          slugCandidates.length > 1
            ? await baseQuery.in("slug", slugCandidates).limit(slugCandidates.length)
            : await baseQuery.eq("slug", slugCandidates[0] ?? cleanId).limit(1);
        if (!res.error) {
          const rows = Array.isArray(res.data) ? (res.data as Array<{ slug?: string | null }>) : [];
          data = pickPreferredProductRowBySlugCandidates(rows, slugCandidates);
          lastError = null;
          break;
        }
        lastError = res.error;
      }
      if (selectCols === SEO_PRODUCT_SELECT_WITH_METADATA && isMetadataColumnOrPrivilegeError(lastError)) {
        selectCols = SEO_PRODUCT_SELECT_PUBLIC;
        continue;
      }
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }
    // Never cache transient database failures as `null` (which would falsely 404 active products).
    if (lastError) throw lastError;
    if (!data) return null;

    const product = data as SeoProduct;
    const isHiddenCarrier = isHiddenCatalogCarrierProduct(product);
    const loadSkus = async () => {
      if (!product.has_skus) return { data: null, error: null };
      const initialSelect = hasServiceRole ? SEO_SKU_SELECT_WITH_METADATA : SEO_SKU_SELECT_PUBLIC;
      const first = await supabase
        .from("product_skus")
        .select(initialSelect)
        .eq("product_id", product.id)
        .in("status", ["active", "sold_out"])
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });
      if (
        first.error &&
        initialSelect === SEO_SKU_SELECT_WITH_METADATA &&
        isMetadataColumnOrPrivilegeError(first.error)
      ) {
        return supabase
          .from("product_skus")
          .select(SEO_SKU_SELECT_PUBLIC)
          .eq("product_id", product.id)
          .in("status", ["active", "sold_out"])
          .order("sort_order", { ascending: true })
          .order("created_at", { ascending: true });
      }
      return first;
    };
    const [categories, skuResult] = await Promise.all([
      isHiddenCarrier ? listSeoCategories().catch(() => []) : listSeoCategories(),
      loadSkus(),
    ]);

    if (!isHiddenCarrier) {
      const categoryVisibility = buildEffectiveCategoryVisibility(categories);
      if (!isProductEffectivelyVisible(product, categoryVisibility, ["active", "sold_out"])) {
        return null;
      }
    }

    let effectiveStock = Number(product.stock ?? 0);
    let isPreorder = isPreorderDeliveryMode(product.delivery_type, product.metadata);
    let initialSkus: SeoProductSku[] = [];
    if (product.has_skus && Array.isArray(skuResult.data) && skuResult.data.length > 0) {
      const visibleSkus = skuResult.data as Array<{
        id?: string;
        product_id?: string;
        sku_code?: string | null;
        sku_title?: string | null;
        price?: number | string | null;
        original_price?: number | string | null;
        stock?: number | string | null;
        status?: string | null;
        delivery_type?: string | null;
        image_url?: string | null;
        sort_order?: number | string | null;
        metadata?: unknown;
      }>;
      initialSkus = visibleSkus
        .filter((row) => Boolean(row.id))
        .map((row) => ({
          id: String(row.id),
          product_id: String(row.product_id || product.id),
          sku_code: row.sku_code ? String(row.sku_code) : null,
          sku_title: row.sku_title ? String(row.sku_title) : null,
          price: Number.isFinite(Number(row.price)) ? Number(row.price) : Number(product.price ?? 0),
          original_price:
            row.original_price === null || row.original_price === undefined || !Number.isFinite(Number(row.original_price))
              ? null
              : Number(row.original_price),
          stock: Number.isFinite(Number(row.stock)) ? Math.max(0, Math.trunc(Number(row.stock))) : 0,
          status: row.status ? String(row.status) : "draft",
          delivery_type: row.delivery_type ? String(row.delivery_type) : null,
          image_url: row.image_url ? String(row.image_url) : null,
          sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0,
        }));
      const activeSkus = visibleSkus.filter((row) => row.status === "active");
      effectiveStock = activeSkus.reduce((sum, row) => sum + Math.max(0, Number(row.stock ?? 0)), 0);
      if (activeSkus.some((row) => isPreorderDeliveryMode(row.delivery_type, row.metadata))) {
        isPreorder = true;
      }
    }

    return {
      ...product,
      effective_stock: effectiveStock,
      is_preorder: isPreorder,
      initial_skus: initialSkus,
    };
  });
});

export type SeoProductSitemapEntry = {
  id: string;
  slug: string | null;
  updated_at: string | null;
  category_id: string | null;
};

/**
 * 分页拉取全部在售商品用于 sitemap.xml（突破 Supabase PostgREST 单次 1000 行上限）。
 */
function isPreorderProductMetadata(metadata: Record<string, unknown> | null | undefined): boolean {
  if (!metadata || typeof metadata !== "object") return false;
  return Boolean(
    metadata.preorder === true ||
      metadata.is_preorder === true ||
      metadata.fulfillment_mode === "preorder" ||
      metadata.delivery_mode === "preorder"
  );
}

export async function listSeoProductSitemapEntries(): Promise<SeoProductSitemapEntry[]> {
  if (!hasSupabaseServerConfig()) return [];
  return seoSitemapProductsMemoryCache.getOrLoad(async () => {
    const serviceRoleClient = getSupabaseServiceRoleClient();
    const hasServiceRole = Boolean(serviceRoleClient);
    const supabase = serviceRoleClient ?? getSupabasePublicAnonClient();
    const pageSize = 1000;
    const maxRows = 20000;
    const all: SeoProductSitemapEntry[] = [];

    const categories = await listSeoCategories().catch(() => []);
    if (categories.length === 0) return [];
    const categoryVisibility = buildEffectiveCategoryVisibility(categories);
    const selectCols: string = hasServiceRole
      ? "id,slug,status,updated_at,category_id,stock,metadata"
      : "id,slug,status,updated_at,category_id,stock";

    for (let offset = 0; offset < maxRows; offset += pageSize) {
      const first = await supabase
        .from("products")
        .select(selectCols)
        .eq("status", "active")
        .order("updated_at", { ascending: false })
        .order("id", { ascending: true })
        .range(offset, offset + pageSize - 1);
      let rows: unknown[] | null = Array.isArray(first.data) ? (first.data as unknown[]) : null;
      let queryError: unknown = first.error;

      if (queryError && hasServiceRole && isMetadataColumnOrPrivilegeError(queryError)) {
        const retry = await supabase
          .from("products")
          .select("id,slug,status,updated_at,category_id,stock")
          .eq("status", "active")
          .order("updated_at", { ascending: false })
          .order("id", { ascending: true })
          .range(offset, offset + pageSize - 1);
        rows = Array.isArray(retry.data) ? (retry.data as unknown[]) : null;
        queryError = retry.error;
      }

      if (queryError || !rows || rows.length === 0) break;
      for (const raw of rows as Array<
        SeoProductSitemapEntry & { status?: string | null; stock?: number | null; metadata?: Record<string, unknown> | null }
      >) {
        if (isHiddenCatalogCarrierProduct(raw)) continue;
        if (!isProductEffectivelyVisible({ ...raw, status: raw.status ?? "active" }, categoryVisibility, ["active"])) {
          continue;
        }
        if (Number(raw.stock ?? 0) <= 0 && !isPreorderProductMetadata(raw.metadata)) continue;
        all.push({
          id: raw.id,
          slug: raw.slug,
          updated_at: raw.updated_at,
          category_id: raw.category_id,
        });
      }
      if (rows.length < pageSize) break;
    }

    return all;
  });
}

export async function listSeoProducts() {
  if (!hasSupabaseServerConfig()) return [];
  const serviceRoleClient = getSupabaseServiceRoleClient();
  const hasServiceRole = Boolean(serviceRoleClient);
  const supabase = serviceRoleClient ?? getSupabasePublicAnonClient();
  const categories = await listSeoCategories().catch(() => []);
  if (categories.length === 0) return [];
  const categoryVisibility = buildEffectiveCategoryVisibility(categories);
  const pageSize = 1000;
  const maxRows = 20000;
  const all: SeoProduct[] = [];
  const selectCols: string = hasServiceRole
    ? "id,name,slug,short_description,description,image_url,price,original_price,stock,status,updated_at,category_id,metadata"
    : "id,name,slug,short_description,description,image_url,price,original_price,stock,status,updated_at,category_id";

  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const first = await supabase
      .from("products")
      .select(selectCols)
      .eq("status", "active")
      .order("updated_at", { ascending: false })
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    let rows: unknown[] | null = Array.isArray(first.data) ? (first.data as unknown[]) : null;
    let queryError: unknown = first.error;

    if (queryError && hasServiceRole && isMetadataColumnOrPrivilegeError(queryError)) {
      const retry = await supabase
        .from("products")
        .select("id,name,slug,short_description,description,image_url,price,original_price,stock,status,updated_at,category_id")
        .eq("status", "active")
        .order("updated_at", { ascending: false })
        .order("id", { ascending: true })
        .range(offset, offset + pageSize - 1);
      rows = Array.isArray(retry.data) ? (retry.data as unknown[]) : null;
      queryError = retry.error;
    }

    if (queryError || !rows || rows.length === 0) break;
    for (const raw of rows as SeoProduct[]) {
      if (isHiddenCatalogCarrierProduct(raw)) continue;
      if (!isProductEffectivelyVisible(raw, categoryVisibility, ["active"])) continue;
      all.push(raw);
    }
    if (rows.length < pageSize) break;
  }

  return all;
}

export const findCanonicalActiveReplacementProduct = cache(
  async function findCanonicalActiveReplacementProductImpl(
    retired: { id?: string; slug?: string | null; name?: string | null } | null,
    requestedSlug: string
  ): Promise<{ id: string; slug: string } | null> {
    if (!hasSupabaseServerConfig()) return null;
    const cacheKey = `${retired?.id ?? ""}|${retired?.slug ?? ""}|${retired?.name ?? ""}|${requestedSlug}`.toLowerCase();
    return seoCanonicalReplacementCache.getOrLoad(cacheKey, async () => {
      const supabase = getSupabaseServiceRoleClient() ?? getSupabasePublicAnonClient();
      const categories = await listSeoCategories().catch(() => []);
      if (categories.length === 0) return null;
      const candidates: Array<CanonicalReplacementCandidate & { category_id?: string | null }> = [];

      const nameClean = String(retired?.name ?? "").trim();
      if (nameClean) {
        const { data } = await supabase
          .from("products")
          .select("id,slug,name,status,stock,updated_at,category_id")
          .eq("status", "active")
          .eq("name", nameClean)
          .limit(10);
        if (Array.isArray(data)) {
          candidates.push(...(data as Array<CanonicalReplacementCandidate & { category_id?: string | null }>));
        }
      }

      const baseSlug = stripTrailingRandomSlugSuffix(retired?.slug || requestedSlug);
      if (baseSlug && baseSlug.length >= 6) {
        const { data } = await supabase
          .from("products")
          .select("id,slug,name,status,stock,updated_at,category_id")
          .eq("status", "active")
          .ilike("slug", `${baseSlug}%`)
          .limit(15);
        if (Array.isArray(data)) {
          candidates.push(...(data as Array<CanonicalReplacementCandidate & { category_id?: string | null }>));
        }
      }

      const visibleCandidates = filterEffectivelyVisibleProducts(candidates, categories, ["active"]).filter(
        (candidate) => !isHiddenCatalogCarrierProduct(candidate)
      );

      return pickCanonicalActiveReplacement(
        {
          id: retired?.id,
          slug: retired?.slug || requestedSlug,
          name: retired?.name,
        },
        visibleCandidates
      );
    });
  }
);

export async function listSeoCategories() {
  if (!hasSupabaseServerConfig()) return [];
  return seoCategoriesMemoryCache.getOrLoad(async () => {
    const supabase = getSupabaseServiceRoleClient() ?? getSupabasePublicAnonClient();
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const { data, error } = await supabase
        .from("categories")
        .select("id,parent_id,level,name,slug,description,is_active,updated_at")
        .eq("is_active", true)
        .order("level", { ascending: true })
        .order("sort_order", { ascending: true });
      if (!error) {
        return filterEffectivelyVisibleCategories((data ?? []) as SeoCategory[]) as SeoCategory[];
      }
      lastError = error;
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }
    throw lastError ?? new Error("Failed to load SEO categories");
  });
}

const MERCHANT_PRODUCT_NAME_MAX_LENGTH = 150;

/**
 * Google Merchant Listings requires Product.name to be non-empty and <= 150 characters.
 * Truncate safely without splitting UTF-16 surrogate pairs (e.g. emojis).
 */
export function normalizeMerchantProductName(rawName: string | null | undefined, fallback = SITE_NAME): string {
  const collapsed = String(rawName ?? "").replace(/\s+/g, " ").trim();
  const base = collapsed || String(fallback ?? "").replace(/\s+/g, " ").trim() || SITE_NAME;
  if (base.length <= MERCHANT_PRODUCT_NAME_MAX_LENGTH) return base;

  const limit = MERCHANT_PRODUCT_NAME_MAX_LENGTH - 1;
  let result = "";
  for (const ch of base) {
    if (result.length + ch.length > limit) break;
    result += ch;
  }
  const trimmed = result.replace(/[\s|｜,，、；;（(【\[]+$/u, "").trim();
  return `${trimmed || result.trim()}…`;
}

export function normalizeMerchantSku(slugOrId: string | null | undefined, fallbackId: string): string {
  return toPublicMerchantSku(slugOrId, fallbackId);
}

export function productJsonLd(
  product: SeoProduct,
  categoryPath = "",
  locale: SeoLocale = "zh-CN",
  usdtRate?: number | null
) {
  const stockCount = Number(product.effective_stock ?? product.stock ?? 0);
  const isPreorder = Boolean(product.is_preorder || isPreorderDeliveryMode(product.delivery_type, product.metadata));
  const availability =
    product.status !== "active"
      ? "https://schema.org/OutOfStock"
      : isPreorder
        ? "https://schema.org/PreOrder"
        : stockCount <= 0
          ? "https://schema.org/OutOfStock"
          : "https://schema.org/InStock";
  const pathPrefix = locale === "en" ? "/en" : "";
  const publicSlug = toPublicProductSlug(product.slug) || product.id;
  const path = `${pathPrefix}/products/${publicSlug}`;
  const now = new Date();
  const nextYear = new Date(now);
  nextYear.setFullYear(nextYear.getFullYear() + 1);
  const priceValidUntil = nextYear.toISOString().slice(0, 10);
  const parsedUpdatedAt = product.updated_at ? new Date(product.updated_at) : null;
  const validFrom =
    parsedUpdatedAt && !Number.isNaN(parsedUpdatedAt.getTime())
      ? parsedUpdatedAt.toISOString()
      : now.toISOString();
  const isPhysicalShipping = product.delivery_type === "shipping";
  const servedRegions = ["HK", "US", "SG", "JP", "GB"];
  const rawName = locale === "en" ? translateSeoTextToEnglish(product.name) || product.name : product.name;
  const safeProductName = normalizeMerchantProductName(rawName, publicSlug);
  const safeDescription =
    locale === "en"
      ? buildEnglishProductSeoDescription({
          name: product.name,
          shortDescription: product.short_description,
          description: product.description,
          categoryPath,
          price: product.price,
          deliveryType: product.delivery_type,
          metadata: product.metadata,
          usdtRate,
        })
      : (product.short_description || product.description || SITE_DESCRIPTION)
          .replace(/\s+/g, " ")
          .slice(0, 300);
  const safeCategory =
    locale === "en" && categoryPath ? translateSeoTextToEnglish(categoryPath) : categoryPath;
  const offerCurrency = locale === "en" ? "USD" : "CNY";
  const resolvedRate = normalizeUsdtCnyRate(
    usdtRate ?? process.env.BITREFILL_USD_CNY_RATE ?? process.env.CNY_USDT_FIXED_RATE,
    DEFAULT_STOREFRONT_USDT_RATE
  );
  const offerPrice =
    locale === "en"
      ? convertCnyToUsd(Number(product.price ?? 0), resolvedRate).toFixed(2)
      : Number(product.price ?? 0).toFixed(2);

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: safeProductName,
    description: safeDescription,
    image: [resolveStructuredDataProductImage(product.image_url, product, locale, categoryPath)],
    sku: normalizeMerchantSku(product.slug, product.id),
    brand: {
      "@type": "Brand",
      name: SITE_NAME,
    },
    category: safeCategory || undefined,
    offers: {
      "@type": "Offer",
      url: absoluteUrl(path),
      priceCurrency: offerCurrency,
      price: offerPrice,
      validFrom,
      priceValidUntil,
      availability,
      itemCondition: "https://schema.org/NewCondition",
      shippingDetails: {
        "@type": "OfferShippingDetails",
        shippingRate: {
          "@type": "MonetaryAmount",
          value: "0.00",
          currency: offerCurrency,
        },
        shippingDestination: {
          "@type": "DefinedRegion",
          addressCountry: servedRegions,
        },
        deliveryTime: {
          "@type": "ShippingDeliveryTime",
          handlingTime: {
            "@type": "QuantitativeValue",
            minValue: 0,
            maxValue: isPhysicalShipping ? 1 : 0,
            unitCode: "DAY",
          },
          transitTime: {
            "@type": "QuantitativeValue",
            minValue: isPhysicalShipping ? 1 : 0,
            maxValue: isPhysicalShipping ? 5 : 0,
            unitCode: "DAY",
          },
        },
      },
      hasMerchantReturnPolicy: {
        "@type": "MerchantReturnPolicy",
        applicableCountry: servedRegions,
        returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted",
      },
      seller: {
        "@type": "Organization",
        name: SITE_NAME,
      },
    },
  };
}

export function productBreadcrumbJsonLd(
  product: SeoProduct,
  category?: { name: string; path: string } | null,
  locale: SeoLocale = "zh-CN"
) {
  const prefix = locale === "en" ? "/en" : "";
  const items: Array<Record<string, unknown>> = [
    {
      "@type": "ListItem",
      position: 1,
      name: locale === "en" ? "Home" : "首页",
      item: locale === "en" ? absoluteUrl("/en") : SITE_URL,
    },
  ];
  if (category) {
    items.push({
      "@type": "ListItem",
      position: 2,
      name: locale === "en" ? translateSeoTextToEnglish(category.name) || category.name : category.name,
      item: absoluteUrl(`${prefix}${category.path}`),
    });
  }
  const rawName = locale === "en" ? translateSeoTextToEnglish(product.name) || product.name : product.name;
  const publicSlug = toPublicProductSlug(product.slug) || product.id;
  items.push({
    "@type": "ListItem",
    position: items.length + 1,
    name: normalizeMerchantProductName(rawName, publicSlug),
    item: absoluteUrl(`${prefix}/products/${publicSlug}`),
  });
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items,
  };
}

export function organizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: SITE_URL,
    logo: absoluteUrl(DEFAULT_OG_IMAGE),
  };
}

export function websiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: SITE_URL,
    description: SITE_DESCRIPTION,
    inLanguage: ["zh-CN", "en"],
  };
}
