import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createBitrefillLiveClient,
  resolveBitrefillPackageUsdCost,
} from "@/lib/providers/bitrefill/live-client.mjs";
import { createDidipifaClient } from "@/lib/providers/didipifa/client";
import { fetchFivemailShopProductInfo } from "@/lib/providers/fivemail/client";
import { createXingxuanClient } from "@/lib/providers/xingxuan/client";
import { createXiamuidClient, isXiamuidConfigured } from "@/lib/providers/xiamuid/client";
import { createTigeraccClient, isTigeraccConfigured } from "@/lib/providers/tigeracc/client";

const BITREFILL_DEFAULT_RESTOCK_QTY = 99;
const REFRESH_TIMEOUT_MS = 10_000;

type SupportedSupplier = "bitrefill" | "kuajingzy" | "didipifa" | "xingxuan" | "xiamuid" | "tigeracc" | "fivemail";

const SUPPORTED_SUPPLIERS = new Set<string>([
  "bitrefill",
  "kuajingzy",
  "didipifa",
  "xingxuan",
  "xiamuid",
  "tigeracc",
  "fivemail",
]);

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function computePostOrderStockTransition(
  currentStatus: string | null | undefined,
  liveStock: number
): { nextStock: number; nextStatus: string; stockStatus: "in_stock" | "out_of_stock" } {
  const safeStock = Number.isFinite(liveStock) && liveStock > 0 ? Math.floor(liveStock) : 0;
  const normalizedStatus = String(currentStatus ?? "").trim().toLowerCase();
  const nextStatus =
    normalizedStatus === "draft" || normalizedStatus === "inactive"
      ? normalizedStatus
      : safeStock > 0
        ? "active"
        : "sold_out";
  return {
    nextStock: safeStock,
    nextStatus,
    stockStatus: safeStock > 0 ? "in_stock" : "out_of_stock",
  };
}

export type LiveSupplierStockLookupInput = {
  supplier: SupportedSupplier;
  supplierProductId: string;
  supplierSku: string;
};

