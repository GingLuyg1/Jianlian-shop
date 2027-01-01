/**
 * Unified white-label product slug & merchant SKU normalization layer.
 *
 * Keeps database `products.slug` untouched so supplier fulfillment bindings and
 * historical order snapshots remain 100% intact, while ensuring zero upstream
 * supplier identifiers (bitrefill, 5sim, kuajingzy, didipifa, xingxuan, etc.)
 * ever leak into public URLs, SEO canonical/sitemap/JSON-LD, or customer UI.
 */

const LEGACY_EXACT_SLUG_MAP = Object.freeze({
  "temp-phone-5sim-service": "global-sms-verification",
});

const PUBLIC_TO_LEGACY_EXACT_SLUG_MAP = Object.freeze({
  "global-sms-verification": "temp-phone-5sim-service",
});

const LEGACY_UPSTREAM_PREFIX_RE =
  /^(?:bitrefill|kuajingzy|didipifa|xingxuan|xiamuid|tigeracc|fivesim|5sim|fivemail|5mail|daju|simcardhome|sch)-/i;
const LEGACY_UPSTREAM_SKU_PREFIX_RE =
  /^(?:bitrefill|kuajingzy|didipifa|xingxuan|xiamuid|tigeracc|fivesim|5sim|fivemail|5mail|daju|simcardhome|sch)[-_:]$/i;
const LEGACY_UPSTREAM_LOOKUP_PREFIXES = Object.freeze([
  "bitrefill",
  "kuajingzy",
  "didipifa",
  "xingxuan",
  "xiamuid",
  "tigeracc",
  "fivesim",
  "5sim",
  "fivemail",
  "5mail",
  "daju",
  "simcardhome",
  "sch",
]);
const UPSTREAM_TOKEN_IN_CODE_RE =
  /(?:^|[-_:])(?:bitrefill|5sim|fivesim|fivemail|5mail|kuajingzy|didipifa|xingxuan|xiamuid|tigeracc|hanfolk|daju|simcardhome|sch)(?=[-_:]|$)/gi;
const SKU_UPSTREAM_PREFIX_RE = /^(?:BFR|KJZ|DDPF|XX|XM|TGA|F5S|FM|FVM|HF|DAJU|SCH)[-_:]$/i;
const SKU_UPSTREAM_HEAD_RE = /^(?:BFR|KJZ|DDPF|XX|XM|TGA|F5S|FM|FVM|HF|DAJU|SCH)[-_:]|^(?:bitrefill|kuajingzy|didipifa|xingxuan|xiamuid|tigeracc|fivesim|5sim|fivemail|5mail|daju|simcardhome|sch)[-_:]$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATIC_ASSET_EXT_RE = /\.(?:png|jpe?g|gif|webp|svg|ico|css|js|mjs|cjs|map|json|xml|txt|woff2?|ttf|eot|pdf|mp4|webm)$/i;

const MERCHANT_SKU_MAX_LENGTH = 50;

/**
 * Strips known upstream supplier prefixes and remaps legacy exact upstream slugs
 * to clean, idempotent white-label public slugs.
 *
 * @param {string | null | undefined} rawSlug
 * @returns {string}
 */
export function toPublicProductSlug(rawSlug) {
  const trimmed = String(rawSlug ?? "").trim();
  if (!trimmed) return "";

  const lower = trimmed.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(LEGACY_EXACT_SLUG_MAP, lower)) {
    return LEGACY_EXACT_SLUG_MAP[lower];
  }

  let current = trimmed;
  let guard = 0;
  while (LEGACY_UPSTREAM_PREFIX_RE.test(current) && guard < 4) {
    const next = current.replace(LEGACY_UPSTREAM_PREFIX_RE, "").replace(/^-+/, "");
    if (!next) break;
    current = next;
    guard += 1;
  }

  const normalizedAfterStrip = current.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(LEGACY_EXACT_SLUG_MAP, normalizedAfterStrip)) {
    return LEGACY_EXACT_SLUG_MAP[normalizedAfterStrip];
  }

  return current;
}

/**
 * Returns true when `rawSlug` contains a legacy upstream prefix or exact upstream slug
 * that maps to a different white-label public slug.
 *
 * @param {string | null | undefined} rawSlug
 * @returns {boolean}
 */
export function isLegacyUpstreamProductSlug(rawSlug) {
  const trimmed = String(rawSlug ?? "").trim();
  if (!trimmed) return false;
  return toPublicProductSlug(trimmed).toLowerCase() !== trimmed.toLowerCase();
}

