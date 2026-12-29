import "server-only";

import { createSingletonTtlCache } from "@/lib/cache/server-memory-cache";
import { getSupabasePublicAnonClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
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
import {
  extractDeliveryModeFromMetadata,
  isPreorderDeliveryMode,
} from "@/lib/products/delivery-and-stock";
import {
  classifyEsimCatalogProduct,
  getEsimSceneSortRank,
  isEsimZoneProduct,
  sanitizePublicEsimMeta,
} from "@/lib/products/esim-catalog.mjs";
import { simRegionCode } from "@/lib/catalog/storefront-category-visuals";
import {
  findPrimaryCategory,
  getChildCategories,
  normalizePublicProduct,
  normalizeText,
  parseCategorySubcategories,
  type PublicCatalogConfig,
  type PublicCatalogProductRow,
  type PublicCategory,
} from "@/lib/supabase/public-catalog";

export type RawCategoryRow = Record<string, unknown>;
export type RawProductRow = Record<string, unknown>;
export type RawSkuRow = {
  id: string;
  product_id: string | null;
  sku_code: string | null;
  price: number | string | null;
  stock: number | string | null;
  status: string | null;
  delivery_type: string | null;
  image_url: string | null;
};

export type VisibleCatalogBase = {
  categories: PublicCategory[];
  products: PublicCatalogProductRow[];
};

const VISIBLE_STATUSES = ["active", "sold_out"];
const CHUNK_SIZE = 1000;
const MAX_PRODUCTS = 5000;
const MAX_SKUS = 20000;

const PRODUCT_FIELDS_BASE =
  "id,category_id,name,slug,short_description,price,original_price,stock,has_skus,delivery_type,status,image_url,sort_order,updated_at";
const PRODUCT_FIELDS_WITH_METADATA = `${PRODUCT_FIELDS_BASE},metadata`;

export type MallCategoryKey =
  | "sim-cards"
  | "gift-cards"
  | "ai-membership"
  | "digital-accounts";

export const CORE_MALL_CATEGORY_CONFIGS: Record<MallCategoryKey, PublicCatalogConfig> = {
  "sim-cards": {
    productCategory: "sim-cards",
    primaryNames: ["国际通讯卡", "国际 SIM 卡", "国际电话卡", "电话卡", "国际Sim卡", "Sim卡"],
    primarySlugs: ["sim-cards", "phone-cards", "international-phone-cards"],
  },
  "gift-cards": {
    productCategory: "gift-cards",
    primaryNames: ["礼品卡", "充值卡"],
    primarySlugs: ["gift-cards", "gift-card", "recharge-card"],
  },
  "ai-membership": {
    productCategory: "ai-membership",
    primaryNames: ["AI", "会员"],
    primarySlugs: ["ai-membership", "ai-member", "ai-recharge"],
  },
  "digital-accounts": {
    productCategory: "digital-accounts",
    primaryNames: ["数字账号", "数字 / 社媒账号", "数字/社媒账号", "社媒账号", "数字"],
    primarySlugs: ["digital-accounts", "digital-account"],
  },
};

const ssrCatalogBaseCache = createSingletonTtlCache<VisibleCatalogBase>({
  ttlMs: 60_000,
  staleWhileRevalidateMs: 300_000,
  namespaces: ["catalog", "seo"],
});

function normalizeCategoryRow(row: RawCategoryRow): PublicCategory {
  const rawLevel = Number(row.level ?? 1);
  const subcategories = parseCategorySubcategories(
    row.metadata,
    row.description ? String(row.description) : null
  );
  return {
    id: String(row.id),
    parent_id: row.parent_id ? String(row.parent_id) : null,
    level: rawLevel === 2 || rawLevel === 3 ? rawLevel : 1,
    name: String(row.name ?? ""),
    slug: String(row.slug ?? ""),
    icon: row.icon ? String(row.icon) : null,
    description: row.description ? String(row.description) : null,
    sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0,
    status: row.status ? String(row.status) : null,
    is_active: typeof row.is_active === "boolean" ? Boolean(row.is_active) : null,
    ...(subcategories.length > 0 ? { metadata: { subcategories } } : {}),
    created_at: row.created_at ? String(row.created_at) : null,
    updated_at: row.updated_at ? String(row.updated_at) : null,
  };
}

function getCategoryPath(categoryMap: Map<string, PublicCategory>, categoryId: string | null): string {
  if (!categoryId) return "";
  const names: string[] = [];
  const seen = new Set<string>();
  let cursor = categoryMap.get(categoryId) ?? null;
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    if (cursor.name) names.unshift(cursor.name);
    cursor = cursor.parent_id ? categoryMap.get(cursor.parent_id) ?? null : null;
  }
  return names.join(" / ");
}

