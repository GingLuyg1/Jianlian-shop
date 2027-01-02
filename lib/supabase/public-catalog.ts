import { getSupabaseBrowserClient, hasSupabaseConfig } from "@/lib/supabase/client";
import { fetchWithTimeout } from "@/lib/network/fetch-with-timeout";
import { getPublicDeliveryLabel, getPublicStockDisplay } from "@/lib/products/delivery-and-stock";
import {
  getDbProductSlugCandidates,
  pickPreferredProductRowBySlugCandidates,
  sanitizePublicSkuCode,
  toPublicProductSlug,
} from "@/lib/products/public-slug.mjs";
import {
  buildEffectiveCategoryVisibility,
  filterEffectivelyVisibleCategories,
  isCategoryIndividuallyEnabled,
  isProductEffectivelyVisible,
  isRetiredStorefrontProduct,
} from "@/lib/catalog/effective-category-visibility.mjs";
import { sanitizePublicEsimMeta } from "@/lib/products/esim-catalog.mjs";
import type {
  DeliveryMethod,
  Product,
  ProductCategory,
  ProductType,
  StockStatus,
} from "@/lib/types";
import type { PublicProductValueAddedService } from "@/lib/addons/value-added-service";

export const FRONTEND_ACTIVE_PRODUCT_STATUS = "active";
export const FRONTEND_VISIBLE_PRODUCT_STATUSES = ["active", "sold_out"];

export type PublicCategorySubcategoryItem = {
  name: string;
  slug: string;
  sort_order: number;
};

export type PublicCategory = {
  id: string;
  parent_id: string | null;
  level: 1 | 2 | 3;
  name: string;
  slug: string;
  icon: string | null;
  description: string | null;
  sort_order: number;
  status?: string | null;
  is_active?: boolean | null;
  metadata?: { subcategories?: PublicCategorySubcategoryItem[] } | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type PublicProductRow = {
  id: string;
  category_id: string | null;
  name: string;
  slug: string;
  short_description: string | null;
  description: string | null;
  image_url: string | null;
  price: number;
  original_price: number | null;
  stock: number;
  has_skus: boolean;
  delivery_type: string;
  status: string;
  sort_order: number;
  sales_count?: number | null;
  metadata: Record<string, unknown> | null;
  created_at: string | null;
  updated_at: string | null;
};

export type PublicCatalogProductRow = PublicProductRow & {
  category_path?: string | null;
  min_price?: number | null;
  max_price?: number | null;
  matched_sku_price?: number | null;
  effective_stock?: number | null;
  sales_count?: number | null;
};

export type PublicProductSkuRow = {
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
  metadata: Record<string, unknown> | null;
};

export type PublicProductDetail = {
  product: PublicProductRow;
  skus: PublicProductSkuRow[];
  sku_error?: string | null;
  valueAddedServices?: PublicProductValueAddedService[];
};

export type CatalogProductQuery = {
  primaryCategoryId?: string;
  secondaryCategoryId?: string;
  subcategory?: string;
  sort?: "recommended" | "sales" | "price_asc" | "price_desc" | "stock";
  inStockOnly?: boolean;
  keyword?: string;
  page?: number;
  pageSize?: number;
  excludeId?: string;
};

export type CatalogProductResult = {
  products: PublicCatalogProductRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  deliveryTypes: string[];
  availableSubcategories?: string[];
};

type CatalogProductResponse =
  | { success: true; data: CatalogProductResult; request_id: string }
  | { success: false; error: { code: string; message: string; request_id: string } };

export type PublicCatalogConfig = {
  productCategory: ProductCategory;
  primarySlugs: string[];
  primaryNames: string[];
};

const productSelect =
  "id,category_id,name,slug,short_description,description,image_url,price,original_price,stock,has_skus,delivery_type,status,sort_order,created_at,updated_at";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function normalizeNumber(value: unknown, fallback = 0) {
  const next = Number(value);
  return Number.isFinite(next) ? next : fallback;
}

// This DTO is also used by the unauthenticated detail Route Handler. Never
// forward arbitrary metadata: supplier candidates, costs and audit are private.
// Browser-side queries above omit the raw JSON column entirely. Data API grants
// still require a separate database-level release gate (RLS is row-level only).
export function publicProductMetadata(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const field of ["category", "category_slug", "subcategory", "subcategory_slug", "category_path", "delivery_mode"]) {
    const item = source[field];
    if (typeof item === "string" && item.length <= 512) result[field] = item;
  }
  const salesBoost = Number(source.sales_boost ?? source.salesCount ?? 0);
  if (Number.isFinite(salesBoost) && salesBoost > 0) {
    result.sales_boost = Math.trunc(salesBoost);
  }
  const safeEsimMeta = sanitizePublicEsimMeta(source);
  Object.assign(result, safeEsimMeta);
  return Object.keys(result).length ? result : null;
}

