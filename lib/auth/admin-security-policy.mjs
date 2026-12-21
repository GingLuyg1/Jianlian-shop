// Pure Edge + Node security policy helpers for Admin Host isolation and Admin 2FA state machine.
// Spec v1.1 §4: Never trust x-forwarded-host; strictly inspect the Host header only.

const INVALID_HOST_CHARS = /[\s/@\\?#]/;
const STATIC_ASSET_EXT_PATTERN = /\.(?:js|css|svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf|otf)$/i;

/**
 * Normalize a single Host header or configured hostname to lowercase hostname without port.
 * Rejects multi-value comma headers, whitespace, path separators, credentials, or query chars.
 * @param {string | null | undefined} raw
 * @returns {string}
 */
export function extractHostHeaderHostname(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.includes(",") || INVALID_HOST_CHARS.test(trimmed)) {
    return "";
  }

  // Handle IPv6 bracketed literal e.g. [::1]:3000
  if (trimmed.startsWith("[")) {
    const closeIdx = trimmed.indexOf("]");
    if (closeIdx <= 1) return "";
    const after = trimmed.slice(closeIdx + 1);
    if (after && !/^:\d{1,5}$/.test(after)) return "";
    return trimmed.slice(1, closeIdx);
  }

  const colonIdx = trimmed.indexOf(":");
  if (colonIdx !== -1) {
    // Reject multiple colons outside brackets
    if (trimmed.indexOf(":", colonIdx + 1) !== -1) return "";
    const portPart = trimmed.slice(colonIdx + 1);
    if (!/^\d{1,5}$/.test(portPart)) return "";
    return trimmed.slice(0, colonIdx);
  }

  return trimmed;
}

/**
 * Parse ADMIN_HOST environment variable (supports optional comma-separated hostnames).
 * Empty string means ADMIN_HOST isolation is disabled (development/compat mode).
 * @param {string | null | undefined} rawAdminHost
 * @returns {string[]}
 */
export function parseAdminHosts(rawAdminHost) {
  if (typeof rawAdminHost !== "string" || !rawAdminHost.trim()) return [];
  const hosts = [];
  for (const part of rawAdminHost.split(",")) {
    const normalized = extractHostHeaderHostname(part);
    if (normalized) hosts.push(normalized);
  }
  return Array.from(new Set(hosts));
}

/**
 * @param {Record<string, string | undefined>} [env]
 * @returns {boolean}
 */
export function isAdminHostConfigured(env = process.env) {
  return parseAdminHosts(env?.ADMIN_HOST).length > 0;
}

/**
 * Determine whether the incoming Host header matches ADMIN_HOST.
 * When ADMIN_HOST is unset/empty, returns true (dev compatibility).
 * Strictly accepts ONLY the Host header value (never x-forwarded-host).
 * @param {string | null | undefined} hostHeader
 * @param {Record<string, string | undefined>} [env]
 * @returns {boolean}
 */
export function isAdminHostRequest(hostHeader, env = process.env) {
  const configuredHosts = parseAdminHosts(env?.ADMIN_HOST);
  if (configuredHosts.length === 0) return true;
  const hostname = extractHostHeaderHostname(hostHeader);
  if (!hostname) return false;
  return configuredHosts.includes(hostname);
}

/**
 * @param {string} pathname
 * @returns {boolean}
 */
