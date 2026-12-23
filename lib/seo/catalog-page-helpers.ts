import "server-only";

import type { Metadata } from "next";

import {
  buildPageMetadata,
  getSeoProduct,
  isHiddenCatalogCarrierProduct,
  isHiddenCatalogCarrierSlug,
  listSeoCategories,
  SITE_NAME,
} from "@/lib/seo";
import {
  buildEnglishProductSeoDescription,
  buildEnglishProductSeoTitle,
  formatApproxUsdtHint,
  translateSeoTextToEnglish,
} from "@/lib/seo-i18n";
import { resolveStorefrontUsdtRate } from "@/lib/payments/storefront-usdt-rate";
import { toPublicProductSlug } from "@/lib/products/public-slug.mjs";
import {
  isPreorderDeliveryMode,
  resolvePublicDeliveryCopy,
} from "@/lib/products/delivery-and-stock";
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
import type { PublicCatalogProductRow } from "@/lib/supabase/public-catalog";

export async function buildModalProductOverrideMetadata(
  modalProductParam: string | undefined,
  locale: CatalogSeoLocale
): Promise<Metadata | null> {
  const rawIdentifier = String(modalProductParam ?? "").trim();
  if (!rawIdentifier) return null;
  if (
    isHiddenCatalogCarrierSlug(rawIdentifier) ||
    isHiddenCatalogCarrierSlug(toPublicProductSlug(rawIdentifier))
  ) {
    return null;
  }

  const [product, categories, rateInfo] = await Promise.all([
    getSeoProduct(rawIdentifier).catch(() => null),
    listSeoCategories().catch(() => []),
    resolveStorefrontUsdtRate().catch(() => null),
  ]);

  if (!product) return null;
  if (product.status !== "active" && product.status !== "sold_out") return null;
  if (isHiddenCatalogCarrierProduct(product)) {
    return null;
  }

  const canonicalSlug = toPublicProductSlug(product.slug) || product.id;
  const zhPath = `/products/${encodeURIComponent(canonicalSlug)}`;
  const enPath = `/en/products/${encodeURIComponent(canonicalSlug)}`;
  const isSoldOut =
    product.status === "sold_out" ||
    (!product.is_preorder && Number(product.effective_stock ?? product.stock ?? 0) <= 0);
  const usdtRate = rateInfo?.rate ?? null;

  let categoryPath = "";
  if (product.category_id && categories.length > 0) {
    const byId = new Map(categories.map((c) => [c.id, c]));
    const chain: string[] = [];
    const seen = new Set<string>();
    let cursor = byId.get(product.category_id) ?? null;
    while (cursor && !seen.has(cursor.id)) {
      seen.add(cursor.id);
      if (cursor.name) chain.unshift(cursor.name);
      cursor = cursor.parent_id ? byId.get(cursor.parent_id) ?? null : null;
    }
    categoryPath = chain.join(" / ");
  }

  const ogImage =
    product.image_url?.trim() === "/assets/jianlian-brand-logo.png"
      ? "/assets/jianlian-brand-logo-v2.png"
      : product.image_url;

  if (locale === "en") {
    return buildPageMetadata({
      title: buildEnglishProductSeoTitle(product.name, isSoldOut, product.delivery_type, product.metadata),
      description: buildEnglishProductSeoDescription({
        name: product.name,
        shortDescription: product.short_description,
        description: product.description,
        categoryPath,
        price: product.price,
        deliveryType: product.delivery_type,
        metadata: product.metadata,
        usdtRate,
      }),
      path: enPath,
      image: ogImage,
      locale: "en",
      alternatePaths: { zhPath, enPath },
      noIndex: isSoldOut,
    });
  }

  const deliveryCopy = resolvePublicDeliveryCopy({
    deliveryType: product.delivery_type,
    metadata: product.metadata,
  });
  const usdHint = formatApproxUsdtHint(product.price, usdtRate);
  const title = `${product.name}${isSoldOut ? "（已售罄）" : ""}`;
  const rawDesc =
    product.short_description ||
    product.description ||
    `${product.name} | ${SITE_NAME} ${deliveryCopy.kind === "shipping" ? "国际实体 SIM 卡服务" : "数字商品服务"}`;
  const enrichedDesc = `${rawDesc}${categoryPath ? ` · ${categoryPath}` : ""} · 售价 ¥${Number(product.price ?? 0).toFixed(2)}${usdHint ? ` (${usdHint})` : ""} · ${deliveryCopy.metaSuffixZh}`;

  return buildPageMetadata({
    title,
    description: enrichedDesc,
    path: zhPath,
    image: ogImage,
    locale: "zh-CN",
    alternatePaths: { zhPath, enPath },
    noIndex: isSoldOut,
  });
}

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
  modalProductParam?: string;
}): Promise<Metadata> {
  const { catalogKey, locale, filterParam, modalProductParam } = input;
  if (modalProductParam) {
    const productMeta = await buildModalProductOverrideMetadata(modalProductParam, locale);
    if (productMeta) return productMeta;
  }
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

export async function buildAllProductsPageMetadata(input: {
  locale: CatalogSeoLocale;
  keyword?: string;
  page?: number;
  modalProductParam?: string;
}): Promise<Metadata> {
  const { locale, keyword = "", page = 1, modalProductParam } = input;
  if (modalProductParam) {
    const productMeta = await buildModalProductOverrideMetadata(modalProductParam, locale);
    if (productMeta) return productMeta;
  }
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
