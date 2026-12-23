#!/usr/bin/env node
/**
 * SIMCardHome Daily Stock Monitor -> Telegram Admin Bot (Read-only by default).
 *
 * Reads Jianlian Shop products where metadata->>'supplier_source' = 'simcardhome',
 * queries SIMCardHome's public catalog endpoint in gentle batches (GET-only, stock only,
 * no price scanning), classifies critical (< 3), low (3..10), and restocked items,
 * and sends a concise HTML summary to the configured Telegram admin bot.
 *
 * Usage:
 *   node scripts/ops/monitor-simcardhome-stock.mjs
 *   node scripts/ops/monitor-simcardhome-stock.mjs --scope=low-stock --low-stock-threshold=10
 *   node scripts/ops/monitor-simcardhome-stock.mjs --dry-run
 *   node scripts/ops/monitor-simcardhome-stock.mjs --notify-only-on-alert
 *   node scripts/ops/monitor-simcardhome-stock.mjs --apply-stock   # opt-in DB stock sync
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  escapeTelegramHtml,
  resolveTelegramNotificationConfig,
  sendTelegramHtmlMessage,
  truncateTelegramText,
} from "../../lib/notifications/telegram-core.mjs";

const SIMCARDHOME_API_BASE = "https://store.simcardhome.com/ajax-search-goods";
const DEFAULT_CRITICAL_THRESHOLD = 3;
const DEFAULT_LOW_STOCK_THRESHOLD = 10;
const DEFAULT_BATCH_SIZE = 40;
const DEFAULT_BATCH_DELAY_MS = 600;
const DEFAULT_FETCH_TIMEOUT_MS = 10_000;
const MAX_DISPLAY_PER_SECTION = 25;

const TELEGRAM_SETTING_KEYS = [
  "site_name",
  "telegram_notifications_enabled",
  "telegram_chat_id",
  "telegram_low_stock_threshold",
  "telegram_notify_low_stock",
  "telegram_notify_admin_alerts",
];

/**
 * @param {string} filePath
 * @returns {Record<string, string>}
 */
export function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  /** @type {Record<string, string>} */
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

/**
 * @param {string[]} argv
 */
export function parseCliArgs(argv) {
  let scope = "all"; // "all" | "low-stock"
  let criticalThreshold = DEFAULT_CRITICAL_THRESHOLD;
  let lowStockThreshold = DEFAULT_LOW_STOCK_THRESHOLD;
  let batchSize = DEFAULT_BATCH_SIZE;
  let batchDelayMs = DEFAULT_BATCH_DELAY_MS;
  let dryRun = false;
  let applyStock = false;
  let notifyOnlyOnAlert = false;

  for (const arg of argv) {
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--apply-stock") {
      applyStock = true;
    } else if (arg === "--notify-only-on-alert") {
      notifyOnlyOnAlert = true;
    } else if (arg.startsWith("--scope=")) {
      const val = arg.slice("--scope=".length).trim().toLowerCase();
      if (val === "all" || val === "low-stock") {
        scope = val;
      } else {
        throw new Error(`Unsupported --scope value: ${val} (expected "all" or "low-stock")`);
      }
    } else if (arg.startsWith("--critical-threshold=")) {
      const n = Number(arg.slice("--critical-threshold=".length));
      if (Number.isInteger(n) && n >= 1 && n <= 100) criticalThreshold = n;
    } else if (arg.startsWith("--low-stock-threshold=")) {
      const n = Number(arg.slice("--low-stock-threshold=".length));
      if (Number.isInteger(n) && n >= 1 && n <= 500) lowStockThreshold = n;
    } else if (arg.startsWith("--batch-size=")) {
      const n = Number(arg.slice("--batch-size=".length));
      if (Number.isInteger(n) && n >= 1 && n <= 80) batchSize = n;
    } else if (arg.startsWith("--batch-delay-ms=")) {
      const n = Number(arg.slice("--batch-delay-ms=".length));
      if (Number.isInteger(n) && n >= 0 && n <= 10_000) batchDelayMs = n;
    }
  }

  if (lowStockThreshold < criticalThreshold) {
    lowStockThreshold = criticalThreshold;
  }

  return {
    scope,
    criticalThreshold,
    lowStockThreshold,
    batchSize,
    batchDelayMs,
    dryRun,
    applyStock,
    notifyOnlyOnAlert,
  };
}

/**
 * Selects which local products should be scanned based on scope.
 * @param {Array<{
 *   id: string,
 *   slug: string,
 *   name: string,
 *   stock: number,
 *   status: string,
 *   has_skus?: boolean,
 *   metadata?: Record<string, unknown> | null
 * }>} products
 * @param {{ scope: "all" | "low-stock", lowStockThreshold: number }} options
 */
