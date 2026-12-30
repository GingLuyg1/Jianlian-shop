#!/usr/bin/env node
/**
 * Xiamuid (下木供应链) Apple ID Supplement Catalog Sync Script — Plan 1 (79 items).
 *
 * Defaults to DRY-RUN (reads upstream & existing DB rows, prints diff plan, writes nothing).
 * Strictly preserves all existing Didipifa (滴滴批发网) products — Xiamuid acts ONLY as a supplement.
 * Strictly excludes Mainland China (cn / #2344 / #2381).
 *
 * Plan 1 Inventory (79 new items total):
 *   - Table A: 5 iCloud-enabled aged Apple IDs  -> ¥15.80 (max cost ¥6.50)
 *   - Table B: 37 countries × 2 tiers:
 *       * New Apple ID (aged 7+ days copy)    -> ¥6.80  (max cost ¥5.20, fulfills from ¥4.75 SKU)
 *       * Old Apple ID (aged 1+ year copy)    -> ¥12.60 (max cost ¥6.50, fulfills from ¥4.75 SKU)
 *
 * Usage:
 *   node scripts/ops/sync-xiamuid-apple-id-catalog.mjs
 *   node scripts/ops/sync-xiamuid-apple-id-catalog.mjs --apply --confirm-project=<project_ref>
 *   node scripts/ops/sync-xiamuid-apple-id-catalog.mjs --apply --confirm-project=<project_ref> --status=active
 */
import fs from "node:fs";
import path from "node:path";

import { signDujiaoNextRequest } from "../../lib/providers/xingxuan/signing.mjs";

export const XIAMUID_DEFAULT_NEW_PRICE = 6.8;
export const XIAMUID_DEFAULT_NEW_MAX_COST = 5.2;
export const XIAMUID_DEFAULT_OLD_PRICE = 12.6;
export const XIAMUID_DEFAULT_OLD_MAX_COST = 6.5;
export const XIAMUID_DEFAULT_ICLOUD_OLD_PRICE = 15.8;
export const XIAMUID_DEFAULT_ICLOUD_OLD_MAX_COST = 6.5;
export const XIAMUID_DEFAULT_APPLE_ID_IMAGE_URL = "/assets/apple-id-icon.jpg";

/**
 * Table A: 5 iCloud-enabled aged Apple IDs (excludes Japan #158 which is already covered by Didipifa).
 */
export const XIAMUID_PLAN1_ICLOUD_ITEMS = Object.freeze([
  { key: "us", zh: "美区", en: "US", slug: "us", productId: "154", skuId: "229", defaultCost: 4.5, sortOrder: 10 },
  { key: "hk", zh: "香港", en: "Hong Kong", slug: "hk", productId: "157", skuId: "232", defaultCost: 4.5, sortOrder: 11 },
  { key: "tw", zh: "台湾", en: "Taiwan", slug: "tw", productId: "156", skuId: "231", defaultCost: 4.5, sortOrder: 12 },
  { key: "kr", zh: "韩国", en: "South Korea", slug: "kr", productId: "155", skuId: "230", defaultCost: 4.5, sortOrder: 13 },
  { key: "mix", zh: "全球混合可改区", en: "Global Region-Changeable", slug: "mix", productId: "153", skuId: "228", defaultCost: 4.4, sortOrder: 14 },
]);

/**
 * Table B: 37 countries (18 core Tier-1 + 19 long-tail Tier-2). Excludes cn (#2344) and Didipifa us/jp/hk duplicates.
 */
