import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { InitialProductProvider } from "@/components/products/InitialProductContext";
import {
  buildPageMetadata,
  findCanonicalActiveReplacementProduct,
  getSeoProduct,
  isHiddenCatalogCarrierProduct,
  listSeoCategories,
  productBreadcrumbJsonLd,
  productJsonLd,
  type SeoCategory,
  type SeoLocale,
  type SeoProduct,
  SITE_NAME,
} from "@/lib/seo";
import {
  buildCleanEnglishProductSummary,
  buildEnglishProductSeoDescription,
  buildEnglishProductSeoTitle,
  formatApproxUsdtHint,
  hasSignificantCjkText,
  translateSeoTextToEnglish,
} from "@/lib/seo-i18n";
import { formatCnyAsUsd } from "@/lib/i18n/storefront-currency";
import { resolveStorefrontUsdtRate } from "@/lib/payments/storefront-usdt-rate";
import { resolveLegacyProductSlugFallbackPath } from "@/lib/seo-redirects.mjs";
import { resolvePublicDeliveryCopy } from "@/lib/products/delivery-and-stock";
import { sanitizePublicProductCopy } from "@/lib/products/public-copy-sanitizer";
import {
  isLegacyUpstreamProductSlug,
  sanitizePublicSkuCode,
  toPublicMerchantSku,
  toPublicProductSlug,
} from "@/lib/products/public-slug.mjs";
import {
  BITREFILL_MAX_ORDER_QUANTITY,
  isBitrefillMetadata,
} from "@/lib/providers/bitrefill/daily-spend-cap.mjs";
import type { PublicCategory, PublicProductRow, PublicProductSkuRow } from "@/lib/supabase/public-catalog";

function pickPublicProductMetadata(raw: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const safe: Record<string, unknown> = {};
  for (const key of [
    "preorder",
    "is_preorder",
    "fulfillment_mode",
    "delivery_mode",
    "subcategory",
    "badge",
    "region",
    "country",
    "sales_boost",
    "en",
  ]) {
    if (key in raw) safe[key] = raw[key];
  }
  return Object.keys(safe).length > 0 ? safe : null;
}

function toInitialPublicProduct(product: SeoProduct): PublicProductRow {
  const safeMeta = pickPublicProductMetadata(product.metadata);
  const publicMeta: Record<string, unknown> = safeMeta ? { ...safeMeta } : {};
  if (isBitrefillMetadata(product.metadata, product.slug)) {
    publicMeta.max_order_quantity = BITREFILL_MAX_ORDER_QUANTITY;
    publicMeta.order_quantity_unit = "张";
  }
  return {
    id: product.id,
    category_id: product.category_id,
    name: product.name,
    slug: toPublicProductSlug(product.slug) || product.id,
    short_description: product.short_description,
    description: product.description,
    image_url: product.image_url,
    price: Number(product.price ?? 0),
    original_price: product.original_price !== null ? Number(product.original_price) : null,
    stock: Number(product.effective_stock ?? product.stock ?? 0),
    has_skus: Boolean(product.has_skus),
    delivery_type: String(product.delivery_type || "manual"),
    status: product.status,
    sort_order: 0,
    metadata: Object.keys(publicMeta).length > 0 ? publicMeta : null,
    created_at: null,
    updated_at: product.updated_at,
  };
}

function toInitialPublicSkus(product: SeoProduct): PublicProductSkuRow[] {
  if (!Array.isArray(product.initial_skus) || product.initial_skus.length === 0) return [];
  return product.initial_skus.map((sku) => ({
    id: sku.id,
    product_id: sku.product_id || product.id,
    sku_code: sanitizePublicSkuCode(sku.sku_code),
    sku_title: sku.sku_title,
    price: Number(sku.price ?? product.price ?? 0),
    original_price: sku.original_price !== null ? Number(sku.original_price) : null,
    stock: Number(sku.stock ?? 0),
    status: sku.status,
    delivery_type: sku.delivery_type,
    image_url: sku.image_url,
    sort_order: Number(sku.sort_order ?? 0),
    metadata: null,
  }));
}

function toInitialPublicCategories(categories: SeoCategory[]): PublicCategory[] {
  return categories.map((c) => ({
    id: c.id,
    parent_id: c.parent_id,
    level: (c.level === 1 || c.level === 2 || c.level === 3 ? c.level : 1) as 1 | 2 | 3,
    name: c.name,
    slug: c.slug,
    icon: null,
    description: c.description,
    sort_order: 0,
    is_active: c.is_active,
    updated_at: c.updated_at,
  }));
}

export function isIndexableProduct(status: string) {
  return status === "active" || status === "sold_out";
}

