import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  isRetiredStorefrontCategory,
  isRetiredStorefrontProduct,
} from "@/lib/catalog/effective-category-visibility.mjs";
import type { CatalogSkuDiagnostics } from "@/lib/products/catalog-readiness.mjs";
import type {
  AdminCatalogDeliveryFilter,
  AdminCatalogInventoryVerification,
  AdminCatalogFulfillmentHealth,
  AdminCatalogProductType,
  AdminCatalogSkuStatus,
  AdminCatalogStockLevel,
  AdminCatalogSupplierBinding,
  AdminCatalogSupplierStock,
  AdminProductOperationalSummary,
} from "@/lib/products/admin-catalog-operations.mjs";

export type CategoryStatus = "active" | "inactive";
export type ProductStatus = "draft" | "active" | "inactive" | "sold_out";
export type DeliveryType = "manual" | "automatic" | "shipping";

export type AdminCategorySubcategoryItem = {
  name: string;
  slug: string;
  sort_order: number;
};

export type AdminCategory = {
  id: string;
  parent_id: string | null;
  level: 1 | 2 | 3;
  name: string;
  slug: string;
  icon: string | null;
  description: string | null;
  sort_order: number;
  status?: CategoryStatus | null;
  is_active?: boolean | null;
  metadata?: { subcategories?: AdminCategorySubcategoryItem[]; [key: string]: unknown } | null;
  updated_at?: string | null;
  created_at?: string | null;
};

export type AdminProduct = {
  id: string;
  category_id: string | null;
  subcategory_id?: string | null;
  name: string;
  slug: string;
  short_description: string | null;
  description: string | null;
  image_url: string | null;
  gallery?: string[] | null;
  price: number;
  original_price: number | null;
  stock: number;
  delivery_type: DeliveryType;
  effective_delivery_mode?: string | null;
  status: ProductStatus;
  sort_order: number;
  has_skus?: boolean;
  metadata?: Record<string, unknown> | null;
  operational_summary?: AdminProductOperationalSummary | null;
  updated_at: string | null;
  created_at?: string | null;
};

export type AdminProductSku = {
  id: string;
  product_id: string;
  sku_code: string | null;
  sku_title: string | null;
  price: number;
  original_price: number | null;
  stock: number;
  status: ProductStatus;
  delivery_type: DeliveryType | null;
  image_url: string | null;
  sort_order: number;
  metadata: Record<string, unknown> | null;
  updated_at: string | null;
};

export type ProductSkuPayload = Omit<AdminProductSku, "id" | "product_id" | "metadata" | "updated_at">;
export type ProductSkuWorkspaceOperation =
  | { type: "create"; client_id: string; payload: ProductSkuPayload }
  | { type: "update"; sku_id: string; expected_updated_at: string; payload: ProductSkuPayload };
export type ProductSkuWorkspaceResult = {
  ok: boolean;
  code: string;
  created_count: number;
  updated_count: number;
  no_change_count: number;
  created_mappings: Array<{ client_id: string; sku_id: string }>;
  skus: AdminProductSku[];
  product_summary: { has_skus: boolean; stock: number; price: number | null };
};
export type ProductSkuBulkAction = "set_draft" | "set_sold_out" | "activate";
export type ProductSkuBulkPreview = {
  action: ProductSkuBulkAction;
  target_status: ProductStatus;
  selected_count: number;
  executable_count: number;
  will_change_count: number;
  no_change_count: number;
  blocked_count: number;
  can_execute: boolean;
  execution_supported: boolean;
  items: Array<{
    sku_id: string;
    sku_code: string | null;
    current_status: ProductStatus;
    target_status: ProductStatus;
    disposition: "will_change" | "no_change" | "blocked";
    can_execute: boolean;
    reasons: string[];
    readiness: Record<string, unknown> | null;
  }>;
};
export type ProductSkuBulkExecution = {
  ok: boolean;
  updated_count: number;
  no_change_count: number;
  product_summary: { has_skus: boolean; stock: number; price: number | null };
};
export class ProductSkuWriteError extends Error {
  constructor(message: string, public savedSku: AdminProductSku) { super(message); }
}
export class ProductSkuWorkspaceError extends Error {
  constructor(
    message: string,
    public code: string,
    public blockedItems: Array<{ sku_id: string | null; sku_code: string | null; reasons: string[] }> = [],
  ) { super(message); }
}

