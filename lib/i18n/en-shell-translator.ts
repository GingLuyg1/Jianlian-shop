/**
 * Lightweight synchronous English translator for storefront shell, navigation,
 * headers, and checkout controls. Lazily initializes dictionaries on first
 * English lookup (zero cost for Chinese pages) and intentionally excludes
 * large product-detail dictionaries so non-detail routes stay lean.
 */

import { CORE_UI_EN_MAP } from "./dictionaries/core-ui";
import { CATALOG_EXACT_EN_MAP } from "./dictionaries/catalog-products";
import {
  EN_PRODUCT_SSR_EXTRA_MAP,
  EN_PRODUCT_SSR_EXTRA_PATTERNS,
} from "./dictionaries/en-product-ssr-extra";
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
      ...EN_PRODUCT_SSR_EXTRA_MAP,
    };
  }
  return cachedExactMap;
}

function getAllPatterns(): ReadonlyArray<DynamicPatternRule> {
  if (!cachedPatterns) {
    cachedPatterns = [
      ...EN_PRODUCT_SSR_EXTRA_PATTERNS,
      ...safePatterns(DYNAMIC_EN_PATTERNS),
    ];
  }
  return cachedPatterns;
}

function getPhrasePairs(): ReadonlyArray<[string, string]> {
  if (!cachedPhrasePairs) {
    const merged = new Map<string, string>();
    const addPair = (zh: string, en: string) => {
      const k = String(zh ?? "").trim();
      if (k.length < 2 || !CJK_RE.test(k)) return;
      if (!merged.has(k)) merged.set(k, String(en ?? ""));
    };
    for (const [zh, en] of Object.entries(EN_PRODUCT_SSR_EXTRA_MAP)) addPair(zh, en);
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
          segment === compact || segment === raw ? segment : translateShellTextToEnglishSync(segment),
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

function applyPhraseReplacements(input: string): string {
  let out = input;
  for (const [zh, en] of getPhrasePairs()) {
    if (!CJK_RE.test(out)) break;
    if (out.includes(zh)) {
      out = out.split(zh).join(en);
    }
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

function translateFragment(input: string): string {
  const trimmed = input.trim();
  if (!trimmed || !CJK_RE.test(trimmed)) return input;

  const hit = applyExactOrPattern(trimmed);
  if (hit !== null && !CJK_RE.test(hit)) return hit;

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

export function translateShellTextToEnglishSync(raw: string | null | undefined): string {
  if (typeof raw !== "string" || !raw) return "";
  if (!CJK_RE.test(raw)) return raw;

  const lead = raw.match(/^\s*/)?.[0] ?? "";
  const trail = raw.match(/\s*$/)?.[0] ?? "";
  const core = raw.trim();
  if (!core) return raw;

  const wholeHit = applyExactOrPattern(core);
  if (wholeHit !== null && !CJK_RE.test(wholeHit)) {
    return `${lead}${wholeHit}${trail}`;
  }

  const protectedTokens: string[] = [];
  const masked = core.replace(PROTECTED_TOKEN_RE, (token) => {
    const idx = protectedTokens.push(token) - 1;
    return `__JL_PROT_${idx}__`;
  });

  let translated = translateFragment(masked);

  if (CJK_RE.test(translated)) {
    const subParts = translated.split(/([。；！？\n]+)/);
    translated = subParts
      .map((seg) => (CJK_RE.test(seg) ? translateFragment(seg) : seg))
      .join("");
  }

  if (protectedTokens.length > 0) {
    translated = translated.replace(/__JL_PROT_(\d+)__/g, (_, i) => protectedTokens[Number(i)] ?? "");
  }

  return `${lead}${translated}${trail}`;
}

export function containsCjk(value: string | null | undefined): boolean {
  return typeof value === "string" && CJK_RE.test(value);
}
