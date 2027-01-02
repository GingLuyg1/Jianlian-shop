import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { getTrustedClientIp } from "@/lib/security/client-ip";
import { checkRateLimit, getRequestSourceKey, type RateLimitResult } from "@/lib/security/rate-limit";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { normalizeAgentPricingConfig, type AgentPricingConfig } from "@/lib/v1/agent-pricing.mjs";
import { loadApprovedAgentRowWithPricing } from "@/lib/v1/agent-pricing-db";

export type AgentV1AuthOptions = {
  /**
   * Defaults to `true`. When true, strictly require approved server-to-server merchant credentials
   * (`Authorization: Bearer <secret>` + `X-Merchant-Id`) and reject browser session fallback.
   */
  requireMerchantCredentials?: boolean;
  /**
   * Defaults to `"v1_merchant_api"` (60 req/min). Read-only catalog/order sync endpoints may opt into
   * `"v1_merchant_catalog_sync"` (600 req/min).
   */
  rateLimitPolicy?: "v1_merchant_api" | "v1_merchant_catalog_sync";
};

export type AgentV1AuthResult =
  | {
      ok: true;
      userId: string;
      email: string | null;
      appId: string | null;
      authMode: "merchant_bearer" | "session";
      ipWhitelistEnforced: boolean;
      pricingConfig: AgentPricingConfig;
      rateLimit: {
        limitPerMinute: number;
        remaining: number;
        resetAt: number;
      };
      reader: NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>>;
    }
  | {
      ok: false;
      response: NextResponse;
    };

const DUMMY_SECRET_HASH = createHash("sha256").update("jianlian_v1_dummy_constant_time_secret").digest("hex");

export function v1JsonError(
  status: number,
  message: string,
  extraHeaders?: Record<string, string>,
  extraBody?: Record<string, unknown>
): NextResponse {
  return NextResponse.json(
    {
      code: status,
      message,
      ...(extraBody ?? {}),
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...(extraHeaders ?? {}),
      },
    }
  );
}

export function v1RateLimitError(
  limitResult: Pick<RateLimitResult, "limit" | "retryAfter" | "resetAt">,
  message = "Rate limit exceeded. Please retry later."
): NextResponse {
  const retryAfter = Math.max(1, Math.trunc(Number(limitResult.retryAfter) || 1));
  const resetEpochSec = Math.ceil((Number(limitResult.resetAt) || Date.now() + retryAfter * 1000) / 1000);
  return v1JsonError(
    429,
    message,
    {
      "Retry-After": String(retryAfter),
      "X-RateLimit-Limit": String(limitResult.limit),
      "X-RateLimit-Remaining": "0",
      "X-RateLimit-Reset": String(resetEpochSec),
    },
    { retryAfter }
  );
}

export function v1SuccessHeaders(rateLimit: { limitPerMinute: number; remaining: number; resetAt: number }): Record<string, string> {
  return {
    "Cache-Control": "no-store",
    "X-RateLimit-Limit": String(rateLimit.limitPerMinute),
    "X-RateLimit-Remaining": String(rateLimit.remaining),
    "X-RateLimit-Reset": String(Math.ceil(rateLimit.resetAt / 1000)),
  };
}

