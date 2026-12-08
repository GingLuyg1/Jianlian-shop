/**
 * Pure shared currency conversion utilities for English storefront USD/USDT display.
 *
 * IMPORTANT:
 * - Strictly presentation & SEO only — never alters backend CNY order pricing,
 *   wallet balance ledger, or server-side frozen BEP20/TRC20 USDT quotes.
 * - Zero React / Next.js runtime dependencies so it can run identically in
 *   browser DOM translation, Next.js server SEO, and Node unit tests.
 */

export const DEFAULT_STOREFRONT_USDT_RATE = 7.0;
export const MIN_STOREFRONT_USDT_RATE = 5.0;
export const MAX_STOREFRONT_USDT_RATE = 10.0;
export const STOREFRONT_USDT_RATE_STORAGE_KEY = "jianlian_storefront_usdt_rate_v1";

export type StorefrontUsdtRateMeta = {
  rate: number;
  effectiveDate: string;
  source: string;
  updatedAt?: string | null;
};

export function isValidUsdtCnyRate(value: unknown): value is number {
  const num = Number(value);
  return Number.isFinite(num) && num >= MIN_STOREFRONT_USDT_RATE && num <= MAX_STOREFRONT_USDT_RATE;
}

export function normalizeUsdtCnyRate(value: unknown, fallback = DEFAULT_STOREFRONT_USDT_RATE): number {
  const num = Number(value);
  if (Number.isFinite(num) && num >= MIN_STOREFRONT_USDT_RATE && num <= MAX_STOREFRONT_USDT_RATE) {
    return Math.round(num * 10000) / 10000;
  }
  return fallback;
}

/**
 * Convert a CNY amount to USD/USDT using the backend's daily Binance C2C rate.
 * Uses standard 2-decimal rounding (with a $0.01 floor for positive sub-cent amounts)
 * so USD-denominated upstream catalogs (e.g. 5mail $0.05 -> ¥0.34 @ 6.7) round-trip cleanly.
 */
export function convertCnyToUsd(cnyAmount: number, rate: number): number {
  if (!Number.isFinite(cnyAmount) || cnyAmount === 0) return 0;
  const safeRate = normalizeUsdtCnyRate(rate);
  const sign = cnyAmount < 0 ? -1 : 1;
  const abs = Math.abs(cnyAmount);
  const raw = abs / safeRate;
  let rounded = Math.round((raw + Number.EPSILON) * 100) / 100;
  if (abs > 0 && rounded < 0.01) {
    rounded = 0.01;
  }
  return sign * rounded;
}

