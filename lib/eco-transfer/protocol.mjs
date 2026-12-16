import { createHash, createPrivateKey, createPublicKey, randomBytes, sign as cryptoSign, verify as cryptoVerify } from "node:crypto";

export const ECO_SITE_ID = "jianlian";
export const ECO_ALLOWED_TARGET_SITES = Object.freeze(["weavetok", "naifuair"]);
export const ECO_ALLOWED_FUND_SOURCES = Object.freeze(["paid_balance", "matured_commission"]);
export const ECO_ALLOWED_HUB_CALLERS = Object.freeze(["hub"]);
export const ECO_ALLOWED_REFUND_REASONS = Object.freeze(["owner_rejected", "audit_expired", "credit_failed"]);

export const ECO_MIN_AMOUNT_CENTS = 100;
export const ECO_MAX_AMOUNT_CENTS = 20000;
export const ECO_TIMESTAMP_SKEW_SECONDS = 60;
export const ECO_NONCE_TTL_SECONDS = 180;
export const ECO_AUDIT_EXPIRE_SECONDS = 86400;

export const ECO_OTP_TTL_SECONDS = 300;
export const ECO_OTP_MAX_ATTEMPTS = 5;
export const ECO_OTP_COOLDOWN_SECONDS = 60;
export const ECO_OTP_MAX_PER_HOUR = 5;

export const ECO_INTERNAL_FINALIZE_PATH = "/api/internal/eco-transfer/finalize";
export const ECO_INTERNAL_REFUND_PATH = "/api/internal/eco-transfer/refund";
export const ECO_HUB_LOOKUP_TARGET_PATH = "/internal/v1/lookup-target";
export const ECO_HUB_SUBMIT_AUDIT_PATH = "/internal/v1/submit-audit";

export const ECO_ERROR_CODES = Object.freeze({
  ONE_WAY_VALVE_BLOCKED: "ONE_WAY_VALVE_BLOCKED",
  EMAIL_NOT_VERIFIED: "EMAIL_NOT_VERIFIED",
  EMAIL_CHANGE_COOLDOWN: "EMAIL_CHANGE_COOLDOWN",
  TARGET_ACCOUNT_NOT_FOUND: "TARGET_ACCOUNT_NOT_FOUND",
  TARGET_ACCOUNT_DISABLED: "TARGET_ACCOUNT_DISABLED",
  INSUFFICIENT_MATURED_FUNDS: "INSUFFICIENT_MATURED_FUNDS",
  AMOUNT_OUT_OF_RANGE: "AMOUNT_OUT_OF_RANGE",
  OTP_RATE_LIMITED: "OTP_RATE_LIMITED",
  OTP_INVALID_OR_EXPIRED: "OTP_INVALID_OR_EXPIRED",
  DUPLICATE_TRANSFER_ID: "DUPLICATE_TRANSFER_ID",
  CIRCUIT_BREAKER_TRIPPED: "CIRCUIT_BREAKER_TRIPPED",
  DUAL_SIGNATURE_INVALID: "DUAL_SIGNATURE_INVALID",
  SIGNATURE_INVALID: "SIGNATURE_INVALID",
  HUB_SUBMIT_FAILED: "HUB_SUBMIT_FAILED",
});

const TRANSFER_ID_PATTERN = /^eco_jl_(nf|wt)_[a-z0-9]{20}$/;
const NONCE_PATTERN = /^[0-9a-f]{32}$/;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
// Standard RFC 4648 base64 for 64-byte Ed25519 signature (86 base64 chars + "==" = 88 chars, no base64url chars)
const STANDARD_ED25519_B64_PATTERN = /^[A-Za-z0-9+/]{86}==$/;
const DECIMAL_UINT_PATTERN = /^[0-9]+$/;

export function normalizeEcoEmail(email) {
  return String(email ?? "").trim().toLowerCase();
}

export function sha256LowerHex(input) {
  const buf = Buffer.isBuffer(input)
    ? input
    : input instanceof Uint8Array
      ? Buffer.from(input.buffer, input.byteOffset, input.byteLength)
      : Buffer.from(String(input ?? ""), "utf8");
  return createHash("sha256").update(buf).digest("hex");
}

export function isAllowedTargetSite(site) {
  return ECO_ALLOWED_TARGET_SITES.includes(String(site ?? ""));
}

export function isAllowedFundSource(source) {
  return ECO_ALLOWED_FUND_SOURCES.includes(String(source ?? ""));
}

export function isValidAmountCents(value) {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= ECO_MIN_AMOUNT_CENTS &&
    value <= ECO_MAX_AMOUNT_CENTS
  );
}

