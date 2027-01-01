/**
 * White-label Official Digital Receipt builder & plain-text formatter.
 *
 * Pure module consuming already-authorized order data (customer order detail,
 * verified order-query result, or admin order drawer). Never exposes upstream
 * supplier names, supplier order numbers, cost prices, or plaintext redemption
 * codes/PINs.
 */

import { toPublicMerchantSku } from "../products/public-slug.mjs";

export const RECEIPT_MERCHANT = Object.freeze({
  name: "Jianlian Digital",
  website: "https://www.jianlian.shop",
  supportEmail: "Xilu@jianlian.shop",
});

const UPSTREAM_LEAK_RE =
  /(?<![a-z0-9])(?:bitrefill|5sim|fivesim|fivemail|5mail|kuajingzy|didipifa|xingxuan|xiamuid|tigeracc|5ee\.ee|hanfolk|daju|wesub|bfr|simcardhome|snpay|liuhaoyi)(?![a-z0-9])|(?<![a-z0-9])(?:sch|fvm)[-_:]|星选(?:\s*AI)?|下木(?:供应链)?|泰格|老虎网|[滴嘀]{2}批发|跨境之源|跨境资源|大橘|SIM\s*卡之家|德云付|六号易/gi;

const ELIGIBLE_PAYMENT_STATUSES = new Set(["paid", "partially_refunded", "refunded"]);
const INELIGIBLE_ORDER_STATUSES = new Set(["pending_payment", "cancelled", "expired"]);

const BRAND_RULES = [
  { re: /google\s*play|谷歌\s*play|google-play/i, label: "Google Play Gift Card", isGiftCard: true },
  {
    re: /(?:apple|itunes|app\s*store|苹果).*(?:礼品卡|充值卡|gift\s*card)|(?:itunes|apple-gift|app-store)/i,
    label: "Apple App Store & iTunes Gift Card",
    isGiftCard: true,
  },
  { re: /steam/i, label: "Steam Wallet Gift Card", isGiftCard: true },
  { re: /playstation|\bpsn\b/i, label: "PlayStation Store Gift Card", isGiftCard: true },
  { re: /xbox|game\s*pass/i, label: "Xbox / Microsoft Gift Card", isGiftCard: true },
  { re: /nintendo|任天堂|eshop/i, label: "Nintendo eShop Gift Card", isGiftCard: true },
  { re: /amazon|亚马逊/i, label: "Amazon Gift Card", isGiftCard: true },
  { re: /netflix|奈飞/i, label: "Netflix Gift Card", isGiftCard: true },
  { re: /airbnb|爱彼迎/i, label: "Airbnb Gift Card", isGiftCard: true },
  { re: /minecraft|我的世界|minecoin/i, label: "Minecraft Gift Card", isGiftCard: true },
  { re: /blizzard|battle\.?net|暴雪|战网/i, label: "Blizzard Battle.net Gift Card", isGiftCard: true },
  { re: /twitch/i, label: "Twitch Gift Card", isGiftCard: true },
  {
    re: /(?:openai|chatgpt).*(?:礼品卡|充值卡|gift\s*card)|openai-gift/i,
    label: "OpenAI Official Gift Card",
    isGiftCard: true,
  },
  { re: /roblox|罗布乐思|robux/i, label: "Roblox Gift Card", isGiftCard: true },
  { re: /valorant|无畏契约|瓦罗兰特|riot\s*(?:pin|points|gift)|拳头点卡/i, label: "Valorant / Riot Games Prepaid Card", isGiftCard: true },
  { re: /uber\s*eats/i, label: "Uber Eats Gift Card", isGiftCard: true },
  { re: /\buber\b|优步/i, label: "Uber Gift Card", isGiftCard: true },
  { re: /doordash|多达外卖/i, label: "DoorDash Gift Card", isGiftCard: true },
  { re: /walmart|沃尔玛/i, label: "Walmart Gift Card", isGiftCard: true },
  { re: /shopee|虾皮/i, label: "Shopee Gift Card", isGiftCard: true },
  { re: /nord\s*vpn/i, label: "NordVPN Official Subscription Code", isGiftCard: true },
  { re: /flight\s*gift/i, label: "Flightgift Airline Travel Gift Card", isGiftCard: true },
  {
    re: /discord.*(?:nitro|礼品卡|充值卡|gift\s*card)|discord-(?:nitro|gift)/i,
    label: "Discord Nitro Gift Card",
    isGiftCard: true,
  },
  { re: /apple\s*id|苹果\s*id/i, label: "Apple ID Digital Account", isGiftCard: false },
  { re: /chatgpt|openai/i, label: "ChatGPT Digital Membership", isGiftCard: false },
  { re: /claude/i, label: "Claude Digital Membership", isGiftCard: false },
  { re: /gemini/i, label: "Google Gemini Digital Membership", isGiftCard: false },
  { re: /grok/i, label: "Grok Digital Membership", isGiftCard: false },
  { re: /global-sms-verification|temp-phone|全球接码|临时号码/i, label: "Global SMS Verification Service", isGiftCard: false },
  { re: /api-otp|接码邮箱/i, label: "API Email Verification Service", isGiftCard: false },
  {
    re: /(?:实体卡|三合一|转\s*e-?sim|支持\s*e-?sim|可转\s*e-?sim|邮寄|寄出).*(?:sim|e-?sim|giffgaff|手机卡|电话卡)|(?:sim|e-?sim|giffgaff|手机卡|电话卡).*(?:实体卡|三合一|转\s*e-?sim|支持\s*e-?sim|可转\s*e-?sim|邮寄|寄出)/i,
    label: "International SIM / Top-Up Service",
    isGiftCard: false,
  },
  { re: /(?:^|[\s_-])e-?sim(?:-|[\s_]|$)|(?:旅行|旅游|国际|流量|数据)\s*e-?sim/i, label: "International Travel Data eSIM", isGiftCard: false },
  { re: /giffgaff|sim\s*卡|esim|话费充值|telekom|\bo2\b|amaysim|kena/i, label: "International SIM / Top-Up Service", isGiftCard: false },
];