function resolveHiddenCatalogProductRedirect(product: SeoProduct, locale: SeoLocale): string | null {
  const prefix = locale === "en" ? "/en" : "";
  const slug = String(product.slug ?? "").trim().toLowerCase();
  if (
    product.metadata?.api_otp_catalog === true ||
    slug === "api-otp-gmail-service" ||
    slug === "api-otp-service"
  ) {
    return `${prefix}/api-otp`;
  }
  if (
    product.metadata?.temp_phone_catalog === true ||
    slug.includes("temp-phone") ||
    slug === "global-sms-verification"
  ) {
    return `${prefix}/temp-phone`;
  }
  if (slug === "account-recharge" || slug === "balance-recharge") {
    return `${prefix}/products/account-recharge`;
  }
  return null;
}

export function safeDecodeSegment(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function resolveCategoryContext(product: SeoProduct, categories: SeoCategory[]) {
  let categoryPath = "";
  let primaryBreadcrumb: { name: string; path: string } | null = null;
  if (product.category_id && categories.length > 0) {
    const byId = new Map(categories.map((c) => [c.id, c]));
    const chain: SeoCategory[] = [];
    let cursor = byId.get(product.category_id) ?? null;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor.id)) {
      seen.add(cursor.id);
      chain.unshift(cursor);
      cursor = cursor.parent_id ? byId.get(cursor.parent_id) ?? null : null;
    }
    if (chain.length > 0) {
      categoryPath = chain.map((c) => c.name).join(" / ");
      const rootSlug = chain[0].slug;
      const rootPathMap: Record<string, string> = {
        "digital-accounts": "/products/digital-accounts",
        "ai-membership": "/products/ai-membership",
        "gift-cards": "/products/gift-cards",
        "sim-cards": "/products/sim-cards",
        "account-recharge": "/products/account-recharge",
      };
      if (rootSlug && rootPathMap[rootSlug]) {
        primaryBreadcrumb = { name: chain[0].name, path: rootPathMap[rootSlug] };
      }
    }
  }
  return { categoryPath, primaryBreadcrumb };
}

export async function generateLocalizedProductMetadata(
  rawId: string,
  locale: SeoLocale
): Promise<Metadata> {
  const decodedId = safeDecodeSegment(rawId);
  let productLookupFailed = false;
  const [product, categories, rateInfo] = await Promise.all([
    getSeoProduct(decodedId).catch((error) => {
      productLookupFailed = true;
      console.error("[generateLocalizedProductMetadata] transient product lookup error:", decodedId, error);
      return null;
    }),
    listSeoCategories().catch(() => []),
    resolveStorefrontUsdtRate().catch(() => null),
  ]);
  const usdtRate = rateInfo?.rate ?? null;
  const prefix = locale === "en" ? "/en" : "";

  const safeDecodedPathSlug = toPublicProductSlug(decodedId) || decodedId;

  if (productLookupFailed) {
    return buildPageMetadata({
      title: locale === "en" ? "Product Details" : "商品详情",
      description:
        locale === "en"
          ? `${SITE_NAME} digital product details.`
          : `${SITE_NAME} 数字商品详情。`,
      path: `${prefix}/products/${encodeURIComponent(safeDecodedPathSlug)}`,
      locale,
      noIndex: true,
    });
  }

  if (!product || !isIndexableProduct(product.status) || isHiddenCatalogCarrierProduct(product)) {
    return buildPageMetadata({
      title: locale === "en" ? "Product Unavailable" : "商品不存在",
      description: locale === "en" ? "This product is unavailable or retired." : "商品不存在或已下架。",
      path: `${prefix}/products/${encodeURIComponent(safeDecodedPathSlug)}`,
      locale,
      noIndex: true,
    });
  }

  const canonicalSlug = toPublicProductSlug(product.slug) || product.id;
  const zhPath = `/products/${encodeURIComponent(canonicalSlug)}`;
  const enPath = `/en/products/${encodeURIComponent(canonicalSlug)}`;
  const { categoryPath } = resolveCategoryContext(product, categories);
  const isSoldOut =
    product.status === "sold_out" ||
    (!product.is_preorder && Number(product.effective_stock ?? product.stock ?? 0) <= 0);
  // Prevent GSC Soft 404 flags on temporarily out-of-stock / zero-stock pages while
  // keeping the URL accessible to visitors and auto-restoring indexation on restock.
  const noIndex = isSoldOut;

  const deliveryCopy = resolvePublicDeliveryCopy({
    deliveryType: product.delivery_type,
    metadata: product.metadata,
  });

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
      image: product.image_url,
      locale: "en",
      alternatePaths: { zhPath, enPath },
      noIndex,
    });
  }

  const usdHint = formatApproxUsdtHint(product.price, usdtRate);
  const title = `${product.name}${isSoldOut ? "（已售罄）" : ""}`;
  const rawDesc =
    sanitizePublicProductCopy(product.short_description || product.description) ||
    `${product.name} | ${SITE_NAME} ${deliveryCopy.kind === "shipping" ? "国际实体 SIM 卡服务" : "数字商品服务"}`;
  const enrichedDesc = `${rawDesc}${categoryPath ? ` · ${categoryPath}` : ""} · 售价 ¥${Number(product.price ?? 0).toFixed(2)}${usdHint ? ` (${usdHint})` : ""} · ${deliveryCopy.metaSuffixZh}`;

  return buildPageMetadata({
    title,
    description: enrichedDesc,
    path: zhPath,
    image: product.image_url,
    locale: "zh-CN",
    alternatePaths: { zhPath, enPath },
    noIndex,
  });
}

