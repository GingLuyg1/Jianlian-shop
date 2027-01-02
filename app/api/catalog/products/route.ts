import { NextResponse } from "next/server";

import { CACHE_REVALIDATE_SECONDS } from "@/lib/cache/cache-tags";
import { createSingletonTtlCache } from "@/lib/cache/server-memory-cache";
import { isDevPublicMirrorEnabled, proxyDevPublicMirrorJson } from "@/lib/dev/public-storefront-mirror";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import {
  buildEffectiveCategoryVisibility,
  filterEffectivelyVisibleCategories,
  isRetiredStorefrontProduct,
} from "@/lib/catalog/effective-category-visibility.mjs";
import {
  derivePublicCatalogSkuSummary,
  resolveMatchedSlugSkuPrice,
} from "@/lib/products/public-catalog-sku-summary.mjs";
import { extractDeliveryModeFromMetadata, isPreorderDeliveryMode } from "@/lib/products/delivery-and-stock";
import { isEsimZoneProduct, sanitizePublicEsimMeta } from "@/lib/products/esim-catalog.mjs";
import { scoreProductSearch } from "@/lib/catalog/catalog-search";
import { getProductCtrScoreMap, resolveProductCtrScore } from "@/lib/catalog/product-click-score";
import { toPublicProductSlug } from "@/lib/products/public-slug.mjs";

export const dynamic = "force-dynamic";

const PRODUCT_STATUSES = ["active", "sold_out"];
const SKU_STATUSES = ["active", "sold_out"];
const PRODUCT_PAGE_CHUNK = 1000;
const MAX_INTERNAL_PRODUCTS = 5000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type CategoryRow = {
  id: string;
  parent_id: string | null;
  level: number | null;
  name: string | null;
  slug: string | null;
  sort_order: number | null;
  is_active: boolean | null;
};

type ProductRow = {
  id: string;
  category_id: string | null;
  name: string | null;
  slug: string | null;
  short_description: string | null;
  price: number | string | null;
  original_price: number | string | null;
  stock: number | string | null;
  has_skus: boolean | null;
  delivery_type: string | null;
  status: string | null;
  image_url: string | null;
  sort_order: number | null;
  updated_at: string | null;
};

type SkuRow = {
  id: string;
  product_id: string | null;
  sku_code: string | null;
  sku_title: string | null;
  price: number | string | null;
  original_price: number | string | null;
  stock: number | string | null;
  status: string | null;
  delivery_type: string | null;
  image_url: string | null;
  sort_order: number | null;
};

type ProductView = ProductRow & {
  price: number;
  original_price: number | null;
  stock: number;
  category_path: string;
  has_skus: boolean;
  min_price: number;
  max_price: number;
  matched_sku_price?: number | null;
  effective_stock: number;
  sales_count: number;
  delivery_mode?: string | null;
  metadata?: Record<string, unknown> | null;
};

type CatalogSnapshot = {
  allCategories: CategoryRow[];
  allProducts: ProductRow[];
  skuMap: Map<string, SkuRow[]>;
  publicMetaByProduct: Map<string, PublicProductMetadata>;
};

const publicCatalogSnapshotCache = createSingletonTtlCache<CatalogSnapshot>({
  ttlMs: 300_000,
  staleWhileRevalidateMs: 900_000,
  namespaces: ["catalog"],
});

const verifiedOrderSalesCache = createSingletonTtlCache<Map<string, number>>({
  // Egress guard: display-only "sold" counters; 30 minutes is plenty fresh (was 2 minutes).
  ttlMs: 1_800_000,
  staleWhileRevalidateMs: 600_000,
  namespaces: ["catalog", "dashboard"],
});

function extractPublicProductMetadata(rawMeta: unknown): PublicProductMetadata | null {
  const mode = extractDeliveryModeFromMetadata(rawMeta);
  const metaObj =
    rawMeta && typeof rawMeta === "object" && !Array.isArray(rawMeta)
      ? (rawMeta as Record<string, unknown>)
      : null;
  const rawSub = typeof metaObj?.subcategory === "string" ? metaObj.subcategory.trim() : "";
  const subcategory = rawSub || null;
  const pinAllSubcategories = Boolean(metaObj?.pin_all_subcategories || metaObj?.pinned_top);
  const rawBoost = Number(metaObj?.sales_boost ?? metaObj?.salesCount ?? 0);
  const salesBoost = Number.isSafeInteger(rawBoost) && rawBoost > 0 ? rawBoost : 0;
  const esimMetaRaw = sanitizePublicEsimMeta(metaObj);
  const esimMeta = Object.keys(esimMetaRaw).length > 0 ? esimMetaRaw : null;
  if (!mode && !subcategory && !pinAllSubcategories && salesBoost <= 0 && !esimMeta) {
    return null;
  }
  return { deliveryMode: mode ?? null, subcategory, pinAllSubcategories, salesBoost, esimMeta };
}

