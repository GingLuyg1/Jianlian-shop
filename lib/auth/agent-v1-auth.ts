import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { getRequestSourceKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export type AgentV1AuthOptions = {
  /**
   * When true, strictly require approved server-to-server merchant credentials
   * (`Authorization: Bearer <secret>` + `X-Merchant-Id`) and reject browser session fallback.
   */
  requireMerchantCredentials?: boolean;
};

export type AgentV1AuthResult =
  | {
      ok: true;
      userId: string;
      email: string | null;
      appId: string | null;
      authMode: "merchant_bearer" | "session";
      reader: NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>>;
    }
  | {
      ok: false;
      response: NextResponse;
    };

function safeSha256Equals(rawSecret: string, expectedHexHash: string): boolean {
  const actualHex = createHash("sha256").update(rawSecret).digest("hex");
  const a = Buffer.from(actualHex, "utf8");
  const b = Buffer.from(String(expectedHexHash ?? "").trim().toLowerCase(), "utf8");
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

function extractClientIp(request: NextRequest): string {
  const raw =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-real-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0] ||
    getRequestSourceKey(request) ||
    "";
  return raw.trim();
}

function parseIpv4ToUint32(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    result = (result << 8) | n;
  }
  return result >>> 0;
}

function ipMatchesCidr(clientIp: string, entry: string): boolean {
  const slashIdx = entry.indexOf("/");
  if (slashIdx === -1) return entry === clientIp;
  const baseIp = entry.slice(0, slashIdx).trim();
  const prefixRaw = entry.slice(slashIdx + 1).trim();
  if (!/^\d{1,2}$/.test(prefixRaw)) return false;
  const prefix = Number(prefixRaw);
  const clientNum = parseIpv4ToUint32(clientIp);
  const baseNum = parseIpv4ToUint32(baseIp);
  if (clientNum === null || baseNum === null || prefix < 0 || prefix > 32) {
    return prefix === 128 && baseIp.toLowerCase() === clientIp.toLowerCase();
  }
  if (prefix === 0) return true;
  const mask = (0xffffffff << (32 - prefix)) >>> 0;
  return (clientNum & mask) === (baseNum & mask);
}

function ipMatchesWhitelist(clientIp: string, entries: string[]): boolean {
  if (!entries.length) return true;
  if (!clientIp) return false;
  const normalizedClient = clientIp.replace(/^::ffff:/i, "").trim();
  return entries.some((entry) => {
    const clean = entry.trim();
    if (!clean) return false;
    if (clean === clientIp || clean === normalizedClient) return true;
    return ipMatchesCidr(normalizedClient, clean);
  });
}

