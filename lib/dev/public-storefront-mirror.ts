import { NextResponse } from "next/server";

import { fallbackCategoriesByPath, type StorefrontFallbackCategory } from "@/lib/catalog/storefront-category-visuals";
import { hasSupabaseServerConfig } from "@/lib/supabase/server";
import type { PublicCategory, PublicCategorySubcategoryItem } from "@/lib/supabase/public-catalog";

const UPSTREAM_PUBLIC_ORIGIN = "https://www.jianlian.shop";
const REQUEST_TIMEOUT_MS = 16_000;
const CATEGORY_CACHE_TTL_MS = 600_000;
const MAX_PRODUCT_SCAN_PAGES = 8;
const PRODUCT_SCAN_PAGE_SIZE = 500;

const ALLOWED_EXACT_MIRROR_PATHS = new Set([
  "/api/catalog/products",
  "/api/catalog/product-counts",
  "/api/settings/public",
  "/api/recharges/channels",
  "/api/legal/current",
]);

const PRODUCT_DETAIL_PATH_RE = /^\/api\/catalog\/products\/[A-Za-z0-9._~%-]{1,180}$/;

const PRIMARY_PRESETS: Array<{
  route: string;
  slug: string;
  sortOrder: number;
  knownNames: string[];
}> = [
  {
    route: "/products/sim-cards",
    slug: "sim-cards",
    sortOrder: 10,
    knownNames: ["国际 SIM 卡", "国际电话卡"],
  },
  {
    route: "/products/digital-accounts",
    slug: "digital-accounts",
    sortOrder: 20,
    knownNames: ["数字 / 社媒账号", "数字账号", "社媒账号"],
  },
  {
    route: "/products/ai-membership",
    slug: "ai-membership",
    sortOrder: 30,
    knownNames: ["AI 会员充值", "AI 会员"],
  },
  {
    route: "/products/gift-cards",
    slug: "gift-cards",
    sortOrder: 40,
    knownNames: ["礼品卡 / 充值卡", "礼品卡"],
  },
];

type UpstreamProductCountItem = {
  primaryCategoryId?: unknown;
  secondaryCategoryId?: unknown;
  total?: unknown;
};

type UpstreamProductItem = {
  category_id?: unknown;
  category_path?: unknown;
  short_description?: unknown;
  metadata?: unknown;
};

let categoryCache: { categories: PublicCategory[]; expiresAt: number } | null = null;
let categoryInFlight: Promise<PublicCategory[]> | null = null;

/**
 * Local-preview-only read-only public mirror guard.
 * Strictly disabled in production and whenever local Supabase env vars exist.
 */
export function isDevPublicMirrorEnabled(): boolean {
  return process.env.NODE_ENV === "development" && !hasSupabaseServerConfig();
}

export function isAllowedPublicMirrorPath(pathname: string): boolean {
  if (!pathname.startsWith("/") || pathname.includes("..") || pathname.includes("\\")) {
    return false;
  }
  if (ALLOWED_EXACT_MIRROR_PATHS.has(pathname)) return true;
  return PRODUCT_DETAIL_PATH_RE.test(pathname);
}

