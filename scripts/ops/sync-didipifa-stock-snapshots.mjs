#!/usr/bin/env node
/**
 * Didipifa (滴滴批发网) Catalog Stock Sync, Plan C Primary/Backup Failover
 * with Cost Circuit-Breaker, and Low-Balance Email Alert Worker (GET-only).
 *
 * Usage:
 *   node scripts/ops/sync-didipifa-stock-snapshots.mjs
 */
import fs from "node:fs";
import path from "node:path";

import {
  DEFAULT_DIDIPIFA_LOW_BALANCE_THRESHOLD_CNY,
  evaluatePlanCFailover,
  shouldTriggerLowBalanceAlert,
  toPositiveNumber,
} from "../../lib/providers/didipifa/plan-c-policy.mjs";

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
const DIDIPIFA_API_TOKEN = (env.DIDIPIFA_API_TOKEN || "").trim();
const DIDIPIFA_API_BASE_URL = (env.DIDIPIFA_API_BASE_URL || "https://didipifa.net/api/v1").replace(/\/+$/, "");
const KUAJINGZY_API_KEY = (env.KUAJINGZY_API_KEY || "").trim();
const RESEND_API_KEY = (env.RESEND_API_KEY || "").trim();
const EMAIL_FROM = (env.EMAIL_FROM || "Jianlian Shop <no-reply@jianlian.shop>").trim();
const ALERT_RECIPIENT = (env.SUPPLIER_BALANCE_ALERT_EMAIL || "Gac000189@gmail.com").trim();
const LOW_BALANCE_THRESHOLD =
  Number(env.DIDIPIFA_LOW_BALANCE_THRESHOLD_CNY) || DEFAULT_DIDIPIFA_LOW_BALANCE_THRESHOLD_CNY;
const ALERT_COOLDOWN_MS = 2 * 60 * 60 * 1000; // 2 hours
const ALERT_STATE_FILE = env.DIDIPIFA_ALERT_STATE_FILE || "/tmp/didipifa-balance-alert-state.json";

if (!SUPABASE_URL || !SUPABASE_KEY || !DIDIPIFA_API_TOKEN) {
  console.error("[didipifa-sync] Missing required env vars");
  process.exit(1);
}

const sbHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
};

const didiHeaders = {
  Authorization: `Bearer ${DIDIPIFA_API_TOKEN}`,
  Accept: "application/json",
};

async function fetchDidipifaAccount() {
  const res = await fetch(`${DIDIPIFA_API_BASE_URL}/account`, {
    headers: didiHeaders,
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Didipifa /account HTTP ${res.status}`);
  const json = await res.json();
  const data = json?.data?.account ?? json?.data ?? json ?? {};
  const rawBalance = data.balance ?? data.available_balance ?? data.money ?? 0;
  return {
    balance: Number(rawBalance),
    currency: String(data.currency ?? "CNY").toUpperCase() || "CNY",
    username: String(data.username ?? data.email ?? "滴滴批发网"),
  };
}

async function fetchDidipifaGoods() {
  const res = await fetch(`${DIDIPIFA_API_BASE_URL}/goods`, {
    headers: didiHeaders,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Didipifa /goods HTTP ${res.status}`);
  const json = await res.json();
  const payload = json?.data ?? json;
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.goods)
      ? payload.goods
      : Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.list)
          ? payload.list
          : [];
  const byId = new Map();
  for (const item of list) {
    const id = item?.id ?? item?.goods_id ?? item?.product_id;
    if (id !== undefined && id !== null && id !== "") {
      byId.set(String(id), {
        id: String(id),
        title: String(item.title ?? item.name ?? item.goods_name ?? ""),
        price: toPositiveNumber(item.price ?? item.actual_price ?? item.unit_price),
        stock: Math.max(0, Math.trunc(Number(item.stock ?? item.in_stock ?? item.carmi_count ?? 0) || 0)),
      });
    }
  }
  return byId;
}