export function formatUsdNumber(
  usdAmount: number,
  options: { preserveZeroInteger?: boolean; withCommas?: boolean } = {}
): string {
  if (!Number.isFinite(usdAmount)) return "0.00";
  const sign = usdAmount < 0 ? "-" : "";
  const abs = Math.abs(usdAmount);
  if (options.preserveZeroInteger && abs === 0) {
    return "0";
  }
  if (options.withCommas && abs >= 1000) {
    return `${sign}${abs.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return `${sign}${abs.toFixed(2)}`;
}

export function formatCnyAsUsd(
  cnyAmount: number,
  rate: number,
  options: { unit?: "symbol" | "usdt" | "usd"; withCommas?: boolean } = {}
): string {
  const usd = convertCnyToUsd(cnyAmount, rate);
  const sign = usd < 0 ? "-" : "";
  const absText = formatUsdNumber(Math.abs(usd), { withCommas: options.withCommas });
  if (options.unit === "usdt") return `${sign}${absText} USDT`;
  if (options.unit === "usd") return `${sign}$${absText} USD`;
  return `${sign}$${absText}`;
}

export function formatStorefrontRateDisplay(rate: number): string {
  const safeRate = normalizeUsdtCnyRate(rate);
  const fixed2 = safeRate.toFixed(2);
  const compact = fixed2.endsWith("0") ? safeRate.toFixed(1) : fixed2;
  return `1 USDT = ¥${compact}`;
}

const CNY_SYMBOL_CHECK_REGEX = /[¥￥]/;
const EXCHANGE_RATE_PREFIX_REGEX = /(?:1\s*(?:USDT|USD|U)\s*[=≈]\s*|rate\s*[:：]\s*1\s*(?:USDT|USD|U)\s*[=≈]\s*)$/i;
const JPY_SUFFIX_REGEX = /^\s*(?:JPY\b|日元|日圆|Japanese\s+Yen\b)/i;

// Matches:
// 1. Optional CN prefix + ¥/￥ + optional negative sign + numeric amount
// 2. Optional range second bound when written without repeating ¥ (e.g. "¥10–30", "¥120-200+")
const CNY_AMOUNT_OR_RANGE_REGEX =
  /(?:CN)?[¥￥]\s*(-?)(\d[\d,]*(?:\.\d+)?)(?:(\s*[–—~-]\s*)(\d[\d,]*(?:\.\d+)?)(?![\d.,a-zA-Z%]|天|日|月|年|小时|分钟|秒|次|张|件|个|GB|MB))?/g;

function parseNumericToken(token: string): number {
  return Number(token.replace(/,/g, ""));
}

/**
 * Convert CNY currency literals inside a UI string into USD/USDT (`$X.XX`) using `rate`.
 *
 * Protected cases (left untouched):
 * - Lone currency symbols without digits (e.g. `JPY (¥)`)
 * - Exchange-rate displays (e.g. `1 USDT = ¥6.7`)
 * - Japanese Yen mentions (e.g. `¥5,000 JPY`, `¥1,000 日元`)
 */
export function convertCnyTextToUsd(text: string, rate: number): string {
  if (!text || !CNY_SYMBOL_CHECK_REGEX.test(text)) return text;
  const safeRate = normalizeUsdtCnyRate(rate);

  return text.replace(
    CNY_AMOUNT_OR_RANGE_REGEX,
    (fullMatch, negSign: string, rawFirst: string, rangeSep?: string, rawSecond?: string, offset?: number, source?: string) => {
      const idx = typeof offset === "number" ? offset : 0;
      const src = typeof source === "string" ? source : text;
      const before = src.slice(Math.max(0, idx - 32), idx);
      const after = src.slice(idx + fullMatch.length, idx + fullMatch.length + 20);

      // Guard 1: never convert exchange-rate expressions like "1 USDT = ¥6.7"
      if (EXCHANGE_RATE_PREFIX_REGEX.test(before)) {
        return fullMatch;
      }

      // Guard 2: never convert Japanese Yen face values like "¥5,000 JPY"
      if (JPY_SUFFIX_REGEX.test(after)) {
        return fullMatch;
      }

      const firstNum = parseNumericToken(rawFirst);
      if (!Number.isFinite(firstNum)) return fullMatch;

      const isNegative = negSign === "-";
      const firstHasComma = rawFirst.includes(",");
      const firstPreserveZeroInt = firstNum === 0 && !rawFirst.includes(".");
      const firstUsd = convertCnyToUsd(firstNum, safeRate);
      const firstFormatted = `${isNegative ? "-" : ""}$${formatUsdNumber(firstUsd, {
        preserveZeroInteger: firstPreserveZeroInt,
        withCommas: firstHasComma,
      })}`;

      if (rangeSep && rawSecond) {
        const secondNum = parseNumericToken(rawSecond);
        if (Number.isFinite(secondNum)) {
          const secondHasComma = rawSecond.includes(",");
          const secondPreserveZeroInt = secondNum === 0 && !rawSecond.includes(".");
          const secondUsd = convertCnyToUsd(secondNum, safeRate);
          const secondFormatted = `$${formatUsdNumber(secondUsd, {
            preserveZeroInteger: secondPreserveZeroInt,
            withCommas: secondHasComma,
          })}`;
          return `${firstFormatted}${rangeSep}${secondFormatted}`;
        }
      }

      return firstFormatted;
    }
  );
}

const SPLIT_PREFIX_TAIL_REGEX = /^(.*?)(?:CN)?[¥￥](\s*)$/;
const SPLIT_NUMERIC_HEAD_REGEX = /^(\s*)(-?)(\d[\d,]*(?:\.\d+)?)(.*)$/s;

/**
 * Convert a React-split currency pair where JSX emitted `¥{amount}` as two adjacent
 * DOM Text nodes (possibly separated by SSR hydration comment nodes `<!-- -->`).
 * Returns `null` if the pair is not a convertible CNY expression.
 */
export function convertSplitCurrencyPair(
  prefixBase: string,
  numericBase: string,
  rate: number
): { nextPrefix: string; nextNumeric: string } | null {
  const prefixMatch = prefixBase.match(SPLIT_PREFIX_TAIL_REGEX);
  if (!prefixMatch) return null;

  const beforeSymbol = prefixMatch[1] ?? "";
  const trailingSpace = prefixMatch[2] ?? "";

  if (EXCHANGE_RATE_PREFIX_REGEX.test(beforeSymbol)) {
    return null;
  }

  const numericMatch = numericBase.match(SPLIT_NUMERIC_HEAD_REGEX);
  if (!numericMatch) return null;

  const leadingSpace = numericMatch[1] ?? "";
  const negSign = numericMatch[2] ?? "";
  const rawNum = numericMatch[3] ?? "";
  const rest = numericMatch[4] ?? "";

  if (JPY_SUFFIX_REGEX.test(rest)) {
    return null;
  }

  const num = parseNumericToken(rawNum);
  if (!Number.isFinite(num)) return null;

  const safeRate = normalizeUsdtCnyRate(rate);
  const usd = convertCnyToUsd(num, safeRate);
  const formattedNum = formatUsdNumber(usd, {
    preserveZeroInteger: num === 0 && !rawNum.includes("."),
    withCommas: rawNum.includes(","),
  });

  const nextPrefix = negSign
    ? `${beforeSymbol}-${trailingSpace}$`
    : `${beforeSymbol}$${trailingSpace}`;
  const nextNumeric = `${leadingSpace}${formattedNum}${rest}`;

  return { nextPrefix, nextNumeric };
}