function safeSha256Equals(rawSecret: string, expectedHexHash: string): boolean {
  const actualHex = createHash("sha256").update(rawSecret).digest("hex");
  const a = Buffer.from(actualHex, "utf8");
  const b = Buffer.from(String(expectedHexHash ?? "").trim().toLowerCase(), "utf8");
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

function extractClientIp(request: NextRequest): string {
  return getTrustedClientIp(request) ?? "";
}

function parseIpv4ToUint32(ip: string): number | null {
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

function expandIpv6(ip: string): string | null {
  const raw = ip.trim().toLowerCase();
  if (isIP(raw) !== 6) return null;

  // Handle IPv4-embedded IPv6 suffix (e.g. ::ffff:192.0.2.128)
  let working = raw;
  const lastColon = working.lastIndexOf(":");
  if (lastColon !== -1 && working.slice(lastColon + 1).includes(".")) {
    const v4Part = working.slice(lastColon + 1);
    const v4Num = parseIpv4ToUint32(v4Part);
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

export function normalizeIpForComparison(rawIp: string): string {
  const trimmed = String(rawIp ?? "").trim();
  if (!trimmed) return "";

  // Strip ::ffff: IPv4-mapped prefix (both dotted IPv4 and hex form)
  const strippedMapped = trimmed.replace(/^::ffff:/i, "");
  if (isIP(strippedMapped) === 4) {
    return strippedMapped;
  }

  if (isIP(trimmed) === 6) {
    const expanded = expandIpv6(trimmed);
    if (!expanded) return trimmed.toLowerCase();
    // Convert 0000:0000:0000:0000:0000:ffff:xxxx:yyyy to canonical dotted IPv4
    if (expanded.startsWith("0000:0000:0000:0000:0000:ffff:")) {
      const hi = parseInt(expanded.slice(30, 34), 16);
      const lo = parseInt(expanded.slice(35, 39), 16);
      return `${(hi >>> 8) & 255}.${hi & 255}.${(lo >>> 8) & 255}.${lo & 255}`;
    }
    return expanded;
  }

  return trimmed.toLowerCase();
}

function parseIpv6Groups(expandedIpv6: string): number[] | null {
  const groups = expandedIpv6.split(":");
  if (groups.length !== 8) return null;
  const nums: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{4}$/i.test(group)) return null;
    nums.push(parseInt(group, 16));
  }
  return nums;
}

function ipv6PrefixEquals(a: number[], b: number[], prefixBits: number): boolean {
  const fullGroups = Math.floor(prefixBits / 16);
  const remBits = prefixBits % 16;
  for (let i = 0; i < fullGroups; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  if (remBits > 0) {
    const mask = (0xffff << (16 - remBits)) & 0xffff;
    if ((a[fullGroups] & mask) !== (b[fullGroups] & mask)) return false;
  }
  return true;
}

function isNonPublicIpv4Uint32(ip: number): boolean {
  const u = ip >>> 0;
  const firstOctet = (u >>> 24) & 0xff;
  const firstTwo = (u >>> 16) & 0xffff;
  // 0.0.0.0/8 (unspecified / current network)
  if (firstOctet === 0) return true;
  // 10.0.0.0/8 (RFC1918)
  if (firstOctet === 10) return true;
  // 100.64.0.0/10 (RFC6598 CGNAT)
  if (((u & 0xffc00000) >>> 0) === 0x64400000) return true;
  // 127.0.0.0/8 (loopback)
  if (firstOctet === 127) return true;
  // 169.254.0.0/16 (link-local)
  if (firstTwo === 0xa9fe) return true;
  // 172.16.0.0/12 (RFC1918)
  if (((u & 0xfff00000) >>> 0) === 0xac100000) return true;
  // 192.0.0.0/24 (IETF protocol assignments)
  if (((u >>> 8) & 0xffffff) === 0xc00000) return true;
  // 192.168.0.0/16 (RFC1918)
  if (firstTwo === 0xc0a8) return true;
  // 198.18.0.0/15 (benchmarking)
  if (((u & 0xfffe0000) >>> 0) === 0xc6120000) return true;
  // 224.0.0.0/4 (multicast) & 240.0.0.0/4 (reserved / broadcast)
  if (firstOctet >= 224) return true;
  return false;
}

function isNonPublicIpv6Expanded(expanded: string, prefix: number): boolean {
  // Handle IPv4-mapped IPv6 (::ffff:a.b.c.d / 0000:0000:0000:0000:0000:ffff:xxxx:yyyy)
  if (expanded.startsWith("0000:0000:0000:0000:0000:ffff:")) {
    if (prefix < 120 || prefix > 128) return true;
    const hi = parseInt(expanded.slice(30, 34), 16);
    const lo = parseInt(expanded.slice(35, 39), 16);
    const v4Num = (((hi & 0xffff) << 16) | (lo & 0xffff)) >>> 0;
    const v4Prefix = prefix - 96;
    const mask = v4Prefix === 32 ? 0xffffffff : ((0xffffffff << (32 - v4Prefix)) >>> 0);
    const start = (v4Num & mask) >>> 0;
    const end = (start | (~mask >>> 0)) >>> 0;
    return isNonPublicIpv4Uint32(start) || isNonPublicIpv4Uint32(end);
  }

  const first16 = parseInt(expanded.slice(0, 4), 16);
  // ::/128, ::1/128, ::/8 reserved
  if ((first16 & 0xff00) === 0x0000) return true;
  // 0100::/64 discard-only
  if (expanded.startsWith("0100:0000:0000:0000:")) return true;
  // fc00::/7 Unique Local Addresses (ULA)
  if ((first16 & 0xfe00) === 0xfc00) return true;
  // fe80::/10 Link-Local
  if ((first16 & 0xffc0) === 0xfe80) return true;
  // fec0::/10 deprecated site-local
  if ((first16 & 0xffc0) === 0xfec0) return true;
  // ff00::/8 Multicast
  if ((first16 & 0xff00) === 0xff00) return true;
  // Restrict to Global Unicast 2000::/3 (rejects unspecified / IANA-reserved spaces)
  if ((first16 & 0xe000) !== 0x2000) return true;

  return false;
}

/**
 * Validates a merchant server public IP or CIDR using node:net `isIP`.
 * - Single public IPv4 or IPv6 address: allowed
 * - IPv4 CIDR: prefix 24..32 only (rejects broad /0../23 ranges)
 * - IPv6 CIDR: prefix 64..128 only (IPv4-mapped IPv6 requires /120../128)
 * - Strictly rejects RFC1918 private, loopback, link-local, CGNAT, multicast,
 *   unspecified, ULA, and reserved address blocks.
 */
export function isValidMerchantIpOrCidr(rawEntry: string): boolean {
  const entry = String(rawEntry ?? "").trim();
  if (!entry || entry.length < 3 || entry.length > 64) return false;
  const slashIdx = entry.indexOf("/");
  if (slashIdx === -1) {
    const family = isIP(entry);
    if (family === 4) {
      const v4 = parseIpv4ToUint32(entry);
      return v4 !== null && !isNonPublicIpv4Uint32(v4);
    }
    if (family === 6) {
      const expanded = expandIpv6(entry);
      return expanded !== null && !isNonPublicIpv6Expanded(expanded, 128);
    }
    return false;
  }
  if (entry.indexOf("/", slashIdx + 1) !== -1) return false;
  const baseIp = entry.slice(0, slashIdx).trim();
  const prefixRaw = entry.slice(slashIdx + 1).trim();
  if (!/^\d{1,3}$/.test(prefixRaw)) return false;
  const prefix = Number(prefixRaw);
  if (String(prefix) !== prefixRaw) return false;

  const family = isIP(baseIp);
  if (family === 4) {
    if (prefix < 24 || prefix > 32) return false;
    const baseNum = parseIpv4ToUint32(baseIp);
    if (baseNum === null) return false;
    const mask = prefix === 32 ? 0xffffffff : ((0xffffffff << (32 - prefix)) >>> 0);
    const start = (baseNum & mask) >>> 0;
    const end = (start | (~mask >>> 0)) >>> 0;
    return !isNonPublicIpv4Uint32(start) && !isNonPublicIpv4Uint32(end);
  }
  if (family === 6) {
    if (prefix < 64 || prefix > 128) return false;
    const expanded = expandIpv6(baseIp);
    if (!expanded) return false;
    return !isNonPublicIpv6Expanded(expanded, prefix);
  }
  return false;
}

export function ipMatchesCidr(clientIp: string, entry: string): boolean {
  const normalizedClient = normalizeIpForComparison(clientIp);
  const cleanEntry = String(entry ?? "").trim();
  if (!normalizedClient || !cleanEntry) return false;

  const slashIdx = cleanEntry.indexOf("/");
  if (slashIdx === -1) {
    return normalizeIpForComparison(cleanEntry) === normalizedClient;
  }
  if (cleanEntry.indexOf("/", slashIdx + 1) !== -1) return false;

  const baseIp = cleanEntry.slice(0, slashIdx).trim();
  const prefixRaw = cleanEntry.slice(slashIdx + 1).trim();
  if (!/^\d{1,3}$/.test(prefixRaw)) return false;
  const prefix = Number(prefixRaw);
  if (String(prefix) !== prefixRaw) return false;

  const baseFamily = isIP(baseIp);
  if (baseFamily === 4) {
    if (prefix < 24 || prefix > 32) return false;
    const clientNum = parseIpv4ToUint32(normalizedClient);
    const baseNum = parseIpv4ToUint32(baseIp);
    if (clientNum === null || baseNum === null) return false;
    const mask = prefix === 32 ? 0xffffffff : ((0xffffffff << (32 - prefix)) >>> 0);
    return ((clientNum & mask) >>> 0) === ((baseNum & mask) >>> 0);
  }

  if (baseFamily === 6) {
    if (prefix < 64 || prefix > 128) return false;
    const expandedBase = expandIpv6(baseIp);
    if (!expandedBase) return false;
    // IPv4-mapped IPv6 CIDR (::ffff:a.b.c.d/120..128)
    if (expandedBase.startsWith("0000:0000:0000:0000:0000:ffff:")) {
      if (prefix < 120) return false;
      const v4Prefix = prefix - 96;
      const clientNum = parseIpv4ToUint32(normalizedClient);
      const baseNum = parseIpv4ToUint32(normalizeIpForComparison(baseIp));
      if (clientNum === null || baseNum === null) return false;
      const mask = v4Prefix === 32 ? 0xffffffff : ((0xffffffff << (32 - v4Prefix)) >>> 0);
      return ((clientNum & mask) >>> 0) === ((baseNum & mask) >>> 0);
    }
    if (isIP(normalizedClient) !== 6) return false;
    const expandedClient = expandIpv6(normalizedClient);
    if (!expandedClient) return false;
    const clientGroups = parseIpv6Groups(expandedClient);
    const baseGroups = parseIpv6Groups(expandedBase);
    if (!clientGroups || !baseGroups) return false;
    return ipv6PrefixEquals(clientGroups, baseGroups, prefix);
  }

  return false;
}

export function ipMatchesWhitelist(clientIp: string, entries: string[]): boolean {
  // Fail-closed: empty whitelist never permits access.
  if (!entries.length) return false;
  if (!clientIp) return false;
  return entries.some((entry) => {
    const clean = entry.trim();
    if (!clean) return false;
    return ipMatchesCidr(clientIp, clean);
  });
}

export async function authenticateAgentV1Request(
  request: NextRequest,
  options?: AgentV1AuthOptions
): Promise<AgentV1AuthResult> {
  const authHeader = (request.headers.get("authorization") ?? "").trim();
  const merchantIdHeader = (request.headers.get("x-merchant-id") ?? "").trim();
  // Fail-closed by default: require approved merchant credentials unless explicitly disabled.
  const requireMerchantCredentials = options?.requireMerchantCredentials !== false;

  // Path A: Server-to-server Merchant Bearer authentication (`Authorization: Bearer jl_live_...` + `X-Merchant-Id`)
  if (/^Bearer\s+/i.test(authHeader)) {
    const rawSecret = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!rawSecret || !merchantIdHeader) {
      return {
        ok: false,
        response: v1JsonError(
          401,
          "Unauthorized. Both Authorization Bearer secret and X-Merchant-Id are required."
        ),
      };
    }

    const service = getSupabaseServiceRoleClient();
    if (!service) {
      return {
        ok: false,
        response: v1JsonError(503, "Merchant API authentication service unavailable"),
      };
    }

    const sourceKey = getRequestSourceKey(request);
    const {
      row: appRow,
      pricingConfig,
      error: appErr,
    } = await loadApprovedAgentRowWithPricing(
      service,
      merchantIdHeader,
      "id,user_id,email,app_id,app_secret_hash,status"
    );

    const hasValidRow = !appErr && Boolean(appRow?.user_id) && Boolean(appRow?.app_secret_hash);
    const secretMatched = hasValidRow
      ? safeSha256Equals(rawSecret, String(appRow!.app_secret_hash))
      : (safeSha256Equals(rawSecret, DUMMY_SECRET_HASH), false);

    // Unified response message & single source-IP failure bucket prevent AppID enumeration oracle
    // and stop cross-AppID brute-force bypass from the same client IP.
    if (!hasValidRow || !secretMatched) {
      const failLimit = checkRateLimit("v1_auth_fail", `v1_auth_fail:${sourceKey}`);
      if (!failLimit.allowed) {
        return {
          ok: false,
          response: v1RateLimitError(
            failLimit,
            "Too many failed authentication attempts. Please try again later."
          ),
        };
      }
      return {
        ok: false,
        response: v1JsonError(401, "Invalid or revoked merchant credentials"),
      };
    }

    // Enforce per-merchant quota (60 req/min default; 600 req/min for read-only sync)
    // so rotating client IPs cannot bypass rate limits.
    const rateLimitPolicy = options?.rateLimitPolicy ?? "v1_merchant_api";
    const isSyncPolicy = rateLimitPolicy === "v1_merchant_catalog_sync";
    const merchantLimitKey = isSyncPolicy
      ? `v1_merchant_sync:${String(appRow!.app_id)}`
      : `v1_merchant:${String(appRow!.app_id)}`;
    const merchantLimit = checkRateLimit(rateLimitPolicy, merchantLimitKey);
    if (!merchantLimit.allowed) {
      const limitLabel = isSyncPolicy ? "600" : "60";
      return {
        ok: false,
        response: v1RateLimitError(
          merchantLimit,
          `Rate limit exceeded (${limitLabel} requests/min per merchant).`
        ),
      };
    }

    // Enforce IP whitelist if the merchant has configured whitelist entries (fail closed on DB errors
    // AND fail closed if whitelist entries exist but all were disabled by admin).
    const safeAppId = String(appRow!.app_id ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
    const wlFilter = safeAppId
      ? `application_id.eq.${appRow!.id},app_id.eq.${safeAppId}`
      : `application_id.eq.${appRow!.id}`;
    const { data: wlRows, error: wlErr } = await service
      .from("agent_ip_whitelists")
      .select("ip,status")
      .or(wlFilter);

    if (wlErr) {
      return {
        ok: false,
        response: v1JsonError(503, "Merchant IP whitelist verification unavailable"),
      };
    }

    const allWlRows = (wlRows ?? []) as Array<{ ip?: string; status?: string }>;
    const activeIps = allWlRows
      .filter((r) => !r.status || r.status === "active")
      .map((r) => String(r.ip ?? "").trim())
      .filter(Boolean);

    // Strictly fail-closed: merchants MUST have at least one active IP whitelist entry.
    if (activeIps.length === 0) {
      return {
        ok: false,
        response: v1JsonError(403, "Merchant IP whitelist is required"),
      };
    }

    if (!ipMatchesWhitelist(extractClientIp(request), activeIps)) {
      return {
        ok: false,
        response: v1JsonError(403, "Request IP is not in merchant whitelist"),
      };
    }

    // Enforce account & risk status (fail closed if profile query fails or profile is missing).
    const { data: profile, error: profileErr } = await service
      .from("profiles")
      .select("account_status,risk_status")
      .eq("id", appRow!.user_id)
      .maybeSingle();

    if (profileErr) {
      return {
        ok: false,
        response: v1JsonError(503, "Merchant account status verification unavailable"),
      };
    }
    if (!profile) {
      return {
        ok: false,
        response: v1JsonError(403, "Merchant account profile unavailable"),
      };
    }

    const accountStatus = String(profile.account_status ?? "").toLowerCase();
    const riskStatus = String(profile.risk_status ?? "").toLowerCase();
    if (accountStatus !== "active" || riskStatus === "blocked") {
      return {
        ok: false,
        response: v1JsonError(403, "Merchant account is restricted or suspended"),
      };
    }

    return {
      ok: true,
      userId: String(appRow!.user_id),
      email: typeof appRow!.email === "string" ? appRow!.email : null,
      appId: String(appRow!.app_id),
      authMode: "merchant_bearer",
      ipWhitelistEnforced: activeIps.length > 0,
      pricingConfig,
      rateLimit: {
        limitPerMinute: merchantLimit.limit,
        remaining: merchantLimit.remaining,
        resetAt: merchantLimit.resetAt,
      },
      reader: service,
    };
  }

  if (requireMerchantCredentials) {
    return {
      ok: false,
      response: v1JsonError(
        401,
        "Unauthorized. Approved merchant credentials (Authorization Bearer secret and X-Merchant-Id) are required."
      ),
    };
  }

  // Path B: Authenticated logged-in browser session fallback (only when requireMerchantCredentials === false)
  // Fail closed on missing service role, DB error, or missing profile.
  const supabase = getSupabaseServerClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      response: v1JsonError(
        401,
        "Unauthorized. Please provide a valid Bearer token or login session."
      ),
    };
  }

  if (isGuestAuthUser(user)) {
    return {
      ok: false,
      response: v1JsonError(403, "Guest sessions are not allowed on v1 API"),
    };
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return {
      ok: false,
      response: v1JsonError(503, "Merchant API authentication service unavailable"),
    };
  }

  const { data: profile, error: profileErr } = await service
    .from("profiles")
    .select("account_status,risk_status")
    .eq("id", user.id)
    .maybeSingle();

  if (profileErr) {
    return {
      ok: false,
      response: v1JsonError(503, "Account status verification unavailable"),
    };
  }
  if (!profile) {
    return {
      ok: false,
      response: v1JsonError(403, "Account profile unavailable"),
    };
  }

  const accountStatus = String(profile.account_status ?? "").toLowerCase();
  const riskStatus = String(profile.risk_status ?? "").toLowerCase();
  if (accountStatus !== "active" || riskStatus === "blocked") {
    return {
      ok: false,
      response: v1JsonError(403, "Account is restricted or suspended"),
    };
  }

  const sessionLimit = checkRateLimit("v1_merchant_api", `v1_session:${user.id}`);
  if (!sessionLimit.allowed) {
    return {
      ok: false,
      response: v1RateLimitError(sessionLimit, "Rate limit exceeded (60 requests/min)."),
    };
  }

  return {
    ok: true,
    userId: user.id,
    email: user.email ?? null,
    appId: null,
    authMode: "session",
    ipWhitelistEnforced: false,
    pricingConfig: normalizeAgentPricingConfig(null),
    rateLimit: {
      limitPerMinute: sessionLimit.limit,
      remaining: sessionLimit.remaining,
      resetAt: sessionLimit.resetAt,
    },
    reader: service,
  };
}
