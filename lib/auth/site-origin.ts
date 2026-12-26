import { parseAdminHosts } from "@/lib/auth/admin-security-policy.mjs";

/** Preserve loopback preview ports outside production, first-party HTTPS origins, and configured ADMIN_HOST. */
export function getAuthSiteOrigin(origin?: string) {
  if (origin) {
    try {
      const url = new URL(origin);
      const adminHosts = parseAdminHosts(process.env.ADMIN_HOST);
      const isNonProdLoopback =
        process.env.NODE_ENV !== "production" &&
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname);
      const isFirstPartyHttps =
        url.protocol === "https:" &&
        !url.port &&
        (["jianlian.shop", "www.jianlian.shop"].includes(url.hostname) ||
          adminHosts.includes(url.hostname.toLowerCase()));
      if (!url.username && !url.password && (isNonProdLoopback || isFirstPartyHttps)) {
        return url.origin;
      }
    } catch { /* Use the established canonical origin. */ }
  }
  return "https://www.jianlian.shop";
}

/** Derive a trusted public origin from reverse-proxy headers before falling back to request.url. */
export function getRequestSiteOrigin(request: Request): string {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || "";
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase() || "";
  const hostHeader = request.headers.get("host")?.split(",")[0]?.trim() || "";
  const candidateHost = forwardedHost || hostHeader;
  const fallbackProto = process.env.NODE_ENV === "production" ? "https" : "http";
  const proto = forwardedProto === "https" || forwardedProto === "http" ? forwardedProto : fallbackProto;
  if (candidateHost) {
    const resolved = getAuthSiteOrigin(`${proto}://${candidateHost}`);
    if (resolved) return resolved;
  }
  try {
    return getAuthSiteOrigin(new URL(request.url).origin);
  } catch {
    return "https://www.jianlian.shop";
  }
}

/** Recovery must return to the same approved origin, including preview ports. */
export function getAuthRecoveryRedirectTo(origin?: string) {
  return `${getAuthSiteOrigin(origin)}/auth/callback?next=${encodeURIComponent("/reset-password")}`;
}
