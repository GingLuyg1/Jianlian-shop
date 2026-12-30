import "server-only";

import {
  CATALOG_DYNAMIC_PATTERNS,
  CATALOG_EXACT_EN_MAP,
  CATALOG_PHRASE_PAIRS,
} from "@/lib/i18n/dictionaries/catalog-products";
import { DYNAMIC_EN_PATTERNS } from "@/lib/i18n/dynamic-patterns";
import {
  convertCnyToUsd,
  DEFAULT_STOREFRONT_USDT_RATE,
  normalizeUsdtCnyRate,
} from "@/lib/i18n/storefront-currency";
import { resolvePublicDeliveryCopy } from "@/lib/products/delivery-and-stock";

function resolveSeoFallbackUsdtRate(override?: number | null): number {
  if (override !== null && override !== undefined && Number.isFinite(Number(override))) {
    return normalizeUsdtCnyRate(override, DEFAULT_STOREFRONT_USDT_RATE);
  }
  const envRate = Number(process.env.BITREFILL_USD_CNY_RATE ?? process.env.CNY_USDT_FIXED_RATE ?? "");
  return normalizeUsdtCnyRate(envRate, DEFAULT_STOREFRONT_USDT_RATE);
}

const EXTRA_SEO_EXACT_MAP: Record<string, string> = {
  "数字商品服务": "Digital Goods & Instant Auto-Delivery",
  "全部商品": "All Digital Products",
  "AI 会员充值": "AI Membership & Subscriptions",
  "数字 / 社媒账号": "Digital & Social Accounts",
  "数字账号": "Digital & Social Accounts",
  "礼品卡 / 充值卡": "Global Gift Cards & Top-Up PINs",
  "国际通讯卡": "Global SIM & eSIM Cards",
  "账号充值": "Account Top-Up & Credits",
  "实用工具": "Free Digital Utilities",
  "使用教程": "Guides & Tutorials",
};

