export type FivemailOtpExpiredReason = "revoked" | "poll_window_expired" | "link_expired";

export type FivemailOtpExpiredReasonMeta = {
  readonly reason: FivemailOtpExpiredReason | null;
  readonly badge: string;
  readonly message: string;
  readonly badgeEn: string;
  readonly messageEn: string;
  readonly tone: "rose" | "amber" | "slate";
};

export const FIVEMAIL_OTP_EXPIRED_REASONS: readonly FivemailOtpExpiredReason[];

export function normalizeOtpExpiredReason(reason: unknown): FivemailOtpExpiredReason | null;

export function resolveOtpExpiredReasonFromAccess(
  access:
    | { allowed: true; upstreamPollAllowed: boolean }
    | { allowed: false; reason: "revoked" | "expired" }
    | null
    | undefined,
  otpStatus: string | null | undefined
): FivemailOtpExpiredReason | null;

export function getOtpExpiredReasonMeta(reason: unknown): FivemailOtpExpiredReasonMeta;
