import { parseAdminHosts } from "@/lib/auth/admin-security-policy.mjs";

/** Preserve loopback preview ports, the two existing first-party origins, and configured ADMIN_HOST. */
export function getAuthSiteOrigin(origin?: string) {
  if (origin) {
    try {
      const url = new URL(origin);
      const adminHosts = parseAdminHosts(process.env.ADMIN_HOST);
      if (!url.username && !url.password && (
        (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))
        || (url.protocol === "https:" && !url.port && (
          ["jianlian.shop", "www.jianlian.shop"].includes(url.hostname)
          || adminHosts.includes(url.hostname.toLowerCase())
        ))
      )) return url.origin;
    } catch { /* Use the established canonical origin. */ }
  }
  return "https://www.jianlian.shop";
}

/** Recovery must return to the same approved origin, including preview ports. */
export function getAuthRecoveryRedirectTo(origin?: string) {
  return `${getAuthSiteOrigin(origin)}/auth/callback?next=${encodeURIComponent("/reset-password")}`;
}
