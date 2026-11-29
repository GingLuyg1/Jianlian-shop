export type TwoFaAlgorithm = "SHA1" | "SHA256" | "SHA512";
export type TwoFaMode = "totp" | "hotp" | "steam";

export type ParsedTwoFaEntry = {
  id: string;
  sourceKind: "otpauth" | "google-migration" | "base32" | "extracted";
  mode: TwoFaMode;
  secret: string; // Canonical uppercase Base32 (no padding)
  secretBytes: Uint8Array;
  label: string;
  issuer: string;
  algorithm: TwoFaAlgorithm;
  digits: number;
  period: number;
  counter: number;
  rawLine: string;
};

export type TwoFaParseResult = {
  entries: ParsedTwoFaEntry[];
  warnings: string[];
};

export type TwoFaOverrideOptions = {
  mode?: TwoFaMode | "auto";
  algorithm?: TwoFaAlgorithm | "auto";
  digits?: number | "auto";
  period?: number | "auto";
};

export type GeneratedTwoFaCode = {
  code: string;
  formattedCode: string;
  nextCode?: string;
  formattedNextCode?: string;
  remainingSeconds?: number;
  period?: number;
  progress?: number; // 0..1 remaining ratio
  counter: number;
};

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEAM_CHARS = "23456789BCDFGHJKMNPQRTVWXY";

const BASE32_LOOKUP: Record<string, number> = Object.fromEntries(
  Array.from(BASE32_ALPHABET).map((ch, idx) => [ch, idx])
);

export function bytesToBase32(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  let bits = 0;
  let value = 0;
  let output = "";
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Uint8Array | null {
  const cleaned = input
    .toUpperCase()
    .replace(/[\s\-_]/g, "")
    .replace(/=+$/g, "");
  if (cleaned.length < 8) return null;

  let bits = 0;
  let value = 0;
  const out: number[] = [];

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const idx = BASE32_LOOKUP[ch];
    if (idx === undefined) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  if (out.length === 0) return null;
  return new Uint8Array(out);
}

function decodeBase64Flexible(input: string): Uint8Array | null {
  const normalized = input
    .trim()
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .replace(/\s+/g, "");
  if (!normalized) return null;
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padLen);

  try {
    if (typeof atob === "function") {
      const binary = atob(padded);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytes;
    }
    if (typeof Buffer !== "undefined") {
      return new Uint8Array(Buffer.from(padded, "base64"));
    }
    return null;
  } catch {
    return null;
  }
}

function normalizeAlgorithm(raw: string | null | undefined): TwoFaAlgorithm {
  const clean = String(raw ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (clean === "SHA256" || clean === "HMACSHA256") return "SHA256";
  if (clean === "SHA512" || clean === "HMACSHA512") return "SHA512";
  return "SHA1";
}

function toWebCryptoHash(algorithm: TwoFaAlgorithm): "SHA-1" | "SHA-256" | "SHA-512" {
  if (algorithm === "SHA256") return "SHA-256";
  if (algorithm === "SHA512") return "SHA-512";
  return "SHA-1";
}

function clampDigits(raw: unknown, fallback = 6): number {
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 5 && n <= 8) return Math.round(n);
  return fallback;
}

function clampPeriod(raw: unknown, fallback = 30): number {
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 5 && n <= 300) return Math.round(n);
  return fallback;
}

function readVarint(bytes: Uint8Array, startOffset: number): { value: number; nextOffset: number } | null {
  let result = 0;
  let shift = 0;
  let offset = startOffset;
  while (offset < bytes.length) {
    const byte = bytes[offset];
    offset += 1;
    result += (byte & 0x7f) * Math.pow(2, shift);
    if ((byte & 0x80) === 0) {
      return { value: result, nextOffset: offset };
    }
    shift += 7;
    if (shift > 56) return null;
  }
  return null;
}

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch {
    return Array.from(bytes)
      .map((b) => String.fromCharCode(b))
      .join("");
  }
}

