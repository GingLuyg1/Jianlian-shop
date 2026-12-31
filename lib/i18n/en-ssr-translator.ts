/**
 * Pure synchronous English translator for SSR & client-isomorphic rendering of
 * `/en/products/*` pages. Zero React hooks, zero DOM mutation, zero async flash.
 *
 * Preserves all numbers, prices, denominations, carrier names, dial codes
 * (e.g. `*888*PIN#`), URLs, and brand names (Jianlian, Giffgaff, One NZ, AT&T, etc.).
 */

import { ACCOUNT_PROMO_EN_MAP } from "./dictionaries/account-promo";
import { API_OTP_AND_DOCS_EN_MAP } from "./dictionaries/api-otp-docs";
import {
  CATALOG_DYNAMIC_PATTERNS,
  CATALOG_EXACT_EN_MAP,
  CATALOG_PHRASE_PAIRS,
} from "./dictionaries/catalog-products";
import { CHECKOUT_PAYMENT_EN_MAP } from "./dictionaries/checkout-payment";
import { CORE_UI_EN_MAP } from "./dictionaries/core-ui";
import {
  EN_PRODUCT_SSR_EXTRA_MAP,
  EN_PRODUCT_SSR_EXTRA_PATTERNS,
} from "./dictionaries/en-product-ssr-extra";
import { FLAGSHIP_HOME_EN_MAP } from "./dictionaries/flagship-home";
import { GIFTCARD_BRANDS_DYNAMIC_PATTERNS } from "./dictionaries/giftcard-brands-dynamic";
import { GIFTCARD_BRANDS_STATIC_EN_MAP } from "./dictionaries/giftcard-brands-static";
import { GIFTCARD_SIM_EXTRA_EN_MAP } from "./dictionaries/giftcard-sim-extra";
import { PRODUCT_DETAILS_EN_MAP } from "./dictionaries/product-details";
import { SIM_DETAILS_EN_MAP } from "./dictionaries/sim-details";
import { SIM_TOPUP_DETAILS_EN_MAP } from "./dictionaries/sim-topup-details";
import { TOOLS_TUTORIALS_EN_MAP } from "./dictionaries/tools-tutorials";
import { DYNAMIC_EN_PATTERNS, type DynamicPatternRule } from "./dynamic-patterns";

