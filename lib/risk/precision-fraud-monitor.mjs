import crypto from "node:crypto";

export const PROXY_PAY_MIN_AMOUNT_CNY = 100;
export const MULTI_BUYER_DISTINCT_THRESHOLD = 2;
export const CROSS_ACCOUNT_BUYER_THRESHOLD = 2;
export const SAME_IP_REGISTER_BURST_THRESHOLD = 3;

export const WATCHED_RISK_STATUSES = new Set([
  "watch",
  "high_risk",
  "restricted",
  "blocked",
]);

const BUYER_FIELD_KEYS = [
  "buyer",
  "buyer_id",
  "openid",
  "payer_openid",
  "buyerOpenId",
  "buyer_open_id",
];

const GUEST_EMAIL_SUFFIX = "@guest.jianlian.shop";

function isSyntheticGuestEmailValue(email) {
  return typeof email === "string" && email.trim().toLowerCase().endsWith(GUEST_EMAIL_SUFFIX);
}

function maskBuyerIdentifier(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  if (text.length <= 6) {
    return `${"*".repeat(Math.max(1, text.length - 2))}${text.slice(-2)}`;
  }
  return `...${text.slice(-6)}`;
}

function readBuyerStringFromObject(obj, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 2) return null;
  for (const key of BUYER_FIELD_KEYS) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === "object" && !Array.isArray(val)) {
      const nested = readBuyerStringFromObject(val, depth + 1);
      if (nested) return nested;
    }
  }
  return null;
}

/**
 * Extracts a payer OpenID/buyer identifier from a payment callback payload
 * (object, URLSearchParams, or form-encoded string) and returns ONLY a
 * SHA-256 hash and a safe masked tail. Never returns the raw identifier.
 */
export function extractBuyerFingerprint(rawPayload) {
  if (!rawPayload) return null;

  let candidate = null;
  if (rawPayload instanceof URLSearchParams) {
    for (const key of BUYER_FIELD_KEYS) {
      const val = rawPayload.get(key);
      if (typeof val === "string" && val.trim()) {
        candidate = val.trim();
        break;
      }
    }
  } else if (typeof rawPayload === "string") {
    const trimmed = rawPayload.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith("{")) {
      try {
        const parsed = JSON.parse(trimmed);
        candidate = readBuyerStringFromObject(parsed);
      } catch {
        candidate = null;
      }
    } else if (trimmed.includes("=")) {
      const params = new URLSearchParams(trimmed);
      for (const key of BUYER_FIELD_KEYS) {
        const val = params.get(key);
        if (typeof val === "string" && val.trim()) {
          candidate = val.trim();
          break;
        }
      }
    }
  } else if (typeof rawPayload === "object") {
    candidate = readBuyerStringFromObject(rawPayload);
  }

  if (!candidate) return null;
  const buyerHash = crypto.createHash("sha256").update(candidate, "utf8").digest("hex");
  const buyerMask = maskBuyerIdentifier(candidate);
  return { buyerHash, buyerMask };
}

/**
 * Evaluates zero-false-positive buyer OpenID anomalies:
 * 1. PROXY_PAY_MULTI_BUYER: same account paid by >= 2 distinct buyer hashes within 30d AND current amount >= ¥100.
 * 2. CROSS_ACCOUNT_SAME_BUYER: same buyer hash used across >= 2 distinct non-guest accounts.
 */