async function defaultFetchLiveSupplierStock(
  input: LiveSupplierStockLookupInput
): Promise<number | null> {
  const { supplier, supplierProductId, supplierSku } = input;

  if (supplier === "bitrefill") {
    const apiKey = String(process.env.BITREFILL_API_KEY ?? "").trim();
    if (!apiKey || !supplierProductId) return null;
    const client = createBitrefillLiveClient({ apiKey, timeoutMs: REFRESH_TIMEOUT_MS });
    const detail = await client.getProductDetail(supplierProductId);
    if (!detail || detail.inStock === false) return 0;
    if (supplierSku) {
      try {
        const usd = resolveBitrefillPackageUsdCost(detail, supplierSku);
        if (!Number.isFinite(usd) || usd <= 0) return null;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        if (
          msg === "BITREFILL_PRODUCT_OUT_OF_STOCK" ||
          msg === "BITREFILL_PACKAGE_UNAVAILABLE" ||
          msg === "BITREFILL_OUT_OF_RANGE"
        ) {
          return 0;
        }
        return null;
      }
    }
    return BITREFILL_DEFAULT_RESTOCK_QTY;
  }

  if (supplier === "didipifa") {
    if (!process.env.DIDIPIFA_API_TOKEN?.trim() || !supplierProductId) return null;
    const detail = await createDidipifaClient().getProduct(supplierProductId);
    const n = Number(detail?.stock);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
  }

  if (supplier === "kuajingzy") {
    // KuajingZY is retired; never send network requests to the decommissioned upstream.
    return null;
  }

  if (supplier === "xingxuan") {
    if (!process.env.XINGXUAN_API_KEY?.trim() || !process.env.XINGXUAN_API_SECRET?.trim() || !supplierProductId) {
      return null;
    }
    const detail = await createXingxuanClient().getProduct(supplierProductId);
    if (supplierSku && Array.isArray(detail.skuVariants) && detail.skuVariants.length > 0) {
      const matched = detail.skuVariants.find((v) => {
        const rec = asRecord(v);
        const candidates = [rec.id, rec.sku_id, rec.sku, rec.code]
          .map((x) => String(x ?? "").trim())
          .filter(Boolean);
        return candidates.includes(supplierSku);
      });
      if (!matched) {
        // Fail-closed: never fall back to parent aggregate stock when the bound SKU is missing.
        return 0;
      }
      const rec = asRecord(matched);
      if (rec.isActive === false || rec.is_active === false) {
        return 0;
      }
      const stockStatus = String(rec.stockStatus ?? rec.stock_status ?? "").trim().toLowerCase();
      if (
        stockStatus === "out_of_stock" ||
        stockStatus === "sold_out" ||
        stockStatus === "empty" ||
        stockStatus === "unavailable"
      ) {
        return 0;
      }
      if (stockStatus === "unlimited") {
        return 999;
      }
      const rawQty =
        rec.stockQuantity ??
        rec.stock_quantity ??
        rec.stock ??
        rec.available_stock ??
        rec.inventory ??
        rec.qty;
      if (rawQty !== null && rawQty !== undefined && rawQty !== "") {
        const vn = Number(rawQty);
        if (Number.isFinite(vn)) {
          if (vn < 0) return 999;
          return Math.floor(vn);
        }
      }
      return null;
    }
    const n = Number(detail?.stock);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
  }

  if (supplier === "xiamuid") {
    if (!isXiamuidConfigured() || !supplierProductId) {
      return null;
    }
    const detail = await createXiamuidClient().getProduct(supplierProductId);
    if (supplierSku && Array.isArray(detail.skuVariants) && detail.skuVariants.length > 0) {
      const matched = detail.skuVariants.find((v) => {
        const rec = asRecord(v);
        const candidates = [rec.id, rec.sku_id, rec.sku, rec.code]
          .map((x) => String(x ?? "").trim())
          .filter(Boolean);
        return candidates.includes(supplierSku);
      });
      if (!matched) {
        // Fail-closed: never fall back to parent aggregate stock when the bound SKU is missing.
        return 0;
      }
      const rec = asRecord(matched);
      if (rec.isActive === false || rec.is_active === false) {
        return 0;
      }
      const stockStatus = String(rec.stockStatus ?? rec.stock_status ?? "").trim().toLowerCase();
      if (
        stockStatus === "out_of_stock" ||
        stockStatus === "sold_out" ||
        stockStatus === "empty" ||
        stockStatus === "unavailable"
      ) {
        return 0;
      }
      if (stockStatus === "unlimited") {
        return 999;
      }
      const rawQty =
        rec.stockQuantity ??
        rec.stock_quantity ??
        rec.stock ??
        rec.available_stock ??
        rec.inventory ??
        rec.qty;
      if (rawQty !== null && rawQty !== undefined && rawQty !== "") {
        const vn = Number(rawQty);
        if (Number.isFinite(vn)) {
          if (vn < 0) return 999;
          return Math.floor(vn);
        }
      }
      return null;
    }
    const n = Number(detail?.stock);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
  }

  if (supplier === "tigeracc") {
    if (!isTigeraccConfigured() || !supplierProductId) {
      return null;
    }
    const detail = await createTigeraccClient().getProduct(supplierProductId);
    if (supplierSku && Array.isArray(detail.skuVariants) && detail.skuVariants.length > 0) {
      const matched = detail.skuVariants.find((v) => {
        const rec = asRecord(v);
        const candidates = [rec.id, rec.sku_id, rec.sku, rec.code]
          .map((x) => String(x ?? "").trim())
          .filter(Boolean);
        return candidates.includes(supplierSku);
      });
      if (!matched) return 0;
      const rec = asRecord(matched);
      if (rec.isActive === false || rec.is_active === false) return 0;
      const stockStatus = String(rec.stockStatus ?? rec.stock_status ?? "").trim().toLowerCase();
      if (["out_of_stock", "sold_out", "empty", "unavailable"].includes(stockStatus)) return 0;
      if (stockStatus === "unlimited") return 999;
      const rawQty = rec.stockQuantity ?? rec.stock_quantity ?? rec.stock ?? rec.available_stock ?? rec.inventory ?? rec.qty;
      if (rawQty !== null && rawQty !== undefined && rawQty !== "") {
        const vn = Number(rawQty);
        if (Number.isFinite(vn)) return vn < 0 ? 999 : Math.floor(vn);
      }
      return null;
    }
    const n = Number(detail?.stock);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
  }

  if (supplier === "fivemail") {
    const code = supplierProductId || supplierSku;
    if (!code) return null;
    const info = await fetchFivemailShopProductInfo(code, REFRESH_TIMEOUT_MS);
    if (!info) return null;
    return Number.isFinite(info.stock) && info.stock >= 0 ? Math.floor(info.stock) : null;
  }

  return null;
}

async function syncParentProductAggregateStock(
  supabase: SupabaseClient,
  productId: string,
  parentStatus: string | null | undefined
): Promise<void> {
  const { data: skus, error } = await supabase
    .from("product_skus")
    .select("status,stock")
    .eq("product_id", productId);
  if (error || !Array.isArray(skus) || skus.length === 0) return;

  let totalActiveStock = 0;
  for (const row of skus as Array<{ status?: unknown; stock?: unknown }>) {
    if (String(row.status ?? "").toLowerCase() !== "active") continue;
    const qty = Number(row.stock ?? 0);
    if (Number.isFinite(qty) && qty > 0) totalActiveStock += Math.floor(qty);
  }

  const normalizedParent = String(parentStatus ?? "").trim().toLowerCase();
  const nextParentStatus =
    normalizedParent === "draft" || normalizedParent === "inactive"
      ? normalizedParent
      : totalActiveStock > 0
        ? "active"
        : "sold_out";

  await supabase
    .from("products")
    .update({
      stock: totalActiveStock,
      status: nextParentStatus,
    })
    .eq("id", productId);
}

/**
 * Post-delivery non-blocking refresh: immediately re-queries the upstream supplier
 * for ONLY the specific SKU(s) involved in a completed order, updates product_skus
 * (and aggregated parent product stock), and returns a map of `${productId}:${skuId}`
 * -> latest authoritative stock for accurate low-stock Telegram alerting.
 */