export const HIDDEN_CATALOG_CARRIER_SLUGS = new Set([
  "api-otp-gmail-service",
  "api-otp-service",
  "temp-phone-5sim-service",
  "global-sms-verification",
]);

export function isHiddenCatalogCarrierProduct(raw: {
  slug?: unknown;
  metadata?: unknown;
} | null | undefined): boolean {
  if (!raw || typeof raw !== "object") return false;
  const slug = String(raw.slug ?? "").trim().toLowerCase();
  if (slug && (HIDDEN_CATALOG_CARRIER_SLUGS.has(slug) || slug.startsWith("internal-"))) {
    return true;
  }
  const meta =
    raw.metadata && typeof raw.metadata === "object" && !Array.isArray(raw.metadata)
      ? (raw.metadata as Record<string, unknown>)
      : null;
  return meta?.hidden_from_standard_catalog === true;
}

function isHiddenCarrier(raw: RawProductRow): boolean {
  return isHiddenCatalogCarrierProduct(raw);
}

function extractSafeCatalogProductMeta(rawMetadata: unknown): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  const deliveryMode = extractDeliveryModeFromMetadata(rawMetadata);
  if (deliveryMode) safe.delivery_mode = deliveryMode;
  if (rawMetadata && typeof rawMetadata === "object" && !Array.isArray(rawMetadata)) {
    const rec = rawMetadata as Record<string, unknown>;
    if (typeof rec.subcategory === "string" && rec.subcategory.trim()) {
      safe.subcategory = rec.subcategory.trim().slice(0, 120);
    }
    if (rec.pin_all_subcategories === true || rec.pinned_top === true) {
      safe.pin_all_subcategories = true;
    }
    const salesBoost = Number(rec.sales_boost ?? rec.salesCount ?? 0);
    if (Number.isSafeInteger(salesBoost) && salesBoost > 0) {
      safe.sales_boost = salesBoost;
    }
    const safeEsimMeta = sanitizePublicEsimMeta(rec);
    Object.assign(safe, safeEsimMeta);
  }
  return safe;
}

export function buildVisibleCatalogBaseFromRows(input: {
  rawCategories: RawCategoryRow[];
  rawProducts: RawProductRow[];
  rawSkus: RawSkuRow[];
}): VisibleCatalogBase {
  const { rawCategories, rawProducts, rawSkus } = input;
  const visibility = buildEffectiveCategoryVisibility(
    rawCategories.map((row) => ({
      id: String(row.id),
      parent_id: row.parent_id ? String(row.parent_id) : null,
      level: Number(row.level ?? 1),
      slug: String(row.slug ?? ""),
      status: row.status ? String(row.status) : null,
      is_active: typeof row.is_active === "boolean" ? row.is_active : null,
    }))
  );
  const categories = filterEffectivelyVisibleCategories(rawCategories.map(normalizeCategoryRow));
  const categoryMap = new Map(categories.map((cat) => [cat.id, cat]));

  const skuMap = new Map<string, RawSkuRow[]>();
  for (const sku of rawSkus) {
    if (!sku.product_id) continue;
    if (!VISIBLE_STATUSES.includes(String(sku.status ?? ""))) continue;
    const list = skuMap.get(sku.product_id) ?? [];
    list.push(sku);
    skuMap.set(sku.product_id, list);
  }

  const products: PublicCatalogProductRow[] = [];
  for (const raw of rawProducts) {
    const status = String(raw.status ?? "");
    if (!VISIBLE_STATUSES.includes(status)) continue;
    if (isHiddenCarrier(raw)) continue;
    if (isRetiredStorefrontProduct(raw)) continue;
    const categoryId = raw.category_id ? String(raw.category_id) : null;
    if (!categoryId || visibility.get(categoryId) !== true) continue;

    // Compute SKU price/stock summary BEFORE white-label slug normalization so
    // DB `sku_code` entries that still carry raw prefixes match accurately.
    const productId = String(raw.id);
    const skus = skuMap.get(productId) ?? [];
    const summary = derivePublicCatalogSkuSummary(raw, skus);
    const matchedSkuPrice = resolveMatchedSlugSkuPrice(raw, skus);
    const base = normalizePublicProduct(raw);
    const safeMeta = extractSafeCatalogProductMeta(raw.metadata);
    const mergedMeta: Record<string, unknown> = { ...safeMeta };
    if (matchedSkuPrice !== null) mergedMeta.matchedSkuPrice = matchedSkuPrice;

    products.push({
      ...base,
      image_url: skus.find((sku) => sku.image_url)?.image_url ?? base.image_url,
      price: matchedSkuPrice ?? summary.minPrice,
      stock: summary.effectiveStock,
      has_skus: summary.productHasSkus,
      delivery_type: skus.find((sku) => sku.delivery_type)?.delivery_type ?? base.delivery_type,
      metadata: Object.keys(mergedMeta).length > 0 ? mergedMeta : null,
      category_path: getCategoryPath(categoryMap, base.category_id),
      min_price: summary.minPrice,
      max_price: summary.maxPrice,
      ...(matchedSkuPrice !== null ? { matched_sku_price: matchedSkuPrice } : {}),
      effective_stock: summary.effectiveStock,
    });
  }

  return { categories, products };
}

