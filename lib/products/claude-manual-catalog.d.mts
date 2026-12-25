export type ClaudeManualVariant =
  | "kyc_us"
  | "portal_us"
  | "cvp_us"
  | "kyc_kr"
  | "portal_kr"
  | "portal_uu"
  | "pro_kyc_24h"
  | "pro_no_kyc"
  | "kyc";

export type ClaudeManualProductSpec = {
  readonly slug: string;
  readonly variant: "kyc_us" | "portal_us" | "cvp_us" | "kyc_kr" | "portal_kr";
  readonly name: string;
  readonly priceCny: number;
  readonly costCny: number;
  readonly region: "us" | "kr";
  readonly serviceKind: "kyc" | "portal" | "cvp";
  readonly etaLabel: string;
  readonly stock: number;
  readonly sortOrder: number;
  readonly shortDescription: string;
  readonly description: string;
};

export const CLAUDE_MANUAL_DEFAULT_IMAGE_URL: string;
export const CLAUDE_MANUAL_PRODUCTS: ReadonlyArray<ClaudeManualProductSpec>;
export const CLAUDE_MANUAL_NEW_SLUGS: ReadonlyArray<string>;

export function resolveClaudeManualVariant(
  product:
    | { slug?: string | null; name?: string | null; metadata?: Record<string, unknown> | null }
    | null
    | undefined
): ClaudeManualVariant;

export function isClaudeManualVerificationProduct(
  product:
    | { slug?: string | null; name?: string | null; metadata?: Record<string, unknown> | null }
    | null
    | undefined
): boolean;

export function getClaudeManualProductBySlug(
  slug: string | null | undefined
): ClaudeManualProductSpec | null;

export function isLegacyClaudeVerificationToRetire(
  row: { slug?: string | null; name?: string | null; status?: string | null } | null | undefined
): boolean;