export function parseCategorySubcategories(metadataValue: unknown, descriptionValue?: string | null): PublicCategorySubcategoryItem[] {
  const fromMeta =
    metadataValue && typeof metadataValue === "object" && !Array.isArray(metadataValue)
      ? (metadataValue as Record<string, unknown>).subcategories
      : null;
  if (Array.isArray(fromMeta) && fromMeta.length > 0) {
    const items: PublicCategorySubcategoryItem[] = [];
    for (let i = 0; i < fromMeta.length; i++) {
      const entry = fromMeta[i];
      if (typeof entry === "string" && entry.trim()) {
        const name = entry.trim();
        items.push({ name, slug: name, sort_order: (i + 1) * 10 });
      } else if (entry && typeof entry === "object" && !Array.isArray(entry)) {
        const rec = entry as Record<string, unknown>;
        const name = typeof rec.name === "string" ? rec.name.trim() : "";
        if (!name) continue;
        const slug = typeof rec.slug === "string" && rec.slug.trim() ? rec.slug.trim() : name;
        const sortOrder = Number.isFinite(Number(rec.sort_order)) ? Number(rec.sort_order) : (i + 1) * 10;
        items.push({ name, slug, sort_order: sortOrder });
      }
    }
    if (items.length > 0) return items.sort((a, b) => a.sort_order - b.sort_order);
  }
  if (typeof descriptionValue === "string" && descriptionValue.includes("[SUBCATEGORIES:")) {
    const match = descriptionValue.match(/\[SUBCATEGORIES:([^\]]+)\]/);
    if (match?.[1]) {
      return match[1]
        .split("|")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((name, idx) => ({ name, slug: name, sort_order: (idx + 1) * 10 }));
    }
  }
  return [];
}

function normalizeCategory(row: Record<string, unknown>): PublicCategory {
  const rawLevel = normalizeNumber(row.level, 1);
  const subcategories = parseCategorySubcategories(row.metadata, row.description ? String(row.description) : null);
  return {
    id: String(row.id),
    parent_id: row.parent_id ? String(row.parent_id) : null,
    level: rawLevel === 2 || rawLevel === 3 ? rawLevel : 1,
    name: String(row.name ?? ""),
    slug: String(row.slug ?? ""),
    icon: row.icon ? String(row.icon) : null,
    description: row.description ? String(row.description) : null,
    sort_order: normalizeNumber(row.sort_order),
    status: row.status ? String(row.status) : null,
    is_active: typeof row.is_active === "boolean" ? Boolean(row.is_active) : null,
    ...(subcategories.length > 0 ? { metadata: { subcategories } } : {}),
    created_at: row.created_at ? String(row.created_at) : null,
    updated_at: row.updated_at ? String(row.updated_at) : null,
  };
}

export function normalizePublicProduct(row: Record<string, unknown>): PublicProductRow {
  const rawSlug = String(row.slug ?? "");
  return {
    id: String(row.id),
    category_id: row.category_id ? String(row.category_id) : null,
    name: String(row.name ?? ""),
    slug: toPublicProductSlug(rawSlug),
    short_description: row.short_description ? String(row.short_description) : null,
    description: row.description ? String(row.description) : null,
    image_url: row.image_url ? String(row.image_url) : null,
    price: normalizeNumber(row.price),
    original_price:
      row.original_price === null || row.original_price === undefined
        ? null
        : normalizeNumber(row.original_price),
    stock: normalizeNumber(row.stock),
    has_skus: row.has_skus === true,
    delivery_type: row.delivery_type ? String(row.delivery_type) : "manual",
    status: row.status ? String(row.status) : "draft",
    sort_order: normalizeNumber(row.sort_order),
    ...(typeof row.sales_count === "number" && Number.isFinite(row.sales_count) ? { sales_count: row.sales_count } : {}),
    metadata: publicProductMetadata(row.metadata),
    created_at: row.created_at ? String(row.created_at) : null,
    updated_at: row.updated_at ? String(row.updated_at) : null,
  };
}

