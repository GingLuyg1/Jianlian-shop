import "server-only";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextResponse } from "next/server";

const COOKIE_NAME = "jl_turnstile_pass";
const PASS_TTL_SECONDS = 10 * 60;
const DEV_EPHEMERAL_SECRET = process.env.NODE_ENV === "production" ? "" : randomBytes(32).toString("hex");

function getPassSecret(): string | null {
  const secret =
    process.env.APP_SESSION_SIGNING_SECRET ||
    process.env.TURNSTILE_SECRET_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "";
  if (secret) return secret;
  return DEV_EPHEMERAL_SECRET || null;
}

function signPayload(payload: string): string | null {
  const secret = getPassSecret();
  if (!secret) return null;
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function parseCookieHeader(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    if (name === COOKIE_NAME) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function setTurnstilePassCookie(
  response: NextResponse,
  clientIp: string
): NextResponse {
  const expiresAt = Date.now() + PASS_TTL_SECONDS * 1000;
  const payload = `auth_turnstile:${clientIp || "unknown"}:${expiresAt}`;
  const sig = signPayload(payload);
  if (!sig) return response;
  response.cookies.set(COOKIE_NAME, `${expiresAt}.${sig}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: PASS_TTL_SECONDS,
  });
  return response;
}

export function hasValidTurnstilePassCookie(
  request: Request,
  clientIp: string
): boolean {
  try {
    const raw = parseCookieHeader(request.headers.get("cookie"));
    if (!raw) return false;
    const dotIdx = raw.indexOf(".");
    if (dotIdx <= 0) return false;
    const expiresAt = Number(raw.slice(0, dotIdx));
    const sig = raw.slice(dotIdx + 1);
    if (!Number.isFinite(expiresAt) || expiresAt < Date.now() || !sig) return false;

    const payload = `auth_turnstile:${clientIp || "unknown"}:${expiresAt}`;
    const expected = signPayload(payload);
    if (!expected) return false;
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