function isProductOutOfStockForSort(product: PublicCatalogProductRow): boolean {
  const deliveryMode =
    typeof product.metadata?.delivery_mode === "string"
      ? product.metadata.delivery_mode
      : product.delivery_type;
  if (isPreorderDeliveryMode(deliveryMode, product.metadata)) {
    return false;
  }
  return product.status === "sold_out" || Number(product.effective_stock ?? product.stock ?? 0) <= 0;
}

function sortSsrCatalogProducts(
  products: PublicCatalogProductRow[],
  categoryMap: Map<string, PublicCategory>
): PublicCatalogProductRow[] {
  return [...products].sort((a, b) => {
    const aOut = isProductOutOfStockForSort(a) ? 1 : 0;
    const bOut = isProductOutOfStockForSort(b) ? 1 : 0;
    if (aOut !== bOut) return aOut - bOut;

    const aPinned = Boolean(a.metadata?.pin_all_subcategories || a.metadata?.pinned_top) ? 0 : 1;
    const bPinned = Boolean(b.metadata?.pin_all_subcategories || b.metadata?.pinned_top) ? 0 : 1;
    if (aPinned !== bPinned) return aPinned - bPinned;

    const aCat = a.category_id ? categoryMap.get(a.category_id) : undefined;
    const bCat = b.category_id ? categoryMap.get(b.category_id) : undefined;
    const aRoot = aCat?.parent_id ? categoryMap.get(aCat.parent_id) : aCat;
    const bRoot = bCat?.parent_id ? categoryMap.get(bCat.parent_id) : bCat;
    const catOrder =
      (aRoot?.sort_order ?? 0) - (bRoot?.sort_order ?? 0) ||
      (aCat?.sort_order ?? 0) - (bCat?.sort_order ?? 0);
    if (catOrder !== 0) return catOrder;

    const prodOrder = Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0);
    if (prodOrder !== 0) return prodOrder;

    const updatedDiff =
      (Date.parse(b.updated_at ?? "") || 0) - (Date.parse(a.updated_at ?? "") || 0);
    if (updatedDiff !== 0) return updatedDiff;

    return a.id.localeCompare(b.id);
  });
}

export function isMissingColumnError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = String((error as { code?: unknown }).code ?? "").trim().toUpperCase();
  return code === "42703" || code === "PGRST204";
}

export async function queryAllRawCategories(
  supabase: ReturnType<typeof getSupabasePublicAnonClient>
): Promise<RawCategoryRow[]> {
  // Always use `select("*")` (matching `/api/catalog/categories`) so legacy schemas
  // without an optional `categories.metadata` column never fail PostgREST validation.
  const { data, error } = await supabase
    .from("categories")
    .select("*")
    .order("level", { ascending: true })
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) {
    throw new Error(`categories query failed: ${error.code ?? ""} ${error.message}`);
  }
  return (data ?? []) as RawCategoryRow[];
}