async function fetchUpstreamPublicJson(pathWithQuery: string): Promise<{ status: number; ok: boolean; body: unknown }> {
  const parsed = new URL(pathWithQuery, UPSTREAM_PUBLIC_ORIGIN);
  if (parsed.origin !== UPSTREAM_PUBLIC_ORIGIN || !isAllowedPublicMirrorPath(parsed.pathname)) {
    throw new Error("DISALLOWED_DEV_MIRROR_PATH");
  }

  const response = await fetch(parsed.toString(), {
    method: "GET",
    cache: "no-store",
    headers: {
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const body = (await response.json().catch(() => null)) as unknown;
  return { status: response.status, ok: response.ok, body };
}

export async function proxyDevPublicMirrorJson(pathWithQuery: string): Promise<NextResponse> {
  if (!isDevPublicMirrorEnabled()) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  try {
    const upstream = await fetchUpstreamPublicJson(pathWithQuery);
    if (upstream.body === null) {
      return NextResponse.json(
        { error: "本地公开镜像上游返回异常，请稍后重试" },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(upstream.body, {
      status: upstream.status,
      headers: {
        "Cache-Control": "no-store",
        "X-Jianlian-Dev-Mirror": "readonly-public",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "无法连接正式站公开只读接口，请检查网络后重试" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function tryProxyDevPublicMirrorJson(pathWithQuery: string): Promise<NextResponse | null> {
  if (!isDevPublicMirrorEnabled()) return null;
  try {
    const upstream = await fetchUpstreamPublicJson(pathWithQuery);
    if (!upstream.ok || upstream.body === null) return null;
    return NextResponse.json(upstream.body, {
      status: upstream.status,
      headers: {
        "Cache-Control": "no-store",
        "X-Jianlian-Dev-Mirror": "readonly-public",
      },
    });
  } catch {
    return null;
  }
}

function normalizeMatchText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, "");
}

function slugifyFallback(name: string, id: string): string {
  const ascii = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return ascii || `cat-${id.slice(0, 8)}`;
}

function extractProductSubcategory(item: UpstreamProductItem): string {
  if (item.metadata && typeof item.metadata === "object" && !Array.isArray(item.metadata)) {
    const metaSub = (item.metadata as Record<string, unknown>).subcategory;
    if (typeof metaSub === "string" && metaSub.trim()) {
      return metaSub.trim();
    }
  }
  const shortDesc = typeof item.short_description === "string" ? item.short_description.trim() : "";
  const match = shortDesc.match(/^【([^】]{1,60})】/);
  return match?.[1]?.trim() ?? "";
}

function matchPrimaryPreset(primaryName: string) {
  const normalized = normalizeMatchText(primaryName);
  return PRIMARY_PRESETS.find((preset) =>
    preset.knownNames.some((candidate) => {
      const target = normalizeMatchText(candidate);
      return normalized === target || normalized.includes(target) || target.includes(normalized);
    })
  );
}

function inferPrimaryNameFromPaths(paths: string[]): string {
  const cleaned = Array.from(new Set(paths.map((item) => item.trim()).filter(Boolean)));
  if (cleaned.length === 0) return "";

  const splitPaths = cleaned.map((item) =>
    item
      .split(" / ")
      .map((part) => part.trim())
      .filter(Boolean)
  );

  // If multiple distinct secondary paths share the same primary, their longest common
  // segment prefix cleanly separates primary names that contain " / " (e.g. "数字 / 社媒账号").
  if (splitPaths.length >= 2) {
    const first = splitPaths[0];
    let commonLength = 0;
    while (
      commonLength < first.length - 1 &&
      splitPaths.every((segments) => segments.length > commonLength + 1 && segments[commonLength] === first[commonLength])
    ) {
      commonLength += 1;
    }
    if (commonLength > 0) {
      return first.slice(0, commonLength).join(" / ");
    }
  }

  const sample = cleaned[0];
  for (const preset of PRIMARY_PRESETS) {
    for (const knownName of preset.knownNames) {
      if (sample.startsWith(`${knownName} / `)) {
        return knownName;
      }
    }
  }

  const singleSegments = splitPaths[0];
  if (singleSegments.length >= 2) {
    return singleSegments.slice(0, -1).join(" / ");
  }
  return sample;
}

function extractSecondaryName(categoryPath: string, primaryName: string): string {
  const trimmedPath = categoryPath.trim();
  const prefix = `${primaryName} / `;
  if (primaryName && trimmedPath.startsWith(prefix)) {
    return trimmedPath.slice(prefix.length).trim();
  }
  const parts = trimmedPath
    .split(" / ")
    .map((part) => part.trim())
    .filter(Boolean);
  return parts[parts.length - 1] ?? trimmedPath;
}

function matchFallbackSecondary(
  secondaryName: string,
  fallbacks: StorefrontFallbackCategory[]
): { item: StorefrontFallbackCategory; index: number } | null {
  const normalizedName = normalizeMatchText(secondaryName);
  for (let index = 0; index < fallbacks.length; index += 1) {
    const item = fallbacks[index];
    const candidates = [item.name, item.slug, ...(item.aliases ?? [])].map(normalizeMatchText);
    if (candidates.some((candidate) => candidate && (candidate === normalizedName || normalizedName.includes(candidate)))) {
      return { item, index };
    }
  }
  return null;
}

async function buildDevMirrorPublicCategories(): Promise<PublicCategory[]> {
  const [countsRes, firstProductsRes] = await Promise.all([
    fetchUpstreamPublicJson("/api/catalog/product-counts"),
    fetchUpstreamPublicJson(`/api/catalog/products?page=1&pageSize=${PRODUCT_SCAN_PAGE_SIZE}`),
  ]);

  if (!countsRes.ok || !firstProductsRes.ok) {
    throw new Error("UPSTREAM_PUBLIC_CATALOG_UNAVAILABLE");
  }

  const countItems = Array.isArray((countsRes.body as { counts?: unknown })?.counts)
    ? ((countsRes.body as { counts: UpstreamProductCountItem[] }).counts)
    : [];

  const firstData = (firstProductsRes.body as {
    data?: { products?: UpstreamProductItem[]; totalPages?: number };
  })?.data;

  const firstProducts = firstData?.products;
  const allProducts: UpstreamProductItem[] = Array.isArray(firstProducts) ? [...firstProducts] : [];
  const totalPages = Math.min(
    MAX_PRODUCT_SCAN_PAGES,
    Math.max(1, Number(firstData?.totalPages ?? 1) || 1)
  );

  if (totalPages > 1) {
    const restPages = await Promise.all(
      Array.from({ length: totalPages - 1 }, (_, index) =>
        fetchUpstreamPublicJson(`/api/catalog/products?page=${index + 2}&pageSize=${PRODUCT_SCAN_PAGE_SIZE}`).catch(
          () => null
        )
      )
    );
    for (const pageRes of restPages) {
      const pageProducts = (pageRes?.body as { data?: { products?: UpstreamProductItem[] } } | null)?.data?.products;
      if (Array.isArray(pageProducts)) {
        allProducts.push(...pageProducts);
      }
    }
  }

  const secondaryToPrimary = new Map<string, string>();
  const secondaryTotals = new Map<string, number>();
  const primaryToSecondaries = new Map<string, string[]>();

  for (const item of countItems) {
    const primaryId = typeof item.primaryCategoryId === "string" ? item.primaryCategoryId.trim() : "";
    const secondaryId = typeof item.secondaryCategoryId === "string" ? item.secondaryCategoryId.trim() : "";
    const total = Number(item.total ?? 0);
    if (!primaryId || !secondaryId) continue;
    secondaryToPrimary.set(secondaryId, primaryId);
    secondaryTotals.set(secondaryId, Number.isFinite(total) ? total : 0);
    const list = primaryToSecondaries.get(primaryId) ?? [];
    if (!list.includes(secondaryId)) {
      list.push(secondaryId);
      primaryToSecondaries.set(primaryId, list);
    }
  }

  const secondaryPathMap = new Map<string, string>();
  const secondarySubcategoriesMap = new Map<string, string[]>();

  for (const product of allProducts) {
    const categoryId = typeof product.category_id === "string" ? product.category_id.trim() : "";
    const categoryPath = typeof product.category_path === "string" ? product.category_path.trim() : "";
    if (!categoryId) continue;

    if (categoryPath && !secondaryPathMap.has(categoryId)) {
      secondaryPathMap.set(categoryId, categoryPath);
    }

    const sub = extractProductSubcategory(product);
    if (sub) {
      const existing = secondarySubcategoriesMap.get(categoryId) ?? [];
      if (!existing.includes(sub)) {
        existing.push(sub);
        secondarySubcategoriesMap.set(categoryId, existing);
      }
    }
  }

  const primaryCategories: PublicCategory[] = [];
  const secondaryCategories: PublicCategory[] = [];
  let dynamicPrimaryOrder = 50;

  for (const [primaryId, secondaryIds] of Array.from(primaryToSecondaries.entries())) {
    const paths = secondaryIds
      .map((secId: string) => secondaryPathMap.get(secId) ?? "")
      .filter(Boolean);
    if (paths.length === 0) continue;

    const primaryName = inferPrimaryNameFromPaths(paths);
    if (!primaryName) continue;

    const preset = matchPrimaryPreset(primaryName);
    const primarySortOrder = preset ? preset.sortOrder : (dynamicPrimaryOrder += 10);
    const primarySlug = preset ? preset.slug : slugifyFallback(primaryName, primaryId);
    const fallbacks = preset ? (fallbackCategoriesByPath[preset.route] ?? []) : [];

    primaryCategories.push({
      id: primaryId,
      parent_id: null,
      level: 1,
      name: primaryName,
      slug: primarySlug,
      icon: null,
      description: null,
      sort_order: primarySortOrder,
      status: "active",
      is_active: true,
      metadata: null,
    });

    const builtSecondaries: Array<{
      category: PublicCategory;
      fallbackIndex: number;
      total: number;
    }> = [];

    for (const secondaryId of secondaryIds) {
      const fullPath = secondaryPathMap.get(secondaryId);
      if (!fullPath) continue;

      const secondaryName = extractSecondaryName(fullPath, primaryName);
      if (!secondaryName) continue;

      const matchedFallback = matchFallbackSecondary(secondaryName, fallbacks);
      const subLabels = secondarySubcategoriesMap.get(secondaryId) ?? [];
      const subcategories: PublicCategorySubcategoryItem[] = subLabels.map((label, idx) => ({
        name: label,
        slug: `sub-${idx + 1}-${slugifyFallback(label, secondaryId)}`,
        sort_order: (idx + 1) * 10,
      }));

      builtSecondaries.push({
        category: {
          id: secondaryId,
          parent_id: primaryId,
          level: 2,
          name: secondaryName,
          slug: matchedFallback?.item.slug ?? slugifyFallback(secondaryName, secondaryId),
          icon: null,
          description: null,
          sort_order: matchedFallback ? (matchedFallback.index + 1) * 10 : 1000,
          status: "active",
          is_active: true,
          metadata: subcategories.length > 0 ? { subcategories } : null,
        },
        fallbackIndex: matchedFallback ? matchedFallback.index : Number.MAX_SAFE_INTEGER,
        total: secondaryTotals.get(secondaryId) ?? 0,
      });
    }

    builtSecondaries.sort(
      (a, b) =>
        a.fallbackIndex - b.fallbackIndex ||
        b.total - a.total ||
        a.category.name.localeCompare(b.category.name, "zh-CN")
    );

    builtSecondaries.forEach((entry, index) => {
      secondaryCategories.push({
        ...entry.category,
        sort_order: (index + 1) * 10,
      });
    });
  }

  primaryCategories.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, "zh-CN"));

  return [...primaryCategories, ...secondaryCategories];
}

export async function fetchDevMirrorPublicCategories(): Promise<PublicCategory[]> {
  if (!isDevPublicMirrorEnabled()) {
    throw new Error("DEV_PUBLIC_MIRROR_DISABLED");
  }

  if (categoryCache && Date.now() < categoryCache.expiresAt) {
    return categoryCache.categories;
  }

  if (categoryInFlight) {
    return categoryInFlight;
  }

  categoryInFlight = buildDevMirrorPublicCategories()
    .then((categories) => {
      categoryCache = {
        categories,
        expiresAt: Date.now() + CATEGORY_CACHE_TTL_MS,
      };
      return categories;
    })
    .catch((error) => {
      if (categoryCache && categoryCache.categories.length > 0) {
        categoryCache = {
          categories: categoryCache.categories,
          expiresAt: Date.now() + 60_000,
        };
        return categoryCache.categories;
      }
      throw error;
    })
    .finally(() => {
      categoryInFlight = null;
    });

  return categoryInFlight;
}
