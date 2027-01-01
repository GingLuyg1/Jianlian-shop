#!/usr/bin/env node
/**
 * TigerAcc (老虎网 / 5ee.ee) Full Catalog Onboarding Script (35% Gross Margin, No Min Floor).
 *
 * Defaults to DRY-RUN (fetches live TigerAcc catalog, computes exact category/product/SKU
 * plan & filtered report, writes NOTHING to Supabase).
 * Requires `--apply --confirm-project=<project_ref>` to mutate Supabase.
 *
 * Usage:
 *   node scripts/ops/sync-tigeracc-full-catalog.mjs
 *   node scripts/ops/sync-tigeracc-full-catalog.mjs --apply --confirm-project=qvbovrvybirscaurwuov --report-out=/tmp/tigeracc_onboard_report.json
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { signDujiaoNextRequest } from "../../lib/providers/xingxuan/signing.mjs";

export const TIGERACC_DEFAULT_BASE_URL = "https://5ee.ee";
export const TIGERACC_MARGIN_PCT = 35;
export const TIGERACC_MIN_MARGIN_BPS = 1500;
export const TIGERACC_EXCLUDED_TOPS = new Set([
  "AppleID",
  "海外 5G 移动代理 / VPN",
  "eSIM 全球旅游流量卡",
  "联调测试勿购",
]);
export const TIGERACC_ALLOWED_AI_BRANDS = new Set([
  "cursor",
  "deepseek",
  "elevenlabs",
  "higgsfield ai",
]);

export const TIGERACC_CATEGORY_ICON_MAP = Object.freeze({
  instagram: "/assets/digital-instagram.svg",
  tiktok: "/assets/digital-tiktok.svg",
  telegram: "/assets/digital-telegram.svg",
  threads: "/assets/digital-threads.png",
  facebook: "/assets/digital-facebook.svg",
  x: "/assets/digital-x.svg",
  youtube: "/assets/digital-youtube.svg",
  steam: "/assets/digital-steam.svg",
  github: "/assets/digital-github.png",
  linkedin: "/assets/digital-linkedin.png",
  discord: "/assets/digital-discord.png",
  whatsapp: "/assets/digital-whatsapp.svg",
  outlook: "/assets/digital-outlook.svg",
  gmail: "/assets/digital-gmail.svg",
  google: "/assets/digital-gmail.svg",
  twitch: "/assets/digital-twitch.svg",
  reddit: "/assets/digital-reddit.svg",
  quora: "/assets/digital-quora.svg",
  pinterest: "/assets/digital-pinterest.svg",
  snapchat: "/assets/digital-snapchat.svg",
  trustpilot: "/assets/digital-trustpilot.svg",
  bluesky: "/assets/digital-bluesky.svg",
  "overseas-email": "/assets/digital-overseas-email.svg",
  deepseek: "/assets/ai-deepseek-icon.svg",
  cursor: "/assets/ai-cursor.svg",
  elevenlabs: "/assets/ai-elevenlabs.svg",
  "higgsfield-ai": "/assets/ai-higgsfield.svg",
  spotify: "/assets/service-spotify.svg",
  capcut: "/assets/service-capcut.svg",
  "windows-office": "/assets/service-windows.svg",
  "cloud-trial": "/assets/service-cloud.svg",
  "other-memberships": "/assets/service-memberships.svg",
  "other-account-tools": "/assets/service-tools.svg",
  "apple-id": "/assets/apple-id-icon.jpg",
});

const EMOJI_NOISE_RE = /[🔥👍💎⭐👑🚀✅⚠️✨🎯📌]+/g;
const CHANNEL_SUFFIX_RE = /\s*\([A-Z]渠\)\s*/g;
const UPSTREAM_BRAND_RE = /tigeracc|5ee\.ee|泰格|老虎网/gi;

/**
 * Strictly 35% gross margin with NO ¥1.90 floor:
 *   - cost < 1.00  -> round up to 0.01
 *   - cost >= 1.00 -> round up to 0.10
 */