export async function queryAllRawProducts(
  supabase: ReturnType<typeof getSupabasePublicAnonClient>,
  preferMetadata: boolean
): Promise<RawProductRow[]> {
  const runBatchQuery = async (selectFields: string): Promise<RawProductRow[]> => {
    const rows: RawProductRow[] = [];
    for (let offset = 0; offset < MAX_PRODUCTS; offset += CHUNK_SIZE) {
      const { data, error } = await supabase
        .from("products")
        .select(selectFields)
        .in("status", VISIBLE_STATUSES)
        .order("sort_order", { ascending: true })
        .order("id", { ascending: true })
        .range(offset, offset + CHUNK_SIZE - 1);
      if (error) {
        throw error;
      }
      const batch = (data ?? []) as unknown as RawProductRow[];
      rows.push(...batch);
      if (batch.length < CHUNK_SIZE) break;
    }
    return rows;
  };

  if (preferMetadata) {
    try {
      return await runBatchQuery(PRODUCT_FIELDS_WITH_METADATA);
    } catch (metaError) {
      if (isMissingColumnError(metaError)) {
        console.warn(
          "[catalog-ssr] products.metadata column missing, retrying base public columns:",
          metaError instanceof Error ? metaError.message : String(metaError)
        );
        return runBatchQuery(PRODUCT_FIELDS_BASE);
      }
      throw metaError;
    }
  }

  return runBatchQuery(PRODUCT_FIELDS_BASE);
}

export async function queryAllRawSkus(
  supabase: ReturnType<typeof getSupabasePublicAnonClient>
): Promise<RawSkuRow[]> {
  const rows: RawSkuRow[] = [];
  for (let offset = 0; offset < MAX_SKUS; offset += CHUNK_SIZE) {
    const { data, error } = await supabase
      .from("product_skus")
      .select("id,product_id,sku_code,price,stock,status,delivery_type,image_url")
      .in("status", VISIBLE_STATUSES)
      .order("id", { ascending: true })
      .range(offset, offset + CHUNK_SIZE - 1);
    if (error) {
      throw new Error(`product_skus query failed: ${error.code ?? ""} ${error.message}`);
    }
    const batch = (data ?? []) as RawSkuRow[];
    rows.push(...batch);
    if (batch.length < CHUNK_SIZE) break;
  }
  return rows;
}

export async function loadVisibleCatalogBaseWithClient(
  supabase: ReturnType<typeof getSupabasePublicAnonClient>,
  preferMetadata: boolean
): Promise<VisibleCatalogBase> {
  const [rawCategories, rawProducts, rawSkus] = await Promise.all([
    queryAllRawCategories(supabase),
    queryAllRawProducts(supabase, preferMetadata),
    queryAllRawSkus(supabase),
  ]);

  if (rawCategories.length === 0 || rawProducts.length === 0) {
    throw new Error("empty catalog snapshot");
  }

  const base = buildVisibleCatalogBaseFromRows({
    rawCategories,
    rawProducts,
    rawSkus,
  });

  if (base.categories.length === 0 || base.products.length === 0) {
    throw new Error("empty catalog snapshot");
  }

  return base;
}

async function fetchVisibleCatalogBase(): Promise<VisibleCatalogBase | null> {
  if (!hasSupabaseServerConfig()) return null;

  try {
    return await ssrCatalogBaseCache.getOrLoad(async () => {
      const service = getSupabaseServiceRoleClient();
      const supabase = service ?? getSupabasePublicAnonClient();
      const preferMetadata = Boolean(service);
      return loadVisibleCatalogBaseWithClient(supabase, preferMetadata);
    });
  } catch (error) {
    console.error(
      "[catalog-ssr] fetchVisibleCatalogBase failed:",
      error instanceof Error ? error.message : String(error)
    );
    return null;
  }
}

