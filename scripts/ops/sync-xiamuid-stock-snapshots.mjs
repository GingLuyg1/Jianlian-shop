#!/usr/bin/env node
/**
 * Xiamuid (下木供应链 / Dujiao-Next 1.0) Catalog Stock Snapshot Sync Worker (GET-only catalog read).
 *
 * Refreshes `supplier_stock_snapshot`, `supplier_stock_stale`, `supplier_stock_last_success_at`,
 * and `stock` for products/SKUs bound to `supplier = "xiamuid"`.
 *
 * Usage:
 *   node scripts/ops/sync-xiamuid-stock-snapshots.mjs
 */
import fs from "node:fs";
import path from "node:path";

import { signDujiaoNextRequest } from "../../lib/providers/xingxuan/signing.mjs";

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
const XIAMUID_API_BASE_URL = (env.XIAMUID_API_BASE_URL || "https://xiamuid.com").replace(/\/+$/, "");
const XIAMUID_API_KEY = (env.XIAMUID_API_KEY || "").trim();
const XIAMUID_API_SECRET = (env.XIAMUID_API_SECRET || "").trim();

const sbHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
};

const XIAMUID_STOCK_SYNC_DELAY_MS = (() => {
  const raw = Number(env.XIAMUID_STOCK_SYNC_DELAY_MS);
  return Number.isFinite(raw) && raw >= 0 ? Math.min(raw, 30_000) : 1_500;
})();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(res, attempt) {
  const header = res.headers?.get?.("retry-after");
  if (header) {
    const secs = Number(header);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(Math.ceil(secs * 1_000), 60_000);
    }
  }
  return Math.min(15_000 * attempt, 60_000);
}

async function signedGet(pathWithQuery) {
  let lastError = null;
  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const timestamp = Math.floor(Date.now() / 1000);
      const { signature } = signDujiaoNextRequest({
        method: "GET",
        path: pathWithQuery.split("?")[0],
        timestamp,
        rawBody: "",
        apiSecret: XIAMUID_API_SECRET,
      });
      const res = await fetch(`${XIAMUID_API_BASE_URL}${pathWithQuery}`, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "Dujiao-Next-Api-Key": XIAMUID_API_KEY,
          "Dujiao-Next-Timestamp": String(timestamp),
          "Dujiao-Next-Signature": signature,
        },
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(25_000),
      });
      if (res.ok) return res.json();
      if (res.status === 429 && attempt < maxAttempts) {
        const waitMs = parseRetryAfterMs(res, attempt);
        await res.body?.cancel().catch(() => {});
        lastError = new Error(`Xiamuid GET ${pathWithQuery} HTTP 429`);
        await sleep(waitMs);
        continue;
      }
      if (res.status < 500 || attempt === maxAttempts) {
        throw new Error(`Xiamuid GET ${pathWithQuery} HTTP ${res.status}`);
      }
      await res.body?.cancel().catch(() => {});
      lastError = new Error(`Xiamuid GET ${pathWithQuery} HTTP ${res.status}`);
    } catch (error) {
      lastError = error;
      if (attempt === maxAttempts) throw error;
    }
    await sleep(2_000 * attempt);
  }
  throw lastError || new Error(`Xiamuid GET ${pathWithQuery} failed`);
}

export function xiamuidStock(product, variantId) {
  const rows = Array.isArray(product?.skus) && product.skus.length ? product.skus : [product];
  const targets = variantId && rows[0] !== product ? rows.filter((row) => String(row.id) === String(variantId)) : rows;
  if (!targets.length) return null;
  let total = 0;
  for (const row of targets) {
    if (!row || row.is_active === false || row.stock_status === "out_of_stock" || row.stock_status === "sold_out") continue;
    const qty = row.stock_quantity ?? row.stock;
    if (row.stock_status === "unlimited" || Number(qty) === -1) return 999;
    if (qty == null || qty === "" || !Number.isSafeInteger(Number(qty)) || Number(qty) < 0) return null;
    total += Number(qty);
  }
  return total;
}

export function xiamuidUnitCost(product, variantId) {
  const rows = Array.isArray(product?.skus) && product.skus.length ? product.skus : [product];
  const target = variantId && rows[0] !== product
    ? rows.find((row) => String(row?.id) === String(variantId))
    : rows[0];
  if (!target) return null;
  const rawPrice = target.price ?? target.unit_price;
  if (rawPrice === null || rawPrice === undefined || String(rawPrice).trim() === "") return null;
  const num = Number(rawPrice);
  return Number.isFinite(num) && num > 0 ? Number(num.toFixed(4)) : null;
}

async function supabaseGet(table, query) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers: sbHeaders,
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Supabase GET ${table} HTTP ${res.status}`);
  return res.json();
}

async function supabasePatch(table, id, payload) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { ...sbHeaders, Prefer: "return=minimal" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Supabase PATCH ${table}/${id} HTTP ${res.status}`);
}

export function resolveOnlineStockStatus(currentStatus, stock) {
  if (currentStatus === "inactive" || currentStatus === "draft") return currentStatus;
  return stock > 0 ? "active" : "sold_out";
}

