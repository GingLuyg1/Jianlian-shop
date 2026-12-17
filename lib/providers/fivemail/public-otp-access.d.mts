export const PUBLIC_OTP_LINK_MAX_AGE_MS: number;
export const PUBLIC_OTP_UPSTREAM_POLL_WINDOW_MS: number;

export type PublicOtpOrderRelation = {
  status?: string | null;
  payment_status?: string | null;
};

export function evaluatePublicOtpAccess(input?: {
  createdAt?: string | null;
  order?: PublicOtpOrderRelation | PublicOtpOrderRelation[] | null;
  nowMs?: number;
}): { allowed: true; upstreamPollAllowed: boolean } | { allowed: false; reason: "revoked" | "expired" };