const CJK_RE = /[\u3400-\u9FFF\uF900-\uFAFF]/;
const PROTECTED_TOKEN_RE =
  /(https?:\/\/[^\s"'<>]+|\*[0-9*#]+(?:PIN|CODE)?#|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/gi;

function safeDict(obj: unknown): Record<string, string> {
  return obj && typeof obj === "object" && !Array.isArray(obj)
    ? (obj as Record<string, string>)
    : {};
}

function safePatterns(arr: unknown): ReadonlyArray<DynamicPatternRule> {
  return Array.isArray(arr) ? (arr as ReadonlyArray<DynamicPatternRule>) : [];
}

let cachedExactMap: Record<string, string> | null = null;
let cachedPatterns: ReadonlyArray<DynamicPatternRule> | null = null;
let cachedPhrasePairs: ReadonlyArray<[string, string]> | null = null;

function getExactMap(): Record<string, string> {
  if (!cachedExactMap) {
    cachedExactMap = {
      ...safeDict(CORE_UI_EN_MAP),
      ...safeDict(CATALOG_EXACT_EN_MAP),
      ...safeDict(CHECKOUT_PAYMENT_EN_MAP),
      ...safeDict(FLAGSHIP_HOME_EN_MAP),
      ...safeDict(ACCOUNT_PROMO_EN_MAP),
      ...safeDict(API_OTP_AND_DOCS_EN_MAP),
      ...safeDict(TOOLS_TUTORIALS_EN_MAP),
      ...safeDict(PRODUCT_DETAILS_EN_MAP),
      ...safeDict(SIM_DETAILS_EN_MAP),
      ...safeDict(SIM_TOPUP_DETAILS_EN_MAP),
      ...safeDict(GIFTCARD_BRANDS_STATIC_EN_MAP),
      ...safeDict(GIFTCARD_SIM_EXTRA_EN_MAP),
      ...EN_PRODUCT_SSR_EXTRA_MAP,
    };
  }
  return cachedExactMap;
}

function getAllPatterns(): ReadonlyArray<DynamicPatternRule> {
  if (!cachedPatterns) {
    cachedPatterns = [
      ...EN_PRODUCT_SSR_EXTRA_PATTERNS,
      ...safePatterns(CATALOG_DYNAMIC_PATTERNS),
      ...safePatterns(GIFTCARD_BRANDS_DYNAMIC_PATTERNS),
      ...safePatterns(DYNAMIC_EN_PATTERNS),
    ];
  }
  return cachedPatterns;
}

const SUBSTRING_PHRASE_DENYLIST = new Set([
  "使用",
  "商品",
  "申请",
  "海外",
  "月租",
  "取消",
  "确认",
  "提交",
  "查看",
  "详情",
  "产品",
  "服务",
  "国内",
  "国际",
  "漫游",
  "出口",
]);

// Longest phrases first to avoid partial mid-phrase collisions.
function getPhrasePairs(): ReadonlyArray<[string, string]> {
  if (!cachedPhrasePairs) {
    const merged = new Map<string, string>();
    const addPair = (zh: string, en: string) => {
      const k = String(zh ?? "").trim();
      if (k.length < 2 || !CJK_RE.test(k) || SUBSTRING_PHRASE_DENYLIST.has(k)) return;
      if (!merged.has(k)) merged.set(k, String(en ?? ""));
    };
    for (const [zh, en] of Object.entries(EN_PRODUCT_SSR_EXTRA_MAP)) addPair(zh, en);
    if (Array.isArray(CATALOG_PHRASE_PAIRS)) {
      for (const pair of CATALOG_PHRASE_PAIRS) {
        if (Array.isArray(pair) && pair.length >= 2) addPair(pair[0], pair[1]);
      }
    }
    for (const [zh, en] of Object.entries(getExactMap())) {
      if (zh.length >= 2 && zh.length <= 42) addPair(zh, en);
    }
    cachedPhrasePairs = Array.from(merged.entries()).sort((a, b) => b[0].length - a[0].length);
  }
  return cachedPhrasePairs;
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function applyExactOrPattern(raw: string): string | null {
  const exactMap = getExactMap();
  const direct = exactMap[raw];
  if (direct) return direct;

  const compact = normalizeWhitespace(raw);
  const directCompact = exactMap[compact];
  if (directCompact) return directCompact;

  for (const rule of getAllPatterns()) {
    const match = compact.match(rule.pattern);
    if (match) {
      try {
        const replaced = rule.replace(match, (segment) =>
          segment === compact || segment === raw ? segment : translateTextToEnglishSync(segment),
        );
        if (typeof replaced === "string" && replaced.trim()) {
          return replaced;
        }
      } catch {
        // Ignore single faulty rule and continue
      }
    }
  }
  return null;
}

function translateFragment(input: string): string {
  const trimmed = input.trim();
  if (!trimmed || !CJK_RE.test(trimmed)) return input;

  const hit = applyExactOrPattern(trimmed);
  if (hit !== null && !CJK_RE.test(hit)) return hit;

  // Try splitting on common Chinese/English structural separators
  const sepParts = trimmed.split(/(\s*[·•｜|]\s*|\s*\/\s*|：\s*|:\s*|\n+)/);
  if (sepParts.length > 1) {
    const translated = sepParts.map((part) => {
      if (!part || !CJK_RE.test(part)) return part;
      const partHit = applyExactOrPattern(part.trim());
      if (partHit !== null && !CJK_RE.test(partHit)) return partHit;
      return applyPhraseReplacements(part);
    });
    const joined = translated.join("");
    if (!CJK_RE.test(joined)) return joined.replace(/\s{2,}/g, " ").trim();
    return applyPhraseReplacements(joined);
  }

  return applyPhraseReplacements(trimmed);
}

function applyPhraseReplacements(input: string): string {
  let out = input;
  let replaced = false;
  for (const [zh, en] of getPhrasePairs()) {
    if (!CJK_RE.test(out)) break;
    if (out.includes(zh)) {
      out = out.split(zh).join(en);
      replaced = true;
    }
  }
  if (!replaced || CJK_REGEX_SAFE(out)) {
    return input;
  }
  return out
    .replace(/（/g, " (")
    .replace(/）/g, ") ")
    .replace(/【/g, "[")
    .replace(/】/g, "] ")
    .replace(/「/g, '"')
    .replace(/」/g, '"')
    .replace(/。/g, ". ")
    .replace(/，/g, ", ")
    .replace(/；/g, "; ")
    .replace(/：/g, ": ")
    .replace(/、/g, ", ")
    .replace(/！/g, "!")
    .replace(/？/g, "?")
    .replace(/\s+([,.;:!?)\]])/g, "$1")
    .replace(/([(\[])\s+/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function CJK_REGEX_SAFE(value: string): boolean {
  return CJK_RE.test(value);
}

export function translateTextToEnglishSync(raw: string | null | undefined): string {
  if (typeof raw !== "string" || !raw) return "";
  if (!CJK_RE.test(raw)) return raw;

  // Preserve leading/trailing whitespace so inline JSX spacing stays natural
  const lead = raw.match(/^\s*/)?.[0] ?? "";
  const trail = raw.match(/\s*$/)?.[0] ?? "";
  const core = raw.trim();
  if (!core) return raw;

  // 1) Fast exact/pattern match on the whole string
  const wholeHit = applyExactOrPattern(core);
  if (wholeHit !== null && !CJK_RE.test(wholeHit)) {
    return `${lead}${wholeHit}${trail}`;
  }

  // 2) Protect URLs, dial codes (*888*PIN#), and emails before phrase translation
  const protectedTokens: string[] = [];
  const masked = core.replace(PROTECTED_TOKEN_RE, (token) => {
    const idx = protectedTokens.push(token) - 1;
    return `__JL_PROT_${idx}__`;
  });

  // 3) Translate sentences / segments
  let translated = translateFragment(masked);

  // If sentence-level replacement left CJK, attempt one more pass after splitting Chinese periods/semicolons
  if (CJK_RE.test(translated)) {
    const subParts = translated.split(/([。；！？\n]+)/);
    translated = subParts
      .map((seg) => (CJK_RE.test(seg) ? translateFragment(seg) : seg))
      .join("");
  }

  // 4) Restore protected tokens verbatim
  if (protectedTokens.length > 0) {
    translated = translated.replace(/__JL_PROT_(\d+)__/g, (_, i) => protectedTokens[Number(i)] ?? "");
  }

  return `${lead}${translated}${trail}`;
}

export function containsCjk(value: string | null | undefined): boolean {
  return typeof value === "string" && CJK_RE.test(value);
}