export const XIAMUID_PLAN1_COUNTRY_ITEMS = Object.freeze([
  // Tier 1: Core & popular low-cost subscription regions (18)
  { key: "tw", zh: "台湾", en: "Taiwan", slug: "tw", productId: "2337", skuId: "2669", defaultCost: 4.75, tierRank: 1 },
  { key: "kr", zh: "韩国", en: "South Korea", slug: "kr", productId: "2338", skuId: "2670", defaultCost: 4.75, tierRank: 1 },
  { key: "tr", zh: "土耳其", en: "Turkey", slug: "tr", productId: "2339", skuId: "2671", defaultCost: 4.75, tierRank: 1 },
  { key: "gb", zh: "英国", en: "UK", slug: "gb", productId: "2340", skuId: "2672", defaultCost: 4.75, tierRank: 1 },
  { key: "sg", zh: "新加坡", en: "Singapore", slug: "sg", productId: "2345", skuId: "2677", defaultCost: 4.75, tierRank: 1 },
  { key: "ng", zh: "尼日利亚", en: "Nigeria", slug: "ng", productId: "2343", skuId: "2675", defaultCost: 4.75, tierRank: 1 },
  { key: "in", zh: "印度", en: "India", slug: "in", productId: "2361", skuId: "2693", defaultCost: 4.75, tierRank: 1 },
  { key: "ar", zh: "阿根廷", en: "Argentina", slug: "ar", productId: "2365", skuId: "2697", defaultCost: 4.75, tierRank: 1 },
  { key: "br", zh: "巴西", en: "Brazil", slug: "br", productId: "2360", skuId: "2692", defaultCost: 4.75, tierRank: 1 },
  { key: "ca", zh: "加拿大", en: "Canada", slug: "ca", productId: "2348", skuId: "2680", defaultCost: 4.75, tierRank: 1 },
  { key: "au", zh: "澳大利亚", en: "Australia", slug: "au", productId: "2357", skuId: "2689", defaultCost: 4.75, tierRank: 1 },
  { key: "de", zh: "德国", en: "Germany", slug: "de", productId: "2349", skuId: "2681", defaultCost: 4.75, tierRank: 1 },
  { key: "fr", zh: "法国", en: "France", slug: "fr", productId: "2341", skuId: "2673", defaultCost: 4.75, tierRank: 1 },
  { key: "my", zh: "马来西亚", en: "Malaysia", slug: "my", productId: "2347", skuId: "2679", defaultCost: 4.75, tierRank: 1 },
  { key: "th", zh: "泰国", en: "Thailand", slug: "th", productId: "2358", skuId: "2690", defaultCost: 4.75, tierRank: 1 },
  { key: "vn", zh: "越南", en: "Vietnam", slug: "vn", productId: "2359", skuId: "2691", defaultCost: 4.75, tierRank: 1 },
  { key: "ph", zh: "菲律宾", en: "Philippines", slug: "ph", productId: "2363", skuId: "2695", defaultCost: 4.75, tierRank: 1 },
  { key: "ru", zh: "俄罗斯", en: "Russia", slug: "ru", productId: "2342", skuId: "2674", defaultCost: 4.75, tierRank: 1 },
  // Tier 2: Global long-tail expansion regions (19)
  { key: "pt", zh: "葡萄牙", en: "Portugal", slug: "pt", productId: "2346", skuId: "2678", defaultCost: 4.75, tierRank: 2 },
  { key: "cl", zh: "智利", en: "Chile", slug: "cl", productId: "2350", skuId: "2682", defaultCost: 4.75, tierRank: 2 },
  { key: "id", zh: "印度尼西亚", en: "Indonesia", slug: "id", productId: "2351", skuId: "2683", defaultCost: 4.75, tierRank: 2 },
  { key: "it", zh: "意大利", en: "Italy", slug: "it", productId: "2352", skuId: "2684", defaultCost: 4.75, tierRank: 2 },
  { key: "sa", zh: "沙特", en: "Saudi Arabia", slug: "sa", productId: "2353", skuId: "2685", defaultCost: 4.75, tierRank: 2 },
  { key: "no", zh: "挪威", en: "Norway", slug: "no", productId: "2354", skuId: "2686", defaultCost: 4.75, tierRank: 2 },
  { key: "mx", zh: "墨西哥", en: "Mexico", slug: "mx", productId: "2355", skuId: "2687", defaultCost: 4.75, tierRank: 2 },
  { key: "nl", zh: "荷兰", en: "Netherlands", slug: "nl", productId: "2356", skuId: "2688", defaultCost: 4.75, tierRank: 2 },
  { key: "es", zh: "西班牙", en: "Spain", slug: "es", productId: "2362", skuId: "2694", defaultCost: 4.75, tierRank: 2 },
  { key: "ae", zh: "阿联酋", en: "UAE", slug: "ae", productId: "2364", skuId: "2696", defaultCost: 4.75, tierRank: 2 },
  { key: "ve", zh: "委内瑞拉", en: "Venezuela", slug: "ve", productId: "2366", skuId: "2698", defaultCost: 4.75, tierRank: 2 },
  { key: "ua", zh: "乌克兰", en: "Ukraine", slug: "ua", productId: "2367", skuId: "2699", defaultCost: 4.75, tierRank: 2 },
  { key: "co", zh: "哥伦比亚", en: "Colombia", slug: "co", productId: "2368", skuId: "2700", defaultCost: 4.75, tierRank: 2 },
  { key: "dk", zh: "丹麦", en: "Denmark", slug: "dk", productId: "2369", skuId: "2701", defaultCost: 4.75, tierRank: 2 },
  { key: "pl", zh: "波兰", en: "Poland", slug: "pl", productId: "2370", skuId: "2702", defaultCost: 4.75, tierRank: 2 },
  { key: "pe", zh: "秘鲁", en: "Peru", slug: "pe", productId: "2371", skuId: "2703", defaultCost: 4.75, tierRank: 2 },
  { key: "pk", zh: "巴基斯坦", en: "Pakistan", slug: "pk", productId: "2372", skuId: "2704", defaultCost: 4.75, tierRank: 2 },
  { key: "ch", zh: "瑞士", en: "Switzerland", slug: "ch", productId: "2373", skuId: "2705", defaultCost: 4.75, tierRank: 2 },
  { key: "be", zh: "比利时", en: "Belgium", slug: "be", productId: "2374", skuId: "2706", defaultCost: 4.75, tierRank: 2 },
]);

