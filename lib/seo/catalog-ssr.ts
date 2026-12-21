import "server-only";

import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import {
  buildEffectiveCategoryVisibility,
  filterEffectivelyVisibleCategories,
} from "@/lib/catalog/effective-category-visibility.mjs";
import { derivePublicCatalogSkuSummary } from "@/lib/products/public-catalog-sku-summary.mjs";
import { extractDeliveryModeFromMetadata } from "@/lib/products/delivery-and-stock";
import { simRegionCode } from "@/lib/catalog/storefront-category-visuals";
import {
  findPrimaryCategory,
  getChildCategories,
  normalizePublicProduct,
  normalizeText,
  parseCategorySubcategories,
  type PublicCatalogProductRow,
  type PublicCategory,
} from "@/lib/supabase/public-catalog";

type RawCategoryRow = Record<string, unknown>;
type RawProductRow = Record<string, unknown>;
type RawSkuRow = {
  id: string;
  product_id: string | null;
  sku_code: string | null;
  price: number | string | null;
  stock: number | string | null;
  status: string | null;
  delivery_type: string | null;
  image_url: string | null;
};

const VISIBLE_STATUSES = ["active", "sold_out"];
const CHUNK_SIZE = 1000;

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

function isHiddenCarrier(raw: RawProductRow): boolean {
  if (String(raw.slug ?? "").toLowerCase() === "api-otp-gmail-service") return true;
  const meta = raw.metadata && typeof raw.metadata === "object" && !Array.isArray(raw.metadata)
    ? (raw.metadata as Record<string, unknown>)
    : null;
  return meta?.hidden_from_standard_catalog === true;
}

async function fetchVisibleCatalogBase(): Promise<{
  categories: PublicCategory[];
  products: PublicCatalogProductRow[];
} | null> {
  if (!hasSupabaseServerConfig()) return null;
  const service = getSupabaseServiceRoleClient();
  const supabase = service ?? getSupabaseServerClient();
  const includeMetadata = Boolean(service);

  const categoriesRes = await supabase
    .from("categories")
    .select("id,parent_id,level,name,slug,icon,description,sort_order,is_active,metadata,created_at,updated_at")
    .order("level", { ascending: true })
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (categoriesRes.error) return null;

  const rawCategories = (categoriesRes.data ?? []) as RawCategoryRow[];
  const visibility = buildEffectiveCategoryVisibility(
    rawCategories.map((row) => ({
      id: String(row.id),
      parent_id: row.parent_id ? String(row.parent_id) : null,
      level: Number(row.level ?? 1),
      is_active: typeof row.is_active === "boolean" ? row.is_active : null,
    }))
  );
  const categories = filterEffectivelyVisibleCategories(rawCategories.map(normalizeCategoryRow));
  const categoryMap = new Map(categories.map((cat) => [cat.id, cat]));

  const rawProducts: RawProductRow[] = [];
  const productFields = includeMetadata
    ? "id,category_id,name,slug,short_description,price,original_price,stock,has_skus,delivery_type,status,image_url,sort_order,created_at,updated_at,metadata"
    : "id,category_id,name,slug,short_description,price,original_price,stock,has_skus,delivery_type,status,image_url,sort_order,created_at,updated_at";

  for (let offset = 0; offset < 5000; offset += CHUNK_SIZE) {
    const { data, error } = await supabase
      .from("products")
      .select(productFields)
      .in("status", VISIBLE_STATUSES)
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + CHUNK_SIZE - 1);
    if (error) return null;
    const batch = (data ?? []) as unknown as RawProductRow[];
    rawProducts.push(...batch);
    if (batch.length < CHUNK_SIZE) break;
  }

  const skuMap = new Map<string, RawSkuRow[]>();
  for (let offset = 0; offset < 20000; offset += CHUNK_SIZE) {
    const { data, error } = await supabase
      .from("product_skus")
      .select("id,product_id,sku_code,price,stock,status,delivery_type,image_url")
      .in("status", VISIBLE_STATUSES)
      .order("id", { ascending: true })
      .range(offset, offset + CHUNK_SIZE - 1);
    if (error) break;
    const batch = (data ?? []) as RawSkuRow[];
    for (const sku of batch) {
      if (!sku.product_id) continue;
      const list = skuMap.get(sku.product_id) ?? [];
      list.push(sku);
      skuMap.set(sku.product_id, list);
    }
    if (batch.length < CHUNK_SIZE) break;
  }

  const products: PublicCatalogProductRow[] = [];
  for (const raw of rawProducts) {
    if (isHiddenCarrier(raw)) continue;
    const categoryId = raw.category_id ? String(raw.category_id) : null;
    if (!categoryId || visibility.get(categoryId) !== true) continue;

    const base = normalizePublicProduct(raw);
    const skus = skuMap.get(base.id) ?? [];
    const summary = derivePublicCatalogSkuSummary(base, skus);
    const normalizedSlug = base.slug.trim().toLowerCase();
    const matchedSku = normalizedSlug
      ? skus.find((sku) => sku.status === "active" && String(sku.sku_code ?? "").trim().toLowerCase() === normalizedSlug) ??
        skus.find((sku) => String(sku.sku_code ?? "").trim().toLowerCase() === normalizedSlug)
      : undefined;
    const matchedSkuPrice = matchedSku && Number.isFinite(Number(matchedSku.price)) && Number(matchedSku.price) > 0
      ? Number(matchedSku.price)
      : null;
    const deliveryMode = includeMetadata ? extractDeliveryModeFromMetadata(raw.metadata) : null;
    const mergedMeta: Record<string, unknown> = { ...(base.metadata ?? {}) };
    if (deliveryMode) mergedMeta.delivery_mode = deliveryMode;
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
      effective_stock: summary.effectiveStock,
    });
  }

  return { categories, products };
}