function skipProtobufField(bytes: Uint8Array, offset: number, wireType: number): number | null {
  if (wireType === 0) {
    const v = readVarint(bytes, offset);
    return v ? v.nextOffset : null;
  }
  if (wireType === 1) return offset + 8 <= bytes.length ? offset + 8 : null;
  if (wireType === 2) {
    const len = readVarint(bytes, offset);
    if (!len) return null;
    const end = len.nextOffset + len.value;
    return end <= bytes.length ? end : null;
  }
  if (wireType === 5) return offset + 4 <= bytes.length ? offset + 4 : null;
  return null;
}

/**
 * Decodes Google Authenticator `otpauth-migration://offline?data=...` protobuf payload.
 * Schema:
 *   message MigrationPayload { repeated OtpParameters otp_parameters = 1; }
 *   message OtpParameters {
 *     bytes secret = 1;
 *     string name = 2;
 *     string issuer = 3;
 *     Algorithm algorithm = 4; // 1=SHA1, 2=SHA256, 3=SHA512
 *     DigitCount digits = 5;   // 1=SIX, 2=EIGHT
 *     OtpType type = 6;        // 1=HOTP, 2=TOTP
 *     int64 counter = 7;
 *   }
 */
export function parseGoogleMigrationUri(uri: string, lineIndex: number): ParsedTwoFaEntry[] {
  const trimmed = uri.trim();
  if (!/^otpauth-migration:\/\//i.test(trimmed)) return [];
  let dataParam = "";
  try {
    const parsedUrl = new URL(trimmed);
    dataParam = parsedUrl.searchParams.get("data") ?? "";
  } catch {
    const match = trimmed.match(/[?&]data=([^&#\s]+)/i);
    dataParam = match ? decodeURIComponent(match[1]) : "";
  }
  if (!dataParam) return [];

  // Handle spaces that sometimes replace '+' when URL-decoded loosely
  const payloadBytes = decodeBase64Flexible(dataParam.replace(/ /g, "+"));
  if (!payloadBytes || payloadBytes.length === 0) return [];

  const entries: ParsedTwoFaEntry[] = [];
  let offset = 0;
  let itemSeq = 0;

  while (offset < payloadBytes.length) {
    const tag = readVarint(payloadBytes, offset);
    if (!tag) break;
    offset = tag.nextOffset;
    const fieldNumber = Math.floor(tag.value / 8);
    const wireType = tag.value & 7;

    if (fieldNumber === 1 && wireType === 2) {
      const len = readVarint(payloadBytes, offset);
      if (!len) break;
      const end = len.nextOffset + len.value;
      if (end > payloadBytes.length) break;
      const msg = payloadBytes.subarray(len.nextOffset, end);
      offset = end;

      let secretBytes: Uint8Array | null = null;
      let name = "";
      let issuer = "";
      let algorithm: TwoFaAlgorithm = "SHA1";
      let digits = 6;
      let mode: TwoFaMode = "totp";
      let counter = 0;

      let mOff = 0;
      while (mOff < msg.length) {
        const mTag = readVarint(msg, mOff);
        if (!mTag) break;
        mOff = mTag.nextOffset;
        const fNum = Math.floor(mTag.value / 8);
        const wType = mTag.value & 7;

        if (fNum === 1 && wType === 2) {
          const l = readVarint(msg, mOff);
          if (!l || l.nextOffset + l.value > msg.length) break;
          secretBytes = msg.subarray(l.nextOffset, l.nextOffset + l.value);
          mOff = l.nextOffset + l.value;
        } else if (fNum === 2 && wType === 2) {
          const l = readVarint(msg, mOff);
          if (!l || l.nextOffset + l.value > msg.length) break;
          name = decodeUtf8(msg.subarray(l.nextOffset, l.nextOffset + l.value)).trim();
          mOff = l.nextOffset + l.value;
        } else if (fNum === 3 && wType === 2) {
          const l = readVarint(msg, mOff);
          if (!l || l.nextOffset + l.value > msg.length) break;
          issuer = decodeUtf8(msg.subarray(l.nextOffset, l.nextOffset + l.value)).trim();
          mOff = l.nextOffset + l.value;
        } else if (fNum === 4 && wType === 0) {
          const v = readVarint(msg, mOff);
          if (!v) break;
          mOff = v.nextOffset;
          algorithm = v.value === 2 ? "SHA256" : v.value === 3 ? "SHA512" : "SHA1";
        } else if (fNum === 5 && wType === 0) {
          const v = readVarint(msg, mOff);
          if (!v) break;
          mOff = v.nextOffset;
          digits = v.value === 2 ? 8 : 6;
        } else if (fNum === 6 && wType === 0) {
          const v = readVarint(msg, mOff);
          if (!v) break;
          mOff = v.nextOffset;
          mode = v.value === 1 ? "hotp" : "totp";
        } else if (fNum === 7 && wType === 0) {
          const v = readVarint(msg, mOff);
          if (!v) break;
          mOff = v.nextOffset;
          counter = Math.max(0, Math.floor(v.value));
        } else {
          const nextOff = skipProtobufField(msg, mOff, wType);
          if (nextOff === null) break;
          mOff = nextOff;
        }
      }

      if (secretBytes && secretBytes.length > 0) {
        itemSeq += 1;
        const base32Secret = bytesToBase32(secretBytes);
        entries.push({
          id: `mig-${lineIndex}-${itemSeq}`,
          sourceKind: "google-migration",
          mode,
          secret: base32Secret,
          secretBytes: new Uint8Array(secretBytes),
          label: name || `导出账号 #${itemSeq}`,
          issuer: issuer || "Google 导出",
          algorithm,
          digits,
          period: 30,
          counter,
          rawLine: trimmed,
        });
      }
    } else {
      const nextOff = skipProtobufField(payloadBytes, offset, wireType);
      if (nextOff === null) break;
      offset = nextOff;
    }
  }

  return entries;
}

export function parseOtpAuthUri(uri: string, lineIndex: number): ParsedTwoFaEntry | null {
  const trimmed = uri.trim();
  if (!/^otpauth:\/\//i.test(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    const typeHost = parsed.hostname.toLowerCase();
    const rawSecret = parsed.searchParams.get("secret") ?? "";
    const secretBytes = decodeBase32(rawSecret);
    if (!secretBytes) return null;

    const rawPath = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
    let issuer = (parsed.searchParams.get("issuer") ?? "").trim();
    let label = rawPath.trim();
    if (label.includes(":")) {
      const [prefix, ...rest] = label.split(":");
      if (!issuer && prefix.trim()) issuer = prefix.trim();
      label = rest.join(":").trim() || label;
    }

    const encoderParam = (parsed.searchParams.get("encoder") ?? "").toLowerCase();
    const isSteam = typeHost === "steam" || encoderParam === "steam" || issuer.toLowerCase() === "steam";
    const mode: TwoFaMode = isSteam ? "steam" : typeHost === "hotp" ? "hotp" : "totp";
    const algorithm = normalizeAlgorithm(parsed.searchParams.get("algorithm"));
    const digits = isSteam ? 5 : clampDigits(parsed.searchParams.get("digits"), 6);
    const period = clampPeriod(parsed.searchParams.get("period"), 30);
    const counter = Math.max(0, Math.floor(Number(parsed.searchParams.get("counter") ?? 0) || 0));

    return {
      id: `uri-${lineIndex}`,
      sourceKind: "otpauth",
      mode,
      secret: rawSecret.toUpperCase().replace(/[\s\-_=]/g, ""),
      secretBytes,
      label: label || `2FA 密钥 #${lineIndex + 1}`,
      issuer: issuer || (isSteam ? "Steam" : ""),
      algorithm,
      digits,
      period,
      counter,
      rawLine: trimmed,
    };
  } catch {
    return null;
  }
}

function tryExtractFromStructuredLine(line: string, lineIndex: number): ParsedTwoFaEntry | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // 1. Direct Base32 check (allowing spaces / hyphens between 4-char groups)
  const compact = trimmed.replace(/[\s\-_]/g, "");
  if (/^[A-Za-z2-7]+=*$/.test(compact) && compact.replace(/=+$/g, "").length >= 10) {
    const bytes = decodeBase32(compact);
    if (bytes) {
      return {
        id: `b32-${lineIndex}`,
        sourceKind: "base32",
        mode: "totp",
        secret: compact.toUpperCase().replace(/=+$/g, ""),
        secretBytes: bytes,
        label: `2FA 密钥 #${lineIndex + 1}`,
        issuer: "",
        algorithm: "SHA1",
        digits: 6,
        period: 30,
        counter: 0,
        rawLine: trimmed,
      };
    }
  }

  // 2. Explicit labeled pattern e.g. "2FA: JBSW Y3DP EHPK 3PXP" or "secret=..."
  const labeledMatch = trimmed.match(
    /(?:2fa|totp|otp|secret(?:\s*key)?|密钥|验证码密钥|双重验证)\s*[:：=]\s*([A-Za-z2-7][A-Za-z2-7\s\-_=]{9,128})/i
  );
  if (labeledMatch?.[1]) {
    const candidate = labeledMatch[1].trim().replace(/[\s\-_]+$/g, "");
    const bytes = decodeBase32(candidate);
    if (bytes) {
      const emailHint = trimmed.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)?.[0] ?? "";
      return {
        id: `ext-${lineIndex}`,
        sourceKind: "extracted",
        mode: "totp",
        secret: candidate.toUpperCase().replace(/[\s\-_=]/g, ""),
        secretBytes: bytes,
        label: emailHint || `智能提取 #${lineIndex + 1}`,
        issuer: emailHint ? "发货信息提取" : "",
        algorithm: "SHA1",
        digits: 6,
        period: 30,
        counter: 0,
        rawLine: trimmed,
      };
    }
  }

  // 3. Delimited account delivery lines e.g. "user@gmail.com----pass----aux@mail.com----JBSWY3DPEHPK3PXP"
  const tokens = trimmed
    .split(/(?:----+|\|\|+|[|,\t;；]+|\s{2,})/)
    .map((part) => part.trim())
    .filter(Boolean);

  // Search from right to left because 2FA secrets typically appear at the end of delivery lines
  let bestCandidate: { secret: string; bytes: Uint8Array } | null = null;
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const token = tokens[i];
    if (token.includes("@") || /^https?:\/\//i.test(token)) continue;
    const cleaned = token.replace(/[\s\-_]/g, "");
    const unpadded = cleaned.replace(/=+$/g, "");
    // Prefer standard Base32 lengths (>= 16 chars) and valid Base32 charset
    if (/^[A-Za-z2-7]+=*$/.test(cleaned) && unpadded.length >= 16 && unpadded.length <= 128) {
      const bytes = decodeBase32(cleaned);
      if (bytes) {
        bestCandidate = { secret: unpadded.toUpperCase(), bytes };
        break;
      }
    }
  }

  // Also fallback to whitespace-separated tokens if none found
  if (!bestCandidate) {
    const words = trimmed.split(/\s+/);
    for (let i = words.length - 1; i >= 0; i -= 1) {
      const w = words[i].replace(/^['"([{\u3010]+|['")\]}\u3011.,;]+$/g, "");
      if (w.includes("@") || /^https?:\/\//i.test(w)) continue;
      const unpadded = w.replace(/=+$/g, "");
      if (/^[A-Za-z2-7]+=*$/.test(w) && unpadded.length >= 16 && unpadded.length <= 128) {
        const bytes = decodeBase32(w);
        if (bytes) {
          bestCandidate = { secret: unpadded.toUpperCase(), bytes };
          break;
        }
      }
    }
  }

  if (!bestCandidate) return null;

  const emailHint = trimmed.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)?.[0] ?? "";
  return {
    id: `ext-${lineIndex}`,
    sourceKind: "extracted",
    mode: "totp",
    secret: bestCandidate.secret,
    secretBytes: bestCandidate.bytes,
    label: emailHint || `智能提取 #${lineIndex + 1}`,
    issuer: emailHint ? "发货信息提取" : "",
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    counter: 0,
    rawLine: trimmed,
  };
}

export function parseTwoFaInput(rawInput: string): TwoFaParseResult {
  const lines = rawInput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 50);

  const entries: ParsedTwoFaEntry[] = [];
  const warnings: string[] = [];

  lines.forEach((line, idx) => {
    if (/^otpauth-migration:\/\//i.test(line)) {
      const migEntries = parseGoogleMigrationUri(line, idx);
      if (migEntries.length > 0) {
        entries.push(...migEntries);
      } else {
        warnings.push(`第 ${idx + 1} 行：Google 迁移链接解析失败，请确认链接完整。`);
      }
      return;
    }

    if (/^otpauth:\/\//i.test(line)) {
      const parsedUri = parseOtpAuthUri(line, idx);
      if (parsedUri) {
        entries.push(parsedUri);
      } else {
        warnings.push(`第 ${idx + 1} 行：otpauth:// 链接缺少有效 Base32 密钥。`);
      }
      return;
    }

    // Check if an otpauth:// or otpauth-migration:// URI is embedded inside a longer line
    const embeddedMig = line.match(/otpauth-migration:\/\/[^\s]+/i);
    if (embeddedMig) {
      const migEntries = parseGoogleMigrationUri(embeddedMig[0], idx);
      if (migEntries.length > 0) {
        entries.push(...migEntries);
        return;
      }
    }
    const embeddedOtp = line.match(/otpauth:\/\/[^\s]+/i);
    if (embeddedOtp) {
      const parsedUri = parseOtpAuthUri(embeddedOtp[0], idx);
      if (parsedUri) {
        entries.push(parsedUri);
        return;
      }
    }

    const extracted = tryExtractFromStructuredLine(line, idx);
    if (extracted) {
      entries.push(extracted);
    } else {
      warnings.push(`第 ${idx + 1} 行未识别到合法的 Base32 2FA 密钥（常见为 16–32 位 A-Z 与 2-7 字符）。`);
    }
  });

  return { entries, warnings };
}

function counterToBytes(counter: number): Uint8Array {
  const buffer = new Uint8Array(8);
  let value = Math.max(0, Math.floor(counter));
  for (let i = 7; i >= 0; i -= 1) {
    buffer[i] = value & 0xff;
    value = Math.floor(value / 256);
  }
  return buffer;
}

async function computeHmac(
  secretBytes: Uint8Array,
  counterBytes: Uint8Array,
  algorithm: TwoFaAlgorithm
): Promise<Uint8Array> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("当前浏览器环境不支持 Web Crypto API。");
  }
  const keyBuffer = new Uint8Array(secretBytes).buffer;
  const dataBuffer = new Uint8Array(counterBytes).buffer;
  const cryptoKey = await subtle.importKey(
    "raw",
    keyBuffer,
    { name: "HMAC", hash: { name: toWebCryptoHash(algorithm) } },
    false,
    ["sign"]
  );
  const signature = await subtle.sign("HMAC", cryptoKey, dataBuffer);
  return new Uint8Array(signature);
}

function truncateHmacToCode(hmac: Uint8Array, mode: TwoFaMode, digits: number): string {
  const offset = hmac[hmac.length - 1] & 0x0f;
  let binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  if (mode === "steam") {
    let code = "";
    for (let i = 0; i < 5; i += 1) {
      code += STEAM_CHARS[binary % STEAM_CHARS.length];
      binary = Math.floor(binary / STEAM_CHARS.length);
    }
    return code;
  }

  const mod = Math.pow(10, digits);
  return String(binary % mod).padStart(digits, "0");
}

export function formatTwoFaCode(code: string, mode: TwoFaMode): string {
  if (mode === "steam") return code;
  if (code.length === 6) return `${code.slice(0, 3)} ${code.slice(3)}`;
  if (code.length === 8) return `${code.slice(0, 4)} ${code.slice(4)}`;
  return code;
}

export async function generateTwoFaCode(
  entry: ParsedTwoFaEntry,
  nowMs = Date.now(),
  overrides?: TwoFaOverrideOptions,
  hotpCounterOverride?: number
): Promise<GeneratedTwoFaCode> {
  const mode: TwoFaMode = overrides?.mode && overrides.mode !== "auto" ? overrides.mode : entry.mode;
  const algorithm: TwoFaAlgorithm =
    overrides?.algorithm && overrides.algorithm !== "auto" ? overrides.algorithm : entry.algorithm;
  const digits =
    mode === "steam"
      ? 5
      : overrides?.digits && overrides.digits !== "auto"
        ? clampDigits(overrides.digits, entry.digits)
        : entry.digits;
  const period =
    overrides?.period && overrides.period !== "auto"
      ? clampPeriod(overrides.period, entry.period)
      : entry.period;

  if (mode === "hotp") {
    const counter = hotpCounterOverride !== undefined ? hotpCounterOverride : entry.counter;
    const hmac = await computeHmac(entry.secretBytes, counterToBytes(counter), algorithm);
    const code = truncateHmacToCode(hmac, "hotp", digits);
    return {
      code,
      formattedCode: formatTwoFaCode(code, "hotp"),
      counter,
    };
  }

  const epochSeconds = Math.floor(nowMs / 1000);
  const step = Math.floor(epochSeconds / period);
  const elapsed = (nowMs / 1000) % period;
  const remainingExact = Math.max(0, period - elapsed);
  const remainingSeconds = Math.max(1, Math.ceil(remainingExact));
  const progress = Math.min(1, Math.max(0, remainingExact / period));

  const [currHmac, nextHmac] = await Promise.all([
    computeHmac(entry.secretBytes, counterToBytes(step), algorithm),
    computeHmac(entry.secretBytes, counterToBytes(step + 1), algorithm),
  ]);
  const code = truncateHmacToCode(currHmac, mode, digits);
  const nextCode = truncateHmacToCode(nextHmac, mode, digits);

  return {
    code,
    formattedCode: formatTwoFaCode(code, mode),
    nextCode,
    formattedNextCode: formatTwoFaCode(nextCode, mode),
    remainingSeconds,
    period,
    progress,
    counter: step,
  };
}

export function buildStandardOtpAuthUri(entry: ParsedTwoFaEntry, overrides?: TwoFaOverrideOptions): string {
  const mode: TwoFaMode = overrides?.mode && overrides.mode !== "auto" ? overrides.mode : entry.mode;
  const algorithm: TwoFaAlgorithm =
    overrides?.algorithm && overrides.algorithm !== "auto" ? overrides.algorithm : entry.algorithm;
  const digits =
    mode === "steam"
      ? 5
      : overrides?.digits && overrides.digits !== "auto"
        ? clampDigits(overrides.digits, entry.digits)
        : entry.digits;
  const period =
    overrides?.period && overrides.period !== "auto"
      ? clampPeriod(overrides.period, entry.period)
      : entry.period;

  const issuer = entry.issuer || "Jianlian";
  const label = entry.label || "Account";
  const type = mode === "hotp" ? "hotp" : "totp";
  const pathLabel = encodeURIComponent(`${issuer}:${label}`);
  const params = new URLSearchParams({
    secret: entry.secret,
    issuer,
    algorithm,
    digits: String(digits),
  });
  if (mode === "hotp") {
    params.set("counter", String(entry.counter));
  } else {
    params.set("period", String(period));
  }
  return `otpauth://${type}/${pathLabel}?${params.toString()}`;
}
