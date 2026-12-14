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
import {
  formatTelegramNotificationMessage,
  normalizeTelegramChatId,
  sendTelegramHtmlMessage,
} from "../../lib/notifications/telegram-core.mjs";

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
const TELEGRAM_BOT_TOKEN = (env.TELEGRAM_BOT_TOKEN || "").trim();
const TELEGRAM_ADMIN_CHAT_ID = normalizeTelegramChatId(env.TELEGRAM_ADMIN_CHAT_ID || "");
const TELEGRAM_API_BASE_URL = (env.TELEGRAM_API_BASE_URL || "").trim();
const TELEGRAM_BOT_RELAY_URL = (env.TELEGRAM_BOT_RELAY_URL || "").trim();
const TELEGRAM_BOT_RELAY_SECRET = (env.TELEGRAM_BOT_RELAY_SECRET || "").trim();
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

async function fetchReadOnlyWithRetry(url, init, { attempts = 3, timeoutMs = 25_000, backoffMs = 2_000 } = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok || res.status < 500 || attempt === attempts) {
        return res;
      }
      await res.body?.cancel().catch(() => {});
      lastError = new Error(`HTTP ${res.status}`);
    } catch (error) {
      lastError = error;
      if (attempt === attempts) throw error;
    }
    await new Promise((r) => setTimeout(r, backoffMs * attempt));
  }
  throw lastError || new Error("READ_RETRY_EXHAUSTED");
}

async function fetchDidipifaAccount() {
  const res = await fetchReadOnlyWithRetry(`${DIDIPIFA_API_BASE_URL}/account`, {
    headers: didiHeaders,
    cache: "no-store",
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
  const res = await fetchReadOnlyWithRetry(`${DIDIPIFA_API_BASE_URL}/goods`, {
    headers: didiHeaders,
    cache: "no-store",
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
      const qty = item.stock ?? item.in_stock ?? item.carmi_count;
      if (qty == null || qty === "" || !Number.isFinite(Number(qty))) continue;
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
    const res = await fetchReadOnlyWithRetry(
      `https://888.kuajing.one/api/open/v1/catalog/mall?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${KUAJINGZY_API_KEY}`, Accept: "application/json" },
        cache: "no-store",
      },
      { attempts: 3, timeoutMs: 25_000, backoffMs: 2_500 }
    );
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

  if (!TELEGRAM_ADMIN_CHAT_ID || (!TELEGRAM_BOT_TOKEN && !TELEGRAM_BOT_RELAY_URL)) {
    return { alerted: false, reason: "TELEGRAM_NOT_CONFIGURED" };
  }

  const html = formatTelegramNotificationMessage({
    type: "admin_alert",
    severity: "warning",
    category: "",
    title: "上游供应商「滴滴批发网」余额不足",
    details: [
      { label: "当前余额", value: `${account.balance.toFixed(2)} ${account.currency}（低于 ${LOW_BALANCE_THRESHOLD} ${account.currency}）` },
    ],
    actionHint: "请及时充值。",
    timestamp: new Date(now),
  });

  const sent = await sendTelegramHtmlMessage({
    botToken: TELEGRAM_BOT_TOKEN,
    chatId: TELEGRAM_ADMIN_CHAT_ID,
    html,
    apiBaseUrl: TELEGRAM_API_BASE_URL,
    relayUrl: TELEGRAM_BOT_RELAY_URL,
    relaySecret: TELEGRAM_BOT_RELAY_SECRET,
  });
  if (!sent.ok) {
    console.error("[didipifa-sync] Telegram alert failed:", sent.error || "unknown");
    return { alerted: false, reason: `TELEGRAM_SEND_FAILED` };
  }
  try {
    fs.writeFileSync(ALERT_STATE_FILE, JSON.stringify({ lastSentAt: now, balance: account.balance }));
  } catch {
    // non-fatal
  }
  return { alerted: true, reason: "SENT_TELEGRAM" };
}

async function main() {
  const startedAt = Date.now();
  const [account, didiGoods, skus] = await Promise.all([
    fetchDidipifaAccount(),
    fetchDidipifaGoods(),
    fetchDidipifaManagedSkus(),
  ]);

  if (!didiGoods.size) throw new Error("DIDIPIFA_EMPTY_CATALOG");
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
  const kuajingzyCatalog = needsBackupCatalog ? await fetchAllKuajingZyCatalog().catch(() => {
    console.warn("[didipifa-sync] Backup catalog unavailable, continuing with primary items");
    return new Map();
  }) : new Map();

  let updated = 0;
  let primaryActive = 0;
  let failoverActiveCount = 0;
  let circuitBreakerCount = 0;
  let soldOutCount = 0;
  let upstreamMissingCount = 0;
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
        if (!didiItem) {
          upstreamMissingCount++;
          // Guard against truncated upstream catalog before marking missing items as 0/sold_out
          if (didiGoods.size < 30) {
            failed++;
            return;
          }
        }
        const primaryStock = didiItem ? didiItem.stock : 0;
        const primaryCost = didiItem?.price ?? toPositiveNumber(meta.primary_supplier_cost ?? meta.supplier_cost);

        let backupStock = 0;
        let backupCost = toPositiveNumber(meta.backup_supplier_cost);
        if (meta.backup_supplier === "kuajingzy" && meta.backup_supplier_product_id && kuajingzyCatalog.size > 0) {
          const kjItem = kuajingzyCatalog.get(String(meta.backup_supplier_product_id));
          if (kjItem) {
            const parsed = readKuajingzyItemStockAndCost(kjItem, meta.backup_supplier_sku, meta.backup_supplier_cost);
            backupStock = parsed.stock;
            backupCost = parsed.cost;
          } else if (kuajingzyCatalog.size < 500 && primaryStock <= 0) {
            // Partial backup catalog: do not overwrite with false sold_out
            failed++;
            return;
          }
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

  if (failed) process.exitCode = 1;
  console.log(
    JSON.stringify(
      {
        OK: failed === 0,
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
        UPSTREAM_MISSING: upstreamMissingCount,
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