export function normalizePublicSku(row: Record<string, unknown>): PublicProductSkuRow {
  return {
    id: String(row.id),
    product_id: String(row.product_id),
    sku_code: sanitizePublicSkuCode(row.sku_code ? String(row.sku_code) : null),
    sku_title: row.sku_title ? String(row.sku_title) : null,
    price: normalizeNumber(row.price),
    original_price:
      row.original_price === null || row.original_price === undefined
        ? null
        : normalizeNumber(row.original_price),
    stock: normalizeNumber(row.stock),
    status: row.status ? String(row.status) : "draft",
    delivery_type: row.delivery_type ? String(row.delivery_type) : null,
    image_url: row.image_url ? String(row.image_url) : null,
    sort_order: normalizeNumber(row.sort_order),
    metadata: null,
  };
}

export function getErrorText(error: unknown, fallback = "操作失败，请稍后重试") {
  console.error("[Public Catalog]", error);
  return fallback;
}

export function isPublicCategoryEnabled(category: PublicCategory) {
  return isCategoryIndividuallyEnabled(category);
}

async function fetchPublicCategoriesFromSameOrigin(): Promise<PublicCategory[]> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch("/api/catalog/categories", {
        headers: { Accept: "application/json" },
      });
      const payload = (await response.json().catch(() => null)) as { categories?: unknown[] } | null;
      const rawCategories = payload?.categories;
      if (response.ok && Array.isArray(rawCategories)) {
        return filterEffectivelyVisibleCategories(
          (rawCategories as Array<Record<string, unknown>>).map(normalizeCategory)
        );
      }
      lastError = new Error(`same-origin categories status ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    if (attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 260));
    }
  }
  throw lastError ?? new Error("同域名分类读取失败");
}

export async function listPublicCategories() {
  if (process.env.NODE_ENV === "development" && !hasSupabaseConfig()) {
    const response = await fetch("/api/dev/public-categories", { cache: "no-store" });
    const payload = (await response.json().catch(() => null)) as { categories?: unknown[] } | null;
    const rawCategories = payload?.categories;
    if (!response.ok || !Array.isArray(rawCategories)) {
      throw new Error("分类读取失败，请检查本地开发公开镜像连接");
    }
    return filterEffectivelyVisibleCategories(
      (rawCategories as Array<Record<string, unknown>>).map(normalizeCategory)
    );
  }

  if (typeof window !== "undefined") {
    try {
      return await fetchPublicCategoriesFromSameOrigin();
    } catch (sameOriginError) {
      if (!hasSupabaseConfig()) {
        throw new Error(getErrorText(sameOriginError, "分类读取失败，请稍后重试"));
      }
      // Fall back to direct browser client only if same-origin API is unavailable.
      console.warn("[Public Catalog] same-origin /api/catalog/categories failed, falling back", sameOriginError);
    }
  }

  const { data, error } = await getSupabaseBrowserClient()
    .from("categories")
    .select("*")
    .order("level", { ascending: true })
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  if (error) throw new Error(getErrorText(error, "分类读取失败，请稍后重试"));

  return filterEffectivelyVisibleCategories(
    ((data ?? []) as Array<Record<string, unknown>>).map(normalizeCategory)
  );
}

export async function listActiveProductsByCategory(categoryId: string) {
  return listActiveProductsByCategoryIds([categoryId]);
}

export async function listActiveProductsByCategoryIds(categoryIds: string[]) {
  const categories = await listPublicCategories();
  const visibleIds = new Set(categories.map((category) => category.id));
  const ids = Array.from(new Set(categoryIds.filter((id) => Boolean(id) && visibleIds.has(id))));
  if (ids.length === 0) return [];

  const { data, error } = await getSupabaseBrowserClient()
    .from("products")
    .select(productSelect)
    .in("category_id", ids)
    .in("status", FRONTEND_VISIBLE_PRODUCT_STATUSES)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false });

  if (error) throw new Error(getErrorText(error, "商品读取失败，请检查 RLS 读取策略"));

  return ((data ?? []) as Array<Record<string, unknown>>)
    .map(normalizePublicProduct)
    .filter((product) => !isRetiredStorefrontProduct(product));
}

export async function searchPublicCatalogProducts(
  query: CatalogProductQuery,
  options: { signal?: AbortSignal } = {}
) {
  const params = new URLSearchParams();
  if (query.primaryCategoryId) params.set("primaryCategoryId", query.primaryCategoryId);
  if (query.secondaryCategoryId) params.set("secondaryCategoryId", query.secondaryCategoryId);
  if (query.subcategory?.trim()) params.set("subcategory", query.subcategory.trim());
  if (query.sort && query.sort !== "recommended") params.set("sort", query.sort);
  if (query.inStockOnly) params.set("inStockOnly", "true");
  if (query.keyword?.trim()) params.set("keyword", query.keyword.trim());
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  if (query.excludeId) params.set("excludeId", query.excludeId);

  const CATALOG_REQUEST_TIMEOUT_MS = 10_000;
  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => {
    controller.abort(options.signal?.reason);
  };
  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort(options.signal.reason);
    } else {
      options.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error("CATALOG_TIMEOUT"));
  }, CATALOG_REQUEST_TIMEOUT_MS);

  // The page cache already deduplicates requests and enforces its freshness window.
  let response: Response;
  let payload: CatalogProductResponse | null;
  try {
    response = await fetch(`/api/catalog/products?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    });
    payload = (await response.json().catch(() => null)) as CatalogProductResponse | null;
  } catch (err) {
    if (timedOut) {
      throw new Error("商品加载超时，请点击重试");
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
    if (options.signal) {
      options.signal.removeEventListener("abort", onExternalAbort);
    }
  }

  if (!response.ok || !payload?.success) {
    const errorPayload = payload && !payload.success ? payload.error : null;
    const requestId = errorPayload?.request_id ? `（Request ID: ${errorPayload.request_id}）` : "";
    throw new Error(`${errorPayload?.message ?? "商品读取失败，请稍后重试"}${requestId}`);
  }

  if (!Array.isArray(payload.data?.products)) {
    throw new Error("商品接口返回结构异常，请稍后重试");
  }

  return {
    products: payload.data.products,
    total: payload.data.total ?? 0,
    page: payload.data.page ?? 1,
    pageSize: payload.data.pageSize ?? 20,
    totalPages: payload.data.totalPages ?? 1,
    deliveryTypes: payload.data.deliveryTypes ?? [],
    ...(Array.isArray(payload.data.availableSubcategories)
      ? { availableSubcategories: payload.data.availableSubcategories }
      : {}),
  };
}