export function isValidUnixSeconds(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function isValidOwnerTgId(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 32 && DECIMAL_UINT_PATTERN.test(value);
}

export function isValidTransferId(transferId, expectedTargetSite) {
  const value = String(transferId ?? "");
  if (!TRANSFER_ID_PATTERN.test(value)) return false;
  if (expectedTargetSite === "weavetok") return value.startsWith("eco_jl_wt_");
  if (expectedTargetSite === "naifuair") return value.startsWith("eco_jl_nf_");
  return true;
}

export function generateTransferId(targetSite) {
  if (!isAllowedTargetSite(targetSite)) {
    throw new Error(ECO_ERROR_CODES.ONE_WAY_VALVE_BLOCKED);
  }
  const dst2 = targetSite === "weavetok" ? "wt" : "nf";
  const randHex = randomBytes(10).toString("hex"); // 20 lowercase hex chars
  return `eco_jl_${dst2}_${randHex}`;
}

export function generateEcoNonce() {
  return randomBytes(16).toString("hex"); // 32 lowercase hex chars
}

export function formatCentsToYuan(amountCents) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) return "0.00";
  const whole = Math.floor(amountCents / 100);
  const frac = amountCents % 100;
  return `${whole}.${String(frac).padStart(2, "0")}`;
}

export function targetSiteDisplayName(targetSite) {
  if (targetSite === "weavetok") return "Weave Tok";
  if (targetSite === "naifuair") return "奶芙云";
  return String(targetSite ?? "");
}

/**
 * Spec v1.2 Section 3.2 canonical HTTP request string (UTF-8, LF-separated, no trailing newline).
 */
export function buildHttpCanonicalString({ method, pathWithQuery, timestamp, nonce, rawBody }) {
  const upperMethod = String(method ?? "").trim().toUpperCase();
  const path = String(pathWithQuery ?? "");
  const ts = String(timestamp ?? "");
  const nonceStr = String(nonce ?? "");
  const bodySha = sha256LowerHex(rawBody ?? Buffer.alloc(0));
  return ["v1", upperMethod, path, ts, nonceStr, bodySha].join("\n");
}

/**
 * Spec v1.2 Section 3.3 source_freeze_proof plaintext (UTF-8, pipe-delimited, Unix seconds decimal).
 */
export function buildSourceFreezeProofMessage({
  transferId,
  sourceSite = ECO_SITE_ID,
  targetSite,
  emailSha256,
  amountCents,
  frozenAt,
  expiresAt,
}) {
  if (sourceSite !== ECO_SITE_ID) {
    throw new Error(ECO_ERROR_CODES.ONE_WAY_VALVE_BLOCKED);
  }
  if (!isAllowedTargetSite(targetSite)) {
    throw new Error(ECO_ERROR_CODES.ONE_WAY_VALVE_BLOCKED);
  }
  if (!isValidTransferId(transferId, targetSite)) {
    throw new Error("ECO_INVALID_TRANSFER_ID");
  }
  if (!SHA256_HEX_PATTERN.test(String(emailSha256 ?? ""))) {
    throw new Error("ECO_INVALID_EMAIL_SHA256");
  }
  if (!isValidAmountCents(amountCents)) {
    throw new Error(ECO_ERROR_CODES.AMOUNT_OUT_OF_RANGE);
  }
  if (!isValidUnixSeconds(frozenAt) || !isValidUnixSeconds(expiresAt) || expiresAt <= frozenAt) {
    throw new Error("ECO_INVALID_TIMESTAMP");
  }
  return [
    "v1",
    "freeze",
    transferId,
    sourceSite,
    targetSite,
    emailSha256,
    String(amountCents),
    String(frozenAt),
    String(expiresAt),
  ].join("|");
}

export function normalizePemMaterial(rawPem) {
  return String(rawPem ?? "").trim().replace(/\\n/g, "\n");
}

export function signEd25519Base64(message, privateKeyPem) {
  const keyObj = createPrivateKey(normalizePemMaterial(privateKeyPem));
  if (keyObj.asymmetricKeyType !== "ed25519") {
    throw new Error("ECO_PRIVATE_KEY_NOT_ED25519");
  }
  const data = Buffer.isBuffer(message) ? message : Buffer.from(String(message), "utf8");
  return cryptoSign(null, data, keyObj).toString("base64");
}

export function verifyEd25519Base64(message, signatureBase64, publicKeyPem) {
  const sig = String(signatureBase64 ?? "");
  if (!STANDARD_ED25519_B64_PATTERN.test(sig)) return false;
  let sigBuf;
  try {
    sigBuf = Buffer.from(sig, "base64");
  } catch {
    return false;
  }
  if (sigBuf.length !== 64) return false;
  try {
    const keyObj = createPublicKey(normalizePemMaterial(publicKeyPem));
    if (keyObj.asymmetricKeyType !== "ed25519") return false;
    const data = Buffer.isBuffer(message) ? message : Buffer.from(String(message), "utf8");
    return cryptoVerify(null, data, keyObj, sigBuf);
  } catch {
    return false;
  }
}

