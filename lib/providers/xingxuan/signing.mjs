import crypto from "node:crypto";

export const EMPTY_BODY_MD5 = "d41d8cd98f00b204e9800998ecf8427e";
export const XINGXUAN_CALLBACK_SIGN_PATH = "/api/v1/upstream/callback";
export const XINGXUAN_MAX_TIMESTAMP_SKEW_SECONDS = 60;

/**
 * Computes Dujiao-Next 1.0 request signature:
 *   body_md5 = lowercase_hex(MD5(rawBodyBytes))
 *   sign_string = METHOD + "\n" + PATH + "\n" + TIMESTAMP + "\n" + body_md5
 *   signature = lowercase_hex(HMAC_SHA256(apiSecret, sign_string))
 */
export function signDujiaoNextRequest({
  method,
  path,
  timestamp,
  rawBody = "",
  apiSecret,
}) {
  const normalizedMethod = String(method || "GET").trim().toUpperCase();
  const normalizedPath = String(path || "/").split("?")[0] || "/";
  const ts = String(timestamp).trim();
  const bodyBuffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody ?? ""), "utf8");
  const bodyMd5 =
    bodyBuffer.length === 0
      ? EMPTY_BODY_MD5
      : crypto.createHash("md5").update(bodyBuffer).digest("hex");

  const signString = `${normalizedMethod}\n${normalizedPath}\n${ts}\n${bodyMd5}`;
  const signature = crypto
    .createHmac("sha256", String(apiSecret))
    .update(signString, "utf8")
    .digest("hex");

  return { bodyMd5, signString, signature };
}

/**
 * Verifies incoming Dujiao-Next 1.0 callback headers against fixed path `/api/v1/upstream/callback`.
 */
export function verifyDujiaoNextCallbackSignature({
  apiKeyHeader,
  timestampHeader,
  signatureHeader,
  rawBody,
  expectedApiKey,
  apiSecret,
  nowUnixSeconds = Math.floor(Date.now() / 1000),
}) {
  if (!expectedApiKey || !apiSecret) {
    return { ok: false, reason: "config_missing" };
  }
  const providedKey = String(apiKeyHeader ?? "").trim();
  const providedTs = String(timestampHeader ?? "").trim();
  const providedSig = String(signatureHeader ?? "").trim().toLowerCase();

  if (!providedKey || !providedTs || !/^[0-9a-f]{64}$/.test(providedSig)) {
    return { ok: false, reason: "headers_invalid" };
  }

  const keyBufA = Buffer.from(providedKey, "utf8");
  const keyBufB = Buffer.from(String(expectedApiKey), "utf8");
  if (keyBufA.length !== keyBufB.length || !crypto.timingSafeEqual(keyBufA, keyBufB)) {
    return { ok: false, reason: "api_key_mismatch" };
  }

  const tsNum = Number(providedTs);
  if (!Number.isSafeInteger(tsNum) || Math.abs(nowUnixSeconds - tsNum) > XINGXUAN_MAX_TIMESTAMP_SKEW_SECONDS) {
    return { ok: false, reason: "timestamp_out_of_window" };
  }

  const { signature: expectedSig } = signDujiaoNextRequest({
    method: "POST",
    path: XINGXUAN_CALLBACK_SIGN_PATH,
    timestamp: providedTs,
    rawBody,
    apiSecret,
  });

  const sigBufA = Buffer.from(providedSig, "hex");
  const sigBufB = Buffer.from(expectedSig, "hex");
  if (sigBufA.length !== sigBufB.length || !crypto.timingSafeEqual(sigBufA, sigBufB)) {
    return { ok: false, reason: "signature_mismatch" };
  }

  return { ok: true, reason: null };
}
