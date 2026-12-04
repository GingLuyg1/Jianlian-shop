import { createHash } from "crypto";
import { NextResponse } from "next/server";

import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { checkRateLimit, getRequestSourceKey } from "@/lib/security/rate-limit";

const SITE_BOOKMARK_EVENT_PATH = "/__event/bookmark";
const BOT_USER_AGENT_PATTERN =
  /bot|crawler|spider|crawling|slurp|bingpreview|headless|phantom|curl|wget|python-requests|httpclient|healthcheck/i;

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function getClientIp(request: Request) {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) return forwardedFor.split(",")[0]?.trim() || "";
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-real-ip") ||
    request.headers.get("x-client-ip") ||
    ""
  );
}

export async function POST(request: Request) {
  const rateLimit = checkRateLimit("catalog_read", `bm:${getRequestSourceKey(request)}`);
  if (!rateLimit.allowed) {
    return NextResponse.json({ ok: true, skipped: true, reason: "rate_limited" }, { headers: { "Cache-Control": "no-store" } });
  }

  const userAgent = request.headers.get("user-agent") ?? "";
  if (!userAgent || BOT_USER_AGENT_PATTERN.test(userAgent)) {
    return NextResponse.json({ ok: true, skipped: true, reason: "bot" }, { headers: { "Cache-Control": "no-store" } });
  }

  const body = (await request.json().catch(() => ({}))) as { visitorKey?: unknown; path?: unknown };
  const rawVisitorKey = typeof body.visitorKey === "string" ? body.visitorKey.trim() : "";
  if (!rawVisitorKey || rawVisitorKey.length > 128) {
    return NextResponse.json({ ok: false, error: "访客标识无效" }, { status: 400 });
  }

  const serviceClient = getSupabaseServiceRoleClient();
  if (!serviceClient) {
    return NextResponse.json({ ok: true, stored: false }, { status: 202, headers: { "Cache-Control": "no-store" } });
  }

  let userId: string | null = null;
  if (hasSupabaseServerConfig()) {
    const supabase = getSupabaseServerClient();
    const { data } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));
    userId = data.user?.id ?? null;
  }

  const visitorKey = `anon:${hash(rawVisitorKey).slice(0, 64)}`;

  const { data: existing } = await serviceClient
    .from("page_visit_events")
    .select("id")
    .eq("page_path", SITE_BOOKMARK_EVENT_PATH)
    .eq("visitor_key", visitorKey)
    .limit(1)
    .maybeSingle();

  if (existing?.id) {
    return NextResponse.json({ ok: true, stored: false, alreadyBookmarked: true }, { headers: { "Cache-Control": "no-store" } });
  }

  const ip = getClientIp(request);
  const { error } = await serviceClient.from("page_visit_events").insert({
    page_path: SITE_BOOKMARK_EVENT_PATH,
    referrer_path: typeof body.path === "string" ? body.path.slice(0, 120) : "/",
    visitor_key: visitorKey,
    user_id: userId,
    user_agent_hash: hash(userAgent).slice(0, 64),
    ip_hash: ip ? hash(ip).slice(0, 64) : null,
    metadata: {
      source: "frontend_bookmark",
      event_type: "site_bookmark",
      version: 1,
    },
  });

  if (error) {
    return NextResponse.json({ ok: true, stored: false }, { status: 202, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json({ ok: true, stored: true, alreadyBookmarked: false }, { headers: { "Cache-Control": "no-store" } });
}
