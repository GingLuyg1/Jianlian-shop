import { NextResponse } from "next/server";
import { createSingletonTtlCache } from "@/lib/cache/server-memory-cache";
import { isDevPublicMirrorEnabled, proxyDevPublicMirrorJson } from "@/lib/dev/public-storefront-mirror";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import { filterEffectivelyVisibleCategories } from "@/lib/catalog/effective-category-visibility.mjs";

export const dynamic = "force-dynamic";
const BATCH_SIZE = 500;
const MAX_BATCHES = 20;
type Category = { id: string; parent_id: string | null; level: number | null; is_active: boolean | null };
type Product = { id: string; category_id: string | null };
type ProductCountsSnapshot = {
  complete: boolean;
  counts: Array<{ primaryCategoryId: string | null; secondaryCategoryId: string; total: number }>;
};

const PRODUCT_COUNTS_CACHE_TTL_MS = 30_000;
const PRODUCT_COUNTS_SWR_MS = 60_000;

const productCountsCache = createSingletonTtlCache<ProductCountsSnapshot>({
  ttlMs: PRODUCT_COUNTS_CACHE_TTL_MS,
  staleWhileRevalidateMs: PRODUCT_COUNTS_SWR_MS,
  namespaces: "catalog",
});

async function loadProductCountsSnapshot(): Promise<ProductCountsSnapshot> {
  const supabase = getSupabaseServerClient();
  const readBatch = (from: number) =>
    supabase
      .from("products")
      .select("id,category_id")
      .in("status", ["active", "sold_out"])
      .order("id", { ascending: true })
      .range(from, from + BATCH_SIZE - 1);

  const [categories, first] = await Promise.all([
    supabase.from("categories").select("id,parent_id,level,is_active").limit(1000),
    readBatch(0),
  ]);
  if (categories.error || first.error) throw new Error("COUNT_READ_FAILED");
  // Never label truncated category data as a verified complete snapshot.
  if ((categories.data?.length ?? 0) >= 1000) {
    return { complete: false, counts: [] };
  }
  const visible = filterEffectivelyVisibleCategories((categories.data ?? []) as Category[]).filter(
    (category: Category) => category.level === 2 && typeof category.parent_id === "string"
  );
  const totals = new Map<string, number>(visible.map((category: Category) => [category.id, 0]));
  let batch = (first.data ?? []) as Product[];
  let complete = false;
  const seen = new Set<string>();
  for (let index = 0; index < MAX_BATCHES; index++) {
    for (const product of batch) {
      if (!seen.has(product.id) && product.category_id && totals.has(product.category_id)) {
        seen.add(product.id);
        // Match the existing listing's per-query 1000 product ceiling.
        totals.set(product.category_id, Math.min(1000, totals.get(product.category_id)! + 1));
      }
    }
    if (batch.length < BATCH_SIZE) {
      complete = true;
      break;
    }
    if (index === MAX_BATCHES - 1) break;
    const next = await readBatch((index + 1) * BATCH_SIZE);
    if (next.error) throw new Error("COUNT_READ_FAILED");
    batch = (next.data ?? []) as Product[];
  }
  // The budget limits speculative work. Partial scans are not false zeroes.
  return {
    complete,
    counts: complete
      ? visible.map((category: Category) => ({
          primaryCategoryId: category.parent_id,
          secondaryCategoryId: category.id,
          total: totals.get(category.id) ?? 0,
        }))
      : [],
  };
}

/** Cosmetic counts only; no price, SKU, inventory, private fields or mutations. */
export async function GET(request: Request) {
  const limit = checkRateLimit("catalog_read", getRequestSourceKey(request));
  if (!limit.allowed) return limit.response!;
  if (isDevPublicMirrorEnabled()) {
    return proxyDevPublicMirrorJson("/api/catalog/product-counts");
  }
  const errorHeaders = { "Cache-Control": "private, no-store" };
  try {
    const snapshot = await productCountsCache.getOrLoad(loadProductCountsSnapshot);
    const headers = snapshot.complete
      ? { "Cache-Control": "public, max-age=15, stale-while-revalidate=30" }
      : errorHeaders;
    return NextResponse.json(snapshot, { headers });
  } catch {
    return NextResponse.json({ error: "商品数量暂时无法读取" }, { status: 503, headers: errorHeaders });
  }
}