export async function ProductSeoLayoutShell(props: {
  rawId: string;
  locale: SeoLocale;
  children: React.ReactNode;
}) {
  const { rawId, locale, children } = props;
  const decodedId = safeDecodeSegment(rawId);
  const prefix = locale === "en" ? "/en" : "";

  let productLookupFailed = false;
  const [product, categories, rateInfo] = await Promise.all([
    getSeoProduct(decodedId).catch((error) => {
      productLookupFailed = true;
      console.error("[ProductSeoLayoutShell] transient product lookup error:", decodedId, error);
      return null;
    }),
    listSeoCategories().catch(() => []),
    resolveStorefrontUsdtRate().catch(() => null),
  ]);
  const usdtRate = rateInfo?.rate ?? null;

  // If the database query had a transient error, never falsely return a 404 "已下架" page;
  // render the interactive client shell so the browser can recover cleanly.
  if (productLookupFailed) {
    return (
      <InitialProductProvider
        product={null}
        categories={toInitialPublicCategories(categories)}
        localizedSummary={{
          locale,
          name: "",
          categoryPath: "",
          shortDescription: "",
          description: "",
          priceText: "",
        }}
      >
        {children}
      </InitialProductProvider>
    );
  }

  // 0. Internal hidden carrier products (e.g. api-otp-gmail-service) redirect permanently
  //    to their dedicated storefront experience instead of serving a hollow product page (Soft 404).
  if (product && isHiddenCatalogCarrierProduct(product)) {
    const dedicatedPath = resolveHiddenCatalogProductRedirect(product, locale);
    if (dedicatedPath) {
      permanentRedirect(dedicatedPath);
    }
    notFound();
  }

  // 1. Consolidate inactive/retired product URLs onto live replacement product (308)
  //    to eliminate GSC "Duplicate, Google chose different canonical than user" conflicts.
  if (!product || !isIndexableProduct(product.status)) {
    const replacement = await findCanonicalActiveReplacementProduct(product, decodedId).catch(() => null);
    const replacementSlug = replacement?.slug ? toPublicProductSlug(replacement.slug) || replacement.slug : "";
    if (replacementSlug && replacementSlug !== decodedId) {
      permanentRedirect(`${prefix}/products/${encodeURIComponent(replacementSlug)}`);
    }
    const legacyFallback = resolveLegacyProductSlugFallbackPath(decodedId, locale);
    if (legacyFallback) {
      permanentRedirect(legacyFallback);
    }
    notFound();
  }

  // 2. Consolidate UUID or legacy upstream-prefixed URLs onto canonical white-label slug URL
  const canonicalPublicSlug = toPublicProductSlug(product.slug) || product.id;
  if (
    canonicalPublicSlug &&
    decodedId !== canonicalPublicSlug &&
    (decodedId.toLowerCase() === product.id.toLowerCase() || isLegacyUpstreamProductSlug(decodedId))
  ) {
    permanentRedirect(`${prefix}/products/${encodeURIComponent(canonicalPublicSlug)}`);
  }

  const { categoryPath, primaryBreadcrumb } = resolveCategoryContext(product, categories);
  const initialProduct = toInitialPublicProduct(product);
  const initialSkus = toInitialPublicSkus(product);
  const initialCategories = toInitialPublicCategories(categories);
  const usdHint = formatApproxUsdtHint(product.price, usdtRate);
  const usdDisplay = usdtRate ? formatCnyAsUsd(Number(product.price ?? 0), usdtRate, { unit: "usd" }) : usdHint;
  const activeSkuPrices = (product.initial_skus ?? [])
    .filter((sku) => sku.status === "active" && Number.isFinite(Number(sku.price)) && Number(sku.price) > 0)
    .map((sku) => Number(sku.price));
  const lowSkuPrice = activeSkuPrices.length > 0 ? Math.min(...activeSkuPrices) : null;
  const highSkuPrice = activeSkuPrices.length > 0 ? Math.max(...activeSkuPrices) : null;
  const translatedDisplayName =
    locale === "en" ? translateSeoTextToEnglish(product.name) || product.name : product.name;
  const displayName =
    locale === "en" && hasSignificantCjkText(translatedDisplayName)
      ? `${toPublicMerchantSku(product.slug, product.id)} — ${SITE_NAME}`
      : translatedDisplayName;
  const rawDisplayCategory =
    locale === "en" && categoryPath ? translateSeoTextToEnglish(categoryPath) : categoryPath;
  const displayCategory =
    locale === "en" && hasSignificantCjkText(rawDisplayCategory) ? "Digital Goods" : rawDisplayCategory;
  const rawDisplayShortDesc =
    locale === "en"
      ? translateSeoTextToEnglish(sanitizePublicProductCopy(product.short_description || ""))
      : sanitizePublicProductCopy(product.short_description || "");
  const displayShortDesc =
    locale === "en" && hasSignificantCjkText(rawDisplayShortDesc) ? "" : rawDisplayShortDesc;
  const rawDisplayDesc =
    locale === "en"
      ? translateSeoTextToEnglish(sanitizePublicProductCopy(product.description || product.short_description || ""))
      : sanitizePublicProductCopy(product.description || product.short_description || "");
  const cleanEnFallbackSummary =
    locale === "en"
      ? buildCleanEnglishProductSummary({
          name: product.name,
          categoryPath,
          sku: toPublicMerchantSku(product.slug, product.id),
          price: product.price,
          lowPrice: lowSkuPrice,
          highPrice: highSkuPrice,
          optionCount: activeSkuPrices.length,
          stockCount: Number(product.effective_stock ?? product.stock ?? 0),
          deliveryType: product.delivery_type,
          metadata: product.metadata,
          usdtRate,
        })
      : "";
  const displayDesc =
    locale === "en"
      ? !rawDisplayDesc || hasSignificantCjkText(rawDisplayDesc)
        ? cleanEnFallbackSummary
        : rawDisplayDesc
      : rawDisplayDesc;
  const stockCount = Number(product.effective_stock ?? product.stock ?? 0);
  const deliveryCopy = resolvePublicDeliveryCopy({
    deliveryType: product.delivery_type,
    metadata: product.metadata,
  });

  const ssrPriceText =
    locale === "en"
      ? usdDisplay || `¥${Number(product.price ?? 0).toFixed(2)} CNY`
      : `¥${Number(product.price ?? 0).toFixed(2)}`;

  return (
    <InitialProductProvider
      product={initialProduct}
      skus={initialSkus}
      categories={initialCategories}
      localizedSummary={{
        locale,
        name: displayName,
        categoryPath: displayCategory,
        shortDescription: displayShortDesc,
        description: displayDesc,
        priceText: ssrPriceText,
      }}
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify([
            productJsonLd(product, categoryPath, locale, usdtRate),
            productBreadcrumbJsonLd(product, primaryBreadcrumb, locale),
          ]).replace(/</g, "\\u003c"),
        }}
      />
      {/* Server-rendered semantic product summary ensures search crawlers immediately receive
          unique, non-thin localized content before client hydration without altering visual UI. */}
      <article className="sr-only" lang={locale} aria-label={displayName}>
        <h2>{displayName}</h2>
        <p>
          {locale === "en"
            ? `Catalog SKU: ${toPublicMerchantSku(product.slug, product.id)}. Category: ${displayCategory || "Digital Goods"}. Price: ${usdDisplay || `¥${Number(product.price ?? 0).toFixed(2)} CNY`}. Stock: ${stockCount > 0 ? `${stockCount} available` : "Currently out of stock"}. ${deliveryCopy.ssrSummarySentenceEn}`
            : `商品编号：${toPublicMerchantSku(product.slug, product.id)}。所属类目：${displayCategory || (deliveryCopy.kind === "shipping" ? "国际实体 SIM 卡服务" : "数字商品服务")}。售价：¥${Number(product.price ?? 0).toFixed(2)}${usdHint ? `（约合 ${usdHint}，仅供参考）` : ""}。库存状态：${stockCount > 0 ? `现货 ${stockCount} 件` : "暂缺货"}。${deliveryCopy.ssrSummarySentenceZh}`}
        </p>
        {displayDesc ? <p>{displayDesc.slice(0, 1200)}</p> : null}
      </article>
      {children}
    </InitialProductProvider>
  );
}
