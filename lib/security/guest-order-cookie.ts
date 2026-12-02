import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextResponse } from "next/server";

const COOKIE_NAME = "jl_guest_orders";
const MAX_STORED_ORDERS = 15;
const COOKIE_TTL_SECONDS = 48 * 60 * 60;
const DEV_EPHEMERAL_SECRET = process.env.NODE_ENV === "production" ? "" : randomBytes(32).toString("hex");

function getCookieSecret(): string | null {
  const secret =
    process.env.APP_SESSION_SIGNING_SECRET ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.TURNSTILE_SECRET_KEY ||
    "";
  if (secret) return secret;
  return DEV_EPHEMERAL_SECRET || null;
}

function signPayload(payloadB64: string): string | null {
  const secret = getCookieSecret();
  if (!secret) return null;
  return createHmac("sha256", secret).update(payloadB64).digest("base64url");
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

type GuestOrdersPayload = {
  uid: string;
  orders: string[];
  exp: number;
};

function readVerifiedGuestOrders(request: Request, userId: string): string[] {
  try {
    const raw = parseCookieHeader(request.headers.get("cookie"));
    if (!raw) return [];
    const dot = raw.indexOf(".");
    if (dot <= 0) return [];
    const payloadB64 = raw.slice(0, dot);
    const sig = raw.slice(dot + 1);
    if (!payloadB64 || !sig) return [];

    const expected = signPayload(payloadB64);
    if (!expected) return [];
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length || !timingSafeEqual(a, b)) return [];

    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as Partial<GuestOrdersPayload>;
    if (parsed.uid !== userId) return [];
    if (!Number.isFinite(parsed.exp) || Number(parsed.exp) < Date.now()) return [];
    if (!Array.isArray(parsed.orders)) return [];
    return parsed.orders
      .map((item) => String(item ?? "").trim())
      .filter((item) => item.length > 0 && item.length <= 64);
  } catch {
    return [];
  }
}

export function hasGuestOrderAccess(request: Request, userId: string, orderNo: string): boolean {
  const cleanOrderNo = String(orderNo ?? "").trim();
  if (!cleanOrderNo || !userId) return false;
  const allowed = readVerifiedGuestOrders(request, userId);
  return allowed.includes(cleanOrderNo);
}

export function appendGuestOrderCookie(
  response: NextResponse,
  request: Request,
  userId: string,
  orderNo: string
): NextResponse {
  const cleanOrderNo = String(orderNo ?? "").trim();
  if (!cleanOrderNo || !userId) return response;

  const existing = readVerifiedGuestOrders(request, userId);
  const nextOrders = [cleanOrderNo, ...existing.filter((item) => item !== cleanOrderNo)].slice(0, MAX_STORED_ORDERS);
  const payload: GuestOrdersPayload = {
    uid: userId,
    orders: nextOrders,
    exp: Date.now() + COOKIE_TTL_SECONDS * 1000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signPayload(payloadB64);
  if (!sig) return response;
  const token = `${payloadB64}.${sig}`;

  response.cookies.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: COOKIE_TTL_SECONDS,
  });

  return response;
}