async function loadPublicCatalogSnapshot(): Promise<CatalogSnapshot> {
  return publicCatalogSnapshotCache.getOrLoad(async () => {
    const service = getSupabaseServiceRoleClient();
    const supabase = service ?? getSupabaseServerClient();
    const includeMetadata = Boolean(service);
    const [categoriesRes, productsRes, allSkus] = await Promise.all([
      supabase
        .from("categories")
        .select("id,parent_id,level,name,slug,sort_order,is_active")
        .order("level", { ascending: true })
        .order("sort_order", { ascending: true }),
      loadAllProducts(supabase, [], includeMetadata),
      loadAllPublicSkus(supabase),
    ]);

    if (categoriesRes.error) throw categoriesRes.error;
    if (productsRes.error) throw productsRes.error;

    return {
      allCategories: (categoriesRes.data ?? []) as CategoryRow[],
      allProducts: (productsRes.data ?? []) as ProductRow[],
      skuMap: groupSkusByProduct(allSkus),
      publicMetaByProduct: productsRes.publicMetaByProduct,
    };
  });
}

async function loadAllPublicSkus(supabase: ReturnType<typeof getSupabaseServerClient>) {
  const fetchChunk = (offset: number) =>
    supabase
      .from("product_skus")
      .select("id,product_id,sku_code,sku_title,price,original_price,stock,status,delivery_type,image_url,sort_order")
      .in("status", SKU_STATUSES)
      .order("id", { ascending: true })
      .range(offset, offset + PRODUCT_PAGE_CHUNK - 1);

  const first = await fetchChunk(0);
  if (first.error) return [] as SkuRow[];
  const allSkus = ((first.data ?? []) as SkuRow[]).slice();
  if (allSkus.length < PRODUCT_PAGE_CHUNK) return allSkus;

  // Fetch remaining chunks in parallel batches of 4 to avoid sequential round-trip latency.
  for (let offset = PRODUCT_PAGE_CHUNK; offset < 20000; offset += PRODUCT_PAGE_CHUNK * 4) {
    const offsets: number[] = [];
    for (let i = 0; i < 4 && offset + i * PRODUCT_PAGE_CHUNK < 20000; i += 1) {
      offsets.push(offset + i * PRODUCT_PAGE_CHUNK);
    }
    const results = await Promise.all(offsets.map((off) => fetchChunk(off)));
    let reachedEnd = false;
    for (const res of results) {
      if (res.error) {
        reachedEnd = true;
        break;
      }
      const batch = (res.data ?? []) as SkuRow[];
      allSkus.push(...batch);
      if (batch.length < PRODUCT_PAGE_CHUNK) {
        reachedEnd = true;
        break;
      }
    }
    if (reachedEnd) break;
  }
  return allSkus;
}

let hasWarmOrderSalesSnapshot = false;

async function loadAllVerifiedOrderSales(): Promise<Map<string, number>> {
  const warmLoader = () =>
    verifiedOrderSalesCache.getOrLoad(async () => {
      const output = new Map<string, number>();
      const service = getSupabaseServiceRoleClient();
      if (!service) return output;
      try {
        const { data, error } = await service
          .from("order_items")
          .select("product_id,quantity,orders!inner(payment_status,refund_status)")
          .eq("orders.payment_status", "paid")
          .eq("orders.refund_status", "none")
          .limit(10000);
        if (error) return output;
        for (const row of data ?? []) {
          const productId = typeof row.product_id === "string" ? row.product_id : "";
          const quantity = Number(row.quantity ?? 0);
          if (!productId || !Number.isSafeInteger(quantity) || quantity <= 0) continue;
          output.set(productId, (output.get(productId) ?? 0) + quantity);
        }
        hasWarmOrderSalesSnapshot = true;
      } catch {
        return output;
      }
      return output;
    });

  if (!hasWarmOrderSalesSnapshot) {
    void warmLoader().catch(() => undefined);
    return new Map();
  }
  return warmLoader();
}

