import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { checkSilentBotGuard } from "@/lib/security/cf-bot-guard";
import { calculateRechargeAmounts } from "@/lib/payments/channels";
import {
  buildRechargePublicFailure,
  buildRechargeSafeLogFields,
} from "@/lib/payments/recharge-api-failure.mjs";
import type { PaymentChannel, RechargeStatus } from "@/lib/payments/channel-types";
import { isLiuhaoyiPaymentMethod } from "@/lib/payments/liuhaoyi-limits.mjs";
import { createPaymentSession } from "@/lib/payments/payment-session-service";
import { isDeprecatedPaymentMethod, isDeprecatedPaymentProvider } from "@/lib/payments/payment-methods";
import { getPaymentProviderCapabilities } from "@/lib/payments/providers";
import { providerAmountWithinLimits, providerSupportsChannel } from "@/lib/payments/provider-contracts.mjs";
import {
  calculateSiteFeeBreakdown,
  expectedSiteFeeRateForChannel,
  formatOnlinePaymentLimitMessage,
  isOnlineCnyOverLimit,
  isStrictPositiveCny,
  maxApiPayableForChannel,
  ONLINE_PAYMENT_LIMIT_MESSAGE,
  isOnlineFiatChannel,
} from "@/lib/payments/online-payment-policy.mjs";
import { getPaymentClientIp } from "@/lib/payments/request-client-ip";
import { notifyWatchedAccountFiatActivityBestEffort } from "@/lib/risk/precision-fraud-alerts";
import { derivePaymentClientDevice } from "@/lib/payments/request-client-device.mjs";
import {
  calculateExpectedUsdtAmount,
  compareRechargeDecimals,
  parseRequestedCnyAmount,
} from "@/lib/payments/recharge-rate.mjs";
import { loadCurrentRechargeDailyRate } from "@/lib/payments/recharge-rate-service";
import { createAccountRechargeExpiryWindow } from "@/lib/payments/account-recharge-expiry.mjs";
import { expireOverduePaymentsAndRecharges } from "@/lib/payments/expire-stale-records";
import { expireOverdueLiuhaoyiRecharges } from "@/lib/payments/recharge-expiry-service";
import {
  classifyPublicRechargeAmountRange,
  isKnownPaymentChannelCode,
  parsePublicRechargeAmount,
  paymentChannelMatchesRequest,
} from "@/lib/payments/manual-channel-readiness.mjs";
import {
  isRechargeChannelAvailable,
} from "@/lib/payments/manual-channel-readiness.mjs";
import {
  RECHARGE_STATUSES,
  getPaymentErrorMessage,
  normalizeChannelRow,
  normalizeRechargeRow,
} from "@/lib/payments/recharge-utils";
import { buildRiskBlockPayload, evaluateRechargeRisk, riskResponseMessage, shouldBlockRisk } from "@/lib/risk/risk-service";
import { resolveUserPaymentTrustProfile } from "@/lib/risk/customer-trust-service";
import { checkRateLimit, checkRequestSize, getRequestSourceKey, getUserRateLimitKey } from "@/lib/security/rate-limit";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { assertUserBusinessAllowed, isAccountRestrictionError } from "@/lib/users/account-guard";
import { findExistingRecharge, insertRecharge } from "@/lib/payments/recharge-creation-service";

export const dynamic = "force-dynamic";

const rechargeSelect =
  "recharge_no,provider,channel,channel_code,channel_name,currency,network,amount,requested_amount,fee_amount,payable_amount,received_amount,credited_amount,payment_address,payment_token_contract,requested_cny_amount,expected_usdt_amount,actual_received_usdt,credited_cny_amount,locked_market_rate,locked_settlement_rate,rate_source,rate_effective_date,rate_locked_at,expires_at,matched_at,match_method,status,created_at,paid_at,completed_at,review_reason,error_summary";
const allowedCreateKeys = new Set(["channel", "payment_method", "amount", "currency", "customer_note", "client_request_id", "clientRequestId"]);