const COUNTRY_DEFINITIONS = Object.freeze([
  { key: "us", zh: "美国", aliases: ["美国", "美区"], en: "US", slug: "us" },
  { key: "jp", zh: "日本", aliases: ["日本", "日区"], en: "Japan", slug: "jp" },
  { key: "hk", zh: "香港", aliases: ["香港", "港区"], en: "Hong Kong", slug: "hk" },
  { key: "cn", zh: "中国", aliases: ["中国", "国区", "大陆"], en: "China", slug: "cn" },
  ...XIAMUID_PLAN1_COUNTRY_ITEMS.map((c) => ({
    key: c.key,
    zh: c.zh,
    aliases: [c.zh],
    en: c.en,
    slug: c.slug,
  })),
  { key: "mix", zh: "全球混合可改区", aliases: ["混合可改区", "混合"], en: "Global Region-Changeable", slug: "mix" },
]);

/**
 * Formats Apple ID titles strictly matching the storefront's Fig-1 style:
 *   new: `${countryZh}Apple ID | 无密保可改密 | 独享 | 新号 (已养号一周以上)`
 *   old: `${countryZh}Apple ID | 带密保可改密 | 独享 | 老号 (注册时间一年以上)${hasIcloud ? " 已开iCloud" : ""}`
 */
export function buildXiamuidAppleIdTitle({ countryZh, tier, hasIcloud = false, specialNote = "" }) {
  const safeCountry = String(countryZh || "").trim();
  const icloudSuffix = hasIcloud ? " 已开iCloud" : "";
  const extra = specialNote ? ` ${String(specialNote).trim()}` : "";
  if (tier === "new") {
    return `${safeCountry}Apple ID | 无密保可改密 | 独享 | 新号 (已养号一周以上)${icloudSuffix}${extra}`;
  }
  return `${safeCountry}Apple ID | 带密保可改密 | 独享 | 老号 (注册时间一年以上)${icloudSuffix}${extra}`;
}

export function buildXiamuidAppleIdShortDescription(tier) {
  return tier === "new"
    ? "【新Apple ID】自动发货 · 独享账号"
    : "【老Apple ID】自动发货 · 独享账号";
}

export function buildXiamuidAppleIdDescription({ countryZh, tier, hasIcloud = false }) {
  if (tier === "new") {
    return `独享${countryZh} Apple ID 账号（已养号一周以上），支持修改密码，自动发货，下单后立即查看账号信息。仅建议登录 App Store 下载应用，请勿登录系统 iCloud。`;
  }
  if (hasIcloud) {
    return `独享${countryZh} Apple ID 老号（注册时间一年以上，带密保可改密，已开 iCloud），支持修改密码与密保，自动发货，下单后立即查看账号信息。`;
  }
  return `独享${countryZh} Apple ID 老号（注册时间一年以上，带密保可改密），支持修改密码与密保，自动发货，下单后立即查看账号信息。`;
}

export function buildXiamuidAppleIdSubcategory(tier) {
  return tier === "new" ? "新Apple ID" : "老Apple ID";
}

export function buildXiamuidSkuCode({ tier, slug, hasIcloud = false }) {
  const tag = hasIcloud ? "IC" : tier === "new" ? "NEW" : "OLD";
  return `JL-AID-${tag}-${String(slug || "").toUpperCase()}`;
}

/**
 * Generates clean English metadata with ZERO CJK characters for `/en/products/*` SSR.
 */