export async function GET(request: Request) {
  const requestId = crypto.randomUUID();

  try {
    const rateLimit = checkRateLimit("catalog_read", getRequestSourceKey(request));
    if (!rateLimit.allowed) return rateLimit.response!;

    if (isDevPublicMirrorEnabled()) {
      const mirrorUrl = new URL(request.url);
      return proxyDevPublicMirrorJson(`/api/catalog/products${mirrorUrl.search}`);
    }

    const url = new URL(request.url);
    const primaryCategoryId = normalizeCategoryId(url.searchParams.get("primaryCategoryId"));
    const secondaryCategoryId = normalizeCategoryId(url.searchParams.get("secondaryCategoryId"));
    const subcategoryFilter = normalizeSubcategory(url.searchParams.get("subcategory"));
    const sortMode = normalizeSortMode(url.searchParams.get("sort"));
    const inStockOnly = ["1", "true"].includes(String(url.searchParams.get("inStockOnly") ?? "").trim().toLowerCase());
    const esimZoneOnly = ["1", "true"].includes(String(url.searchParams.get("esimZone") ?? "").trim().toLowerCase());
    const keyword = normalizeSearch(url.searchParams.get("keyword"));
    const excludeId = normalizeToken(url.searchParams.get("excludeId"));
    const page = clampNumber(url.searchParams.get("page"), 1, 1, 100000);
    const pageSize = clampNumber(url.searchParams.get("pageSize"), 20, 1, 500);

    if (url.searchParams.get("primaryCategoryId") && !primaryCategoryId) {
      return productError("CATEGORY_ID_INVALID", "一级分类参数不正确", requestId, 400);
    }
    if (url.searchParams.get("secondaryCategoryId") && !secondaryCategoryId) {
      return productError("CATEGORY_ID_INVALID", "二级分类参数不正确", requestId, 400);
    }

    const snapshot = await loadPublicCatalogSnapshot();
    const allCategories = snapshot.allCategories;
    const categoryVisibility = buildEffectiveCategoryVisibility(allCategories);
    const categories = filterEffectivelyVisibleCategories(allCategories);
    const categoryMap = new Map(categories.map((category) => [category.id, category]));
    const categoryErrorMessage = validateCategorySelection(categoryMap, primaryCategoryId, secondaryCategoryId);
    if (categoryErrorMessage) {
      return productError("CATEGORY_NOT_FOUND", categoryErrorMessage, requestId, 404);
    }

    const categoryIds = resolveProductCategoryIds(categories, primaryCategoryId, secondaryCategoryId);
    if ((primaryCategoryId || secondaryCategoryId) && categoryIds.length === 0) {
      return productSuccess([], 0, page, pageSize, requestId);
    }
    const categoryIdSet = categoryIds.length > 0 ? new Set(categoryIds) : null;

    const products = snapshot.allProducts.filter((product) => {
      if (!product.category_id) return false;
      if (isRetiredStorefrontProduct(product)) return false;
      if (categoryVisibility.get(product.category_id) !== true) return false;
      if (categoryIdSet && !categoryIdSet.has(product.category_id)) return false;
      if (excludeId && product.id === excludeId) return false;
      return true;
    });

    const publicMetaByProduct = snapshot.publicMetaByProduct;
    // Extract all populated subcategories for the selected category BEFORE applying
    // subcategory/page slicing so the left sub-directory tree stays complete and stable
    // even when pageSize is 20.
    const availableSubcategories = extractPopulatedSubcategories(products, publicMetaByProduct);
    const filteredProducts = subcategoryFilter
      ? products.filter((product) =>
          matchSubcategory(product, publicMetaByProduct.get(product.id) ?? null, subcategoryFilter)
        )
      : products;
    const skuMap = snapshot.skuMap;
    const deliveryTypes = Array.from(
      new Set(filteredProducts.map((product) => product.delivery_type).filter((value): value is string => Boolean(value)))
    ).sort();

    const searchScoreByProduct = new Map<string, number>();
    let visible = filteredProducts
      .map((product) => enrichProduct(product, skuMap.get(product.id) ?? [], categoryMap, publicMetaByProduct.get(product.id) ?? null))
      .filter((product) => !esimZoneOnly || isEsimZoneProduct(product))
      .filter((product) => {
        if (!keyword) return true;
        const score = matchSearchScore(product, skuMap.get(product.id) ?? [], keyword);
        if (score > 0) {
          searchScoreByProduct.set(product.id, score);
          return true;
        }
        return false;
      })
      .filter((product) => !inStockOnly || !isProductOutOfStock(product));

    const orderSalesMap = await loadAllVerifiedOrderSales();
    const resolveSalesCount = (productId: string) =>
      (orderSalesMap.get(productId) ?? 0) + (publicMetaByProduct.get(productId)?.salesBoost ?? 0);

    if (sortMode === "sales") {
      visible = visible.map((product) => ({
        ...product,
        sales_count: resolveSalesCount(product.id),
      }));
    }

    const ctrByToken = sortMode === "recommended" ? await getProductCtrScoreMap() : null;

    visible.sort((a, b) => compareProducts(a, b, categoryMap, sortMode, keyword ? searchScoreByProduct : null, ctrByToken));

    const total = visible.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const from = (safePage - 1) * pageSize;
    const paged = visible.slice(from, from + pageSize);
    const pagedWithSales =
      sortMode === "sales"
        ? paged
        : paged.map((product) => ({
            ...product,
            sales_count: resolveSalesCount(product.id),
          }));

    return productSuccess(
      pagedWithSales,
      total,
      safePage,
      pageSize,
      requestId,
      totalPages,
      deliveryTypes,
      availableSubcategories
    );
  } catch (error) {
    console.error("[Catalog Products]", { requestId, message: safeErrorMessage(error) });
    return productError(
      isSchemaError(error) ? "PRODUCT_CATALOG_SCHEMA_MISSING" : "PRODUCT_LIST_FAILED",
      "商品读取失败，请稍后重试",
      requestId,
      500
    );
  }
}

