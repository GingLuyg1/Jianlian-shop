import { NextResponse } from "next/server";

import { requireApiUser } from "@/lib/admin/api-auth";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { hasGuestOrderAccess } from "@/lib/security/guest-order-cookie";
import { assertUserBusinessAllowed, isAccountRestrictionError } from "@/lib/users/account-guard";
import type { PaymentBusinessType } from "@/lib/payments/channel-types";
import { isKnownPaymentChannelCode } from "@/lib/payments/manual-channel-readiness.mjs";
import { isDeprecatedPaymentMethod } from "@/lib/payments/payment-methods";
import { getSafeErrorMessage, isPaymentSchemaMissing } from "@/lib/payments/payment-errors";
import {
  createPaymentSession,
  PaymentSessionError,
} from "@/lib/payments/payment-session-service";
import { getPaymentClientIp } from "@/lib/payments/request-client-ip";
import { derivePaymentClientDevice } from "@/lib/payments/request-client-device.mjs";
import { buildRiskBlockPayload, evaluatePaymentRisk, riskResponseMessage, shouldBlockRisk } from "@/lib/risk/risk-service";
import { resolveUserPaymentTrustProfile } from "@/lib/risk/customer-trust-service";
import { isOnlineFiatChannel } from "@/lib/payments/online-payment-policy.mjs";
import { checkRateLimit, checkRequestSize, getBusinessRateLimitKey, getRequestSourceKey, getUserRateLimitKey } from "@/lib/security/rate-limit";
import { checkSilentBotGuard } from "@/lib/security/cf-bot-guard";

export const dynamic = "force-dynamic";

const allowedKeys = ["businessType", "businessNo", "channel"];
const allowedBusinessTypes = ["order", "recharge", "account_recharge"];

