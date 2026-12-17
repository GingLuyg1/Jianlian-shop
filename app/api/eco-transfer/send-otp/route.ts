import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { ECO_ERROR_CODES } from "@/lib/eco-transfer/protocol.mjs";
import { handleEcoTransferSendOtp } from "@/lib/eco-transfer/service";
import {
  checkRateLimit,
  checkRequestSize,
  getClientIp,
  getRequestSourceKey,
  getUserRateLimitKey,
} from "@/lib/security/rate-limit";
import { isTurnstileConfigured, verifyTurnstileToken } from "@/lib/security/turnstile";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { assertUserBusinessAllowed, isAccountRestrictionError } from "@/lib/users/account-guard";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!hasSupabaseServerConfig()) {
    return NextResponse.json({ error: "Supabase 环境变量未配置" }, { status: 503 });
  }

  const sizeError = checkRequestSize(request, 8 * 1024);
  if (sizeError) return sizeError;

  const ipLimit = checkRateLimit("auth_resend", `eco_otp:${getRequestSourceKey(request)}`);
  if (!ipLimit.allowed) return ipLimit.response!;

  const supabase = getSupabaseServerClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "请先登录正式账号", code: "AUTH_REQUIRED" }, { status: 401 });
  }

  if (isGuestAuthUser(user)) {
    return NextResponse.json(
      { error: "游客账号不支持跨站余额划转", code: ECO_ERROR_CODES.EMAIL_NOT_VERIFIED },
      { status: 403 },
    );
  }

  try {
    await assertUserBusinessAllowed(supabase, user.id, "create_payment");
  } catch (guardError) {
    if (isAccountRestrictionError(guardError)) {
      return NextResponse.json(
        { error: guardError.message, code: guardError.code },
        { status: guardError.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { error: "账户风控状态校验失败，请稍后重试", code: "ACCOUNT_CHECK_FAILED" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  const userLimit = checkRateLimit("auth_resend", getUserRateLimitKey(user.id, "eco_otp_send"));
  if (!userLimit.allowed) return userLimit.response!;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "请求体格式无效" }, { status: 400 });
  }

  // Server-side Turnstile enforcement: align strictly with /api/eco-transfer/status
  // via isTurnstileConfigured() (requires both secret & site_key) to avoid one-sided deadlock.
  if (isTurnstileConfigured()) {
    const rawTurnstileToken =
      typeof body.turnstileToken === "string"
        ? body.turnstileToken
        : typeof body.turnstile_token === "string"
          ? body.turnstile_token
          : "";
    const turnstileResult = await verifyTurnstileToken(rawTurnstileToken, getClientIp(request), {
      requireWhenSecretPresent: true,
      missingTokenMessage: "请先完成 Cloudflare 人机验证后再获取确认码",
    });
    if (!turnstileResult.ok) {
      const status =
        turnstileResult.code === "TURNSTILE_UPSTREAM_ERROR" || turnstileResult.code === "TURNSTILE_TIMEOUT"
          ? 503
          : 400;
      return NextResponse.json(
        { error: turnstileResult.message, code: turnstileResult.code },
        { status, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  const amountCentsRaw = body.amountCents ?? body.amount_cents;
  const amountCents = typeof amountCentsRaw === "number" ? amountCentsRaw : Number.NaN;

  const result = await handleEcoTransferSendOtp({
    user,
    targetSite: body.targetSite ?? body.target_site,
    fundSource: body.fundSource ?? body.fund_source,
    amountCents,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.message,
        code: result.code,
        waitSeconds: "waitSeconds" in result ? result.waitSeconds : undefined,
      },
      { status: result.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      otpId: result.otpId,
      expiresInSeconds: result.expiresInSeconds,
      cooldownSeconds: result.cooldownSeconds,
      targetAccountMasked: result.targetAccountMasked,
      message: "6 位一次性划转确认码已发送至您的绑定邮箱（5 分钟内有效）",
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