export async function getActiveProductByIdOrSlug(identifier: string) {
  return getProductByIdOrSlug(identifier, { activeOnly: true });
}

export async function getProductByIdOrSlug(
  identifier: string,
  options: { activeOnly?: boolean; includeInactiveCategory?: boolean } = {}
) {
  const supabase = getSupabaseBrowserClient();
  const normalizedIdentifier = identifier.trim();
  const isUuid = UUID_RE.test(normalizedIdentifier);

  const queryById = () => {
    let query = supabase.from("products").select(productSelect).eq("id", normalizedIdentifier).limit(1);
    if (options.activeOnly) query = query.eq("status", FRONTEND_ACTIVE_PRODUCT_STATUS);
    return query.maybeSingle();
  };

  const queryBySlug = async () => {
    const candidates = getDbProductSlugCandidates(normalizedIdentifier);
    if (candidates.length === 0) return { data: null, error: null };
    if (candidates.length === 1) {
      let query = supabase.from("products").select(productSelect).eq("slug", candidates[0]).limit(1);
      if (options.activeOnly) query = query.eq("status", FRONTEND_ACTIVE_PRODUCT_STATUS);
      return query.maybeSingle();
    }
    let query = supabase.from("products").select(productSelect).in("slug", candidates).limit(candidates.length);
    if (options.activeOnly) query = query.eq("status", FRONTEND_ACTIVE_PRODUCT_STATUS);
    const res = await query;
    if (res.error) return { data: null, error: res.error };
    const rows = Array.isArray(res.data) ? (res.data as Array<{ slug?: string | null }>) : [];
    return {
      data: pickPreferredProductRowBySlugCandidates(rows, candidates),
      error: null,
    };
  };

  let { data, error } = isUuid ? await queryById() : await queryBySlug();

  if (!error && !data && isUuid) {
    const fallback = await queryBySlug();
    data = fallback.data;
    error = fallback.error;
  }

  if (error) throw new Error(getErrorText(error, "商品详情读取失败"));

  if (!data) return null;
  const product = normalizePublicProduct(data as Record<string, unknown>);
  if (!options.includeInactiveCategory) {
    const categories = await listPublicCategories();
    const visibility = buildEffectiveCategoryVisibility(categories);
    const allowedStatuses = options.activeOnly
      ? [FRONTEND_ACTIVE_PRODUCT_STATUS]
      : FRONTEND_VISIBLE_PRODUCT_STATUSES;
    if (!isProductEffectivelyVisible(product, visibility, allowedStatuses)) return null;
  }
  return product;
}

