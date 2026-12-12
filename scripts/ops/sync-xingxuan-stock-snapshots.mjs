#!/usr/bin/env node
/**
 * Xingxuan (星选AI / Dujiao-Next 1.0) Catalog Stock Snapshot Sync Worker (GET-only catalog read).
 *
 * Refreshes `supplier_stock_snapshot`, `supplier_stock_stale`, `supplier_stock_last_success_at`,
 * and `stock` for products/SKUs bound to `supplier = "xingxuan"`.
 *
 * Usage:
 *   node scripts/ops/sync-xingxuan-stock-snapshots.mjs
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
const XINGXUAN_API_BASE_URL = (env.XINGXUAN_API_BASE_URL || "https://xingxuan.si").replace(/\/+$/, "");
const XINGXUAN_API_KEY = (env.XINGXUAN_API_KEY || "").trim();
const XINGXUAN_API_SECRET = (env.XINGXUAN_API_SECRET || "").trim();

const sbHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
};

async function signedGet(pathWithQuery) {
  const timestamp = Math.floor(Date.now() / 1000);
  const { signature } = signDujiaoNextRequest({
    method: "GET",
    path: pathWithQuery,
    timestamp,
    rawBody: "",
    apiSecret: XINGXUAN_API_SECRET,
  });
  const res = await fetch(`${XINGXUAN_API_BASE_URL}${pathWithQuery}`, {
    method: "GET",
    headers: {
      Accept: "application/json",
      "Dujiao-Next-Api-Key": XINGXUAN_API_KEY,
      "Dujiao-Next-Timestamp": String(timestamp),
      "Dujiao-Next-Signature": signature,
    },
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Xingxuan GET ${pathWithQuery} HTTP ${res.status}`);
  return res.json();
}

export function xingxuanStock(product, variantId) {
  const rows = Array.isArray(product.skus) && product.skus.length ? product.skus : [product];
  const targets = variantId && rows[0] !== product ? rows.filter(row => String(row.id) === String(variantId)) : rows;
  if (!targets.length) return null;
  let total = 0;
  for (const row of targets) {
    if (row.is_active === false || row.stock_status === "out_of_stock") continue;
    const qty = row.stock_quantity ?? row.stock;
    if (row.stock_status === "unlimited" || Number(qty) === -1) return 999;
    if (qty == null || qty === "" || !Number.isSafeInteger(Number(qty)) || Number(qty) < 0) return null;
    total += Number(qty);
  }
  return total;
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

export async function runXingxuanStockSync() {
  if (!SUPABASE_URL || !SUPABASE_KEY || !XINGXUAN_API_KEY || !XINGXUAN_API_SECRET) {
    throw new Error("XINGXUAN_SYNC_MISSING_ENV");
  }
  const catalog = new Map();
  let failed = 0;
  const nowIso = new Date().toISOString();
  let updatedProducts = 0;
  let updatedSkus = 0;

  const [products, skus] = await Promise.all([
    supabaseGet("products", "select=id,stock,metadata&metadata->>supplier=eq.xingxuan"),
    supabaseGet("product_skus", "select=id,product_id,stock,metadata&metadata->>supplier=eq.xingxuan"),
  ]);

  for (const [table, rows] of [["products", products], ["product_skus", skus]]) {
    for (const row of rows) {
      const meta = row.metadata;
      const id = String(meta.supplier_product_id ?? "").trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) { failed++; continue; }
      try {
        if (!catalog.has(id)) {
          const data = await signedGet("/api/v1/upstream/products/" + id);
          const product = data.product ?? data.data?.product ?? data.data ?? data;
          if (data.ok === false || String(product?.id) !== id) throw new Error("INVALID_PRODUCT");
          catalog.set(id, product);
        }
        const stock = xingxuanStock(catalog.get(id), meta.supplier_sku);
        if (stock === null) { failed++; continue; }
        await supabasePatch(table, row.id, {
          stock,
          metadata: {
            ...meta,
            supplier_stock_snapshot: stock,
            supplier_stock_stale: false,
            supplier_stock_sync_status: "synced",
            supplier_stock_last_success_at: nowIso,
          },
        });
        if (table === "products") updatedProducts++;
        else updatedSkus++;
      } catch { failed++; }
    }
  }
  if (failed) throw new Error("XINGXUAN_INCOMPLETE " + failed);

  return { catalogCount: catalog.size, updatedProducts, updatedSkus, syncedAt: nowIso };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("sync-xingxuan-stock-snapshots.mjs")) {
  runXingxuanStockSync()
    .then((summary) => {
      console.log("[xingxuan-sync] OK", JSON.stringify(summary));
    })
    .catch((err) => {
      console.error("[xingxuan-sync] FAILED", err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
