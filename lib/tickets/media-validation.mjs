// Pure magic-bytes and content validation for ticket image & document uploads.
// Blocks disguised WebShells (e.g. PHP source renamed to .jpg), MIME spoofing,
// polyglots carrying <?php tags, dangerous extensions, and untrusted external URLs.

export const TICKET_MAX_DATA_URL_LENGTH = 7_500_000;
export const TICKET_MAX_DECODED_BYTES = 5 * 1024 * 1024;

export const SAFE_TICKET_IMAGE_DATA_PREFIX = /^data:image\/(png|jpe?g|webp|gif);base64,/i;
export const SAFE_TICKET_HTTPS_URL = /^https:\/\/[^\s<>"'`]+$/i;
export const SAFE_TICKET_MEDIA_PROXY_URL =
  /^\/api\/tickets\/media\?path=ticket-media(?:%2F|\/)GD-[A-Z0-9-]+(?:%2F|\/)[a-zA-Z0-9._-]+$/i;
export const SAFE_TICKET_ATTACHMENT_DATA_PREFIX =
  /^data:(image\/(png|jpe?g|webp|gif)|application\/pdf|text\/plain|text\/csv|application\/csv|application\/vnd\.ms-excel|application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet)(?:;charset=[a-z0-9._-]+)?;base64,/i;

const BASE64_CHUNK_RE = /^[a-zA-Z0-9+/=\r\n]+$/;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const OLE2_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const ZIP_LOCAL_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const ZIP_EMPTY_MAGIC = Buffer.from([0x50, 0x4b, 0x05, 0x06]);

const DANGEROUS_EXT_RE =
  /\.(?:php[0-9]?|phtml|phar|jsp|jspx|asp|aspx|asa|cer|exe|dll|bat|cmd|sh|bash|ps1|vbs|html?|xhtml|svg|svgz|m?js|cjs|swf)$/i;
const EMBEDDED_PHP_EXT_RE = /\.(?:php[0-9]?|phtml|phar)\./i;
const PHP_TAG_RE = /<\?php(?:\s|\r|\n|$)/i;
const DISGUISED_ACTIVE_TEXT_START_RE = /^(?:\uFEFF)?\s*(?:<\?php\b|<!doctype\s+html\b|<html\b|<script\b|<svg\b)/i;

export function isValidBase64PayloadFast(payload) {
  if (typeof payload !== "string" || !payload) return false;
  if (payload.length <= 4096) {
    return BASE64_CHUNK_RE.test(payload);
  }
  const mid = Math.floor(payload.length / 2);
  return (
    BASE64_CHUNK_RE.test(payload.slice(0, 1024)) &&
    BASE64_CHUNK_RE.test(payload.slice(mid - 512, mid + 512)) &&
    BASE64_CHUNK_RE.test(payload.slice(-1024))
  );
}

/**
 * Inspects real leading file header bytes (magic bytes) to determine image MIME.
 * Never trusts client-declared MIME or filename extensions.
 */
export function detectTicketImageMimeFromMagicBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 6) return null;
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_MAGIC)) {
    return "image/png";
  }
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  if (buf.length >= 6) {
    const gifHeader = buf.toString("ascii", 0, 6);
    if (gifHeader === "GIF87a" || gifHeader === "GIF89a") {
      return "image/gif";
    }
  }
  return null;
}

export function containsActiveWebPayload(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return false;
  // Scan Latin-1 representation for PHP opening tags (blocks raw PHP & GIF/JPEG polyglots).
  const text = buf.toString("latin1");
  return PHP_TAG_RE.test(text);
}

export function isSafeTicketAttachmentFilename(name) {
  if (typeof name !== "string") return false;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 200) return false;
  if (/[\x00-\x1f\\/]/.test(trimmed)) return false;
  if (DANGEROUS_EXT_RE.test(trimmed) || EMBEDDED_PHP_EXT_RE.test(trimmed)) return false;
  return true;
}

function normalizeDeclaredImageMime(rawSubtype) {
  const lower = String(rawSubtype ?? "").toLowerCase();
  return lower === "jpg" || lower === "jpeg" ? "image/jpeg" : `image/${lower}`;
}

function isSafePlainTextBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return false;
  const probeLen = Math.min(buf.length, 8192);
  for (let i = 0; i < probeLen; i++) {
    if (buf[i] === 0x00) return false;
  }
  const headText = buf.subarray(0, Math.min(buf.length, 2048)).toString("utf8");
  if (DISGUISED_ACTIVE_TEXT_START_RE.test(headText)) return false;
  return true;
}

export function validateTicketImageDataUrl(value) {
  if (typeof value !== "string") return { ok: false, reason: "NOT_STRING" };
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > TICKET_MAX_DATA_URL_LENGTH) {
    return { ok: false, reason: "INVALID_LENGTH" };
  }
  const prefixMatch = trimmed.match(SAFE_TICKET_IMAGE_DATA_PREFIX);
  if (!prefixMatch) return { ok: false, reason: "INVALID_PREFIX" };

  const base64Payload = trimmed.slice(prefixMatch[0].length);
  if (!isValidBase64PayloadFast(base64Payload)) {
    return { ok: false, reason: "INVALID_BASE64" };
  }

  const buf = Buffer.from(base64Payload, "base64");
  if (buf.length < 12 || buf.length > TICKET_MAX_DECODED_BYTES) {
    return { ok: false, reason: "INVALID_BYTE_SIZE" };
  }

  const expectedMime = normalizeDeclaredImageMime(prefixMatch[1]);
  const detectedMime = detectTicketImageMimeFromMagicBytes(buf);
  if (!detectedMime || detectedMime !== expectedMime) {
    return { ok: false, reason: "MAGIC_BYTES_MISMATCH" };
  }

  if (containsActiveWebPayload(buf)) {
    return { ok: false, reason: "ACTIVE_SCRIPT_PAYLOAD_BLOCKED" };
  }

  return { ok: true, mime: detectedMime, byteLength: buf.length };
}

