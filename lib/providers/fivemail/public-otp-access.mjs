// Public `/api/otp/[token]` access policy for 5mail API OTP mailboxes (P2-2).
// Scope: ONLY `api_otp_mailboxes` public tokens. Never used for eco_transfer_otps
// or any balance-transfer verification code.
//
// Pure, read-only decision helpers: no database writes, no schema change.
// Lifetimes are derived from the immutable `api_otp_mailboxes.created_at`.

// After this age a public link stops returning codes entirely (HTTP 410).
export const PUBLIC_OTP_LINK_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
// After this age a still-waiting mailbox no longer proxies to the upstream provider.
export const PUBLIC_OTP_UPSTREAM_POLL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const REVOKED_ORDER_STATUSES = new Set(["refunded", "cancelled"]);
const REVOKED_PAYMENT_STATUSES = new Set(["refunded"]);

function parseTimestampMs(value) {
  if (value === null || value === undefined || value === "") return NaN;
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? ms : NaN;
}

function normalizeOrderRelation(order) {
  if (Array.isArray(order)) return order[0] ?? null;
  return order && typeof order === "object" ? order : null;
}

/**
 * Decide whether a public OTP link may be served.
 * @returns {{ allowed: true, upstreamPollAllowed: boolean } | { allowed: false, reason: "revoked" | "expired" }}
 */
export function evaluatePublicOtpAccess({ createdAt, order, nowMs = Date.now() } = {}) {
  const relation = normalizeOrderRelation(order);
  // Fail closed: a mailbox must belong to a resolvable order.
  if (!relation) return { allowed: false, reason: "revoked" };
  const orderStatus = String(relation.status ?? "").trim().toLowerCase();
  const paymentStatus = String(relation.payment_status ?? "").trim().toLowerCase();
  // Full refund / cancellation revokes delivered links. Partial refunds keep the
  // order status and payment status unchanged, so delivered mailboxes stay usable.
  if (REVOKED_ORDER_STATUSES.has(orderStatus) || REVOKED_PAYMENT_STATUSES.has(paymentStatus)) {
    return { allowed: false, reason: "revoked" };
  }

  const createdMs = parseTimestampMs(createdAt);
  // Fail closed on a missing/invalid creation time (column is NOT NULL DEFAULT now()).
  if (!Number.isFinite(createdMs)) return { allowed: false, reason: "expired" };
  const ageMs = nowMs - createdMs;
  if (ageMs > PUBLIC_OTP_LINK_MAX_AGE_MS) return { allowed: false, reason: "expired" };
  return { allowed: true, upstreamPollAllowed: ageMs <= PUBLIC_OTP_UPSTREAM_POLL_WINDOW_MS };
}