export function selectProductsForScan(products, options) {
  const valid = products.filter((p) => {
    const meta = p.metadata && typeof p.metadata === "object" ? p.metadata : {};
    if (meta.merged_into_product_id) return false;
    const supplierId = Number(meta.supplier_product_id);
    return meta.supplier_source === "simcardhome" && Number.isInteger(supplierId) && supplierId > 0;
  });

  if (options.scope === "low-stock") {
    return valid.filter((p) => {
      const localStock = Number(p.stock ?? 0);
      return localStock <= options.lowStockThreshold || p.status !== "active";
    });
  }

  return valid;
}

/**
 * Extracts a positive integer supplier_product_id from metadata, or null if absent.
 * @param {Record<string, unknown> | null | undefined} meta
 */
function parseSupplierProductId(meta) {
  if (!meta || typeof meta !== "object") return null;
  const n = Number(meta.supplier_product_id);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Collects all unique upstream SIMCardHome IDs from scanned products and their active/sold_out SKUs.
 * @param {Array<{ id: string, metadata?: Record<string, unknown> | null }>} scannedProducts
 * @param {Map<string, Array<{ status?: string, metadata?: Record<string, unknown> | null }>>} [skusByProductId]
 */
export function collectSupplierIdsFromProductsAndSkus(scannedProducts, skusByProductId = new Map()) {
  /** @type {Set<number>} */
  const ids = new Set();
  for (const product of scannedProducts) {
    const pid = parseSupplierProductId(product.metadata);
    if (pid) ids.add(pid);
    const skus = skusByProductId.get(product.id) ?? [];
    for (const sku of skus) {
      if (sku.status === "inactive" || sku.status === "draft") continue;
      const sid = parseSupplierProductId(sku.metadata);
      if (sid) ids.add(sid);
    }
  }
  return Array.from(ids).sort((a, b) => a - b);
}

/**
 * Resolves online stock status while strictly protecting manual inactive/draft overrides.
 * @param {string} currentStatus
 * @param {number} nextStock
 */
export function resolveSimcardhomeOnlineStatus(currentStatus, nextStock) {
  if (currentStatus === "inactive" || currentStatus === "draft") {
    return currentStatus;
  }
  return nextStock > 0 ? "active" : "sold_out";
}

/**
 * Fetches upstream stock map for unique SIMCardHome product IDs in gentle batches.
 * Fail-closed: throws if any batch fails HTTP/JSON parsing.
 *
 * @param {number[]} supplierIds
 * @param {{
 *   batchSize?: number,
 *   batchDelayMs?: number,
 *   timeoutMs?: number,
 *   fetchImpl?: typeof fetch,
 *   sleepImpl?: (ms: number) => Promise<void>,
 *   apiBase?: string,
 * }} [options]
 * @returns {Promise<{ byId: Map<number, { id: number, inStock: number | null, hasSpecs: boolean, name: string }>, batches: number }>}
 */
export async function fetchSimcardhomeStocks(supplierIds, options = {}) {
  const uniqueIds = Array.from(
    new Set(supplierIds.filter((id) => Number.isInteger(id) && id > 0))
  ).sort((a, b) => a - b);

  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const batchDelayMs = options.batchDelayMs ?? DEFAULT_BATCH_DELAY_MS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const sleepImpl = options.sleepImpl ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const apiBase = options.apiBase ?? SIMCARDHOME_API_BASE;

  /** @type {Map<number, { id: number, inStock: number | null, hasSpecs: boolean, name: string }>} */
  const byId = new Map();
  let batches = 0;

  for (let i = 0; i < uniqueIds.length; i += batchSize) {
    const chunk = uniqueIds.slice(i, i + batchSize);
    batches += 1;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = `${apiBase}?ids=${chunk.join(",")}`;
      const res = await fetchImpl(url, {
        method: "GET",
        headers: {
          Accept: "application/json, text/plain, */*",
          "User-Agent": "Mozilla/5.0 (compatible; JianlianStockMonitor/1.0)",
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`SIMCardHome HTTP ${res.status} (batch ${batches}/${Math.ceil(uniqueIds.length / batchSize)})`);
      }

      const rawText = await res.text();
      let payload;
      try {
        payload = JSON.parse(rawText);
      } catch {
        throw new Error(`SIMCardHome returned non-JSON response (batch ${batches})`);
      }

      if (!payload || !Array.isArray(payload.data)) {
        throw new Error(`SIMCardHome payload missing data[] array (batch ${batches})`);
      }

      for (const row of payload.data) {
        const id = Number(row?.id);
        if (!Number.isInteger(id) || id <= 0) continue;
        const parsedStock =
          row?.in_stock === null || row?.in_stock === undefined || row?.in_stock === ""
            ? null
            : Number(row.in_stock);
        byId.set(id, {
          id,
          inStock: Number.isFinite(parsedStock) ? parsedStock : null,
          hasSpecs: Boolean(row?.has_specs),
          name: String(row?.gd_name ?? ""),
        });
      }
    } finally {
      clearTimeout(timer);
    }

    if (i + batchSize < uniqueIds.length && batchDelayMs > 0) {
      await sleepImpl(batchDelayMs);
    }
  }

  return { byId, batches };
}

/**
 * Classifies scanned products into critical (< criticalThreshold), low (critical..lowStock),
 * restocked (local inactive/0 -> upstream >= criticalThreshold), missing upstream, and healthy.
 * Note: upstream in_stock === -1 means unlimited/ample stock on SIMCardHome.
 *
 * @param {Array<{
 *   id: string,
 *   slug: string,
 *   name: string,
 *   stock: number,
 *   status: string,
 *   has_skus?: boolean,
 *   metadata?: Record<string, unknown> | null
 * }>} scannedProducts
 * @param {Map<number, { id: number, inStock: number | null, hasSpecs: boolean, name: string }>} upstreamById
 * @param {{ criticalThreshold: number, lowStockThreshold: number }} thresholds
 */
export function evaluateStockScan(scannedProducts, upstreamById, thresholds, skusByProductId = new Map()) {
  const critical = [];
  const low = [];
  const restocked = [];
  const missing = [];
  let healthyCount = 0;
  /** @type {Set<number>} */
  const seenUpstreamIds = new Set();

  const evaluateEntry = ({
    productId,
    slug,
    name,
    supplierId,
    supplierUrl,
    localStock,
    isLocalActive,
    hasSpecs,
  }) => {
    seenUpstreamIds.add(supplierId);
    const upstream = upstreamById.get(supplierId);

    if (!upstream) {
      if (isLocalActive) {
        missing.push({
          productId,
          slug,
          name,
          supplierId,
          supplierUrl,
          localStock,
          upstreamStock: null,
        });
      }
      return;
    }

    const rawStock = upstream.inStock;
    // -1 denotes unlimited/in-stock on SIMCardHome
    const isUnlimited = rawStock === -1;
    const effectiveStock = isUnlimited ? 999 : rawStock === null ? 0 : Math.max(0, rawStock);

    if (effectiveStock < thresholds.criticalThreshold) {
      if (isLocalActive) {
        critical.push({
          productId,
          slug,
          name,
          supplierId,
          supplierUrl,
          localStock,
          upstreamStock: effectiveStock,
          hasSpecs: Boolean(hasSpecs || upstream.hasSpecs),
        });
      }
      return;
    }

    if (!isLocalActive && effectiveStock >= thresholds.criticalThreshold) {
      restocked.push({
        productId,
        slug,
        name,
        supplierId,
        supplierUrl,
        localStock,
        upstreamStock: isUnlimited ? "充足" : effectiveStock,
        hasSpecs: Boolean(hasSpecs || upstream.hasSpecs),
      });
      return;
    }

    if (!isUnlimited && effectiveStock <= thresholds.lowStockThreshold) {
      low.push({
        productId,
        slug,
        name,
        supplierId,
        supplierUrl,
        localStock,
        upstreamStock: effectiveStock,
        hasSpecs: Boolean(hasSpecs || upstream.hasSpecs),
      });
      return;
    }

    healthyCount += 1;
  };

  for (const product of scannedProducts) {
    const meta = product.metadata && typeof product.metadata === "object" ? product.metadata : {};
    const allProductSkus = skusByProductId.get(product.id) ?? [];
    const activeOrSoldOutSkus = allProductSkus.filter(
      (s) => s.status !== "inactive" && s.status !== "draft"
    );
    const productSkus = activeOrSoldOutSkus.filter(
      (s) => parseSupplierProductId(s.metadata) !== null
    );

    if (product.has_skus && productSkus.length > 0) {
      for (const sku of productSkus) {
        const skuMeta = sku.metadata && typeof sku.metadata === "object" ? sku.metadata : {};
        const supplierId = Number(skuMeta.supplier_product_id);
        const skuStock = Number(sku.stock ?? 0);
        const isSkuActive = product.status === "active" && sku.status === "active" && skuStock > 0;
        const supplierUrl =
          typeof skuMeta.supplier_url === "string" && skuMeta.supplier_url.startsWith("https://")
            ? skuMeta.supplier_url
            : `https://store.simcardhome.com/buy/${supplierId}`;
        const label = sku.sku_title ? `${product.name} · ${sku.sku_title}` : product.name;
        evaluateEntry({
          productId: product.id,
          slug: product.slug,
          name: label,
          supplierId,
          supplierUrl,
          localStock: skuStock,
          isLocalActive: isSkuActive,
          hasSpecs: false,
        });
      }
      continue;
    }

    const supplierId = Number(meta.supplier_product_id);
    const localStock = Number(product.stock ?? 0);
    const isLocalActive = product.status === "active" && localStock > 0;
    const supplierUrl =
      typeof meta.supplier_url === "string" && meta.supplier_url.startsWith("https://")
        ? meta.supplier_url
        : `https://store.simcardhome.com/buy/${supplierId}`;

    evaluateEntry({
      productId: product.id,
      slug: product.slug,
      name: product.name,
      supplierId,
      supplierUrl,
      localStock,
      isLocalActive,
      hasSpecs: Boolean(product.has_skus) && allProductSkus.length !== 1,
    });
  }

  critical.sort((a, b) => a.upstreamStock - b.upstreamStock || a.supplierId - b.supplierId);
  low.sort((a, b) => a.upstreamStock - b.upstreamStock || a.supplierId - b.supplierId);
  restocked.sort((a, b) => a.supplierId - b.supplierId);
  missing.sort((a, b) => a.supplierId - b.supplierId);

  const hasAlerts = critical.length > 0 || low.length > 0 || missing.length > 0 || restocked.length > 0;

  return {
    scannedProductsCount: scannedProducts.length,
    uniqueUpstreamIdsCount: seenUpstreamIds.size,
    healthyCount,
    critical,
    low,
    restocked,
    missing,
    hasAlerts,
  };
}

/**
 * Formats Shanghai local timestamp (YYYY-MM-DD HH:mm).
 * @param {Date} [date]
 */
export function formatShanghaiTime(date = new Date()) {
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
      .format(date)
      .replace(/\//g, "-");
  } catch {
    return date.toISOString().slice(0, 16).replace("T", " ");
  }
}

/**
 * Builds concise Telegram HTML report (safely escaped & bounded under 3900 chars).
 *
 * @param {{
 *   siteName: string,
 *   scope: "all" | "low-stock",
 *   criticalThreshold: number,
 *   lowStockThreshold: number,
 *   evaluation: ReturnType<typeof evaluateStockScan>,
 *   appliedStockCount?: number,
 *   appliedSkuCount?: number,
 *   applyStock?: boolean,
 *   now?: Date,
 * }} params
 */
export function formatSimcardhomeStockReportHtml(params) {
  const {
    siteName,
    scope,
    criticalThreshold,
    lowStockThreshold,
    evaluation,
    appliedStockCount = 0,
    appliedSkuCount = 0,
    applyStock = false,
    now,
  } = params;
  const scopeLabel = scope === "low-stock" ? `低库存商品（≤${lowStockThreshold}件）` : "全部 SIM卡之家商品";
  const timeStr = formatShanghaiTime(now);
  let syncSummaryLine;
  if (appliedStockCount > 0 && appliedSkuCount > 0) {
    syncSummaryLine = `🛠 已按 <code>--apply-stock</code> 自动同步 <b>${appliedStockCount}</b> 条商品、<b>${appliedSkuCount}</b> 条规格本地库存（未自动改价）。`;
  } else if (appliedStockCount > 0) {
    syncSummaryLine = `🛠 已按 <code>--apply-stock</code> 自动同步 <b>${appliedStockCount}</b> 条本地库存（未自动改价）。`;
  } else if (appliedSkuCount > 0) {
    syncSummaryLine = `🛠 已按 <code>--apply-stock</code> 自动同步 <b>${appliedSkuCount}</b> 条规格本地库存（未自动改价）。`;
  } else if (applyStock) {
    syncSummaryLine = "🛠 已按 <code>--apply-stock</code> 完成巡检，本次无需变更本地库存（未自动改价）。";
  } else {
    syncSummaryLine = "ℹ️ 本次为<b>只读巡检</b>（未自动修改数据库库存与价格）。";
  }

  const lines = [];
  const headerIcon = evaluation.critical.length > 0 || evaluation.missing.length > 0 ? "🚨" : evaluation.low.length > 0 ? "⚠️" : "✅";
  lines.push(`${headerIcon} <b>${escapeTelegramHtml(siteName)} · SIM卡之家库存巡检</b>`);
  lines.push(`时间：<code>${escapeTelegramHtml(timeStr)}</code>（北京时间）`);
  lines.push(
    `范围：${escapeTelegramHtml(scopeLabel)}｜已扫 <b>${evaluation.scannedProductsCount}</b> 条商品（<b>${evaluation.uniqueUpstreamIdsCount}</b> 个原站链接）`
  );

  if (!evaluation.hasAlerts) {
    lines.push("");
    lines.push(`全部在售商品上游库存均大于 ${lowStockThreshold} 件，暂无缺货或低库存预警。`);
    if (appliedStockCount > 0 || appliedSkuCount > 0) {
      lines.push("");
      lines.push(syncSummaryLine);
    }
    return lines.join("\n");
  }

  if (evaluation.critical.length > 0) {
    lines.push("");
    lines.push(`🔴 <b>需下架 / 库存不足（&lt; ${criticalThreshold} 件，共 ${evaluation.critical.length} 条）</b>`);
    for (const item of evaluation.critical.slice(0, MAX_DISPLAY_PER_SECTION)) {
      const name = escapeTelegramHtml(truncateTelegramText(item.name, 42));
      const specNote = item.hasSpecs ? " [多规格总库存]" : "";
      lines.push(
        `• <a href="${escapeTelegramHtml(item.supplierUrl)}">#${item.supplierId}</a> ${name}${specNote} — 原站剩 <b>${item.upstreamStock}</b> 件`
      );
    }
    if (evaluation.critical.length > MAX_DISPLAY_PER_SECTION) {
      lines.push(`… 其余 ${evaluation.critical.length - MAX_DISPLAY_PER_SECTION} 条请查看脚本日志`);
    }
  }

  if (evaluation.missing.length > 0) {
    lines.push("");
    lines.push(`⛔ <b>原站未返回 / 可能已下架（共 ${evaluation.missing.length} 条）</b>`);
    for (const item of evaluation.missing.slice(0, MAX_DISPLAY_PER_SECTION)) {
      const name = escapeTelegramHtml(truncateTelegramText(item.name, 42));
      lines.push(`• <a href="${escapeTelegramHtml(item.supplierUrl)}">#${item.supplierId}</a> ${name}`);
    }
    if (evaluation.missing.length > MAX_DISPLAY_PER_SECTION) {
      lines.push(`… 其余 ${evaluation.missing.length - MAX_DISPLAY_PER_SECTION} 条请查看脚本日志`);
    }
  }

  if (evaluation.low.length > 0) {
    lines.push("");
    lines.push(`🟡 <b>低库存预警（${criticalThreshold}~${lowStockThreshold} 件，共 ${evaluation.low.length} 条）</b>`);
    for (const item of evaluation.low.slice(0, MAX_DISPLAY_PER_SECTION)) {
      const name = escapeTelegramHtml(truncateTelegramText(item.name, 42));
      lines.push(
        `• <a href="${escapeTelegramHtml(item.supplierUrl)}">#${item.supplierId}</a> ${name} — 原站剩 <b>${item.upstreamStock}</b> 件`
      );
    }
    if (evaluation.low.length > MAX_DISPLAY_PER_SECTION) {
      lines.push(`… 其余 ${evaluation.low.length - MAX_DISPLAY_PER_SECTION} 条请查看脚本日志`);
    }
  }

  if (evaluation.restocked.length > 0) {
    lines.push("");
    lines.push(`🟢 <b>上游已补货（可恢复上架，共 ${evaluation.restocked.length} 条）</b>`);
    for (const item of evaluation.restocked.slice(0, 12)) {
      const name = escapeTelegramHtml(truncateTelegramText(item.name, 42));
      lines.push(
        `• <a href="${escapeTelegramHtml(item.supplierUrl)}">#${item.supplierId}</a> ${name} — 原站现剩 <b>${escapeTelegramHtml(String(item.upstreamStock))}</b> 件`
      );
    }
    if (evaluation.restocked.length > 12) {
      lines.push(`… 其余 ${evaluation.restocked.length - 12} 条请查看脚本日志`);
    }
  }

  lines.push("");
  lines.push(syncSummaryLine);

  let html = lines.join("\n");
  if (html.length > 3850) {
    html = `${html.slice(0, 3800)}\n…（内容较长已截断，完整明细请查看服务器日志）`;
  }
  return html;
}

/**
 * Formats a fail-closed error alert for Telegram when upstream fetch fails.
 */
export function formatSimcardhomeErrorHtml({ siteName, errorMessage, now }) {
  const lines = [
    `❌ <b>${escapeTelegramHtml(siteName)} · SIM卡之家库存巡检异常</b>`,
    `时间：<code>${escapeTelegramHtml(formatShanghaiTime(now))}</code>（北京时间）`,
    `原因：<code>${escapeTelegramHtml(truncateTelegramText(errorMessage, 240))}</code>`,
    "处理：已按 fail-closed 停止，未改动任何商品库存；如持续出现请检查上游是否改版或开启验证。",
  ];
  return lines.join("\n");
}

function unwrapSettingValue(raw) {
  if (raw && typeof raw === "object" && "value" in raw) {
    return raw.value;
  }
  return raw;
}

async function fetchLocalSimcardhomeProducts(supabaseUrl, sbHeaders) {
  const rows = [];
  const pageSize = 500;
  let offset = 0;

  while (true) {
    const url =
      `${supabaseUrl}/rest/v1/products` +
      `?metadata->>supplier_source=eq.simcardhome` +
      `&select=id,slug,name,stock,status,has_skus,metadata` +
      `&order=slug.asc&limit=${pageSize}&offset=${offset}`;
    const res = await fetch(url, { headers: sbHeaders });
    if (!res.ok) {
      throw new Error(`Supabase products read HTTP ${res.status}`);
    }
    const batch = await res.json();
    if (!Array.isArray(batch) || batch.length === 0) break;
    rows.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }
  return rows;
}

async function fetchTelegramSettings(supabaseUrl, sbHeaders) {
  const keysList = TELEGRAM_SETTING_KEYS.map((k) => `"${k}"`).join(",");
  const url = `${supabaseUrl}/rest/v1/site_settings?setting_key=in.(${encodeURIComponent(keysList)})&select=setting_key,setting_value`;
  const settingsMap = {};
  try {
    const res = await fetch(url, { headers: sbHeaders });
    if (!res.ok) return settingsMap;
    const rows = await res.json();
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (typeof row?.setting_key === "string") {
          settingsMap[row.setting_key] = unwrapSettingValue(row.setting_value);
        }
      }
    }
  } catch {
    // Fallback to env config
  }
  return settingsMap;
}

