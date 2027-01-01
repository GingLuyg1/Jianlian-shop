#!/usr/bin/env node
/**
 * TigerAcc (老虎网 / 5ee.ee / Dujiao-Next 1.0) Fast Paginated Stock & Cost Sync Worker (GET-only).
 *
 * Fetches the full TigerAcc catalog in ~18 paginated requests (page_size=200) and updates
 * stock / status / supplier_cost_alert for all `product_skus` bound to `supplier = "tigeracc"`.
 * Strictly protects `inactive` and `draft` records — only toggles `active` <-> `sold_out`.
 *
 * Usage:
 *   node scripts/ops/sync-tigeracc-stock-snapshots.mjs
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

const SUPABASE_URL = String(env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/+$/, "");
const SUPABASE_KEY = String(
  env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE || env.SUPABASE_SECRET_KEY || env.SUPABASE_SECRET || ""
).trim();
const BASE_URL = String(env.TIGERACC_API_BASE_URL || "https://5ee.ee").trim().replace(/\/+$/, "");
const API_KEY = String(env.TIGERACC_API_KEY || "").trim();
const API_SECRET = String(env.TIGERACC_API_SECRET || "").trim();

const sbHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function signedGet(pathWithQuery) {
  const pathOnly = pathWithQuery.split("?")[0] || "/";
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const ts = String(Math.floor(Date.now() / 1000));
      const { signature } = signDujiaoNextRequest({
        method: "GET",
        path: pathOnly,
        timestamp: ts,
        rawBody: "",
        apiSecret: API_SECRET,
      });
      const res = await fetch(`${BASE_URL}${pathWithQuery}`, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "Dujiao-Next-Api-Key": API_KEY,
          "Dujiao-Next-Timestamp": ts,
          "Dujiao-Next-Signature": signature,
        },
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(25_000),
      });
      if (res.ok) return await res.json();
      if ((res.status === 429 || res.status >= 500) && attempt < 4) {
        await res.body?.cancel().catch(() => {});
        await sleep(2_000 * attempt);
        continue;
      }
      throw new Error(`TigerAcc GET ${pathWithQuery} HTTP ${res.status}`);
    } catch (err) {
      if (attempt === 4) throw err;
      await sleep(2_000 * attempt);
    }
  }
}

async function fetchFullCatalogSkuMap() {
  const skuMap = new Map();
  let totalReported = 0;
  let pages = 0;
  const pageSize = 200;

  for (let page = 1; page <= 40; page++) {
    const data = await signedGet(`/api/v1/upstream/products?page=${page}&page_size=${pageSize}`);
    const items = Array.isArray(data?.items) ? data.items : [];
    if (page === 1) totalReported = Number(data?.total || 0);
    pages = page;
    for (const it of items) {
      const pid = String(it?.id ?? "");
      if (!pid) continue;
      const inner = new Map();
      for (const s of Array.isArray(it?.skus) ? it.skus : []) {
        const sid = String(s?.id ?? "");
        if (sid) inner.set(sid, s);
      }
      skuMap.set(pid, { product: it, skus: inner });
    }
    if (items.length === 0 || page * pageSize >= totalReported) break;
    await sleep(200);
  }
  return { skuMap, pages, totalReported };
}

async function fetchBoundSkus() {
  const rows = [];
  const pageSize = 500;
  let offset = 0;
  while (true) {
    const url =
      `${SUPABASE_URL}/rest/v1/product_skus` +
      `?metadata->>supplier=eq.tigeracc` +
      `&select=id,product_id,stock,status,metadata` +
      `&order=id.asc&limit=${pageSize}&offset=${offset}`;
    const res = await fetch(url, { headers: sbHeaders });
    if (!res.ok) throw new Error(`Supabase product_skus HTTP ${res.status}`);
    const batch = await res.json();
    if (!Array.isArray(batch) || batch.length === 0) break;
    rows.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }
  return rows;
}

async function main() {
  if (!SUPABASE_URL || !SUPABASE_KEY || !API_KEY || !API_SECRET) {
    throw new Error("Missing SUPABASE or TIGERACC credentials");
  }
  const startedAt = Date.now();
  const { skuMap, pages, totalReported } = await fetchFullCatalogSkuMap();
  if (skuMap.size === 0) throw new Error("TIGERACC_EMPTY_CATALOG");
  const skus = await fetchBoundSkus();
  const syncedAt = new Date().toISOString();

  let updatedSkus = 0;
  let failedSkus = 0;
  let markedSoldOut = 0;
  let restoredActive = 0;
  let priceChanged = 0;
  let priceAlertCount = 0;
  const touchedProductIds = new Set();

  const concurrency = 20;
  for (let i = 0; i < skus.length; i += concurrency) {
    const chunk = skus.slice(i, i + concurrency);
    await Promise.all(
      chunk.map(async (sku) => {
        const meta = sku.metadata && typeof sku.metadata === "object" ? sku.metadata : {};
        const spid = String(meta.supplier_product_id ?? "").trim();
        const ssku = String(meta.supplier_sku ?? "").trim();
        const prodEntry = skuMap.get(spid);
        const upstreamSku = prodEntry ? prodEntry.skus.get(ssku) : null;

        let effectiveStock = 0;
        let syncStatus = "synced";
        let livePrice = NaN;

        if (!prodEntry || !upstreamSku || upstreamSku.is_active === false || prodEntry.product?.is_active === false) {
          if (skuMap.size < 500) return; // fail-closed guard on partial fetch
          syncStatus = "upstream_missing";
          effectiveStock = 0;
        } else {
          const stStr = String(upstreamSku.stock_status ?? "").toLowerCase();
          const rawQty = Number(upstreamSku.stock_quantity ?? 0);
          if (["out_of_stock", "sold_out", "empty", "unavailable"].includes(stStr)) {
            effectiveStock = 0;
          } else if (stStr === "unlimited" || rawQty < 0) {
            effectiveStock = 999;
          } else {
            effectiveStock = Number.isFinite(rawQty) && rawQty > 0 ? Math.floor(rawQty) : 0;
          }
          livePrice = Number(upstreamSku.price_amount ?? prodEntry.product?.price_amount ?? NaN);
        }

        const livePriceValid = Number.isFinite(livePrice) && livePrice > 0;
        const prevCost = Number(meta.supplier_cost ?? NaN);
        const maxCost = Number(meta.supplier_max_unit_cost ?? NaN);
        const costChanged = livePriceValid && Number.isFinite(prevCost) && Math.abs(livePrice - prevCost) >= 0.005;
        const costOverLimit =
          livePriceValid &&
          sku.status !== "inactive" &&
          sku.status !== "draft" &&
          Number.isFinite(maxCost) &&
          maxCost > 0 &&
          livePrice > maxCost + 1e-9;

        if (costChanged) priceChanged++;
        if (costOverLimit) priceAlertCount++;

        const nextStatus =
          sku.status === "inactive" || sku.status === "draft"
            ? sku.status
            : effectiveStock > 0
              ? "active"
              : "sold_out";

        if (sku.status === "active" && nextStatus === "sold_out") markedSoldOut++;
        if (sku.status === "sold_out" && nextStatus === "active") restoredActive++;

        // Skip DB write if stock, status, and price alert state are all unchanged and synced recently
        const unchanged =
          Number(sku.stock) === effectiveStock &&
          sku.status === nextStatus &&
          !costChanged &&
          (costOverLimit ? meta.supplier_cost_alert === "COST_EXCEEDS_MAX_UNIT_COST" : !meta.supplier_cost_alert) &&
          meta.supplier_stock_sync_status === syncStatus;
        if (unchanged) {
          updatedSkus++;
          return;
        }

        const nextMeta = {
          ...meta,
          supplier_stock_snapshot: effectiveStock,
          supplier_stock_stale: false,
          supplier_stock_sync_status: syncStatus,
          supplier_stock_last_success_at: syncedAt,
          ...(livePriceValid ? { supplier_cost_observed_at: syncedAt } : {}),
          ...(costChanged ? { supplier_cost: String(Number(livePrice.toFixed(4))) } : {}),
          supplier_cost_alert: costOverLimit ? "COST_EXCEEDS_MAX_UNIT_COST" : null,
        };

        const patchRes = await fetch(`${SUPABASE_URL}/rest/v1/product_skus?id=eq.${sku.id}`, {
          method: "PATCH",
          headers: sbHeaders,
          body: JSON.stringify({ stock: effectiveStock, status: nextStatus, metadata: nextMeta }),
        });
        if (!patchRes.ok) {
          failedSkus++;
          return;
        }
        updatedSkus++;
        touchedProductIds.add(sku.product_id);
      })
    );
  }

  let updatedProducts = 0;
  const prodIds = Array.from(touchedProductIds);
  for (let i = 0; i < prodIds.length; i += concurrency) {
    const chunk = prodIds.slice(i, i + concurrency);
    await Promise.all(
      chunk.map(async (pid) => {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/product_skus?product_id=eq.${pid}&select=stock,status`, {
          headers: sbHeaders,
        });
        if (!res.ok) return;
        const rows = await res.json();
        const totalStock = (Array.isArray(rows) ? rows : []).reduce((acc, r) => {
          if (r.status === "inactive" || r.status === "draft") return acc;
          return acc + (Number.isFinite(Number(r.stock)) ? Math.max(0, Math.trunc(Number(r.stock))) : 0);
        }, 0);
        const pRes = await fetch(`${SUPABASE_URL}/rest/v1/products?id=eq.${pid}&select=status`, { headers: sbHeaders });
        const pArr = pRes.ok ? await pRes.json().catch(() => []) : [];
        const curStatus = pArr?.[0]?.status;
        const nextProdStatus =
          curStatus === "inactive" || curStatus === "draft"
            ? curStatus
            : totalStock > 0
              ? "active"
              : "sold_out";
        const patch = await fetch(`${SUPABASE_URL}/rest/v1/products?id=eq.${pid}`, {
          method: "PATCH",
          headers: sbHeaders,
          body: JSON.stringify({ stock: totalStock, status: nextProdStatus }),
        });
        if (patch.ok) updatedProducts++;
      })
    );
  }

  if (failedSkus > 0) process.exitCode = 1;
  console.log(
    JSON.stringify(
      {
        ok: failedSkus === 0,
        catalogPages: pages,
        catalogProducts: skuMap.size,
        totalReported,
        totalSkus: skus.length,
        updatedSkus,
        failedSkus,
        updatedProducts,
        markedSoldOut,
        restoredActive,
        priceChanged,
        priceAlertCount,
        syncedAt,
        elapsedMs: Date.now() - startedAt,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("[tigeracc-stock-sync] Fatal:", err?.message || err);
  process.exit(1);
});