export function validateTicketAttachmentDataUrl(value, filename = "") {
  if (filename && !isSafeTicketAttachmentFilename(filename)) {
    return { ok: false, reason: "DANGEROUS_FILENAME" };
  }
  if (typeof value !== "string") return { ok: false, reason: "NOT_STRING" };
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > TICKET_MAX_DATA_URL_LENGTH) {
    return { ok: false, reason: "INVALID_LENGTH" };
  }
  if (/^(javascript|vbscript|data:text\/html|data:image\/svg\+xml)/i.test(trimmed)) {
    return { ok: false, reason: "FORBIDDEN_SCHEME" };
  }

  const prefixMatch = trimmed.match(SAFE_TICKET_ATTACHMENT_DATA_PREFIX);
  if (!prefixMatch) return { ok: false, reason: "INVALID_PREFIX" };

  const base64Payload = trimmed.slice(prefixMatch[0].length);
  if (!isValidBase64PayloadFast(base64Payload)) {
    return { ok: false, reason: "INVALID_BASE64" };
  }

  const buf = Buffer.from(base64Payload, "base64");
  if (buf.length === 0 || buf.length > TICKET_MAX_DECODED_BYTES) {
    return { ok: false, reason: "INVALID_BYTE_SIZE" };
  }

  const rawMime = prefixMatch[1].toLowerCase();
  const normalizedMime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;

  if (normalizedMime.startsWith("image/")) {
    const detected = detectTicketImageMimeFromMagicBytes(buf);
    if (!detected || detected !== normalizedMime) {
      return { ok: false, reason: "MAGIC_BYTES_MISMATCH" };
    }
    if (containsActiveWebPayload(buf)) {
      return { ok: false, reason: "ACTIVE_SCRIPT_PAYLOAD_BLOCKED" };
    }
    return { ok: true, mime: detected, byteLength: buf.length };
  }

  if (normalizedMime === "application/pdf") {
    if (buf.length < 8 || buf.subarray(0, 5).toString("ascii") !== "%PDF-") {
      return { ok: false, reason: "PDF_MAGIC_MISMATCH" };
    }
    return { ok: true, mime: "application/pdf", byteLength: buf.length };
  }

  if (normalizedMime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") {
    const isZip =
      buf.length >= 4 &&
      (buf.subarray(0, 4).equals(ZIP_LOCAL_MAGIC) || buf.subarray(0, 4).equals(ZIP_EMPTY_MAGIC));
    if (!isZip) {
      return { ok: false, reason: "XLSX_MAGIC_MISMATCH" };
    }
    return { ok: true, mime: normalizedMime, byteLength: buf.length };
  }

  if (normalizedMime === "application/vnd.ms-excel") {
    const isOle2 = buf.length >= 8 && buf.subarray(0, 8).equals(OLE2_MAGIC);
    const isZip =
      buf.length >= 4 &&
      (buf.subarray(0, 4).equals(ZIP_LOCAL_MAGIC) || buf.subarray(0, 4).equals(ZIP_EMPTY_MAGIC));
    const isCsvWithExcelMime =
      typeof filename === "string" && filename.trim().toLowerCase().endsWith(".csv") && isSafePlainTextBuffer(buf);
    if (!isOle2 && !isZip && !isCsvWithExcelMime) {
      return { ok: false, reason: "XLS_MAGIC_MISMATCH" };
    }
    return { ok: true, mime: normalizedMime, byteLength: buf.length };
  }

  if (normalizedMime === "text/plain" || normalizedMime === "text/csv" || normalizedMime === "application/csv") {
    if (!isSafePlainTextBuffer(buf)) {
      return { ok: false, reason: "UNSAFE_TEXT_CONTENT" };
    }
    return { ok: true, mime: normalizedMime, byteLength: buf.length };
  }

  return { ok: false, reason: "UNSUPPORTED_MIME" };
}

export function isSafeTicketImageUrl(value, options = {}) {
  const { allowExternalHttps = true } = options;
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > TICKET_MAX_DATA_URL_LENGTH) return false;
  if (SAFE_TICKET_MEDIA_PROXY_URL.test(trimmed)) return true;
  if (allowExternalHttps && SAFE_TICKET_HTTPS_URL.test(trimmed)) return true;
  return validateTicketImageDataUrl(trimmed).ok;
}

export function isSafeTicketAttachmentUrl(value, options = {}) {
  const { allowExternalHttps = true, filename = "" } = options;
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > TICKET_MAX_DATA_URL_LENGTH) return false;
  if (/^(javascript|vbscript|data:text\/html|data:image\/svg\+xml)/i.test(trimmed)) return false;
  if (filename && !isSafeTicketAttachmentFilename(filename)) return false;
  if (SAFE_TICKET_MEDIA_PROXY_URL.test(trimmed)) return true;
  if (allowExternalHttps && SAFE_TICKET_HTTPS_URL.test(trimmed)) return true;
  return validateTicketAttachmentDataUrl(trimmed, filename).ok;
}
