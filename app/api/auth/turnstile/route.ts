import { NextResponse } from "next/server";

import { checkRateLimit, getClientIp, getRequestSourceKey, readBoundedJsonBody } from "@/lib/security/rate-limit";
import {
  getTurnstileSiteKey,
  isTurnstileConfigured,
  verifyTurnstileToken,
} from "@/lib/security/turnstile";
import { setTurnstilePassCookie } from "@/lib/security/turnstile-pass";

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  const response = NextResponse.json(body, { status });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

export async function GET() {
  const turnstileSiteKey = getTurnstileSiteKey();
  return json({
    turnstileEnabled: isTurnstileConfigured(),
    turnstileSiteKey,
  });
}

export async function POST(request: Request) {
  const rate = checkRateLimit("order_lookup", `auth_turnstile:${getRequestSourceKey(request)}`);
  if (!rate.allowed) return rate.response!;

  const clientIp = getClientIp(request);
  const parsed = await readBoundedJsonBody<{ token?: unknown }>(request, 4 * 1024);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;
  const token = typeof body?.token === "string" ? body.token : "";
  const result = await verifyTurnstileToken(token, clientIp);

  if (!result.ok) {
    return json(
      { ok: false, error: result.message, code: result.code },
      result.code === "TURNSTILE_UPSTREAM_ERROR" || result.code === "TURNSTILE_TIMEOUT" ? 503 : 400
    );
  }

  return setTurnstilePassCookie(json({ ok: true, skipped: Boolean(result.skipped) }), clientIp);
}
