import "server-only";

import { isIP } from "node:net";

export type TrustedProxyMode = "cloudflare_nginx" | "cloudflare" | "nginx" | "direct";

type HeaderCarrier = Request | { headers: Pick<Headers, "get"> } | null | undefined;

export function getTrustedProxyMode(env: NodeJS.ProcessEnv = process.env): TrustedProxyMode {
  const raw = String(env.TRUSTED_PROXY_MODE ?? "").trim().toLowerCase();
  if (raw === "cloudflare_nginx" || raw === "cloudflare" || raw === "nginx" || raw === "direct") {
    return raw;
  }
  return "cloudflare_nginx";
}

export function normalizeValidIp(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let candidate = raw.trim();
  if (!candidate || candidate.length > 64) return null;

  // Strip optional brackets and port for IPv6 (e.g. [::1]:443)
  if (candidate.startsWith("[")) {
    const closeIdx = candidate.indexOf("]");
    if (closeIdx <= 1) return null;
    candidate = candidate.slice(1, closeIdx);
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d{1,5}$/.test(candidate)) {
    // Strip optional :port for IPv4 (e.g. 203.0.113.10:54321)
    candidate = candidate.slice(0, candidate.lastIndexOf(":"));
  }

  return isIP(candidate) !== 0 ? candidate : null;
}

/**
 * Extracts the client IP strictly from proxy headers trusted under TRUSTED_PROXY_MODE.
 * Never trusts client-spoofable x-forwarded-for[0] ahead of cf-connecting-ip or Nginx x-real-ip,
 * and validates every candidate with node:net isIP().
 */
export function getTrustedClientIp(
  request: HeaderCarrier,
  options?: { mode?: TrustedProxyMode; env?: NodeJS.ProcessEnv },
): string | null {
  if (!request?.headers) return null;
  const mode = options?.mode ?? getTrustedProxyMode(options?.env);
  if (mode === "direct") {
    return null;
  }

  const headerOrder =
    mode === "cloudflare"
      ? ["cf-connecting-ip"]
      : mode === "nginx"
        ? ["x-real-ip"]
        : ["cf-connecting-ip", "x-real-ip"];

  for (const headerName of headerOrder) {
    const parsed = normalizeValidIp(request.headers.get(headerName));
    if (parsed) return parsed;
  }

  return null;
}

export function getTrustedClientIpOrUnknown(
  request: HeaderCarrier,
  options?: { mode?: TrustedProxyMode; env?: NodeJS.ProcessEnv },
): string {
  return getTrustedClientIp(request, options) ?? "unknown";
}