export async function POST(request: Request) {
  const context = await requireApiUser();
  if (!context.ok) return context.response;

  const sizeError = checkRequestSize(request, 8 * 1024);
  if (sizeError) return sizeError;
  const botBlocked = checkSilentBotGuard(request, "payments.create");
  if (botBlocked) return botBlocked;
  const userLimit = checkRateLimit("payment_session_create", getUserRateLimitKey(context.user.id, "payment_create"));
  if (!userLimit.allowed) return userLimit.response!;
  const ipLimit = checkRateLimit("payment_session_create_ip", `payment_create:${getRequestSourceKey(request)}`);
  if (!ipLimit.allowed) return ipLimit.response!;

  try {
    await assertUserBusinessAllowed(context.supabase, context.user.id, "create_payment");
  } catch (guardError) {
    if (isAccountRestrictionError(guardError)) {
      return NextResponse.json({ error: guardError.message, code: guardError.code }, { status: guardError.status });
    }
    throw guardError;
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || Object.keys(body).some((key) => !allowedKeys.includes(key))) {
    return NextResponse.json({ code: "REQUEST_INVALID", error: "支付请求参数不正确" }, { status: 400 });
  }

  const businessType = String(body.businessType ?? "").trim() as PaymentBusinessType;
  const businessNo = String(body.businessNo ?? "").trim();
  const channel = String(body.channel ?? "").trim();
  if (!allowedBusinessTypes.includes(businessType)) {
    return NextResponse.json({ code: "BUSINESS_TYPE_INVALID", error: "支付业务类型不支持" }, { status: 400 });
  }
  if (!businessNo) {
    return NextResponse.json({ code: "BUSINESS_NO_REQUIRED", error: "缺少业务单号" }, { status: 400 });
  }
  if (!channel) {
    return NextResponse.json({ code: "CHANNEL_REQUIRED", error: "请选择支付渠道" }, { status: 400 });
  }
  if (!isKnownPaymentChannelCode(channel)) {
    return NextResponse.json({ code: "CHANNEL_INVALID", error: "支付渠道不支持" }, { status: 400 });
  }
  if (isDeprecatedPaymentMethod(channel)) {
    return NextResponse.json({ code: "CHANNEL_DEPRECATED", error: "该支付渠道已停用，不再支持发起新支付" }, { status: 400 });
  }

  if (isGuestAuthUser(context.user)) {
    if (businessType !== "order") {
      return NextResponse.json({ code: "GUEST_RECHARGE_FORBIDDEN", error: "游客账号不支持充值，请先注册正式账号" }, { status: 403 });
    }
    if (!hasGuestOrderAccess(request, context.user.id, businessNo)) {
      return NextResponse.json({ code: "BUSINESS_NOT_FOUND", error: "订单不存在或无权支付" }, { status: 404 });
    }
  }

  const businessLimit = checkRateLimit(
    "payment_session_create",
    getBusinessRateLimitKey(context.user.id, `${businessType}:${businessNo}`, "payment_create")
  );
  if (!businessLimit.allowed) return businessLimit.response!;

  try {
    const trustProfile = isOnlineFiatChannel(channel)
      ? await resolveUserPaymentTrustProfile(context.supabase, {
          userId: context.user.id,
          isGuest: isGuestAuthUser(context.user),
          email: context.user.email ?? null,
          accountCreatedAt: context.user.created_at ?? null,
        })
      : null;

    if (trustProfile) {
      if (businessType === "order" && trustProfile.blockFiatOrder) {
        return NextResponse.json(
          {
            code: "ACCOUNT_FIAT_ORDER_BLOCKED",
            error: "当前账号暂不支持微信/支付宝在线支付，请联系客服处理或切换余额 / USDT 支付",
            riskBlocked: true,
            contactSupport: true,
            isNewAccountRisk: trustProfile.newAccountRestricted,
            limitCny: trustProfile.singleLimitCny,
            tierCode: trustProfile.tierCode,
            tierLabel: trustProfile.tierLabel,
            nextTierHint: trustProfile.nextTierHint,
          },
          { status: 403 }
        );
      }
      if ((businessType === "recharge" || businessType === "account_recharge") && trustProfile.blockFiatRecharge) {
        return NextResponse.json(
          {
            code: "ACCOUNT_FIAT_RECHARGE_BLOCKED",
            error: "当前账号暂不支持微信/支付宝在线充值，请联系客服处理或切换 USDT 渠道",
            riskBlocked: true,
            contactSupport: true,
            isNewAccountRisk: trustProfile.newAccountRestricted,
            limitCny: trustProfile.singleLimitCny,
            tierCode: trustProfile.tierCode,
            tierLabel: trustProfile.tierLabel,
            nextTierHint: trustProfile.nextTierHint,
          },
          { status: 403 }
        );
      }
    }

    const risk = await evaluatePaymentRisk({
      supabase: context.supabase,
      request,
      userId: context.user.id,
      businessId: businessNo,
      requestId: `${businessType}:${businessNo}:${channel}`,
      accountCreatedAt: context.user.created_at ?? null,
      paymentChannel: channel,
      trustProfile,
      riskContext: { business_type: businessType },
    });

    if (shouldBlockRisk(risk) || risk.recommended_action === "require_review") {
      return NextResponse.json(
        {
          code: "PAYMENT_RISK_BLOCKED",
          error: riskResponseMessage(risk),
          ...buildRiskBlockPayload(risk, trustProfile),
          risk: {
            level: risk.risk_level,
            score: risk.risk_score,
            action: risk.recommended_action,
            requestId: risk.request_id,
          },
        },
        { status: 403 }
      );
    }

    const session = await createPaymentSession({
      businessType,
      businessNo,
      channelCode: channel,
      userId: context.user.id,
      isGuest: isGuestAuthUser(context.user),
      userEmail: context.user.email ?? null,
      accountCreatedAt: context.user.created_at ?? null,
      clientIp: getPaymentClientIp(request),
      clientDevice: derivePaymentClientDevice(request.headers.get("user-agent")),
      singleLimitCny: trustProfile?.singleLimitCny ?? null,
      mode: "public",
    });
    return NextResponse.json(session, { status: 201 });
  } catch (error) {
    const schemaMissing = isPaymentSchemaMissing(error);
    const code =
      error instanceof PaymentSessionError
        ? error.code
        : schemaMissing
          ? "PAYMENT_SCHEMA_NOT_READY"
          : "PAYMENT_SESSION_CREATE_FAILED";
    const message = schemaMissing
      ? "支付会话数据表尚未初始化，请先执行 payment migration。"
      : getSafeErrorMessage(error, "支付会话创建失败，请稍后重试");
    return NextResponse.json({ code, error: message }, { status: schemaMissing ? 503 : 400 });
  }
}