export async function GET(request: Request) {
  const context = await requireUser();
  if (!context.ok) return context.response;
  const { searchParams } = new URL(request.url);
  const page = positiveInteger(searchParams.get("page"), 1);
  const pageSize = Math.min(100, positiveInteger(searchParams.get("pageSize"), 10));
  const status = searchParams.get("status") ?? "all";
  const channel = searchParams.get("channel") ?? "all";
  if (channel !== "all" && !isKnownPaymentChannelCode(channel)) {
    return NextResponse.json(
      {
        error: "请选择有效的充值渠道。",
        code: "RECHARGE_CHANNEL_INVALID",
      },
      { status: 400 },
    );
  }

  try {
    const service = getSupabaseServiceRoleClient();
    if (service) {
      await expireOverdueLiuhaoyiRecharges(service, { userId: context.user.id });
      await expireOverduePaymentsAndRecharges(service, { userId: context.user.id }).catch(() => null);
    }
    let query = context.supabase
      .from("account_recharges")
      .select(rechargeSelect, { count: "exact" })
      .eq("user_id", context.user.id)
      .order("created_at", { ascending: false })
      .range((page - 1) * pageSize, page * pageSize - 1);
    if (status !== "all" && RECHARGE_STATUSES.includes(status as RechargeStatus)) query = query.eq("status", status);
    if (channel !== "all") query = query.or(`channel_code.eq.${channel},channel.eq.${channel}`);
    const { data, error, count } = await query;
    if (error) throw error;
    return NextResponse.json({
      data: ((data ?? []) as Record<string, unknown>[]).map((row) => {
        const record = normalizeRechargeRow(row);
        return {
          ...record,
          providerExternalFeeDisclosure: record.provider
            ? getPaymentProviderCapabilities(record.provider).providerExternalFeeDisclosure ?? undefined
            : undefined,
        };
      }),
      count: count ?? 0,
      page,
      pageSize,
    });
  } catch (error) {
    return paymentFailure(error, "list");
  }
}

