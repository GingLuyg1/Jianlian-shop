/**
 * Pure SEO canonical-redirect helpers to eliminate GSC "Duplicate, Google chose different
 * canonical than user" conflicts (caused by inactive/retired SKUs colliding with active
 * replacements) and recover link equity from legacy deleted product slugs (404s).
 */

const TRAILING_HEX_SUFFIX_RE = /-[0-9a-f]{4,8}$/i;

/**
 * Strips a trailing auto-generated 4..8 char hex disambiguator suffix from a slug.
 * Example: `tg-p216-365d-ready-5982` -> `tg-p216-365d-ready`
 * @param {string | null | undefined} slug
 * @returns {string}
 */
export function stripTrailingRandomSlugSuffix(slug) {
  const clean = String(slug ?? "").trim().toLowerCase();
  if (!clean) return "";
  return clean.replace(TRAILING_HEX_SUFFIX_RE, "");
}

/**
 * Normalizes a product name for exact duplicate-title matching across suppliers.
 * @param {string | null | undefined} name
 * @returns {string}
 */
export function normalizeProductTitleForMatch(name) {
  return String(name ?? "")
    .replace(/[\u200B-\u200D\uFEFF\uFE0F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Picks the best active replacement product for an inactive/retired product so the old URL
 * can 308 permanentRedirect to the live canonical product URL instead of splitting Google's
 * canonical signal or returning 404.
 *
 * @param {{ id?: string; slug?: string | null; name?: string | null }} retired
 * @param {Array<{ id: string; slug: string | null; name: string | null; status: string; stock?: number | null; updated_at?: string | null }>} candidates
 * @returns {{ id: string; slug: string } | null}
 */
export function pickCanonicalActiveReplacement(retired, candidates) {
  if (!retired || !Array.isArray(candidates) || candidates.length === 0) return null;

  const retiredId = String(retired.id ?? "").toLowerCase();
  const retiredSlug = String(retired.slug ?? "").trim().toLowerCase();
  const retiredBaseSlug = stripTrailingRandomSlugSuffix(retiredSlug);
  const retiredTitle = normalizeProductTitleForMatch(retired.name);

  const activePool = candidates.filter((c) => {
    if (!c || c.status !== "active" || !c.slug) return false;
    if (retiredId && String(c.id).toLowerCase() === retiredId) return false;
    if (retiredSlug && String(c.slug).trim().toLowerCase() === retiredSlug) return false;
    return true;
  });

  if (activePool.length === 0) return null;

  const rank = (a, b) => {
    const stockA = Number(a.stock ?? 0) > 0 ? 1 : 0;
    const stockB = Number(b.stock ?? 0) > 0 ? 1 : 0;
    if (stockA !== stockB) return stockB - stockA;
    const stockDiff = Number(b.stock ?? 0) - Number(a.stock ?? 0);
    if (stockDiff !== 0) return stockDiff;
    const timeA = Date.parse(String(a.updated_at ?? "")) || 0;
    const timeB = Date.parse(String(b.updated_at ?? "")) || 0;
    return timeB - timeA;
  };

  // Tier 1: Exact normalized title match (e.g. `kj-35b251de` -> `threads-th-2fa-jp-44bf`,
  // or `tg-p216-365d-ready` -> `tg-p216-365d-ready-5982`)
  if (retiredTitle) {
    const exactTitleMatches = activePool
      .filter((c) => normalizeProductTitleForMatch(c.name) === retiredTitle)
      .sort(rank);
    if (exactTitleMatches.length > 0 && exactTitleMatches[0].slug) {
      return { id: exactTitleMatches[0].id, slug: exactTitleMatches[0].slug };
    }
  }

  // Tier 2: Same base slug after stripping trailing 4-8 hex random suffix
  if (retiredBaseSlug && retiredBaseSlug.length >= 6) {
    const slugMatches = activePool
      .filter((c) => stripTrailingRandomSlugSuffix(c.slug) === retiredBaseSlug)
      .sort(rank);
    if (slugMatches.length > 0 && slugMatches[0].slug) {
      return { id: slugMatches[0].id, slug: slugMatches[0].slug };
    }
  }

  return null;
}

/**
 * Maps known retired/deleted legacy product slug patterns observed in GSC 404s
 * to the closest live category or canonical storefront page (308 redirect).
 * Returns null for truly random/unknown paths so arbitrary junk URLs still 404 cleanly.
 *
 * @param {string | null | undefined} rawSlug
 * @param {"zh-CN" | "en"} [locale]
 * @returns {string | null}
 */
export function resolveLegacyProductSlugFallbackPath(rawSlug, locale = "zh-CN") {
  const slug = String(rawSlug ?? "").trim().toLowerCase();
  if (!slug) return null;
  const prefix = locale === "en" ? "/en" : "";

  // Legacy semantic Apple ID & Telegram / Facebook / Threads slugs
  // Note: opaque random-hex `kj-*` slugs with no 1-to-1 replacement intentionally return
  // true HTTP 404 (redirecting deleted generic IDs to a category page triggers GSC Soft 404).
  if (
    slug === "apple-id" ||
    slug.startsWith("dig-apple-id-") ||
    slug.startsWith("appleid-") ||
    slug.startsWith("tg-p") ||
    slug.startsWith("fb-") ||
    slug.startsWith("threads-")
  ) {
    return `${prefix}/products/digital-accounts`;
  }

  // Legacy AI membership / Claude / Gemini / ChatGPT slugs
  if (
    slug.startsWith("ai-claude-") ||
    slug.startsWith("ai-") ||
    slug.startsWith("gemini-") ||
    slug.startsWith("chatgpt-") ||
    slug.startsWith("claude-")
  ) {
    return `${prefix}/products/ai-membership`;
  }

  // Legacy SIM / eSIM / Giffgaff topup slugs
  if (
    slug.startsWith("giffgaff-") ||
    slug.startsWith("sim-") ||
    slug.startsWith("esim-") ||
    slug.includes("-sim-")
  ) {
    return `${prefix}/products/sim-cards`;
  }

  // Legacy Steam / Bitrefill / Gift Card slugs
  if (
    slug.startsWith("dig-steam-") ||
    slug.startsWith("bitrefill-") ||
    slug.includes("gift-card")
  ) {
    return `${prefix}/products/gift-cards`;
  }

  return null;
}