export async function runXiamuidStockSync() {
  if (!SUPABASE_URL || !SUPABASE_KEY || !XIAMUID_API_KEY || !XIAMUID_API_SECRET) {
    throw new Error("XIAMUID_SYNC_MISSING_ENV");
  }
  const catalog = new Map();
  let failed = 0;
  const nowIso = new Date().toISOString();
  let updatedProducts = 0;
  let updatedSkus = 0;
  let markedSoldOut = 0;
  let restoredActive = 0;
  let priceChanged = 0;
  const priceAlerts = [];
  const touchedProductIds = new Set();

  const [products, skus] = await Promise.all([
    supabaseGet("products", "select=id,stock,status,metadata&metadata->>supplier=eq.xiamuid"),
    supabaseGet("product_skus", "select=id,product_id,stock,status,metadata&metadata->>supplier=eq.xiamuid"),
  ]);

  for (const [table, rows] of [["products", products], ["product_skus", skus]]) {
    for (const row of rows) {
      const meta = row.metadata;
      const id = String(meta?.supplier_product_id ?? "").trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
        failed++;
        continue;
      }
      try {
        if (!catalog.has(id)) {
          if (catalog.size > 0 && XIAMUID_STOCK_SYNC_DELAY_MS > 0) {
            await sleep(XIAMUID_STOCK_SYNC_DELAY_MS);
          }
          const data = await signedGet("/api/v1/upstream/products/" + encodeURIComponent(id));
          const product = data.product ?? data.data?.product ?? data.data ?? data;
          if (data.ok === false || String(product?.id) !== id) throw new Error("INVALID_PRODUCT");
          catalog.set(id, product);
        }
        const productData = catalog.get(id);
        const variantId = meta.supplier_sku ?? meta.supplier_sku_id;
        const stock = xiamuidStock(productData, variantId);
        if (stock === null) {
          failed++;
          continue;
        }
        const liveCost = xiamuidUnitCost(productData, variantId);
        const prevCost = Number(meta?.supplier_cost);
        const maxCost = Number(meta?.supplier_max_unit_cost);
        const costMetaPatch = {};
        if (liveCost !== null) {
          costMetaPatch.supplier_cost = String(liveCost);
          costMetaPatch.supplier_cost_checked_at = nowIso;
          if (Number.isFinite(prevCost) && prevCost > 0 && Math.abs(liveCost - prevCost) >= 0.0001) {
            priceChanged++;
          }
          if (Number.isFinite(maxCost) && maxCost > 0 && liveCost > maxCost + 0.0001 && priceAlerts.length < 10) {
            priceAlerts.push({
              table,
              productId: id,
              liveCost,
              maxCost,
            });
          }
        }
        const nextStatus = resolveOnlineStockStatus(row.status, stock);
        await supabasePatch(table, row.id, {
          stock,
          status: nextStatus,
          metadata: {
            ...meta,
            ...costMetaPatch,
            supplier_stock_snapshot: stock,
            supplier_stock_stale: false,
            supplier_stock_sync_status: "synced",
            supplier_stock_last_success_at: nowIso,
          },
        });
        if (row.status === "active" && nextStatus === "sold_out") markedSoldOut++;
        if (row.status === "sold_out" && nextStatus === "active") restoredActive++;
        if (table === "products") {
          updatedProducts++;
        } else {
          updatedSkus++;
          if (row.product_id) touchedProductIds.add(String(row.product_id));
        }
      } catch {
        failed++;
      }
    }
  }

  for (const productId of touchedProductIds) {
    try {
      const [prodRows, skuRows] = await Promise.all([
        supabaseGet("products", `id=eq.${encodeURIComponent(productId)}&select=id,status`),
        supabaseGet("product_skus", `product_id=eq.${encodeURIComponent(productId)}&select=stock,status`),
      ]);
      const prod = Array.isArray(prodRows) ? prodRows[0] : null;
      if (!prod) continue;
      const totalStock = (Array.isArray(skuRows) ? skuRows : []).reduce((acc, s) => {
        if (s.status === "inactive" || s.status === "draft") return acc;
        return acc + (Number.isFinite(Number(s.stock)) ? Math.max(0, Math.trunc(Number(s.stock))) : 0);
      }, 0);
      const nextProdStatus = resolveOnlineStockStatus(prod.status, totalStock);
      await supabasePatch("products", productId, { stock: totalStock, status: nextProdStatus });
      if (prod.status === "active" && nextProdStatus === "sold_out") markedSoldOut++;
      if (prod.status === "sold_out" && nextProdStatus === "active") restoredActive++;
    } catch {
      failed++;
    }
  }
  if (failed) throw new Error("XIAMUID_INCOMPLETE " + failed);

  return {
    catalogCount: catalog.size,
    updatedProducts,
    updatedSkus,
    markedSoldOut,
    restoredActive,
    priceChanged,
    priceAlertCount: priceAlerts.length,
    priceAlerts,
    syncedAt: nowIso,
  };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("sync-xiamuid-stock-snapshots.mjs")) {
  runXiamuidStockSync()
    .then((summary) => {
      console.log("[xiamuid-sync] OK", JSON.stringify(summary));
    })
    .catch((err) => {
      console.error("[xiamuid-sync] FAILED", err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