export async function POST(request: Request) {
  const context = await requireUser();
  if (!context.ok) return context.response;

  const sizeError = checkRequestSize(request, 12 * 1024);
  if (sizeError) return sizeError;
  const botBlocked = checkSilentBotGuard(request, "recharges.create");
  if (botBlocked) return botBlocked;
  const rateLimit = checkRateLimit("recharge_create", getUserRateLimitKey(context.user.id, "recharge_create"));
  if (!rateLimit.allowed) return rateLimit.response!;
  const ipRateLimit = checkRateLimit("recharge_create_ip", `recharge_create:${getRequestSourceKey(request)}`);
  if (!ipRateLimit.allowed) return ipRateLimit.response!;

  try {
    await assertUserBusinessAllowed(context.supabase, context.user.id, "create_recharge");
  } catch (guardError) {
    if (isAccountRestrictionError(guardError)) {
      return NextResponse.json({ error: guardError.message, code: guardError.code }, { status: guardError.status });
    }
    return paymentFailure(guardError, "risk");
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || Object.keys(body).some((key) => !allowedCreateKeys.has(key))) {
    return NextResponse.json({ error: "Invalid recharge request parameters." }, { status: 400 });
  }

  const channelValue = body.channel ?? body.payment_method;
  const channelCode = typeof channelValue === "string" ? channelValue.trim() : "";
  const currency = typeof body.currency === "string" ? body.currency.trim().toUpperCase() : "";
  const customerNote = typeof body.customer_note === "string" ? body.customer_note.trim() : "";
  const rawAmount = parsePublicRechargeAmount(body.amount, 6);
  const requestedCnyAmount = parseRequestedCnyAmount(body.amount);
  const isFiatRechargeRequest = isOnlineFiatChannel(channelCode) || currency === "CNY";
  if (isFiatRechargeRequest && !isStrictPositiveCny(body.amount)) {
    return NextResponse.json({ error: "充值金额必须为正数且最多两位小数", code: "RECHARGE_AMOUNT_INVALID" }, { status: 400 });
  }
  const clientRequestId = normalizeRequestId(body.client_request_id ?? body.clientRequestId);
  if (channelCode === "alipay_invoice") {
    return NextResponse.json(
      {
        error: "支付宝开票仅支持商品下单结算，账号充值不支持开票。",
        code: "RECHARGE_INVOICE_UNSUPPORTED",
      },
      { status: 400 }
    );
  }
  if (isDeprecatedPaymentMethod(channelCode)) {
    return NextResponse.json(
      {
        error: "该支付渠道已停用，不再支持发起新充值，请选择其他支付方式。",
        code: "RECHARGE_CHANNEL_DEPRECATED",
      },
      { status: 400 }
    );
  }
  if (!isKnownPaymentChannelCode(channelCode)) {
    return NextResponse.json(
      {
        error: "Please select a valid payment channel.",
        code: "RECHARGE_CHANNEL_INVALID",
      },
      { status: 400 },
    );
  }
  if (rawAmount === null) {
    return NextResponse.json(
      {
        error: "充值金额格式无效",
        code: "RECHARGE_AMOUNT_INVALID",
      },
      { status: 400 },
    );
  }
  if (!clientRequestId) {
    return NextResponse.json({ error: "Missing valid recharge request id." }, { status: 400 });
  }
  if (customerNote.length > 500) return NextResponse.json({ error: "Recharge note cannot exceed 500 characters." }, { status: 400 });

  let failureOperation: "channel" | "risk" | "create" = "create";
  try {
    const existing = await findExistingRecharge(context.supabase, context.user.id, clientRequestId);
    if (existing) return NextResponse.json(existing, { status: 200 });

    failureOperation = "channel";
    const { data: channelData, error: channelError } = await context.supabase
      .from("payment_channels")
      .select("channel,code,enabled,configured,display_name,currency,network,min_amount,minimum_amount,fee_rate,provider,provider_name,public_config,sort_order")
      .or(`code.eq.${channelCode},channel.eq.${channelCode}`)
      .eq("enabled", true)
      .eq("configured", true)
      .maybeSingle();
    if (channelError) throw channelError;
    const channel = channelData ? normalizeChannelRow(channelData as Record<string, unknown>) : null;
    if (
      !channel
      || !paymentChannelMatchesRequest(
        channelCode,
        channelData as Record<string, unknown>,
        channel.channel_code,
      )
      || !isRechargeChannelAvailable(channel)
    ) {
      return NextResponse.json(
        { error: "Payment channel is not available." },
        { status: 400 },
      );
    }
    if (channel.provider === "liuhaoyi" || isDeprecatedPaymentProvider(channel.provider)) {
      return NextResponse.json(
        {
          error: "该支付通道（含六号易/币安占位）已停用新充值，请切换德云付（支付宝/微信）或 USDT 渠道。",
          code: "PAYMENT_PROVIDER_DEPRECATED",
        },
        { status: 400 },
      );
    }
    const isUsdtCnyRecharge = channel.code === "usdt_bep20" || channel.code === "usdt_trc20";
    if (isUsdtCnyRecharge && channel.reviewMode !== "manual") {
      return NextResponse.json(
        { error: "USDT 链上账号充值仅支持人工/链上核验模式", code: "RECHARGE_REVIEW_MODE_INVALID" },
        { status: 400 },
      );
    }
    if (!isUsdtCnyRecharge && currency && currency !== channel.currency) {
      return NextResponse.json({ error: "Recharge currency does not match payment channel." }, { status: 400 });
    }
    if (channel.currency === "USDT" && !isUsdtCnyRecharge) {
      return NextResponse.json(
        { error: "该 USDT 充值渠道尚未支持人民币余额换算", code: "RECHARGE_SETTLEMENT_UNSUPPORTED" },
        { status: 400 },
      );
    }
    if (isUsdtCnyRecharge && (currency && currency !== "CNY")) {
      return NextResponse.json(
        { error: "账号充值金额必须使用人民币", code: "RECHARGE_CURRENCY_INVALID" },
        { status: 400 },
      );
    }

    const serviceClient = getSupabaseServiceRoleClient();
    if (!serviceClient) {
      return paymentFailure(null, "service");
    }

    const trustProfile = await resolveUserPaymentTrustProfile(serviceClient, {
      userId: context.user.id,
      isGuest: isGuestAuthUser(context.user),
      accountCreatedAt: context.user.created_at ?? null,
    });
    const effectiveSingleLimitCny = trustProfile.singleLimitCny;
    const limitMessage = formatOnlinePaymentLimitMessage(effectiveSingleLimitCny, {
      isNewAccountRestricted: trustProfile.newAccountRestricted,
      tierLabel: trustProfile.tierLabel,
    });

    if (!isUsdtCnyRecharge && (isFiatRechargeRequest || channel.currency === "CNY") && trustProfile.blockFiatRecharge) {
      void notifyWatchedAccountFiatActivityBestEffort({
        userId: context.user.id,
        email: context.user.email ?? null,
        riskStatus: trustProfile.riskStatus,
        blockFiatOrder: trustProfile.blockFiatOrder,
        blockFiatRecharge: trustProfile.blockFiatRecharge,
        actionType: "recharge",
        blocked: true,
        amountCny: typeof body.amount === "string" || typeof body.amount === "number" ? body.amount : null,
        channelCode: channel.code,
        clientIp: getPaymentClientIp(request),
      }).catch(() => undefined);
      return NextResponse.json(
        {
          error: "当前账号暂不支持微信/支付宝在线充值，请联系客服解除风控或切换 USDT 渠道充值",
          code: "ACCOUNT_FIAT_RECHARGE_BLOCKED",
          riskBlocked: true,
          contactSupport: true,
          isNewAccountRisk: trustProfile.newAccountRestricted,
          limitCny: effectiveSingleLimitCny,
          tierCode: trustProfile.tierCode,
          tierLabel: trustProfile.tierLabel,
          nextTierHint: trustProfile.nextTierHint,
        },
        { status: 403 }
      );
    }
    if (!isUsdtCnyRecharge && (isFiatRechargeRequest || channel.currency === "CNY") && isOnlineCnyOverLimit(body.amount, effectiveSingleLimitCny)) {
      return NextResponse.json(
        {
          error: limitMessage,
          code: "ONLINE_PAYMENT_LIMIT_EXCEEDED",
          riskBlocked: true,
          contactSupport: true,
          isNewAccountRisk: trustProfile.newAccountRestricted,
          limitCny: effectiveSingleLimitCny,
          tierCode: trustProfile.tierCode,
          tierLabel: trustProfile.tierLabel,
          nextTierHint: trustProfile.nextTierHint,
        },
        { status: 400 }
      );
    }
    const rate = isUsdtCnyRecharge ? await loadCurrentRechargeDailyRate(serviceClient) : null;
    if (isUsdtCnyRecharge && (!requestedCnyAmount || !rate)) {
      return NextResponse.json(
        { error: rate ? "充值人民币金额格式无效" : "今日充值汇率尚未设置", code: rate ? "RECHARGE_AMOUNT_INVALID" : "RECHARGE_RATE_NOT_CONFIGURED" },
        { status: rate ? 400 : 503 },
      );
    }
    const theoreticalUsdtAmount = rate && requestedCnyAmount
      ? calculateExpectedUsdtAmount(requestedCnyAmount, String(rate.settlement_rate))
      : null;
    if (isUsdtCnyRecharge && !theoreticalUsdtAmount) {
      return NextResponse.json({ error: "充值换算失败", code: "RECHARGE_RATE_INVALID" }, { status: 503 });
    }

    const summary = isUsdtCnyRecharge ? null : calculateRechargeAmounts(channel, rawAmount);
    if (channel.provider === "snpay" && summary) {
      const expectedFeeRate = expectedSiteFeeRateForChannel(channel.code);
      const expectedBreakdown = calculateSiteFeeBreakdown(summary.amount, expectedFeeRate);
      const feeMismatch = Math.abs(channel.feeRate - expectedFeeRate) > 0.000001
        || !expectedBreakdown
        || Math.abs(summary.fee - Number(expectedBreakdown.siteFee)) > 0.0001
        || Math.abs(summary.payableAmount - Number(expectedBreakdown.apiPayable)) > 0.0001;
      if (feeMismatch) {
        return NextResponse.json(
          { error: expectedFeeRate > 0 ? "支付渠道手续费配置异常" : "支付平台手续费由收银台收取，本站不得重复加费", code: "SNPAY_FEE_CONFIGURATION_INVALID" },
          { status: 503 }
        );
      }
    }
    const capability = getPaymentProviderCapabilities(channel.provider);
    const effectiveChannel = {
      ...channel,
      minimumAmount: channel.currency === "CNY" ? 0.01 : channel.minimumAmount,
      maximumAmount: channel.currency === "CNY"
        ? maxApiPayableForChannel(channel.code, effectiveSingleLimitCny)
        : channel.maximumAmount,
    };
    if (summary && (!providerSupportsChannel(capability, channel.code, channel.currency)
      || !providerAmountWithinLimits(capability, effectiveChannel, summary.payableAmount))) {
      return NextResponse.json(
        {
          error: limitMessage,
          code: "PROVIDER_AMOUNT_OR_CHANNEL_UNSUPPORTED",
          riskBlocked: true,
          contactSupport: true,
          isNewAccountRisk: trustProfile.newAccountRestricted,
          limitCny: effectiveSingleLimitCny,
          tierCode: trustProfile.tierCode,
          tierLabel: trustProfile.tierLabel,
          nextTierHint: trustProfile.nextTierHint,
        },
        { status: 400 }
      );
    }
    const amountRange = isUsdtCnyRecharge && theoreticalUsdtAmount
      ? classifyExactRange(theoreticalUsdtAmount, channel.minimumAmount, 0)
      : summary
        ? classifyPublicRechargeAmountRange(summary.payableAmount, effectiveChannel.minimumAmount, effectiveChannel.maximumAmount)
        : "invalid";
    if (amountRange === "invalid") {
      return NextResponse.json({ error: "充值金额格式无效", code: "RECHARGE_AMOUNT_INVALID" }, { status: 400 });
    }
    if (amountRange === "below_minimum") {
      return NextResponse.json(
        { error: `Minimum recharge amount for this channel is ${channel.minimumAmount} ${channel.currency}.` },
        { status: 400 }
      );
    }
    if (amountRange === "above_maximum") {
      return NextResponse.json(
        {
          error: limitMessage,
          code: "ONLINE_PAYMENT_LIMIT_EXCEEDED",
          riskBlocked: true,
          contactSupport: true,
          isNewAccountRisk: trustProfile.newAccountRestricted,
          limitCny: effectiveSingleLimitCny,
          tierCode: trustProfile.tierCode,
          tierLabel: trustProfile.tierLabel,
          nextTierHint: trustProfile.nextTierHint,
        },
        { status: 400 }
      );
    }

    failureOperation = "risk";
    // Both single-order cap and cumulative risk thresholds evaluate recharge principal only
    // (channel / external cashier fees are excluded from the customer's ¥500/¥1000 cap).
    const riskPrincipalAmount = Number(summary?.amount ?? rawAmount);
    const risk = await evaluateRechargeRisk({
      supabase: serviceClient,
      request,
      userId: context.user.id,
      businessId: clientRequestId,
      requestId: clientRequestId,
      accountCreatedAt: context.user.created_at ?? null,
      orderAmount: riskPrincipalAmount,
      currency: isUsdtCnyRecharge ? "CNY" : channel.currency,
      paymentChannel: channel.code,
      trustProfile,
      riskContext: {
        provider: channel.provider,
        principal_amount: riskPrincipalAmount,
        payable_amount: isUsdtCnyRecharge ? theoreticalUsdtAmount : summary?.payableAmount,
        trust_tier: trustProfile.tierCode,
        trust_single_limit: trustProfile.singleLimitCny,
      },
    });

    if (shouldBlockRisk(risk) || risk.recommended_action === "require_review") {
      return NextResponse.json(
        {
          error: riskResponseMessage(risk),
          code: "RECHARGE_RISK_BLOCKED",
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

    failureOperation = "create";

    const paymentWindow = createAccountRechargeExpiryWindow();
    let rechargeId: string | null = null;
    const expiresAt = paymentWindow.expiresAt;
    const createdAt = paymentWindow.createdAt;
    let expectedUsdtAmount = theoreticalUsdtAmount;

    if (isUsdtCnyRecharge) {
      rechargeId = randomUUID();
      const paymentAddress = channel.manualPayment?.payment_address ?? "";
      if (!paymentAddress || !theoreticalUsdtAmount) {
        return NextResponse.json(
          { error: `${channel.name || "USDT"} 收款配置不完整`, code: "RECHARGE_CHANNEL_CONFIG_INVALID" },
          { status: 503 },
        );
      }

      const { data: reservation, error: reservationError } = await serviceClient.rpc(
        "reserve_account_recharge_usdt_fingerprint_v3",
        {
          p_recharge_id: rechargeId,
          p_payment_address: paymentAddress,
          p_theoretical_usdt: theoreticalUsdtAmount,
          p_minimum_usdt: channel.minimumAmount,
          p_maximum_usdt: 0,
          p_expires_at: expiresAt,
        },
      );
      if (reservationError) throw reservationError;
      expectedUsdtAmount = getReservedFingerprintAmount(reservation);
      if (!expectedUsdtAmount) {
        return NextResponse.json(
          { error: "当前充值支付指纹暂时不可用，请稍后重试", code: "RECHARGE_FINGERPRINT_UNAVAILABLE" },
          { status: 503 },
        );
      }
    }

    let rechargeNo: string;
    try {
      rechargeNo = await insertRecharge(serviceClient, {
        rechargeId,
        createdAt,
        expiresAt,
        userId: context.user.id,
        userEmail: context.user.email ?? null,
        channel,
        amount: summary?.amount ?? rawAmount,
        fee: summary?.fee ?? 0,
        payableAmount: summary?.payableAmount ?? rawAmount,
        clientRequestId,
        customerNote,
        rateSnapshot: rate && requestedCnyAmount && expectedUsdtAmount ? {
          requestedCnyAmount,
          expectedUsdtAmount,
          marketRate: String(rate.market_rate),
          settlementRate: String(rate.settlement_rate),
          source: rate.source,
          effectiveDate: rate.effective_date,
          effectiveAt: rate.effective_at,
        } : null,
      });
    } catch (insertError) {
      if (rechargeId) {
        try {
          await serviceClient.rpc(
            "release_orphan_account_recharge_usdt_fingerprint_v3",
            {
              p_recharge_id: rechargeId,
            },
          );
        } catch {
          // Best-effort cleanup only; preserve the original recharge creation error.
        }
      }
      throw insertError;
    }

    const persistedRecharge = isUsdtCnyRecharge
      ? await findExistingRecharge(serviceClient, context.user.id, clientRequestId)
      : null;
    const finalExpectedUsdtAmount = persistedRecharge?.expectedUsdtAmount ?? expectedUsdtAmount;
    const finalExpiresAt = persistedRecharge?.expiresAt ?? expiresAt;

    if (channel.reviewMode === "manual") {
      return NextResponse.json({
        rechargeNo,
        status: "waiting_payment",
        amount: isUsdtCnyRecharge ? requestedCnyAmount : summary?.amount,
        requestedCnyAmount: isUsdtCnyRecharge ? requestedCnyAmount : null,
        expectedUsdtAmount: finalExpectedUsdtAmount,
        expiresAt: finalExpiresAt,
        lockedMarketRate: rate ? String(rate.market_rate) : null,
        lockedSettlementRate: rate ? String(rate.settlement_rate) : null,
        rateSource: rate?.source ?? null,
        rateEffectiveDate: rate?.effective_date ?? null,
        fee: isUsdtCnyRecharge ? "0.00" : summary?.fee,
        payableAmount: isUsdtCnyRecharge ? finalExpectedUsdtAmount : summary?.payableAmount,
        reviewMode: "manual",
      }, { status: 201 });
    }

    try {
      if (!summary) {
        return NextResponse.json({ error: "充值渠道结算模式无效", code: "RECHARGE_SETTLEMENT_INVALID" }, { status: 400 });
      }
      const result = await createPaymentSession({
        businessType: "recharge",
        businessNo: rechargeNo,
        channelCode: channel.code,
        userId: context.user.id,
        isGuest: isGuestAuthUser(context.user),
        userEmail: context.user.email ?? null,
        accountCreatedAt: context.user.created_at ?? null,
        clientIp: getPaymentClientIp(request),
        clientDevice: derivePaymentClientDevice(request.headers.get("user-agent")),
        singleLimitCny: effectiveSingleLimitCny,
      });
      if (!isUsdtCnyRecharge && (isFiatRechargeRequest || channel.currency === "CNY")) {
        void notifyWatchedAccountFiatActivityBestEffort({
          userId: context.user.id,
          email: context.user.email ?? null,
          riskStatus: trustProfile.riskStatus,
          blockFiatOrder: trustProfile.blockFiatOrder,
          blockFiatRecharge: trustProfile.blockFiatRecharge,
          actionType: "recharge",
          blocked: false,
          businessNo: rechargeNo,
          amountCny: riskPrincipalAmount,
          channelCode: channel.code,
          clientIp: getPaymentClientIp(request),
        }).catch(() => undefined);
      }
      return NextResponse.json({ rechargeNo, ...result }, { status: 201 });
    } catch (providerError) {
      const providerRequestId = randomUUID();
      logRechargeFailure("create", providerRequestId, 503, providerError);
      const safeErrorCode =
        providerError && typeof providerError === "object" && "code" in providerError
          ? String((providerError as { code?: unknown }).code ?? "").trim().toUpperCase()
          : "";
      const isWechatUpstreamReject =
        channel.code === "wechat" &&
        /SNPAY_API_REJECTED|SNPAY_RESPONSE_INVALID|SNPAY_TIMEOUT/.test(safeErrorCode);
      const isSignatureInvalid = safeErrorCode === "SNPAY_RESPONSE_SIGNATURE_INVALID";
      const publicMessage = isSignatureInvalid
        ? "支付通道返回校验异常，请先刷新充值记录确认状态；如未生成付款码可联系客服核对或切换支付宝 / USDT 渠道。"
        : isWechatUpstreamReject
          ? "微信支付通道上游暂时波动（商户异常），本次未扣款，请点击「创建充值单」重试，或切换支付宝 / USDT 渠道充值。"
          : "支付通道暂时响应异常，本次未扣款，请点击「创建充值单」重试，或切换其他支付方式。";
      const errorSummary =
        channel.code === "wechat"
          ? "上游微信支付通道暂不可用，创建收银台失败"
          : "上游支付通道暂不可用，创建收银台失败";
      await serviceClient
        .from("account_recharges")
        .update({
          status: "failed",
          error_summary: errorSummary,
          updated_at: new Date().toISOString(),
        })
        .eq("recharge_no", rechargeNo)
        .eq("user_id", context.user.id)
        .in("status", ["pending", "waiting_payment"])
        .then(() => undefined, () => undefined);
      return NextResponse.json(
        {
          error: publicMessage,
          code: "RECHARGE_SERVICE_UNAVAILABLE",
          requestId: providerRequestId,
        },
        { status: 503 }
      );
    }
  } catch (error) {
    return paymentFailure(error, failureOperation);
  }
}

async function requireUser() {
  if (!hasSupabaseServerConfig()) {
    return { ok: false as const, response: NextResponse.json({ error: "Recharge service is unavailable.", code: "RECHARGE_LIST_READ_FAILED" }, { status: 503 }) };
  }
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return { ok: false as const, response: NextResponse.json({ error: "Please sign in before continuing.", code: "RECHARGE_AUTH_REQUIRED" }, { status: 401 }) };
  }
  if (isGuestAuthUser(data.user)) {
    return { ok: false as const, response: NextResponse.json({ error: "游客账号不支持账户充值，请先登录正式账号。", code: "GUEST_FORBIDDEN" }, { status: 403 }) };
  }
  return { ok: true as const, supabase, user: data.user };
}

function paymentFailure(
  error: unknown,
  operation: "list" | "channel" | "risk" | "create" | "service",
) {
  const requestId = randomUUID();
  const failure = buildRechargePublicFailure(operation, requestId);
  logRechargeFailure(operation, requestId, failure.status, error);
  return NextResponse.json(failure.body, { status: failure.status });
}

function logRechargeFailure(
  operation: string,
  requestId: string,
  status: number,
  error: unknown,
) {
  console.error(
    "[Recharge API]",
    JSON.stringify(buildRechargeSafeLogFields({
      operation,
      requestId,
      status,
      error,
    })),
  );
}

function generateRechargeNo() {
  const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const random = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `RC${stamp}${random}`;
}

function positiveInteger(value: string | null, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function normalizeRequestId(value: unknown) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, 120);
}

function finiteNumber(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function getReservedFingerprintAmount(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = (value as Record<string, unknown>).expectedUsdtAmount;
  if (typeof raw === "string" && /^\d+\.\d{4}$/.test(raw)) return raw;
  return null;
}

function classifyExactRange(amount: string, minimum: number, maximum: number) {
  const minimumComparison = compareRechargeDecimals(amount, String(minimum));
  const maximumComparison = compareRechargeDecimals(amount, String(maximum));
  if (minimumComparison === null || maximumComparison === null) return "invalid";
  if (minimumComparison < 0) return "below_minimum";
  if (maximum > 0 && maximumComparison > 0) return "above_maximum";
  return "valid";
}

function isMissingClientRequestColumn(error: unknown) {
  const message = getPaymentErrorMessage(error, "");
  return /client_request_id|42703|schema cache/i.test(message);
}