const REGION_RULES = [
  { re: /美国|美区|\busa\b|\bunited[\s-]?states\b|(?:^|[\s(-])us(?:$|[\s)-])/i, label: "United States (US)" },
  { re: /日本|日区|\bjapan\b|(?:^|[\s(-])jp(?:$|[\s)-])/i, label: "Japan (JP)" },
  { re: /中国香港|香港|港区|\bhong[\s-]?kong\b|(?:^|[\s(-])hk(?:$|[\s)-])/i, label: "Hong Kong (HK)" },
  { re: /中国台湾|台湾|台区|\btaiwan\b|(?:^|[\s(-])tw(?:$|[\s)-])/i, label: "Taiwan (TW)" },
  { re: /英国|英区|\bunited[\s-]?kingdom\b|\buk\b|(?:^|[\s(-])gb(?:$|[\s)-])/i, label: "United Kingdom (UK)" },
  { re: /土耳其|土区|\bturkey\b|\bturkiye\b|(?:^|[\s(-])tr(?:$|[\s)-])/i, label: "Turkey (TR)" },
  { re: /新加坡|\bsingapore\b|(?:^|[\s(-])sg(?:$|[\s)-])/i, label: "Singapore (SG)" },
  { re: /韩国|韩区|\bkorea\b|(?:^|[\s(-])kr(?:$|[\s)-])/i, label: "South Korea (KR)" },
  { re: /德国|\bgermany\b|(?:^|[\s(-])de(?:$|[\s)-])/i, label: "Germany (DE)" },
  { re: /法国|\bfrance\b|(?:^|[\s(-])fr(?:$|[\s)-])/i, label: "France (FR)" },
  { re: /加拿大|\bcanada\b|(?:^|[\s(-])ca(?:$|[\s)-])/i, label: "Canada (CA)" },
  { re: /澳大利亚|澳洲|\baustralia\b|(?:^|[\s(-])au(?:$|[\s)-])/i, label: "Australia (AU)" },
  { re: /新西兰|\bnew[\s-]?zealand\b|(?:^|[\s(-])nz(?:$|[\s)-])/i, label: "New Zealand (NZ)" },
  { re: /巴西|\bbrazil\b|(?:^|[\s(-])br(?:$|[\s)-])/i, label: "Brazil (BR)" },
  { re: /墨西哥|\bmexico\b|(?:^|[\s(-])mx(?:$|[\s)-])/i, label: "Mexico (MX)" },
  { re: /印度尼西亚|印尼|\bindonesia\b|(?:^|[\s(-])id(?:$|[\s)-])/i, label: "Indonesia (ID)" },
  { re: /印度|\bindia\b|(?:^|[\s(-])in(?:$|[\s)-])/i, label: "India (IN)" },
  { re: /马来西亚|\bmalaysia\b|(?:^|[\s(-])my(?:$|[\s)-])/i, label: "Malaysia (MY)" },
  { re: /泰国|\bthailand\b|(?:^|[\s(-])th(?:$|[\s)-])/i, label: "Thailand (TH)" },
  { re: /越南|\bvietnam\b|(?:^|[\s(-])vn(?:$|[\s)-])/i, label: "Vietnam (VN)" },
  { re: /西班牙|\bspain\b|(?:^|[\s(-])es(?:$|[\s)-])/i, label: "Spain (ES)" },
  { re: /意大利|\bitaly\b|(?:^|[\s(-])it(?:$|[\s)-])/i, label: "Italy (IT)" },
  { re: /荷兰|\bnetherlands\b|(?:^|[\s(-])nl(?:$|[\s)-])/i, label: "Netherlands (NL)" },
  { re: /波兰|\bpoland\b|(?:^|[\s(-])pl(?:$|[\s)-])/i, label: "Poland (PL)" },
  { re: /瑞士|\bswitzerland\b|(?:^|[\s(-])ch(?:$|[\s)-])/i, label: "Switzerland (CH)" },
  { re: /欧洲|欧服|\beurope\b|(?:^|[\s(-])eu(?:$|[\s)-])/i, label: "Europe (EU)" },
  { re: /全球|国际|\bglobal\b|\binternational\b/i, label: "Global" },
];

const DENOMINATION_CODE_RE =
  /\b(\d+(?:,\d{3})*(?:\.\d+)?)\s*(USD|JPY|EUR|GBP|HKD|TWD|SGD|KRW|TRY|CAD|AUD|NZD|BRL|MXN|INR|IDR|THB|MYR|VND|PLN|CHF|AED|SAR|ZAR)\b/i;
const DENOMINATION_SYMBOL_RE = /([$€£¥₺₹])\s*(\d+(?:,\d{3})*(?:\.\d+)?)/;
const DENOMINATION_ZH_RE = /(\d+(?:,\d{3})*(?:\.\d+)?)\s*(美元|美金|日元|日圆|欧元|英镑|港币|港元|新台币|台币|新元|新加坡元|韩元|里拉|加元|澳元|卢比)/;

const CURRENCY_TOKEN_PATTERN =
  "(USD|JPY|EUR|GBP|HKD|TWD|SGD|KRW|TRY|CAD|AUD|NZD|BRL|MXN|INR|IDR|THB|MYR|VND|PLN|CHF|AED|SAR|ZAR|美元|美金|日元|日圆|欧元|英镑|港币|港元|新台币|台币|新元|新加坡元|韩元|里拉|加元|澳元|卢比)";

