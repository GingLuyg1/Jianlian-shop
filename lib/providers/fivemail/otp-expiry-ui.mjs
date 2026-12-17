// Shared UI copy & reason mapping for 5mail public OTP expiry / revocation states (P2-2).
// Pure, side-effect free helpers shared across API Route Handlers, UI components, and tests.

export const FIVEMAIL_OTP_EXPIRED_REASONS = Object.freeze([
  "revoked",
  "poll_window_expired",
  "link_expired",
]);

const KNOWN_REASONS = new Set(FIVEMAIL_OTP_EXPIRED_REASONS);

export function normalizeOtpExpiredReason(reason) {
  if (typeof reason !== "string") return null;
  const normalized = reason.trim().toLowerCase();
  return KNOWN_REASONS.has(normalized) ? normalized : null;
}

/**
 * Maps `evaluatePublicOtpAccess()` result + mailbox `otp_status` into the public UI reason enum.
 * @returns {"revoked" | "poll_window_expired" | "link_expired" | null}
 */
export function resolveOtpExpiredReasonFromAccess(access, otpStatus) {
  if (!access || typeof access !== "object") return null;
  if (!access.allowed) {
    return access.reason === "revoked" ? "revoked" : "link_expired";
  }
  if (!access.upstreamPollAllowed && otpStatus !== "done") {
    return "poll_window_expired";
  }
  return null;
}

const REASON_META = Object.freeze({
  revoked: Object.freeze({
    reason: "revoked",
    badge: "订单已撤回",
    message: "该接码链接已失效：关联订单已退款或取消，无法继续取码。",
    badgeEn: "Order Revoked",
    messageEn: "This OTP link has been revoked because the associated order was refunded or cancelled.",
    tone: "rose",
  }),
  poll_window_expired: Object.freeze({
    reason: "poll_window_expired",
    badge: "已超取码窗口",
    message: "该接码邮箱已超过 7 天取码窗口且未收到验证码，系统已停止拉取新邮件。",
    badgeEn: "Poll Window Expired",
    messageEn: "This mailbox exceeded the 7-day polling window without receiving a code and is no longer polled.",
    tone: "amber",
  }),
  link_expired: Object.freeze({
    reason: "link_expired",
    badge: "链接已过期",
    message: "该接码链接已超过 30 天最长有效期，为保障隐私安全已停止展示历史验证码。",
    badgeEn: "Link Expired",
    messageEn: "This OTP link has exceeded its 30-day maximum lifetime and is no longer accessible for security.",
    tone: "slate",
  }),
});

const FALLBACK_META = Object.freeze({
  reason: null,
  badge: "已失效",
  message: "该接码邮箱已过有效期，无法继续取码。",
  badgeEn: "Expired",
  messageEn: "This OTP mailbox has expired and can no longer fetch codes.",
  tone: "slate",
});

export function getOtpExpiredReasonMeta(reason) {
  const normalized = normalizeOtpExpiredReason(reason);
  if (!normalized) return FALLBACK_META;
  return REASON_META[normalized];
}
