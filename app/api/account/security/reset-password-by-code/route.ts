import { NextResponse } from "next/server";
import { revokeAuthUserSessions } from "@/lib/auth/auth-email-otp-service";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { getSafeAuthErrorMessage, validateAuthPassword } from "@/lib/auth/password-policy";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import {
  checkRateLimit,
  checkRequestSize,
  getRequestSourceKey,
  getUserRateLimitKey,
} from "@/lib/security/rate-limit";
import { verifyEmailCode } from "@/lib/security/email-code-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const sizeError = checkRequestSize(request, 8 * 1024);
    if (sizeError) return sizeError;

    const ipLimit = checkRateLimit("auth_resend", `reset_pw:${getRequestSourceKey(request)}`);
    if (!ipLimit.allowed) return ipLimit.response!;

    const supabase = await getSupabaseServerClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user || !user.email) {
      return NextResponse.json({ error: "登录已失效，请重新登录" }, { status: 401 });
    }

    if (isGuestAuthUser(user)) {
      return NextResponse.json({ error: "游客账号不支持修改密码，请先注册正式账号" }, { status: 403 });
    }

    const userLimit = checkRateLimit("auth_resend", getUserRateLimitKey(user.id, "reset_pw"));
    if (!userLimit.allowed) return userLimit.response!;

    const body = await request.json().catch(() => ({}));
    const code = String(body.code || "").trim();
    const newPassword = String(body.newPassword || "");
    const confirmPassword = String(body.confirmPassword || "");

    if (!code) {
      return NextResponse.json({ error: "请输入收到的邮箱验证码" }, { status: 400 });
    }

    // Validate password (8-72 bytes) and service availability BEFORE consuming OTP.
    const passError = validateAuthPassword(newPassword);
    if (passError) {
      return NextResponse.json({ error: passError }, { status: 400 });
    }

    if (newPassword !== confirmPassword) {
      return NextResponse.json({ error: "两次输入的新密码不一致" }, { status: 400 });
    }

    const service = getSupabaseServiceRoleClient();
    if (!service) {
      return NextResponse.json({ error: "服务暂不可用，请稍后重试" }, { status: 500 });
    }

    // Verify & atomically consume email verification code after all preconditions pass.
    const verifyResult = await verifyEmailCode(user.email, "password_reset", code);
    if (!verifyResult.valid) {
      return NextResponse.json({ error: verifyResult.message }, { status: 400 });
    }

    const { error: updateError } = await service.auth.admin.updateUserById(user.id, {
      password: newPassword,
    });

    if (updateError) {
      console.error("[AccountSecurityResetPassword] admin update password error:", updateError.message);
      return NextResponse.json(
        { error: getSafeAuthErrorMessage(updateError, "密码修改失败，请检查密码强度后重试") },
        { status: 400 }
      );
    }

    // Globally revoke existing sessions & refresh tokens after password reset.
    // Also call auth.signOut({ scope: "global" }) as a hosted-Supabase fallback when auth_revoke_user_sessions lacks auth schema delete privilege.
    await revokeAuthUserSessions(user.id, service);
    await supabase.auth.signOut({ scope: "global" }).catch(() => undefined);

    return NextResponse.json(
      {
        ok: true,
        message: "密码已成功修改，请使用新密码重新登录",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    console.error("[AccountSecurityResetPassword] error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ error: "重置密码异常，请稍后重试" }, { status: 500 });
  }
}