async function fetchLocalSimcardhomeSkus(supabaseUrl, sbHeaders, productIds) {
  /** @type {Map<string, Array<{ id: string, product_id: string, sku_code: string, sku_title: string, stock: number, status: string, metadata?: Record<string, unknown> | null }>>} */
  const byProductId = new Map();
  if (!Array.isArray(productIds) || productIds.length === 0) return byProductId;

  const chunkSize = 80;
  for (let i = 0; i < productIds.length; i += chunkSize) {
    const chunk = productIds.slice(i, i + chunkSize);
    const inList = chunk.map((id) => `"${id}"`).join(",");
    const url =
      `${supabaseUrl}/rest/v1/product_skus` +
      `?product_id=in.(${encodeURIComponent(inList)})` +
      `&select=id,product_id,sku_code,sku_title,stock,status,metadata` +
      `&order=sort_order.asc,id.asc&limit=1000`;
    const res = await fetch(url, { headers: sbHeaders });
    if (!res.ok) {
      throw new Error(`Supabase product_skus read HTTP ${res.status}`);
    }
    const rows = await res.json();
    if (!Array.isArray(rows)) continue;
    for (const sku of rows) {
      const list = byProductId.get(sku.product_id) ?? [];
      list.push(sku);
      byProductId.set(sku.product_id, list);
    }
  }
  return byProductId;
}