async function findPublicCatalogProductById(identifier: string) {
  if (!UUID_RE.test(identifier)) return null;

  const params = new URLSearchParams({ page: "1", pageSize: "60" });
  const response = await fetch(`/api/catalog/products?${params.toString()}`, { cache: "no-store" });
  const payload = (await response.json().catch(() => null)) as CatalogProductResponse | null;

  if (!response.ok || !payload?.success || !Array.isArray(payload.data?.products)) return null;

  return payload.data.products.find(
    (product) => String(product.id).toLowerCase() === identifier.toLowerCase()
  ) ?? null;
}

const productDetailRequests = new Map<string, Promise<PublicProductDetail | null>>();

/** Only reuse simultaneous public reads, never a settled price/stock result. */
export function getPublicProductDetail(identifier: string): Promise<PublicProductDetail | null> {
  const key = identifier.trim();
  const pending = productDetailRequests.get(key);
  if (pending) return pending;
  const request = readPublicProductDetail(key).finally(() => {
    if (productDetailRequests.get(key) === request) productDetailRequests.delete(key);
  });
  productDetailRequests.set(key, request);
  return request;
}

async function readPublicProductDetail(identifier: string): Promise<PublicProductDetail | null> {
  const normalizedIdentifier = identifier.trim();
  const encoded = encodeURIComponent(normalizedIdentifier);
  const response = await fetchWithTimeout(`/api/catalog/products/${encoded}`, { cache: "no-store" });
  const payload = (await response.json().catch(() => null)) as
    | { success: true; data: PublicProductDetail }
    | { success: false; error?: { code?: string; message?: string; request_id?: string } }
    | null;

  if (response.status === 404) {
    const fallbackProduct = await findPublicCatalogProductById(normalizedIdentifier);
    if (!fallbackProduct) return null;
    if (fallbackProduct.slug === normalizedIdentifier) throw new Error("商品详情暂时无法读取，请稍后重试");
    if (fallbackProduct.slug) return getPublicProductDetail(fallbackProduct.slug);
    return { product: normalizePublicProduct(fallbackProduct as Record<string, unknown>), skus: [] };
  }

  if (!response.ok || !payload?.success) {
    const message = payload && !payload.success ? payload.error?.message : null;
    const requestId =
      payload && !payload.success && payload.error?.request_id
        ? `（Request ID: ${payload.error.request_id}）`
        : "";
    throw new Error(`${message || "商品读取失败，请重试"}${requestId}`);
  }

  return payload.data;
}
export function findPrimaryCategory(categories: PublicCategory[], config: PublicCatalogConfig) {
  const slugSet = new Set(config.primarySlugs.map(normalizeText));
  const nameMatchers = config.primaryNames.map(normalizeText);

  return categories.find((category) => {
    if (category.level !== 1 || !isPublicCategoryEnabled(category)) return false;
    const slug = normalizeText(category.slug);
    const name = normalizeText(category.name);
    return slugSet.has(slug) || nameMatchers.some((matcher) => matcher && name.includes(matcher));
  });
}

export function getChildCategories(categories: PublicCategory[], parentId: string) {
  return categories
    .filter((category) => category.parent_id === parentId && category.level === 2 && isPublicCategoryEnabled(category))
    .sort((first, second) => first.sort_order - second.sort_order || first.name.localeCompare(second.name));
}

export function getDescendantCategoryIds(categories: PublicCategory[], categoryId: string) {
  const ids = new Set<string>([categoryId]);
  const walk = (parentId: string) => {
    categories
      .filter((category) => category.parent_id === parentId && isPublicCategoryEnabled(category))
      .forEach((category) => {
        ids.add(category.id);
        walk(category.id);
      });
  };
  walk(categoryId);
  return Array.from(ids);
}

