// Pure Edge + Node helpers for dedicated white-label TG code domains (e.g. 点击这里.store / xn--89q526e9kvbyb.store).
// Strictly reads ONLY the Host header (never x-forwarded-host).

const INVALID_HOST_CHARS = /[\s/@\\?#]/;

export const DEFAULT_TG_CODE_WHITELABEL_HOSTS = [
  "xn--89q526e9kvbyb.store",
  "www.xn--89q526e9kvbyb.store",
  "点击这里.store",
  "www.点击这里.store",
];

function extractNormalizedHostname(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.includes(",") || INVALID_HOST_CHARS.test(trimmed)) {
    return "";
  }
  if (trimmed.startsWith("[")) {
    const closeIdx = trimmed.indexOf("]");
    if (closeIdx <= 1) return "";
    const after = trimmed.slice(closeIdx + 1);
    if (after && !/^:\d{1,5}$/.test(after)) return "";
    return trimmed.slice(1, closeIdx);
  }
  const colonIdx = trimmed.indexOf(":");
  if (colonIdx !== -1) {
    if (trimmed.indexOf(":", colonIdx + 1) !== -1) return "";
    const portPart = trimmed.slice(colonIdx + 1);
    if (!/^\d{1,5}$/.test(portPart)) return "";
    return trimmed.slice(0, colonIdx);
  }
  return trimmed;
}

export function getTgCodeDedicatedHosts(env = process.env) {
  const configured = new Set(DEFAULT_TG_CODE_WHITELABEL_HOSTS.map((h) => h.toLowerCase()));
  const rawExtra = typeof env?.TG_CODE_WHITELABEL_HOSTS === "string" ? env.TG_CODE_WHITELABEL_HOSTS : "";
  if (rawExtra.trim()) {
    for (const part of rawExtra.split(",")) {
      const normalized = extractNormalizedHostname(part);
      if (normalized) configured.add(normalized);
    }
  }
  return configured;
}

export function isTgCodeDedicatedHost(hostHeader, env = process.env) {
  const hostname = extractNormalizedHostname(hostHeader);
  if (!hostname) return false;
  return getTgCodeDedicatedHosts(env).has(hostname);
}

/**
 * Strictly restricts dedicated white-label TG code hosts to ONLY the code relay
 * UI, its API proxy endpoint, and required Next.js static runtime assets.
 * All storefront/admin/API routes return 404 so end buyers cannot discover the main store.
 */
export function isTgCodeDedicatedHostAllowedPath(pathname) {
  if (typeof pathname !== "string") return false;
  const normalized = pathname.trim().split(/[?#]/, 1)[0].replace(/\/{2,}/g, "/").toLowerCase();
  if (!normalized || !normalized.startsWith("/")) return false;
  return (
    normalized.startsWith("/tg-code/") ||
    normalized.startsWith("/api/tg-code/") ||
    normalized.startsWith("/_next/")
  );
}
