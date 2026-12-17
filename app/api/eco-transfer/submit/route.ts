import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { ECO_ERROR_CODES } from "@/lib/eco-transfer/protocol.mjs";
import {
  handleEcoTransferRetrySubmit,
  handleEcoTransferSubmit,
} from "@/lib/eco-transfer/service";
import {
  checkRateLimit,
  checkRequestSize,
  getRequestSourceKey,
  getUserRateLimitKey,
} from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { assertUserBusinessAllowed, isAccountRestrictionError } from "@/lib/users/account-guard";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!hasSupabaseServerConfig()) {
    return NextResponse.json({ error: "Supabase 环境变量未配置" }, { status: 503 });
  }

  const sizeError = checkRequestSize(request, 8 * 1024);
  if (sizeError) return sizeError;

  const ipLimit = checkRateLimit("order_create", `eco_submit:${getRequestSourceKey(request)}`);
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

  const userLimit = checkRateLimit("order_create", getUserRateLimitKey(user.id, "eco_submit"));
  if (!userLimit.allowed) return userLimit.response!;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "请求体格式无效" }, { status: 400 });
  }

  // Idempotent retry path for unsubmitted pending_audit transfers (hub_submitted_at IS NULL).
  if (body.action === "retry_submit") {
    const retryRes = await handleEcoTransferRetrySubmit({
      user,
      transferId: body.transferId ?? body.transfer_id,
    });
    if (!retryRes.ok) {
      return NextResponse.json(
        { error: retryRes.message, code: retryRes.code },
        { status: retryRes.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(retryRes, {
      status: retryRes.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const amountCentsRaw = body.amountCents ?? body.amount_cents;
  const amountCents = typeof amountCentsRaw === "number" ? amountCentsRaw : Number.NaN;

  const result = await handleEcoTransferSubmit({
    user,
    targetSite: body.targetSite ?? body.target_site,
    fundSource: body.fundSource ?? body.fund_source,
    amountCents,
    otpId: body.otpId ?? body.otp_id,
    otpCode: body.otpCode ?? body.otp_code,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.message, code: result.code },
      { status: result.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(result, {
    status: result.status,
    headers: { "Cache-Control": "no-store" },
  });
}