/**
 * Computes per-SKU and parent-product stock/status patches for `--apply-stock`.
 * Pure helper so multi-SKU rollup and inactive/draft protection are unit-tested.
 */
export function computeSimcardhomeStockSyncPlan(
  scannedProducts,
  upstreamById,
  criticalThreshold,
  skusByProductId = new Map(),
  syncedAt = new Date().toISOString()
) {
  const skuUpdates = [];
  const productUpdates = [];

  for (const product of scannedProducts) {
    // Strictly protect manually taken-offline (inactive/draft) products (both multi-SKU and single/no-SKU)
    // so automated stock sync never mutates their SKUs or parent stock/status.
    if (product.status === "inactive" || product.status === "draft") continue;

    const meta = product.metadata && typeof product.metadata === "object" ? product.metadata : {};
    const allProductSkus = skusByProductId.get(product.id) ?? [];
    const productSkus = allProductSkus.filter(
      (s) => s.status !== "inactive" && s.status !== "draft"
    );
    const skuDriven =
      Boolean(product.has_skus) &&
      productSkus.some((s) => parseSupplierProductId(s.metadata) !== null);

    if (skuDriven) {
      let rolledStock = 0;
      let anySkuMapped = false;

      for (const sku of productSkus) {
        const skuMeta = sku.metadata && typeof sku.metadata === "object" ? sku.metadata : {};
        const skuSupplierId = parseSupplierProductId(skuMeta);
        const currentSkuStock = Number(sku.stock ?? 0);

        if (!skuSupplierId) {
          rolledStock += Math.max(0, currentSkuStock);
          continue;
        }
        const upstream = upstreamById.get(skuSupplierId);
        if (!upstream || !Number.isSafeInteger(upstream.inStock) || upstream.inStock < -1) {
          rolledStock += Math.max(0, currentSkuStock);
          continue;
        }
        anySkuMapped = true;
        const isUnlimited = upstream.inStock === -1;
        const effectiveStock = isUnlimited ? 99 : Math.min(999, Math.max(0, upstream.inStock));
        const nextSkuStock = effectiveStock < criticalThreshold ? 0 : effectiveStock;
        const nextSkuStatus = resolveSimcardhomeOnlineStatus(sku.status, nextSkuStock);
        rolledStock += nextSkuStock;

        if (nextSkuStock !== currentSkuStock || nextSkuStatus !== sku.status) {
          skuUpdates.push({
            id: sku.id,
            productId: product.id,
            stock: nextSkuStock,
            status: nextSkuStatus,
            metadata: {
              ...skuMeta,
              supplier_stock_snapshot: isUnlimited ? -1 : effectiveStock,
              supplier_stock_synced_at: syncedAt,
            },
            updated_at: syncedAt,
          });
        }
      }

      if (anySkuMapped) {
        const cappedRolledStock = Math.min(9999, Math.max(0, rolledStock));
        const nextProductStatus = resolveSimcardhomeOnlineStatus(product.status, cappedRolledStock);
        if (cappedRolledStock !== Number(product.stock ?? 0) || nextProductStatus !== product.status) {
          productUpdates.push({
            id: product.id,
            stock: cappedRolledStock,
            status: nextProductStatus,
            metadata: {
              ...meta,
              supplier_stock_synced_at: syncedAt,
            },
            updated_at: syncedAt,
          });
        }
      }
      continue;
    }

    const supplierId = Number(meta.supplier_product_id);
    const upstream = upstreamById.get(supplierId);
    if (!upstream) continue;

    const rawStock = upstream.inStock;
    if (!Number.isSafeInteger(rawStock) || rawStock < -1) continue;
    const isUnlimited = rawStock === -1;
    const effectiveStock = isUnlimited ? 99 : Math.min(999, Math.max(0, rawStock));
    const singleDirectSku =
      Boolean(product.has_skus) &&
      allProductSkus.length === 1 &&
      productSkus.length === 1 &&
      !upstream.hasSpecs
        ? productSkus[0]
        : null;

    // Legacy multi-SKU products (total SKUs != 1, upstream hasSpecs=true, or 0 active/sold_out SKUs)
    // keep SKU stock unless upstream drops below critical so out-of-stock tiers are not reactivated blindly.
    if (product.has_skus && !singleDirectSku && effectiveStock >= criticalThreshold) continue;

    const nextStock = effectiveStock < criticalThreshold ? 0 : effectiveStock;
    const stockSnapshot = isUnlimited ? -1 : effectiveStock;
    const isParentProtectedOffline = product.status === "inactive" || product.status === "draft";

    if (singleDirectSku) {
      // Freeze manually inactive/draft single-SKU products completely so parent/SKU stock
      // never diverges and Telegram sync counts do not report bogus mutations.
      if (isParentProtectedOffline) continue;

      const skuMeta =
        singleDirectSku.metadata && typeof singleDirectSku.metadata === "object"
          ? singleDirectSku.metadata
          : {};
      const currentSkuStock = Number(singleDirectSku.stock ?? 0);
      const nextSkuStatus = resolveSimcardhomeOnlineStatus(singleDirectSku.status, nextStock);

      if (nextStock !== currentSkuStock || nextSkuStatus !== singleDirectSku.status) {
        skuUpdates.push({
          id: singleDirectSku.id,
          productId: product.id,
          stock: nextStock,
          status: nextSkuStatus,
          metadata: {
            ...skuMeta,
            supplier_stock_snapshot: stockSnapshot,
            supplier_stock_synced_at: syncedAt,
          },
          updated_at: syncedAt,
        });
      }
    }

    const nextStatus = resolveSimcardhomeOnlineStatus(product.status, nextStock);
    if (nextStock !== Number(product.stock ?? 0) || nextStatus !== product.status) {
      productUpdates.push({
        id: product.id,
        stock: nextStock,
        status: nextStatus,
        metadata: {
          ...meta,
          supplier_stock_snapshot: stockSnapshot,
          supplier_stock_synced_at: syncedAt,
        },
        updated_at: syncedAt,
      });
    }
  }

  return { skuUpdates, productUpdates };
}