async function loadAllProducts(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  categoryIds: string[],
  includeMetadata = false
) {
  const allRows: ProductRow[] = [];
  const publicMetaByProduct = new Map<string, PublicProductMetadata>();
  const selectCols = includeMetadata
    ? "id,category_id,name,slug,short_description,price,original_price,stock,has_skus,status,delivery_type,image_url,sort_order,updated_at,metadata"
    : "id,category_id,name,slug,short_description,price,original_price,stock,has_skus,status,delivery_type,image_url,sort_order,updated_at";

  const fetchChunk = (offset: number) => {
    let query = supabase
      .from("products")
      .select(selectCols)
      .in("status", PRODUCT_STATUSES)
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + PRODUCT_PAGE_CHUNK - 1);
    if (categoryIds.length > 0) query = query.in("category_id", categoryIds);
    return query;
  };

  const ingest = (batch: Array<ProductRow & { metadata?: unknown }>) => {
    for (const rawRow of batch) {
      const { metadata, ...cleanRow } = rawRow;
      allRows.push(cleanRow);
      if (includeMetadata && cleanRow.id) {
        const publicMeta = extractPublicProductMetadata(metadata);
        if (publicMeta) {
          publicMetaByProduct.set(cleanRow.id, publicMeta);
        }
      }
    }
  };

  const first = await fetchChunk(0);
  if (first.error) return { data: null, error: first.error, publicMetaByProduct };
  const firstBatch = (first.data ?? []) as unknown as Array<ProductRow & { metadata?: unknown }>;
  ingest(firstBatch);
  if (firstBatch.length < PRODUCT_PAGE_CHUNK) {
    return { data: allRows, error: null, publicMetaByProduct };
  }

  for (let offset = PRODUCT_PAGE_CHUNK; offset < MAX_INTERNAL_PRODUCTS; offset += PRODUCT_PAGE_CHUNK * 4) {
    const offsets: number[] = [];
    for (let i = 0; i < 4 && offset + i * PRODUCT_PAGE_CHUNK < MAX_INTERNAL_PRODUCTS; i += 1) {
      offsets.push(offset + i * PRODUCT_PAGE_CHUNK);
    }
    const results = await Promise.all(offsets.map((off) => fetchChunk(off)));
    let reachedEnd = false;
    for (const res of results) {
      if (res.error) return { data: null, error: res.error, publicMetaByProduct };
      const batch = (res.data ?? []) as unknown as Array<ProductRow & { metadata?: unknown }>;
      ingest(batch);
      if (batch.length < PRODUCT_PAGE_CHUNK) {
        reachedEnd = true;
        break;
      }
    }
    if (reachedEnd) break;
  }
  return { data: allRows, error: null, publicMetaByProduct };
}