export function isAdminPagePath(pathname) {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

/**
 * @param {string} pathname
 * @returns {boolean}
 */
export function isAdminApiPath(pathname) {
  return pathname === "/api/admin" || pathname.startsWith("/api/admin/");
}

/**
 * @param {string} pathname
 * @returns {boolean}
 */
export function isAdminRoutePath(pathname) {
  return isAdminPagePath(pathname) || isAdminApiPath(pathname);
}

/**
 * @param {string} pathname
 * @returns {boolean}
 */
export function isStaticAssetPath(pathname) {
  return (
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/images/") ||
    pathname.startsWith("/public/") ||
    pathname.startsWith("/assets/") ||
    pathname === "/favicon.ico" ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml" ||
    STATIC_ASSET_EXT_PATTERN.test(pathname)
  );
}

/**
 * Strict whitelist for requests arriving on ADMIN_HOST (e.g. admin.jianlian.shop).
 * All other C-end storefront/API routes return 404.
 * @param {string} pathname
 * @returns {boolean}
 */
export function isAdminHostAllowedPath(pathname) {
  if (pathname === "/") return true;
  if (isAdminPagePath(pathname) || isAdminApiPath(pathname)) return true;
  if (pathname === "/login") return true;
  if (pathname === "/auth" || pathname.startsWith("/auth/")) return true;
  if (isStaticAssetPath(pathname)) return true;
  return false;
}

/**
 * Evaluate the Host-isolation routing decision for middleware.ts.
 * - Unconfigured ADMIN_HOST => allow (dev compat)
 * - Request on ADMIN_HOST:
 *   - "/" => 302 redirect to "/admin"
 *   - whitelisted paths => allow
 *   - anything else (C-end paths /register, /checkout, /products/*, /account/*, /api/orders*, etc.) => 404
 * - Request NOT on ADMIN_HOST (e.g. www.jianlian.shop, 127.0.0.1 smoke):
 *   - /admin, /admin/*, /api/admin, /api/admin/* => 404
 *   - everything else (including /api/health, /, /login) => allow
 *
 * @param {{ hostHeader: string | null | undefined; pathname: string; adminHostEnv?: string | null }} input
 * @returns {{
 *   action: "allow" | "not_found" | "redirect_admin_root";
 *   mode: "unconfigured" | "admin_host" | "non_admin_host";
 *   status?: 302 | 404;
 *   target?: "/admin";
 * }}
 */
export function evaluateAdminHostDecision({ hostHeader, pathname, adminHostEnv }) {
  const configuredHosts = parseAdminHosts(adminHostEnv);
  if (configuredHosts.length === 0) {
    return { action: "allow", mode: "unconfigured" };
  }

  const hostname = extractHostHeaderHostname(hostHeader);
  const matchesAdminHost = Boolean(hostname && configuredHosts.includes(hostname));

  if (matchesAdminHost) {
    if (pathname === "/") {
      return { action: "redirect_admin_root", mode: "admin_host", status: 302, target: "/admin" };
    }
    if (isAdminHostAllowedPath(pathname)) {
      return { action: "allow", mode: "admin_host" };
    }
    return { action: "not_found", mode: "admin_host", status: 404 };
  }

  if (isAdminRoutePath(pathname)) {
    return { action: "not_found", mode: "non_admin_host", status: 404 };
  }
  return { action: "allow", mode: "non_admin_host" };
}

/**
 * Parse ADMIN_REQUIRE_2FA switch (default false for rollout safety).
 * @param {Record<string, string | undefined>} [env]
 * @returns {boolean}
 */
export function isAdmin2FARequired(env = process.env) {
  const raw = String(env?.ADMIN_REQUIRE_2FA ?? "").trim().toLowerCase();
  return raw === "true" || raw === "1";
}

/**
 * Evaluate the strict 3-state Supabase MFA gate for admin pages and APIs (Spec v1.1 §4.2).
 *
 * States when ADMIN_REQUIRE_2FA=true:
 * 1. currentLevel === "aal2": allow all admin pages & APIs.
 * 2. currentLevel === "aal1" && nextLevel === "aal2" (enrolled, not verified):
 *    - page: allow ONLY /admin/mfa-verify; redirect others to /admin/mfa-verify
 *    - api:  allow ONLY /api/admin/mfa/recovery; return 403 { code: "MFA_REQUIRED" } for others
 * 3. currentLevel === "aal1" && nextLevel === "aal1" (not enrolled / just unbound):
 *    - page: allow ONLY /admin/security; redirect others to /admin/security?setup=required
 *    - api:  allow ONLY /api/admin/mfa and /api/admin/mfa/*; return 403 { code: "MFA_ENROLL_REQUIRED" } for others
 * 4. Unknown/error AAL values => fail-closed as MFA_REQUIRED.
 *
 * @param {{
 *   require2fa: boolean;
 *   currentLevel: string | null | undefined;
 *   nextLevel: string | null | undefined;
 *   pathname: string;
 *   kind: "page" | "api";
 *   mfaMode?: "enforce" | "allow_recovery" | "allow_enroll" | "skip_mfa";
 * }} input
 */
export function evaluateAdminMfaGate({
  require2fa,
  currentLevel,
  nextLevel,
  pathname = "",
  kind,
  mfaMode = "enforce",
}) {
  if (!require2fa || mfaMode === "skip_mfa") {
    return { allowed: true, state: "disabled" };
  }

  const current = typeof currentLevel === "string" ? currentLevel.trim().toLowerCase() : "";
  const next = typeof nextLevel === "string" ? nextLevel.trim().toLowerCase() : "";

  if (current === "aal2") {
    return { allowed: true, state: "aal2_verified" };
  }

  if (current === "aal1" && next === "aal1") {
    if (kind === "page") {
      if (pathname === "/admin/security") {
        return { allowed: true, state: "mfa_enroll_whitelisted" };
      }
      return {
        allowed: false,
        state: "mfa_enroll_required",
        status: 302,
        code: "MFA_ENROLL_REQUIRED",
        redirectPath: "/admin/security",
        redirectTo: "/admin/security?setup=required",
        message: "管理员必须先完成 TOTP 两步验证绑定",
      };
    }

    const isMfaEnrollApi =
      mfaMode === "allow_enroll" ||
      pathname === "/api/admin/mfa" ||
      pathname.startsWith("/api/admin/mfa/");
    if (isMfaEnrollApi) {
      return { allowed: true, state: "mfa_enroll_whitelisted" };
    }
    return {
      allowed: false,
      state: "mfa_enroll_required",
      status: 403,
      code: "MFA_ENROLL_REQUIRED",
      message: "管理员必须先完成 TOTP 两步验证绑定",
    };
  }

  // Enrolled but unverified (aal1 -> aal2), or unknown/missing AAL (fail-closed)
  if (kind === "page") {
    if (pathname === "/admin/mfa-verify") {
      return { allowed: true, state: "mfa_verify_whitelisted" };
    }
    return {
      allowed: false,
      state: "mfa_required",
      status: 302,
      code: "MFA_REQUIRED",
      redirectPath: "/admin/mfa-verify",
      redirectTo: "/admin/mfa-verify",
      message: "请先完成管理员两步验证（2FA）",
    };
  }

  const isRecoveryApi = mfaMode === "allow_recovery" || pathname === "/api/admin/mfa/recovery";
  if (isRecoveryApi) {
    return { allowed: true, state: "mfa_recovery_whitelisted" };
  }

  return {
    allowed: false,
    state: "mfa_required",
    status: 403,
    code: "MFA_REQUIRED",
    message: "请先完成管理员两步验证（2FA）",
  };
}