export type ProductFilters = {
  search?: string;
  categoryId?: string;
  categoryIds?: string[];
  status?: ProductStatus | "all" | "active_or_sold_out";
  deliveryType?: AdminCatalogDeliveryFilter;
  productType?: AdminCatalogProductType;
  skuStatus?: AdminCatalogSkuStatus;
  stockLevel?: AdminCatalogStockLevel | "low";
  supplierBinding?: AdminCatalogSupplierBinding;
  supplierStock?: AdminCatalogSupplierStock;
  inventoryVerification?: AdminCatalogInventoryVerification;
  fulfillmentHealth?: AdminCatalogFulfillmentHealth;
  sortBy?: "sort_order" | "updated_at";
  page?: number;
  pageSize?: number;
  lite?: boolean;
  all?: boolean;
};

export type ProductListResult = {
  products: AdminProduct[];
  count: number;
  queryCount: number;
};

export type ProductPayload = {
  name: string;
  slug: string;
  category_id: string | null;
  subcategory_id?: string | null;
  short_description: string | null;
  description: string | null;
  image_url: string | null;
  gallery?: string[] | null;
  price: number;
  original_price: number | null;
  stock: number;
  delivery_type: DeliveryType;
  status: ProductStatus;
  sort_order: number;
  has_skus?: boolean;
  metadata?: Record<string, unknown> | null;
  subcategory_renames?: Array<{ from: string; to: string }>;
};

export type CategoryPayload = {
  parent_id: string | null;
  level: 1 | 2 | 3;
  name: string;
  slug: string;
  icon: string | null;
  description: string | null;
  sort_order: number;
  is_active?: boolean;
  metadata?: Record<string, unknown> | null;
  subcategory_renames?: Array<{ from: string; to: string }>;
};

function getClient(client?: SupabaseClient) {
  return client ?? getSupabaseBrowserClient();
}

function getErrorMessage(error: unknown, fallback = "操作失败，请稍后重试") {
  const message = (error as { message?: string } | null | undefined)?.message;
  if (!message) return fallback;
  if (/relation|column|schema|sql|supabase|jwt|apikey|url|permission denied/i.test(message)) {
    return fallback;
  }
  return message;
}

async function adminCatalogRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    errors?: Record<string, string>;
  } & T;

  if (!response.ok) {
    const fieldError = body.errors ? Object.values(body.errors).find(Boolean) : "";
    const apiError = body.error as unknown;
    const apiMessage =
      typeof apiError === "string"
        ? apiError
        : apiError && typeof apiError === "object" && "message" in apiError
          ? String((apiError as { message?: unknown }).message ?? "")
          : "";
    const message = apiMessage || fieldError || "操作失败，请稍后重试";
    if ("sku" in body && body.sku && typeof body.sku === "object" && "id" in body.sku) {
      throw new ProductSkuWriteError(message, normalizeProductSku(body.sku as Record<string, unknown>));
    }
    throw new Error(message);
  }

  return body as T;
}

type AdminCatalogEnvelope<T> = T & {
  success?: boolean;
  data?: Partial<T>;
  error?: string | { code?: string; message?: string; request_id?: string };
  errors?: Record<string, string>;
  request_id?: string;
};

const SAFE_PRODUCT_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;

function getEnvelopeErrorMessage(body: AdminCatalogEnvelope<unknown>, fallback = "操作失败，请稍后重试") {
  const rawError = body.error;
  const message =
    typeof rawError === "string"
      ? rawError.trim()
      : rawError && typeof rawError === "object"
        ? String(rawError.message ?? "").trim()
        : "";
  const requestId =
    rawError && typeof rawError === "object" ? rawError.request_id || body.request_id : body.request_id;
  const fieldError = body.errors ? Object.values(body.errors).find(Boolean) : "";
  const text = message || fieldError || fallback;
  return requestId ? `${text}（错误编号：${requestId}）` : text;
}

async function adminCatalogEnvelopeRequest<T>(url: string, init: RequestInit = {}): Promise<AdminCatalogEnvelope<T>> {
  const response = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });
  const body = (await response.json().catch(() => ({}))) as AdminCatalogEnvelope<T>;
  const requestId = response.headers.get("X-Request-ID");
  if (requestId && !body.request_id) body.request_id = requestId;

  if (!response.ok || body.success === false) {
    throw new Error(getEnvelopeErrorMessage(body));
  }

  return body;
}

