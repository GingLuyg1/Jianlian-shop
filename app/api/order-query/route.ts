import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

import { lookupGuestOrder, lookupGuestOrdersByEmail } from "@/lib/orders/order-query-service";
import { loadVerifiedTokenDeliveries } from "@/lib/orders/order-token-delivery";
import { generateAndSendEmailCode, verifyEmailCode } from "@/lib/security/email-code-service";
import { checkRateLimit, checkRequestSize, getBusinessRateLimitKey, getClientIp, getRequestSourceKey } from "@/lib/security/rate-limit";
import { getTurnstileSiteKey, isTurnstileConfigured, verifyTurnstileToken } from "@/lib/security/turnstile";

export const dynamic = "force-dynamic";

const GENERIC_ERROR = "订单信息或验证信息不正确";
const SIMPLE_EMAIL_REGEX = /^[^\s@%\\]+@[^\s@%\\]+\.[^\s@%\\]+$/;
const TURNSTILE_PASS_TTL_MS = 10 * 60 * 1000;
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

function createTurnstilePass(clientIp: string): string | null {
  const secret = getPassSecret();
  if (!secret) return null;
  const expiresAt = Date.now() + TURNSTILE_PASS_TTL_MS;
  const payload = `order_query:${clientIp || "unknown"}:${expiresAt}`;
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${expiresAt}.${sig}`;
}

function verifyTurnstilePass(pass: string | undefined, clientIp: string): boolean {
  const secret = getPassSecret();
  if (!secret) return false;
  const raw = String(pass ?? "").trim();
  const dotIdx = raw.indexOf(".");
  if (dotIdx <= 0) return false;
  const expiresAt = Number(raw.slice(0, dotIdx));
  const sig = raw.slice(dotIdx + 1);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now() || !sig) return false;
  const payload = `order_query:${clientIp || "unknown"}:${expiresAt}`;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function getErrorMessage(error: unknown, fallback = "订单查询失败，请稍后重试") {
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}

export async function GET() {
  return NextResponse.json({
    turnstileEnabled: isTurnstileConfigured(),
    turnstileSiteKey: getTurnstileSiteKey(),
    emailOtpRequired: true,
  });
}

export async function POST(request: Request) {
  const sizeError = checkRequestSize(request, 8 * 1024);
  if (sizeError) return sizeError;

  const sourceKey = getRequestSourceKey(request);
  const sourceLimit = checkRateLimit("order_lookup", sourceKey);
  if (!sourceLimit.allowed) return sourceLimit.response!;

  try {
    const body = (await request.json().catch(() => null)) as {
      mode?: string;
      email?: string;
      turnstileToken?: string;
      turnstilePass?: string;
      verificationCode?: string;
      orderNo?: string;
      queryToken?: string;
    } | null;

    const mode = String(body?.mode ?? "").trim().toLowerCase();
    const email = String(body?.email ?? "").trim().toLowerCase();
    const verificationCode = String(body?.verificationCode ?? "").trim();
    const orderNo = String(body?.orderNo ?? "").trim();
    const queryToken = String(body?.queryToken ?? "").trim();
    const clientIp = getClientIp(request);

    // Step 1: Verify Cloudflare Turnstile and return short-lived IP-bound pass
    if (mode === "verify_turnstile") {
      const turnstileResult = await verifyTurnstileToken(body?.turnstileToken, getClientIp(request));
      if (!turnstileResult.ok) {
        return NextResponse.json(
          { ok: false, error: turnstileResult.message, code: turnstileResult.code },
          { status: turnstileResult.code === "TURNSTILE_UPSTREAM_ERROR" || turnstileResult.code === "TURNSTILE_TIMEOUT" ? 503 : 400 }
        );
      }

      return NextResponse.json({
        ok: true,
        skipped: Boolean(turnstileResult.skipped),
        turnstilePass: createTurnstilePass(clientIp),
      });
    }

    // Step 2: Send 6-digit email verification code (requires valid Turnstile pass/token when CF is configured)
    if (mode === "email_send_code") {
      if (!email || email.length > 254 || !SIMPLE_EMAIL_REGEX.test(email)) {
        return NextResponse.json({ error: "请输入有效的下单邮箱地址" }, { status: 400 });
      }

      const emailSendLimit = checkRateLimit("auth_resend", getBusinessRateLimitKey("guest_email_otp", email, "order_query_otp"));
      if (!emailSendLimit.allowed) {
        return NextResponse.json({ error: "验证码发送过于频繁，请稍后再试" }, { status: 429 });
      }

      if (isTurnstileConfigured()) {
        const hasValidPass = verifyTurnstilePass(body?.turnstilePass, clientIp);
        if (!hasValidPass) {
          const turnstileResult = await verifyTurnstileToken(body?.turnstileToken, clientIp);
          if (!turnstileResult.ok) {
            return NextResponse.json(
              { error: "请先完成 Cloudflare 安全验证后再获取邮箱验证码", code: turnstileResult.code },
              { status: 400 }
            );
          }
        }
      }

      const sendResult = await generateAndSendEmailCode(email, "order_query");
      if (!sendResult.ok) {
        return NextResponse.json(
          { error: sendResult.message || "发送邮箱验证码失败", waitSeconds: sendResult.waitSeconds },
          { status: sendResult.waitSeconds ? 429 : 500 }
        );
      }

      return NextResponse.json({
        ok: true,
        message: sendResult.message || "验证码已发送至邮箱，请查收",
      });
    }

    // Step 3: Query guest orders by email (requires verified 6-digit email OTP)
    if (mode === "email" || (email && !orderNo && !queryToken)) {
      if (!email || email.length > 254 || !SIMPLE_EMAIL_REGEX.test(email)) {
        return NextResponse.json({ error: "请输入有效的下单邮箱地址" }, { status: 400 });
      }

      const emailLimit = checkRateLimit("order_lookup", getBusinessRateLimitKey("guest_email", email, "order_lookup"));
      if (!emailLimit.allowed) return emailLimit.response!;

      if (!/^\d{6}$/.test(verificationCode)) {
        return NextResponse.json(
          { error: "请输入邮箱收到的 6 位数字验证码后再查询", code: "EMAIL_OTP_REQUIRED" },
          { status: 400 }
        );
      }

      const otpCheck = verifyEmailCode(email, "order_query", verificationCode);
      if (!otpCheck.valid) {
        return NextResponse.json(
          { error: otpCheck.message || "邮箱验证码无效或已过期，请重新获取", code: "EMAIL_OTP_INVALID" },
          { status: 400 }
        );
      }

      const result = await lookupGuestOrdersByEmail(email);
      if (!result.ok) {
        if (result.reason === "unavailable") {
          return NextResponse.json({ error: "订单查询暂时不可用，请稍后重试" }, { status: 503 });
        }
        return NextResponse.json({ error: "请输入有效的下单邮箱地址" }, { status: 400 });
      }

      return NextResponse.json({
        orders: result.orders,
        turnstileRequired: isTurnstileConfigured(),
      });
    }

    if (orderNo) {
      const orderLimit = checkRateLimit("order_lookup", getBusinessRateLimitKey("guest", orderNo, "order_lookup"));
      if (!orderLimit.allowed) return orderLimit.response!;
    }

    if (!orderNo || !queryToken) {
      return NextResponse.json({ error: GENERIC_ERROR }, { status: 400 });
    }

    const result = await lookupGuestOrder(orderNo, queryToken);
    if (!result.ok) {
      return NextResponse.json({ error: GENERIC_ERROR }, { status: 404 });
    }

    const deliveries =
      (result.order.paymentStatus === "paid" || result.order.paymentStatus === "partially_refunded") &&
      result.order.status !== "refunded"
        ? await loadVerifiedTokenDeliveries(result.order.orderNo).catch(() => [])
        : [];

    return NextResponse.json({
      order: {
        ...result.order,
        deliveries,
      },
    });
  } catch (error) {
    console.error("[OrderQuery] lookup failed", getErrorMessage(error));
    return NextResponse.json({ error: "订单查询暂时不可用，请稍后重试" }, { status: 500 });
  }
}