const EXTRA_SEO_PHRASE_PAIRS: ReadonlyArray<[string, string]> = [
  ["系统自动直采发放，下单后自动发货", "Instant auto-delivery right after payment"],
  ["系统自动直发，下单后自动发货", "Instant auto-delivery right after payment"],
  ["下单后系统自动发货", "Instant auto-delivery upon payment"],
  ["下单后自动发货", "Instant auto-delivery upon payment"],
  ["系统自动直发", "Instant automated delivery"],
  ["自动发货 · 独享账号", "Instant Auto-Delivery · Private Account"],
  ["商品介绍", "Product overview: "],
  ["临时邮箱可能过期", "temporary mailbox may expire"],
  ["邮箱已绑定", "email linked"],
  ["邮箱绑定", "Email Linked"],
  ["独立稳定", "private and stable"],
  ["独享稳定", "private and stable"],
  ["注册老号", "aged account"],
  ["真人号资源", "real profile accounts"],
  ["真人号", "Real Profile"],
  ["已开启2FA", "2FA Enabled"],
  ["已开启 2FA", "2FA Enabled"],
  ["支持改密", "password changeable"],
  ["可改密", "password changeable"],
  ["包首登", "first-login guaranteed"],
  ["自动发货", "Instant Delivery"],
  ["质保订阅", "Warranty Subscription"],
  ["成品号", "Ready Account"],
  ["独享", "Private"],
  ["带密保可改密", "Security Q&A · Password Changeable"],
  ["老号", "Aged Account"],
  ["资源", "resources"],
  ["粉丝", "Followers"],
  ["美国", "US"],
  ["英国", "UK"],
  ["日本", "Japan"],
  ["土耳其", "Turkey"],
  ["西班牙", "Spain"],
  ["越南", "Vietnam"],
  ["德国", "Germany"],
  ["新加坡", "Singapore"],
  ["香港", "Hong Kong"],
  ["台湾", "Taiwan"],
  ["微软邮箱", "Microsoft Outlook Email"],
  ["已启用", "Enabled"],
  ["带2FA", "with 2FA"],
  ["无2FA", "No 2FA"],
  ["关联有", "Linked with "],
  ["账号", "Account"],
  ["卡付", "Card-Billed"],
  ["（已售罄）", " (Out of Stock)"],
  ["国际通讯卡", "Global SIM & eSIM"],
  ["漫游流量", "Roaming Data"],
  ["全球流量", "Global Data"],
  ["中国香港", "Hong Kong"],
  ["中国澳门", "Macau"],
  ["中国台湾", "Taiwan"],
  ["澳大利亚", "Australia"],
  ["巴基斯坦", "Pakistan"],
  ["马来西亚", "Malaysia"],
  ["菲律宾", "Philippines"],
  ["墨西哥", "Mexico"],
  ["新西兰", "New Zealand"],
  ["意大利", "Italy"],
  ["加拿大", "Canada"],
  ["奥地利", "Austria"],
  ["大洋洲", "Oceania"],
  ["非香港出口", "Non-HK Exit IP"],
  ["非港出口", "Non-HK Exit IP"],
  ["不建议直连", "not recommended for direct"],
  ["标准 GSMA eSIM 二维码", "Standard GSMA eSIM QR Code"],
  ["人工极速发码", "Fast Manual QR Delivery"],
  ["人工发码", "Manual QR Delivery"],
  ["自动秒发", "Instant Auto-Delivery"],
  ["多规格可选", "Multiple Options"],
  ["免费收短信", "Free SMS Receiving"],
  ["收短信", "SMS Receiving"],
  ["话费代充", "Mobile Top-Up"],
  ["无密保", "No Security Q&A"],
  ["含密保", "With Security Q&A"],
  ["按需定制", "Custom Order"],
  ["半年老号", "6-Month Aged"],
  ["一周新号", "1-Week Fresh"],
  ["小火箭", "Shadowrocket"],
  ["免实名", "No KYC"],
  ["无月租", "No Monthly Fee"],
  ["预付卡", "Prepaid Card"],
  ["储值卡", "Top-Up Card"],
  ["流量卡", "Data Plan"],
  ["半年卡", "6-Month Plan"],
  ["年卡", "Annual Plan"],
  ["季卡", "Quarterly Plan"],
  ["月卡", "Monthly Plan"],
  ["日卡", "Daily Plan"],
  ["满7天", "7d+ Aged"],
  ["韩国", "South Korea"],
  ["法国", "France"],
  ["瑞士", "Switzerland"],
  ["希腊", "Greece"],
  ["沙特", "Saudi Arabia"],
  ["巴西", "Brazil"],
  ["泰国", "Thailand"],
  ["印尼", "Indonesia"],
  ["印度", "India"],
  ["荷兰", "Netherlands"],
  ["瑞典", "Sweden"],
  ["欧洲", "Europe"],
  ["亚洲", "Asia"],
  ["美洲", "Americas"],
  ["中东", "Middle East"],
  ["全球", "Global"],
  ["保号", "Keep-Number"],
  ["出口", "Exit IP"],
  ["可开", "Works with"],
  ["支持", "Supports"],
  ["直连", "Direct Access"],
  ["随机", "Random"],
  ["天", " Days"],
];

const COMBINED_SEO_PHRASE_PAIRS: ReadonlyArray<[string, string]> = [
  ...EXTRA_SEO_PHRASE_PAIRS,
  ...CATALOG_PHRASE_PAIRS,
].sort((a, b) => b[0].length - a[0].length);

function replacePhraseWithSafeSpacing(source: string, zh: string, en: string): string {
  if (!zh || !source.includes(zh)) return source;
  const parts = source.split(zh);
  let out = parts[0];
  for (let i = 1; i < parts.length; i += 1) {
    const nextPart = parts[i];
    const trimmedEn = en.trim();
    if (!trimmedEn) {
      out += nextPart;
      continue;
    }
    const prevChar = out.slice(-1);
    const nextChar = nextPart.charAt(0);
    const needsLeadingSpace = /[A-Za-z0-9)]$/.test(prevChar) && /^[A-Za-z0-9(]/.test(trimmedEn);
    const needsTrailingSpace = /[A-Za-z0-9)]$/.test(trimmedEn) && /^[A-Za-z0-9(]/.test(nextChar);
    out += `${needsLeadingSpace ? " " : ""}${trimmedEn}${needsTrailingSpace ? " " : ""}${nextPart}`;
  }
  return out;
}

/**
 * Pure server-side translator that reuses the storefront's English catalog dictionary
 * and dynamic pattern rules to produce clean English SEO titles, descriptions, and JSON-LD.
 */
