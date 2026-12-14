#!/usr/bin/env node
/**
 * KuajingZY Catalog Stock & Availability Snapshot Sync Worker (GET-only).
 * Reads live KuajingZY mall catalog pages and updates product_skus.metadata
 * snapshot freshness + local sellable stock/status safely.
 *
 * Usage:
 *   node scripts/ops/sync-kuajingzy-stock-snapshots.mjs
 */
import fs from "node:fs";
import path from "node:path";

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    let v = trimmed.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    out[k] = v;
  }
  return out;
}

const env = {
  ...loadEnvFile("/www/jianlian-shop/.env.local"),
  ...loadEnvFile(path.resolve(".env.production.local")),
  ...loadEnvFile(path.resolve(".env.local")),
  ...process.env,
};

const SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY =
  env.SUPABASE_SERVICE_ROLE_KEY ||
  env.SUPABASE_SERVICE_ROLE ||
  env.SUPABASE_SECRET_KEY ||
  env.SUPABASE_SECRET;
const KUAJINGZY_API_KEY = env.KUAJINGZY_API_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY || !KUAJINGZY_API_KEY) {
  console.error("[kuajingzy-sync] Missing required env vars");
  process.exit(1);
}

const sbHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
};

const kjHeaders = {
  Authorization: `Bearer ${KUAJINGZY_API_KEY}`,
  Accept: "application/json",
};

async function fetchAllKuajingZyCatalog() {
  const byId = new Map();
  let cursor = null;
  let pages = 0;
  const maxPages = 60;

  while (pages < maxPages) {
    pages++;
    const params = new URLSearchParams({ limit: "200" });
    if (cursor) params.set("cursor", cursor);
    // Retry the read only. Never retry a purchase or replace inventory with a failed page.
    let res;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        res = await fetch("https://888.kuajing.one/api/open/v1/catalog/mall?" + params.toString(), {
          headers: kjHeaders, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30000),
        });
        if (res.ok || res.status < 500) break;
        await res.body?.cancel();
      } catch (error) {
        if (attempt === 2) throw error;
      }
      if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 3000 * (attempt + 1)));
    }
    if (!res?.ok) throw new Error("KuajingZY catalog HTTP " + res?.status + " on page " + pages);
    const json = await res.json();
    const items = json?.data?.items || [];
    for (const item of items) {
      if (item?.id) byId.set(item.id, item);
    }
    const nextCursor = json?.data?.nextCursor ?? null;
    if (!nextCursor) break;
    if (nextCursor === cursor || !items.length || pages === maxPages) throw new Error("KUAJINGZY_PARTIAL_CATALOG");
    cursor = nextCursor;
    // Gentle throttle to stay well under KuajingZY rate limits
    await new Promise((r) => setTimeout(r, 350));
  }

  return { byId, pages };
}

async function fetchAllKuajingZySkus() {
  const rows = [];
  const pageSize = 500;
  let offset = 0;

  while (true) {
    const url =
      `${SUPABASE_URL}/rest/v1/product_skus` +
      `?metadata->>supplier=eq.kuajingzy` +
      `&select=id,product_id,stock,status,metadata` +
      `&order=id.asc&limit=${pageSize}&offset=${offset}`;
    const res = await fetch(url, { headers: sbHeaders });
    if (!res.ok) throw new Error(`Supabase product_skus read HTTP ${res.status}`);
    const batch = await res.json();
    if (!Array.isArray(batch) || batch.length === 0) break;
    rows.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }
  return rows;
}

