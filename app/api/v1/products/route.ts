import { NextRequest, NextResponse } from "next/server";
import { extractMetadataCostCny } from "@/lib/admin/metadata-cost.mjs";
import {
  authenticateAgentV1Request,
  v1JsonError,
  v1RateLimitError,
  v1SuccessHeaders,
} from "@/lib/auth/agent-v1-auth";
import { createKeyedTtlCache } from "@/lib/cache/server-memory-cache";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import {
  buildAiExcludedCategoryIdSet,
  computeAgentUnitPrice,
  isAgentPricingDefault,
  resolveCategorySlugChain,
} from "@/lib/v1/agent-pricing.mjs";
import { isB2bHiddenCatalogProduct, serializeB2bProduct } from "@/lib/v1/b2b-catalog-sanitizer.mjs";

export const dynamic = "force-dynamic";

const ALLOWED_DELIVERY_TYPES = new Set(["automatic", "manual", "shipping"]);
const MAX_FULL_CATALOG = 10_000;
const CATALOG_PAGE_SIZE = 1000;
const MAX_PAGE_LIMIT = 200;
const DEFAULT_PAGE_LIMIT = 50;
const DEFAULT_USD_CNY_RATE = Number(process.env.CNY_USDT_FIXED_RATE || "7.2") || 7.2;

type CachedV1CatalogRow = {
  row: Record<string, unknown>;
  skus: Array<Record<string, unknown>>;
  categorySlugs: string[];
};

const v1ProductsCatalogCache = createKeyedTtlCache<CachedV1CatalogRow[]>({
  ttlMs: 60_000,
  staleWhileRevalidateMs: 120_000,
  maxEntries: 2,
  namespaces: ["catalog"],
});

function parsePositiveIntParam(raw: string | null): number | null | "invalid" {
  if (raw === null || raw.trim() === "") return null;
  if (!/^\d+$/.test(raw.trim())) return "invalid";
  const parsed = Number(raw.trim());
  if (!Number.isSafeInteger(parsed) || parsed < 1) return "invalid";
  return parsed;
}

function chunkIds(ids: string[], size: number): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
}

