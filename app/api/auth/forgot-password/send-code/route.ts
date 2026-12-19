import { NextResponse } from "next/server";

import { isSyntheticGuestEmail } from "@/lib/admin/guest-email";
import {
  AUTH_OTP_COOLDOWN_SECONDS,
  AUTH_OTP_TTL_SECONDS,
  issueAuthEmailOtp,
  lookupAuthUserByEmail,
} from "@/lib/auth/auth-email-otp-service";
import { isEmailFormatValid } from "@/lib/auth/password-policy";
import {
  checkRateLimit,
  getClientIp,
  getRequestSourceKey,
  readBoundedJsonBody,
} from "@/lib/security/rate-limit";
import { isTurnstileConfigured, verifyTurnstileToken } from "@/lib/security/turnstile";
import { checkSilentBotGuard } from "@/lib/security/cf-bot-guard";

export const dynamic = "force-dynamic";

const GENERIC_SENT_MESSAGE = "如果该邮箱已注册，6 位重置验证码已发送至您的邮箱，请注意查收。";

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  try {
    const botBlocked = checkSilentBotGuard(request, "auth.forgot_password_send_code");
    if (botBlocked) return botBlocked;

    const ipLimit = checkRateLimit("auth_resend", `forgot_pw_send:ip:${getRequestSourceKey(request)}`);
    if (!ipLimit.allowed) return ipLimit.response!;

    const parsed = await readBoundedJsonBody<{
      email?: unknown;
      turnstileToken?: unknown;
    }>(request, 4 * 1024);
    if (!parsed.ok) return parsed.response;

    const email = String(parsed.data?.email ?? "").trim().toLowerCase();
    const turnstileToken = typeof parsed.data?.turnstileToken === "string" ? parsed.data.turnstileToken : "";

    if (!email || email.length > 254 || !isEmailFormatValid(email)) {
      return noStoreJson({ error: "请输入正确的邮箱地址。", code: "INVALID_EMAIL" }, 400);
    }

    const clientIp = getClientIp(request);

    // Strictly require a fresh one-time Turnstile token whenever Turnstile is configured.
    if (isTurnstileConfigured()) {
      const turnstileResult = await verifyTurnstileToken(turnstileToken, clientIp, {
        requireWhenSecretPresent: true,
        missingTokenMessage: "请先完成安全验证后再获取验证码",
      });
      if (!turnstileResult.ok) {
        const status =
          turnstileResult.code === "TURNSTILE_UPSTREAM_ERROR" || turnstileResult.code === "TURNSTILE_TIMEOUT"
            ? 503
            : 400;
        return noStoreJson({ error: turnstileResult.message, code: turnstileResult.code }, status);
      }
    }

    if (isSyntheticGuestEmail(email)) {
      return noStoreJson({
        ok: true,
        message: GENERIC_SENT_MESSAGE,
        cooldownSeconds: AUTH_OTP_COOLDOWN_SECONDS,
        expiresInSeconds: AUTH_OTP_TTL_SECONDS,
      });
    }

    const lookup = await lookupAuthUserByEmail(email);
    if (!lookup.ok) {
      return noStoreJson({ error: lookup.message, code: lookup.code }, 503);
    }

    // Anti-enumeration: return the same generic success payload for non-existent, guest, or banned emails without sending email.
    const isBanned = Boolean(lookup.bannedUntil && Date.parse(lookup.bannedUntil) > Date.now());
    if (!lookup.found || !lookup.userId || lookup.isGuest || isBanned) {
      return noStoreJson({
        ok: true,
        message: GENERIC_SENT_MESSAGE,
        cooldownSeconds: AUTH_OTP_COOLDOWN_SECONDS,
        expiresInSeconds: AUTH_OTP_TTL_SECONDS,
      });
    }

    const issueResult = await issueAuthEmailOtp({
      purpose: "forgot_password",
      email,
      userId: lookup.userId,
      clientIp,
    });

    if (!issueResult.ok) {
      return noStoreJson(
        {
          error: issueResult.message,
          code: issueResult.code,
          waitSeconds: issueResult.waitSeconds,
        },
        issueResult.status,
      );
    }

    return noStoreJson({
      ok: true,
      message: GENERIC_SENT_MESSAGE,
      cooldownSeconds: issueResult.cooldownSeconds,
      expiresInSeconds: issueResult.expiresInSeconds,
    });
  } catch (err) {
    console.error("[AuthForgotPasswordSendCode] error:", err instanceof Error ? err.message : String(err));
    return noStoreJson({ error: "发送验证码失败，请稍后重试。", code: "FORGOT_PASSWORD_SEND_ERROR" }, 500);
  }
}