async function main() {
  const startedAt = Date.now();
  const { byId, pages } = await fetchAllKuajingZyCatalog();
  if (!byId.size) throw new Error("KUAJINGZY_EMPTY_CATALOG");
  const skus = await fetchAllKuajingZySkus();
  const syncedAt = new Date().toISOString();

  let updated = 0;
  let inStockCount = 0;
  let outOfStockCount = 0;
  let missingInCatalog = 0;
  let failed = 0;

  const productStockAgg = new Map();

  // Process in bounded concurrent batches of 15
  const concurrency = 15;
  for (let i = 0; i < skus.length; i += concurrency) {
    const chunk = skus.slice(i, i + concurrency);
    await Promise.all(
      chunk.map(async (sku) => {
        const meta = sku.metadata || {};
        // Didipifa owns failover rows even while they point at the backup catalog.
        if (meta.primary_supplier === "didipifa" || (meta.fulfillment_source && meta.fulfillment_source !== "supplier")) return;
        const itemId = meta.supplier_product_id;
        const variantId = meta.supplier_sku ?? null;
        const item = itemId ? byId.get(itemId) : null;

        let effectiveStock = 0;
        let isUpstreamMissing = false;
        if (!item || !Number.isSafeInteger(item.stock)) {
          missingInCatalog++;
          // Full catalog verified (>= 500 items): if a bound item vanished upstream, mark 0 / sold_out safely
          if (byId.size < 500) return;
          isUpstreamMissing = true;
          effectiveStock = 0;
        } else {
          const topStock = item.stock;
          const purchasable = item.purchasable !== false;
          let variantStock = topStock;
          if (Array.isArray(item.variants) && item.variants.length > 0) {
            const matched = item.variants.find((v) => String(v.id) === String(variantId));
            variantStock = matched && Number.isSafeInteger(matched.stock) ? matched.stock : 0;
          }
          effectiveStock = purchasable ? Math.max(0, Math.min(topStock, variantStock)) : 0;
        }

        if (effectiveStock > 0) inStockCount++;
        else outOfStockCount++;

        const nextMeta = {
          ...meta,
          supplier_stock_snapshot: effectiveStock,
          supplier_stock_stale: false,
          supplier_stock_sync_status: isUpstreamMissing ? "upstream_missing" : "synced",
          supplier_stock_last_success_at: syncedAt,
        };

        const nextStatus =
          sku.status === "inactive" || sku.status === "draft"
            ? sku.status
            : effectiveStock > 0
              ? "active"
              : "sold_out";

        const patchRes = await fetch(`${SUPABASE_URL}/rest/v1/product_skus?id=eq.${sku.id}`, {
          method: "PATCH",
          headers: sbHeaders,
          body: JSON.stringify({
            stock: effectiveStock,
            status: nextStatus,
            metadata: nextMeta,
          }),
        });
        if (!patchRes.ok) {
          failed++;
        } else {
          updated++;
        }

        const prev = productStockAgg.get(sku.product_id) ?? 0;
        productStockAgg.set(sku.product_id, prev + effectiveStock);
      })
    );
  }

  // Also refresh parent products.stock & active/sold_out status across ALL non-inactive SKUs
  const touchedProductIds = Array.from(productStockAgg.keys());
  let prodUpdated = 0;
  let prodRestoredActive = 0;
  let prodMarkedSoldOut = 0;
  for (let i = 0; i < touchedProductIds.length; i += concurrency) {
    const chunk = touchedProductIds.slice(i, i + concurrency);
    await Promise.all(
      chunk.map(async (productId) => {
        const skuRes = await fetch(
          `${SUPABASE_URL}/rest/v1/product_skus?product_id=eq.${productId}&select=stock,status`,
          { headers: sbHeaders }
        );
        if (!skuRes.ok) return;
        const prodSkus = await skuRes.json();
        const totalStock = (Array.isArray(prodSkus) ? prodSkus : []).reduce((acc, row) => {
          if (row.status === "inactive" || row.status === "draft") return acc;
          return acc + (Number.isFinite(Number(row.stock)) ? Math.max(0, Math.trunc(Number(row.stock))) : 0);
        }, 0);
        const res = await fetch(`${SUPABASE_URL}/rest/v1/products?id=eq.${productId}`, {
          method: "PATCH",
          headers: sbHeaders,
          body: JSON.stringify({ stock: totalStock }),
        });
        if (res.ok) prodUpdated++;
        if (totalStock > 0) {
          const r2 = await fetch(
            `${SUPABASE_URL}/rest/v1/products?id=eq.${productId}&status=eq.sold_out`,
            {
              method: "PATCH",
              headers: { ...sbHeaders, Prefer: "return=representation" },
              body: JSON.stringify({ status: "active" }),
            }
          );
          if (r2.ok) {
            const arr = await r2.json().catch(() => []);
            if (Array.isArray(arr) && arr.length > 0) prodRestoredActive += arr.length;
          }
        } else {
          const r3 = await fetch(
            `${SUPABASE_URL}/rest/v1/products?id=eq.${productId}&status=eq.active`,
            {
              method: "PATCH",
              headers: { ...sbHeaders, Prefer: "return=representation" },
              body: JSON.stringify({ status: "sold_out" }),
            }
          );
          if (r3.ok) {
            const arr = await r3.json().catch(() => []);
            if (Array.isArray(arr) && arr.length > 0) prodMarkedSoldOut += arr.length;
          }
        }
      })
    );
  }

  if (failed) process.exitCode = 1;
  console.log(
    JSON.stringify(
      {
        OK: failed === 0,
        CATALOG_PAGES: pages,
        CATALOG_ITEMS: byId.size,
        SKUS_TOTAL: skus.length,
        SKUS_UPDATED: updated,
        SKUS_FAILED: failed,
        IN_STOCK: inStockCount,
        OUT_OF_STOCK: outOfStockCount,
        MISSING_IN_CATALOG: missingInCatalog,
        PRODUCTS_STOCK_UPDATED: prodUpdated,
        PRODUCTS_RESTORED_ACTIVE: prodRestoredActive,
        PRODUCTS_MARKED_SOLD_OUT: prodMarkedSoldOut,
        SYNCED_AT: syncedAt,
        ELAPSED_MS: Date.now() - startedAt,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("[kuajingzy-sync] Fatal:", err?.message || err);
  process.exit(1);
});