async function applyLocalStockSync(
  supabaseUrl,
  sbHeaders,
  scannedProducts,
  upstreamById,
  criticalThreshold,
  skusByProductId = new Map()
) {
  const syncedAt = new Date().toISOString();
  const plan = computeSimcardhomeStockSyncPlan(
    scannedProducts,
    upstreamById,
    criticalThreshold,
    skusByProductId,
    syncedAt
  );

  let updatedSkus = 0;
  for (const patch of plan.skuUpdates) {
    const patchRes = await fetch(`${supabaseUrl}/rest/v1/product_skus?id=eq.${encodeURIComponent(patch.id)}`, {
      method: "PATCH",
      headers: { ...sbHeaders, Prefer: "return=minimal" },
      body: JSON.stringify({
        stock: patch.stock,
        status: patch.status,
        metadata: patch.metadata,
        updated_at: patch.updated_at,
      }),
    });
    if (patchRes.ok) {
      updatedSkus += 1;
    } else {
      console.error(`[simcardhome-monitor] Failed to PATCH product_skus/${patch.id}: HTTP ${patchRes.status}`);
    }
  }

  let updatedProducts = 0;
  for (const patch of plan.productUpdates) {
    const patchRes = await fetch(`${supabaseUrl}/rest/v1/products?id=eq.${encodeURIComponent(patch.id)}`, {
      method: "PATCH",
      headers: { ...sbHeaders, Prefer: "return=minimal" },
      body: JSON.stringify({
        stock: patch.stock,
        status: patch.status,
        metadata: patch.metadata,
        updated_at: patch.updated_at,
      }),
    });
    if (patchRes.ok) {
      updatedProducts += 1;
    } else {
      console.error(`[simcardhome-monitor] Failed to PATCH products/${patch.id}: HTTP ${patchRes.status}`);
    }
  }

  return { updatedProducts, updatedSkus, totalUpdated: updatedProducts + updatedSkus };
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  const env = {
    ...loadEnvFile("/www/jianlian-shop/.env.local"),
    ...loadEnvFile(path.resolve(".env.production.local")),
    ...loadEnvFile(path.resolve(".env.local")),
    ...process.env,
  };

  const supabaseUrl = String(env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  const supabaseKey = String(
    env.SUPABASE_SERVICE_ROLE_KEY ||
      env.SUPABASE_SERVICE_ROLE ||
      env.SUPABASE_SECRET_KEY ||
      env.SUPABASE_SECRET ||
      ""
  ).trim();

  if (!supabaseUrl || !supabaseKey) {
    console.error("[simcardhome-monitor] Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    process.exit(1);
  }

  const sbHeaders = {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    "Content-Type": "application/json",
  };

  const settingsMap = await fetchTelegramSettings(supabaseUrl, sbHeaders);
  const siteName =
    typeof settingsMap.site_name === "string" && settingsMap.site_name.trim()
      ? settingsMap.site_name.trim()
      : "Jianlian";
  const tgConfig = resolveTelegramNotificationConfig({ settings: settingsMap, env });

  const allProducts = await fetchLocalSimcardhomeProducts(supabaseUrl, sbHeaders);
  const targetProducts = selectProductsForScan(allProducts, {
    scope: opts.scope,
    lowStockThreshold: opts.lowStockThreshold,
  });

  if (targetProducts.length === 0) {
    console.log(
      JSON.stringify({
        ok: true,
        scope: opts.scope,
        scannedProductsCount: 0,
        note: "No matching simcardhome products to scan",
      })
    );
    return;
  }

  const multiSkuProductIds = targetProducts.filter((p) => p.has_skus).map((p) => p.id);
  const skusByProductId = await fetchLocalSimcardhomeSkus(supabaseUrl, sbHeaders, multiSkuProductIds);
  const supplierIds = collectSupplierIdsFromProductsAndSkus(targetProducts, skusByProductId);

  let fetchResult;
  try {
    fetchResult = await fetchSimcardhomeStocks(supplierIds, {
      batchSize: opts.batchSize,
      batchDelayMs: opts.batchDelayMs,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[simcardhome-monitor] Upstream fetch failed (fail-closed): ${msg}`);
    if (!opts.dryRun && tgConfig.chatId && (tgConfig.botToken || tgConfig.relayUrl)) {
      await sendTelegramHtmlMessage({
        botToken: tgConfig.botToken,
        chatId: tgConfig.chatId,
        html: formatSimcardhomeErrorHtml({ siteName, errorMessage: msg }),
        apiBaseUrl: tgConfig.apiBaseUrl,
        relayUrl: tgConfig.relayUrl,
        relaySecret: tgConfig.relaySecret,
      });
    }
    process.exit(1);
  }

  const evaluation = evaluateStockScan(
    targetProducts,
    fetchResult.byId,
    {
      criticalThreshold: opts.criticalThreshold,
      lowStockThreshold: opts.lowStockThreshold,
    },
    skusByProductId
  );

  let appliedStockCount = 0;
  let appliedSkuCount = 0;
  if (opts.applyStock && !opts.dryRun) {
    const syncStats = await applyLocalStockSync(
      supabaseUrl,
      sbHeaders,
      targetProducts,
      fetchResult.byId,
      opts.criticalThreshold,
      skusByProductId
    );
    appliedStockCount = syncStats.updatedProducts;
    appliedSkuCount = syncStats.updatedSkus;
  }

  const html = formatSimcardhomeStockReportHtml({
    siteName,
    scope: opts.scope,
    criticalThreshold: opts.criticalThreshold,
    lowStockThreshold: opts.lowStockThreshold,
    evaluation,
    appliedStockCount,
    appliedSkuCount,
    applyStock: opts.applyStock && !opts.dryRun,
  });

  const shouldSend = !opts.notifyOnlyOnAlert || evaluation.hasAlerts;
  let telegramResult = { ok: false, skipped: true };

  if (opts.dryRun) {
    console.log("=== [DRY-RUN] Telegram HTML Preview ===");
    console.log(html);
    console.log("=======================================");
  } else if (shouldSend) {
    telegramResult = await sendTelegramHtmlMessage({
      botToken: tgConfig.botToken,
      chatId: tgConfig.chatId,
      html,
      apiBaseUrl: tgConfig.apiBaseUrl,
      relayUrl: tgConfig.relayUrl,
      relaySecret: tgConfig.relaySecret,
    });
    if (!telegramResult.ok && !telegramResult.skipped) {
      console.error("[simcardhome-monitor] Telegram notify failed:", telegramResult.error ?? "unknown");
    }
  }

  console.log(
    JSON.stringify({
      ok: true,
      dryRun: opts.dryRun,
      scope: opts.scope,
      batches: fetchResult.batches,
      scannedProductsCount: evaluation.scannedProductsCount,
      uniqueUpstreamIdsCount: evaluation.uniqueUpstreamIdsCount,
      criticalCount: evaluation.critical.length,
      missingCount: evaluation.missing.length,
      lowCount: evaluation.low.length,
      restockedCount: evaluation.restocked.length,
      healthyCount: evaluation.healthyCount,
      appliedStockCount,
      appliedSkuCount,
      telegramSent: telegramResult.ok,
      telegramSkipped: telegramResult.skipped,
    })
  );
}

let isDirectEntry = false;
if (process.argv[1]) {
  try {
    isDirectEntry = fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    isDirectEntry = path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
}

if (isDirectEntry) {
  main().catch((err) => {
    console.error("[simcardhome-monitor] Fatal:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
