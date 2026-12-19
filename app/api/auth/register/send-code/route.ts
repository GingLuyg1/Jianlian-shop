import { NextResponse } from "next/server";

import {
  issueAuthEmailOtp,
  lookupAuthUserByEmail,
} from "@/lib/auth/auth-email-otp-service";
import { validateRegistrationEmailServer } from "@/lib/auth/disposable-email-server";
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

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  try {
    const botBlocked = checkSilentBotGuard(request, "auth.register_send_code");
    if (botBlocked) return botBlocked;

    const ipLimit = checkRateLimit("auth_resend", `reg_send:ip:${getRequestSourceKey(request)}`);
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

    const emailPolicy = await validateRegistrationEmailServer(email);
    if (!emailPolicy.allowed) {
      return noStoreJson({ error: emailPolicy.message, code: emailPolicy.code }, 400);
    }

    const clientIp = getClientIp(request);

    // Strictly require a fresh one-time Turnstile token whenever Turnstile is configured (never pass-cookies).
    if (isTurnstileConfigured()) {
      const turnstileResult = await verifyTurnstileToken(turnstileToken, clientIp, {
        requireWhenSecretPresent: true,
        missingTokenMessage: "请先完成人机安全验证后再获取验证码",
      });
      if (!turnstileResult.ok) {
        const status =
          turnstileResult.code === "TURNSTILE_UPSTREAM_ERROR" || turnstileResult.code === "TURNSTILE_TIMEOUT"
            ? 503
            : 400;
        return noStoreJson({ error: turnstileResult.message, code: turnstileResult.code }, status);
      }
    }

    const existing = await lookupAuthUserByEmail(email);
    if (!existing.ok) {
      return noStoreJson({ error: existing.message, code: existing.code }, 503);
    }
    if (existing.found) {
      return noStoreJson(
        {
          error: "该邮箱已注册，请直接登录；如忘记密码请点击「忘记密码」重置。",
          code: "EMAIL_ALREADY_REGISTERED",
        },
        409,
      );
    }

    const issueResult = await issueAuthEmailOtp({
      purpose: "register",
      email,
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
      message: issueResult.message,
      cooldownSeconds: issueResult.cooldownSeconds,
      expiresInSeconds: issueResult.expiresInSeconds,
    });
  } catch (err) {
    console.error("[AuthRegisterSendCode] error:", err instanceof Error ? err.message : String(err));
    return noStoreJson({ error: "发送验证码失败，请稍后重试。", code: "REGISTER_SEND_CODE_ERROR" }, 500);
  }
}