async function fetchAllKuajingZyCatalog() {
  if (!KUAJINGZY_API_KEY) return new Map();
  const byId = new Map();
  let cursor = null;
  let pages = 0;
  while (pages < 60) {
    pages++;
    const params = new URLSearchParams({ limit: "200" });
    if (cursor) params.set("cursor", cursor);
    const res = await fetch(`https://888.kuajing.one/api/open/v1/catalog/mall?${params.toString()}`, {
      headers: { Authorization: `Bearer ${KUAJINGZY_API_KEY}`, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`KuajingZY catalog HTTP ${res.status}`);
    const json = await res.json();
    const items = json?.data?.items || [];
    for (const item of items) {
      if (item?.id) byId.set(String(item.id), item);
    }
    const nextCursor = json?.data?.nextCursor ?? null;
    if (!nextCursor || nextCursor === cursor || items.length === 0) break;
    cursor = nextCursor;
    await new Promise((r) => setTimeout(r, 300));
  }
  return byId;
}

function readKuajingzyItemStockAndCost(item, variantId, fallbackCost) {
  if (!item) return { stock: 0, cost: toPositiveNumber(fallbackCost) };
  const topStock = Number.isSafeInteger(item.stock) ? item.stock : 0;
  const purchasable = item.purchasable !== false;
  let variantStock = topStock;
  let cost = toPositiveNumber(item.price ?? item.unitPrice ?? fallbackCost);
  if (Array.isArray(item.variants) && item.variants.length > 0 && variantId) {
    const matched = item.variants.find((v) => String(v.id) === String(variantId));
    if (matched) {
      variantStock = Number.isSafeInteger(matched.stock) ? matched.stock : 0;
      cost = toPositiveNumber(matched.price ?? matched.unitPrice ?? cost);
    } else {
      variantStock = 0;
    }
  }
  return {
    stock: purchasable ? Math.max(0, Math.min(topStock, variantStock)) : 0,
    cost,
  };
}

async function fetchDidipifaManagedSkus() {
  const seen = new Map();
  const queries = [
    "metadata->>supplier=eq.didipifa",
    "metadata->>primary_supplier=eq.didipifa",
  ];
  for (const filter of queries) {
    let offset = 0;
    const pageSize = 500;
    while (true) {
      const url =
        `${SUPABASE_URL}/rest/v1/product_skus` +
        `?${filter}&select=id,product_id,price,stock,status,metadata` +
        `&order=id.asc&limit=${pageSize}&offset=${offset}`;
      const res = await fetch(url, { headers: sbHeaders });
      if (!res.ok) throw new Error(`Supabase product_skus read HTTP ${res.status}`);
      const batch = await res.json();
      if (!Array.isArray(batch) || batch.length === 0) break;
      for (const row of batch) seen.set(row.id, row);
      if (batch.length < pageSize) break;
      offset += pageSize;
    }
  }
  return Array.from(seen.values());
}

async function maybeSendLowBalanceEmail(account) {
  if (!shouldTriggerLowBalanceAlert(account.balance, LOW_BALANCE_THRESHOLD)) {
    return { alerted: false, reason: "BALANCE_OK" };
  }
  const now = Date.now();
  try {
    if (fs.existsSync(ALERT_STATE_FILE)) {
      const prev = JSON.parse(fs.readFileSync(ALERT_STATE_FILE, "utf8"));
      if (prev?.lastSentAt && now - Number(prev.lastSentAt) < ALERT_COOLDOWN_MS) {
        return { alerted: false, reason: "COOLDOWN" };
      }
    }
  } catch {
    // ignore corrupt cooldown state
  }

  if (!RESEND_API_KEY) {
    return { alerted: false, reason: "RESEND_NOT_CONFIGURED" };
  }

  const timeDisplay = new Date(now).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
  const subject = `【Jianlian Shop 余额预警】滴滴批发网余额低于 ¥${LOW_BALANCE_THRESHOLD}（当前 ¥${account.balance.toFixed(2)}）`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #f0e4d7; border-radius: 14px; background: #fffcf8; color: #1f2329;">
      <h2 style="margin: 0 0 12px; font-size: 18px; color: #c2571a;">⚠️ 滴滴批发网账户余额预警</h2>
      <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.6; color: #4e5969;">
        系统巡检检测到 <strong>滴滴批发网（didipifa）</strong> 当前可用余额已低于预警阈值 <strong>¥${LOW_BALANCE_THRESHOLD}</strong>，请及时充值以避免影响自动采购发货。
      </p>
      <div style="background: #ffffff; border: 1px solid #f2e8dc; border-radius: 10px; padding: 14px 16px; font-size: 13px; line-height: 1.8;">
        <div><strong>上游账号：</strong>${account.username}</div>
        <div><strong>当前余额：</strong><span style="color: #d93026; font-weight: 600;">¥${account.balance.toFixed(2)} ${account.currency}</span></div>
        <div><strong>预警阈值：</strong>¥${LOW_BALANCE_THRESHOLD} ${account.currency}</div>
        <div><strong>检测时间：</strong>${timeDisplay} (北京时间)</div>
      </div>
    </div>
  `;
  const text = [
    subject,
    `上游账号：${account.username}`,
    `当前余额：¥${account.balance.toFixed(2)} ${account.currency}`,
    `预警阈值：¥${LOW_BALANCE_THRESHOLD} ${account.currency}`,
    `检测时间：${timeDisplay} (北京时间)`,
    `请及时前往滴滴批发网充值，以免影响自动发货。`,
  ].join("\n");

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: EMAIL_FROM,
      to: [ALERT_RECIPIENT],
      subject,
      html,
      text,
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.error("[didipifa-sync] Resend alert failed:", res.status, errText.slice(0, 200));
    return { alerted: false, reason: `RESEND_HTTP_${res.status}` };
  }
  try {
    fs.writeFileSync(ALERT_STATE_FILE, JSON.stringify({ lastSentAt: now, balance: account.balance }));
  } catch {
    // non-fatal
  }
  return { alerted: true, reason: "SENT" };
}

async function main() {
  const startedAt = Date.now();
  const [account, didiGoods, skus] = await Promise.all([
    fetchDidipifaAccount(),
    fetchDidipifaGoods(),
    fetchDidipifaManagedSkus(),
  ]);

  const balanceAlert = await maybeSendLowBalanceEmail(account);
  const syncedAt = new Date().toISOString();

  // Only fetch KuajingZY catalog if any Didipifa SKU is currently out of stock and has a kuajingzy backup
  const needsBackupCatalog = skus.some((sku) => {
    const meta = sku.metadata || {};
    const primaryId = String(meta.primary_supplier_product_id ?? meta.supplier_product_id ?? "");
    const didiItem = didiGoods.get(primaryId);
    const didiStock = didiItem ? didiItem.stock : 0;
    return didiStock <= 0 && meta.backup_supplier === "kuajingzy" && Boolean(meta.backup_supplier_product_id);
  });
  const kuajingzyCatalog = needsBackupCatalog ? await fetchAllKuajingZyCatalog() : new Map();

  let updated = 0;
  let primaryActive = 0;
  let failoverActiveCount = 0;
  let circuitBreakerCount = 0;
  let soldOutCount = 0;
  let failed = 0;

  const touchedProductIds = new Set();
  const concurrency = 15;

  for (let i = 0; i < skus.length; i += concurrency) {
    const chunk = skus.slice(i, i + concurrency);
    await Promise.all(
      chunk.map(async (sku) => {
        const meta = sku.metadata || {};
        // Never hijack a SKU that was explicitly switched back to local inventory / manual fulfillment
        if (meta.fulfillment_source !== "supplier") return;
        const primaryId = String(meta.primary_supplier_product_id ?? meta.supplier_product_id ?? "").trim();
        if (!primaryId) return;
        const didiItem = didiGoods.get(primaryId);
        const primaryStock = didiItem ? didiItem.stock : 0;
        const primaryCost = didiItem?.price ?? toPositiveNumber(meta.primary_supplier_cost ?? meta.supplier_cost);

        let backupStock = 0;
        let backupCost = toPositiveNumber(meta.backup_supplier_cost);
        if (meta.backup_supplier === "kuajingzy" && meta.backup_supplier_product_id && kuajingzyCatalog.size > 0) {
          const kjItem = kuajingzyCatalog.get(String(meta.backup_supplier_product_id));
          const parsed = readKuajingzyItemStockAndCost(kjItem, meta.backup_supplier_sku, meta.backup_supplier_cost);
          backupStock = parsed.stock;
          backupCost = parsed.cost;
        }

        const decision = evaluatePlanCFailover({
          salePrice: sku.price,
          currentStatus: sku.status,
          primaryGoodsId: primaryId,
          primaryStock,
          primaryCost,
          backupSupplier: meta.backup_supplier || null,
          backupProductId: meta.backup_supplier_product_id || null,
          backupSku: meta.backup_supplier_sku || null,
          backupStock,
          backupCost,
        });

        if (decision.mode === "primary") primaryActive++;
        else if (decision.mode === "backup_failover") failoverActiveCount++;
        else {
          soldOutCount++;
          if (decision.circuitBreakerTripped) circuitBreakerCount++;
        }

        const nextMeta = {
          ...meta,
          fulfillment_source: "supplier",
          supplier: decision.activeSupplier,
          supplier_product_id: decision.activeProductId,
          supplier_sku: decision.activeSku,
          supplier_cost: decision.activeCost ?? meta.supplier_cost ?? null,
          supplier_max_unit_cost: decision.activeMaxUnitCost ?? meta.supplier_max_unit_cost ?? null,
          supplier_currency: "CNY",
          supplier_cost_currency: "CNY",
          supplier_auto_purchase_enabled: true,
          supplier_binding_status: "configured",
          supplier_stock_snapshot: decision.effectiveStock,
          supplier_stock_stale: !didiItem && !decision.failoverActive,
          supplier_stock_sync_status: didiItem ? "synced" : "not_found",
          supplier_stock_last_success_at: syncedAt,
          primary_supplier: "didipifa",
          primary_supplier_product_id: primaryId,
          primary_supplier_cost: primaryCost !== null ? String(primaryCost) : (meta.primary_supplier_cost ?? null),
          failover_policy: "plan_c_cost_circuit_breaker",
          failover_active: decision.failoverActive,
          failover_reason: decision.reason,
          backup_circuit_breaker_tripped: decision.circuitBreakerTripped,
          ...(decision.failoverActive && decision.activeSupplier === "kuajingzy"
            ? { supplier_min_unit_profit: "0.01", supplier_min_margin_bps: 0 }
            : {}),
          ...(backupCost !== null ? { backup_supplier_cost: String(backupCost) } : {}),
        };

        const patchRes = await fetch(`${SUPABASE_URL}/rest/v1/product_skus?id=eq.${sku.id}`, {
          method: "PATCH",
          headers: sbHeaders,
          body: JSON.stringify({
            stock: decision.effectiveStock,
            status: decision.nextStatus,
            metadata: nextMeta,
          }),
        });
        if (!patchRes.ok) {
          failed++;
        } else {
          updated++;
          touchedProductIds.add(sku.product_id);
        }
      })
    );
  }

  // Refresh parent products.stock & status by summing ALL non-inactive SKUs
  const prodIds = Array.from(touchedProductIds);
  let prodUpdated = 0;
  for (let i = 0; i < prodIds.length; i += concurrency) {
    const chunk = prodIds.slice(i, i + concurrency);
    await Promise.all(
      chunk.map(async (productId) => {
        const [pRes, sRes] = await Promise.all([
          fetch(`${SUPABASE_URL}/rest/v1/products?id=eq.${productId}&select=id,status,metadata`, { headers: sbHeaders }),
          fetch(`${SUPABASE_URL}/rest/v1/product_skus?product_id=eq.${productId}&select=id,stock,status,metadata`, { headers: sbHeaders }),
        ]);
        if (!pRes.ok || !sRes.ok) return;
        const [prod] = await pRes.json();
        const prodSkus = await sRes.json();
        if (!prod || !Array.isArray(prodSkus)) return;

        let totalStock = 0;
        let hasActiveSku = false;
        let hasNonInactiveSku = false;
        for (const s of prodSkus) {
          if (s.status === "inactive" || s.status === "draft") continue;
          hasNonInactiveSku = true;
          const st = Number.isFinite(Number(s.stock)) ? Math.max(0, Math.trunc(Number(s.stock))) : 0;
          totalStock += st;
          if (s.status === "active" && st > 0) hasActiveSku = true;
        }

        const nextProdStatus =
          prod.status === "inactive" || prod.status === "draft"
            ? prod.status
            : hasNonInactiveSku
              ? hasActiveSku
                ? "active"
                : "sold_out"
              : prod.status;

        const body = { stock: totalStock, status: nextProdStatus };
        if (prodSkus.length === 1 && prodSkus[0]?.metadata) {
          body.metadata = {
            ...(prod.metadata || {}),
            supplier: prodSkus[0].metadata.supplier,
            supplier_product_id: prodSkus[0].metadata.supplier_product_id,
            supplier_cost: prodSkus[0].metadata.supplier_cost,
            supplier_max_unit_cost: prodSkus[0].metadata.supplier_max_unit_cost,
            supplier_stock_snapshot: prodSkus[0].metadata.supplier_stock_snapshot,
            supplier_stock_last_success_at: syncedAt,
            failover_active: prodSkus[0].metadata.failover_active,
            backup_circuit_breaker_tripped: prodSkus[0].metadata.backup_circuit_breaker_tripped,
          };
        }

        const res = await fetch(`${SUPABASE_URL}/rest/v1/products?id=eq.${productId}`, {
          method: "PATCH",
          headers: sbHeaders,
          body: JSON.stringify(body),
        });
        if (res.ok) prodUpdated++;
      })
    );
  }

  console.log(
    JSON.stringify(
      {
        OK: true,
        ACCOUNT_BALANCE_CNY: account.balance,
        LOW_BALANCE_THRESHOLD_CNY: LOW_BALANCE_THRESHOLD,
        BALANCE_ALERT: balanceAlert,
        DIDIPIFA_GOODS: didiGoods.size,
        SKUS_TOTAL: skus.length,
        SKUS_UPDATED: updated,
        SKUS_FAILED: failed,
        PRIMARY_ACTIVE: primaryActive,
        FAILOVER_ACTIVE: failoverActiveCount,
        CIRCUIT_BREAKER_SOLD_OUT: circuitBreakerCount,
        SOLD_OUT_TOTAL: soldOutCount,
        PRODUCTS_UPDATED: prodUpdated,
        SYNCED_AT: syncedAt,
        ELAPSED_MS: Date.now() - startedAt,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("[didipifa-sync] Fatal:", err?.message || err);
  process.exit(1);
});