export function computeTigeraccPrice(costRaw) {
  const cost = Number(costRaw);
  if (!Number.isFinite(cost) || cost <= 0) {
    throw new Error(`Invalid TigerAcc cost: ${costRaw}`);
  }
  const rawPrice = cost / 0.65 - 1e-9;
  const price =
    cost < 1.0
      ? Number((Math.ceil(rawPrice * 100) / 100).toFixed(2))
      : Number((Math.ceil(rawPrice * 10) / 10).toFixed(2));
  const maxUnitCost = Number(Math.max(cost, Math.min(cost * 1.15, price * 0.80)).toFixed(4));
  const minUnitProfit = Number(Math.max(0.01, price * 0.15).toFixed(4));
  return {
    cost: Number(cost.toFixed(4)),
    price,
    maxUnitCost: String(maxUnitCost),
    minUnitProfit: String(minUnitProfit),
    minMarginBps: TIGERACC_MIN_MARGIN_BPS,
  };
}

/**
 * Keeps TigerAcc's original Chinese title info, removes reseller noise,
 * normalizes `|`/`｜` into ` 丨 `, and cleanly inserts ` 丨 ` when none exists.
 */
export function normalizeTigeraccTitle(rawTitle, categoryFallback = "") {
  let s = String(rawTitle || "")
    .replace(CHANNEL_SUFFIX_RE, " ")
    .replace(EMOJI_NOISE_RE, "")
    .replace(UPSTREAM_BRAND_RE, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!s) return `${categoryFallback || "数字账号"} 丨 自动发货`;

  if (/[|｜]/.test(s)) {
    const parts = s
      .split(/\s*[|｜]\s*/)
      .map((p) => p.trim())
      .filter(Boolean);
    return parts.join(" 丨 ");
  }

  // Insert separator cleanly after platform prefix or country prefix
  const prefixMatch = s.match(
    /^(Instagram|TikTok|Telegram|Facebook|Twitter\/X|Twitter|Threads|YouTube|Discord|Reddit|LinkedIn|Steam|WhatsApp|Pinterest|Snapchat|Bluesky|Quora|Twitch|Trustpilot|GitHub|DeepSeek|Cursor|ElevenLabs|Higgsfield(?:\s*AI)?|Spotify|CapCut|Windows|Office|Gmail|Outlook|Hotmail|Google|Yahoo|Proton)\s+(.+)$/i
  );
  if (prefixMatch) {
    return `${prefixMatch[1]} 丨 ${prefixMatch[2].trim()}`;
  }

  return `${s} 丨 自动发货`;
}

