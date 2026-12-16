export type EcoSiteId = "jianlian" | "weavetok" | "naifuair" | "hub";
export type EcoTargetSite = "weavetok" | "naifuair";
export type EcoFundSource = "paid_balance" | "matured_commission";
export type EcoRefundReason = "owner_rejected" | "audit_expired" | "credit_failed";

export declare const ECO_SITE_ID: "jianlian";
export declare const ECO_ALLOWED_TARGET_SITES: readonly EcoTargetSite[];
export declare const ECO_ALLOWED_FUND_SOURCES: readonly EcoFundSource[];
export declare const ECO_ALLOWED_HUB_CALLERS: readonly ["hub"];
export declare const ECO_ALLOWED_REFUND_REASONS: readonly EcoRefundReason[];

export declare const ECO_MIN_AMOUNT_CENTS: 100;
export declare const ECO_MAX_AMOUNT_CENTS: 20000;
export declare const ECO_TIMESTAMP_SKEW_SECONDS: 60;
export declare const ECO_NONCE_TTL_SECONDS: 180;
export declare const ECO_AUDIT_EXPIRE_SECONDS: 86400;

export declare const ECO_OTP_TTL_SECONDS: 300;
export declare const ECO_OTP_MAX_ATTEMPTS: 5;
export declare const ECO_OTP_COOLDOWN_SECONDS: 60;
export declare const ECO_OTP_MAX_PER_HOUR: 5;

export declare const ECO_INTERNAL_FINALIZE_PATH: "/api/internal/eco-transfer/finalize";
export declare const ECO_INTERNAL_REFUND_PATH: "/api/internal/eco-transfer/refund";
export declare const ECO_HUB_LOOKUP_TARGET_PATH: "/internal/v1/lookup-target";
export declare const ECO_HUB_SUBMIT_AUDIT_PATH: "/internal/v1/submit-audit";

export declare const ECO_ERROR_CODES: Readonly<{
  ONE_WAY_VALVE_BLOCKED: "ONE_WAY_VALVE_BLOCKED";
  EMAIL_NOT_VERIFIED: "EMAIL_NOT_VERIFIED";
  EMAIL_CHANGE_COOLDOWN: "EMAIL_CHANGE_COOLDOWN";
  TARGET_ACCOUNT_NOT_FOUND: "TARGET_ACCOUNT_NOT_FOUND";
  TARGET_ACCOUNT_DISABLED: "TARGET_ACCOUNT_DISABLED";
  INSUFFICIENT_MATURED_FUNDS: "INSUFFICIENT_MATURED_FUNDS";
  AMOUNT_OUT_OF_RANGE: "AMOUNT_OUT_OF_RANGE";
  OTP_RATE_LIMITED: "OTP_RATE_LIMITED";
  OTP_INVALID_OR_EXPIRED: "OTP_INVALID_OR_EXPIRED";
  DUPLICATE_TRANSFER_ID: "DUPLICATE_TRANSFER_ID";
  CIRCUIT_BREAKER_TRIPPED: "CIRCUIT_BREAKER_TRIPPED";
  DUAL_SIGNATURE_INVALID: "DUAL_SIGNATURE_INVALID";
  SIGNATURE_INVALID: "SIGNATURE_INVALID";
  HUB_SUBMIT_FAILED: "HUB_SUBMIT_FAILED";
}>;

export type EcoErrorCode = (typeof ECO_ERROR_CODES)[keyof typeof ECO_ERROR_CODES];

export declare function normalizeEcoEmail(email: string | null | undefined): string;
export declare function sha256LowerHex(input: string | Buffer | Uint8Array): string;
export declare function isAllowedTargetSite(site: unknown): site is EcoTargetSite;
export declare function isAllowedFundSource(source: unknown): source is EcoFundSource;
export declare function isValidAmountCents(value: unknown): value is number;
export declare function isValidUnixSeconds(value: unknown): value is number;
export declare function isValidOwnerTgId(value: unknown): value is string;
export declare function isValidTransferId(transferId: unknown, expectedTargetSite?: EcoTargetSite): boolean;
export declare function generateTransferId(targetSite: EcoTargetSite): string;
export declare function generateEcoNonce(): string;
export declare function formatCentsToYuan(amountCents: number): string;
export declare function targetSiteDisplayName(targetSite: EcoTargetSite | string): string;

export declare function buildHttpCanonicalString(input: {
  method: string;
  pathWithQuery: string;
  timestamp: string | number;
  nonce: string;
  rawBody: Buffer | Uint8Array | string;
}): string;

export declare function buildSourceFreezeProofMessage(input: {
  transferId: string;
  sourceSite?: "jianlian";
  targetSite: EcoTargetSite;
  emailSha256: string;
  amountCents: number;
  frozenAt: number;
  expiresAt: number;
}): string;

export declare function normalizePemMaterial(rawPem: string | null | undefined): string;
export declare function signEd25519Base64(message: string | Buffer, privateKeyPem: string): string;
export declare function verifyEd25519Base64(message: string | Buffer, signatureBase64: string, publicKeyPem: string): boolean;

export declare function buildSignedEcoHttpHeaders(input: {
  caller?: EcoSiteId;
  keyId?: string;
  method: string;
  pathWithQuery: string;
  rawBody: Buffer | Uint8Array | string;
  privateKeyPem: string;
  timestamp?: number;
  nonce?: string;
}): Record<string, string>;

export declare function verifyIncomingEcoHttpRequest(input: {
  method: string;
  pathWithQuery: string;
  headers: Headers | Record<string, string | string[] | undefined>;
  rawBodyBytes: Buffer | Uint8Array;
  allowedCallers?: readonly string[];
  publicKeyByCaller: Record<string, string | undefined>;
  nowUnix?: number;
  consumeNonce: (caller: string, nonce: string) => Promise<boolean> | boolean;
}): Promise<
  | { ok: true; caller: string; keyId: string; timestamp: number; nonce: string }
  | { ok: false; code: "SIGNATURE_INVALID"; reason: string }
>;

export declare function buildOtpAntiPhishingText(input: {
  amountCents: number;
  targetSite: EcoTargetSite;
  code: string;
}): string;