export function computeProductSalesCount(input: {
  id?: string | null;
  slug?: string | null;
  name?: string | null;
  category?: string | null;
  price?: number | null;
  explicitSales?: number | null;
}): number {
  // Only render sales backed by the catalog API's verified paid-order aggregate.
  // Never synthesize or hard-code public "sales" numbers.
  if (typeof input.explicitSales === "number" && Number.isFinite(input.explicitSales) && input.explicitSales > 0) {
    return Math.round(input.explicitSales);
  }
  return 0;
}

export function mapPublicProductToProduct(
  row: PublicProductRow | PublicCatalogProductRow,
  productCategory: ProductCategory,
  categoryLabel: string
): Product {
  const hasSkus = Boolean((row as PublicCatalogProductRow).has_skus);
  const effectiveStock =
    typeof (row as PublicCatalogProductRow).effective_stock === "number"
      ? Number((row as PublicCatalogProductRow).effective_stock)
      : row.status === "sold_out"
        ? 0
        : row.stock;
  const minPrice =
    typeof (row as PublicCatalogProductRow).min_price === "number"
      ? Number((row as PublicCatalogProductRow).min_price)
      : row.price;
  const maxPrice =
    typeof (row as PublicCatalogProductRow).max_price === "number"
      ? Number((row as PublicCatalogProductRow).max_price)
      : row.price;
  const rawMatchedSkuPrice = (row as PublicCatalogProductRow).matched_sku_price;
  const matchedSkuPrice =
    typeof rawMatchedSkuPrice === "number" && Number.isFinite(rawMatchedSkuPrice) && rawMatchedSkuPrice > 0
      ? rawMatchedSkuPrice
      : null;
  const rawSales = Number(
    (row as PublicCatalogProductRow).sales_count ??
    row.metadata?.sales_boost ??
    row.metadata?.salesCount ??
    0
  );
  const salesCount = computeProductSalesCount({
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: `${productCategory} ${categoryLabel}`,
    price: minPrice,
    explicitSales: Number.isFinite(rawSales) && rawSales > 0 ? rawSales : null,
  });
  const stockDisplay = getPublicStockDisplay(effectiveStock, {
    deliveryType: row.delivery_type,
    metadata: row.metadata,
  });
  const stockStatus: StockStatus =
    stockDisplay.code === "out" || (row.status === "sold_out" && stockDisplay.code !== "preorder")
      ? "out-of-stock"
      : stockDisplay.code === "tight"
        ? "low-stock"
        : "in-stock";
  const deliveryMethod: DeliveryMethod =
    row.delivery_type === "shipping" ? "physical" : row.delivery_type === "manual" ? "hybrid" : "digital";
  const productType: ProductType = row.delivery_type === "shipping" ? "physical" : "digital";

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: productCategory,
    categoryLabel,
    description: row.short_description ?? row.description ?? "",
    imageUrl: row.image_url,
    originalPrice: row.original_price,
    stock: effectiveStock,
    sortOrder: row.sort_order,
    metadata: {
      ...publicProductMetadata(row.metadata),
      slug: row.slug,
      hasSkus,
      minPrice,
      maxPrice,
      ...(matchedSkuPrice !== null ? { matchedSkuPrice } : {}),
      salesCount,
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    price: minPrice,
    currency: "CNY",
    stockStatus,
    stockLabel:
      row.status === "sold_out" && stockDisplay.code !== "preorder"
        ? "暂无库存"
        : stockDisplay.label,
    processingTime:
      stockDisplay.code === "preorder"
        ? "预约发货"
        : row.delivery_type === "automatic"
          ? "自动发货"
          : "联系客服确认",
    deliveryMethod,
    deliveryLabel: getPublicDeliveryLabel(row.delivery_type, row.metadata),
    productType,
    listingStatus: row.status === FRONTEND_ACTIVE_PRODUCT_STATUS ? "active" : "inactive",
    detail: row.description ?? row.short_description ?? "",
  };
}

export function normalizeText(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, "-");
}

export function getDeliveryLabel(deliveryType: string, metadata?: unknown) {
  if (deliveryType === "card") return "卡密交付";
  if (deliveryType === "account") return "账号交付";
  return getPublicDeliveryLabel(deliveryType, metadata);
}

export function getProductDetailPath(product: { id: string; slug?: string | null }) {
  const identifier = toPublicProductSlug(product.slug) || product.id;
  return `/products/${encodeURIComponent(identifier)}`;
}
