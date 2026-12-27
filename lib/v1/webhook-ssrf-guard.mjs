import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const ALLOWED_HTTPS_PORTS = new Set(["", "443", "8443"]);

function parseIpv4ToUint32(ip) {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith("0")) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    result = (result << 8) | n;
  }
  return result >>> 0;
}

function expandIpv6(ip) {
  const raw = ip.trim().toLowerCase();
  if (isIP(raw) !== 6) return null;
  let working = raw;
  const lastColon = working.lastIndexOf(":");
  if (lastColon !== -1 && working.slice(lastColon + 1).includes(".")) {
    const v4Num = parseIpv4ToUint32(working.slice(lastColon + 1));
    if (v4Num === null) return null;
    const hi = ((v4Num >>> 16) & 0xffff).toString(16);
    const lo = (v4Num & 0xffff).toString(16);
    working = `${working.slice(0, lastColon)}:${hi}:${lo}`;
  }
  const halves = working.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":").filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 1) return null;
  const groups = [...left, ...Array.from({ length: missing }, () => "0"), ...right];
  if (groups.length !== 8) return null;
  return groups.map((g) => g.padStart(4, "0")).join(":");
}

export function isPublicIpAddress(rawIp) {
  const ip = String(rawIp ?? "").trim();
  const family = isIP(ip);
  if (family === 4) {
    const u = parseIpv4ToUint32(ip);
    if (u === null) return false;
    const first = (u >>> 24) & 0xff;
    const firstTwo = (u >>> 16) & 0xffff;
    if (first === 0 || first === 10 || first === 127 || first >= 224) return false;
    if (firstTwo === 0xa9fe || firstTwo === 0xc0a8) return false;
    if (((u & 0xffc00000) >>> 0) === 0x64400000) return false; // 100.64.0.0/10
    if (((u & 0xfff00000) >>> 0) === 0xac100000) return false; // 172.16.0.0/12
    if (((u >>> 8) & 0xffffff) === 0xc00000) return false; // 192.0.0.0/24
    if (((u & 0xfffe0000) >>> 0) === 0xc6120000) return false; // 198.18.0.0/15
    return true;
  }
  if (family === 6) {
    const expanded = expandIpv6(ip);
    if (!expanded) return false;
    if (expanded.startsWith("0000:0000:0000:0000:0000:ffff:")) {
      const hi = parseInt(expanded.slice(30, 34), 16);
      const lo = parseInt(expanded.slice(35, 39), 16);
      return isPublicIpAddress(`${(hi >>> 8) & 255}.${hi & 255}.${(lo >>> 8) & 255}.${lo & 255}`);
    }
    const first16 = parseInt(expanded.slice(0, 4), 16);
    if ((first16 & 0xff00) === 0x0000) return false; // ::, ::1
    if (expanded.startsWith("0100:0000:0000:0000:")) return false; // discard
    if ((first16 & 0xfe00) === 0xfc00) return false; // ULA fc00::/7
    if ((first16 & 0xffc0) === 0xfe80) return false; // link-local fe80::/10
    if ((first16 & 0xffc0) === 0xfec0) return false; // deprecated site-local
    if ((first16 & 0xff00) === 0xff00) return false; // multicast
    if ((first16 & 0xe000) !== 0x2000) return false; // global unicast only
    return true;
  }
  return false;
}

/**
 * Validates Webhook URL syntax and rejects non-HTTPS, embedded credentials,
 * unusual ports, localhost/internal domains, and non-public IP literals.
 */
export function validateWebhookUrlSyntax(rawUrl) {
  const trimmed = String(rawUrl ?? "").trim();
  if (!trimmed) {
    return { ok: false, error: "Webhook 回调地址不能为空" };
  }
  if (trimmed.length > 500) {
    return { ok: false, error: "Webhook 回调地址长度不能超过 500 字符" };
  }
  if (/[\x00-\x1f\x7f\s]/.test(trimmed)) {
    return { ok: false, error: "Webhook 回调地址包含非法字符或空格" };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Webhook 回调地址格式无效" };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Webhook 回调地址必须使用 HTTPS 协议" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Webhook 回调地址不得包含用户名或密码" };
  }
  if (!ALLOWED_HTTPS_PORTS.has(parsed.port)) {
    return { ok: false, error: "Webhook 回调端口仅支持默认 443 或 8443" };
  }

  const rawHost = parsed.hostname.toLowerCase();
  const host = (rawHost.startsWith("[") && rawHost.endsWith("]") ? rawHost.slice(1, -1) : rawHost).replace(/\.+$/, "");
  if (!host) {
    return { ok: false, error: "Webhook 回调主机名无效" };
  }
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  ) {
    return { ok: false, error: "Webhook 回调地址禁止指向本地或内网域名" };
  }

  if (isIP(host) !== 0 && !isPublicIpAddress(host)) {
    return { ok: false, error: "Webhook 回调地址禁止指向私网、回环或保留 IP" };
  }

  return { ok: true, url: parsed, normalizedUrl: parsed.toString(), hostname: host };
}

/**
 * Resolves all DNS A/AAAA records and verifies every resolved address is public
 * (fail-closed against DNS rebinding / internal network probing).
 */
export async function assertPublicWebhookHost(urlOrString, lookupFn = lookup) {
  const syntax =
    typeof urlOrString === "string"
      ? validateWebhookUrlSyntax(urlOrString)
      : validateWebhookUrlSyntax(urlOrString.toString());
  if (!syntax.ok) {
    return syntax;
  }

  if (isIP(syntax.hostname) !== 0) {
    return { ok: true, url: syntax.url, normalizedUrl: syntax.normalizedUrl, ips: [syntax.hostname] };
  }

  let records;
  try {
    records = await lookupFn(syntax.hostname, { all: true, verbatim: true });
  } catch {
    return { ok: false, error: "Webhook 域名 DNS 解析失败，已拦截投递" };
  }

  const ips = Array.isArray(records)
    ? records.map((r) => String(r?.address ?? "").trim()).filter(Boolean)
    : [];

  if (ips.length === 0) {
    return { ok: false, error: "Webhook 域名未解析出有效公网 IP，已拦截投递" };
  }

  for (const ip of ips) {
    if (!isPublicIpAddress(ip)) {
      return { ok: false, error: "Webhook 域名解析到内网或保留 IP，已拦截投递" };
    }
  }

  return { ok: true, url: syntax.url, normalizedUrl: syntax.normalizedUrl, ips };
}