type PublicProductMetadata = {
  deliveryMode: string | null;
  subcategory: string | null;
  pinAllSubcategories: boolean;
  salesBoost: number;
  esimMeta: Record<string, unknown> | null;
};

function groupSkusByProduct(skus: SkuRow[]) {
  const output = new Map<string, SkuRow[]>();

  for (const sku of skus) {
    if (!sku.product_id) continue;
    const current = output.get(sku.product_id) ?? [];
    current.push(sku);
    output.set(sku.product_id, current);
  }

  return output;
}

function enrichProduct(
  product: ProductRow,
  skus: SkuRow[],
  categoryMap: Map<string, CategoryRow>,
  publicMeta: PublicProductMetadata | null = null
): ProductView {
  const activeSkus = skus.filter((sku) => sku.status === "active" || sku.status === "sold_out");
  const { productHasSkus: hasSkus, minPrice, maxPrice, effectiveStock } =
    derivePublicCatalogSkuSummary(product, activeSkus);
  const matchedSkuPrice = resolveMatchedSlugSkuPrice(product, activeSkus);
  const preferredImage = activeSkus.find((sku) => sku.image_url)?.image_url ?? product.image_url;
  const deliveryType = activeSkus.find((sku) => sku.delivery_type)?.delivery_type ?? product.delivery_type ?? "manual";
  const deliveryMode = publicMeta?.deliveryMode ?? null;
  const subcategory = publicMeta?.subcategory ?? null;
  const pinAllSubcategories = Boolean(publicMeta?.pinAllSubcategories);
  const metadata: Record<string, unknown> = {};
  if (deliveryMode) metadata.delivery_mode = deliveryMode;
  if (subcategory) metadata.subcategory = subcategory;
  if (pinAllSubcategories) metadata.pin_all_subcategories = true;
  if (publicMeta?.esimMeta) Object.assign(metadata, publicMeta.esimMeta);

  return {
    ...product,
    name: product.name ?? "",
    slug: toPublicProductSlug(product.slug) || product.id,
    short_description: product.short_description ?? null,
    image_url: preferredImage ?? null,
    price: minPrice,
    original_price: product.original_price === null ? null : numberOrNull(product.original_price),
    stock: effectiveStock,
    delivery_type: deliveryType,
    delivery_mode: deliveryMode,
    metadata: Object.keys(metadata).length > 0 ? metadata : null,
    status: product.status ?? "draft",
    sort_order: Number(product.sort_order ?? 0),
    category_path: getCategoryPath(categoryMap, product.category_id),
    has_skus: hasSkus,
    min_price: minPrice,
    max_price: maxPrice,
    ...(matchedSkuPrice !== null ? { matched_sku_price: matchedSkuPrice } : {}),
    effective_stock: effectiveStock,
    sales_count: 0,
  };
}

function validateCategorySelection(
  categoryMap: Map<string, CategoryRow>,
  primaryCategoryId: string,
  secondaryCategoryId: string
) {
  if (primaryCategoryId) {
    const primary = categoryMap.get(primaryCategoryId);
    if (!primary || primary.level !== 1) return "一级分类不存在";
  }

  if (secondaryCategoryId) {
    const secondary = categoryMap.get(secondaryCategoryId);
    if (!secondary || secondary.level !== 2) return "二级分类不存在";
    if (primaryCategoryId && secondary.parent_id !== primaryCategoryId) {
      return "二级分类不属于当前一级分类";
    }
  }

  return "";
}

function resolveProductCategoryIds(categories: CategoryRow[], primaryCategoryId: string, secondaryCategoryId: string) {
  if (secondaryCategoryId) return [secondaryCategoryId];
  if (!primaryCategoryId) return [];

  const ids = new Set<string>([primaryCategoryId]);
  const walk = (parentId: string) => {
    categories
      .filter((category) => category.parent_id === parentId)
      .forEach((category) => {
        ids.add(category.id);
        walk(category.id);
      });
  };

  walk(primaryCategoryId);
  return Array.from(ids);
}