export function evaluateBuyerOpenIdAnomaly({
  currentUserId,
  currentUserEmail = null,
  isCurrentGuest = false,
  currentAmountCny = 0,
  currentBuyerHash,
  currentBuyerMask = "",
  historyRecords = [],
}) {
  const alerts = [];
  const uid = typeof currentUserId === "string" ? currentUserId.trim() : "";
  const hash = typeof currentBuyerHash === "string" ? currentBuyerHash.trim() : "";
  if (!uid || !hash) return { alerts };

  const currentGuest = Boolean(isCurrentGuest) || isSyntheticGuestEmailValue(currentUserEmail);
  const amountNum = Number(currentAmountCny ?? 0);

  const buyersForUser = new Map();
  buyersForUser.set(hash, currentBuyerMask || maskBuyerIdentifier(hash));

  const nonGuestUsersForBuyer = new Set();
  if (!currentGuest) {
    nonGuestUsersForBuyer.add(uid);
  }

  for (const row of Array.isArray(historyRecords) ? historyRecords : []) {
    if (!row || typeof row !== "object") continue;
    const rowUid = typeof row.userId === "string" ? row.userId.trim() : "";
    const rowHash = typeof row.buyerHash === "string" ? row.buyerHash.trim() : "";
    const rowMask = typeof row.buyerMask === "string" ? row.buyerMask.trim() : "";
    const rowEmail = typeof row.userEmail === "string" ? row.userEmail.trim() : "";
    const rowGuest = Boolean(row.isGuest) || isSyntheticGuestEmailValue(rowEmail);

    if (!rowHash) continue;

    if (rowUid === uid && !buyersForUser.has(rowHash)) {
      buyersForUser.set(rowHash, rowMask || maskBuyerIdentifier(rowHash));
    }

    if (rowHash === hash && rowUid && !rowGuest) {
      nonGuestUsersForBuyer.add(rowUid);
    }
  }

  if (
    buyersForUser.size >= MULTI_BUYER_DISTINCT_THRESHOLD &&
    Number.isFinite(amountNum) &&
    amountNum >= PROXY_PAY_MIN_AMOUNT_CNY
  ) {
    alerts.push({
      type: "PROXY_PAY_MULTI_BUYER",
      distinctBuyerCount: buyersForUser.size,
      buyerMasks: Array.from(buyersForUser.values()).slice(0, 6),
      amountCny: amountNum,
    });
  }

  if (!currentGuest && nonGuestUsersForBuyer.size >= CROSS_ACCOUNT_BUYER_THRESHOLD) {
    alerts.push({
      type: "CROSS_ACCOUNT_SAME_BUYER",
      distinctUserCount: nonGuestUsersForBuyer.size,
      userIds: Array.from(nonGuestUsersForBuyer).slice(0, 6),
      buyerMask: currentBuyerMask || maskBuyerIdentifier(hash),
    });
  }

  return { alerts };
}

/**
 * Detects >= 3 non-guest, non-admin accounts registered from the same IP within 24 hours.
 */
export function evaluateSameIpRegistrationBurst({ clientIp, accountsLast24h = [] }) {
  const ip = typeof clientIp === "string" ? clientIp.trim() : "";
  if (!ip || ip === "unknown") {
    return { triggered: false, count: 0, accounts: [] };
  }

  const seen = new Map();
  for (const row of Array.isArray(accountsLast24h) ? accountsLast24h : []) {
    if (!row || typeof row !== "object") continue;
    const role = String(row.role ?? "").trim().toLowerCase();
    if (role === "admin" || role === "super_admin") continue;
    const email = typeof row.email === "string" ? row.email.trim() : "";
    if (isSyntheticGuestEmailValue(email)) continue;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    if (!id || seen.has(id)) continue;
    seen.set(id, { id, email, createdAt: row.created_at ?? row.createdAt ?? null });
  }

  const accounts = Array.from(seen.values());
  return {
    triggered: accounts.length >= SAME_IP_REGISTER_BURST_THRESHOLD,
    count: accounts.length,
    accounts,
  };
}

/**
 * Determines whether a fiat order or recharge activity by a watched/restricted
 * account should trigger a real-time Telegram alert.
 */
export function shouldAlertWatchedAccountFiatActivity({
  riskStatus,
  blockFiatOrder = false,
  blockFiatRecharge = false,
  actionType = "order",
}) {
  const normalizedRisk = String(riskStatus ?? "").trim().toLowerCase();
  if (WATCHED_RISK_STATUSES.has(normalizedRisk)) return true;
  if (actionType === "order" && blockFiatOrder === true) return true;
  if (actionType === "recharge" && blockFiatRecharge === true) return true;
  return false;
}