export function translateSeoTextToEnglish(raw: string | null | undefined): string {
  const input = String(raw ?? "")
    .replace(/[\u200B-\u200D\uFEFF\uFE0F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!input) return "";

  if (EXTRA_SEO_EXACT_MAP[input]) return EXTRA_SEO_EXACT_MAP[input];
  if (CATALOG_EXACT_EN_MAP[input]) return CATALOG_EXACT_EN_MAP[input];

  for (const rule of [...CATALOG_DYNAMIC_PATTERNS, ...DYNAMIC_EN_PATTERNS]) {
    const match = input.match(rule.pattern);
    if (match) {
      return rule.replace(match, (seg) => translateSeoTextToEnglish(seg));
    }
  }

  let out = input;
  for (const [zh, en] of COMBINED_SEO_PHRASE_PAIRS) {
    if (zh && out.includes(zh)) {
      out = replacePhraseWithSafeSpacing(out, zh, en);
    }
  }

  return out
    .replace(/(\d{4})年/g, "$1")
    .replace(/(\d+)年/g, "$1-Year")
    .replace(/，/g, ", ")
    .replace(/。/g, ". ")
    .replace(/；/g, "; ")
    .replace(/：/g, ": ")
    .replace(/、/g, ", ")
    .replace(/（/g, " (")
    .replace(/）/g, ") ")
    .replace(/【/g, "[")
    .replace(/】/g, "] ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/[｜|]\s*[｜|]+/g, "|")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Display-only USD/USDT conversion hint for SEO metadata and SSR summaries,
 * synced with the backend daily Binance C2C rate.
 * Never affects backend order pricing or settlement amounts.
 */
export function formatApproxUsdtHint(
  cnyPrice: number | null | undefined,
  usdtRate?: number | null
): string | null {
  const price = Number(cnyPrice);
  if (!Number.isFinite(price) || price <= 0) return null;
  const safeRate = resolveSeoFallbackUsdtRate(usdtRate);
  const usd = convertCnyToUsd(price, safeRate);
  return `$${usd.toFixed(2)} USDT`;
}

function pickPublicEnOverride(metadata: unknown): {
  name?: string;
  short_description?: string;
  description?: string;
} | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const en = (metadata as Record<string, unknown>).en;
  if (!en || typeof en !== "object" || Array.isArray(en)) return null;
  const rec = en as Record<string, unknown>;
  const out: { name?: string; short_description?: string; description?: string } = {};
  if (typeof rec.name === "string" && rec.name.trim()) out.name = rec.name.trim();
  if (typeof rec.short_description === "string" && rec.short_description.trim()) {
    out.short_description = rec.short_description.trim();
  }
  if (typeof rec.description === "string" && rec.description.trim()) {
    out.description = rec.description.trim();
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function buildEnglishProductSeoTitle(
  name: string,
  isSoldOut = false,
  deliveryType?: string | null,
  metadata?: unknown
): string {
  const enOverride = pickPublicEnOverride(metadata);
  const translated = enOverride?.name || translateSeoTextToEnglish(name) || name;
  const base = translated.replace(/\s*\(Out of Stock\)\s*$/i, "").trim();
  const hasExplicitDelivery = Boolean(deliveryType || metadata);
  const deliverySuffix = hasExplicitDelivery
    ? resolvePublicDeliveryCopy({ deliveryType, metadata }).enTitleSuffix
    : " — USDT & Instant Delivery";
  const suffix = isSoldOut ? " (Out of Stock)" : deliverySuffix;
  const combined = `${base}${suffix}`;
  return combined.length <= 140 ? combined : `${base.slice(0, 125).trim()}…`;
}

/**
 * Detect whether a string still contains substantial CJK characters after translation.
 * Used to guarantee English product pages (/en/products/*) never leak Chinese prose
 * into titles, meta descriptions, JSON-LD, or SSR semantic summaries.
 */
export function hasSignificantCjkText(value: string | null | undefined): boolean {
  const s = String(value ?? "").trim();
  if (!s) return false;
  const cjkMatches = s.match(/[\u3400-\u9FFF\uF900-\uFAFF]/g);
  if (!cjkMatches || cjkMatches.length === 0) return false;
  if (cjkMatches.length >= 6) return true;
  const nonSpaceLen = s.replace(/\s+/g, "").length;
  return nonSpaceLen > 0 && cjkMatches.length / nonSpaceLen > 0.1;
}

export function buildCleanEnglishProductSummary(input: {
  name: string;
  categoryPath?: string;
  sku?: string | null;
  price?: number | null;
  lowPrice?: number | null;
  highPrice?: number | null;
  optionCount?: number;
  stockCount?: number;
  deliveryType?: string | null;
  metadata?: unknown;
  usdtRate?: number | null;
}): string {
  const translatedName = translateSeoTextToEnglish(input.name) || "";
  const safeName =
    translatedName && !hasSignificantCjkText(translatedName)
      ? translatedName
      : input.sku
        ? `Digital Product (${input.sku})`
        : "Global Digital Product";
  const translatedCat = input.categoryPath ? translateSeoTextToEnglish(input.categoryPath) : "";
  const safeCat = translatedCat && !hasSignificantCjkText(translatedCat) ? translatedCat : "Digital Goods";
  const deliveryCopy = resolvePublicDeliveryCopy({
    deliveryType: input.deliveryType,
    metadata: input.metadata,
  });
  const rate = resolveSeoFallbackUsdtRate(input.usdtRate);
  const priceText = (() => {
    if (
      input.lowPrice !== null &&
      input.lowPrice !== undefined &&
      input.highPrice !== null &&
      input.highPrice !== undefined &&
      Number.isFinite(input.lowPrice) &&
      Number.isFinite(input.highPrice) &&
      input.highPrice > input.lowPrice
    ) {
      const lowUsd = convertCnyToUsd(input.lowPrice, rate).toFixed(2);
      const highUsd = convertCnyToUsd(input.highPrice, rate).toFixed(2);
      return `Prices range from $${lowUsd} to $${highUsd} USDT`;
    }
    const hint = formatApproxUsdtHint(input.price, input.usdtRate);
    return hint ? `Price: ${hint} (USD)` : "";
  })();
  const optionText =
    input.optionCount && input.optionCount > 1
      ? `Choose from ${input.optionCount} available plans/options.`
      : "";
  const stockText =
    typeof input.stockCount === "number"
      ? input.stockCount > 0
        ? `In stock (${input.stockCount} available).`
        : "Currently out of stock."
      : "";
  const skuText = input.sku ? `Catalog SKU: ${input.sku}.` : "";

  return [
    `Buy ${safeName} (${safeCat}) on Jianlian Shop.`,
    skuText,
    priceText ? `${priceText}.` : "",
    optionText,
    stockText,
    deliveryCopy.ssrSummarySentenceEn,
    "Pay securely with USDT (BEP20/TRC20), Alipay, or WeChat Pay.",
  ]
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildEnglishProductSeoDescription(input: {
  name: string;
  shortDescription?: string | null;
  description?: string | null;
  categoryPath?: string;
  price?: number;
  deliveryType?: string | null;
  metadata?: unknown;
  usdtRate?: number | null;
}): string {
  const enOverride = pickPublicEnOverride(input.metadata);
  const translatedName = enOverride?.name || translateSeoTextToEnglish(input.name) || "";
  const enName =
    translatedName && !hasSignificantCjkText(translatedName) ? translatedName : "Jianlian Digital Product";
  const rawDesc = enOverride?.short_description || enOverride?.description || input.shortDescription || input.description || "";
  const translatedDesc = enOverride?.short_description || enOverride?.description ? rawDesc : translateSeoTextToEnglish(rawDesc);
  const enDesc =
    translatedDesc && !hasSignificantCjkText(translatedDesc) ? translatedDesc : "";
  const usdHint = formatApproxUsdtHint(input.price, input.usdtRate);
  const deliveryLabel = resolvePublicDeliveryCopy({
    deliveryType: input.deliveryType,
    metadata: input.metadata,
  }).metaDeliveryLabelEn;
  const translatedCat = input.categoryPath ? translateSeoTextToEnglish(input.categoryPath) : "";
  const catText = translatedCat && !hasSignificantCjkText(translatedCat) ? translatedCat : "";

  const parts = [
    `Buy ${enName} on Jianlian Shop.`,
    usdHint ? `Price: ${usdHint} (USD).` : "",
    `${deliveryLabel} · Pay with USDT (BEP20/TRC20), Alipay or WeChat Pay.`,
    catText ? `Category: ${catText}.` : "",
    enDesc && enDesc !== enName ? enDesc : "",
  ].filter(Boolean);

  return parts.join(" ").replace(/\s+/g, " ").trim().slice(0, 160);
}