export function buildXiamuidAppleIdEnMetadata({ countryEn, tier, hasIcloud = false }) {
  const safeCountry = String(countryEn || "Global").trim();
  const icloudTag = hasIcloud ? " (iCloud Enabled)" : "";
  if (tier === "new") {
    return {
      name: `${safeCountry} Apple ID | Dedicated | Password Changeable | Fresh Account (Aged 7+ Days)${icloudTag}`,
      short_description: "[New Apple ID] Instant Delivery · Dedicated Account",
      description: `Dedicated ${safeCountry} Apple ID account aged 7+ days. Supports password change and instant automated delivery.${hasIcloud ? " iCloud enabled." : " App Store download ready."}`,
    };
  }
  return {
    name: `${safeCountry} Apple ID | Security Q&A | Dedicated | Aged Account (1+ Year)${icloudTag}`,
    short_description: "[Aged Apple ID] Instant Delivery · Dedicated Account",
    description: `Dedicated aged ${safeCountry} Apple ID (registered 1+ year ago) with security questions for full password control and instant automated delivery.${hasIcloud ? " iCloud enabled." : " App Store download ready."}`,
  };
}

export function resolveXiamuidPricing(tier, unitCost, { hasIcloud = false } = {}) {
  const cost = Number(unitCost);
  if (!Number.isFinite(cost) || cost <= 0) return null;

  if (tier === "new") {
    if (cost <= XIAMUID_DEFAULT_NEW_MAX_COST) {
      return { salePrice: XIAMUID_DEFAULT_NEW_PRICE, maxUnitCost: XIAMUID_DEFAULT_NEW_MAX_COST };
    }
    const salePrice = Math.max(XIAMUID_DEFAULT_NEW_PRICE, Math.ceil(cost * 1.4));
    const maxUnitCost = Number((cost + 1.0).toFixed(2));
    return { salePrice: Number(salePrice.toFixed(2)), maxUnitCost };
  }

  if (hasIcloud && cost <= XIAMUID_DEFAULT_ICLOUD_OLD_MAX_COST) {
    return { salePrice: XIAMUID_DEFAULT_ICLOUD_OLD_PRICE, maxUnitCost: XIAMUID_DEFAULT_ICLOUD_OLD_MAX_COST };
  }

  if (cost <= XIAMUID_DEFAULT_OLD_MAX_COST) {
    return { salePrice: XIAMUID_DEFAULT_OLD_PRICE, maxUnitCost: XIAMUID_DEFAULT_OLD_MAX_COST };
  }

  const salePrice = Math.max(XIAMUID_DEFAULT_OLD_PRICE, Math.ceil(cost * 1.5));
  const maxUnitCost = Number((cost + 1.5).toFixed(2));
  return { salePrice: Number(salePrice.toFixed(2)), maxUnitCost };
}

function detectCountry(title) {
  const text = String(title || "");
  for (const def of COUNTRY_DEFINITIONS) {
    if (def.aliases.some((alias) => text.includes(alias))) {
      return def;
    }
  }
  return null;
}

function detectTier(title) {
  const text = String(title || "").toLowerCase();
  if (text.includes("19+") || text.includes("18+") || text.includes("年龄认证") || text.includes("小火箭") || text.includes("定制")) {
    return "special";
  }
  if (text.includes("新号") || text.includes("一周") || text.includes("无密保")) return "new";
  if (text.includes("老号") || text.includes("一年") || text.includes("半年") || text.includes("带密保") || text.includes("独享老号")) return "old";
  return null;
}

function detectHasIcloud(title) {
  const text = String(title || "").toLowerCase();
  return text.includes("已开icloud") || text.includes("开icloud") || text.includes("已开ic") || text.includes("icloud版");
}

function isDidipifaProtectedSlot(existingProducts, countryKey, tier, hasIcloud) {
  for (const prod of existingProducts || []) {
    const meta = prod?.metadata && typeof prod.metadata === "object" ? prod.metadata : {};
    const status = String(prod?.status ?? "").toLowerCase();
    if (status === "inactive" || status === "archived") continue;
    const isDidi = meta.supplier === "didipifa" || String(prod?.slug || "").startsWith("appleid-");
    if (!isDidi) continue;
    const existingCountry = detectCountry(String(prod?.name || ""));
    if (!existingCountry || existingCountry.key !== countryKey) continue;
    const existingTier = detectTier(String(prod?.name || ""));
    const existingIcloud = detectHasIcloud(String(prod?.name || ""));
    if (existingTier === tier && existingIcloud === hasIcloud) {
      return true;
    }
  }
  return false;
}

