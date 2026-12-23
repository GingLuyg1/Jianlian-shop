import { randomUUID } from "crypto";
import { NextResponse } from "next/server";

import { normalizePublicProduct, normalizePublicSku } from "@/lib/supabase/public-catalog";
import {
  isValueAddedServiceSchemaMissing,
  normalizeRightsSummary,
  type PublicProductValueAddedService,
} from "@/lib/addons/value-added-service";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { isDevPublicMirrorEnabled, proxyDevPublicMirrorJson } from "@/lib/dev/public-storefront-mirror";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";
import {
  buildEffectiveCategoryVisibility,
  isProductEffectivelyVisible,
} from "@/lib/catalog/effective-category-visibility.mjs";
import { isHiddenCatalogCarrierProduct } from "@/lib/seo/catalog-ssr";
import {
  BITREFILL_MAX_ORDER_QUANTITY,
  isBitrefillMetadata,
} from "@/lib/providers/bitrefill/daily-spend-cap.mjs";
import {
  getDbProductSlugCandidates,
  pickPreferredProductRowBySlugCandidates,
  sanitizePublicSkuCode,
  toPublicProductSlug,
} from "@/lib/products/public-slug.mjs";

const PRODUCT_SELECT =
  "id,category_id,name,slug,short_description,description,image_url,price,original_price,stock,has_skus,delivery_type,status,sort_order,created_at,updated_at";

const SKU_SELECT =
  "id,product_id,sku_code,sku_title,price,original_price,stock,status,delivery_type,image_url,sort_order";

const PRODUCT_LOOKUP_SELECT = "id,slug,status";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VISIBLE_PRODUCT_STATUSES = ["active", "sold_out"];

// Short-TTL in-memory caches ONLY for non-transactional display metadata (sales count & category visibility).
// Product price, stock, status, and SKUs are ALWAYS read fresh from Postgres.
const SALES_COUNT_TTL_MS = 300_000;
const SALES_COUNT_PAGE_SIZE = 1000;
const SALES_COUNT_MAX_ROWS = 20_000;
const SALES_COUNT_CACHE = new Map<string, { paidQty: number; truncated: boolean; savedAt: number }>();
const CATEGORY_VISIBILITY_TTL_MS = 30_000;
let cachedCategoryVisibility: { map: Map<string, boolean>; savedAt: number } | null = null;

function getCachedPaidQty(productId: string, now = Date.now()): { paidQty: number; truncated: boolean } | null {
  const hit = SALES_COUNT_CACHE.get(productId);
  if (!hit) return null;
  if (now - hit.savedAt > SALES_COUNT_TTL_MS) {
    SALES_COUNT_CACHE.delete(productId);
    return null;
  }
  return { paidQty: hit.paidQty, truncated: hit.truncated };
}

function setCachedPaidQty(productId: string, paidQty: number, truncated = false, now = Date.now()) {
  if (SALES_COUNT_CACHE.size >= 500) {
    const oldest = SALES_COUNT_CACHE.keys().next().value;
    if (oldest) SALES_COUNT_CACHE.delete(oldest);
  }
  SALES_COUNT_CACHE.set(productId, { paidQty, truncated, savedAt: now });
}

async function computePaidProductSalesQty(
  service: NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>>,
  productId: string
): Promise<{ paidQty: number; truncated: boolean }> {
  let totalQty = 0;
  let fetchedRows = 0;
  let truncated = false;

  for (let offset = 0; offset < SALES_COUNT_MAX_ROWS; offset += SALES_COUNT_PAGE_SIZE) {
    const { data, count, error } = await service
      .from("order_items")
      .select("quantity,orders!inner(payment_status,refund_status)", {
        count: offset === 0 ? "exact" : undefined,
      })
      .eq("product_id", productId)
      .eq("orders.payment_status", "paid")
      .eq("orders.refund_status", "none")
      .order("id", { ascending: true })
      .range(offset, offset + SALES_COUNT_PAGE_SIZE - 1);

    if (error || !Array.isArray(data)) break;
    for (const r of data) {
      const q = Number((r as { quantity?: unknown }).quantity ?? 0);
      if (Number.isSafeInteger(q) && q > 0) totalQty += q;
    }
    fetchedRows += data.length;
    if (typeof count === "number" && count > SALES_COUNT_MAX_ROWS) {
      truncated = true;
    }
    if (data.length < SALES_COUNT_PAGE_SIZE) {
      break;
    }
    if (fetchedRows >= SALES_COUNT_MAX_ROWS) {
      truncated = true;
      break;
    }
  }

  return { paidQty: totalQty, truncated };
}

type ProductDetailRow = Record<string, unknown>;