function matchesCategoryRouteKey(
  category: PublicCategory,
  rawKey: string,
  catalogKey: MallCategoryKey
): boolean {
  const key = normalizeText(rawKey);
  if (!key) return false;
  const slug = normalizeText(category.slug);
  const name = normalizeText(category.name);
  const code =
    catalogKey === "sim-cards" ? normalizeText(simRegionCode(category.slug, category.name) ?? "") : "";
  const strippedSlug = slug.replace(
    /^sim-cards?-|^digital-accounts?-|^ai-membership-|^gift-cards?-/,
    ""
  );
  return (
    category.slug === rawKey ||
    category.id === rawKey ||
    slug === key ||
    strippedSlug === key ||
    name === key ||
    (Boolean(code) && code === key) ||
    (catalogKey === "sim-cards" &&
      key === "giffgaff" &&
      (code === "uk" || slug.includes("uk") || name.includes("英国"))) ||
    (catalogKey === "sim-cards" &&
      key === "one-nz" &&
      (code === "nz" || slug.includes("nz") || name.includes("新西兰"))) ||
    (catalogKey === "sim-cards" &&
      key === "haha-sim" &&
      (code === "hk" || slug.includes("hk") || name.includes("香港"))) ||
    (catalogKey === "sim-cards" &&
      key === "rakuten-mobile" &&
      (code === "jp" || slug.includes("jp") || name.includes("日本")))
  );
}

function collectDescendantIds(categories: PublicCategory[], rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  const walk = (parentId: string) => {
    for (const cat of categories) {
      if (cat.parent_id === parentId && !ids.has(cat.id)) {
        ids.add(cat.id);
        walk(cat.id);
      }
    }
  };
  walk(rootId);
  return ids;
}

export type CategoryMallSsrData = {
  categories: PublicCategory[];
  primaryCategory: PublicCategory | null;
  secondaryCategories: PublicCategory[];
  activeCategory: PublicCategory | null;
  matchedFilterParam: boolean;
  products: PublicCatalogProductRow[];
  total: number;
};

export function buildCategoryMallSsrDataFromBase(
  base: VisibleCatalogBase | null,
  catalogKey: MallCategoryKey,
  filterParam?: string | null
): CategoryMallSsrData {
  if (!base) {
    return {
      categories: [],
      primaryCategory: null,
      secondaryCategories: [],
      activeCategory: null,
      matchedFilterParam: false,
      products: [],
      total: 0,
    };
  }

  const config = CORE_MALL_CATEGORY_CONFIGS[catalogKey];
  const primary = findPrimaryCategory(base.categories, config) ?? null;
  if (!primary) {
    return {
      categories: base.categories,
      primaryCategory: null,
      secondaryCategories: [],
      activeCategory: null,
      matchedFilterParam: false,
      products: [],
      total: 0,
    };
  }

  const categoryMap = new Map(base.categories.map((cat) => [cat.id, cat]));
  const secondaryCategories = getChildCategories(base.categories, primary.id);
  const trimmedFilter = String(filterParam ?? "").trim();
  const matchedSecondary = trimmedFilter
    ? secondaryCategories.find((cat) => matchesCategoryRouteKey(cat, trimmedFilter, catalogKey)) ?? null
    : null;

  const pickProductsForCategory = (targetCategory: PublicCategory) => {
    const targetIds = collectDescendantIds(base.categories, targetCategory.id);
    return sortSsrCatalogProducts(
      base.products.filter((product) => Boolean(product.category_id && targetIds.has(product.category_id))),
      categoryMap
    );
  };

  let activeCategory: PublicCategory = matchedSecondary ?? secondaryCategories[0] ?? primary;
  let products = pickProductsForCategory(activeCategory);

  // On unfiltered category landings, if the first secondary category happens to have
  // zero active products, fall back to the first secondary category with active items
  // so visitors and search crawlers never land on an empty list / ItemList=0.
  if (!trimmedFilter && secondaryCategories.length > 1) {
    const hasActiveInDefault = products.some((p) => p.status === "active");
    if (!hasActiveInDefault) {
      for (const candidate of secondaryCategories.slice(1)) {
        const candidateProducts = pickProductsForCategory(candidate);
        if (candidateProducts.some((p) => p.status === "active")) {
          activeCategory = candidate;
          products = candidateProducts;
          break;
        }
      }
    }
  }

  return {
    categories: base.categories,
    primaryCategory: primary,
    secondaryCategories,
    activeCategory,
    matchedFilterParam: Boolean(trimmedFilter && matchedSecondary),
    products,
    total: products.length,
  };
}

