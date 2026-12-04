import { NextResponse } from "next/server";

import { CACHE_REVALIDATE_SECONDS } from "@/lib/cache/cache-tags";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import {
  buildEffectiveCategoryVisibility,
  filterEffectivelyVisibleCategories,
} from "@/lib/catalog/effective-category-visibility.mjs";
import { derivePublicCatalogSkuSummary } from "@/lib/products/public-catalog-sku-summary.mjs";
import { extractDeliveryModeFromMetadata, isPreorderDeliveryMode } from "@/lib/products/delivery-and-stock";
import { scoreProductSearch } from "@/lib/catalog/catalog-search";
import { getProductCtrScoreMap, resolveProductCtrScore } from "@/lib/catalog/product-click-score";

export const dynamic = "force-dynamic";

const PRODUCT_STATUSES = ["active", "sold_out"];
const SKU_STATUSES = ["active", "sold_out"];
const PRODUCT_PAGE_CHUNK = 1000;
const MAX_INTERNAL_PRODUCTS = 5000;
const IN_QUERY_CHUNK_SIZE = 80;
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
  effective_stock: number;
  sales_count: number;
  delivery_mode?: string | null;
  metadata?: Record<string, unknown> | null;
};

export async function GET(request: Request) {
  const requestId = crypto.randomUUID();

  try {
    const rateLimit = checkRateLimit("catalog_read", getRequestSourceKey(request));
    if (!rateLimit.allowed) return rateLimit.response!;

    const url = new URL(request.url);
    const primaryCategoryId = normalizeCategoryId(url.searchParams.get("primaryCategoryId"));
    const secondaryCategoryId = normalizeCategoryId(url.searchParams.get("secondaryCategoryId"));
    const subcategoryFilter = normalizeSubcategory(url.searchParams.get("subcategory"));
    const sortMode = normalizeSortMode(url.searchParams.get("sort"));
    const inStockOnly = ["1", "true"].includes(String(url.searchParams.get("inStockOnly") ?? "").trim().toLowerCase());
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

    const supabase = getSupabaseServerClient();
    // A valid secondary UUID already determines the product filter. Start its
    // RLS-protected, public-status read alongside category validation; never
    // use these rows or read SKUs before the visibility/parent checks below.
    // Capture speculative failures so invalid categories keep their 404 and
    // early returns cannot leave an unhandled rejected request.
    const secondaryProductRead = secondaryCategoryId
      ? Promise.resolve().then(() => loadAllProducts(supabase, [secondaryCategoryId]))
        .catch((error: unknown) => ({ data: null, error }))
      : null;
    const { data: categoryRows, error: categoryError } = await supabase
      .from("categories")
      .select("id,parent_id,level,name,slug,sort_order,is_active")
      .order("level", { ascending: true })
      .order("sort_order", { ascending: true });

    if (categoryError) throw categoryError;

    const allCategories = (categoryRows ?? []) as CategoryRow[];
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

    const { data: productRows, error: productErrorResult } = await (secondaryProductRead ?? loadAllProducts(supabase, categoryIds));
    if (productErrorResult) throw productErrorResult;

    const products = ((productRows ?? []) as ProductRow[]).filter((product) => {
      if (!product.category_id) return false;
      if (categoryVisibility.get(product.category_id) !== true) return false;
      if (excludeId && product.id === excludeId) return false;
      return true;
    });

    const productIds = products.map((product) => product.id);
    let filteredProducts = products;
    let publicMetaByProduct: Map<string, PublicProductMetadata>;
    let skuRows: SkuRow[];

    if (subcategoryFilter) {
      publicMetaByProduct = await loadPublicProductMetadata(productIds);
      filteredProducts = products.filter((product) =>
        matchSubcategory(product, publicMetaByProduct.get(product.id) ?? null, subcategoryFilter)
      );
      skuRows = await loadSkus(supabase, filteredProducts.map((product) => product.id));
    } else {
      [skuRows, publicMetaByProduct] = await Promise.all([
        loadSkus(supabase, productIds),
        loadPublicProductMetadata(productIds),
      ]);
    }
    const skuMap = groupSkusByProduct(skuRows);
    const deliveryTypes = Array.from(
      new Set(filteredProducts.map((product) => product.delivery_type).filter((value): value is string => Boolean(value)))
    ).sort();

    const searchScoreByProduct = new Map<string, number>();
    let visible = filteredProducts
      .map((product) => enrichProduct(product, skuMap.get(product.id) ?? [], categoryMap, publicMetaByProduct.get(product.id) ?? null))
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

    let salesCountByProduct: Map<string, number> | null = null;
    if (sortMode === "sales") {
      salesCountByProduct = await loadVerifiedSalesCounts(visible.map((product) => product.id));
      visible = visible.map((product) => ({
        ...product,
        sales_count: salesCountByProduct?.get(product.id) ?? 0,
      }));
    }

    const ctrByToken = sortMode === "recommended" ? await getProductCtrScoreMap() : null;

    visible.sort((a, b) => compareProducts(a, b, categoryMap, sortMode, keyword ? searchScoreByProduct : null, ctrByToken));

    const total = visible.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const from = (safePage - 1) * pageSize;
    const paged = visible.slice(from, from + pageSize);
    const pagedWithSales = salesCountByProduct
      ? paged
      : await (async () => {
          const counts = await loadVerifiedSalesCounts(paged.map((product) => product.id));
          return paged.map((product) => ({
            ...product,
            sales_count: counts.get(product.id) ?? 0,
          }));
        })();

    return productSuccess(pagedWithSales, total, safePage, pageSize, requestId, totalPages, deliveryTypes);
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

async function loadAllProducts(supabase: ReturnType<typeof getSupabaseServerClient>, categoryIds: string[]) {
  const allRows: ProductRow[] = [];
  for (let offset = 0; offset < MAX_INTERNAL_PRODUCTS; offset += PRODUCT_PAGE_CHUNK) {
    let query = supabase
      .from("products")
      .select("id,category_id,name,slug,short_description,price,original_price,stock,has_skus,status,delivery_type,image_url,sort_order,updated_at")
      .in("status", PRODUCT_STATUSES)
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + PRODUCT_PAGE_CHUNK - 1);

    if (categoryIds.length > 0) query = query.in("category_id", categoryIds);
    const { data, error } = await query;
    if (error) return { data: null, error };
    const batch = (data ?? []) as ProductRow[];
    allRows.push(...batch);
    if (batch.length < PRODUCT_PAGE_CHUNK) break;
  }
  return { data: allRows, error: null };
}

async function loadSkus(supabase: ReturnType<typeof getSupabaseServerClient>, productIds: string[]) {
  if (productIds.length === 0) return [];

  try {
    // When loading a large catalog slice (e.g. "全部商品" or "数字 / 社媒账号"),
    // paginating product_skus in 1000-row pages takes ~4 queries instead of 25-30 .in() queries.
    if (productIds.length > IN_QUERY_CHUNK_SIZE * 4) {
      const idSet = new Set(productIds);
      const matched: SkuRow[] = [];
      for (let offset = 0; offset < 20000; offset += PRODUCT_PAGE_CHUNK) {
        const { data, error } = await supabase
          .from("product_skus")
          .select("id,product_id,sku_code,sku_title,price,original_price,stock,status,delivery_type,image_url,sort_order")
          .in("status", SKU_STATUSES)
          .order("id", { ascending: true })
          .range(offset, offset + PRODUCT_PAGE_CHUNK - 1);
        if (error) break;
        const batch = (data ?? []) as SkuRow[];
        for (const row of batch) {
          if (row.product_id && idSet.has(row.product_id)) {
            matched.push(row);
          }
        }
        if (batch.length < PRODUCT_PAGE_CHUNK) break;
      }
      return matched;
    }

    const chunks: string[][] = [];
    for (let i = 0; i < productIds.length; i += IN_QUERY_CHUNK_SIZE) {
      chunks.push(productIds.slice(i, i + IN_QUERY_CHUNK_SIZE));
    }
    const results = await Promise.all(
      chunks.map(async (chunk) => {
        const { data, error } = await supabase
          .from("product_skus")
          .select("id,product_id,sku_code,sku_title,price,original_price,stock,status,delivery_type,image_url,sort_order")
          .in("product_id", chunk)
          .in("status", SKU_STATUSES)
          .limit(1000);
        if (error) return [] as SkuRow[];
        return (data ?? []) as SkuRow[];
      })
    );
    return results.flat();
  } catch {
    return [];
  }
}

type PublicProductMetadata = {
  deliveryMode: string | null;
  subcategory: string | null;
  pinAllSubcategories: boolean;
};

async function loadPublicProductMetadata(productIds: string[]) {
  const output = new Map<string, PublicProductMetadata>();
  if (productIds.length === 0) return output;
  const service = getSupabaseServiceRoleClient();
  if (!service) return output;

  const consumeRows = (rows: Array<{ id?: unknown; metadata?: unknown }>, idSet?: Set<string>) => {
    for (const row of rows) {
      const pid = typeof row.id === "string" ? row.id : "";
      if (!pid || (idSet && !idSet.has(pid))) continue;
      const mode = extractDeliveryModeFromMetadata(row.metadata);
      const metaObj =
        row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, unknown>)
          : null;
      const rawSub = typeof metaObj?.subcategory === "string" ? metaObj.subcategory.trim() : "";
      const subcategory = rawSub || null;
      const pinAllSubcategories = Boolean(metaObj?.pin_all_subcategories || metaObj?.pinned_top);
      if (mode || subcategory || pinAllSubcategories) {
        output.set(pid, { deliveryMode: mode ?? null, subcategory, pinAllSubcategories });
      }
    }
  };

  try {
    if (productIds.length > IN_QUERY_CHUNK_SIZE * 4) {
      const idSet = new Set(productIds);
      for (let offset = 0; offset < MAX_INTERNAL_PRODUCTS; offset += PRODUCT_PAGE_CHUNK) {
        const { data, error } = await service
          .from("products")
          .select("id,metadata")
          .in("status", PRODUCT_STATUSES)
          .order("id", { ascending: true })
          .range(offset, offset + PRODUCT_PAGE_CHUNK - 1);
        if (error) break;
        const batch = (data ?? []) as Array<{ id?: unknown; metadata?: unknown }>;
        consumeRows(batch, idSet);
        if (batch.length < PRODUCT_PAGE_CHUNK) break;
      }
      return output;
    }

    const chunks: string[][] = [];
    for (let i = 0; i < productIds.length; i += IN_QUERY_CHUNK_SIZE) {
      chunks.push(productIds.slice(i, i + IN_QUERY_CHUNK_SIZE));
    }
    await Promise.all(
      chunks.map(async (chunk) => {
        const { data } = await service
          .from("products")
          .select("id,metadata")
          .in("id", chunk);
        consumeRows((data ?? []) as Array<{ id?: unknown; metadata?: unknown }>);
      })
    );
  } catch {
    // Best-effort public metadata enrichment
  }
  return output;
}