const SPLIT_ZH_COUNT_RE = new RegExp(
  `(?:配发|拆发|实发|发放|发货|发出|升级配发|等值配发)?\\s*(\\d{1,3})\\s*(?:张|份|枚|个)\\s*(?:面值|面额)?\\s*(?:([$€£¥₺₹])\\s*)?(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s*${CURRENCY_TOKEN_PATTERN}?`,
  "gi"
);
const SPLIT_EN_QTY_FIRST_RE = new RegExp(
  `\\b(\\d{1,3})\\s*[×xX*]\\s*(?:([$€£¥₺₹])\\s*)?(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s*${CURRENCY_TOKEN_PATTERN}?`,
  "gi"
);
const SPLIT_DENOM_FIRST_RE = new RegExp(
  `(?:([$€£¥₺₹])\\s*)?(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s*${CURRENCY_TOKEN_PATTERN}\\s*[×xX*]\\s*(\\d{1,3})\\b`,
  "gi"
);

const ZH_CURRENCY_MAP = Object.freeze({
  美元: "USD",
  美金: "USD",
  日元: "JPY",
  日圆: "JPY",
  欧元: "EUR",
  英镑: "GBP",
  港币: "HKD",
  港元: "HKD",
  新台币: "TWD",
  台币: "TWD",
  新元: "SGD",
  新加坡元: "SGD",
  韩元: "KRW",
  里拉: "TRY",
  加元: "CAD",
  澳元: "AUD",
  卢比: "INR",
});

const SYMBOL_CURRENCY_MAP = Object.freeze({
  $: "USD",
  "€": "EUR",
  "£": "GBP",
  "₺": "TRY",
  "₹": "INR",
});

/**
 * Escapes HTML special characters so untrusted strings can never inject markup.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function escapeReceiptHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripUpstreamMentions(text) {
  return String(text ?? "")
    .replace(UPSTREAM_LEAK_RE, "")
    .replace(/\s*[（(]\s*g_(?:api|account)_[a-z0-9_-]+\s*[)）]\s*/gi, " ")
    .replace(/(^|\s)_+|_+(\s|$)/g, "$1$2")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function toMoneyNumber(value) {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100) / 100;
}

/**
 * Formats an ISO or Date timestamp into `YYYY-MM-DD HH:mm:ss UTC`.
 *
 * @param {string | Date | null | undefined} value
 * @returns {string}
 */