export async function GET(request: NextRequest) {
  const ipLimit = checkRateLimit("v1_catalog_read_ip", `v1_products:${getRequestSourceKey(request)}`);
  if (!ipLimit.allowed) {
    return v1RateLimitError(ipLimit, "Too many requests from this IP. Please retry later.");
  }

  try {
    const auth = await authenticateAgentV1Request(request, { requireMerchantCredentials: true, rateLimitPolicy: "v1_merchant_catalog_sync" });
    if (!auth.ok) return auth.response;

    const searchParams = request.nextUrl.searchParams;
    const rawPage = parsePositiveIntParam(searchParams.get("page"));
    const rawLimit = parsePositiveIntParam(searchParams.get("limit"));
    if (rawPage === "invalid") {
      return v1JsonError(400, "Invalid page parameter. Expected a positive integer.");
    }
    if (rawLimit === "invalid") {
      return v1JsonError(400, "Invalid limit parameter. Expected a positive integer between 1 and 200.");
    }

    const rawDeliveryType = (searchParams.get("delivery_type") ?? "").trim().toLowerCase();
    if (rawDeliveryType && !ALLOWED_DELIVERY_TYPES.has(rawDeliveryType)) {
      return v1JsonError(
        400,
        "Invalid delivery_type parameter. Expected one of: automatic, manual, shipping."
      );
    }

    const includeSoldOutParam = (searchParams.get("include_sold_out") ?? "").trim().toLowerCase();
    const includeSoldOut = includeSoldOutParam === "1" || includeSoldOutParam === "true";

    const statusFilter = includeSoldOut ? ["active", "sold_out"] : ["active"];
    const cacheKey = includeSoldOut ? "v1_products:with_sold_out" : "v1_products:active_only";

    const cachedRows = await v1ProductsCatalogCache.getOrLoad(cacheKey, async () => {
      const { data: catRows, error: catErr } = await auth.reader
        .from("categories")
        .select("id, slug, parent_id, is_active");
      if (catErr) {
        throw new Error("CATEGORIES_LOAD_FAILED");
      }
      const rawCats = (catRows ?? []) as Array<Record<string, unknown>>;
      const aiExcludedIds = buildAiExcludedCategoryIdSet(rawCats);
      const catsById = new Map<string, { slug: string; parentId: string | null; isActive: boolean }>();
      for (const c of rawCats) {
        const id = String(c.id ?? "").trim();
        if (!id) continue;
        catsById.set(id, {
          slug: String(c.slug ?? "").trim().toLowerCase(),
          parentId: c.parent_id ? String(c.parent_id).trim() : null,
          isActive: c.is_active !== false,
        });
      }

      const allProducts: Array<Record<string, unknown>> = [];
      let offset = 0;
      while (allProducts.length < MAX_FULL_CATALOG) {
        const remaining = MAX_FULL_CATALOG - allProducts.length;
        const pageLimit = Math.min(CATALOG_PAGE_SIZE, remaining);
        const { data: products, error } = await auth.reader
          .from("products")
          .select(
            "id, name, slug, category_id, price, original_price, stock, status, delivery_type, has_skus, image_url, description, metadata"
          )
          .in("status", statusFilter)
          .order("sort_order", { ascending: true })
          .order("id", { ascending: true })
          .range(offset, offset + pageLimit - 1);

        if (error) {
          throw new Error("PRODUCTS_LOAD_FAILED");
        }
        const page = (products ?? []) as Array<Record<string, unknown>>;
        allProducts.push(...page);
        if (page.length < pageLimit) break;
        offset += pageLimit;
      }

      const visibleRows = allProducts.filter((row) => {
        if (isB2bHiddenCatalogProduct(row)) return false;
        const catId = String(row.category_id ?? "").trim();
        if (catId && aiExcludedIds.has(catId)) return false;
        return true;
      });

      const multiSkuProductIds = visibleRows
        .filter((row) => Boolean(row.has_skus) && Boolean(row.id))
        .map((row) => String(row.id));

      const skusByProductId = new Map<string, Array<Record<string, unknown>>>();
      if (multiSkuProductIds.length > 0) {
        const SKU_PAGE_SIZE = 1000;
        const skuResponses = await Promise.all(
          chunkIds(multiSkuProductIds, 80).map(async (idBatch) => {
            const rows: Array<Record<string, unknown>> = [];
            let offset = 0;
            while (true) {
              const { data, error: skuError } = await auth.reader
                .from("product_skus")
                .select("id, product_id, status, price, stock, metadata")
                .in("product_id", idBatch)
                .in("status", ["active", "sold_out"])
                .order("id", { ascending: true })
                .range(offset, offset + SKU_PAGE_SIZE - 1);
              if (skuError) {
                return { data: null, error: skuError };
              }
              const page = (data ?? []) as Array<Record<string, unknown>>;
              rows.push(...page);
              if (page.length < SKU_PAGE_SIZE) break;
              offset += SKU_PAGE_SIZE;
            }
            return { data: rows, error: null };
          })
        );

        for (const skuRes of skuResponses) {
          if (skuRes.error) {
            throw new Error("SKU_LOAD_FAILED");
          }
          for (const skuRow of skuRes.data ?? []) {
            const pid = String(skuRow.product_id ?? "").trim();
            if (!pid) continue;
            const bucket = skusByProductId.get(pid);
            if (bucket) {
              bucket.push(skuRow);
            } else {
              skusByProductId.set(pid, [skuRow]);
            }
          }
        }
      }

      return visibleRows.map((row) => {
        const pid = String(row.id ?? "");
        const catId = String(row.category_id ?? "").trim();
        return {
          row,
          skus: Boolean(row.has_skus) ? (skusByProductId.get(pid) ?? []) : [],
          categorySlugs: catId ? resolveCategorySlugChain(catId, catsById) : [],
        };
      });
    });

    const hasDiscount = !isAgentPricingDefault(auth.pricingConfig);
    let sanitized = cachedRows.map(({ row, skus, categorySlugs }) => {
      const prodMeta =
        row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, unknown>)
          : {};
      const prodCost = extractMetadataCostCny(prodMeta, {
        fallbackUsdCnyRate: DEFAULT_USD_CNY_RATE,
        allowZero: false,
      })?.costCny ?? null;

      if (Boolean(row.has_skus)) {
        const pricedSkus = hasDiscount
          ? skus.map((skuRow) => {
              const skuMeta =
                skuRow.metadata && typeof skuRow.metadata === "object" && !Array.isArray(skuRow.metadata)
                  ? (skuRow.metadata as Record<string, unknown>)
                  : {};
              const skuCost =
                extractMetadataCostCny(skuMeta, {
                  fallbackUsdCnyRate: DEFAULT_USD_CNY_RATE,
                  allowZero: false,
                })?.costCny ?? prodCost;
              const priced = computeAgentUnitPrice({
                retailPrice: Number(skuRow.price ?? 0),
                unitCostCny: skuCost,
                pricingConfig: auth.pricingConfig,
                categorySlugs,
              });
              return { ...skuRow, price: priced.finalPrice };
            })
          : skus;

        return serializeB2bProduct(row, {
          skus: pricedSkus,
          includeSkus: false,
          aggregatePriceFromActiveSkus: true,
        });
      }

      if (hasDiscount) {
        const priced = computeAgentUnitPrice({
          retailPrice: Number(row.price ?? 0),
          unitCostCny: prodCost,
          pricingConfig: auth.pricingConfig,
          categorySlugs,
        });
        return serializeB2bProduct({ ...row, price: priced.finalPrice });
      }
      return serializeB2bProduct(row);
    });

    if (rawDeliveryType) {
      sanitized = sanitized.filter((item) => item.delivery_type === rawDeliveryType);
    }

    const total = sanitized.length;
    const isPaginated = rawPage !== null || rawLimit !== null;
    const page = isPaginated ? rawPage ?? 1 : 1;
    const limit = isPaginated
      ? Math.min(rawLimit ?? DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT)
      : MAX_FULL_CATALOG;
    const pagedData = isPaginated
      ? sanitized.slice((page - 1) * limit, page * limit)
      : sanitized;
    const totalPages = Math.max(1, Math.ceil(total / limit));

    return NextResponse.json(
      {
        code: 200,
        message: "success",
        timestamp: Date.now(),
        data: pagedData,
        pagination: {
          page,
          limit,
          total,
          total_pages: totalPages,
          has_more: page * limit < total,
        },
      },
      {
        headers: {
          "Cache-Control": "no-store",
          ...v1SuccessHeaders(auth.rateLimit),
        },
      }
    );
  } catch (err: unknown) {
    console.error("[V1Products] error", err instanceof Error ? err.message : String(err));
    return v1JsonError(500, "Internal server error");
  }
}
