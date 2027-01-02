import { NextRequest, NextResponse } from "next/server";
import { extractMetadataCostCny } from "@/lib/admin/metadata-cost.mjs";
import {
  authenticateAgentV1Request,
  v1JsonError,
  v1RateLimitError,
  v1SuccessHeaders,
} from "@/lib/auth/agent-v1-auth";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import {
  buildAiExcludedCategoryIdSet,
  computeAgentUnitPrice,
  isAgentPricingDefault,
  resolveCategorySlugChain,
} from "@/lib/v1/agent-pricing.mjs";
import {
  hasUpstreamSlugPrefix,
  isB2bHiddenCatalogProduct,
  matchesB2bProductIdentifier,
  serializeB2bProduct,
} from "@/lib/v1/b2b-catalog-sanitizer.mjs";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_USD_CNY_RATE = Number(process.env.CNY_USDT_FIXED_RATE || "7.2") || 7.2;
const PRODUCT_SELECT =
  "id, name, slug, category_id, price, original_price, stock, status, delivery_type, has_skus, image_url, description, metadata";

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

      // Resolve sanitized B2B slugs via paginated scan, then fetch full row by id.
      if (!product) {
        let matchedId: string | null = null;
        let scanOffset = 0;
        const SCAN_PAGE = 1000;
        while (!matchedId && scanOffset < 10_000) {
          const { data: candidateRows, error: listErr } = await auth.reader
            .from("products")
            .select("id, slug, status, metadata")
            .in("status", ["active", "sold_out"])
            .order("sort_order", { ascending: true })
            .order("id", { ascending: true })
            .range(scanOffset, scanOffset + SCAN_PAGE - 1);
          if (listErr) {
            return v1JsonError(500, "Failed to fetch product");
          }
          const page = (candidateRows ?? []) as Array<Record<string, unknown>>;
          const matched = page.find(
            (row) => !isB2bHiddenCatalogProduct(row) && matchesB2bProductIdentifier(row, normalizedSlug)
          );
          if (matched?.id) {
            matchedId = String(matched.id);
            break;
          }
          if (page.length < SCAN_PAGE) break;
          scanOffset += SCAN_PAGE;
        }
        if (matchedId) {
          const { data: fullRow, error: fullErr } = await auth.reader
            .from("products")
            .select(PRODUCT_SELECT)
            .in("status", ["active", "sold_out"])
            .eq("id", matchedId)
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

    const { data: catRows, error: catErr } = await auth.reader
      .from("categories")
      .select("id, slug, parent_id, is_active");
    if (catErr) {
      return v1JsonError(500, "Failed to verify product category");
    }
    const rawCats = (catRows ?? []) as Array<Record<string, unknown>>;
    const aiExcludedIds = buildAiExcludedCategoryIdSet(rawCats);
    const catId = String(product.category_id ?? "").trim();
    if (catId && aiExcludedIds.has(catId)) {
      return v1JsonError(404, "Product not found");
    }
    const catsById = new Map<string, { slug: string; parentId: string | null }>();
    for (const c of rawCats) {
      const id = String(c.id ?? "").trim();
      if (!id) continue;
      catsById.set(id, {
        slug: String(c.slug ?? "").trim().toLowerCase(),
        parentId: c.parent_id ? String(c.parent_id).trim() : null,
      });
    }
    const categorySlugs = catId ? resolveCategorySlugChain(catId, catsById) : [];

    const { data: skus, error: skuErr } = await auth.reader
      .from("product_skus")
      .select("id, sku_code, sku_title, price, stock, status, sort_order, metadata")
      .eq("product_id", String(product.id))
      .in("status", ["active", "sold_out"])
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true });

    if (skuErr) {
      return v1JsonError(500, "Failed to fetch product SKUs");
    }

    const hasDiscount = !isAgentPricingDefault(auth.pricingConfig);
    const prodMeta =
      product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata)
        ? (product.metadata as Record<string, unknown>)
        : {};
    const prodCost =
      extractMetadataCostCny(prodMeta, {
        fallbackUsdCnyRate: DEFAULT_USD_CNY_RATE,
        allowZero: false,
      })?.costCny ?? null;

    const rawSkus = (skus ?? []) as Array<Record<string, unknown>>;
    const pricedSkus = hasDiscount
      ? rawSkus.map((skuRow) => {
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
      : rawSkus;

    const productForSerialize =
      hasDiscount && !Boolean(product.has_skus)
        ? {
            ...product,
            price: computeAgentUnitPrice({
              retailPrice: Number(product.price ?? 0),
              unitCostCny: prodCost,
              pricingConfig: auth.pricingConfig,
              categorySlugs,
            }).finalPrice,
          }
        : product;

    const serialized = serializeB2bProduct(productForSerialize, {
      skus: pricedSkus,
      aggregatePriceFromActiveSkus: Boolean(product.has_skus),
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