export function stripHtmlToText(html, maxLen = 2000) {
  if (!html) return "";
  const text = String(html)
    .replace(/<\/(?:p|li|h[1-6]|div|tr)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(UPSTREAM_BRAND_RE, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
  return text.slice(0, maxLen);
}

export function deterministicUuid(seed) {
  const hex = crypto.createHash("sha256").update(seed).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function pickLocalized(value, pref = "zh") {
  if (typeof value === "string") return value.trim();
  if (!value || typeof value !== "object") return "";
  const order = pref === "en" ? ["en-US", "en"] : ["zh-CN", "zh_CN", "zh", "cn", "zh-TW", "en-US", "en"];
  for (const k of order) {
    if (typeof value[k] === "string" && value[k].trim()) return value[k].trim();
  }
  return "";
}

/**
 * Classifies a TigerAcc item into our target storefront (topSlug, subSlug, subName, skipReason).
 */
export function classifyTigeraccItem(item, topName, subName) {
  if (TIGERACC_EXCLUDED_TOPS.has(topName)) {
    return { action: "skip", reason: `排除一级分类: ${topName}` };
  }
  if (topName === "Telegram 会员") {
    return { action: "skip", reason: "Telegram 会员需人工代开或填写用户名表单，暂不自动上架" };
  }
  if (topName === "Steam") {
    if (!subName.includes("Steam 各国地区新号")) {
      return { action: "skip", reason: `Steam 非各国地区新号分类: ${subName}` };
    }
    return { action: "onboard", topSlug: "digital-accounts", subSlug: "steam", subName: "Steam", subcategory: subName };
  }
  if (topName === "AI工具") {
    const subLower = subName.toLowerCase();
    if (!TIGERACC_ALLOWED_AI_BRANDS.has(subLower)) {
      return { action: "skip", reason: `AI工具未选品牌: ${subName}` };
    }
    const aiMap = {
      cursor: ["cursor", "Cursor"],
      deepseek: ["deepseek", "DeepSeek"],
      elevenlabs: ["elevenlabs", "ElevenLabs"],
      "higgsfield ai": ["higgsfield-ai", "Higgsfield AI"],
    };
    const [subSlug, display] = aiMap[subLower];
    return { action: "onboard", topSlug: "ai-membership", subSlug, subName: display, subcategory: display };
  }
  if (topName === "海外云主机试用 / 开发者额度") {
    return { action: "onboard", topSlug: "other-services", subSlug: "cloud-trial", subName: "云主机试用", subcategory: subName };
  }
  if (topName === "Canva / Netflix / 海外效率会员") {
    return { action: "onboard", topSlug: "other-services", subSlug: "other-memberships", subName: "其他会员", subcategory: subName };
  }
  if (topName === "CapCut Pro 剪映国际版") {
    return { action: "onboard", topSlug: "other-services", subSlug: "capcut", subName: "CapCut", subcategory: subName };
  }
  if (topName === "Windows / Office 正版激活码") {
    return { action: "onboard", topSlug: "other-services", subSlug: "windows-office", subName: "Windows系统", subcategory: subName };
  }
  if (topName === "Spotify Premium 音乐会员") {
    return { action: "onboard", topSlug: "other-services", subSlug: "spotify", subName: "Spotify", subcategory: subName };
  }
  if (topName === "其他工具") {
    if (String(pickLocalized(item.title)).includes("补差价")) {
      return { action: "skip", reason: "改为站内本地库存商品（price-diff-makeup，500条空白凭证）" };
    }
    return { action: "onboard", topSlug: "other-services", subSlug: "other-account-tools", subName: "其他账号工具", subcategory: "其他账号工具" };
  }
  if (topName === "海外邮箱") {
    if (/outlook|hotmail/i.test(subName)) {
      return { action: "onboard", topSlug: "digital-accounts", subSlug: "outlook", subName: "Outlook 邮箱", subcategory: subName };
    }
    return { action: "onboard", topSlug: "digital-accounts", subSlug: "overseas-email", subName: "海外邮箱", subcategory: subName };
  }
  const tgMerge = {
    "成品号「30天+」": "月/半年老号「30–180天+」",
    "成品号「180天+」": "月/半年老号「30–180天+」",
    "Telegram月/半年老号": "月/半年老号「30–180天+」",
    "成品号「365天+」": "1-2年老号「365天+」",
    "1-2年老号": "1-2年老号「365天+」",
    "会员成品号": "Telegram 会员号",
    "会员号": "Telegram 会员号",
    "TG协议+Tdata+API ｢一年+｣": "Telegram TDATA / 协议直登号",
    "Telegram TDATA / 协议直登号": "Telegram TDATA / 协议直登号",
  };
  const digitalMap = {
    Instagram: ["instagram", "Instagram"],
    TikTok: ["tiktok", "TikTok"],
    Telegram: ["telegram", "Telegram"],
    Threads: ["threads", "Threads"],
    Facebook: ["facebook", "Facebook"],
    "Twitter/X": ["x", "X-Twitter"],
    YouTube: ["youtube", "YouTube"],
    Google: ["gmail", "Gmail 邮箱"],
    Reddit: ["reddit", "Reddit"],
    Discord: ["discord", "Discord"],
    LinkedIn: ["linkedin", "LinkedIn"],
    Trustpilot: ["trustpilot", "Trustpilot"],
    Quora: ["quora", "Quora"],
    Twitch: ["twitch", "Twitch"],
    Pinterest: ["pinterest", "Pinterest"],
    "WhatsApp 各国成品号": ["whatsapp", "WhatsApp"],
    Snapchat: ["snapchat", "Snapchat"],
    Bluesky: ["bluesky", "Bluesky"],
    Github: ["github", "GitHub"],
  };
  if (digitalMap[topName]) {
    const [subSlug, display] = digitalMap[topName];
    const resolvedSub = topName === "Telegram" ? (tgMerge[subName] || subName) : subName;
    return { action: "onboard", topSlug: "digital-accounts", subSlug, subName: display, subcategory: resolvedSub };
  }
  return { action: "skip", reason: `未映射一级分类: ${topName}` };
}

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function tigerGet(baseUrl, apiKey, apiSecret, pathWithQuery) {
  const pathOnly = pathWithQuery.split("?")[0] || "/";
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const ts = String(Math.floor(Date.now() / 1000));
      const { signature } = signDujiaoNextRequest({ method: "GET", path: pathOnly, timestamp: ts, rawBody: "", apiSecret });
      const res = await fetch(`${baseUrl}${pathWithQuery}`, {
        headers: {
          Accept: "application/json",
          "Dujiao-Next-Api-Key": apiKey,
          "Dujiao-Next-Timestamp": ts,
          "Dujiao-Next-Signature": signature,
        },
        signal: AbortSignal.timeout(25_000),
      });
      if (res.ok) return await res.json();
      if ((res.status === 429 || res.status >= 500) && attempt < 4) {
        await sleep(1500 * attempt);
        continue;
      }
      throw new Error(`TigerAcc HTTP ${res.status} on ${pathWithQuery}`);
    } catch (err) {
      if (attempt === 4) throw err;
      await sleep(1500 * attempt);
    }
  }
}

async function sbJson(url, options) {
  const res = await fetch(url, options);
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase HTTP ${res.status} ${options?.method || "GET"} ${url.split("?")[0]}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const confirmArg = args.find((a) => a.startsWith("--confirm-project="));
  const confirmProject = confirmArg ? confirmArg.slice("--confirm-project=".length).trim() : "";
  const reportArg = args.find((a) => a.startsWith("--report-out="));
  const reportOut = reportArg ? reportArg.slice("--report-out=".length).trim() : "/tmp/tigeracc_onboard_report.json";

  const env = {
    ...loadEnvFile("/www/jianlian-shop/.env.local"),
    ...loadEnvFile(path.resolve(".env.production.local")),
    ...loadEnvFile(path.resolve(".env.local")),
    ...process.env,
  };
  const supabaseUrl = String(env.NEXT_PUBLIC_SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const supabaseKey = String(
    env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE || ""
  ).trim();
  const baseUrl = String(env.TIGERACC_API_BASE_URL || TIGERACC_DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  const apiKey = String(env.TIGERACC_API_KEY || "").trim();
  const apiSecret = String(env.TIGERACC_API_SECRET || "").trim();

  if (!supabaseUrl || !supabaseKey || !apiKey || !apiSecret) {
    throw new Error("Missing SUPABASE or TIGERACC credentials");
  }
  const refMatch = supabaseUrl.match(/^https:\/\/([a-z0-9-]+)\.supabase\.co/i);
  const projectRef = refMatch ? refMatch[1] : "unknown";
  if (apply && confirmProject !== projectRef) {
    throw new Error(`Refusing --apply: --confirm-project=${confirmProject || "(empty)"} != ${projectRef}`);
  }

  const sbHeaders = {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    "Content-Type": "application/json",
    Prefer: "return=representation",
  };
  const sbUpsertHeaders = {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    "Content-Type": "application/json",
    Prefer: "resolution=merge-duplicates,return=minimal",
  };

  // 1. Fetch full TigerAcc catalog
  const catRes = await tigerGet(baseUrl, apiKey, apiSecret, "/api/v1/upstream/categories");
  const catById = new Map();
  for (const c of Array.isArray(catRes?.categories) ? catRes.categories : []) {
    catById.set(c.id, c);
  }
  const resolvePath = (cid) => {
    const chain = [];
    let cur = cid;
    const seen = new Set();
    while (cur && catById.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      chain.push(catById.get(cur));
      cur = catById.get(cur).parent_id || 0;
    }
    chain.reverse();
    if (!chain.length) return ["未分类", "未分类"];
    const top = pickLocalized(chain[0].name) || "未分类";
    const sub = chain.length > 1 ? chain.slice(1).map((x) => pickLocalized(x.name)).join(" / ") : top;
    return [top, sub];
  };

  const tigerItems = [];
  let totalReported = 0;
  for (let page = 1; page <= 40; page++) {
    const data = await tigerGet(baseUrl, apiKey, apiSecret, `/api/v1/upstream/products?page=${page}&page_size=200`);
    const batch = Array.isArray(data?.items) ? data.items : [];
    if (page === 1) totalReported = Number(data?.total || 0);
    tigerItems.push(...batch);
    if (!batch.length || page * 200 >= totalReported) break;
    await sleep(150);
  }

  // 2. Load existing Supabase categories
  const existingCats = await sbJson(`${supabaseUrl}/rest/v1/categories?select=id,name,slug,parent_id,sort_order,is_active&limit=500`, { headers: sbHeaders });
  const catBySlug = new Map(existingCats.map((c) => [c.slug, c]));

  const topIdMap = {
    "digital-accounts": catBySlug.get("digital-accounts")?.id,
    "ai-membership": catBySlug.get("ai-membership")?.id,
    "other-services":
      catBySlug.get("other-services")?.id ||
      existingCats.find((c) => c.name === "其他服务" || c.name === "其他 / 服务")?.id ||
      deterministicUuid("jianlian:category:other-services"),
  };

  const syncedAt = new Date().toISOString();
  const onboardProducts = [];
  const onboardSkus = [];
  const filteredOut = [];
  const neededSubcats = new Map();
  const statsByCat = {};

  for (const it of tigerItems) {
    const [topName, subName] = resolvePath(it.category_id);
    const titleOrig = pickLocalized(it.title);
    const cls = classifyTigeraccItem(it, topName, subName);
    if (cls.action !== "onboard") {
      filteredOut.push({ id: it.id, topName, subName, title: titleOrig, price: it.price_amount, reason: cls.reason });
      continue;
    }

    const ftype = String(it.fulfillment_type || "").toLowerCase();
    if (!["auto", "upstream"].includes(ftype)) {
      filteredOut.push({ id: it.id, topName, subName, title: titleOrig, price: it.price_amount, reason: `人工发货(${ftype})` });
      continue;
    }

    const mfs = it.manual_form_schema;
    const hasFields = (mfs && typeof mfs === "object" && Array.isArray(mfs.fields) && mfs.fields.length > 0) || (Array.isArray(mfs) && mfs.length > 0);
    if (hasFields) {
      filteredOut.push({ id: it.id, topName, subName, title: titleOrig, price: it.price_amount, reason: "需要客户填写表单参数" });
      continue;
    }

    const activeSkus = (Array.isArray(it.skus) ? it.skus : []).filter((s) => s && s.is_active !== false);
    if (!activeSkus.length) {
      filteredOut.push({ id: it.id, topName, subName, title: titleOrig, price: it.price_amount, reason: "无可用规格SKU" });
      continue;
    }

    const nonDdSkus = activeSkus.filter((s) => !/^DD-\d+$/i.test(String(s.sku_code || "").trim()));
    if (!nonDdSkus.length) {
      filteredOut.push({ id: it.id, topName, subName, title: titleOrig, price: it.price_amount, reason: "疑似滴滴上游同款(DD-编码)，保留滴滴直采" });
      continue;
    }
    if (nonDdSkus.length < activeSkus.length) {
      for (const ds of activeSkus) {
        if (/^DD-\d+$/i.test(String(ds.sku_code || "").trim())) {
          filteredOut.push({ id: `${it.id}:${ds.id}`, topName, subName, title: titleOrig, price: ds.price_amount, reason: `SKU ${ds.sku_code} 疑似滴滴上游，已跳过` });
        }
      }
    }

    neededSubcats.set(cls.subSlug, { topSlug: cls.topSlug, slug: cls.subSlug, name: cls.subName });

    const productId = deterministicUuid(`jianlian:tigeracc:product:${it.id}`);
    const slug = `acct-${cls.subSlug}-${it.id}`;
    const normTitle = normalizeTigeraccTitle(titleOrig, cls.subName);
    const shortZh = stripHtmlToText(pickLocalized(it.description), 240) || `【${cls.subName}】自动发货 · 独立账号`;
    const descZh = stripHtmlToText(pickLocalized(it.content), 2400) || shortZh;
    const enTitleRaw = pickLocalized(it.title, "en");
    const enTitle = enTitleRaw && !/[\u4e00-\u9fff]/.test(enTitleRaw)
      ? enTitleRaw.replace(UPSTREAM_BRAND_RE, "").slice(0, 180)
      : `${cls.subName} | Instant Delivery`;
    const enDescRaw = stripHtmlToText(pickLocalized(it.description, "en"), 400);
    const enDesc = enDescRaw && !/[\u4e00-\u9fff]/.test(enDescRaw) ? enDescRaw : `${cls.subName} account with instant automated delivery.`;

    let minPrice = Number.POSITIVE_INFINITY;
    let totalStock = 0;
    const builtSkus = [];

    for (let si = 0; si < nonDdSkus.length; si++) {
      const s = nonDdSkus[si];
      const costNum = Number(s.price_amount ?? it.price_amount ?? 0);
      if (!Number.isFinite(costNum) || costNum <= 0) continue;
      const pricing = computeTigeraccPrice(costNum);
      if (pricing.price < minPrice) minPrice = pricing.price;

      const stStr = String(s.stock_status ?? "").toLowerCase();
      const rawQty = Number(s.stock_quantity ?? 0);
      const effStock = ["out_of_stock", "sold_out", "empty", "unavailable"].includes(stStr)
        ? 0
        : stStr === "unlimited" || rawQty < 0
          ? 999
          : Math.max(0, Math.floor(rawQty));
      totalStock += effStock;

      const skuId = deterministicUuid(`jianlian:tigeracc:sku:${it.id}:${s.id}`);
      const specTitle = pickLocalized(s.title || s.name) || (s.spec_values && typeof s.spec_values === "object" ? Object.values(s.spec_values).map((v) => pickLocalized(v) || String(v)).filter(Boolean).join(" / ") : "") || "标准规格";
      const skuStatus = effStock > 0 ? "active" : "sold_out";
      const skuMeta = {
        fulfillment_source: "supplier",
        supplier: "tigeracc",
        supplier_product_id: String(it.id),
        supplier_sku: String(s.id),
        supplier_sku_code: String(s.sku_code || ""),
        supplier_currency: "CNY",
        supplier_cost: String(pricing.cost),
        supplier_cost_currency: "CNY",
        supplier_max_unit_cost: pricing.maxUnitCost,
        supplier_min_unit_profit: pricing.minUnitProfit,
        supplier_min_margin_bps: pricing.minMarginBps,
        supplier_auto_purchase_enabled: true,
        supplier_binding_status: "configured",
        website_product_id: productId,
        website_sku_id: skuId,
        pricing_margin_pct: TIGERACC_MARGIN_PCT,
        subcategory: cls.subcategory,
        supplier_stock_snapshot: effStock,
        supplier_stock_stale: false,
        supplier_stock_sync_status: "synced",
        supplier_stock_last_success_at: syncedAt,
        en: { name: !/[\u4e00-\u9fff]/.test(specTitle) ? specTitle : "Standard" },
      };

      builtSkus.push({
        id: skuId,
        product_id: productId,
        sku_code: `JL-TG-${it.id}-${s.id}`,
        sku_title: specTitle.slice(0, 80),
        combination_key: nonDdSkus.length === 1 ? "default" : `sku-${s.id}`,
        price: pricing.price,
        stock: effStock,
        status: skuStatus,
        delivery_type: "automatic",
        sort_order: si + 1,
        metadata: skuMeta,
      });
    }

    if (!builtSkus.length || !Number.isFinite(minPrice)) {
      filteredOut.push({ id: it.id, topName, subName, title: titleOrig, price: it.price_amount, reason: "价格无效" });
      continue;
    }

    const firstSkuMeta = builtSkus[0].metadata;
    const prodStatus = totalStock > 0 ? "active" : "sold_out";
    const imageUrl = TIGERACC_CATEGORY_ICON_MAP[cls.subSlug] || null;
    const categoryId = catBySlug.get(cls.subSlug)?.id || deterministicUuid(`jianlian:category:${cls.topSlug}:${cls.subSlug}`);

    onboardProducts.push({
      id: productId,
      slug,
      name: normTitle,
      category_id: categoryId,
      delivery_type: "automatic",
      status: prodStatus,
      stock: totalStock,
      price: minPrice,
      has_skus: true,
      image_url: imageUrl,
      short_description: shortZh,
      description: descZh,
      sort_order: 100 + (Number(it.id) % 5000),
      metadata: {
        ...firstSkuMeta,
        en: { name: enTitle, short_description: `${cls.subName} Instant Delivery`, description: enDesc },
      },
    });
    onboardSkus.push(...builtSkus);

    const k = `${cls.topSlug}/${cls.subSlug} (${cls.subName})`;
    statsByCat[k] = statsByCat[k] || { products: 0, skus: 0, active: 0, soldOut: 0 };
    statsByCat[k].products += 1;
    statsByCat[k].skus += builtSkus.length;
    if (prodStatus === "active") statsByCat[k].active += 1;
    else statsByCat[k].soldOut += 1;
  }

  // Local 补差价专用 product
  const diffCatId = catBySlug.get("other-account-tools")?.id || deterministicUuid("jianlian:category:other-services:other-account-tools");
  const diffProdId = deterministicUuid("jianlian:local:price-diff-makeup:product");
  const diffSkuId = deterministicUuid("jianlian:local:price-diff-makeup:sku");
  const localDiffProduct = {
    id: diffProdId,
    slug: "price-diff-makeup",
    name: "补差价专用 丨 联系客服按需拍下",
    category_id: diffCatId,
    delivery_type: "automatic",
    status: "active",
    stock: 500,
    price: 0.01,
    has_skus: true,
    image_url: "/assets/service-price-diff.svg",
    short_description: "【补差价专用】单价 ¥0.01，请按客服核定金额选择对应数量拍下。",
    description: "本商品仅用于订单差价补款，请勿无故拍下。下单时请按在线客服确认的补差价金额填写对应数量（1 件 = ¥0.01），付款后请联系客服核销处理。",
    sort_order: 1,
    metadata: {
      fulfillment_source: "local",
      subcategory: "其他账号工具",
      website_product_id: diffProdId,
      website_sku_id: diffSkuId,
      en: {
        name: "Price Difference Adjustment | Contact Support Before Ordering",
        short_description: "Price adjustment link (CNY 0.01/unit). Contact support before ordering.",
        description: "For order price difference adjustments only. Set quantity based on support confirmation (1 unit = CNY 0.01).",
      },
    },
  };
  const localDiffSku = {
    id: diffSkuId,
    product_id: diffProdId,
    sku_code: "JL-DIFF-001",
    sku_title: "补差价（1件=¥0.01）",
    combination_key: "default",
    price: 0.01,
    stock: 500,
    status: "active",
    delivery_type: "automatic",
    sort_order: 1,
    metadata: { fulfillment_source: "local", en: { name: "Price Adjustment (0.01 CNY)" } },
  };

  const summary = {
    mode: apply ? "APPLY" : "DRY_RUN",
    projectRef,
    totalFetched: tigerItems.length,
    onboardProducts: onboardProducts.length,
    onboardSkus: onboardSkus.length,
    filteredOutCount: filteredOut.length,
    neededSubcatsCount: neededSubcats.size,
    localDiffProduct: localDiffProduct.slug,
    statsByCat,
  };
  console.log(JSON.stringify(summary, null, 2));

  if (reportOut) {
    fs.writeFileSync(
      reportOut,
      JSON.stringify({
        generatedAt: syncedAt,
        summary,
        onboarded: onboardProducts.map((p) => ({
          id: p.id, slug: p.slug, name: p.name, category_id: p.category_id,
          price: p.price, stock: p.stock, status: p.status,
          supplierProductId: p.metadata.supplier_product_id,
          cost: p.metadata.supplier_cost,
          maxCost: p.metadata.supplier_max_unit_cost,
          subcategory: p.metadata.subcategory,
        })),
        filteredOut,
        localDiff: { product: localDiffProduct, sku: localDiffSku, batchNo: "BATCH-PRICE-DIFF-20270102", targetCards: 500 },
      }, null, 2),
      "utf8"
    );
  }

  if (!apply) return;

  // 3. Upsert top-level "其他 / 服务"
  const otherServicesExisting = existingCats.find((c) => c.id === topIdMap["other-services"]);
  if (otherServicesExisting) {
    await sbJson(`${supabaseUrl}/rest/v1/categories?id=eq.${topIdMap["other-services"]}`, {
      method: "PATCH",
      headers: sbHeaders,
      body: JSON.stringify({ name: "其他 / 服务", slug: "other-services", is_active: true, sort_order: 50 }),
    });
  } else {
    await sbJson(`${supabaseUrl}/rest/v1/categories`, {
      method: "POST",
      headers: sbUpsertHeaders,
      body: JSON.stringify({
        id: topIdMap["other-services"],
        name: "其他 / 服务",
        slug: "other-services",
        parent_id: null,
        level: 1,
        sort_order: 50,
        is_active: true,
      }),
    });
  }

  // 4. Ensure all needed subcategories exist and are active
  let sortSeed = 200;
  for (const sc of neededSubcats.values()) {
    sortSeed += 10;
    const parentId = topIdMap[sc.topSlug];
    if (!parentId) throw new Error(`Missing parent category ID for ${sc.topSlug}`);
    const existing = catBySlug.get(sc.slug);
    if (existing) {
      await sbJson(`${supabaseUrl}/rest/v1/categories?id=eq.${existing.id}`, {
        method: "PATCH",
        headers: sbHeaders,
        body: JSON.stringify({ name: sc.name, parent_id: parentId, level: 2, is_active: true }),
      });
    } else {
      const id = deterministicUuid(`jianlian:category:${sc.topSlug}:${sc.slug}`);
      await sbJson(`${supabaseUrl}/rest/v1/categories`, {
        method: "POST",
        headers: sbUpsertHeaders,
        body: JSON.stringify({ id, name: sc.name, slug: sc.slug, parent_id: parentId, level: 2, sort_order: sortSeed, is_active: true }),
      });
    }
  }

  // 5. Ensure category IDs are resolved from DB (no stale UUIDs) before upserting products
  const latestCats = await sbJson(`${supabaseUrl}/rest/v1/categories?select=id,slug,parent_id&limit=500`, { headers: sbHeaders });
  const latestCatBySlug = new Map((latestCats || []).map((c) => [c.slug, c.id]));
  const diffRealCatId = latestCatBySlug.get("other-account-tools") || diffCatId;
  localDiffProduct.category_id = diffRealCatId;
  for (const p of onboardProducts) {
    const slugParts = p.slug.match(/^acct-(.+)-\d+$/);
    if (slugParts && latestCatBySlug.has(slugParts[1])) {
      p.category_id = latestCatBySlug.get(slugParts[1]);
    }
  }

  // 6. Batch upsert products & SKUs in chunks of 100
  const allProds = [localDiffProduct, ...onboardProducts];
  const allSkus = [localDiffSku, ...onboardSkus];
  for (let i = 0; i < allProds.length; i += 100) {
    await sbJson(`${supabaseUrl}/rest/v1/products`, {
      method: "POST",
      headers: sbUpsertHeaders,
      body: JSON.stringify(allProds.slice(i, i + 100)),
    });
  }
  for (let i = 0; i < allSkus.length; i += 100) {
    await sbJson(`${supabaseUrl}/rest/v1/product_skus`, {
      method: "POST",
      headers: sbUpsertHeaders,
      body: JSON.stringify(allSkus.slice(i, i + 100)),
    });
  }

  // 6. Seed 500 blank/confirmation digital_inventory rows for local price-diff-makeup (idempotent)
  const batchNo = "BATCH-PRICE-DIFF-20270102";
  const existingInv = await sbJson(
    `${supabaseUrl}/rest/v1/digital_inventory?product_id=eq.${diffProdId}&batch_no=eq.${batchNo}&select=id&limit=10`,
    { headers: sbHeaders }
  );
  if (!Array.isArray(existingInv) || existingInv.length === 0) {
    const invRows = Array.from({ length: 500 }, (_, idx) => ({
      product_id: diffProdId,
      sku_id: diffSkuId,
      content: `补差价凭证 #${String(idx + 1).padStart(4, "0")}（已生效，请联系在线客服核销处理）`,
      status: "available",
      batch_no: batchNo,
      remark: "补差价专用空白凭证",
    }));
    for (let i = 0; i < invRows.length; i += 100) {
      await sbJson(`${supabaseUrl}/rest/v1/digital_inventory`, {
        method: "POST",
        headers: sbUpsertHeaders,
        body: JSON.stringify(invRows.slice(i, i + 100)),
      });
    }
  }

  console.log(JSON.stringify({ APPLIED: true, productsUpserted: allProds.length, skusUpserted: allSkus.length, reportOut }));
}

if (process.argv[1] && path.basename(process.argv[1]) === "sync-tigeracc-full-catalog.mjs") {
  main().catch((err) => {
    console.error("[tigeracc-catalog] Fatal:", err?.message || err);
    process.exit(1);
  });
}