async function loadVerifiedSalesCounts(productIds: string[]) {
  const output = new Map<string, number>();
  if (productIds.length === 0) return output;

  const service = getSupabaseServiceRoleClient();
  if (!service) return output;

  try {
    const chunks: string[][] = [];
    for (let i = 0; i < productIds.length; i += IN_QUERY_CHUNK_SIZE) {
      chunks.push(productIds.slice(i, i + IN_QUERY_CHUNK_SIZE));
    }

    await Promise.all(
      chunks.map(async (chunk) => {
        const [{ data, error }, { data: metaRows }] = await Promise.all([
          service
            .from("order_items")
            .select("product_id,quantity,orders!inner(payment_status,refund_status)")
            .in("product_id", chunk)
            .eq("orders.payment_status", "paid")
            .eq("orders.refund_status", "none")
            .limit(10000),
          service
            .from("products")
            .select("id,metadata")
            .in("id", chunk),
        ]);

        for (const mRow of metaRows ?? []) {
          const pid = typeof mRow.id === "string" ? mRow.id : "";
          const meta = mRow.metadata && typeof mRow.metadata === "object" && !Array.isArray(mRow.metadata)
            ? (mRow.metadata as Record<string, unknown>)
            : null;
          const boost = Number(meta?.sales_boost ?? meta?.salesCount ?? 0);
          if (pid && Number.isSafeInteger(boost) && boost > 0) {
            output.set(pid, (output.get(pid) ?? 0) + boost);
          }
        }

        if (error) return;

        for (const row of data ?? []) {
          const productId = typeof row.product_id === "string" ? row.product_id : "";
          const quantity = Number(row.quantity ?? 0);
          if (!productId || !Number.isSafeInteger(quantity) || quantity <= 0) continue;
          output.set(productId, (output.get(productId) ?? 0) + quantity);
        }
      })
    );
  } catch {
    return output;
  }

  return output;
}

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
  const preferredImage = activeSkus.find((sku) => sku.image_url)?.image_url ?? product.image_url;
  const deliveryType = activeSkus.find((sku) => sku.delivery_type)?.delivery_type ?? product.delivery_type ?? "manual";
  const deliveryMode = publicMeta?.deliveryMode ?? null;
  const subcategory = publicMeta?.subcategory ?? null;
  const pinAllSubcategories = Boolean(publicMeta?.pinAllSubcategories);
  const metadata: Record<string, unknown> = {};
  if (deliveryMode) metadata.delivery_mode = deliveryMode;
  if (subcategory) metadata.subcategory = subcategory;
  if (pinAllSubcategories) metadata.pin_all_subcategories = true;

  return {
    ...product,
    name: product.name ?? "",
    slug: product.slug ?? "",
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
  if (!searchScores) {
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
  if (sortMode === "recommended" && ctrByToken && ctrByToken.size > 0) {
    const ctrDiff = resolveProductCtrScore(b, ctrByToken) - resolveProductCtrScore(a, ctrByToken);
    if (ctrDiff !== 0) return ctrDiff;
  } else if (sortMode === "sales") {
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
  const updatedAt = (Date.parse(b.updated_at ?? "") || 0) - (Date.parse(a.updated_at ?? "") || 0);
  if (updatedAt !== 0) return updatedAt;
  return a.id.localeCompare(b.id);
}

function productSuccess(
  products: ProductView[],
  total: number,
  page: number,
  pageSize: number,
  requestId: string,
  totalPages = Math.max(1, Math.ceil(total / pageSize)),
  deliveryTypes: string[] = []
) {
  const response = NextResponse.json({
    success: true,
    data: { products, total, page, pageSize, totalPages, deliveryTypes },
    request_id: requestId,
  });

  response.headers.set(
    "Cache-Control",
    `public, max-age=${CACHE_REVALIDATE_SECONDS.publicCatalog}, stale-while-revalidate=30`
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