export function formatUtcTimestamp(value) {
  if (!value) return "N/A";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "N/A";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} UTC`;
}

function parseNumericAmount(raw) {
  const cleaned = String(raw ?? "").replace(/,/g, "").trim();
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function formatDenominationNumber(value) {
  if (!Number.isFinite(value) || value <= 0) return "";
  if (Math.abs(value - Math.round(value)) < 1e-6) {
    return String(Math.round(value));
  }
  return Number(value.toFixed(2)).toString();
}

function formatDenominationWithCommas(value) {
  if (!Number.isFinite(value) || value <= 0) return "";
  if (Math.abs(value - Math.round(value)) < 1e-6) {
    return Math.round(value).toLocaleString("en-US");
  }
  return Number(value.toFixed(2)).toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function resolveCurrencyCode(rawToken, rawSymbol = "", regionLabel = "", fallbackCurrency = "") {
  const token = String(rawToken ?? "").trim();
  if (token) {
    if (ZH_CURRENCY_MAP[token]) return ZH_CURRENCY_MAP[token];
    if (/^[A-Za-z]{3}$/.test(token)) return token.toUpperCase();
  }
  const sym = String(rawSymbol ?? "").trim();
  if (sym) {
    if (sym === "¥") {
      if (regionLabel.includes("Japan") || fallbackCurrency === "JPY") return "JPY";
      return "";
    }
    return SYMBOL_CURRENCY_MAP[sym] || "";
  }
  return "";
}

function parseDenominationParts(text, regionLabel = "", fallbackCurrency = "") {
  const input = String(text ?? "");
  const codeMatch = input.match(DENOMINATION_CODE_RE);
  if (codeMatch) {
    const value = parseNumericAmount(codeMatch[1]);
    const currency = codeMatch[2].toUpperCase();
    if (value !== null) {
      return {
        value,
        rawValue: codeMatch[1],
        currency,
        label: `${codeMatch[1]} ${currency}`,
      };
    }
  }
  const zhMatch = input.match(DENOMINATION_ZH_RE);
  if (zhMatch) {
    const value = parseNumericAmount(zhMatch[1]);
    const currency = ZH_CURRENCY_MAP[zhMatch[2]] || "";
    if (value !== null) {
      return {
        value,
        rawValue: zhMatch[1],
        currency,
        label: currency ? `${zhMatch[1]} ${currency}` : zhMatch[1],
      };
    }
  }
  const symMatch = input.match(DENOMINATION_SYMBOL_RE);
  if (symMatch) {
    const sym = symMatch[1];
    const value = parseNumericAmount(symMatch[2]);
    if (value !== null) {
      if (sym === "¥") {
        if (regionLabel.includes("Japan") || fallbackCurrency === "JPY") {
          return {
            value,
            rawValue: symMatch[2],
            currency: "JPY",
            label: `${symMatch[2]} JPY`,
          };
        }
        return null;
      }
      const currency = SYMBOL_CURRENCY_MAP[sym] || "";
      return {
        value,
        rawValue: symMatch[2],
        currency,
        label: currency ? `${symMatch[2]} ${currency}` : `${sym}${symMatch[2]}`,
      };
    }
  }
  return null;
}

function extractDenomination(text, regionLabel = "") {
  return parseDenominationParts(text, regionLabel)?.label ?? "";
}

/**
 * Extracts structured equivalent split candidates from a delivery note without
 * ever copying or interpolating raw delivery note prose into receipt output.
 *
 * @param {string | null | undefined} note
 * @param {string} [regionLabel]
 * @param {string} [fallbackCurrency]
 * @returns {Array<{ quantity: number; unitValue: number; currency: string; unitDenomination: string }>}
 */
export function parseSplitFulfillmentCandidatesFromNote(note, regionLabel = "", fallbackCurrency = "") {
  const text = String(note ?? "").trim();
  if (!text) return [];

  const candidates = [];
  const pushCandidate = (qtyRaw, valueRaw, currencyToken, symbolToken) => {
    const quantity = Math.trunc(Number(qtyRaw));
    const unitValue = parseNumericAmount(valueRaw);
    const currency = resolveCurrencyCode(currencyToken, symbolToken, regionLabel, fallbackCurrency);
    if (!Number.isInteger(quantity) || quantity <= 1 || quantity > 100) return;
    if (unitValue === null || !currency) return;
    candidates.push({
      quantity,
      unitValue,
      currency,
      unitDenomination: `${formatDenominationNumber(unitValue)} ${currency}`,
    });
  };

  for (const match of text.matchAll(SPLIT_ZH_COUNT_RE)) {
    pushCandidate(match[1], match[3], match[4], match[2]);
  }
  for (const match of text.matchAll(SPLIT_EN_QTY_FIRST_RE)) {
    pushCandidate(match[1], match[3], match[4], match[2]);
  }
  for (const match of text.matchAll(SPLIT_DENOM_FIRST_RE)) {
    pushCandidate(match[4], match[2], match[3], match[1]);
  }

  return candidates;
}

const DELIVERED_STATUS_SET = new Set(["delivered", "completed"]);
const EXCLUDED_DELIVERY_STATUS_SET = new Set(["failed", "cancelled", "pending"]);

function collectOrderDeliveryNotes(order, explicitNotes = null) {
  if (Array.isArray(explicitNotes)) {
    return explicitNotes.map((n) => String(n ?? "").trim()).filter(Boolean);
  }
  const rawDeliveries = [
    ...(Array.isArray(order?.order_deliveries) ? order.order_deliveries : []),
    ...(Array.isArray(order?.deliveries) ? order.deliveries : []),
  ].filter((d) => d && typeof d === "object");

  const nonExcluded = rawDeliveries.filter((d) => {
    const status = String(d.delivery_status ?? d.deliveryStatus ?? "").trim().toLowerCase();
    return !EXCLUDED_DELIVERY_STATUS_SET.has(status);
  });

  const deliveredOnly = nonExcluded.filter((d) => {
    const status = String(d.delivery_status ?? d.deliveryStatus ?? "").trim().toLowerCase();
    return DELIVERED_STATUS_SET.has(status);
  });

  const targetDeliveries = (deliveredOnly.length > 0 ? deliveredOnly : nonExcluded).slice().sort((a, b) => {
    const rawA = a.delivered_at ?? a.deliveredAt ?? "";
    const rawB = b.delivered_at ?? b.deliveredAt ?? "";
    const ta = typeof rawA === "string" && rawA ? Date.parse(rawA) : 0;
    const tb = typeof rawB === "string" && rawB ? Date.parse(rawB) : 0;
    return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
  });

  const notes = [];
  for (const d of targetDeliveries) {
    const note = String(d.delivery_note ?? d.deliveryNote ?? "").trim();
    if (note) notes.push(note);
  }
  return notes;
}

/**
 * Validates and detects an exact mathematically equivalent split fulfillment
 * (e.g., 1 × 1000 JPY fulfilled as 2 × 500 JPY) for a single-line, qty-1 order.
 * Rejects non-equivalent splits, currency mismatches, or multi-item orders.
 *
 * @param {Record<string, any>} order
 * @param {string[] | null} [explicitNotes]
 */
export function detectEquivalentSplitFulfillment(order, explicitNotes = null) {
  const rawItems = Array.isArray(order?.order_items)
    ? order.order_items
    : Array.isArray(order?.items)
      ? order.items
      : [];
  if (rawItems.length !== 1) return null;

  const item = rawItems[0];
  const originalQty = Math.max(1, Math.trunc(Number(item?.quantity ?? 1) || 1));
  if (originalQty !== 1) return null;

  const cleanName = stripUpstreamMentions(item.product_name ?? item.productName ?? "");
  const cleanSku = stripUpstreamMentions(item.sku_title ?? item.skuTitle ?? "");
  const cleanSlug = stripUpstreamMentions(item.product_slug ?? item.productSlug ?? "");
  const combined = `${cleanName} ${cleanSku} ${cleanSlug}`.trim();
  const matchedRegion = REGION_RULES.find((rule) => rule.re.test(combined)) ?? null;
  const originalDenom = parseDenominationParts(`${cleanSku} ${cleanName}`, matchedRegion?.label ?? "");
  if (!originalDenom || !originalDenom.currency || originalDenom.value <= 0) return null;

  const validateMatch = (quantity, unitValue, currency, source) => {
    if (!Number.isInteger(quantity) || quantity <= 1 || quantity > 100) return null;
    if (!Number.isFinite(unitValue) || unitValue <= 0) return null;
    const normCurrency = String(currency ?? "").trim().toUpperCase();
    if (!normCurrency || normCurrency !== originalDenom.currency) return null;
    if (Math.abs(quantity * unitValue - originalDenom.value) > 1e-6) return null;
    return {
      quantity,
      unitValue,
      currency: normCurrency,
      unitDenomination: `${formatDenominationNumber(unitValue)} ${normCurrency}`,
      totalValue: originalDenom.value,
      totalDenomination: `${formatDenominationWithCommas(originalDenom.value)} ${originalDenom.currency}`,
      source,
    };
  };

  // 1. Prefer server-derived structured split object (zero raw delivery_note exposed to client)
  const precomputed = order?.receipt_split_fulfillment ?? order?.receiptSplitFulfillment ?? null;
  if (precomputed && typeof precomputed === "object") {
    const preQty = Math.trunc(Number(precomputed.quantity));
    const preVal = Number(precomputed.unitValue ?? precomputed.unit_value);
    const preCur = String(precomputed.currency ?? "").trim().toUpperCase();
    const verified = validateMatch(preQty, preVal, preCur, "auto");
    if (verified) return verified;
  }

  // 2. Parse from delivery notes (admin drawer / verified token delivery / server helper)
  const notes = collectOrderDeliveryNotes(order, explicitNotes);
  for (const note of notes) {
    const candidates = parseSplitFulfillmentCandidatesFromNote(
      note,
      matchedRegion?.label ?? "",
      originalDenom.currency
    );
    for (const candidate of candidates) {
      const verified = validateMatch(candidate.quantity, candidate.unitValue, candidate.currency, "auto");
      if (verified) return verified;
    }
  }

  return null;
}

function resolveManualSplitOverride(override, item) {
  if (!override || typeof override !== "object") return null;
  const quantity = Math.trunc(Number(override.quantity));
  if (!Number.isInteger(quantity) || quantity <= 1 || quantity > 100) return null;

  const rawUnitDenom = stripUpstreamMentions(String(override.unitDenomination ?? "").trim()).slice(0, 40);
  if (!rawUnitDenom) return null;

  const cleanName = stripUpstreamMentions(item?.product_name ?? item?.productName ?? "");
  const cleanSku = stripUpstreamMentions(item?.sku_title ?? item?.skuTitle ?? "");
  const cleanSlug = stripUpstreamMentions(item?.product_slug ?? item?.productSlug ?? "");
  const combined = `${cleanName} ${cleanSku} ${cleanSlug}`.trim();
  const matchedRegion = REGION_RULES.find((rule) => rule.re.test(combined)) ?? null;
  const originalDenom = parseDenominationParts(`${cleanSku} ${cleanName}`, matchedRegion?.label ?? "");

  const parsed = parseDenominationParts(rawUnitDenom, matchedRegion?.label ?? "", originalDenom?.currency ?? "");
  if (parsed && parsed.currency) {
    const totalValue = quantity * parsed.value;
    return {
      quantity,
      unitValue: parsed.value,
      currency: parsed.currency,
      unitDenomination: `${formatDenominationNumber(parsed.value)} ${parsed.currency}`,
      totalValue,
      totalDenomination: `${formatDenominationWithCommas(totalValue)} ${parsed.currency}`,
      source: "manual",
    };
  }

  // Allow plain number like "500" when original SKU currency is known (e.g. JPY)
  if (/^\d+(?:,\d{3})*(?:\.\d+)?$/.test(rawUnitDenom) && originalDenom?.currency) {
    const numVal = parseNumericAmount(rawUnitDenom);
    if (numVal !== null) {
      const totalValue = quantity * numVal;
      return {
        quantity,
        unitValue: numVal,
        currency: originalDenom.currency,
        unitDenomination: `${formatDenominationNumber(numVal)} ${originalDenom.currency}`,
        totalValue,
        totalDenomination: `${formatDenominationWithCommas(totalValue)} ${originalDenom.currency}`,
        source: "manual",
      };
    }
  }

  // Fallback for ASCII-only custom denomination text (still stripped of upstream tokens)
  const asciiSafe = rawUnitDenom.replace(/[^\x20-\x7E]/g, "").trim();
  if (!asciiSafe) return null;
  return {
    quantity,
    unitValue: null,
    currency: originalDenom?.currency ?? "",
    unitDenomination: asciiSafe,
    totalValue: null,
    totalDenomination: null,
    source: "manual",
  };
}

function buildSplitFulfillmentDetail(split, isGiftCard) {
  if (!split) return null;
  const itemNoun = isGiftCard ? "digital gift cards" : "digital items";
  if (split.totalDenomination) {
    return `Fulfilled as ${split.quantity} × ${split.unitDenomination} ${itemNoun} (Equivalent Total Face Value: ${split.totalDenomination}).`;
  }
  return `Fulfilled as ${split.quantity} × ${split.unitDenomination} ${itemNoun}.`;
}

function stripDenominationFragments(text) {
  return String(text ?? "")
    .replace(new RegExp(DENOMINATION_CODE_RE.source, "gi"), " ")
    .replace(new RegExp(DENOMINATION_ZH_RE.source, "g"), " ")
    .replace(new RegExp(DENOMINATION_SYMBOL_RE.source, "g"), " ")
    .replace(/\s*[/·-]\s*(?=[/·-]|$)/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Normalizes a Chinese or mixed product title + SKU title into a clean English
 * white-label line-item description suitable for official risk/appeal review.
 *
 * @param {string | null | undefined} productName
 * @param {string | null | undefined} [skuTitle]
 * @param {string | null | undefined} [productSlug]
 * @param {string | null | undefined} [overrideDenomination]
 * @returns {string}
 */
export function normalizeReceiptItemNameToEnglish(
  productName,
  skuTitle = "",
  productSlug = "",
  overrideDenomination = ""
) {
  const cleanName = stripUpstreamMentions(productName);
  const cleanSku = stripUpstreamMentions(skuTitle);
  const cleanSlug = stripUpstreamMentions(productSlug);
  const cleanOverrideDenom = stripUpstreamMentions(overrideDenomination);
  const combined = `${cleanName} ${cleanSku} ${cleanSlug}`.trim();

  if (!combined) return "Digital Product";

  const matchedBrand = BRAND_RULES.find((rule) => rule.re.test(combined)) ?? null;
  const matchedRegion = REGION_RULES.find((rule) => rule.re.test(combined)) ?? null;
  const denomination =
    cleanOverrideDenom || extractDenomination(`${cleanSku} ${cleanName}`, matchedRegion?.label ?? "");

  if (matchedBrand) {
    const parts = [matchedBrand.label];
    if (matchedRegion) parts.push(matchedRegion.label);
    if (denomination) {
      parts.push(denomination);
    } else if (cleanSku && /^[A-Za-z0-9\s.,/+()-]{1,48}$/.test(cleanSku)) {
      parts.push(cleanSku);
    }
    return parts.join(" - ");
  }

  const rawBaseTitle = [cleanName, !cleanOverrideDenom && cleanSku && !cleanName.includes(cleanSku) ? cleanSku : ""]
    .filter(Boolean)
    .join(" / ");
  const baseTitle = cleanOverrideDenom ? stripDenominationFragments(rawBaseTitle) || rawBaseTitle : rawBaseTitle;
  const hasCjk = /[\u4e00-\u9fff]/.test(baseTitle);
  const suffixParts = [];
  if (matchedRegion && !baseTitle.toLowerCase().includes(matchedRegion.label.toLowerCase())) {
    suffixParts.push(matchedRegion.label);
  }
  if (denomination && !baseTitle.toUpperCase().includes(denomination.toUpperCase())) {
    suffixParts.push(denomination);
  }
  if (hasCjk) {
    suffixParts.push("Digital Product");
  }
  return suffixParts.length > 0 ? `${baseTitle} (${suffixParts.join(" · ")})` : baseTitle;
}

function isFullRefundOrder(order) {
  if (!order || typeof order !== "object") return false;
  const paymentStatus = String(order.payment_status ?? order.paymentStatus ?? "").trim().toLowerCase();
  const orderStatus = String(order.status ?? "").trim().toLowerCase();
  if (paymentStatus === "refunded" || orderStatus === "refunded") return true;
  const totalAmount = toMoneyNumber(order.total_amount ?? order.totalAmount ?? 0);
  const refundedAmount = toMoneyNumber(order.refunded_amount ?? order.refundedAmount ?? 0);
  return totalAmount > 0 && refundedAmount >= totalAmount;
}

/**
 * Checks whether an order (either `OrderRecord` or `GuestLookupOrder`) is paid
 * and eligible to generate an Official Digital Receipt.
 *
 * @param {Record<string, any> | null | undefined} order
 * @param {{ allowRefunded?: boolean }} [options]
 * @returns {boolean}
 */
export function isOrderEligibleForWhiteLabelReceipt(order, options = {}) {
  if (!order || typeof order !== "object") return false;
  const allowRefunded = options?.allowRefunded !== false;
  if (!allowRefunded && isFullRefundOrder(order)) return false;
  const paymentStatus = String(order.payment_status ?? order.paymentStatus ?? "").trim().toLowerCase();
  const orderStatus = String(order.status ?? "").trim().toLowerCase();
  if (ELIGIBLE_PAYMENT_STATUSES.has(paymentStatus)) return true;
  if ((order.paid_at || order.paidAt) && !INELIGIBLE_ORDER_STATUSES.has(orderStatus)) return true;
  return false;
}

function normalizePaymentStatusLabel(paymentStatusRaw, orderStatusRaw, refundedAmount) {
  const ps = String(paymentStatusRaw ?? "").trim().toLowerCase();
  const os = String(orderStatusRaw ?? "").trim().toLowerCase();
  if (ps === "refunded" || os === "refunded") {
    return { code: "refunded", label: "Refunded" };
  }
  if (ps === "partially_refunded" || refundedAmount > 0) {
    return { code: "partially_refunded", label: "Partially Refunded" };
  }
  return { code: "paid", label: "Paid" };
}

function normalizePaymentMethodLabel(methodRaw) {
  const m = String(methodRaw ?? "").trim().toLowerCase();
  if (!m) return "Online Payment";
  if (m.includes("alipay")) return "Alipay";
  if (m.includes("wechat") || m.includes("wxpay")) return "WeChat Pay";
  if (m === "usdt_bep20") return "USDT (BEP20)";
  if (m === "usdt_trc20") return "USDT (TRC20)";
  if (m.includes("usdt")) return "USDT";
  if (m === "balance") return "Account Balance";
  return "Online Payment";
}

function normalizeCustomerEmail(rawEmail) {
  const email = String(rawEmail ?? "").trim();
  if (!email) return "Verified Customer";
  if (/@guest\.jianlian\.shop$/i.test(email)) return "Verified Guest Customer";
  return stripUpstreamMentions(email) || "Verified Customer";
}

function normalizeDeliveryStatusInfo(order) {
  const orderStatus = String(order.status ?? "").trim().toLowerCase();
  const rawDeliveryType = String(order.delivery_type ?? order.deliveryType ?? "").trim().toLowerCase();
  const rawDeliveryStatus = String(
    order.deliveryStatus ??
      order.fulfillment_status ??
      order.order_deliveries?.find?.((d) => d?.delivery_status === "delivered")?.delivery_status ??
      order.order_deliveries?.[0]?.delivery_status ??
      order.order_items?.[0]?.delivery_status ??
      ""
  )
    .trim()
    .toLowerCase();

  const deliveredAtRaw =
    order.order_deliveries?.find?.((d) => d?.delivered_at)?.delivered_at ??
    order.deliveries?.find?.((d) => d?.deliveredAt)?.deliveredAt ??
    order.deliveredAt ??
    order.delivered_at ??
    order.completed_at ??
    order.processed_at ??
    (orderStatus === "delivered" || orderStatus === "completed" ? order.updated_at ?? order.updatedAt : null);

  const isDelivered =
    rawDeliveryStatus === "delivered" ||
    rawDeliveryStatus === "completed" ||
    orderStatus === "delivered" ||
    orderStatus === "completed";

  if (rawDeliveryType === "shipping") {
    return {
      status: isDelivered ? "Shipped" : "Processing",
      deliveredAtUtc: deliveredAtRaw ? formatUtcTimestamp(deliveredAtRaw) : null,
      notice: isDelivered
        ? "Physical item shipment has been dispatched to the customer's shipping address."
        : "Order payment is confirmed and the shipment is being prepared.",
    };
  }

  if (isDelivered) {
    return {
      status: "Delivered",
      deliveredAtUtc: deliveredAtRaw ? formatUtcTimestamp(deliveredAtRaw) : null,
      notice:
        "Digital item(s) have been delivered to the customer's Jianlian Digital order center and registered email address. Redemption codes/PINs are intentionally omitted from this receipt for account security.",
    };
  }

  return {
    status: "Processing",
    deliveredAtUtc: null,
    notice:
      "Payment is confirmed. Digital item delivery is in progress and will be available in the customer's Jianlian Digital order center and registered email address.",
  };
}

/**
 * Builds a structured white-label Official Digital Receipt from an authorized
 * `OrderRecord` or `GuestLookupOrder`. Throws if the order is not paid.
 *
 * @param {Record<string, any>} order
 * @param {{ now?: Date | string; splitOverride?: { quantity?: number; unitDenomination?: string } | null; allowRefunded?: boolean }} [options]
 */
export function buildWhiteLabelReceipt(order, options = {}) {
  if (!isOrderEligibleForWhiteLabelReceipt(order, { allowRefunded: options?.allowRefunded })) {
    throw new Error("RECEIPT_ONLY_AVAILABLE_FOR_PAID_ORDERS");
  }

  const orderNo = stripUpstreamMentions(order.order_no ?? order.orderNo ?? "") || "N/A";
  const currency = String(order.currency ?? "CNY").trim().toUpperCase() || "CNY";
  const rawItems = Array.isArray(order.order_items)
    ? order.order_items
    : Array.isArray(order.items)
      ? order.items
      : [];

  const manualSplit =
    options.splitOverride && rawItems.length === 1
      ? resolveManualSplitOverride(options.splitOverride, rawItems[0])
      : null;
  const activeSplit = manualSplit ?? detectEquivalentSplitFulfillment(order);

  let fulfillmentDetail = null;

  const lineItems = rawItems.map((item, idx) => {
    const rawProductName = item.product_name ?? item.productName ?? "Digital Product";
    const rawSkuTitle = item.sku_title ?? item.skuTitle ?? "";
    const rawProductSlug = item.product_slug ?? item.productSlug ?? "";
    const rawSkuCode = item.sku_code ?? item.skuCode ?? "";
    const baseQuantity = Math.max(1, Math.trunc(Number(item.quantity ?? 1) || 1));
    const baseUnitPrice = toMoneyNumber(item.unit_price ?? item.unitPrice ?? 0);
    const baseLineTotal = toMoneyNumber(
      item.line_total ?? item.lineTotal ?? Number((baseUnitPrice * baseQuantity).toFixed(2))
    );

    const productCode = toPublicMerchantSku(
      rawProductSlug || rawSkuCode,
      String(item.product_id ?? item.sku_id ?? `ITEM-${idx + 1}`)
    );

    if (idx === 0 && activeSplit) {
      const splitQty = activeSplit.quantity;
      const lineTotalCents = Math.round(baseLineTotal * 100);
      const exactDivisible = lineTotalCents % splitQty === 0;
      const allocatedUnitPrice = exactDivisible
        ? (lineTotalCents / splitQty / 100).toFixed(2)
        : (baseLineTotal / splitQty).toFixed(2);
      const combinedForBrand = `${stripUpstreamMentions(rawProductName)} ${stripUpstreamMentions(rawSkuTitle)} ${stripUpstreamMentions(rawProductSlug)}`;
      const matchedBrand = BRAND_RULES.find((rule) => rule.re.test(combinedForBrand)) ?? null;
      const isGiftCard = Boolean(matchedBrand?.isGiftCard || /gift\s*card|礼品卡|充值卡/i.test(combinedForBrand));

      fulfillmentDetail = buildSplitFulfillmentDetail(activeSplit, isGiftCard);

      return {
        itemName: normalizeReceiptItemNameToEnglish(
          rawProductName,
          rawSkuTitle,
          rawProductSlug,
          activeSplit.unitDenomination
        ),
        productCode,
        quantity: splitQty,
        unitPrice: allocatedUnitPrice,
        unitPriceAllocated: !exactDivisible,
        lineTotal: baseLineTotal.toFixed(2),
      };
    }

    return {
      itemName: normalizeReceiptItemNameToEnglish(rawProductName, rawSkuTitle, rawProductSlug),
      productCode,
      quantity: baseQuantity,
      unitPrice: baseUnitPrice.toFixed(2),
      unitPriceAllocated: false,
      lineTotal: baseLineTotal.toFixed(2),
    };
  });

  if (lineItems.length === 0) {
    const fallbackTotal = toMoneyNumber(order.total_amount ?? order.totalAmount ?? 0);
    lineItems.push({
      itemName: "Digital Product Order",
      productCode: toPublicMerchantSku(orderNo, "DIGITAL-ORDER"),
      quantity: 1,
      unitPrice: fallbackTotal.toFixed(2),
      unitPriceAllocated: false,
      lineTotal: fallbackTotal.toFixed(2),
    });
  }

  const computedItemsSubtotal = lineItems.reduce((sum, item) => sum + Number(item.lineTotal), 0);
  const rawAddonAmount = toMoneyNumber(order.addon_amount ?? order.addonAmount ?? 0);
  const rawSubtotal = toMoneyNumber(order.subtotal);
  const subtotalNum = rawSubtotal > 0 ? rawSubtotal : toMoneyNumber(computedItemsSubtotal);
  const discountNum = toMoneyNumber(order.discount_amount ?? order.discountAmount ?? 0);
  const refundedNum = toMoneyNumber(order.refunded_amount ?? order.refundedAmount ?? 0);
  const totalPaidNum = toMoneyNumber(order.total_amount ?? order.totalAmount ?? subtotalNum + rawAddonAmount - discountNum);
  const netPaidNum = refundedNum > 0 ? Math.max(0, totalPaidNum - refundedNum) : totalPaidNum;

  const paymentStatusInfo = normalizePaymentStatusLabel(
    order.payment_status ?? order.paymentStatus,
    order.status,
    refundedNum
  );
  const deliveryInfo = normalizeDeliveryStatusInfo(order);

  const createdAt = order.created_at ?? order.createdAt ?? null;
  const paidAt = order.paid_at ?? order.paidAt ?? order.updated_at ?? order.updatedAt ?? createdAt;
  const issuedDate = options.now ?? new Date();

  return {
    merchant: { ...RECEIPT_MERCHANT },
    receiptNo: orderNo,
    orderNo,
    orderDateUtc: formatUtcTimestamp(createdAt),
    paymentDateUtc: formatUtcTimestamp(paidAt),
    issuedAtUtc: formatUtcTimestamp(issuedDate),
    paymentStatus: paymentStatusInfo.label,
    paymentStatusCode: paymentStatusInfo.code,
    paymentMethod: normalizePaymentMethodLabel(order.payment_method ?? order.paymentMethod),
    customerEmail: normalizeCustomerEmail(order.customer_email ?? order.customerEmail),
    currency,
    lineItems,
    subtotal: subtotalNum.toFixed(2),
    addonAmount: rawAddonAmount > 0 ? rawAddonAmount.toFixed(2) : null,
    discount: discountNum > 0 ? discountNum.toFixed(2) : null,
    refunded: refundedNum > 0 ? refundedNum.toFixed(2) : null,
    totalPaid: totalPaidNum.toFixed(2),
    netPaid: refundedNum > 0 && totalPaidNum > refundedNum ? netPaidNum.toFixed(2) : null,
    deliveryStatus: deliveryInfo.status,
    deliveredAtUtc: deliveryInfo.deliveredAtUtc,
    deliveryNotice: deliveryInfo.notice,
    fulfillmentDetail,
    splitFulfillment: activeSplit
      ? {
          quantity: activeSplit.quantity,
          unitDenomination: activeSplit.unitDenomination,
          totalDenomination: activeSplit.totalDenomination,
          source: activeSplit.source,
        }
      : null,
  };
}

/**
 * Formats a `WhiteLabelReceipt` into clean, well-aligned plain English text ready
 * to paste into Google Play / Apple / Steam official support appeal forms.
 *
 * @param {ReturnType<typeof buildWhiteLabelReceipt>} receipt
 * @returns {string}
 */
export function formatWhiteLabelReceiptPlainText(receipt) {
  const divider = "------------------------------------------------------------";
  const lines = [
    "OFFICIAL DIGITAL RECEIPT",
    divider,
    `Merchant:          ${receipt.merchant.name}`,
    `Website:           ${receipt.merchant.website}`,
    `Support Email:     ${receipt.merchant.supportEmail}`,
    divider,
    `Receipt / Order No: ${receipt.orderNo}`,
    `Order Date (UTC):   ${receipt.orderDateUtc}`,
    `Payment Date (UTC): ${receipt.paymentDateUtc}`,
    `Payment Status:     ${receipt.paymentStatus}`,
    `Payment Method:     ${receipt.paymentMethod}`,
    `Customer Email:     ${receipt.customerEmail}`,
    divider,
    "ITEMS PURCHASED",
    ...receipt.lineItems.flatMap((item, idx) => [
      `${idx + 1}. ${item.itemName}`,
      `   Product Code: ${item.productCode} | Qty: ${item.quantity} | Unit: ${item.unitPriceAllocated ? `~${item.unitPrice} (avg.)` : item.unitPrice} ${receipt.currency} | Total: ${item.lineTotal} ${receipt.currency}`,
    ]),
    divider,
    `Subtotal:          ${receipt.subtotal} ${receipt.currency}`,
  ];

  if (receipt.addonAmount) {
    lines.push(`Protection Add-on: ${receipt.addonAmount} ${receipt.currency}`);
  }
  if (receipt.discount) {
    lines.push(`Discount:          -${receipt.discount} ${receipt.currency}`);
  }
  if (receipt.refunded) {
    lines.push(`Refunded Amount:   ${receipt.refunded} ${receipt.currency}`);
  }

  if (receipt.netPaid) {
    lines.push(`Net Paid (After Refund): ${receipt.netPaid} ${receipt.currency}`);
  }
  lines.push(
    `Total Paid:        ${receipt.totalPaid} ${receipt.currency}`,
    divider,
    `Delivery Status:   ${receipt.deliveryStatus}${receipt.deliveredAtUtc ? ` (${receipt.deliveredAtUtc})` : ""}`
  );

  if (receipt.fulfillmentDetail) {
    lines.push(`Fulfillment Detail: ${receipt.fulfillmentDetail}`);
  }

  lines.push(
    `Delivery Note:     ${receipt.deliveryNotice}`,
    divider,
    "This official digital receipt confirms genuine retail purchase from Jianlian Digital.",
    "For verification inquiries, please contact Xilu@jianlian.shop with the Order No above."
  );

  return lines.join("\n");
}