export function buildSignedEcoHttpHeaders({
  caller = ECO_SITE_ID,
  keyId = `${ECO_SITE_ID}-v1`,
  method,
  pathWithQuery,
  rawBody,
  privateKeyPem,
  timestamp = Math.floor(Date.now() / 1000),
  nonce = generateEcoNonce(),
}) {
  if (!isValidUnixSeconds(timestamp)) {
    throw new Error("ECO_INVALID_TIMESTAMP");
  }
  if (!NONCE_PATTERN.test(String(nonce))) {
    throw new Error("ECO_INVALID_NONCE");
  }
  const canonical = buildHttpCanonicalString({
    method,
    pathWithQuery,
    timestamp: String(timestamp),
    nonce,
    rawBody,
  });
  const signature = signEd25519Base64(canonical, privateKeyPem);
  return {
    "X-Eco-Caller": caller,
    "X-Eco-Key-Id": keyId,
    "X-Eco-Timestamp": String(timestamp),
    "X-Eco-Nonce": nonce,
    "X-Eco-Signature": signature,
  };
}

function readHeaderCaseInsensitive(headers, name) {
  if (!headers) return "";
  if (typeof headers.get === "function") {
    return String(headers.get(name) ?? "").trim();
  }
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      return Array.isArray(v) ? String(v[0] ?? "").trim() : String(v ?? "").trim();
    }
  }
  return "";
}

/**
 * Spec v1.2 Section 3.2 strict verifier for incoming internal Hub requests.
 * Checks caller allowlist, +/-60s timestamp window, nonce format, Ed25519 signature over raw body bytes,
 * and persistent nonce consumption (in that order so unsigned probes cannot pollute nonce storage).
 */
export async function verifyIncomingEcoHttpRequest({
  method,
  pathWithQuery,
  headers,
  rawBodyBytes,
  allowedCallers = ECO_ALLOWED_HUB_CALLERS,
  publicKeyByCaller,
  nowUnix = Math.floor(Date.now() / 1000),
  consumeNonce,
}) {
  const caller = readHeaderCaseInsensitive(headers, "X-Eco-Caller");
  const keyId = readHeaderCaseInsensitive(headers, "X-Eco-Key-Id");
  const tsRaw = readHeaderCaseInsensitive(headers, "X-Eco-Timestamp");
  const nonce = readHeaderCaseInsensitive(headers, "X-Eco-Nonce");
  const signature = readHeaderCaseInsensitive(headers, "X-Eco-Signature");

  if (!caller || !allowedCallers.includes(caller)) {
    return { ok: false, code: ECO_ERROR_CODES.SIGNATURE_INVALID, reason: "caller_not_allowed" };
  }
  if (!keyId || !keyId.startsWith(`${caller}-`)) {
    return { ok: false, code: ECO_ERROR_CODES.SIGNATURE_INVALID, reason: "key_id_invalid" };
  }
  if (!DECIMAL_UINT_PATTERN.test(tsRaw)) {
    return { ok: false, code: ECO_ERROR_CODES.SIGNATURE_INVALID, reason: "timestamp_format" };
  }
  const ts = Number(tsRaw);
  if (!Number.isSafeInteger(ts) || Math.abs(nowUnix - ts) > ECO_TIMESTAMP_SKEW_SECONDS) {
    return { ok: false, code: ECO_ERROR_CODES.SIGNATURE_INVALID, reason: "timestamp_skew" };
  }
  if (!NONCE_PATTERN.test(nonce)) {
    return { ok: false, code: ECO_ERROR_CODES.SIGNATURE_INVALID, reason: "nonce_format" };
  }
  const publicKeyPem = publicKeyByCaller?.[caller];
  if (!publicKeyPem) {
    return { ok: false, code: ECO_ERROR_CODES.SIGNATURE_INVALID, reason: "public_key_missing" };
  }

  const canonical = buildHttpCanonicalString({
    method,
    pathWithQuery,
    timestamp: tsRaw,
    nonce,
    rawBody: rawBodyBytes,
  });

  if (!verifyEd25519Base64(canonical, signature, publicKeyPem)) {
    return { ok: false, code: ECO_ERROR_CODES.SIGNATURE_INVALID, reason: "signature_mismatch" };
  }

  if (typeof consumeNonce !== "function") {
    return { ok: false, code: ECO_ERROR_CODES.SIGNATURE_INVALID, reason: "nonce_store_unavailable" };
  }

  const nonceAccepted = await consumeNonce(caller, nonce);
  if (!nonceAccepted) {
    return { ok: false, code: ECO_ERROR_CODES.SIGNATURE_INVALID, reason: "nonce_replayed" };
  }

  return { ok: true, caller, keyId, timestamp: ts, nonce };
}

export function buildOtpAntiPhishingText({ amountCents, targetSite, code }) {
  const yuan = formatCentsToYuan(amountCents);
  const dstLabel = targetSiteDisplayName(targetSite);
  return `您正在将 ¥${yuan} 从 Jianlian 发卡网 划转至本人同邮箱 ${dstLabel} 账号，一次性确认码：${code}（5 分钟内有效）。如非本人操作，切勿向任何人泄露此码并立即修改登录密码。`;
}
