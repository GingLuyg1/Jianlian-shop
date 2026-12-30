import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import {
  evaluateAdminHostDecision,
  evaluateAdminMfaGate,
  isAdmin2FARequired,
  isAdminApiPath,
  isAdminPagePath,
  isStaticAssetPath,
  normalizePolicyPathname,
  parseAdminHosts,
  resolveServerMfaAssuranceLevel,
} from "@/lib/auth/admin-security-policy.mjs";
import { getSafeInternalRedirect } from "@/lib/auth/redirect";
import { resolveLegacyProductPathRedirect } from "@/lib/products/public-slug.mjs";
import {
  DEFAULT_TG_CODE_WHITELABEL_HOSTS,
  isTgCodeDedicatedHost,
  isTgCodeDedicatedHostAllowedPath,
} from "@/lib/tg-code/whitelabel-host.mjs";

function isBlockedProbePath(pathname: string) {
  const lower = pathname.toLowerCase();
  return (
    lower.endsWith(".map") ||
    lower.includes("/.env") ||
    lower.includes("/.git") ||
    lower.includes("/.svn") ||
    lower.includes("/.ds_store") ||
    lower.startsWith("/wp-admin") ||
    lower.startsWith("/wp-login") ||
    lower.startsWith("/phpmyadmin") ||
    lower.startsWith("/actuator") ||
    lower === "/xmlrpc.php"
  );
}

function isMaintenanceBypassPath(pathname: string) {
  return (
    pathname === "/maintenance" ||
    pathname === "/login" ||
    pathname === "/en/login" ||
    pathname === "/register" ||
    pathname === "/en/register" ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/auth/") ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/shared/") ||
    pathname.startsWith("/tg-code/")
  );
}

function getSettingRawValue(row: { setting_value?: unknown } | undefined) {
  const value = row?.setting_value;
  if (value && typeof value === "object" && "value" in value) {
    return (value as { value?: unknown }).value;
  }
  return value;
}

function getTrustedPublicHosts() {
  return new Set(
    [
      "www.jianlian.shop",
      "jianlian.shop",
      "localhost",
      "127.0.0.1",
      ...DEFAULT_TG_CODE_WHITELABEL_HOSTS,
      ...parseAdminHosts(process.env.ADMIN_HOST),
      ...(process.env.NEXT_PUBLIC_SITE_URL
        ? [(() => { try { return new URL(process.env.NEXT_PUBLIC_SITE_URL).host; } catch { return ""; } })()]
        : []),
      ...(process.env.SITE_URL
        ? [(() => { try { return new URL(process.env.SITE_URL).host; } catch { return ""; } })()]
        : []),
    ]
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean)
  );
}

function isTrustedHost(host: string) {
  const normalized = host.trim().toLowerCase();
  if (!normalized || /[\s/@\\]/.test(normalized)) return false;
  const hostnameOnly = normalized.split(":")[0];
  const trusted = getTrustedPublicHosts();
  return trusted.has(normalized) || trusted.has(hostnameOnly);
}

/**
 * Strictly reads ONLY the Host header (never x-forwarded-host) to prevent Host spoofing.
 */
function getPublicOrigin(request: NextRequest) {
  const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.SITE_URL;
  const rawHost = request.headers.get("host")?.split(",")[0]?.trim() || "";
  const candidate = isTrustedHost(rawHost) ? rawHost : "";
  if (candidate && !candidate.startsWith("localhost") && !candidate.startsWith("127.0.0.1")) {
    const protoRaw = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
    const proto = protoRaw === "http" || protoRaw === "https" ? protoRaw : "https";
    return `${proto}://${candidate}`;
  }
  if (candidate && (candidate.startsWith("localhost") || candidate.startsWith("127.0.0.1"))) {
    return `http://${candidate}`;
  }
  if (configuredSiteUrl) {
    try {
      return new URL(configuredSiteUrl).origin;
    } catch {
      // fall through
    }
  }
  return request.nextUrl.origin;
}