export async function loadCategoryMallSsrData(
  catalogKey: MallCategoryKey,
  filterParam?: string | null
): Promise<CategoryMallSsrData> {
  try {
    const base = await fetchVisibleCatalogBase();
    return buildCategoryMallSsrDataFromBase(base, catalogKey, filterParam);
  } catch (error) {
    console.error(`[loadCategoryMallSsrData:${catalogKey}] SSR fallback after error:`, error);
    return buildCategoryMallSsrDataFromBase(null, catalogKey, filterParam);
  }
}

export type SimCardsSsrData = {
  categories: PublicCategory[];
  secondaryCategories: PublicCategory[];
  activeCategory: PublicCategory | null;
  matchedCountryParam: boolean;
  products: PublicCatalogProductRow[];
  total: number;
};

export async function loadSimCardsSsrData(countryParam?: string | null): Promise<SimCardsSsrData> {
  const data = await loadCategoryMallSsrData("sim-cards", countryParam);
  return {
    categories: data.categories,
    secondaryCategories: data.secondaryCategories,
    activeCategory: data.activeCategory,
    matchedCountryParam: data.matchedFilterParam,
    products: data.products,
    total: data.total,
  };
}

export type AllProductsSsrData = {
  categories: PublicCategory[];
  products: PublicCatalogProductRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export function buildAllProductsSsrDataFromBase(
  base: VisibleCatalogBase | null,
  page = 1,
  pageSize = 48
): AllProductsSsrData {
  if (!base) {
    return {
      categories: [],
      products: [],
      total: 0,
      page: 1,
      pageSize,
      totalPages: 1,
    };
  }
  const categoryMap = new Map(base.categories.map((cat) => [cat.id, cat]));
  const sorted = sortSsrCatalogProducts(base.products, categoryMap);
  const total = sorted.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.max(1, Math.min(page, totalPages));
  const from = (safePage - 1) * pageSize;
  return {
    categories: base.categories,
    products: sorted.slice(from, from + pageSize),
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
}

export async function loadAllProductsSsrData(page = 1, pageSize = 48): Promise<AllProductsSsrData> {
  try {
    const base = await fetchVisibleCatalogBase();
    return buildAllProductsSsrDataFromBase(base, page, pageSize);
  } catch (error) {
    console.error("[loadAllProductsSsrData] SSR fallback after transient error:", error);
    return buildAllProductsSsrDataFromBase(null, page, pageSize);
  }
}

export type EsimZoneSsrData = {
  categories: PublicCategory[];
  products: PublicCatalogProductRow[];
  total: number;
};

export function buildEsimZoneSsrDataFromBase(base: VisibleCatalogBase | null): EsimZoneSsrData {
  if (!base) {
    return { categories: [], products: [], total: 0 };
  }
  const esimProducts = base.products.filter((product) => isEsimZoneProduct(product));
  const sorted = [...esimProducts].sort((a, b) => {
    const aOut = isProductOutOfStockForSort(a) ? 1 : 0;
    const bOut = isProductOutOfStockForSort(b) ? 1 : 0;
    if (aOut !== bOut) return aOut - bOut;

    const aCls = classifyEsimCatalogProduct(a);
    const bCls = classifyEsimCatalogProduct(b);
    const sceneDiff = getEsimSceneSortRank(aCls.scene) - getEsimSceneSortRank(bCls.scene);
    if (sceneDiff !== 0) return sceneDiff;

    const aPinned = Boolean(a.metadata?.pin_all_subcategories || a.metadata?.pinned_top) ? 0 : 1;
    const bPinned = Boolean(b.metadata?.pin_all_subcategories || b.metadata?.pinned_top) ? 0 : 1;
    if (aPinned !== bPinned) return aPinned - bPinned;

    const prodOrder = Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0);
    if (prodOrder !== 0) return prodOrder;

    const priceDiff = Number(a.price ?? 0) - Number(b.price ?? 0);
    if (priceDiff !== 0) return priceDiff;

    return a.id.localeCompare(b.id);
  });

  return {
    categories: base.categories,
    products: sorted,
    total: sorted.length,
  };
}

export async function loadEsimZoneSsrData(): Promise<EsimZoneSsrData> {
  try {
    const base = await fetchVisibleCatalogBase();
    return buildEsimZoneSsrDataFromBase(base);
  } catch (error) {
    console.error("[loadEsimZoneSsrData] SSR fallback after transient error:", error);
    return buildEsimZoneSsrDataFromBase(null);
  }
}
