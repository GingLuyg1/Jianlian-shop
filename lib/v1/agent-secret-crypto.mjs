import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

const CIPHER_PREFIX = "v1";
const HKDF_SALT = "jianlian-agent-credentials-v1";
const HKDF_INFO = "aes-256-gcm";
const IV_BYTES = 12;
const KEY_BYTES = 32;
const TAG_BYTES = 16;

function resolveMasterKey(overrideKey) {
  const raw =
    overrideKey !== undefined
      ? String(overrideKey ?? "").trim()
      : String(
          process.env.AGENT_CREDENTIAL_ENCRYPTION_KEY ||
            process.env.SUPABASE_SECRET_KEY ||
            process.env.SUPABASE_SERVICE_ROLE_KEY ||
            process.env.SUPABASE_SERVICE_ROLE ||
            ""
        ).trim();
  if (!raw || raw.length < 16) {
    throw new Error("AGENT_SECRET_MASTER_KEY_MISSING");
  }
  return raw;
}

function deriveKey(masterKey) {
  const derived = hkdfSync(
    "sha256",
    Buffer.from(masterKey, "utf8"),
    Buffer.from(HKDF_SALT, "utf8"),
    Buffer.from(HKDF_INFO, "utf8"),
    KEY_BYTES
  );
  return Buffer.from(derived);
}

/**
 * Encrypts a merchant secret (HMAC key or Webhook secret) with AES-256-GCM.
 * Output format: `v1:<iv_base64url>:<tag_base64url>:<ciphertext_base64url>`
 */
export function encryptAgentSecret(plainText, masterKeyOverride) {
  const plain = String(plainText ?? "");
  if (!plain) {
    throw new Error("AGENT_SECRET_PLAINTEXT_EMPTY");
  }
  const key = deriveKey(resolveMasterKey(masterKeyOverride));
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${CIPHER_PREFIX}:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

/**
 * Decrypts a ciphertext created by `encryptAgentSecret`.
 * Fails closed on malformed input, wrong key, or authentication tag mismatch.
 */
export function decryptAgentSecret(cipherText, masterKeyOverride) {
  const raw = String(cipherText ?? "").trim();
  const parts = raw.split(":");
  if (parts.length !== 4 || parts[0] !== CIPHER_PREFIX) {
    throw new Error("AGENT_SECRET_CIPHERTEXT_INVALID");
  }
  const [, ivB64, tagB64, ctB64] = parts;
  if (!ivB64 || !tagB64 || !ctB64) {
    throw new Error("AGENT_SECRET_CIPHERTEXT_INVALID");
  }
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const ciphertext = Buffer.from(ctB64, "base64url");
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES || ciphertext.length === 0) {
    throw new Error("AGENT_SECRET_CIPHERTEXT_INVALID");
  }
  if (
    iv.toString("base64url") !== ivB64 ||
    tag.toString("base64url") !== tagB64 ||
    ciphertext.toString("base64url") !== ctB64
  ) {
    throw new Error("AGENT_SECRET_CIPHERTEXT_INVALID");
  }
  const key = deriveKey(resolveMasterKey(masterKeyOverride));
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

export function generateWebhookSecret() {
  const raw = `whsec_${randomBytes(24).toString("hex")}`;
  const prefix = `${raw.slice(0, 10)}****${raw.slice(-4)}`;
  return { raw, prefix };
}

/**
 * Computes standard Jianlian Webhook signature:
 *   header `X-Jianlian-Signature`: `sha256=<lowercase hex HMAC-SHA256(secret, "${timestamp}.${rawBody}")>`
 */
export function signAgentWebhookPayload(timestamp, rawBody, webhookSecret) {
  const ts = String(timestamp ?? "").trim();
  const secret = String(webhookSecret ?? "");
  if (!ts || !secret) {
    throw new Error("WEBHOOK_SIGN_INPUT_INVALID");
  }
  const body = typeof rawBody === "string" ? rawBody : String(rawBody ?? "");
  const digest = createHmac("sha256", secret).update(`${ts}.${body}`, "utf8").digest("hex");
  return `sha256=${digest}`;
}

export function verifyAgentWebhookSignature({
  timestamp,
  rawBody,
  signatureHeader,
  webhookSecret,
  nowUnixSeconds = Math.floor(Date.now() / 1000),
  maxSkewSeconds = 300,
}) {
  const tsStr = String(timestamp ?? "").trim();
  const sigStr = String(signatureHeader ?? "").trim().toLowerCase();
  const tsNum = Number(tsStr);
  if (!tsStr || !Number.isSafeInteger(tsNum) || Math.abs(nowUnixSeconds - tsNum) > maxSkewSeconds) {
    return { ok: false, reason: "timestamp_out_of_window" };
  }
  if (!/^sha256=[0-9a-f]{64}$/.test(sigStr)) {
    return { ok: false, reason: "signature_format_invalid" };
  }
  if (!webhookSecret) {
    return { ok: false, reason: "secret_missing" };
  }
  const expected = signAgentWebhookPayload(tsStr, rawBody, webhookSecret);
  const a = Buffer.from(sigStr, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, reason: "signature_mismatch" };
  }
  return { ok: true, reason: null };
}