function matchSearchScore(product: ProductView, skus: SkuRow[], keyword: string) {
  return scoreProductSearch(
    {
      name: product.name,
      slug: product.slug,
      short_description: product.short_description,
      category_path: product.category_path,
      skuTexts: skus.flatMap((sku) => [sku.sku_code, sku.sku_title]),
    },
    keyword
  );
}

type CatalogSortMode = "recommended" | "sales" | "price_asc" | "price_desc" | "stock";

function normalizeSortMode(value: string | null): CatalogSortMode {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw === "sales" || raw === "price_asc" || raw === "price_desc" || raw === "stock") return raw;
  return "recommended";
}

function isProductOutOfStock(product: ProductView) {
  return (
    !isPreorderDeliveryMode(product.delivery_mode ?? product.delivery_type, product.metadata) &&
    (product.status === "sold_out" || product.effective_stock <= 0)
  );
}

function compareProducts(
  a: ProductView,
  b: ProductView,
  categories: Map<string, CategoryRow>,
  sortMode: CatalogSortMode = "recommended",
  searchScores: Map<string, number> | null = null,
  ctrByToken: Map<string, number> | null = null
) {
  const aOutOfStock = isProductOutOfStock(a);
  const bOutOfStock = isProductOutOfStock(b);
  const stockWeight = Number(aOutOfStock) - Number(bOutOfStock);
  if (stockWeight !== 0) return stockWeight;
  if (!searchScores && sortMode === "recommended") {
    const aPinned = Boolean(a.metadata?.pin_all_subcategories || a.metadata?.pinned_top);
    const bPinned = Boolean(b.metadata?.pin_all_subcategories || b.metadata?.pinned_top);
    const pinWeight = Number(bPinned) - Number(aPinned);
    if (pinWeight !== 0) return pinWeight;
    if (aPinned && bPinned) {
      const pinnedOrder = (a.sort_order ?? 0) - (b.sort_order ?? 0);
      if (pinnedOrder !== 0) return pinnedOrder;
    }
  }
  if (searchScores && sortMode === "recommended") {
    const scoreDiff = (searchScores.get(b.id) ?? 0) - (searchScores.get(a.id) ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
  }
  if (sortMode === "sales") {
    const salesDiff = (b.sales_count ?? 0) - (a.sales_count ?? 0);
    if (salesDiff !== 0) return salesDiff;
  } else if (sortMode === "price_asc") {
    const aPrice = Number.isFinite(a.min_price) ? a.min_price : a.price;
    const bPrice = Number.isFinite(b.min_price) ? b.min_price : b.price;
    const priceDiff = aPrice - bPrice;
    if (priceDiff !== 0) return priceDiff;
  } else if (sortMode === "price_desc") {
    const aPrice = Number.isFinite(a.min_price) ? a.min_price : a.price;
    const bPrice = Number.isFinite(b.min_price) ? b.min_price : b.price;
    const priceDiff = bPrice - aPrice;
    if (priceDiff !== 0) return priceDiff;
  } else if (sortMode === "stock") {
    const aStock = Math.max(0, Number(a.effective_stock ?? 0));
    const bStock = Math.max(0, Number(b.effective_stock ?? 0));
    const stockDiff = bStock - aStock;
    if (stockDiff !== 0) return stockDiff;
  }
  const aCategory = a.category_id ? categories.get(a.category_id) : undefined;
  const bCategory = b.category_id ? categories.get(b.category_id) : undefined;
  const aRoot = aCategory?.parent_id ? categories.get(aCategory.parent_id) : aCategory;
  const bRoot = bCategory?.parent_id ? categories.get(bCategory.parent_id) : bCategory;
  const categoryOrder = (aRoot?.sort_order ?? 0) - (bRoot?.sort_order ?? 0)
    || (aCategory?.sort_order ?? 0) - (bCategory?.sort_order ?? 0);
  if (categoryOrder !== 0) return categoryOrder;
  const productOrder = (a.sort_order ?? 0) - (b.sort_order ?? 0);
  if (productOrder !== 0) return productOrder;
  if (sortMode === "recommended" && ctrByToken && ctrByToken.size > 0) {
    const ctrDiff = resolveProductCtrScore(b, ctrByToken) - resolveProductCtrScore(a, ctrByToken);
    if (ctrDiff !== 0) return ctrDiff;
  }
  const updatedAt = (Date.parse(b.updated_at ?? "") || 0) - (Date.parse(a.updated_at ?? "") || 0);
  if (updatedAt !== 0) return updatedAt;
  return a.id.localeCompare(b.id);
}

function extractPopulatedSubcategories(
  products: ProductRow[],
  publicMetaByProduct: Map<string, PublicProductMetadata>
): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const product of products) {
    const meta = publicMetaByProduct.get(product.id);
    const label = (meta?.subcategory || extractShortDescriptionSubcategory(product.short_description) || "").trim();
    if (!label) continue;
    const norm = normalizeSubcategory(label);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    list.push(label);
  }
  return list;
}