function resolveUpstreamLiveInfo(upstreamCatalogMap, item) {
  if (!upstreamCatalogMap || typeof upstreamCatalogMap.get !== "function") {
    return { liveCost: item.defaultCost, liveStock: null, available: true };
  }
  const prod = upstreamCatalogMap.get(String(item.productId));
  if (!prod) {
    return { liveCost: item.defaultCost, liveStock: 0, available: false };
  }
  const skus = Array.isArray(prod.skus) ? prod.skus : [];
  const matched = skus.find((s) => String(s?.id ?? "") === String(item.skuId) && s?.is_active !== false);
  if (!matched) {
    return { liveCost: item.defaultCost, liveStock: 0, available: false };
  }
  const statusStr = String(matched.stock_status ?? "").toLowerCase();
  const isOut = statusStr === "out_of_stock" || statusStr === "sold_out";
  const rawQty = Number(matched.stock_quantity ?? matched.stock ?? 0);
  const liveStock = isOut ? 0 : statusStr === "unlimited" || rawQty < 0 ? 999 : Number.isFinite(rawQty) ? Math.floor(rawQty) : 0;
  const rawCost = Number(matched.price_amount ?? matched.price ?? item.defaultCost);
  const liveCost = Number.isFinite(rawCost) && rawCost > 0 ? Number(rawCost.toFixed(2)) : item.defaultCost;
  return { liveCost, liveStock, available: !isOut };
}

/**
 * Pure planner for Plan 1 (exact 79 items):
 *   - 5 iCloud-enabled aged Apple IDs (¥15.80)
 *   - 37 countries × New Apple ID (¥6.80)
 *   - 37 countries × Old Apple ID (¥12.60)
 * Strictly preserves all existing Didipifa products and excludes Mainland China.
 */
export function buildPlan1XiamuidAppleIdCatalog({ existingProducts = [], upstreamCatalogMap = null } = {}) {
  const toCreate = [];
  const skipped = [];
  const existingSlugs = new Set((existingProducts || []).map((p) => String(p?.slug || "").toLowerCase()));

  const buildEntry = ({ item, tier, hasIcloud, sortOrder }) => {
    const slug = `appleid-${tier}-${item.slug}${hasIcloud ? "-icloud" : ""}`;
    if (existingSlugs.has(slug)) {
      skipped.push({ slug, productId: item.productId, skuId: item.skuId, reason: "slug_already_exists" });
      return;
    }
    if (isDidipifaProtectedSlot(existingProducts, item.key, tier, hasIcloud)) {
      skipped.push({ slug, productId: item.productId, skuId: item.skuId, reason: "covered_by_existing_didipifa" });
      return;
    }

    const live = resolveUpstreamLiveInfo(upstreamCatalogMap, item);
    if (upstreamCatalogMap && !live.available) {
      skipped.push({ slug, productId: item.productId, skuId: item.skuId, reason: "upstream_sku_unavailable" });
      return;
    }

    const pricing = resolveXiamuidPricing(tier, live.liveCost, { hasIcloud });
    if (!pricing) {
      skipped.push({ slug, productId: item.productId, skuId: item.skuId, reason: "invalid_pricing" });
      return;
    }

    const stock = live.liveStock === null ? 0 : Math.max(0, live.liveStock);
    const skuCode = buildXiamuidSkuCode({ tier, slug: item.slug, hasIcloud });
    const name = buildXiamuidAppleIdTitle({ countryZh: item.zh, tier, hasIcloud });
    const enMeta = buildXiamuidAppleIdEnMetadata({ countryEn: item.en, tier, hasIcloud });

    toCreate.push({
      slug,
      sku_code: skuCode,
      sku_title: hasIcloud ? "老号（注册一年以上·已开iCloud）" : tier === "new" ? "新号（已养号一周以上）" : "老号（注册一年以上·带密保）",
      name,
      short_description: buildXiamuidAppleIdShortDescription(tier),
      description: buildXiamuidAppleIdDescription({ countryZh: item.zh, tier, hasIcloud }),
      subcategory: buildXiamuidAppleIdSubcategory(tier),
      tier,
      has_icloud: hasIcloud,
      price: pricing.salePrice,
      stock,
      image_url: XIAMUID_DEFAULT_APPLE_ID_IMAGE_URL,
      sort_order: sortOrder,
      delivery_type: "automatic",
      supplier_product_id: item.productId,
      supplier_sku_id: item.skuId,
      supplier_cost: Number(live.liveCost.toFixed(2)),
      supplier_max_unit_cost: pricing.maxUnitCost,
      supplier_auto_purchase_enabled: false,
      metadata_en: enMeta,
    });
  };

  // 1) Table A: 5 iCloud-enabled aged Apple IDs (¥15.80)
  for (const item of XIAMUID_PLAN1_ICLOUD_ITEMS) {
    buildEntry({ item, tier: "old", hasIcloud: true, sortOrder: item.sortOrder });
  }

  // 2) Table B: 37 countries × New Apple ID (¥6.80)
  XIAMUID_PLAN1_COUNTRY_ITEMS.forEach((item, idx) => {
    buildEntry({ item, tier: "new", hasIcloud: false, sortOrder: 100 + idx });
  });

  // 3) Table B: 37 countries × Old Apple ID (¥12.60)
  XIAMUID_PLAN1_COUNTRY_ITEMS.forEach((item, idx) => {
    buildEntry({ item, tier: "old", hasIcloud: false, sortOrder: 200 + idx });
  });

  return { toCreate, skipped };
}