function normalizeNumber(value: unknown, fallback = 0) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : fallback;
}

function normalizeProduct(row: Record<string, unknown>): AdminProduct {
  const gallery = Array.isArray(row.gallery)
    ? row.gallery.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : null;

  return {
    id: String(row.id),
    category_id: row.category_id ? String(row.category_id) : null,
    subcategory_id: row.subcategory_id ? String(row.subcategory_id) : null,
    name: String(row.name ?? ""),
    slug: String(row.slug ?? ""),
    short_description: row.short_description ? String(row.short_description) : null,
    description: row.description ? String(row.description) : null,
    image_url: row.image_url ? String(row.image_url) : null,
    gallery,
    price: normalizeNumber(row.price),
    original_price:
      row.original_price === null || row.original_price === undefined
        ? null
        : normalizeNumber(row.original_price),
    stock: normalizeNumber(row.stock),
    delivery_type: (row.delivery_type as DeliveryType) ?? "manual",
    effective_delivery_mode: typeof row.effective_delivery_mode === "string" ? row.effective_delivery_mode : null,
    status: (row.status as ProductStatus) ?? "draft",
    sort_order: normalizeNumber(row.sort_order),
    has_skus: Boolean(row.has_skus),
    metadata:
      row.metadata && typeof row.metadata === "object"
        ? (row.metadata as Record<string, unknown>)
        : null,
    operational_summary:
      row.operational_summary && typeof row.operational_summary === "object"
        ? {
            sku_total: normalizeNumber((row.operational_summary as Record<string, unknown>).sku_total),
            sku_active: normalizeNumber((row.operational_summary as Record<string, unknown>).sku_active),
            sku_draft: normalizeNumber((row.operational_summary as Record<string, unknown>).sku_draft),
            sku_sold_out: normalizeNumber((row.operational_summary as Record<string, unknown>).sku_sold_out),
            effective_stock: normalizeNumber((row.operational_summary as Record<string, unknown>).effective_stock),
            supplier_unbound: normalizeNumber((row.operational_summary as Record<string, unknown>).supplier_unbound),
            supplier_bound: (row.operational_summary as Record<string, unknown>).supplier_bound === true,
            requires_verification: normalizeNumber((row.operational_summary as Record<string, unknown>).requires_verification),
            supplier_stock_unknown: normalizeNumber((row.operational_summary as Record<string, unknown>).supplier_stock_unknown),
            supplier_stock_fresh: normalizeNumber((row.operational_summary as Record<string, unknown>).supplier_stock_fresh),
            supplier_stock_stale: normalizeNumber((row.operational_summary as Record<string, unknown>).supplier_stock_stale),
            supplier_stock_error: normalizeNumber((row.operational_summary as Record<string, unknown>).supplier_stock_error),
            fulfillment_ready: normalizeNumber((row.operational_summary as Record<string, unknown>).fulfillment_ready),
            fulfillment_attention: normalizeNumber((row.operational_summary as Record<string, unknown>).fulfillment_attention),
            fulfillment_blocked: normalizeNumber((row.operational_summary as Record<string, unknown>).fulfillment_blocked),
            fulfillment_unknown: normalizeNumber((row.operational_summary as Record<string, unknown>).fulfillment_unknown),
            fulfillment_no_source: normalizeNumber((row.operational_summary as Record<string, unknown>).fulfillment_no_source),
            local_inventory_available: normalizeNumber((row.operational_summary as Record<string, unknown>).local_inventory_available),
            inventory_diagnostics_failed: (row.operational_summary as Record<string, unknown>).inventory_diagnostics_failed === true,
          }
        : null,
    updated_at: row.updated_at ? String(row.updated_at) : null,
    created_at: row.created_at ? String(row.created_at) : null,
  };
}

function assertApiRecord(value: unknown, fallback: string) {
  if (!value || typeof value !== "object" || !("id" in value)) throw new Error(fallback);
  return value as Record<string, unknown>;
}

