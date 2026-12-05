import { NextResponse } from "next/server";

import { validateRegistrationEmailServer } from "@/lib/auth/disposable-email-server";
import { isEmailFormatValid } from "@/lib/auth/password-policy";
import { checkRateLimit, checkRequestSize, getRequestSourceKey } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  const response = NextResponse.json(body, { status });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

/**
 * Validates registration email eligibility (format + disposable/temporary domain blocklist).
 * Deliberately does NOT reveal whether an email is already registered (no account enumeration).
 */
export async function POST(request: Request) {
  const sizeError = checkRequestSize(request, 4 * 1024);
  if (sizeError) return sizeError;

  const rate = checkRateLimit("order_lookup", `auth_check_email:${getRequestSourceKey(request)}`);
  if (!rate.allowed) return rate.response!;

  const body = (await request.json().catch(() => null)) as { email?: unknown } | null;
  const normalizedEmail = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";

  if (!normalizedEmail || normalizedEmail.length > 254 || !isEmailFormatValid(normalizedEmail)) {
    return json({ allowed: false, code: "INVALID_EMAIL", error: "请输入正确的邮箱地址。" }, 400);
  }

  const verdict = await validateRegistrationEmailServer(normalizedEmail);
  if (!verdict.allowed) {
    return json(
      {
        allowed: false,
        code: verdict.code,
        error: verdict.message,
      },
      400
    );
  }

  return json({ allowed: true });
}
