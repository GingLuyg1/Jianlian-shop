import "server-only";

import type { Metadata } from "next";

import { buildPageMetadata } from "@/lib/seo";
import { translateSeoTextToEnglish } from "@/lib/seo-i18n";
import {
  buildFilteredCategoryMetadataCopy,
  CORE_CATEGORY_SEO_COPY,
  type CatalogSeoLocale,
  type CollectionJsonLdProductItem,
} from "@/lib/seo/catalog-seo-content";
import {
  loadCategoryMallSsrData,
  type MallCategoryKey,
} from "@/lib/seo/catalog-ssr";
import {
  convertCnyToUsd,
  DEFAULT_STOREFRONT_USDT_RATE,
  normalizeUsdtCnyRate,
} from "@/lib/i18n/storefront-currency";
import { isPreorderDeliveryMode } from "@/lib/products/delivery-and-stock";
import type { PublicCatalogProductRow } from "@/lib/supabase/public-catalog";

export function readSingleSearchParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return String(value[0] ?? "").trim();
  return String(value ?? "").trim();
}

export function toCollectionJsonLdProducts(
  products: PublicCatalogProductRow[],
  locale: CatalogSeoLocale = "zh-CN",
  usdtRate?: number | null
): CollectionJsonLdProductItem[] {
  const rate = normalizeUsdtCnyRate(
    usdtRate ?? process.env.BITREFILL_USD_CNY_RATE ?? process.env.CNY_USDT_FIXED_RATE,
    DEFAULT_STOREFRONT_USDT_RATE
  );

  return products
    .filter((item) => item.status === "active")
    .map((item) => {
      const deliveryMode =
        typeof item.metadata?.delivery_mode === "string"
          ? item.metadata.delivery_mode
          : item.delivery_type;
      const isPreorder = isPreorderDeliveryMode(deliveryMode, item.metadata);
      const cnyPrice = Number(item.price ?? item.min_price ?? 0);
      const price = locale === "en" ? convertCnyToUsd(cnyPrice, rate) : cnyPrice;
      return {
        slug: item.slug || item.id,
        name: locale === "en" ? translateSeoTextToEnglish(item.name) || item.name : item.name,
        price,
        inStock: isPreorder || Number(item.effective_stock ?? item.stock ?? 0) > 0,
        isPreorder,
      };
    });
}

export async function buildCoreCategoryPageMetadata(input: {
  catalogKey: MallCategoryKey;
  locale: CatalogSeoLocale;
  filterParam: string;
}): Promise<Metadata> {
  const { catalogKey, locale, filterParam } = input;
  const copy = CORE_CATEGORY_SEO_COPY[catalogKey];
  const isEn = locale === "en";
  const basePath = isEn ? copy.enPath : copy.path;
  const baseTitle = isEn ? copy.titleEn : copy.titleZh;
  const baseDescription = isEn ? copy.descriptionEn : copy.descriptionZh;
  const queryParam = copy.queryParam ?? "category";

  const isFiltered = Boolean(filterParam);
  const ssrData = isFiltered ? await loadCategoryMallSsrData(catalogKey, filterParam) : null;
  const activeCount = ssrData?.products.filter((p) => p.status === "active").length ?? 0;
  const isThinFilter = isFiltered && (!ssrData?.matchedFilterParam || activeCount < 2);

  if (!isFiltered || isThinFilter) {
    const base = buildPageMetadata({
      title: baseTitle,
      description: baseDescription,
      path: basePath,
      locale,
      alternatePaths: { zhPath: copy.path, enPath: copy.enPath },
      noIndex: isThinFilter,
    });
    return {
      ...base,
      title: { absolute: baseTitle },
      robots: isThinFilter ? { index: false, follow: true } : { index: true, follow: true },
      openGraph: base.openGraph ? { ...base.openGraph, title: baseTitle } : undefined,
      twitter: base.twitter ? { ...base.twitter, title: baseTitle } : undefined,
    };
  }

  const categoryName = ssrData?.activeCategory?.name || filterParam;
  const canonicalSlug = ssrData?.activeCategory?.slug || filterParam;
  const encodedSlug = encodeURIComponent(canonicalSlug);
  const canonicalPath = `${basePath}?${queryParam}=${encodedSlug}`;
  const filteredCopy = buildFilteredCategoryMetadataCopy({
    catalogKey,
    categoryName,
    locale,
    translateText: locale === "en" ? translateSeoTextToEnglish : undefined,
  });

  const base = buildPageMetadata({
    title: filteredCopy.title,
    description: filteredCopy.description,
    path: canonicalPath,
    locale,
    alternatePaths: {
      zhPath: `${copy.path}?${queryParam}=${encodedSlug}`,
      enPath: `${copy.enPath}?${queryParam}=${encodedSlug}`,
    },
  });

  return {
    ...base,
    title: { absolute: filteredCopy.title },
    openGraph: base.openGraph ? { ...base.openGraph, title: filteredCopy.title } : undefined,
    twitter: base.twitter ? { ...base.twitter, title: filteredCopy.title } : undefined,
  };
}

export function buildAllProductsPageMetadata(input: {
  locale: CatalogSeoLocale;
  keyword?: string;
  page?: number;
}): Metadata {
  const { locale, keyword = "", page = 1 } = input;
  const copy = CORE_CATEGORY_SEO_COPY.all;
  const isEn = locale === "en";
  const basePath = isEn ? copy.enPath : copy.path;
  const baseTitle = isEn ? copy.titleEn : copy.titleZh;
  const baseDescription = isEn ? copy.descriptionEn : copy.descriptionZh;
  const hasSearchOrDeepPage = Boolean(keyword.trim()) || page > 1;

  const base = buildPageMetadata({
    title: baseTitle,
    description: baseDescription,
    path: basePath,
    locale,
    alternatePaths: { zhPath: copy.path, enPath: copy.enPath },
    noIndex: Boolean(keyword.trim()),
  });

  return {
    ...base,
    title: { absolute: baseTitle },
    robots: hasSearchOrDeepPage ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: base.openGraph ? { ...base.openGraph, title: baseTitle } : undefined,
    twitter: base.twitter ? { ...base.twitter, title: baseTitle } : undefined,
  };
}
