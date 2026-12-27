import { NextRequest, NextResponse } from "next/server";
import {
  authenticateAgentV1Request,
  v1JsonError,
  v1RateLimitError,
  v1SuccessHeaders,
} from "@/lib/auth/agent-v1-auth";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import {
  hasUpstreamSlugPrefix,
  isB2bHiddenCatalogProduct,
  matchesB2bProductIdentifier,
  serializeB2bProduct,
} from "@/lib/v1/b2b-catalog-sanitizer.mjs";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRODUCT_SELECT =
  "id, name, slug, price, original_price, stock, status, delivery_type, has_skus, image_url, description, metadata";

type RouteContext = {
  params: Promise<{
    identifier: string;
  }>;
};

export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  const ipLimit = checkRateLimit("v1_catalog_read_ip", `v1_product:${getRequestSourceKey(request)}`);
  if (!ipLimit.allowed) {
    return v1RateLimitError(ipLimit, "Too many requests from this IP. Please retry later.");
  }

  try {
    const auth = await authenticateAgentV1Request(request, { requireMerchantCredentials: true, rateLimitPolicy: "v1_merchant_catalog_sync" });
    if (!auth.ok) return auth.response;

    const { identifier: rawIdentifier } = await context.params;
    const identifier = String(rawIdentifier ?? "").trim();
    if (!identifier || identifier.length > 160) {
      return v1JsonError(400, "Invalid product identifier");
    }

    let product: Record<string, unknown> | null = null;
    if (UUID_RE.test(identifier)) {
      const { data, error } = await auth.reader
        .from("products")
        .select(PRODUCT_SELECT)
        .in("status", ["active", "sold_out"])
        .eq("id", identifier)
        .maybeSingle();
      if (error) {
        return v1JsonError(500, "Failed to fetch product");
      }
      product = (data as Record<string, unknown> | null) ?? null;
    } else {
      // Block probing raw upstream supplier prefixes (e.g. bitrefill-*, daju-*, 5sim-*).
      if (hasUpstreamSlugPrefix(identifier)) {
        return v1JsonError(404, "Product not found");
      }

      const normalizedSlug = identifier.toLowerCase();
      const { data: exactMatch, error } = await auth.reader
        .from("products")
        .select(PRODUCT_SELECT)
        .in("status", ["active", "sold_out"])
        .eq("slug", normalizedSlug)
        .maybeSingle();
      if (error) {
        return v1JsonError(500, "Failed to fetch product");
      }
      product = (exactMatch as Record<string, unknown> | null) ?? null;

      // Resolve sanitized B2B slugs via lightweight deterministic scan, then fetch full row by id.
      if (!product) {
        const { data: candidateRows, error: listErr } = await auth.reader
          .from("products")
          .select("id, slug, status, metadata")
          .in("status", ["active", "sold_out"])
          .order("sort_order", { ascending: true })
          .order("id", { ascending: true })
          .limit(600);
        if (listErr) {
          return v1JsonError(500, "Failed to fetch product");
        }
        const matched = ((candidateRows ?? []) as Array<Record<string, unknown>>).find(
          (row) => !isB2bHiddenCatalogProduct(row) && matchesB2bProductIdentifier(row, normalizedSlug)
        );
        if (matched?.id) {
          const { data: fullRow, error: fullErr } = await auth.reader
            .from("products")
            .select(PRODUCT_SELECT)
            .in("status", ["active", "sold_out"])
            .eq("id", String(matched.id))
            .maybeSingle();
          if (fullErr) {
            return v1JsonError(500, "Failed to fetch product");
          }
          product = (fullRow as Record<string, unknown> | null) ?? null;
        }
      }
    }

    if (!product || isB2bHiddenCatalogProduct(product)) {
      return v1JsonError(404, "Product not found");
    }

    const { data: skus, error: skuErr } = await auth.reader
      .from("product_skus")
      .select("id, sku_code, sku_title, price, stock, status, sort_order")
      .eq("product_id", String(product.id))
      .in("status", ["active", "sold_out"])
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true });

    if (skuErr) {
      return v1JsonError(500, "Failed to fetch product SKUs");
    }

    const serialized = serializeB2bProduct(product, {
      skus: (skus ?? []) as Array<Record<string, unknown>>,
    });

    return NextResponse.json(
      {
        code: 200,
        message: "success",
        timestamp: Date.now(),
        data: serialized,
      },
      {
        headers: {
          "Cache-Control": "no-store",
          ...v1SuccessHeaders(auth.rateLimit),
        },
      }
    );
  } catch (err: unknown) {
    console.error("[V1Product] lookup error", err instanceof Error ? err.message : String(err));
    return v1JsonError(500, "Internal server error");
  }
}
