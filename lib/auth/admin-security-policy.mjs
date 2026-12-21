// Pure Edge + Node security policy helpers for Admin Host isolation and Admin 2FA state machine.
// Spec v1.1 §4: Never trust x-forwarded-host; strictly inspect the Host header only.

const INVALID_HOST_CHARS = /[\s/@\\?#]/;
const ROOT_STATIC_FILE_PATTERN =
  /^\/[^/]+\.(?:js|css|svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf|otf)$/i;

/**
 * Normalize a route pathname for security policy checks:
 * - strip query/hash
 * - collapse repeated slashes
 * - ensure leading slash
 * - lowercase
 * - strip trailing slash (preserving root "/")
 * @param {string | null | undefined} pathname
 * @returns {string}
 */
export function normalizePolicyPathname(pathname) {
  if (typeof pathname !== "string") return "";
  const trimmed = pathname.trim();
  if (!trimmed) return "";
  const withoutQuery = trimmed.split(/[?#]/, 1)[0];
  if (!withoutQuery) return "";
  let normalized = withoutQuery.replace(/\/{2,}/g, "/");
  if (!normalized.startsWith("/")) {
    normalized = `/${normalized}`;
  }
  normalized = normalized.toLowerCase();
  if (normalized.length > 1 && normalized.endsWith("/")) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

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
  const normalized = normalizePolicyPathname(pathname);
  return normalized === "/admin" || normalized.startsWith("/admin/");
}

/**
 * @param {string} pathname
 * @returns {boolean}
 */
export function isAdminApiPath(pathname) {
  const normalized = normalizePolicyPathname(pathname);
  return normalized === "/api/admin" || normalized.startsWith("/api/admin/");
}

/**
 * @param {string} pathname
 * @returns {boolean}
 */
export function isAdminRoutePath(pathname) {
  return isAdminPagePath(pathname) || isAdminApiPath(pathname);
}

/**
 * Strictly match ONLY explicit static asset prefixes or root-level single-segment static files.
 * NEVER matches /admin, /admin/*, /api, /api/*, or any multi-segment dynamic route (e.g. /products/foo.png).
 * @param {string} pathname
 * @returns {boolean}
 */
export function isStaticAssetPath(pathname) {
  const normalized = normalizePolicyPathname(pathname);
  if (!normalized) return false;
  if (
    normalized === "/admin" ||
    normalized.startsWith("/admin/") ||
    normalized === "/api" ||
    normalized.startsWith("/api/")
  ) {
    return false;
  }
  if (
    normalized.startsWith("/_next/") ||
    normalized.startsWith("/images/") ||
    normalized.startsWith("/public/") ||
    normalized.startsWith("/assets/") ||
    normalized === "/favicon.ico" ||
    normalized === "/robots.txt" ||
    normalized === "/sitemap.xml"
  ) {
    return true;
  }
  return ROOT_STATIC_FILE_PATTERN.test(normalized);
}

/**
 * Strict whitelist for requests arriving on ADMIN_HOST (e.g. admin.jianlian.shop).
 * All other C-end storefront/API routes return 404.
 * @param {string} pathname
 * @returns {boolean}
 */
export function isAdminHostAllowedPath(pathname) {
  const normalized = normalizePolicyPathname(pathname);
  if (normalized === "/") return true;
  if (isAdminPagePath(normalized) || isAdminApiPath(normalized)) return true;
  if (normalized === "/login") return true;
  if (normalized === "/auth" || normalized.startsWith("/auth/")) return true;
  if (isStaticAssetPath(normalized)) return true;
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

  const normalizedPathname = normalizePolicyPathname(pathname);
  const hostname = extractHostHeaderHostname(hostHeader);
  const matchesAdminHost = Boolean(hostname && configuredHosts.includes(hostname));

  if (matchesAdminHost) {
    if (normalizedPathname === "/") {
      return { action: "redirect_admin_root", mode: "admin_host", status: 302, target: "/admin" };
    }
    if (isAdminHostAllowedPath(normalizedPathname)) {
      return { action: "allow", mode: "admin_host" };
    }
    return { action: "not_found", mode: "admin_host", status: 404 };
  }

  if (isAdminRoutePath(normalizedPathname)) {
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

  const normalizedPathname = normalizePolicyPathname(pathname);
  const current = typeof currentLevel === "string" ? currentLevel.trim().toLowerCase() : "";
  const next = typeof nextLevel === "string" ? nextLevel.trim().toLowerCase() : "";

  if (current === "aal2") {
    return { allowed: true, state: "aal2_verified" };
  }

  if (current === "aal1" && next === "aal1") {
    if (kind === "page") {
      if (normalizedPathname === "/admin/security") {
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
      normalizedPathname === "/api/admin/mfa" ||
      normalizedPathname.startsWith("/api/admin/mfa/");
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
    if (normalizedPathname === "/admin/mfa-verify") {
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

  const isRecoveryApi =
    mfaMode === "allow_recovery" || normalizedPathname === "/api/admin/mfa/recovery";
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

/**
 * Decode a JWT payload safely in both Edge and Node runtimes without relying on Node Buffer.
 * Does NOT verify signature by itself; callers MUST only pass access tokens already verified
 * against Supabase Auth Server (via supabase.auth.getUser()).
 * @param {string | null | undefined} jwt
 * @returns {Record<string, unknown> | null}
 */
export function decodeJwtPayload(jwt) {
  if (typeof jwt !== "string") return null;
  const parts = jwt.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const jsonText = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(jsonText);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Derive authoritative MFA assurance levels from:
 * 1) A server-verified access token's `aal` claim (strictly asserting `payload.sub === verifiedUser.id`)
 * 2) Authoritative `verifiedUser.factors` from Supabase Auth Server (`getUser()`).
 * Never trusts unsigned cookie `session.user.factors`. Fails closed on any missing/mismatched data.
 *
 * @param {{
 *   accessToken: string | null | undefined;
 *   verifiedUser: { id?: string; factors?: Array<{ status?: string }> } | null | undefined;
 * }} input
 * @returns {{
 *   currentLevel: "aal1" | "aal2" | null;
 *   nextLevel: "aal1" | "aal2" | null;
 *   error: string | null;
 * }}
 */
export function deriveAuthoritativeMfaAssuranceLevel({ accessToken, verifiedUser }) {
  if (
    typeof accessToken !== "string" ||
    !accessToken.trim() ||
    !verifiedUser ||
    typeof verifiedUser !== "object" ||
    typeof verifiedUser.id !== "string" ||
    !verifiedUser.id.trim()
  ) {
    return { currentLevel: null, nextLevel: null, error: "MISSING_AUTH_CONTEXT" };
  }

  const payload = decodeJwtPayload(accessToken);
  if (!payload) {
    return { currentLevel: null, nextLevel: null, error: "INVALID_ACCESS_TOKEN" };
  }

  if (typeof payload.sub !== "string" || payload.sub !== verifiedUser.id) {
    return { currentLevel: null, nextLevel: null, error: "TOKEN_SUBJECT_MISMATCH" };
  }

  const rawAal = typeof payload.aal === "string" ? payload.aal.trim().toLowerCase() : "";
  const currentLevel = rawAal === "aal2" ? "aal2" : rawAal === "aal1" ? "aal1" : null;
  if (!currentLevel) {
    return { currentLevel: null, nextLevel: null, error: "INVALID_AAL_CLAIM" };
  }

  const verifiedFactors = Array.isArray(verifiedUser.factors)
    ? verifiedUser.factors.filter((factor) => factor && factor.status === "verified")
    : [];
  const nextLevel = verifiedFactors.length > 0 ? "aal2" : currentLevel;

  return {
    currentLevel,
    nextLevel,
    error: null,
  };
}

/**
 * Server-side authoritative MFA AAL resolver (Edge + Node safe).
 * Never calls no-arg `supabase.auth.mfa.getAuthenticatorAssuranceLevel()`.
 * Combines explicit `session.access_token` with the authoritative server-verified `user`
 * (or verifies `access_token` via `supabase.auth.getUser(accessToken)` when `verifiedUser` is omitted).
 *
 * @param {{
 *   auth: {
 *     getSession: () => Promise<{ data?: { session?: { access_token?: string } | null } | null; error?: unknown }>;
 *     getUser: (jwt?: string) => Promise<{ data?: { user?: { id?: string; factors?: Array<{ status?: string }> } | null } | null; error?: unknown }>;
 *   };
 * }} supabase
 * @param {{ id?: string; factors?: Array<{ status?: string }> } | null} [verifiedUser]
 * @returns {Promise<{
 *   currentLevel: "aal1" | "aal2" | null;
 *   nextLevel: "aal1" | "aal2" | null;
 *   error: unknown;
 * }>}
 */
export async function resolveServerMfaAssuranceLevel(supabase, verifiedUser = null) {
  try {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    const accessToken = sessionData?.session?.access_token;
    if (sessionError || !accessToken) {
      return {
        currentLevel: null,
        nextLevel: null,
        error: sessionError ?? new Error("ACCESS_TOKEN_UNAVAILABLE"),
      };
    }

    let authoritativeUser = verifiedUser;
    if (!authoritativeUser) {
      const { data: userData, error: userError } = await supabase.auth.getUser(accessToken);
      if (userError || !userData?.user) {
        return {
          currentLevel: null,
          nextLevel: null,
          error: userError ?? new Error("AUTHORITATIVE_USER_UNAVAILABLE"),
        };
      }
      authoritativeUser = userData.user;
    }

    const derived = deriveAuthoritativeMfaAssuranceLevel({
      accessToken,
      verifiedUser: authoritativeUser,
    });
    if (derived.error) {
      return {
        currentLevel: null,
        nextLevel: null,
        error: new Error(derived.error),
      };
    }

    return {
      currentLevel: derived.currentLevel,
      nextLevel: derived.nextLevel,
      error: null,
    };
  } catch (error) {
    return { currentLevel: null, nextLevel: null, error };
  }
}
