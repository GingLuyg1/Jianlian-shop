import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { processPendingAgentWebhookRetries } from "@/lib/v1/agent-webhook-service";

export const dynamic = "force-dynamic";

function isAuthorizedInternalRequest(request: NextRequest): boolean {
  const configured = (
    process.env.INTERNAL_JOB_SECRET ||
    process.env.CRON_SECRET ||
    ""
  ).trim();
  if (!configured) return false;

  const authHeader = (request.headers.get("authorization") ?? "").trim();
  const token = authHeader.replace(/^Bearer\s+/i, "").trim() || (request.headers.get("x-internal-secret") ?? "").trim();
  if (!token) return false;

  const a = Buffer.from(token, "utf8");
  const b = Buffer.from(configured, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  if (!isAuthorizedInternalRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  }

  const result = await processPendingAgentWebhookRetries(service, 30);
  return NextResponse.json(
    { ok: true, ...result },
    { headers: { "Cache-Control": "no-store" } }
  );
}
