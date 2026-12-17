import { NextResponse } from "next/server";

import { createSingletonTtlCache } from "@/lib/cache/server-memory-cache";
import { filterEffectivelyVisibleCategories } from "@/lib/catalog/effective-category-visibility.mjs";
import { isDevPublicMirrorEnabled, proxyDevPublicMirrorJson } from "@/lib/dev/public-storefront-mirror";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

type PublicCategoryApiRow = {
  id: string;
  parent_id: string | null;
  level: number;
  name: string;
  slug: string;
  icon: string | null;
  description: string | null;
  sort_order: number;
  status: string | null;
  is_active: boolean | null;
  metadata?: { subcategories: unknown[] };
  created_at: string | null;
  updated_at: string | null;
};

const publicCategoriesCache = createSingletonTtlCache<PublicCategoryApiRow[]>({
  // Egress guard: admin category/product edits clear the "catalog" namespace immediately.
  ttlMs: 300_000,
  staleWhileRevalidateMs: 600_000,
  namespaces: ["catalog"],
});

function sanitizePublicCategoryRow(raw: Record<string, unknown>): PublicCategoryApiRow {
  const rawLevel = Number(raw.level ?? 1);
  const level = rawLevel === 2 || rawLevel === 3 ? rawLevel : 1;
  const rawMeta =
    raw.metadata && typeof raw.metadata === "object" && !Array.isArray(raw.metadata)
      ? (raw.metadata as Record<string, unknown>)
      : null;
  const subcategories = rawMeta && Array.isArray(rawMeta.subcategories) ? rawMeta.subcategories : null;

  return {
    id: String(raw.id),
    parent_id: raw.parent_id ? String(raw.parent_id) : null,
    level,
    name: String(raw.name ?? ""),
    slug: String(raw.slug ?? ""),
    icon: raw.icon ? String(raw.icon) : null,
    description: raw.description ? String(raw.description) : null,
    sort_order: Number.isFinite(Number(raw.sort_order)) ? Number(raw.sort_order) : 0,
    status: raw.status ? String(raw.status) : null,
    is_active: typeof raw.is_active === "boolean" ? Boolean(raw.is_active) : null,
    ...(subcategories && subcategories.length > 0 ? { metadata: { subcategories } } : {}),
    created_at: raw.created_at ? String(raw.created_at) : null,
    updated_at: raw.updated_at ? String(raw.updated_at) : null,
  };
}

async function queryVisiblePublicCategories(): Promise<PublicCategoryApiRow[]> {
  const supabase = getSupabaseServiceRoleClient() ?? getSupabaseServerClient();
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await supabase
      .from("categories")
      .select("*")
      .order("level", { ascending: true })
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });

    if (!error) {
      const sanitized = ((data ?? []) as Array<Record<string, unknown>>).map(sanitizePublicCategoryRow);
      return filterEffectivelyVisibleCategories(sanitized);
    }

    lastError = error;
    if (attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }

  throw lastError ?? new Error("Failed to load public categories");
}

export async function GET(request: Request) {
  const rateLimit = checkRateLimit("catalog_read", getRequestSourceKey(request));
  if (!rateLimit.allowed) return rateLimit.response!;

  if (isDevPublicMirrorEnabled()) {
    return proxyDevPublicMirrorJson("/api/catalog/categories");
  }

  try {
    const categories = await publicCategoriesCache.getOrLoad(queryVisiblePublicCategories);
    return NextResponse.json(
      { categories },
      {
        headers: {
          "Cache-Control": "public, max-age=30, s-maxage=60, stale-while-revalidate=300",
        },
      }
    );
  } catch (error) {
    console.error("[API Catalog Categories]", error);
    return NextResponse.json(
      { error: "分类读取失败，请稍后重试" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