/**
 * Returns prioritized DB `products.slug` lookup candidates for a public (or legacy) slug.
 * Exact match is always first so future non-prefixed slugs never collide with prefixed rows.
 *
 * Priority order:
 * 1. Exact `publicSlug`
 * 2. Exact legacy remap (e.g. `global-sms-verification` -> `temp-phone-5sim-service`)
 * 3. `bitrefill-${publicSlug}` (primary gift-card catalog)
 * 4. Normalized white-label fallback if a legacy slug was passed directly
 *
 * @param {string | null | undefined} publicSlug
 * @returns {string[]}
 */
export function getDbProductSlugCandidates(publicSlug) {
  const clean = String(publicSlug ?? "").trim();
  if (!clean) return [];

  const candidates = [];
  const seen = new Set();
  const push = (value) => {
    const v = String(value ?? "").trim();
    if (!v || seen.has(v)) return;
    seen.add(v);
    candidates.push(v);
  };

  push(clean);

  const lower = clean.toLowerCase();
  if (lower !== clean) {
    push(lower);
  }

  if (Object.prototype.hasOwnProperty.call(PUBLIC_TO_LEGACY_EXACT_SLUG_MAP, lower)) {
    push(PUBLIC_TO_LEGACY_EXACT_SLUG_MAP[lower]);
  }

  if (!UUID_RE.test(clean)) {
    if (!isLegacyUpstreamProductSlug(clean)) {
      push(`bitrefill-${clean}`);
      if (lower !== clean) {
        push(`bitrefill-${lower}`);
      }
      for (const prefix of LEGACY_UPSTREAM_LOOKUP_PREFIXES) {
        if (prefix === "bitrefill") continue;
        push(`${prefix}-${lower}`);
      }
    } else {
      const stripped = toPublicProductSlug(clean);
      if (stripped) {
        push(stripped);
      }
    }
  }

  return candidates;
}

/**
 * Picks the highest-priority DB row matching `candidates` order from a batch query result.
 *
 * @template {{ slug?: string | null }} T
 * @param {T[] | null | undefined} rows
 * @param {string[]} candidates
 * @returns {T | null}
 */
export function pickPreferredProductRowBySlugCandidates(rows, candidates) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  if (!Array.isArray(candidates) || candidates.length === 0) return rows[0] ?? null;

  for (const candidate of candidates) {
    const exact = rows.find((row) => String(row?.slug ?? "") === candidate);
    if (exact) return exact;
  }
  for (const candidate of candidates) {
    const lowerCandidate = candidate.toLowerCase();
    const ci = rows.find((row) => String(row?.slug ?? "").trim().toLowerCase() === lowerCandidate);
    if (ci) return ci;
  }
  return rows[0] ?? null;
}

function fnv1aSuffix(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).padStart(7, "0").slice(0, 7).toUpperCase();
}

/**
 * Generates a canonical, Google Merchant Center compatible (<= 50 chars) white-label
 * merchant SKU such as `JL-GOOGLE-PLAY-JAPAN`, guaranteeing zero upstream branding.
 *
 * @param {string | null | undefined} rawSlug
 * @param {string | null | undefined} [fallbackId]
 * @returns {string}
 */
