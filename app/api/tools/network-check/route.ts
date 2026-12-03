import { createHash } from "node:crypto";
import { NextResponse } from "next/server";

import { checkRateLimit } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

function extractClientIp(request: Request): string {
  const candidates = [
    request.headers.get("cf-connecting-ip"),
    request.headers.get("x-real-ip"),
    request.headers.get("x-forwarded-for")?.split(",")[0],
  ];
  for (const raw of candidates) {
    const val = String(raw ?? "").trim();
    if (val && /^[0-9a-fA-F:.]{3,64}$/.test(val)) {
      return val;
    }
  }
  return "";
}

function isPrivateIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^::ffff:/, "");
  return (
    !ip ||
    ip === "::" ||
    ip === "::1" ||
    ip.startsWith("0.") ||
    ip.startsWith("127.") ||
    ip.startsWith("10.") ||
    ip.startsWith("169.254.") ||
    ip.startsWith("192.168.") ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ||
    ip.startsWith("fc") ||
    ip.startsWith("fd") ||
    ip.startsWith("fe80:")
  );
}

type GeoEnrichment = {
  country: string | null;
  countryCode: string | null;
  region: string | null;
  city: string | null;
  isp: string | null;
  asn: string | null;
  timezone: string | null;
  isHostingOrProxy: boolean | null;
};

async function lookupGeoSafe(ip: string): Promise<GeoEnrichment | null> {
  if (!ip || isPrivateIp(ip)) return null;
  try {
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!data || data.success === false) return null;
    const connection = (data.connection ?? {}) as Record<string, unknown>;
    const tz = (data.timezone ?? {}) as Record<string, unknown>;
    const orgText = `${String(connection.isp ?? "")} ${String(connection.org ?? "")}`.toLowerCase();
    const looksDatacenter = /(amazon|aws|google|digitalocean|linode|vultr|hetzner|ovh|cloudflare|alibaba|tencent|oracle|azure|datacenter|hosting|server|vps|proxy|vpn)/i.test(
      orgText,
    );
    return {
      country: typeof data.country === "string" ? data.country : null,
      countryCode: typeof data.country_code === "string" ? data.country_code.toUpperCase() : null,
      region: typeof data.region === "string" ? data.region : null,
      city: typeof data.city === "string" ? data.city : null,
      isp: typeof connection.isp === "string" && connection.isp ? connection.isp : typeof connection.org === "string" ? connection.org : null,
      asn: connection.asn ? `AS${String(connection.asn)}` : null,
      timezone: typeof tz.id === "string" ? tz.id : null,
      isHostingOrProxy: looksDatacenter,
    };
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const ipHash = createHash("sha256").update(ip || "anonymous").digest("hex").slice(0, 16);
  const rateLimit = checkRateLimit("catalog_read", `tools_network_check:${ipHash}`);
  if (!rateLimit.allowed) return rateLimit.response!;
  const cfCountry = request.headers.get("cf-ipcountry")?.trim().toUpperCase() || null;
  const cfCity = request.headers.get("cf-ipcity")?.trim() || null;
  const cfRegion = request.headers.get("cf-region")?.trim() || null;
  const cfTimezone = request.headers.get("cf-timezone")?.trim() || null;

  const geo = await lookupGeoSafe(ip);

  return NextResponse.json(
    {
      ip: ip || "未知",
      countryCode: geo?.countryCode ?? (cfCountry && cfCountry !== "XX" ? cfCountry : null),
      country: geo?.country ?? null,
      region: geo?.region ?? cfRegion ?? null,
      city: geo?.city ?? cfCity ?? null,
      isp: geo?.isp ?? null,
      asn: geo?.asn ?? null,
      timezone: geo?.timezone ?? cfTimezone ?? null,
      isHostingOrProxy: geo?.isHostingOrProxy ?? null,
      checkedAt: new Date().toISOString(),
    },
    {
      headers: { "Cache-Control": "no-store" },
    },
  );
}