/**
 * Legacy dynamic diff planner retained for backward compatibility with existing tests/callers.
 */
export function planXiamuidAppleIdCatalogDiff({ existingProducts = [], upstreamProducts = [] }) {
  const toCreate = [];
  const skipped = [];
  const existingSlugs = new Set((existingProducts || []).map((p) => String(p?.slug || "").toLowerCase()));
  const plannedKeys = new Set();

  for (const item of upstreamProducts || []) {
    const rawTitle = String(item?.title || "");
    const isAuto = item?.isAuto === true;
    const stock = Number(item?.stock ?? 0);
    const cost = Number(item?.price ?? 0);
    const productId = String(item?.id ?? "").trim();
    const skuId = String(item?.skuId ?? item?.firstSkuId ?? "").trim();

    if (!isAuto || !Number.isFinite(stock) || stock <= 0 || !Number.isFinite(cost) || cost <= 0) {
      skipped.push({ productId, rawTitle, reason: "not_auto_or_out_of_stock" });
      continue;
    }
    if (!productId) {
      skipped.push({ productId, rawTitle, reason: "missing_product_id" });
      continue;
    }

    const country = detectCountry(rawTitle);
    const tier = detectTier(rawTitle);
    const hasIcloud = detectHasIcloud(rawTitle);

    if (!country || !tier || country.key === "cn") {
      skipped.push({ productId, rawTitle, reason: country?.key === "cn" ? "excluded_mainland_china" : "unrecognized_country_or_tier" });
      continue;
    }

    const slotKey = `${country.key}:${tier}:${hasIcloud ? "ic" : "std"}`;
    if (plannedKeys.has(slotKey)) {
      skipped.push({ productId, rawTitle, reason: "duplicate_slot_in_batch" });
      continue;
    }

    if (isDidipifaProtectedSlot(existingProducts, country.key, tier, hasIcloud)) {
      skipped.push({ productId, rawTitle, reason: "covered_by_existing_didipifa" });
      continue;
    }

    const slug = `appleid-${tier}-${country.slug}${hasIcloud ? "-icloud" : ""}`;
    if (existingSlugs.has(slug)) {
      skipped.push({ productId, rawTitle, reason: "slug_already_exists" });
      continue;
    }

    const pricing = resolveXiamuidPricing(tier, cost, { hasIcloud });
    if (!pricing) {
      skipped.push({ productId, rawTitle, reason: "invalid_pricing" });
      continue;
    }

    plannedKeys.add(slotKey);
    const enMeta = buildXiamuidAppleIdEnMetadata({
      countryEn: country.en,
      tier,
      hasIcloud,
    });

    toCreate.push({
      slug,
      name: buildXiamuidAppleIdTitle({ countryZh: country.zh, tier, hasIcloud }),
      short_description: buildXiamuidAppleIdShortDescription(tier),
      subcategory: buildXiamuidAppleIdSubcategory(tier),
      price: pricing.salePrice,
      stock: Math.floor(stock),
      delivery_type: "automatic",
      supplier_product_id: productId,
      supplier_sku_id: skuId || null,
      supplier_cost: Number(cost.toFixed(2)),
      supplier_max_unit_cost: pricing.maxUnitCost,
      supplier_auto_purchase_enabled: false,
      metadata_en: enMeta,
    });
  }

  return { toCreate, skipped };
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

function extractProjectRefFromUrl(urlString) {
  try {
    const host = new URL(urlString).hostname;
    return host.split(".")[0] || "";
  } catch {
    return "";
  }
}

async function runCli() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const statusArg = args.find((a) => a.startsWith("--status="));
  const targetStatus = statusArg ? statusArg.split("=")[1] : "draft";
  const confirmArg = args.find((a) => a.startsWith("--confirm-project="));
  const confirmProject = confirmArg ? confirmArg.split("=")[1].trim() : "";
  if (!["draft", "active"].includes(targetStatus)) {
    throw new Error("INVALID_STATUS: must be draft or active");
  }

  const env = {
    ...loadEnvFile("/www/jianlian-shop/.env.local"),
    ...loadEnvFile(path.resolve(".env.production.local")),
    ...loadEnvFile(path.resolve(".env.local")),
    ...process.env,
  };

  const baseUrl = (env.XIAMUID_API_BASE_URL || "https://xiamuid.com").replace(/\/+$/, "");
  const apiKey = (env.XIAMUID_API_KEY || "").trim();
  const apiSecret = (env.XIAMUID_API_SECRET || "").trim();
  const sbUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE;

  if (!sbUrl || !sbKey) {
    throw new Error("XIAMUID_CATALOG_SYNC_MISSING_SUPABASE_ENV");
  }
  if (apply) {
    const detectedRef = extractProjectRefFromUrl(sbUrl);
    if (!confirmProject || confirmProject !== detectedRef) {
      throw new Error(`PROJECT_REF_MISMATCH: pass --confirm-project=${detectedRef || "<project_ref>"} to apply`);
    }
  }

  let upstreamCatalogMap = null;
  if (apiKey && apiSecret) {
    upstreamCatalogMap = new Map();
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const parseRetryAfterMs = (res, attempt) => {
      const header = res.headers?.get?.("retry-after");
      if (header) {
        const secs = Number(header);
        if (Number.isFinite(secs) && secs > 0) return Math.min(Math.ceil(secs * 1_000), 60_000);
      }
      return Math.min(15_000 * attempt, 60_000);
    };
    const signedGet = async (pathWithQuery) => {
      const pathOnly = pathWithQuery.split("?")[0];
      const maxAttempts = 4;
      let lastError = null;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const timestamp = String(Math.floor(Date.now() / 1000));
          const { signature } = signDujiaoNextRequest({
            method: "GET",
            path: pathOnly,
            timestamp,
            rawBody: "",
            apiSecret,
          });
          const res = await fetch(`${baseUrl}${pathWithQuery}`, {
            headers: {
              Accept: "application/json",
              "Dujiao-Next-Api-Key": apiKey,
              "Dujiao-Next-Timestamp": timestamp,
              "Dujiao-Next-Signature": signature,
            },
            signal: AbortSignal.timeout(20_000),
          });
          if (res.ok) return res.json();
          if (res.status === 429 && attempt < maxAttempts) {
            await res.body?.cancel().catch(() => {});
            lastError = new Error(`Xiamuid GET ${pathWithQuery} HTTP 429`);
            await sleep(parseRetryAfterMs(res, attempt));
            continue;
          }
          if (res.status < 500 || attempt === maxAttempts) {
            throw new Error(`Xiamuid GET ${pathWithQuery} HTTP ${res.status}`);
          }
          await res.body?.cancel().catch(() => {});
          lastError = new Error(`Xiamuid GET ${pathWithQuery} HTTP ${res.status}`);
        } catch (err) {
          lastError = err;
          if (attempt === maxAttempts) throw err;
        }
        await sleep(2_000 * attempt);
      }
      throw lastError || new Error(`Xiamuid GET ${pathWithQuery} failed`);
    };

    const uniqueProductIds = Array.from(
      new Set([
        ...XIAMUID_PLAN1_ICLOUD_ITEMS.map((i) => i.productId),
        ...XIAMUID_PLAN1_COUNTRY_ITEMS.map((i) => i.productId),
      ])
    );
    for (let idx = 0; idx < uniqueProductIds.length; idx++) {
      const pid = uniqueProductIds[idx];
      if (idx > 0) await sleep(1_500);
      try {
        const data = await signedGet(`/api/v1/upstream/products/${encodeURIComponent(pid)}`);
        const prod = data.product ?? data.data?.product ?? data.data ?? data;
        if (prod && String(prod.id) === pid) {
          upstreamCatalogMap.set(pid, prod);
        }
      } catch (err) {
        console.warn(`[xiamuid-appleid-sync] Warn: failed to fetch live product #${pid}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  } else if (apply) {
    throw new Error("XIAMUID_CATALOG_SYNC_MISSING_API_ENV");
  }

  const sbRes = await fetch(
    `${sbUrl}/rest/v1/products?select=id,slug,name,status,metadata&limit=1000`,
    {
      headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` },
      signal: AbortSignal.timeout(15_000),
    }
  );
  if (!sbRes.ok) throw new Error(`Supabase GET products HTTP ${sbRes.status}`);
  const existingProducts = await sbRes.json();

  const plan = buildPlan1XiamuidAppleIdCatalog({ existingProducts, upstreamCatalogMap });
  console.log(
    JSON.stringify(
      {
        mode: apply ? "APPLY" : "DRY_RUN",
        plan: "PLAN_1_79_ITEMS",
        targetStatus,
        toCreateCount: plan.toCreate.length,
        skippedCount: plan.skipped.length,
        summary: {
          icloudOldCount: plan.toCreate.filter((i) => i.has_icloud).length,
          newTierCount: plan.toCreate.filter((i) => i.tier === "new").length,
          oldTierCount: plan.toCreate.filter((i) => i.tier === "old" && !i.has_icloud).length,
        },
        toCreate: plan.toCreate,
        skipped: plan.skipped,
      },
      null,
      2
    )
  );

  if (!apply) {
    console.log("[xiamuid-appleid-sync] Dry-run complete. Re-run with --apply --confirm-project=<ref> to persist.");
    return;
  }

  const catRes = await fetch(
    `${sbUrl}/rest/v1/categories?select=id,slug&slug=eq.apple-id`,
    {
      headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` },
      signal: AbortSignal.timeout(15_000),
    }
  );
  const cats = catRes.ok ? await catRes.json() : [];
  const categoryId = Array.isArray(cats) && cats[0]?.id ? cats[0].id : null;
  if (!categoryId) {
    throw new Error("APPLE_ID_CATEGORY_NOT_FOUND");
  }

  let createdProducts = 0;
  let createdSkus = 0;
  const nowIso = new Date().toISOString();
  for (const row of plan.toCreate) {
    const commonMeta = {
      subcategory: row.subcategory,
      fulfillment_source: "supplier",
      supplier: "xiamuid",
      supplier_product_id: row.supplier_product_id,
      supplier_sku: row.supplier_sku_id,
      supplier_sku_id: row.supplier_sku_id,
      supplier_currency: "CNY",
      supplier_cost: String(row.supplier_cost),
      supplier_cost_currency: "CNY",
      supplier_max_unit_cost: String(row.supplier_max_unit_cost),
      supplier_binding_status: "configured",
      supplier_auto_purchase_enabled: false,
      supplier_stock_snapshot: row.stock,
      supplier_stock_stale: false,
      supplier_stock_sync_status: "synced",
      supplier_stock_last_success_at: nowIso,
      en: row.metadata_en,
    };

    const insertRes = await fetch(`${sbUrl}/rest/v1/products`, {
      method: "POST",
      headers: {
        apikey: sbKey,
        Authorization: `Bearer ${sbKey}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        category_id: categoryId,
        slug: row.slug,
        name: row.name,
        short_description: row.short_description,
        description: row.description,
        image_url: row.image_url,
        price: row.price,
        stock: row.stock,
        has_skus: true,
        status: targetStatus,
        sort_order: row.sort_order,
        delivery_type: "automatic",
        metadata: commonMeta,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!insertRes.ok) {
      const errText = await insertRes.text().catch(() => "");
      console.error(`[xiamuid-appleid-sync] Failed to insert product ${row.slug}: HTTP ${insertRes.status} ${errText.slice(0, 200)}`);
      continue;
    }
    const insertedRows = await insertRes.json();
    const productRow = Array.isArray(insertedRows) ? insertedRows[0] : insertedRows;
    const newProductId = productRow?.id;
    if (!newProductId) {
      console.error(`[xiamuid-appleid-sync] Inserted product ${row.slug} missing id`);
      continue;
    }
    createdProducts += 1;

    const skuRes = await fetch(`${sbUrl}/rest/v1/product_skus`, {
      method: "POST",
      headers: {
        apikey: sbKey,
        Authorization: `Bearer ${sbKey}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        product_id: newProductId,
        sku_code: row.sku_code,
        sku_title: row.sku_title,
        combination_key: "default",
        price: row.price,
        stock: row.stock,
        status: targetStatus,
        delivery_type: "automatic",
        image_url: row.image_url,
        sort_order: 1,
        metadata: { ...commonMeta, website_product_id: newProductId },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!skuRes.ok) {
      const errText = await skuRes.text().catch(() => "");
      console.error(`[xiamuid-appleid-sync] Failed to insert SKU ${row.sku_code} for ${row.slug}: HTTP ${skuRes.status} ${errText.slice(0, 200)}`);
      continue;
    }
    createdSkus += 1;
  }

  console.log(
    `[xiamuid-appleid-sync] APPLY complete: products=${createdProducts}/${plan.toCreate.length}, skus=${createdSkus}/${plan.toCreate.length}`
  );
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("sync-xiamuid-apple-id-catalog.mjs")) {
  runCli().catch((err) => {
    console.error("[xiamuid-appleid-sync] FAILED", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
