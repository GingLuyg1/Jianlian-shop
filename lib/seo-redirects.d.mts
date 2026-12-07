export type CanonicalReplacementCandidate = {
  id: string;
  slug: string | null;
  name: string | null;
  status: string;
  stock?: number | null;
  updated_at?: string | null;
};

export function stripTrailingRandomSlugSuffix(slug: string | null | undefined): string;
export function normalizeProductTitleForMatch(name: string | null | undefined): string;
export function pickCanonicalActiveReplacement(
  retired: { id?: string; slug?: string | null; name?: string | null },
  candidates: CanonicalReplacementCandidate[]
): { id: string; slug: string } | null;
export function resolveLegacyProductSlugFallbackPath(
  rawSlug: string | null | undefined,
  locale?: "zh-CN" | "en"
): string | null;
