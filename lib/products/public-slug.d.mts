export declare function toPublicProductSlug(rawSlug: string | null | undefined): string;

export declare function isLegacyUpstreamProductSlug(rawSlug: string | null | undefined): boolean;

export declare function getDbProductSlugCandidates(publicSlug: string | null | undefined): string[];

export declare function pickPreferredProductRowBySlugCandidates<T extends { slug?: string | null }>(
  rows: T[] | null | undefined,
  candidates: string[]
): T | null;

export declare function toPublicMerchantSku(
  rawSlug: string | null | undefined,
  fallbackId?: string | null | undefined
): string;

export declare function sanitizePublicSkuCode(rawCode: string | null | undefined): string | null;

export type LegacyProductPathRedirect = {
  destinationPath: string;
  status: 301;
  publicSlug: string;
};

export declare function resolveLegacyProductPathRedirect(
  pathname: string | null | undefined,
  search?: string | null | undefined
): LegacyProductPathRedirect | null;