export function toPublicMerchantSku(rawSlug, fallbackId = "") {
  const publicSlug = toPublicProductSlug(rawSlug) || toPublicProductSlug(fallbackId) || String(fallbackId ?? "").trim();
  const sanitized = publicSlug
    .replace(/^(?:BFR|KJZ|DDPF|XX|F5S|FM|FVM|HF|DAJU|SCH)[-_:]?/i, (m) => (/[-_:]$/.test(m) ? "" : m))
    .replace(UPSTREAM_TOKEN_IN_CODE_RE, "-")
    .replace(/[^A-Za-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .toUpperCase();
  UPSTREAM_TOKEN_IN_CODE_RE.lastIndex = 0;

  const base = sanitized ? (sanitized.startsWith("JL-") ? sanitized : `JL-${sanitized}`) : "JL-DIGITAL-ITEM";
  if (base.length <= MERCHANT_SKU_MAX_LENGTH) return base;

  const suffix = fnv1aSuffix(base);
  const head = base.slice(0, MERCHANT_SKU_MAX_LENGTH - 8).replace(/-+$/g, "");
  return `${head}-${suffix}`;
}

/**
 * Sanitizes a customer-visible SKU code so upstream supplier prefixes (e.g. `BFR-*`, `bitrefill-*`)
 * never leak to storefront or customer order payloads.
 *
 * @param {string | null | undefined} rawCode
 * @returns {string | null}
 */
export function sanitizePublicSkuCode(rawCode) {
  const trimmed = String(rawCode ?? "").trim();
  if (!trimmed) return null;

  const hasUpstreamPrefix =
    SKU_UPSTREAM_PREFIX_RE.test(trimmed) ||
    SKU_UPSTREAM_HEAD_RE.test(trimmed) ||
    /^(?:bitrefill|kuajingzy|didipifa|xingxuan|xiamuid|tigeracc|fivesim|5sim|fivemail|5mail|daju|simcardhome|sch)[-_:]/.test(
      trimmed.toLowerCase()
    ) ||
    LEGACY_UPSTREAM_SKU_PREFIX_RE.test(trimmed) ||
    UPSTREAM_TOKEN_IN_CODE_RE.test(trimmed);
  UPSTREAM_TOKEN_IN_CODE_RE.lastIndex = 0;

  if (!hasUpstreamPrefix) return trimmed;

  const cleaned = trimmed
    .replace(/^BFR[-_:]/i, "JL-GC-")
    .replace(/^(?:KJZ|DDPF|XX|XM|F5S|FM|FVM|HF|DAJU|SCH)[-_:]*/i, (m) => (/[-_:]$/.test(m) ? "JL-" : m))
    .replace(
      /^(?:bitrefill|kuajingzy|didipifa|xingxuan|xiamuid|tigeracc|fivesim|5sim|fivemail|5mail|daju|simcardhome|sch)[-_:]$/i,
      "JL-ITEM"
    )
    .replace(
      /^(?:bitrefill|kuajingzy|didipifa|xingxuan|xiamuid|tigeracc|fivesim|5sim|fivemail|5mail|daju|simcardhome|sch)[-_:]?/i,
      (m, offset, str) => {
        if (/[-_:]$/.test(m) || m.length === str.length) return "JL-";
        return m;
      }
    )
    .replace(UPSTREAM_TOKEN_IN_CODE_RE, "-")
    .replace(/[-_:]*:[-_:]*/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-_:]+|[-_:]+$/g, "");
  UPSTREAM_TOKEN_IN_CODE_RE.lastIndex = 0;

  return cleaned || null;
}

/**
 * Resolves a safe, relative HTTP 301 redirect target when a visitor or crawler hits
 * a legacy upstream product path (`/products/bitrefill-*`, `/en/products/bitrefill-*`,
 * `/products/temp-phone-5sim-service`, etc.).
 *
 * Strictly rejects traversal, protocol-relative, multi-segment, static-asset, or
 * control-character payloads to prevent open redirects.
 *
 * @param {string | null | undefined} pathname
 * @param {string | null | undefined} [search]
 * @returns {{ destinationPath: string; status: 301; publicSlug: string } | null}
 */
export function resolveLegacyProductPathRedirect(pathname, search = "") {
  const rawPath = String(pathname ?? "");
  if (!rawPath || rawPath.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(rawPath)) {
    return null;
  }

  const match = rawPath.match(/^(\/en)?\/products\/([^/]+)\/?$/i);
  if (!match) return null;

  const localePrefix = match[1] ? "/en" : "";
  const rawSegment = match[2];
  if (!rawSegment || rawSegment.length > 200 || STATIC_ASSET_EXT_RE.test(rawSegment)) {
    return null;
  }

  let decodedSegment = "";
  try {
    decodedSegment = decodeURIComponent(rawSegment).trim();
  } catch {
    return null;
  }

  if (
    !decodedSegment ||
    decodedSegment.length > 160 ||
    decodedSegment.includes("/") ||
    decodedSegment.includes("\\") ||
    decodedSegment.includes("..") ||
    /[\u0000-\u001f\u007f]/.test(decodedSegment) ||
    STATIC_ASSET_EXT_RE.test(decodedSegment)
  ) {
    return null;
  }

  if (!isLegacyUpstreamProductSlug(decodedSegment)) {
    return null;
  }

  const publicSlug = toPublicProductSlug(decodedSegment);
  if (
    !publicSlug ||
    publicSlug.toLowerCase() === decodedSegment.toLowerCase() ||
    publicSlug.includes("/") ||
    publicSlug.includes("\\") ||
    publicSlug.includes("..") ||
    /[\u0000-\u001f\u007f]/.test(publicSlug)
  ) {
    return null;
  }

  const safePath = `${localePrefix}/products/${encodeURIComponent(publicSlug)}`;
  if (!safePath.startsWith("/") || safePath.startsWith("//")) {
    return null;
  }

  let safeQuery = "";
  const rawSearch = String(search ?? "").trim();
  if (rawSearch && !/[\u0000-\u001f\u007f]/.test(rawSearch)) {
    try {
      const strippedSearch = rawSearch.startsWith("?") ? rawSearch.slice(1) : rawSearch;
      const params = new URLSearchParams(strippedSearch);
      const serialized = params.toString();
      if (serialized) {
        safeQuery = `?${serialized}`;
      }
    } catch {
      safeQuery = "";
    }
  }

  return {
    destinationPath: `${safePath}${safeQuery}`,
    status: 301,
    publicSlug,
  };
}