function matchesSimCountryKey(category: PublicCategory, rawKey: string): boolean {
  const key = normalizeText(rawKey);
  if (!key) return false;
  const slug = normalizeText(category.slug);
  const name = normalizeText(category.name);
  const code = normalizeText(simRegionCode(category.slug, category.name) ?? "");
  const strippedSlug = slug.replace(/^sim-cards?-/, "");
  return (
    category.slug === rawKey ||
    category.id === rawKey ||
    slug === key ||
    strippedSlug === key ||
    name === key ||
    (Boolean(code) && code === key) ||
    (key === "giffgaff" && (code === "uk" || slug.includes("uk") || name.includes("英国"))) ||
    (key === "one-nz" && (code === "nz" || slug.includes("nz") || name.includes("新西兰"))) ||
    (key === "haha-sim" && (code === "hk" || slug.includes("hk") || name.includes("香港"))) ||
    (key === "rakuten-mobile" && (code === "jp" || slug.includes("jp") || name.includes("日本")))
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

export type SimCardsSsrData = {
  categories: PublicCategory[];
  secondaryCategories: PublicCategory[];
  activeCategory: PublicCategory | null;
  matchedCountryParam: boolean;
  products: PublicCatalogProductRow[];
  total: number;
};

const SIM_CARDS_CONFIG = {
  productCategory: "sim-cards" as const,
  primaryNames: ["国际 SIM 卡", "国际电话卡", "电话卡", "国际Sim卡", "Sim卡"],
  primarySlugs: ["sim-cards", "phone-cards", "international-phone-cards"],
};

export async function loadSimCardsSsrData(countryParam?: string | null): Promise<SimCardsSsrData> {
  try {
    const base = await fetchVisibleCatalogBase();
    if (!base) {
      return {
        categories: [],
        secondaryCategories: [],
        activeCategory: null,
        matchedCountryParam: false,
        products: [],
        total: 0,
      };
    }

    const primary = findPrimaryCategory(base.categories, SIM_CARDS_CONFIG);
    if (!primary) {
      return {
        categories: base.categories,
        secondaryCategories: [],
        activeCategory: null,
        matchedCountryParam: false,
        products: [],
        total: 0,
      };
    }

    const secondaryCategories = getChildCategories(base.categories, primary.id);
    const trimmedCountry = String(countryParam ?? "").trim();
    const matchedSecondary = trimmedCountry
      ? secondaryCategories.find((cat) => matchesSimCountryKey(cat, trimmedCountry)) ?? null
      : null;

    const activeCategory =
      matchedSecondary ??
      secondaryCategories[0] ??
      primary;

    const targetCategoryIds = collectDescendantIds(base.categories, activeCategory.id);
    const products = base.products
      .filter((product) => Boolean(product.category_id && targetCategoryIds.has(product.category_id)))
      .sort((a, b) => {
        const aOut = a.status === "sold_out" || Number(a.effective_stock ?? a.stock ?? 0) <= 0 ? 1 : 0;
        const bOut = b.status === "sold_out" || Number(b.effective_stock ?? b.stock ?? 0) <= 0 ? 1 : 0;
        if (aOut !== bOut) return aOut - bOut;
        return Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0);
      });

    return {
      categories: base.categories,
      secondaryCategories,
      activeCategory,
      matchedCountryParam: Boolean(trimmedCountry && matchedSecondary),
      products,
      total: products.length,
    };
  } catch (error) {
    console.error("[loadSimCardsSsrData] SSR fallback after transient error:", error);
    return {
      categories: [],
      secondaryCategories: [],
      activeCategory: null,
      matchedCountryParam: false,
      products: [],
      total: 0,
    };
  }
}

export type AllProductsSsrData = {
  categories: PublicCategory[];
  products: PublicCatalogProductRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export async function loadAllProductsSsrData(page = 1, pageSize = 48): Promise<AllProductsSsrData> {
  try {
    const base = await fetchVisibleCatalogBase();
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
    const sorted = [...base.products].sort((a, b) => {
      const aOut = a.status === "sold_out" || Number(a.effective_stock ?? a.stock ?? 0) <= 0 ? 1 : 0;
      const bOut = b.status === "sold_out" || Number(b.effective_stock ?? b.stock ?? 0) <= 0 ? 1 : 0;
      if (aOut !== bOut) return aOut - bOut;
      return Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0);
    });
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
  } catch (error) {
    console.error("[loadAllProductsSsrData] SSR fallback after transient error:", error);
    return {
      categories: [],
      products: [],
      total: 0,
      page: 1,
      pageSize,
      totalPages: 1,
    };
  }
}
