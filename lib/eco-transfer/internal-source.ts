import "server-only";

import { NextResponse } from "next/server";

const LOOPBACK_IPS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1", "localhost"]);

function normalizeIpToken(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return "";
  // Strip optional IPv6 brackets and :port suffix
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end > 1 ? trimmed.slice(1, end) : trimmed;
  }
  // IPv4 with port (e.g. 127.0.0.1:54321)
  if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(trimmed)) {
    return trimmed.slice(0, trimmed.lastIndexOf(":"));
  }
  return trimmed;
}

function getAllowedInternalIps(): Set<string> {
  const allowed = new Set<string>(LOOPBACK_IPS);
  const extra = String(process.env.XILU_ECO_INTERNAL_ALLOWED_IPS ?? "").trim();
  if (extra) {
    for (const part of extra.split(",")) {
      const normalized = normalizeIpToken(part);
      if (normalized) allowed.add(normalized);
    }
  }
  return allowed;
}

/**
 * Source boundary check for Hub -> Jianlian internal callbacks (/api/internal/eco-transfer/{finalize,refund}).
 * Hub reaches Jianlian over loopback (127.0.0.1:3001), never through Cloudflare or public reverse proxies.
 * Rejects any request carrying Cloudflare edge headers or non-loopback forwarded IPs.
 */
export function assertEcoInternalCallbackSource(request: Request):
  | { ok: true; sourceIdentity: string }
  | { ok: false; response: NextResponse } {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  const cfRay = request.headers.get("cf-ray")?.trim();
  if (cfIp || cfRay) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, code: "ECO_INTERNAL_SOURCE_FORBIDDEN" },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      ),
    };
  }

  const allowedIps = getAllowedInternalIps();
  const xff = request.headers.get("x-forwarded-for")?.trim();
  if (xff) {
    const hops = xff
      .split(",")
      .map((item) => normalizeIpToken(item))
      .filter(Boolean);
    if (hops.length === 0 || hops.some((ip) => !allowedIps.has(ip))) {
      return {
        ok: false,
        response: NextResponse.json(
          { ok: false, code: "ECO_INTERNAL_SOURCE_FORBIDDEN" },
          { status: 403, headers: { "Cache-Control": "no-store" } },
        ),
      };
    }
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp && !allowedIps.has(normalizeIpToken(realIp))) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, code: "ECO_INTERNAL_SOURCE_FORBIDDEN" },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      ),
    };
  }

  const caller = request.headers.get("x-eco-caller")?.trim() || "unknown";
  const keyId = request.headers.get("x-eco-key-id")?.trim() || "unknown";
  return {
    ok: true,
    sourceIdentity: `${caller}:${keyId}`,
  };
}