function productSuccess(
  products: ProductView[],
  total: number,
  page: number,
  pageSize: number,
  requestId: string,
  totalPages = Math.max(1, Math.ceil(total / pageSize)),
  deliveryTypes: string[] = [],
  availableSubcategories: string[] = []
) {
  const response = NextResponse.json({
    success: true,
    data: { products, total, page, pageSize, totalPages, deliveryTypes, availableSubcategories },
    request_id: requestId,
  });

  response.headers.set(
    "Cache-Control",
    `public, max-age=${CACHE_REVALIDATE_SECONDS.publicCatalog}, s-maxage=60, stale-while-revalidate=120`
  );

  return response;
}

function productError(code: string, message: string, requestId: string, status: number) {
  return NextResponse.json(
    {
      success: false,
      error: { code, message, request_id: requestId },
    },
    { status }
  );
}

function getCategoryPath(categoryMap: Map<string, CategoryRow>, categoryId: string | null) {
  if (!categoryId) return "";

  const path: string[] = [];
  const seen = new Set<string>();
  let current = categoryMap.get(categoryId) ?? null;

  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current.name ?? "");
    current = current.parent_id ? categoryMap.get(current.parent_id) ?? null : null;
  }

  return path.filter(Boolean).join(" / ");
}

function normalizeCategoryId(value: string | null) {
  const text = (value ?? "").trim();
  if (!text) return "";
  return UUID_PATTERN.test(text) ? text : "";
}

function normalizeSubcategory(value: string | null | undefined) {
  return String(value ?? "")
    .trim()
    .replace(/[｢「『]/g, "「")
    .replace(/[｣」』]/g, "」")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .slice(0, 80);
}

function extractShortDescriptionSubcategory(shortDescription: string | null | undefined) {
  const raw = String(shortDescription ?? "").trim();
  const match = raw.match(/^【([^】]{1,60})】/);
  return match?.[1]?.trim() ?? "";
}

function matchSubcategory(
  product: ProductRow,
  publicMeta: PublicProductMetadata | null,
  normalizedFilter: string
) {
  if (!normalizedFilter) return true;
  if (publicMeta?.pinAllSubcategories) return true;
  const fromMeta = normalizeSubcategory(publicMeta?.subcategory);
  if (fromMeta && fromMeta === normalizedFilter) return true;
  const fromDesc = normalizeSubcategory(extractShortDescriptionSubcategory(product.short_description));
  if (fromDesc && fromDesc === normalizedFilter) return true;
  return false;
}

function normalizeSearch(value: string | null) {
  return (value ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
}

function normalizeToken(value: string | null) {
  return (value ?? "").trim().replace(/[^\w-]/g, "").slice(0, 80);
}

function clampNumber(value: string | null, fallback: number, min: number, max: number) {
  const next = Number(value);
  if (!Number.isFinite(next)) return fallback;
  return Math.min(Math.max(Math.trunc(next), min), max);
}

function numberOrZero(value: unknown) {
  const next = Number(value);
  return Number.isFinite(next) ? next : 0;
}

function numberOrNull(value: unknown) {
  const next = Number(value);
  return Number.isFinite(next) ? next : null;
}

function safeErrorMessage(error: unknown) {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message?: unknown }).message ?? "");
  }
  return String(error ?? "");
}

function isSchemaError(error: unknown) {
  const message = safeErrorMessage(error);
  const code =
    error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code ?? "") : "";

  return /schema cache|Could not find the table|product_skus|categories|products/i.test(message) ||
    ["42P01", "42703", "PGRST205"].includes(code);
}