function buildForwardedHeaders(request: NextRequest, pathname: string) {
  const nextHeaders = new Headers(request.headers);
  // Strip any client-supplied internal header and stamp trusted pathname for app/admin/layout.tsx.
  nextHeaders.delete("x-admin-pathname");
  nextHeaders.set("x-admin-pathname", pathname);
  nextHeaders.delete("x-storefront-locale");
  const routeLocale = pathname === "/en" || pathname.startsWith("/en/") ? "en" : "zh-CN";
  nextHeaders.set("x-storefront-locale", routeLocale);
  return nextHeaders;
}

let maintenanceCache: { enabled: boolean; expiresAt: number } | null = null;
const MAINTENANCE_CACHE_TTL_MS = 15_000;

async function isMaintenanceEnabled(supabase: ReturnType<typeof createServerClient>) {
  const now = Date.now();
  if (maintenanceCache && now < maintenanceCache.expiresAt) {
    return maintenanceCache.enabled;
  }

  const { data, error } = await supabase
    .from("site_settings")
    .select("setting_key,setting_value")
    .in("setting_key", ["maintenance_enabled", "site_status"]);

  if (error) return maintenanceCache?.enabled ?? false;
  const rows = new Map(
    ((data ?? []) as { setting_key?: unknown; setting_value?: unknown }[]).map((row) => [
      String(row.setting_key),
      row,
    ])
  );
  const enabled = getSettingRawValue(rows.get("maintenance_enabled"));
  const status = getSettingRawValue(rows.get("site_status"));
  const isEnabled = enabled === true || enabled === "true" || enabled === "1" || status === "maintenance";
  maintenanceCache = { enabled: isEnabled, expiresAt: now + MAINTENANCE_CACHE_TTL_MS };
  return isEnabled;
}

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const normalizedPathname = normalizePolicyPathname(pathname);
  if (isBlockedProbePath(normalizedPathname)) {
    return new NextResponse(null, { status: 404 });
  }

  // Host isolation guard (Spec v1.1 §4.1):
  // Runs BEFORE any static-asset shortcut so /admin/*.js, /api/admin/*.js, and /products/*.png
  // can NEVER bypass Host isolation. Strictly reads request.headers.get("host") only.
  const hostDecision = evaluateAdminHostDecision({
    hostHeader: request.headers.get("host"),
    pathname: normalizedPathname,
    adminHostEnv: process.env.ADMIN_HOST,
  });

  if (hostDecision.action === "not_found") {
    return new NextResponse(null, { status: 404 });
  }

  // Dedicated white-label TG code domains (e.g. 点击这里.store / xn--89q526e9kvbyb.store)
  // strictly serve ONLY /tg-code/*, /api/tg-code/*, and /_next/* runtime assets.
  if (isTgCodeDedicatedHost(request.headers.get("host"), process.env)) {
    if (!isTgCodeDedicatedHostAllowedPath(normalizedPathname)) {
      return new NextResponse(null, { status: 404 });
    }
  }

  // Unified white-label TG code link: browser renders polished UI at /tg-code/<token>,
  // while scripts passing ?format=json|text are transparently rewritten to /api/tg-code/<token>.
  if (normalizedPathname.startsWith("/tg-code/")) {
    const fmt = request.nextUrl.searchParams.get("format")?.trim().toLowerCase();
    if (fmt === "json" || fmt === "text") {
      const rewriteUrl = request.nextUrl.clone();
      rewriteUrl.pathname = `/api${normalizedPathname}`;
      if (
        rewriteUrl.hostname === "localhost" ||
        rewriteUrl.hostname === "127.0.0.1" ||
        rewriteUrl.hostname === "[::1]"
      ) {
        rewriteUrl.protocol = "http:";
      }
      return NextResponse.rewrite(rewriteUrl);
    }
  }

  if (hostDecision.action === "redirect_admin_root") {
    const adminUrl = new URL("/admin", getPublicOrigin(request));
    return NextResponse.redirect(adminUrl, 302);
  }

  if (isStaticAssetPath(normalizedPathname)) return NextResponse.next();

  const isAdminApi = isAdminApiPath(normalizedPathname);
  const isAdminPage = isAdminPagePath(normalizedPathname);

  if ((normalizedPathname.startsWith("/api/") && !isAdminApi) || normalizedPathname.startsWith("/shared/")) {
    return NextResponse.next();
  }

  // Permanent 301 redirect for legacy upstream-prefixed product URLs (e.g. /products/bitrefill-*
  // or /products/temp-phone-5sim-service) to clean white-label public slugs.
  // Runs AFTER Host isolation and static-asset checks so admin isolation is never bypassed.
  const legacyProductRedirect = resolveLegacyProductPathRedirect(
    normalizedPathname,
    request.nextUrl.search
  );
  if (legacyProductRedirect) {
    const targetUrl = new URL(legacyProductRedirect.destinationPath, getPublicOrigin(request));
    return NextResponse.redirect(targetUrl, 301);
  }

  const forwardedHeaders = buildForwardedHeaders(request, normalizedPathname || pathname);
  let response = NextResponse.next({ request: { headers: forwardedHeaders } });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (supabaseUrl && supabaseAnonKey) {
    const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request: { headers: forwardedHeaders } });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    });

    if (isAdminApi) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        return NextResponse.json({ error: "请先登录" }, { status: 401 });
      }

      if (isAdmin2FARequired(process.env)) {
        const aal = await resolveServerMfaAssuranceLevel(supabase, user);
        const gate = evaluateAdminMfaGate({
          require2fa: true,
          currentLevel: aal.error ? null : aal.currentLevel,
          nextLevel: aal.error ? null : aal.nextLevel,
          pathname: normalizedPathname,
          kind: "api",
        });
        if (!gate.allowed) {
          return NextResponse.json(
            { error: gate.message, code: gate.code },
            { status: 403, headers: { "Cache-Control": "no-store" } }
          );
        }
      }

      return response;
    }

    // On ADMIN_HOST, if an authenticated user hits /login (or /login/) directly, redirect into /admin instead of storefront /account.
    if (hostDecision.mode === "admin_host" && normalizedPathname === "/login") {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        const requested = getSafeInternalRedirect(request.nextUrl.searchParams.get("redirect"), "/admin");
        const target = isAdminPagePath(requested) ? requested : "/admin";
        return NextResponse.redirect(new URL(target, getPublicOrigin(request)), 302);
      }
      return response;
    }

    // Only the orders page shell is public so it can render its sign-in cover.
    // All order data APIs and every other protected account/admin route retain authentication.
    const requiresAuth =
      normalizedPathname === "/account" ||
      (normalizedPathname.startsWith("/account/") && normalizedPathname !== "/account/orders") ||
      isAdminPage;

    if (requiresAuth) {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        const redirectTarget = `${pathname}${request.nextUrl.search}`;
        const loginUrl = new URL(`/login?redirect=${encodeURIComponent(redirectTarget)}`, getPublicOrigin(request));
        return NextResponse.redirect(loginUrl);
      }

      if (isAdminPage && isAdmin2FARequired(process.env)) {
        const aal = await resolveServerMfaAssuranceLevel(supabase, user);
        const gate = evaluateAdminMfaGate({
          require2fa: true,
          currentLevel: aal.error ? null : aal.currentLevel,
          nextLevel: aal.error ? null : aal.nextLevel,
          pathname: normalizedPathname,
          kind: "page",
        });
        if (!gate.allowed && gate.redirectTo) {
          const redirectUrl = new URL(gate.redirectTo, getPublicOrigin(request));
          if (gate.redirectPath === "/admin/mfa-verify" && normalizedPathname !== "/admin/mfa-verify") {
            const safeNext = getSafeInternalRedirect(`${pathname}${request.nextUrl.search}`, "/admin");
            if (isAdminPagePath(safeNext) && normalizePolicyPathname(safeNext) !== "/admin/mfa-verify") {
              redirectUrl.searchParams.set("next", safeNext);
            }
          }
          return NextResponse.redirect(redirectUrl, 302);
        }
      }
    }

    if (!isMaintenanceBypassPath(normalizedPathname) && (await isMaintenanceEnabled(supabase))) {
      const maintenanceUrl = new URL("/maintenance", getPublicOrigin(request));
      return NextResponse.redirect(maintenanceUrl);
    }
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/|images/|public/|assets/|(?:favicon\\.ico|robots\\.txt|sitemap\\.xml)$).*)",
  ],
};
