import { NextResponse } from "next/server";

import {
  lookupAuthUserByEmail,
  verifyAndConsumeAuthEmailOtp,
} from "@/lib/auth/auth-email-otp-service";
import { validateRegistrationEmailServer } from "@/lib/auth/disposable-email-server";
import {
  getSafeAuthErrorMessage,
  isEmailFormatValid,
  validateAuthPassword,
} from "@/lib/auth/password-policy";
import {
  checkRateLimit,
  getClientIp,
  getRequestSourceKey,
  readBoundedJsonBody,
} from "@/lib/security/rate-limit";
import { claimGuestOrdersForVerifiedEmail } from "@/lib/orders/claim-guest-orders";
import { checkAndAlertSameIpRegistrationBurstBestEffort } from "@/lib/risk/precision-fraud-alerts";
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
    const ipLimit = checkRateLimit("auth_resend", `reg_complete:ip:${getRequestSourceKey(request)}`);
    if (!ipLimit.allowed) return ipLimit.response!;

    const parsed = await readBoundedJsonBody<{
      email?: unknown;
      code?: unknown;
      password?: unknown;
      inviteCode?: unknown;
    }>(request, 8 * 1024);
    if (!parsed.ok) return parsed.response;

    const email = String(parsed.data?.email ?? "").trim().toLowerCase();
    const code = String(parsed.data?.code ?? "").trim();
    const password = String(parsed.data?.password ?? "");
    const rawInviteCode = String(parsed.data?.inviteCode ?? "")
      .trim()
      .toUpperCase()
      .slice(0, 32);
    // Restrict inviteCode charset to strict alphanumeric + hyphen/underscore (prevents ilike %/_ wildcard injection).
    const normalizedInviteCode = /^[A-Z0-9_-]{2,32}$/.test(rawInviteCode) ? rawInviteCode : "";

    // Validate email, disposable policy, password policy (8-72 bytes), and OTP format BEFORE consuming OTP.
    if (!email || email.length > 254 || !isEmailFormatValid(email)) {
      return noStoreJson({ error: "请输入正确的邮箱地址。", code: "INVALID_EMAIL" }, 400);
    }

    const emailPolicy = await validateRegistrationEmailServer(email);
    if (!emailPolicy.allowed) {
      return noStoreJson({ error: emailPolicy.message, code: emailPolicy.code }, 400);
    }

    const passwordError = validateAuthPassword(password);
    if (passwordError) {
      return noStoreJson({ error: passwordError, code: "INVALID_PASSWORD" }, 400);
    }

    if (!/^\d{6}$/.test(code)) {
      return noStoreJson({ error: "请输入邮箱收到的 6 位数字验证码。", code: "OTP_INVALID" }, 400);
    }

    const service = getSupabaseServiceRoleClient();
    if (!service) {
      return noStoreJson({ error: "注册服务暂不可用，请稍后重试。", code: "AUTH_SERVICE_UNAVAILABLE" }, 503);
    }

    // Check duplicate email before burning OTP.
    const existing = await lookupAuthUserByEmail(email, service);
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

    // Verify & atomically consume OTP only after all preconditions pass.
    const otpResult = await verifyAndConsumeAuthEmailOtp({
      purpose: "register",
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

    // Create confirmed formal member account in one atomic Admin API step.
    // Stamp immutable app_metadata.signup_source so the Before User Created Auth Hook
    // can reliably distinguish server-verified signups from direct anon /auth/v1/signup calls.
    const { data: created, error: createError } = await service.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: {
        signup_source: "server_verified",
      },
      user_metadata: {
        ...(normalizedInviteCode ? { invite_code: normalizedInviteCode } : {}),
      },
    });

    if (createError || !created?.user) {
      const safeMessage = getSafeAuthErrorMessage(
        createError,
        "账号创建失败，请稍后重试或直接尝试登录。",
      );
      const isAlreadyRegistered = /already registered|already exists/i.test(createError?.message ?? "");
      return noStoreJson(
        {
          error: safeMessage,
          code: isAlreadyRegistered ? "EMAIL_ALREADY_REGISTERED" : "USER_CREATE_FAILED",
        },
        isAlreadyRegistered ? 409 : 400,
      );
    }

    const userId = created.user.id;
    const rawIp = getClientIp(request);
    const clientIp = rawIp && rawIp !== "unknown" ? rawIp.slice(0, 64) : null;

    // Best-effort profile IP recording (trigger handle_new_user creates profile and attempts invite bind).
    if (clientIp) {
      await service
        .from("profiles")
        .update({ registration_ip: clientIp, last_login_ip: clientIp })
        .eq("id", userId)
        .then(() => undefined, () => undefined);
      void checkAndAlertSameIpRegistrationBurstBestEffort(service, {
        userId,
        email,
        clientIp,
      }).catch(() => undefined);
    }

    // Atomically merge same-email zero-balance guest accounts with paid orders
    // into this newly created OTP-verified formal account (authoritative email_confirmed_at only).
    const { claimedCount: claimedGuestOrders } = created.user.email_confirmed_at
      ? await claimGuestOrdersForVerifiedEmail(service, {
          userId,
          email,
          emailConfirmedAt: created.user.email_confirmed_at,
        })
      : { claimedCount: 0 };

    // Check invite binding result if user provided an invite code; invalid invite code is NON-FATAL.
    let inviteBound = false;
    let inviteWarning: string | null = null;
    if (normalizedInviteCode) {
      try {
        const { data: profileRow } = await service
          .from("profiles")
          .select("referred_by")
          .eq("id", userId)
          .maybeSingle();

        if (profileRow?.referred_by) {
          inviteBound = true;
        } else {
          // Escape SQL LIKE metacharacters before ilike lookup (defense in depth alongside strict charset filter).
          const escapedInviteCode = normalizedInviteCode.replace(/[\\%_]/g, "\\$&");
          const { data: inviter } = await service
            .from("profiles")
            .select("id")
            .ilike("invite_code", escapedInviteCode)
            .neq("id", userId)
            .maybeSingle();

          if (inviter?.id) {
            const { error: bindUpdateErr } = await service
              .from("profiles")
              .update({ referred_by: inviter.id })
              .eq("id", userId)
              .is("referred_by", null);

            if (!bindUpdateErr) {
              await service
                .from("referrals")
                .upsert(
                  {
                    referrer_id: inviter.id,
                    referred_user_id: userId,
                    referral_code: normalizedInviteCode,
                  },
                  { onConflict: "referred_user_id", ignoreDuplicates: true },
                )
                .then(() => undefined, () => undefined);
              inviteBound = true;
            }
          }

          if (!inviteBound) {
            inviteWarning = "邀请码无效或未匹配到邀请人，账号已成功注册。";
          }
        }
      } catch {
        inviteWarning = "邀请码暂未完成绑定，但账号已成功注册，不影响正常使用。";
      }
    }

    return noStoreJson({
      ok: true,
      userId,
      email,
      inviteBound,
      inviteWarning,
      claimedGuestOrders,
      message: "邮箱已验证，账号注册成功。",
    });
  } catch (err) {
    console.error("[AuthRegisterComplete] error:", err instanceof Error ? err.message : String(err));
    return noStoreJson({ error: "注册服务暂时不可用，请稍后重试。", code: "REGISTER_COMPLETE_ERROR" }, 500);
  }
}
