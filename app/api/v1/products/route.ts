import { NextRequest, NextResponse } from "next/server";
import {
  authenticateAgentV1Request,
  v1JsonError,
  v1RateLimitError,
  v1SuccessHeaders,
} from "@/lib/auth/agent-v1-auth";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import { isB2bHiddenCatalogProduct, serializeB2bProduct } from "@/lib/v1/b2b-catalog-sanitizer.mjs";

export const dynamic = "force-dynamic";

const ALLOWED_DELIVERY_TYPES = new Set(["automatic", "manual", "shipping"]);
const MAX_FULL_CATALOG = 500;
const MAX_PAGE_LIMIT = 200;
const DEFAULT_PAGE_LIMIT = 50;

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
    const { data: products, error } = await auth.reader
      .from("products")
      .select(
        "id, name, slug, price, original_price, stock, status, delivery_type, has_skus, image_url, description, metadata"
      )
      .in("status", statusFilter)
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true })
      .limit(MAX_FULL_CATALOG);

    if (error) {
      return v1JsonError(500, "Failed to fetch products");
    }

    const visibleRows = ((products ?? []) as Array<Record<string, unknown>>).filter(
      (row) => !isB2bHiddenCatalogProduct(row)
    );

    // Batch-fetch SKUs once for all multi-SKU products so list stock & min price reflect real active SKUs
    // instead of stale parent table stock=0.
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
              .select("id, product_id, status, price, stock")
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
          return v1JsonError(500, "Failed to aggregate product SKU inventory");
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

    let sanitized = visibleRows.map((row) => {
      const pid = String(row.id ?? "");
      if (Boolean(row.has_skus)) {
        return serializeB2bProduct(row, {
          skus: skusByProductId.get(pid) ?? [],
          includeSkus: false,
          aggregatePriceFromActiveSkus: true,
        });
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
