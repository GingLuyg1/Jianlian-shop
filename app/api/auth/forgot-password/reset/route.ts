import { NextResponse } from "next/server";

import { isSyntheticGuestEmail } from "@/lib/admin/guest-email";
import {
  lookupAuthUserByEmail,
  revokeAuthUserSessions,
  verifyAndConsumeAuthEmailOtp,
} from "@/lib/auth/auth-email-otp-service";
import {
  getSafeAuthErrorMessage,
  isEmailFormatValid,
  validateAuthPassword,
} from "@/lib/auth/password-policy";
import {
  checkRateLimit,
  getRequestSourceKey,
  readBoundedJsonBody,
} from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  try {
    const ipLimit = checkRateLimit("auth_resend", `forgot_pw_reset:ip:${getRequestSourceKey(request)}`);
    if (!ipLimit.allowed) return ipLimit.response!;

    const parsed = await readBoundedJsonBody<{
      email?: unknown;
      code?: unknown;
      newPassword?: unknown;
      confirmPassword?: unknown;
    }>(request, 8 * 1024);
    if (!parsed.ok) return parsed.response;

    const email = String(parsed.data?.email ?? "").trim().toLowerCase();
    const code = String(parsed.data?.code ?? "").trim();
    const newPassword = String(parsed.data?.newPassword ?? "");
    const confirmPassword =
      typeof parsed.data?.confirmPassword === "string" ? parsed.data.confirmPassword : undefined;

    if (!email || email.length > 254 || !isEmailFormatValid(email) || isSyntheticGuestEmail(email)) {
      return noStoreJson({ error: "请输入有效的注册邮箱地址。", code: "INVALID_EMAIL" }, 400);
    }

    // Validate new password (8-72 bytes) BEFORE verifying/consuming OTP so typos never burn the code.
    const passwordError = validateAuthPassword(newPassword);
    if (passwordError) {
      return noStoreJson({ error: passwordError, code: "INVALID_PASSWORD" }, 400);
    }

    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      return noStoreJson({ error: "两次输入的新密码不一致。", code: "PASSWORD_MISMATCH" }, 400);
    }

    if (!/^\d{6}$/.test(code)) {
      return noStoreJson({ error: "请输入收到的 6 位数字验证码。", code: "OTP_INVALID" }, 400);
    }

    const service = getSupabaseServiceRoleClient();
    if (!service) {
      return noStoreJson({ error: "服务暂不可用，请稍后重试。", code: "AUTH_SERVICE_UNAVAILABLE" }, 503);
    }

    const lookup = await lookupAuthUserByEmail(email, service);
    if (!lookup.ok) {
      return noStoreJson({ error: lookup.message, code: lookup.code }, 503);
    }

    // Never allow password resets on guest accounts or non-existent accounts.
    if (!lookup.found || !lookup.userId || lookup.isGuest) {
      return noStoreJson({ error: "验证码无效或已过期，请重新获取。", code: "OTP_INVALID" }, 400);
    }

    if (lookup.bannedUntil && Date.parse(lookup.bannedUntil) > Date.now()) {
      return noStoreJson({ error: "账户当前受限，请联系客服处理。", code: "ACCOUNT_BANNED" }, 403);
    }

    const otpResult = await verifyAndConsumeAuthEmailOtp({
      purpose: "forgot_password",
      email,
      code,
      service,
    });
    if (!otpResult.valid) {
      return noStoreJson(
        {
          error: otpResult.message,
          code: otpResult.code,
          remainingAttempts: otpResult.remainingAttempts,
        },
        400,
      );
    }

    const { error: updateError } = await service.auth.admin.updateUserById(lookup.userId, {
      password: newPassword,
    });

    if (updateError) {
      console.error("[AuthForgotPasswordReset] admin updateUserById failed:", updateError.message);
      return noStoreJson(
        {
          error: getSafeAuthErrorMessage(updateError, "密码修改失败，请检查密码要求后重试。"),
          code: "PASSWORD_UPDATE_FAILED",
        },
        400,
      );
    }

    // Globally revoke all existing sessions and refresh tokens for the user.
    await revokeAuthUserSessions(lookup.userId, service);

    return noStoreJson({
      ok: true,
      message: "密码已成功重置，请使用新密码登录。",
    });
  } catch (err) {
    console.error("[AuthForgotPasswordReset] error:", err instanceof Error ? err.message : String(err));
    return noStoreJson({ error: "重置密码异常，请稍后重试。", code: "FORGOT_PASSWORD_RESET_ERROR" }, 500);
  }
}