export async function refreshSupplierStockForOrder(
  supabase: SupabaseClient,
  orderId: string,
  options?: {
    fetchLiveStock?: (input: LiveSupplierStockLookupInput) => Promise<number | null>;
  }
): Promise<Map<string, number>> {
  const refreshed = new Map<string, number>();
  const fetchLiveStock = options?.fetchLiveStock ?? defaultFetchLiveSupplierStock;

  try {
    const { data: items, error: itemsError } = await supabase
      .from("order_items")
      .select("product_id,sku_id")
      .eq("order_id", orderId);

    if (itemsError || !Array.isArray(items) || items.length === 0) {
      return refreshed;
    }

    const seenKeys = new Set<string>();
    const touchedParents = new Map<string, string | null>();

    for (const raw of items as Array<{ product_id?: unknown; sku_id?: unknown }>) {
      const productId = typeof raw.product_id === "string" ? raw.product_id : "";
      const skuId = typeof raw.sku_id === "string" ? raw.sku_id : "";
      if (!productId) continue;

      const dedupeKey = `${productId}:${skuId}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      try {
        const [{ data: prodRow }, skuRes] = await Promise.all([
          supabase
            .from("products")
            .select("id,status,stock,metadata")
            .eq("id", productId)
            .maybeSingle(),
          skuId
            ? supabase
                .from("product_skus")
                .select("id,status,stock,metadata")
                .eq("id", skuId)
                .eq("product_id", productId)
                .maybeSingle()
            : Promise.resolve({ data: null }),
        ]);

        if (!prodRow) continue;
        const prodMeta = asRecord((prodRow as { metadata?: unknown }).metadata);
        const skuRow = skuRes.data as { id?: string; status?: string; stock?: number; metadata?: unknown } | null;
        const skuMeta = asRecord(skuRow?.metadata);

        const fulfillmentSource = String(skuMeta.fulfillment_source ?? prodMeta.fulfillment_source ?? "").trim();
        const supplier = String(skuMeta.supplier ?? prodMeta.supplier ?? "").trim().toLowerCase();
        if (fulfillmentSource !== "supplier" || !SUPPORTED_SUPPLIERS.has(supplier)) {
          continue;
        }

        const supplierProductId = String(
          skuMeta.supplier_product_id ?? prodMeta.supplier_product_id ?? ""
        ).trim();
        const supplierSku = String(
          skuMeta.supplier_package_id ??
            skuMeta.supplier_sku ??
            skuMeta.supplier_sku_id ??
            prodMeta.supplier_package_id ??
            prodMeta.supplier_sku ??
            prodMeta.supplier_sku_id ??
            ""
        ).trim();

        const liveStock = await fetchLiveStock({
          supplier: supplier as SupportedSupplier,
          supplierProductId,
          supplierSku,
        });
        if (liveStock === null) continue;

        const nowIso = new Date().toISOString();

        if (skuId && skuRow) {
          const transition = computePostOrderStockTransition(skuRow.status, liveStock);
          const nextMeta = {
            ...skuMeta,
            supplier_stock_status: transition.stockStatus,
            supplier_stock_synced_at: nowIso,
            ...(transition.nextStock > 0 ? { supplier_stock_reason: null } : {}),
          };
          const { error: updateErr } = await supabase
            .from("product_skus")
            .update({
              stock: transition.nextStock,
              status: transition.nextStatus,
              metadata: nextMeta,
            })
            .eq("id", skuId);

          if (!updateErr) {
            refreshed.set(dedupeKey, transition.nextStock);
            touchedParents.set(productId, (prodRow as { status?: string | null }).status ?? null);

            if (supplier === "fivemail" && (supplierProductId || supplierSku)) {
              await supabase
                .from("fivemail_services")
                .update({ stock: transition.nextStock })
                .eq("code", supplierProductId || supplierSku)
                .eq("sku_id", skuId);
            }
          }
        } else {
          const transition = computePostOrderStockTransition(
            (prodRow as { status?: string | null }).status,
            liveStock
          );
          const nextMeta = {
            ...prodMeta,
            supplier_stock_status: transition.stockStatus,
            supplier_stock_synced_at: nowIso,
            ...(transition.nextStock > 0 ? { supplier_stock_reason: null } : {}),
          };
          const { error: updateErr } = await supabase
            .from("products")
            .update({
              stock: transition.nextStock,
              status: transition.nextStatus,
              metadata: nextMeta,
            })
            .eq("id", productId);

          if (!updateErr) {
            refreshed.set(dedupeKey, transition.nextStock);
          }
        }
      } catch (itemError) {
        console.warn(
          "[PostOrderStockRefresh] item refresh failed:",
          dedupeKey,
          itemError instanceof Error ? itemError.message : String(itemError)
        );
      }
    }

    for (const [productId, parentStatus] of Array.from(touchedParents.entries())) {
      await syncParentProductAggregateStock(supabase, productId, parentStatus).catch(() => undefined);
    }
  } catch (error) {
    console.warn(
      "[PostOrderStockRefresh] order refresh failed:",
      orderId,
      error instanceof Error ? error.message : String(error)
    );
  }

  return refreshed;
}