export async function authenticateAgentV1Request(
  request: NextRequest,
  options?: AgentV1AuthOptions
): Promise<AgentV1AuthResult> {
  const authHeader = (request.headers.get("authorization") ?? "").trim();
  const merchantIdHeader = (request.headers.get("x-merchant-id") ?? "").trim();
  const requireMerchantCredentials = options?.requireMerchantCredentials === true;

  // Path A: Server-to-server Merchant Bearer authentication (`Authorization: Bearer jl_live_...` + `X-Merchant-Id`)
  if (/^Bearer\s+/i.test(authHeader)) {
    const rawSecret = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!rawSecret || !merchantIdHeader) {
      return {
        ok: false,
        response: NextResponse.json(
          { code: 401, message: "Unauthorized. Both Authorization Bearer secret and X-Merchant-Id are required." },
          { status: 401 }
        ),
      };
    }

    const service = getSupabaseServiceRoleClient();
    if (!service) {
      return {
        ok: false,
        response: NextResponse.json({ code: 503, message: "Merchant API authentication service unavailable" }, { status: 503 }),
      };
    }

    const { data: appRow, error: appErr } = await service
      .from("agent_applications")
      .select("id,user_id,email,app_id,app_secret_hash,status")
      .eq("app_id", merchantIdHeader)
      .eq("status", "approved")
      .maybeSingle();

    if (appErr || !appRow || !appRow.user_id || !appRow.app_secret_hash) {
      return {
        ok: false,
        response: NextResponse.json({ code: 401, message: "Invalid or revoked merchant credentials" }, { status: 401 }),
      };
    }

    if (!safeSha256Equals(rawSecret, String(appRow.app_secret_hash))) {
      return {
        ok: false,
        response: NextResponse.json({ code: 401, message: "Invalid merchant secret" }, { status: 401 }),
      };
    }

    // Enforce IP whitelist if the merchant has configured whitelist entries (fail closed on DB errors).
    const safeAppId = String(appRow.app_id ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
    const wlFilter = safeAppId
      ? `application_id.eq.${appRow.id},app_id.eq.${safeAppId}`
      : `application_id.eq.${appRow.id}`;
    const { data: wlRows, error: wlErr } = await service
      .from("agent_ip_whitelists")
      .select("ip,status")
      .or(wlFilter);

    if (wlErr) {
      return {
        ok: false,
        response: NextResponse.json({ code: 503, message: "Merchant IP whitelist verification unavailable" }, { status: 503 }),
      };
    }

    const activeIps = ((wlRows ?? []) as Array<{ ip?: string; status?: string }>)
      .filter((r) => !r.status || r.status === "active")
      .map((r) => String(r.ip ?? "").trim())
      .filter(Boolean);

    if (activeIps.length > 0 && !ipMatchesWhitelist(extractClientIp(request), activeIps)) {
      return {
        ok: false,
        response: NextResponse.json({ code: 403, message: "Request IP is not in merchant whitelist" }, { status: 403 }),
      };
    }

    // Enforce account & risk status
    const { data: profile } = await service
      .from("profiles")
      .select("account_status,risk_status")
      .eq("id", appRow.user_id)
      .maybeSingle();

    const accountStatus = String(profile?.account_status ?? "active").toLowerCase();
    const riskStatus = String(profile?.risk_status ?? "normal").toLowerCase();
    if (accountStatus !== "active" || riskStatus === "blocked") {
      return {
        ok: false,
        response: NextResponse.json({ code: 403, message: "Merchant account is restricted or suspended" }, { status: 403 }),
      };
    }

    return {
      ok: true,
      userId: String(appRow.user_id),
      email: typeof appRow.email === "string" ? appRow.email : null,
      appId: String(appRow.app_id),
      authMode: "merchant_bearer",
      reader: service,
    };
  }

  if (requireMerchantCredentials) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          code: 401,
          message: "Unauthorized. Approved merchant credentials (Authorization Bearer secret and X-Merchant-Id) are required.",
        },
        { status: 401 }
      ),
    };
  }

  // Path B: Authenticated logged-in browser session fallback (non-guest, active, unblocked)
  const supabase = getSupabaseServerClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      response: NextResponse.json(
        { code: 401, message: "Unauthorized. Please provide a valid Bearer token or login session." },
        { status: 401 }
      ),
    };
  }

  if (isGuestAuthUser(user)) {
    return {
      ok: false,
      response: NextResponse.json({ code: 403, message: "Guest sessions are not allowed on v1 API" }, { status: 403 }),
    };
  }

  const service = getSupabaseServiceRoleClient();
  const profileReader = service ?? supabase;
  const { data: profile } = await profileReader
    .from("profiles")
    .select("account_status,risk_status")
    .eq("id", user.id)
    .maybeSingle();

  const accountStatus = String(profile?.account_status ?? "active").toLowerCase();
  const riskStatus = String(profile?.risk_status ?? "normal").toLowerCase();
  if (accountStatus !== "active" || riskStatus === "blocked") {
    return {
      ok: false,
      response: NextResponse.json({ code: 403, message: "Account is restricted or suspended" }, { status: 403 }),
    };
  }

  return {
    ok: true,
    userId: user.id,
    email: user.email ?? null,
    appId: null,
    authMode: "session",
    reader: (service ?? supabase) as NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>>,
  };
}