function parseAdminCategorySubcategories(metadataValue: unknown, descriptionValue?: string | null): AdminCategorySubcategoryItem[] {
  const fromMeta =
    metadataValue && typeof metadataValue === "object" && !Array.isArray(metadataValue)
      ? (metadataValue as Record<string, unknown>).subcategories
      : null;
  if (Array.isArray(fromMeta) && fromMeta.length > 0) {
    const items: AdminCategorySubcategoryItem[] = [];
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

function normalizeCategory(row: Record<string, unknown>): AdminCategory {
  const rawLevel = normalizeNumber(row.level, 1);
  const rawDesc = row.description ? String(row.description) : null;
  const subcategories = parseAdminCategorySubcategories(row.metadata, rawDesc);
  const cleanDescription = rawDesc ? rawDesc.replace(/\s*\[SUBCATEGORIES:[^\]]*\]/g, "").trim() || null : null;
  const baseMeta =
    row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
      ? (row.metadata as Record<string, unknown>)
      : {};
  return {
    id: String(row.id),
    parent_id: row.parent_id ? String(row.parent_id) : null,
    level: rawLevel === 2 || rawLevel === 3 ? rawLevel : 1,
    name: String(row.name ?? ""),
    slug: String(row.slug ?? ""),
    icon: row.icon ? String(row.icon) : null,
    description: cleanDescription,
    sort_order: normalizeNumber(row.sort_order),
    status: (row.status as CategoryStatus | null | undefined) ?? null,
    is_active: typeof row.is_active === "boolean" ? Boolean(row.is_active) : null,
    metadata: subcategories.length > 0 || Object.keys(baseMeta).length > 0
      ? { ...baseMeta, ...(subcategories.length > 0 ? { subcategories } : {}) }
      : null,
    updated_at: row.updated_at ? String(row.updated_at) : null,
    created_at: row.created_at ? String(row.created_at) : null,
  };
}

export function isCategoryEnabled(category: AdminCategory) {
  if (typeof category.is_active === "boolean") return category.is_active;
  return category.status !== "inactive";
}

function filterOutRetiredAdminCategories(categories: AdminCategory[]) {
  const retiredIds = new Set(
    categories
      .filter((category) => isRetiredStorefrontCategory(category))
      .map((category) => category.id)
  );
  if (retiredIds.size === 0) return categories;
  let changed = true;
  while (changed) {
    changed = false;
    for (const category of categories) {
      if (category.parent_id && retiredIds.has(category.parent_id) && !retiredIds.has(category.id)) {
        retiredIds.add(category.id);
        changed = true;
      }
    }
  }
  return categories.filter((category) => !retiredIds.has(category.id));
}

export function isRetiredSmsProduct(product: Pick<AdminProduct, "slug" | "name" | "metadata">) {
  return isRetiredStorefrontProduct(product);
}

export async function listCategories(client?: SupabaseClient) {
  const supabase = getClient(client);
  const { data, error } = await supabase
    .from("categories")
    .select("*")
    .order("level", { ascending: true })
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  if (error) {
    throw new Error(getErrorMessage(error, "分类读取失败，请检查权限或网络"));
  }

  return filterOutRetiredAdminCategories(
    ((data ?? []) as Array<Record<string, unknown>>).map(normalizeCategory)
  );
}

export async function listCategoriesWithCounts(): Promise<{
  categories: AdminCategory[];
  productCounts: Record<string, number>;
}> {
  const result = await adminCatalogRequest<{
    categories?: Array<Record<string, unknown>>;
    productCounts?: Record<string, number>;
  }>("/api/admin/catalog/categories");
  return {
    categories: filterOutRetiredAdminCategories(
      (result.categories ?? []).map(normalizeCategory)
    ),
    productCounts: result.productCounts ?? {},
  };
}

export async function createCategory(payload: CategoryPayload) {
  const result = await adminCatalogRequest<{ category: Record<string, unknown> }>("/api/admin/catalog/categories", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return normalizeCategory(result.category);
}

export async function updateCategoryWithSync(id: string, payload: CategoryPayload) {
  const result = await adminCatalogRequest<{
    category: Record<string, unknown>;
    synced_products_count?: number;
    applied_renames?: Array<{ from: string; to: string }>;
  }>(`/api/admin/catalog/categories/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  return {
    category: normalizeCategory(result.category),
    syncedProductsCount: Number(result.synced_products_count ?? 0),
    appliedRenames: Array.isArray(result.applied_renames) ? result.applied_renames : [],
  };
}

export async function updateCategory(id: string, payload: CategoryPayload) {
  const { category } = await updateCategoryWithSync(id, payload);
  return category;
}

export async function deleteCategory(id: string) {
  await adminCatalogRequest<{ ok: boolean }>(`/api/admin/catalog/categories/${id}`, {
    method: "DELETE",
  });
}

export async function setCategoryStatus(category: AdminCategory, enabled: boolean) {
  await adminCatalogRequest<{ category: Record<string, unknown> }>(
    `/api/admin/catalog/categories/${category.id}`,
    {
      method: "PATCH",
      body: JSON.stringify({ is_active: enabled }),
    }
  );
}

export async function listProducts({
  search = "",
  categoryId = "all",
  categoryIds,
  status = "all",
  deliveryType = "all",
  productType = "all",
  skuStatus = "any",
  stockLevel = "all",
  supplierBinding = "all",
  supplierStock = "all",
  inventoryVerification = "all",
  fulfillmentHealth = "all",
  sortBy = "sort_order",
  page = 1,
  pageSize = 10,
  lite = false,
  all = false,
}: ProductFilters): Promise<ProductListResult> {
  const params = new URLSearchParams();
  if (search.trim()) params.set("search", search.trim());
  if (categoryId !== "all") params.set("categoryId", categoryId);
  if (categoryIds && categoryIds.length > 0) params.set("categoryIds", categoryIds.join(","));
  if (status !== "all") params.set("status", status);
  if (deliveryType !== "all") params.set("deliveryType", deliveryType);
  if (productType !== "all") params.set("type", productType);
  if (skuStatus !== "any") params.set("skuStatus", skuStatus);
  if (stockLevel !== "all") params.set("stockLevel", stockLevel);
  if (supplierBinding !== "all") params.set("supplierBinding", supplierBinding);
  if (supplierStock !== "all") params.set("supplierStock", supplierStock);
  if (inventoryVerification !== "all") params.set("inventoryVerification", inventoryVerification);
  if (fulfillmentHealth !== "all") params.set("fulfillmentHealth", fulfillmentHealth);
  if (lite) params.set("lite", "1");
  if (all) params.set("all", "1");
  params.set("sortBy", sortBy);
  params.set("page", String(page));
  params.set("pageSize", String(pageSize));

  const result = await adminCatalogEnvelopeRequest<{
    products?: Array<Record<string, unknown>>;
    count?: number;
    query_count?: number;
    data?: { products?: Array<Record<string, unknown>>; count?: number; query_count?: number };
  }>(`/api/admin/products?${params.toString()}`);
  const products = result.products ?? result.data?.products ?? [];
  const normalizedProducts = products.map(normalizeProduct).filter((product) => !isRetiredSmsProduct(product));
  const removedCount = products.length - normalizedProducts.length;
  const count = Math.max(0, Number(result.count ?? result.data?.count ?? products.length) - removedCount);
  return {
    products: normalizedProducts,
    count: Number.isFinite(count) ? count : 0,
    queryCount: normalizeNumber(result.query_count ?? result.data?.query_count, 1),
  };
}

function normalizeProductSku(row: Record<string, unknown>): AdminProductSku {
  return {
    id: String(row.id), product_id: String(row.product_id),
    sku_code: row.sku_code ? String(row.sku_code) : null,
    sku_title: row.sku_title ? String(row.sku_title) : null,
    price: normalizeNumber(row.price), original_price: row.original_price == null ? null : normalizeNumber(row.original_price),
    stock: normalizeNumber(row.stock), status: (row.status as ProductStatus) ?? "draft",
    delivery_type: row.delivery_type ? row.delivery_type as DeliveryType : null,
    image_url: row.image_url ? String(row.image_url) : null, sort_order: normalizeNumber(row.sort_order),
    metadata: row.metadata && typeof row.metadata === "object" ? row.metadata as Record<string, unknown> : null,
    updated_at: row.updated_at ? String(row.updated_at) : null,
  };
}

export async function reorderProducts(categoryId: string, products: AdminProduct[]) {
  const items = products.map((product, index) => ({ id: product.id, sortOrder: (index + 1) * 10 }));
  const result = await adminCatalogEnvelopeRequest<{ products: Array<Record<string, unknown>> }>(
    "/api/admin/products/reorder",
    {
      method: "POST",
      body: JSON.stringify({ categoryId, items }),
    }
  );
  return (result.products ?? []).map(normalizeProduct);
}

export async function reorderCategories(parentId: string | null, categories: AdminCategory[]) {
  const items = categories.map((category, index) => ({ id: category.id, sortOrder: (index + 1) * 10 }));
  const result = await adminCatalogEnvelopeRequest<{ categories: Array<Record<string, unknown>> }>(
    "/api/admin/catalog/categories/reorder",
    {
      method: "POST",
      body: JSON.stringify({ parentId, items }),
    }
  );
  return (result.categories ?? []).map(normalizeCategory);
}

export async function getProduct(id: string) {
  const productId = id.trim();
  if (!productId || !SAFE_PRODUCT_ID_PATTERN.test(productId)) {
    throw new Error("商品读取失败，商品 ID 无效，请重新打开商品后再试");
  }
  const result = await adminCatalogEnvelopeRequest<{ product: Record<string, unknown> }>(
    `/api/admin/products/${encodeURIComponent(productId)}`
  );
  const product = result.product ?? result.data?.product;
  return normalizeProduct(assertApiRecord(product, "商品读取失败，服务器没有返回商品数据"));
}

export async function createProduct(payload: ProductPayload) {
  const result = await adminCatalogEnvelopeRequest<{ product: Record<string, unknown> }>("/api/admin/products", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  const product = result.product ?? result.data?.product;
  return normalizeProduct(assertApiRecord(product, "\u5546\u54c1\u4fdd\u5b58\u5931\u8d25\uff0c\u670d\u52a1\u5668\u6ca1\u6709\u8fd4\u56de\u6700\u65b0\u5546\u54c1"));
}

export async function updateProduct(id: string, payload: Partial<ProductPayload>) {
  const productId = id.trim();
  if (!productId || !SAFE_PRODUCT_ID_PATTERN.test(productId)) {
    throw new Error("商品保存失败，商品 ID 无效，请重新打开商品后再保存");
  }
  const result = await adminCatalogEnvelopeRequest<{ product: Record<string, unknown> }>(
    `/api/admin/products/${encodeURIComponent(productId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
  const product = result.product ?? result.data?.product;
  return normalizeProduct(assertApiRecord(product, "\u5546\u54c1\u4fdd\u5b58\u5931\u8d25\uff0c\u670d\u52a1\u5668\u6ca1\u6709\u8fd4\u56de\u6700\u65b0\u5546\u54c1"));
}

export async function deleteProduct(id: string) {
  const productId = id.trim();
  if (!productId || !SAFE_PRODUCT_ID_PATTERN.test(productId)) {
    throw new Error("商品删除失败，商品 ID 无效，请重新打开商品后再操作");
  }
  await adminCatalogRequest<{ ok: boolean }>(`/api/admin/products/${encodeURIComponent(productId)}`, {
    method: "DELETE",
  });
}

export async function setProductStatus(id: string, status: ProductStatus) {
  const productId = id.trim();
  if (!productId || !SAFE_PRODUCT_ID_PATTERN.test(productId)) {
    throw new Error("商品状态更新失败，商品 ID 无效，请重新打开商品后再操作");
  }
  const result = await adminCatalogEnvelopeRequest<{ product: Record<string, unknown> }>(
    `/api/admin/products/${encodeURIComponent(productId)}/status`,
    {
      method: "POST",
      body: JSON.stringify({ status }),
    }
  );
  const product = result.product ?? result.data?.product;
  return normalizeProduct(assertApiRecord(product, "商品状态更新失败，服务器没有返回最新商品"));
}

export async function listProductSkus(productId: string) {
  return (await getProductSkuWorkspace(productId)).skus;
}

export async function getProductSkuWorkspace(productId: string) {
  const result = await adminCatalogRequest<{ skus: Array<Record<string, unknown>>; diagnostics: CatalogSkuDiagnostics }>(`/api/admin/products/${encodeURIComponent(productId)}/skus`);
  return { skus: (result.skus ?? []).map(normalizeProductSku), diagnostics: result.diagnostics };
}

export async function createProductSku(productId: string, payload: ProductSkuPayload) {
  const result = await adminCatalogRequest<{ sku: Record<string, unknown> }>(`/api/admin/products/${encodeURIComponent(productId)}/skus`, { method: "POST", body: JSON.stringify(payload) });
  return normalizeProductSku(result.sku);
}

export async function updateProductSku(productId: string, skuId: string, payload: Partial<ProductSkuPayload>) {
  const result = await adminCatalogRequest<{ sku: Record<string, unknown> }>(`/api/admin/products/${encodeURIComponent(productId)}/skus/${encodeURIComponent(skuId)}`, { method: "PATCH", body: JSON.stringify(payload) });
  return normalizeProductSku(result.sku);
}

export async function saveProductSkuWorkspace(productId: string, operations: ProductSkuWorkspaceOperation[]) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30_000);
  let response: Response;
  try {
    response = await fetch(`/api/admin/products/${encodeURIComponent(productId)}/skus/workspace`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ operations }),
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (error) {
    if ((error as { name?: string } | null)?.name === "AbortError") {
      throw new ProductSkuWorkspaceError(
        "SKU 保存请求超时，请刷新规格后重试",
        "SKU_WORKSPACE_TIMEOUT",
        [],
      );
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
  const body = await response.json().catch(() => ({})) as {
    error?: string;
    code?: string;
    blocked_items?: Array<{ sku_id?: unknown; sku_code?: unknown; reasons?: unknown }>;
    created_count?: unknown;
    updated_count?: unknown;
    no_change_count?: unknown;
    created_mappings?: Array<{ client_id?: unknown; sku_id?: unknown }>;
    skus?: Array<Record<string, unknown>>;
    product_summary?: { has_skus?: unknown; stock?: unknown; price?: unknown };
  };
  if (!response.ok) {
    const fallbackError =
      response.status === 504 || response.status === 502
        ? "服务器响应超时，请刷新规格后重试"
        : "SKU workspace 保存失败";
    throw new ProductSkuWorkspaceError(
      typeof body.error === "string" && body.error.trim() ? body.error : fallbackError,
      typeof body.code === "string" ? body.code : "SKU_WORKSPACE_SAVE_FAILED",
      Array.isArray(body.blocked_items) ? body.blocked_items.map((item) => ({
        sku_id: typeof item.sku_id === "string" ? item.sku_id : null,
        sku_code: typeof item.sku_code === "string" ? item.sku_code : null,
        reasons: Array.isArray(item.reasons) ? item.reasons.filter((reason): reason is string => typeof reason === "string") : [],
      })) : [],
    );
  }
  const summary = body.product_summary ?? {};
  return {
    ok: true,
    code: typeof body.code === "string" ? body.code : "SKU_WORKSPACE_SAVED",
    created_count: normalizeNumber(body.created_count),
    updated_count: normalizeNumber(body.updated_count),
    no_change_count: normalizeNumber(body.no_change_count),
    created_mappings: Array.isArray(body.created_mappings) ? body.created_mappings.flatMap((item) =>
      typeof item.client_id === "string" && typeof item.sku_id === "string"
        ? [{ client_id: item.client_id, sku_id: item.sku_id }]
        : []) : [],
    skus: Array.isArray(body.skus) ? body.skus.map(normalizeProductSku) : [],
    product_summary: {
      has_skus: Boolean(summary.has_skus),
      stock: normalizeNumber(summary.stock),
      price: summary.price == null ? null : normalizeNumber(summary.price),
    },
  } satisfies ProductSkuWorkspaceResult;
}

export async function deleteProductSku(productId: string, skuId: string) {
  await adminCatalogRequest<{ ok: boolean }>(`/api/admin/products/${encodeURIComponent(productId)}/skus/${encodeURIComponent(skuId)}`, { method: "DELETE" });
}

export async function previewProductSkuBulkAction(productId: string, skuIds: string[], action: ProductSkuBulkAction) {
  const result = await adminCatalogRequest<{ preview: ProductSkuBulkPreview }>(
    `/api/admin/products/${encodeURIComponent(productId)}/skus/bulk/preview`,
    { method: "POST", body: JSON.stringify({ sku_ids: skuIds, action }) },
  );
  return result.preview;
}

export async function executeProductSkuBulkAction(productId: string, skuIds: string[], action: ProductSkuBulkAction) {
  return adminCatalogRequest<ProductSkuBulkExecution>(
    `/api/admin/products/${encodeURIComponent(productId)}/skus/bulk/execute`,
    { method: "POST", body: JSON.stringify({ sku_ids: skuIds, action }) },
  );
}