function jsonError(status: number, code: string, message: string, requestId: string) {
  return NextResponse.json(
    { success: false, error: { code, message, request_id: requestId } },
    { status, headers: { "X-Request-ID": requestId } }
  );
}

function isOptionalSkuSchemaError(error: { message?: string } | null) {
  if (!error?.message) return false;
  return /product_skus|schema cache|could not find|does not exist|PGRST/i.test(error.message);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ identifier?: string }> }
) {
  const rateLimit = checkRateLimit("catalog_read", `product_detail:${getRequestSourceKey(request)}`);
  if (!rateLimit.allowed) return rateLimit.response!;

  const requestId = randomUUID();
  const identifier = decodeURIComponent(String((await context.params).identifier ?? "")).trim();

  if (!identifier || identifier.length > 160) {
    return jsonError(400, "INVALID_PRODUCT_IDENTIFIER", "Invalid product identifier", requestId);
  }

  if (isDevPublicMirrorEnabled()) {
    return proxyDevPublicMirrorJson(`/api/catalog/products/${encodeURIComponent(identifier)}`);
  }

  try {
    const supabase = getSupabaseServerClient();
    // This read is independent of UUID/slug resolution. Keep its error local
    // until a product exists, preserving 404/fallback behavior and never
    // reading SKUs or publishing a product before visibility is verified.
    const nowMs = Date.now();
    const hasFreshCategoryVisibility =
      cachedCategoryVisibility && nowMs - cachedCategoryVisibility.savedAt <= CATEGORY_VISIBILITY_TTL_MS;
    const categoryRead = hasFreshCategoryVisibility
      ? Promise.resolve({ data: null, error: null, cachedMap: cachedCategoryVisibility!.map })
      : Promise.resolve()
          .then(() => supabase.from("categories").select("id,parent_id,level,is_active,name,slug"))
          .then((res) => ({ ...res, cachedMap: null as Map<string, boolean> | null }))
          .catch((error: unknown) => ({ data: null, error, cachedMap: null as Map<string, boolean> | null }));
    const SLUG_ALIASES: Record<string, string> = {
      "sim-001": "giffgaff-sim-blank",
      "sim-002": "giffgaff-sim-5gbp",
      "sim-003": "giffgaff-sim-active-15gbp",
    };
    const resolvedIdentifier = SLUG_ALIASES[identifier.toLowerCase()] || identifier;
    const isUuid = UUID_RE.test(resolvedIdentifier);
    const queryProductById = (value = resolvedIdentifier) =>
      supabase
        .from("products")
        .select(PRODUCT_SELECT)
        .eq("id", value)
        .in("status", VISIBLE_PRODUCT_STATUSES)
        .limit(1)
        .maybeSingle();

    const queryProductBySlugCandidates = async (slugValue: string) => {
      const candidates = getDbProductSlugCandidates(slugValue);
      if (candidates.length === 0) return { data: null, error: null };
      if (candidates.length === 1) {
        return supabase
          .from("products")
          .select(PRODUCT_SELECT)
          .eq("slug", candidates[0])
          .in("status", VISIBLE_PRODUCT_STATUSES)
          .limit(1)
          .maybeSingle();
      }
      const res = await supabase
        .from("products")
        .select(PRODUCT_SELECT)
        .in("slug", candidates)
        .in("status", VISIBLE_PRODUCT_STATUSES)
        .limit(candidates.length);
      if (res.error) return { data: null, error: res.error };
      const rows = Array.isArray(res.data) ? (res.data as Array<{ slug?: string | null }>) : [];
      return {
        data: pickPreferredProductRowBySlugCandidates(rows, candidates),
        error: null,
      };
    };

    let { data: productData, error: productError } = isUuid
      ? await queryProductById()
      : await queryProductBySlugCandidates(resolvedIdentifier);

    if (!productError && !productData && resolvedIdentifier !== identifier) {
      const fallbackOriginal = await queryProductBySlugCandidates(identifier);
      if (fallbackOriginal.data) {
        productData = fallbackOriginal.data;
        productError = fallbackOriginal.error;
      }
    }

    if (!productError && !productData && isUuid) {
      const fallback = await queryProductBySlugCandidates(resolvedIdentifier);
      productData = fallback.data;
      productError = fallback.error;
    }

    if ((productError || !productData) && isUuid) {
      const service = getSupabaseServiceRoleClient();
      if (service) {
        const { data: serviceProduct, error: serviceError } = await service
          .from("products")
          .select(PRODUCT_SELECT)
          .eq("id", identifier)
          .in("status", VISIBLE_PRODUCT_STATUSES)
          .limit(1)
          .maybeSingle();

        if (!serviceError && serviceProduct) {
          productData = serviceProduct;
          productError = null;
        }
      }
    }

    if (productError) {
      return jsonError(500, "PRODUCT_DETAIL_QUERY_FAILED", "Product detail query failed", requestId);
    }

    if (!productData) {
      return jsonError(404, "PRODUCT_NOT_FOUND", "商品不存在", requestId);
    }

    const { data: categoryRows, error: categoryError, cachedMap } = await categoryRead;
    if (!cachedMap && categoryError) {
      return jsonError(500, "PRODUCT_CATEGORY_QUERY_FAILED", "Product detail query failed", requestId);
    }
    const categoryVisibility =
      cachedMap ??
      (() => {
        const built = buildEffectiveCategoryVisibility(
          ((categoryRows ?? []) as Array<Record<string, unknown>>).map((row) => ({
            id: String(row.id),
            parent_id: row.parent_id ? String(row.parent_id) : null,
            level: Number(row.level ?? 1),
            slug: row.slug ? String(row.slug) : "",
            is_active: typeof row.is_active === "boolean" ? row.is_active : null,
          }))
        );
        cachedCategoryVisibility = { map: built, savedAt: Date.now() };
        return built;
      })();
    if (!isProductEffectivelyVisible(productData as Record<string, unknown>, categoryVisibility)) {
      return jsonError(404, "PRODUCT_NOT_FOUND", "商品不存在", requestId);
    }

    const rawDbProductSlug = String((productData as Record<string, unknown>).slug ?? "");
    // Filter internal carrier slugs (e.g. api-otp-gmail-service, temp-phone-5sim-service) before exposing product data.
    if (isHiddenCatalogCarrierProduct({ slug: rawDbProductSlug })) {
      return jsonError(404, "PRODUCT_NOT_FOUND", "商品不存在", requestId);
    }

    const product = normalizePublicProduct(productData as Record<string, unknown>);
    product.slug = toPublicProductSlug(rawDbProductSlug) || product.id;
    const service = getSupabaseServiceRoleClient();

    // Load product metadata early so hidden_from_standard_catalog carriers return 404 before SKU/enrichment exposure.
    let productMetaRow: { metadata?: unknown } | null = null;
    if (service) {
      const metaRes = await service
        .from("products")
        .select("metadata")
        .eq("id", product.id)
        .maybeSingle()
        .then(
          (res) => res.data,
          () => null
        );
      productMetaRow = (metaRes as { metadata?: unknown } | null) ?? null;
      if (isHiddenCatalogCarrierProduct({ slug: rawDbProductSlug, metadata: productMetaRow?.metadata })) {
        return jsonError(404, "PRODUCT_NOT_FOUND", "商品不存在", requestId);
      }
    }

    const skuReadPromise = supabase
      .from("product_skus")
      .select(SKU_SELECT)
      .eq("product_id", product.id)
      .in("status", VISIBLE_PRODUCT_STATUSES)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });

    const cachedSales = getCachedPaidQty(product.id);
    const enrichmentPromise = service
      ? Promise.all([
          cachedSales !== null
            ? Promise.resolve(cachedSales)
            : computePaidProductSalesQty(service, product.id).then((computed) => {
                setCachedPaidQty(product.id, computed.paidQty, computed.truncated);
                return computed;
              }),
          Promise.resolve({ data: productMetaRow }),
          service
            .from("product_skus")
            .select("id,metadata")
            .eq("product_id", product.id),
        ]).catch(() => null)
      : Promise.resolve(null);

    const addonsReadPromise = (service ?? supabase)
      .from("product_value_added_services")
      .select(
        "service_id,enabled,override_price,sort_order,value_added_services!inner(id,code,name,short_description,rights_summary,default_price,warranty_days,replacement_limit,is_active,sort_order)"
      )
      .eq("product_id", product.id)
      .eq("enabled", true)
      .eq("value_added_services.is_active", true)
      .order("sort_order", { ascending: true });

    const [skuResult, enrichment, addonsResult] = await Promise.all([
      skuReadPromise,
      enrichmentPromise,
      addonsReadPromise.then(
        (res) => res,
        (err: unknown) => ({ data: null, error: err as { code?: string; message?: string } })
      ),
    ]);

    let valueAddedServices: PublicProductValueAddedService[] = [];
    if (!addonsResult.error && Array.isArray(addonsResult.data)) {
      valueAddedServices = (addonsResult.data as Array<Record<string, unknown>>)
        .map((row): PublicProductValueAddedService | null => {
          const svcRaw = Array.isArray(row.value_added_services)
            ? row.value_added_services[0]
            : row.value_added_services;
          if (!svcRaw || typeof svcRaw !== "object") return null;
          const svc = svcRaw as Record<string, unknown>;
          const defaultPrice = Number(svc.default_price ?? 0);
          const overridePrice =
            row.override_price === null || row.override_price === undefined
              ? null
              : Number(row.override_price);
          const effectivePrice =
            overridePrice !== null && Number.isFinite(overridePrice)
              ? Number(overridePrice.toFixed(2))
              : Number((Number.isFinite(defaultPrice) ? defaultPrice : 0).toFixed(2));
          return {
            id: String(svc.id ?? row.service_id ?? ""),
            code: String(svc.code ?? ""),
            name: String(svc.name ?? ""),
            shortDescription: String(svc.short_description ?? ""),
            rightsSummary: normalizeRightsSummary(svc.rights_summary),
            price: effectivePrice,
            defaultPrice: Number((Number.isFinite(defaultPrice) ? defaultPrice : 0).toFixed(2)),
            overridePrice:
              overridePrice !== null && Number.isFinite(overridePrice)
                ? Number(overridePrice.toFixed(2))
                : null,
            warrantyDays: Math.max(0, Math.trunc(Number(svc.warranty_days ?? 0) || 0)),
            replacementLimit: Math.max(0, Math.trunc(Number(svc.replacement_limit ?? 0) || 0)),
            sortOrder: Math.trunc(Number(row.sort_order ?? svc.sort_order ?? 100) || 100),
          };
        })
        .filter((item): item is PublicProductValueAddedService => Boolean(item && item.id && item.name))
        .sort((a, b) => a.sortOrder - b.sortOrder);
    } else if (addonsResult.error && !isValueAddedServiceSchemaMissing(addonsResult.error)) {
      console.warn("[Public Catalog] value_added_services query skipped", addonsResult.error);
    }

    let skuError: string | null = null;
    let skus: ReturnType<typeof normalizePublicSku>[] = [];

    const { data: skuData, error: rawSkuError } = skuResult;

    if (rawSkuError && !isOptionalSkuSchemaError(rawSkuError)) {
      skuError = "SKU query failed";
    } else if (!rawSkuError) {
      skus = ((skuData ?? []) as Array<Record<string, unknown>>).map((row) => {
        const normalized = normalizePublicSku(row);
        return {
          ...normalized,
          sku_code: sanitizePublicSkuCode(normalized.sku_code),
        };
      });
    }

    if (enrichment) {
      try {
        const [salesRes, { data: metaRow }, { data: skuMetaRows }] = enrichment;
        const meta = metaRow?.metadata && typeof metaRow.metadata === "object" && !Array.isArray(metaRow.metadata)
          ? (metaRow.metadata as Record<string, unknown>)
          : null;
        const boost = Math.max(0, Math.trunc(Number(meta?.sales_boost ?? meta?.salesCount ?? 0) || 0));
        const deliveryMode = typeof meta?.delivery_mode === "string" ? meta.delivery_mode : null;
        const paidQty = salesRes.paidQty;
        product.sales_count = boost + paidQty;
        const productIsBitrefill = isBitrefillMetadata(meta, rawDbProductSlug);
        const bitrefillSkuIds = new Set<string>();
        for (const row of skuMetaRows ?? []) {
          const skuId = typeof row.id === "string" ? row.id : "";
          const skuMeta =
            row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
              ? (row.metadata as Record<string, unknown>)
              : null;
          if (skuId && (productIsBitrefill || isBitrefillMetadata(skuMeta))) {
            bitrefillSkuIds.add(skuId);
          }
        }
        const anyBitrefillSku = productIsBitrefill || bitrefillSkuIds.size > 0;
        const nextPublicProductMeta: Record<string, unknown> = { ...(product.metadata ?? {}) };
        if (deliveryMode) nextPublicProductMeta.delivery_mode = deliveryMode;
        if (anyBitrefillSku) {
          nextPublicProductMeta.max_order_quantity = BITREFILL_MAX_ORDER_QUANTITY;
          nextPublicProductMeta.order_quantity_unit = "张";
        }
        if (Object.keys(nextPublicProductMeta).length > 0) {
          product.metadata = nextPublicProductMeta;
        }
        if (bitrefillSkuIds.size > 0 && skus.length > 0) {
          skus = skus.map((sku) =>
            bitrefillSkuIds.has(sku.id)
              ? {
                  ...sku,
                  metadata: {
                    ...(sku.metadata ?? {}),
                    max_order_quantity: BITREFILL_MAX_ORDER_QUANTITY,
                    order_quantity_unit: "张",
                  },
                }
              : sku
          );
        }
      } catch {
        // Best-effort sales & safe limit enrichment
      }
    }

    return NextResponse.json(
      {
        success: true,
        data: { product, skus, sku_error: skuError, valueAddedServices },
        request_id: requestId,
      },
      { headers: { "X-Request-ID": requestId } }
    );
  } catch {
    return jsonError(500, "PRODUCT_DETAIL_UNEXPECTED_ERROR", "Product detail query failed", requestId);
  }
}
