export type ChainUserPaymentAction =
  | "continue_active_payment"
  | "renew_payment_session"
  | "view_status"
  | "rejected"
  | "paid"
  | "closed";

export declare function pow10(decimals: number): bigint;
export declare function ceilDiv(numerator: bigint, denominator: bigint): bigint;
export declare function decimalString(value: unknown): string;
export declare function decimalToScaled(value: string, scale: number): bigint;
export declare function scaledToDecimal(value: bigint, scale: number): string;
export declare function scaledToFixedDecimal(value: bigint, scale: number): string;
export declare function normalizeDecimal(
  value: unknown,
  scale: number,
  rounding?: "truncate" | "ceil"
): string;
export declare function decimalToRawAmount(value: string, decimals: number): bigint;
export declare function rawToDecimal(raw: bigint, decimals: number): string;
export declare function isUniqueViolation(error: unknown): boolean;
export declare function getChainUserPaymentAction(
  session: {
    status: string;
    expires_at: string;
    manual_review_decision?: string | null;
  },
  nowMs?: number
): ChainUserPaymentAction;
