import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type {
  PaymentBusinessType,
  PaymentClientDevice,
  PaymentChannel,
  PaymentCurrency,
  PaymentSessionStatus,
  PaymentSubmitForm,
  ProviderCreatePaymentResult,
} from "@/lib/payments/channel-types";
import { getSafeErrorMessage } from "@/lib/payments/payment-errors";
import { createPaymentExpiryWindow } from "@/lib/payments/payment-expiry.mjs";
import { isKnownPaymentChannelCode } from "@/lib/payments/manual-channel-readiness.mjs";
import { isDeprecatedPaymentMethod, isDeprecatedPaymentProvider } from "@/lib/payments/payment-methods";
import { providerAmountWithinLimits, providerSupportsChannel } from "@/lib/payments/provider-contracts.mjs";
import {
  calculateSiteFeeBreakdown,
  expectedSiteFeeRateForChannel,
  formatOnlinePaymentLimitMessage,
  isOnlineCnyOverLimit,
  isOnlineFiatChannel,
  maxApiPayableForChannel,
  ONLINE_CNY_MAXIMUM,
  ONLINE_PAYMENT_LIMIT_MESSAGE,
} from "@/lib/payments/online-payment-policy.mjs";
import { assertLiuhaoyiAmountBreakdown, isLiuhaoyiPaymentMethod } from "@/lib/payments/liuhaoyi-limits.mjs";
import { resolveUserPaymentTrustProfile } from "@/lib/risk/customer-trust-service";
import { getPaymentProviderCapabilities, resolveProviderForExistingSession, resolveProviderForNewPayment } from "@/lib/payments/providers";
import { normalizeLiuhaoyiSessionPresentation } from "@/lib/payments/providers/liuhaoyi-core.mjs";
import { normalizeLiuhaoyiSubmitForm } from "@/lib/payments/providers/liuhaoyi-submit.mjs";
import { getSnpayBusinessErrorDiagnostics, normalizeSnpaySessionPresentation } from "@/lib/payments/providers/snpay-core.mjs";
import { FAILED_SESSION_REVIEW_MESSAGE, isReusablePaymentSession } from "@/lib/payments/payment-session-reuse.mjs";
import { normalizeChannelRow } from "@/lib/payments/recharge-utils";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

const ACTIVE_SESSION_STATUSES: PaymentSessionStatus[] = ["pending", "processing"];
const INITIALIZATION_WAIT_ATTEMPTS = 8;
const INITIALIZATION_WAIT_MS = 250;
const SNPAY_UNVERIFIED_RESPONSE = "SNPAY_RESPONSE_SIGNATURE_INVALID";
const ORDER_SESSION_REVIEW_MESSAGE = "支付渠道尚未确认这次请求，请联系客服核实订单状态，避免重复付款。";

export const PAYMENT_SESSION_REUSE_IMPLEMENTED = true;

export class PaymentSessionError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PaymentSessionError";
    this.code = code;
  }
}

export type CreatePaymentSessionInput = {
  businessType: PaymentBusinessType;
  businessNo: string;
  channelCode: string;
  userId: string;
  /** Optional guest flag and auth email for authoritative trust-limit fallback. */
  isGuest?: boolean;
  userEmail?: string | null;
  accountCreatedAt?: string | null;
  clientIp?: string | null;
  clientDevice?: PaymentClientDevice;
  /** Optional pre-resolved customer fiat single-payment cap (CNY principal). */
  singleLimitCny?: number | null;
  /** Internal server-only canary context. Public callers must omit this. */
  mode?: "public" | "internal_canary";
};

export type PaymentSessionResponse = {
  sessionNo: string;
  status: "pending" | "processing";
  paymentType: "redirect" | "qrcode" | "address" | "deeplink";
  paymentUrl?: string;
  submitForm?: PaymentSubmitForm;
  providerExternalFeeDisclosure?: string;
  qrCodeUrl?: string;
  qrCodeValue?: string;
  deepLinkUrl?: string;
  clientDevice?: PaymentClientDevice;
  walletAddress?: string;
  network?: string;
  currency: PaymentCurrency;
  requestedAmount: number;
  feeAmount: number;
  payableAmount: number;
  expiresAt: string;
};

export type PaymentSessionStatusResponse = {
  sessionNo: string;
  businessType: string;
  businessNo: string | null;
  channel: string;
  status: PaymentSessionStatus;
  providerTransactionId: string | null;
  paidAt: string | null;
  expiresAt: string | null;
};

type BusinessRecord = {
  id: string;
  businessNo: string;
  userId: string;
  status: string;
  paymentStatus?: string | null;
  requestedAmount: number;
  feeAmount: number;
  payableAmount: number;
  currency: PaymentCurrency;
  channelCode?: string | null;
  expiresAt?: string | null;
  provider?: string | null;
};

type ReservedSession = {
  created: boolean;
  session: Record<string, unknown>;
};

export async function createPaymentSession(input: CreatePaymentSessionInput): Promise<PaymentSessionResponse> {
  const service = getRequiredServiceClient();
  const mode = input.mode ?? "public";
  if (mode !== "public" && mode !== "internal_canary") {
    throw new PaymentSessionError("PAYMENT_MODE_INVALID", "支付执行模式无效");
  }
  if (mode === "internal_canary" && process.env.SNPAY_CANARY_EXECUTION !== "YES") {
    throw new PaymentSessionError("CANARY_EXECUTION_NOT_AUTHORIZED", "未获得本地 canary 执行授权");
  }
  const businessType = normalizeBusinessType(input.businessType);
  const business = await loadBusinessRecord(service, businessType, input.businessNo, input.userId);
  if (businessType === "order") ensureBusinessCanCreatePayment(business);
  if (businessType === "recharge" && ["succeeded", "paid"].includes(business.status)) {
    throw new PaymentSessionError("BUSINESS_ALREADY_PAID", "业务单已支付，不能重复创建支付会话");
  }

  const channelCode = normalizeChannelCode(input.channelCode || business.channelCode);
  if (isDeprecatedPaymentMethod(channelCode)) {
    throw new PaymentSessionError("CHANNEL_DEPRECATED", "该支付渠道已停用，不再支持发起新支付，请选择其他支付方式");
  }
  if (businessType === "order") {
    if (business.expiresAt && isExpiredAt(business.expiresAt)) {
      throw new PaymentSessionError("BUSINESS_STATUS_INVALID", "订单支付已超时，请返回重新下单");
    }
    if (business.channelCode && business.channelCode !== channelCode) {
      throw new PaymentSessionError(
        "ORDER_CHANNEL_MISMATCH",
        "该订单已绑定原支付方式，不支持切换至其他外部支付渠道，请返回重新下单"
      );
    }
    if (isOnlineFiatChannel(channelCode)) {
      await assertNoUnverifiedSnpayOrderSession(service, business, channelCode);
    }
  } else if (businessType === "recharge" && business.channelCode && business.channelCode !== channelCode) {
    throw new PaymentSessionError(
      "RECHARGE_CHANNEL_MISMATCH",
      "该充值单已绑定原支付渠道，不支持跨渠道发起支付"
    );
  }
  const reusable = await getReusableSession(service, {
    businessType,
    business,
    channelCode,
    provider: businessType === "recharge" ? business.provider ?? undefined : undefined,
  });
  if (reusable) {
    ensureBusinessCanCreatePayment(business);
    const existing = await waitForInitializedSession(service, reusable);
    if (businessType === "recharge" && existing.status === "failed") {
      throw new PaymentSessionError("SESSION_FAILED_REQUIRES_REVIEW", FAILED_SESSION_REVIEW_MESSAGE);
    }
    const reusableSiteFeeRate = expectedSiteFeeRateForChannel(channelCode);
    if (businessType === "order" && business.currency === "CNY" && reusableSiteFeeRate > 0) {
      const existingFeeAmount = finiteNumber(existing.fee_amount);
      const existingPayableAmount = finiteNumber(existing.payable_amount);
      // Preserve legacy zero-site-fee sessions created prior to a channel site-fee change.
      const isLegacyZeroFeeSession =
        channelCode === "wechat"
        && Math.abs(existingFeeAmount) < 0.0001
        && Math.abs(existingPayableAmount - business.requestedAmount) < 0.0001;
      if (!isLegacyZeroFeeSession) {
        const breakdown = calculateSiteFeeBreakdown(business.requestedAmount, reusableSiteFeeRate);
        if (breakdown) {
          business.feeAmount = Number(breakdown.siteFee);
          business.payableAmount = Number(breakdown.apiPayable);
        }
      }
    }
    assertReusableSessionMatches(existing, { businessType, business, channelCode });
    return toSessionResponse(existing);
  }

  // Only CNY gateway recharge retries change. Never infer upstream non-creation
  // from missing provider_order_no, expiry, or the latest row alone.
  if (businessType === "recharge" && isLiuhaoyiPaymentMethod(channelCode)) {
    let failedQuery = service.from("payment_sessions").select("id")
      .eq("business_type", businessType).eq("business_id", business.id)
      .eq("business_no", business.businessNo).eq("user_id", business.userId)
      .eq("channel_code", channelCode).eq("status", "failed").limit(1);
    if (business.provider) failedQuery = failedQuery.eq("provider", business.provider);
    const { data: failed, error: failedError } = await failedQuery.maybeSingle();
    if (failedError) throw failedError;
    if (failed) throw new PaymentSessionError("SESSION_FAILED_REQUIRES_REVIEW", FAILED_SESSION_REVIEW_MESSAGE);
  }
  ensureBusinessCanCreatePayment(business);

  const latest = await getLatestMatchingSession(service, {
    businessType,
    business,
    channelCode,
    provider: businessType === "recharge" ? business.provider ?? undefined : undefined,
  });
  if (latest) {
    const latestStatus = normalizeSessionStatus(latest.status);
    if (latestStatus === "expired" || isExpiredAt(latest.expires_at)) {
      throw new PaymentSessionError("SESSION_EXPIRED", "原支付会话已过期，不能创建替代支付单");
    }
    if (latestStatus === "closed") {
      throw new PaymentSessionError("SESSION_CLOSED", "原支付会话已关闭，不能在同一笔业务单上重复拉起支付");
    }
  }

  const channel = await loadEnabledChannel(service, channelCode, mode === "internal_canary");
  if (
    isDeprecatedPaymentProvider(channel.provider)
    || (businessType === "recharge" && isDeprecatedPaymentProvider(business.provider))
  ) {
    throw new PaymentSessionError(
      "PROVIDER_DEPRECATED",
      "该支付通道（含六号易/币安占位）已停用新下单，请切换德云付（支付宝/微信）或其他可用渠道"
    );
  }
  if (mode === "internal_canary" && (channel.provider !== "snpay" || !["alipay", "wechat"].includes(channel.code))) {
    throw new PaymentSessionError("CANARY_CHANNEL_INVALID", "内部 canary 仅允许 SNPAY 支付宝或微信");
  }
  if (businessType === "recharge" && business.provider && channel.provider !== business.provider) {
    throw new PaymentSessionError("SESSION_IDENTITY_CONFLICT", "支付渠道与原充值单不一致，请联系客服。");
  }
  if (!channel.configured) {
    throw new PaymentSessionError("PROVIDER_NOT_CONFIGURED", "支付渠道尚未配置，无法创建真实支付会话。");
  }
  // Orders persist product principal in orders.total_amount; apply channel site fee
  // (e.g. 5% for alipay_invoice) only to the payment_session payable breakdown.
  if (businessType === "order" && business.currency === "CNY" && channel.feeRate > 0) {
    const breakdown = calculateSiteFeeBreakdown(business.requestedAmount, channel.feeRate);
    if (!breakdown) {
      throw new PaymentSessionError("AMOUNT_INVALID", "支付金额格式无效");
    }
    business.feeAmount = Number(breakdown.siteFee);
    business.payableAmount = Number(breakdown.apiPayable);
  }
  let effectiveSingleLimitCny =
    typeof input.singleLimitCny === "number" && Number.isFinite(input.singleLimitCny) && input.singleLimitCny > 0
      ? input.singleLimitCny
      : ONLINE_CNY_MAXIMUM;
  let resolvedTrustIsNewRestricted = false;
  if (business.currency === "CNY" && isOnlineFiatChannel(channel.code) && mode !== "internal_canary") {
    if (!(typeof input.singleLimitCny === "number" && Number.isFinite(input.singleLimitCny) && input.singleLimitCny > 0)) {
      const trustProfile = await resolveUserPaymentTrustProfile(service, {
        userId: input.userId,
        isGuest: input.isGuest,
        email: input.userEmail ?? null,
        accountCreatedAt: input.accountCreatedAt ?? null,
      }).catch(() => null);
      if (trustProfile) {
        if (businessType === "order" && trustProfile.blockFiatOrder) {
          throw new PaymentSessionError("ACCOUNT_FIAT_ORDER_BLOCKED", "当前账号暂不支持微信/支付宝在线支付，请联系客服处理或切换余额 / USDT 支付");
        }
        if (businessType === "recharge" && trustProfile.blockFiatRecharge) {
          throw new PaymentSessionError("ACCOUNT_FIAT_RECHARGE_BLOCKED", "当前账号暂不支持微信/支付宝在线充值，请联系客服处理或切换 USDT 渠道");
        }
        effectiveSingleLimitCny = trustProfile.singleLimitCny;
        resolvedTrustIsNewRestricted = trustProfile.newAccountRestricted;
      }
    }
  }
  if (channel.provider === "liuhaoyi") {
    if (business.currency !== "CNY") {
      throw new PaymentSessionError("LIUHAOYI_CURRENCY_INVALID", "支付宝/微信支付仅支持人民币订单");
    }
    try {
      assertLiuhaoyiAmountBreakdown(business.requestedAmount, business.feeAmount, business.payableAmount, effectiveSingleLimitCny);
    } catch (error) {
      throw new PaymentSessionError("LIUHAOYI_AMOUNT_LIMIT_EXCEEDED", getSafeErrorMessage(error, "支付宝/微信支付金额无效"));
    }
    if (!input.clientIp) {
      throw new PaymentSessionError("LIUHAOYI_CLIENT_IP_REQUIRED", "无法确认付款客户端 IP");
    }
  }
  if (channel.provider === "snpay") {
    if (business.currency !== "CNY") {
      throw new PaymentSessionError("SNPAY_CURRENCY_INVALID", "SNPAY 支付仅支持人民币订单");
    }
    if (!input.clientIp) {
      throw new PaymentSessionError("SNPAY_CLIENT_IP_REQUIRED", "无法确认付款客户端 IP");
    }
  }
  const capability = getPaymentProviderCapabilities(channel.provider);
  if (business.currency === "CNY" && isOnlineCnyOverLimit(business.requestedAmount, effectiveSingleLimitCny)) {
    throw new PaymentSessionError(
      "ONLINE_PAYMENT_LIMIT_EXCEEDED",
      formatOnlinePaymentLimitMessage(effectiveSingleLimitCny, { isNewAccountRestricted: resolvedTrustIsNewRestricted })
    );
  }
  if (channel.provider === "snpay") {
    const expectedFeeRate = expectedSiteFeeRateForChannel(channel.code);
    const expectedBreakdown = calculateSiteFeeBreakdown(business.requestedAmount, expectedFeeRate);
    const feeRateMismatch = Math.abs(channel.feeRate - expectedFeeRate) > 0.000001;
    const amountMismatch = !expectedBreakdown
      || Math.abs(business.feeAmount - Number(expectedBreakdown.siteFee)) > 0.0001
      || Math.abs(business.payableAmount - Number(expectedBreakdown.apiPayable)) > 0.0001;
    if (feeRateMismatch || amountMismatch) {
      throw new PaymentSessionError(
        "SNPAY_FEE_CONFIGURATION_INVALID",
        expectedFeeRate > 0 ? "支付渠道手续费配置与应付金额不匹配" : "支付平台手续费由收银台收取，本站不得重复加费"
      );
    }
  }
  const effectiveChannel = {
    ...channel,
    minimumAmount: channel.currency === "CNY" ? 0.01 : channel.minimumAmount,
    maximumAmount: channel.currency === "CNY"
      ? maxApiPayableForChannel(channel.code, effectiveSingleLimitCny)
      : channel.maximumAmount,
  };
  if (!providerSupportsChannel(capability, channel.code, business.currency)
    || !providerAmountWithinLimits(capability, effectiveChannel, business.payableAmount)) {
    throw new PaymentSessionError("PROVIDER_AMOUNT_OR_CHANNEL_UNSUPPORTED", "支付渠道不支持该金额或币种");
  }

  const sessionNo = generateSessionNo();
  const expiresAt = (() => {
    if (business.expiresAt) {
      if (businessType === "recharge") return business.expiresAt;
      const defaultExpiresAt = createPaymentExpiryWindow().expiresAt;
      const orderExpiryMs = Date.parse(business.expiresAt);
      const defaultExpiryMs = Date.parse(defaultExpiresAt);
      if (Number.isFinite(orderExpiryMs) && orderExpiryMs > Date.now()) {
        return new Date(Math.min(orderExpiryMs, defaultExpiryMs)).toISOString();
      }
      return defaultExpiresAt;
    }
    return createPaymentExpiryWindow().expiresAt;
  })();
  const providerNetwork =
    channel.code === "usdt_trc20" ? "TRON" : channel.code === "usdt_bep20" ? "BSC" : channel.network;

  const reserved = await reservePaymentSession(service, {
    sessionNo,
    businessType,
    business,
    channel,
    network: providerNetwork,
    expiresAt,
  });

  if (!reserved.created) {
    const existing = await waitForInitializedSession(service, reserved.session);
    if (businessType === "recharge" && existing.status === "failed") {
      throw new PaymentSessionError("SESSION_FAILED_REQUIRES_REVIEW", FAILED_SESSION_REVIEW_MESSAGE);
    }
    assertReusableSessionMatches(existing, { businessType, business, channelCode: channel.code, provider: channel.provider });
    return toSessionResponse(existing);
  }

  try {
    // An earlier request can fail while this request waits for the active-session slot.
    if (businessType === "order" && isOnlineFiatChannel(channel.code)) {
      await assertNoUnverifiedSnpayOrderSession(service, business, channel.code);
    }
    const providerResult = (await resolveProviderForNewPayment(channel).createPayment({
      sessionNo,
      businessType,
      businessNo: business.businessNo,
      userId: input.userId,
      channel,
      currency: business.currency,
      network: providerNetwork,
      requestedAmount: business.requestedAmount,
      feeAmount: business.feeAmount,
      payableAmount: business.payableAmount,
      expiresAt,
      clientIp: input.clientIp ?? undefined,
      clientDevice: input.clientDevice,
    })) as ProviderCreatePaymentResult;

    const { data, error } = await service
      .from("payment_sessions")
      .update({
        status: providerResult.status,
        payment_type: providerResult.paymentType,
        payment_url: providerResult.paymentUrl ?? providerResult.deepLinkUrl ?? null,
        qr_code_url: providerResult.qrCodeValue ?? providerResult.qrCodeUrl ?? null,
        wallet_address: providerResult.walletAddress ?? null,
        provider_order_no: providerResult.providerOrderNo ?? null,
        expires_at: expiresAt,
        metadata: { initializing: false, ...(providerResult.metadata ?? {}) },
        last_error: null,
      })
      .eq("session_no", sessionNo)
      .in("status", ACTIVE_SESSION_STATUSES)
      .select(sessionResponseSelect)
      .single();

    if (error) throw error;
    return toSessionResponse(data);
  } catch (error) {
    const failureCode = errorCode(error);
    const message = getSafeErrorMessage(error, "支付渠道创建支付失败");
    const snpayDiagnostics = channel.provider === "snpay" ? getSnpayBusinessErrorDiagnostics(error) : null;
    await service
      .from("payment_sessions")
      .update({
        status: "failed",
        last_error: message,
        metadata: channel.provider === "snpay"
          ? {
            ...(reserved.session.metadata && typeof reserved.session.metadata === "object"
              && !Array.isArray(reserved.session.metadata) ? reserved.session.metadata : {}),
            initializing: false,
            errorCode: failureCode,
            ...(snpayDiagnostics ?? {}),
          }
          : { initializing: false, errorCode: failureCode },
      })
      .eq("session_no", sessionNo)
      .neq("status", "paid");
    if (
      channel.provider === "snpay" &&
      [
        "SNPAY_API_REJECTED",
        "SNPAY_RESPONSE_SIGNATURE_INVALID",
        "SNPAY_RESPONSE_INVALID",
        "SNPAY_TIMEOUT",
        "SNPAY_NETWORK_ERROR",
        "SNPAY_HTTP_ERROR",
      ].includes(failureCode)
    ) {
      const providerMessageSafe =
        snpayDiagnostics && typeof snpayDiagnostics.providerBusinessMessageSafe === "string"
          ? snpayDiagnostics.providerBusinessMessageSafe
          : null;
      void import("@/lib/security/payment-security-alert")
        .then((mod) =>
          mod.recordUpstreamPaymentFailureAndAlert({
            provider: channel.provider,
            channelCode: channel.code,
            errorCode: failureCode,
            businessType,
            businessNo: business.businessNo,
            providerMessageSafe,
          })
        )
        .catch(() => undefined);
    }
    if (businessType === "order" && channel.provider === "snpay" && failureCode === SNPAY_UNVERIFIED_RESPONSE) {
      throw new PaymentSessionError("SESSION_FAILED_REQUIRES_REVIEW", ORDER_SESSION_REVIEW_MESSAGE);
    }
    throw error;
  }
}

export async function getPaymentSessionStatus(
  sessionNo: string,
  userId: string,
  isAdmin = false
): Promise<PaymentSessionStatusResponse> {
  const service = getRequiredServiceClient();
  const { data, error } = await service
    .from("payment_sessions")
    .select("id,session_no,business_type,business_no,channel_code,provider,provider_order_no,status,provider_transaction_id,paid_at,expires_at,user_id")
    .eq("session_no", sessionNo)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new PaymentSessionError("SESSION_NOT_FOUND", "支付会话不存在");
  if (!isAdmin && data.user_id !== userId) {
    throw new PaymentSessionError("SESSION_FORBIDDEN", "无权查看该支付会话");
  }

  let currentData = data;
  let status = normalizeSessionStatus(currentData.status);

  // Active fallback verification for SNPay when async callback is delayed or missed
  if (
    ["pending", "processing"].includes(status)
    && !isExpiredAt(currentData.expires_at)
    && currentData.provider === "snpay"
    && currentData.provider_order_no
    && process.env.SNPAY_RECONCILIATION_EXECUTE_ENABLED === "true"
  ) {
    try {
      const { reconcileSnpaySession } = await import("@/lib/payments/snpay-reconciliation-service");
      const rec = await reconcileSnpaySession({
        sessionId: String(currentData.id),
        execute: true,
        interactive: true,
      });
      if (rec.completed || rec.paid) {
        const refreshed = await service
          .from("payment_sessions")
          .select("id,session_no,business_type,business_no,channel_code,provider,provider_order_no,status,provider_transaction_id,paid_at,expires_at,user_id")
          .eq("session_no", sessionNo)
          .maybeSingle();
        if (!refreshed.error && refreshed.data) {
          currentData = refreshed.data;
          status = normalizeSessionStatus(currentData.status);
        }
      }
    } catch {
      // Best-effort active check; never break status polling
    }
  }

  if (["pending", "processing"].includes(status) && isExpiredAt(currentData.expires_at)) {
    const expiredAt = new Date().toISOString();
    const { error: expireError } = await service
      .from("payment_sessions")
      .update({ status: "expired", closed_at: expiredAt, last_error: "支付会话已过期" })
      .eq("session_no", sessionNo)
      .in("status", ACTIVE_SESSION_STATUSES);
    if (expireError) throw expireError;
    status = "expired";
    if (String(currentData.business_type) === "recharge" && isLiuhaoyiPaymentMethod(currentData.channel_code)) {
      const { error: rechargeExpireError } = await service
        .from("account_recharges")
        .update({ status: "expired", error_summary: "充值订单已过期" })
        .eq("recharge_no", currentData.business_no)
        .in("status", ["pending", "waiting_payment", "processing"]);
      if (rechargeExpireError) throw rechargeExpireError;
    }
  }

  return {
    sessionNo: String(currentData.session_no),
    businessType: String(currentData.business_type),
    businessNo: textOrNull(currentData.business_no),
    channel: String(currentData.channel_code),
    status,
    providerTransactionId: textOrNull(currentData.provider_transaction_id),
    paidAt: textOrNull(currentData.paid_at),
    expiresAt: textOrNull(currentData.expires_at),
  };
}

export async function closePaymentSession(sessionNo: string, userId: string) {
  const service = getRequiredServiceClient();
  const { data, error } = await service
    .from("payment_sessions")
    .select("id,session_no,status,user_id,provider,provider_order_no")
    .eq("session_no", sessionNo)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new PaymentSessionError("SESSION_NOT_FOUND", "支付会话不存在");
  if (data.user_id !== userId) throw new PaymentSessionError("SESSION_FORBIDDEN", "无权关闭该支付会话");
  if (data.status === "paid") throw new PaymentSessionError("SESSION_PAID", "已支付会话不能关闭");
  if (data.status === "closed" || data.status === "expired") {
    return { closed: true, status: data.status as PaymentSessionStatus };
  }

  if (data.provider && data.provider_order_no) {
    const capabilities = getPaymentProviderCapabilities(data.provider);
    if (!capabilities.supportsClose) {
      throw new PaymentSessionError(
        "SESSION_CLOSE_UNSUPPORTED",
        "当前支付通道不支持单独关闭支付会话，请直接完成支付或取消原订单"
      );
    }
    await resolveProviderForExistingSession(data).closePayment(data.provider_order_no);
  }

  const { error: updateError } = await service
    .from("payment_sessions")
    .update({ status: "closed", closed_at: new Date().toISOString() })
    .eq("id", data.id)
    .in("status", ["pending", "processing", "failed"]);

  if (updateError) throw updateError;
  return { closed: true, status: "closed" as PaymentSessionStatus };
}

const sessionResponseSelect =
  "session_no,business_type,business_id,business_no,user_id,status,payment_type,payment_url,qr_code_url,wallet_address,network,currency,requested_amount,fee_amount,payable_amount,expires_at,metadata,provider,channel_code";

async function reservePaymentSession(
  service: SupabaseClient,
  input: {
    sessionNo: string;
    businessType: "order" | "recharge";
    business: BusinessRecord;
    channel: PaymentChannel;
    network?: string;
    expiresAt: string;
  }
): Promise<ReservedSession> {
  const { data, error } = await service.rpc("reserve_payment_session", {
    p_session_no: input.sessionNo,
    p_business_type: input.businessType,
    p_business_id: input.business.id,
    p_business_no: input.business.businessNo,
    p_user_id: input.business.userId,
    p_channel_code: input.channel.code,
    p_provider: input.channel.provider,
    p_currency: input.business.currency,
    p_network: input.network ?? null,
    p_requested_amount: input.business.requestedAmount,
    p_fee_amount: input.business.feeAmount,
    p_payable_amount: input.business.payableAmount,
    p_expires_at: input.expiresAt,
  });

  if (!error && data && typeof data === "object") {
    const result = data as { created?: unknown; session?: unknown; blocked?: unknown; blockCode?: unknown; retryGuardVersion?: unknown };
    const guardedRecharge = input.businessType === "recharge" && isLiuhaoyiPaymentMethod(input.channel.code);
    if (guardedRecharge && result.blocked === true) {
      if (result.blockCode === "SESSION_FAILED_REQUIRES_REVIEW") {
        throw new PaymentSessionError("SESSION_FAILED_REQUIRES_REVIEW", FAILED_SESSION_REVIEW_MESSAGE);
      }
      const code = ["BUSINESS_ALREADY_PAID", "BUSINESS_STATUS_INVALID", "SESSION_IDENTITY_CONFLICT"].includes(String(result.blockCode))
        ? String(result.blockCode) : "SESSION_RECHARGE_GUARD_NOT_READY";
      throw new PaymentSessionError(code, "支付会话无法安全创建，请刷新充值记录或联系客服。");
    }
    if (guardedRecharge && result.retryGuardVersion !== 1) {
      throw new PaymentSessionError("SESSION_RECHARGE_GUARD_NOT_READY", "支付会话安全保护尚未就绪，请联系客服。");
    }
    if (result.session && typeof result.session === "object") {
      return { created: result.created === true, session: result.session as Record<string, unknown> };
    }
  }

  if (error && !isMissingFunction(error)) throw error;
  if (input.businessType === "recharge" && isLiuhaoyiPaymentMethod(input.channel.code)) {
    throw new PaymentSessionError("SESSION_RECHARGE_GUARD_NOT_READY", "支付会话安全保护尚未就绪，请联系客服。");
  }
  return reservePaymentSessionFallback(service, input);
}

async function reservePaymentSessionFallback(
  service: SupabaseClient,
  input: {
    sessionNo: string;
    businessType: "order" | "recharge";
    business: BusinessRecord;
    channel: PaymentChannel;
    network?: string;
    expiresAt: string;
  }
): Promise<ReservedSession> {
  await expireStaleSessions(service, input.businessType, input.business.id);
  const payload = {
    session_no: input.sessionNo,
    business_type: input.businessType,
    business_id: input.business.id,
    business_no: input.business.businessNo,
    user_id: input.business.userId,
    channel_code: input.channel.code,
    provider: input.channel.provider,
    currency: input.business.currency,
    network: input.network ?? null,
    requested_amount: input.business.requestedAmount,
    fee_amount: input.business.feeAmount,
    payable_amount: input.business.payableAmount,
    status: "processing",
    payment_type: "redirect",
    expires_at: input.expiresAt,
    metadata: { initializing: true },
  };
  const { data, error } = await service.from("payment_sessions").insert(payload).select(sessionResponseSelect).single();
  if (!error && data) return { created: true, session: data };
  if (!isUniqueViolation(error)) throw error;

  const existing = await getReusableSession(service, {
    businessType: input.businessType,
    business: input.business,
    channelCode: input.channel.code,
    provider: input.channel.provider,
  });
  if (!existing) throw error;
  return { created: false, session: existing };
}

async function waitForInitializedSession(service: SupabaseClient, initial: Record<string, unknown>) {
  let current = initial;
  for (let attempt = 0; attempt < INITIALIZATION_WAIT_ATTEMPTS; attempt += 1) {
    if (!isInitializing(current)) return current;
    await delay(INITIALIZATION_WAIT_MS);
    const { data, error } = await service
      .from("payment_sessions")
      .select(sessionResponseSelect)
      .eq("session_no", String(current.session_no))
      .maybeSingle();
    if (error) throw error;
    if (data) current = data;
  }
  return current;
}

function isInitializing(row: Record<string, unknown>) {
  const metadata = row.metadata && typeof row.metadata === "object" ? (row.metadata as Record<string, unknown>) : {};
  return metadata.initializing === true;
}

function getRequiredServiceClient() {
  const service = getSupabaseServiceRoleClient();
  if (!service) {
    throw new PaymentSessionError("SERVICE_ROLE_NOT_CONFIGURED", "服务端支付密钥未配置，无法执行可信支付操作。");
  }
  return service;
}

function normalizeBusinessType(value: PaymentBusinessType): "order" | "recharge" {
  if (value === "order") return "order";
  if (value === "recharge" || value === "account_recharge") return "recharge";
  throw new PaymentSessionError("BUSINESS_TYPE_INVALID", "支付业务类型不支持");
}

async function loadBusinessRecord(
  service: SupabaseClient,
  businessType: "order" | "recharge",
  businessNo: string,
  userId: string
): Promise<BusinessRecord> {
  const normalizedNo = businessNo.trim();
  if (!normalizedNo) throw new PaymentSessionError("BUSINESS_NO_REQUIRED", "缺少业务单号");

  if (businessType === "order") {
    const { data, error } = await service
      .from("orders")
      .select("id,order_no,user_id,status,payment_status,payment_method,payment_expires_at,total_amount,currency")
      .eq("order_no", normalizedNo)
      .maybeSingle();
    if (error) throw error;
    if (!data || data.user_id !== userId) {
      throw new PaymentSessionError("BUSINESS_NOT_FOUND", "订单不存在或无权支付");
    }
    return {
      id: String(data.id),
      businessNo: String(data.order_no),
      userId: String(data.user_id),
      status: String(data.status),
      paymentStatus: textOrNull(data.payment_status),
      requestedAmount: finiteNumber(data.total_amount),
      feeAmount: 0,
      payableAmount: finiteNumber(data.total_amount),
      currency: data.currency === "USDT" ? "USDT" : "CNY",
      channelCode: textOrNull(data.payment_method),
      expiresAt: textOrNull(data.payment_expires_at),
    };
  }

  const { data, error } = await service
    .from("account_recharges")
    .select("id,recharge_no,user_id,status,amount,requested_amount,fee_amount,payable_amount,currency,channel_code,channel,expires_at,provider")
    .eq("recharge_no", normalizedNo)
    .maybeSingle();
  if (error) throw error;
  if (!data || data.user_id !== userId) {
    throw new PaymentSessionError("BUSINESS_NOT_FOUND", "充值单不存在或无权支付");
  }

  return {
    id: String(data.id),
    businessNo: String(data.recharge_no),
    userId: String(data.user_id),
    status: String(data.status),
    requestedAmount: finiteNumber(data.requested_amount ?? data.amount),
    feeAmount: finiteNumber(data.fee_amount),
    payableAmount: finiteNumber(data.payable_amount),
    currency: data.currency === "USDT" ? "USDT" : "CNY",
    channelCode: textOrNull(data.channel_code ?? data.channel),
    expiresAt: textOrNull(data.expires_at),
    provider: textOrNull(data.provider),
  };
}

function ensureBusinessCanCreatePayment(record: BusinessRecord) {
  if (record.paymentStatus === "paid" || record.status === "paid") {
    throw new PaymentSessionError("BUSINESS_ALREADY_PAID", "业务单已支付，不能重复创建支付会话");
  }
  if (["cancelled", "closed", "expired", "refunded", "failed"].includes(record.status)) {
    throw new PaymentSessionError("BUSINESS_STATUS_INVALID", "当前业务单状态不允许创建支付会话");
  }
  if (isLiuhaoyiPaymentMethod(record.channelCode) && isExpiredAt(record.expiresAt)) {
    throw new PaymentSessionError("BUSINESS_STATUS_INVALID", "充值订单已过期，不能继续使用原支付单");
  }
  if (record.payableAmount <= 0) throw new PaymentSessionError("AMOUNT_INVALID", "支付金额无效");
}

function isExpiredAt(value: unknown) {
  const expiresAt = Date.parse(String(value ?? ""));
  return Number.isFinite(expiresAt) && expiresAt <= Date.now();
}

async function expireStaleSessions(service: SupabaseClient, businessType: string, businessId: string) {
  await service
    .from("payment_sessions")
    .update({ status: "expired", closed_at: new Date().toISOString() })
    .eq("business_type", businessType)
    .eq("business_id", businessId)
    .in("status", ACTIVE_SESSION_STATUSES)
    .lt("expires_at", new Date().toISOString());
}

type ReusableSessionIdentity = {
  businessType: "order" | "recharge";
  business: BusinessRecord;
  channelCode: string;
  provider?: string;
};

async function assertNoUnverifiedSnpayOrderSession(
  service: SupabaseClient,
  business: BusinessRecord,
  channelCode: string,
) {
  const { data, error } = await service.from("payment_sessions").select("id")
    .eq("business_type", "order")
    .eq("business_id", business.id)
    .eq("business_no", business.businessNo)
    .eq("user_id", business.userId)
    .eq("channel_code", channelCode)
    .eq("provider", "snpay")
    .eq("status", "failed")
    .contains("metadata", { errorCode: SNPAY_UNVERIFIED_RESPONSE })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (data) throw new PaymentSessionError("SESSION_FAILED_REQUIRES_REVIEW", ORDER_SESSION_REVIEW_MESSAGE);
}

async function getReusableSession(service: SupabaseClient, identity: ReusableSessionIdentity) {
  let query = service
    .from("payment_sessions")
    .select(sessionResponseSelect)
    .eq("business_type", identity.businessType)
    .eq("business_id", identity.business.id)
    .eq("business_no", identity.business.businessNo)
    .eq("user_id", identity.business.userId)
    .eq("channel_code", identity.channelCode)
    .in("status", ACTIVE_SESSION_STATUSES)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1);
  if (identity.provider) query = query.eq("provider", identity.provider);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return data;
}

async function getLatestMatchingSession(service: SupabaseClient, identity: ReusableSessionIdentity) {
  let query = service
    .from("payment_sessions")
    .select(sessionResponseSelect)
    .eq("business_type", identity.businessType)
    .eq("business_id", identity.business.id)
    .eq("business_no", identity.business.businessNo)
    .eq("user_id", identity.business.userId)
    .eq("channel_code", identity.channelCode)
    .order("created_at", { ascending: false })
    .limit(1);
  if (identity.provider) query = query.eq("provider", identity.provider);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return data;
}

function assertReusableSessionMatches(row: Record<string, unknown>, identity: ReusableSessionIdentity) {
  const matches = isReusablePaymentSession(row, {
    businessType: identity.businessType,
    businessId: identity.business.id,
    businessNo: identity.business.businessNo,
    userId: identity.business.userId,
    channelCode: identity.channelCode,
    provider: identity.provider,
  });
  if (!matches) {
    throw new PaymentSessionError("SESSION_REUSE_MISMATCH", "现有支付会话与当前业务不匹配，请刷新后重试");
  }
}

function normalizeChannelCode(value: string | null | undefined) {
  const channelCode = String(value ?? "").trim().toLowerCase();
  if (!channelCode) throw new PaymentSessionError("CHANNEL_REQUIRED", "缺少支付渠道");
  if (!isKnownPaymentChannelCode(channelCode)) {
    throw new PaymentSessionError("CHANNEL_INVALID", "支付渠道不支持");
  }
  return channelCode;
}

async function loadEnabledChannel(service: SupabaseClient, code: string | null | undefined, allowDisabledCanary = false): Promise<PaymentChannel> {
  const channelCode = normalizeChannelCode(code);

  let query = service
    .from("payment_channels")
    .select("channel,code,enabled,display_name,currency,network,min_amount,minimum_amount,fee_rate,provider,provider_name,sort_order,configured,provider_config,public_config")
    .or(`code.eq.${channelCode},channel.eq.${channelCode}`);
  if (!allowDisabledCanary) query = query.eq("enabled", true);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  const channel = data ? normalizeChannelRow(data as Record<string, unknown>) : null;
  const canaryBypass = allowDisabledCanary
    && process.env.SNPAY_CANARY_EXECUTION === "YES"
    && channel?.provider === "snpay"
    && ["alipay", "wechat"].includes(channel.code);
  if (!channel || (!channel.enabled && !canaryBypass)) throw new PaymentSessionError("CHANNEL_DISABLED", "支付渠道未启用或不存在");

  channel.configured = data?.configured === true || hasProviderConfig(data?.provider_config);
  return channel;
}

/** Server-only adapter entrypoint; never import this from a route or client module. */
export async function createPaymentSessionForInternalCanary(input: Omit<CreatePaymentSessionInput, "mode">) {
  if (process.env.SNPAY_CANARY_EXECUTION !== "YES") {
    throw new PaymentSessionError("CANARY_EXECUTION_NOT_AUTHORIZED", "未获得本地 canary 执行授权");
  }
  return createPaymentSession({ ...input, mode: "internal_canary" });
}

function toSessionResponse(row: Record<string, unknown>): PaymentSessionResponse {
  const metadata = row.metadata && typeof row.metadata === "object"
    ? row.metadata as Record<string, unknown>
    : {};
  const providerName = textOrUndefined(row.provider);
  const artifact = providerName === "snpay"
    ? normalizeSnpaySessionPresentation({
        paymentType: normalizePaymentType(row.payment_type),
        paymentUrl: textOrUndefined(row.payment_url),
        qrCodeUrl: textOrUndefined(row.qr_code_url),
      })
    : normalizeLiuhaoyiSessionPresentation({
        provider: providerName,
        channelCode: textOrUndefined(row.channel_code),
        paymentType: normalizePaymentType(row.payment_type),
        paymentUrl: textOrUndefined(row.payment_url),
        qrCodeUrl: textOrUndefined(row.qr_code_url),
      });
  const submitForm = row.provider === "liuhaoyi" && metadata.checkoutMode === "submit"
    ? normalizeLiuhaoyiSubmitForm(metadata.submitForm)
    : null;
  const validSubmitForm = submitForm && (row.channel_code === "wechat" || row.channel_code === "alipay")
    && submitForm.fields.out_trade_no === row.session_no
    && submitForm.fields.type === (row.channel_code === "wechat" ? "wxpay" : "alipay")
    && Number(submitForm.fields.money) === finiteNumber(row.payable_amount)
    ? submitForm
    : undefined;
  return {
    sessionNo: String(row.session_no),
    status: normalizeSessionStatus(row.status) === "processing" ? "processing" : "pending",
    paymentType: artifact.paymentType,
    paymentUrl: artifact.paymentUrl,
    submitForm: validSubmitForm,
    providerExternalFeeDisclosure: typeof row.provider === "string"
      ? getPaymentProviderCapabilities(row.provider as PaymentChannel["provider"]).providerExternalFeeDisclosure ?? undefined
      : undefined,
    qrCodeUrl: artifact.qrCodeUrl,
    qrCodeValue: artifact.qrCodeValue,
    deepLinkUrl: artifact.deepLinkUrl,
    clientDevice: normalizeClientDevice(metadata.clientDevice),
    walletAddress: textOrUndefined(row.wallet_address),
    network: textOrUndefined(row.network),
    currency: row.currency === "USDT" ? "USDT" : "CNY",
    requestedAmount: finiteNumber(row.requested_amount),
    feeAmount: finiteNumber(row.fee_amount),
    payableAmount: finiteNumber(row.payable_amount),
    expiresAt: String(row.expires_at ?? ""),
  };
}

function normalizeSessionStatus(value: unknown): PaymentSessionStatus {
  return ["pending", "processing", "paid", "failed", "expired", "closed"].includes(String(value))
    ? (String(value) as PaymentSessionStatus)
    : "pending";
}

function normalizePaymentType(value: unknown): "redirect" | "qrcode" | "address" | "deeplink" {
  return value === "qrcode" || value === "address" || value === "deeplink" ? value : "redirect";
}

function normalizeClientDevice(value: unknown): PaymentClientDevice | undefined {
  return ["pc", "mobile", "wechat", "alipay"].includes(String(value))
    ? String(value) as PaymentClientDevice
    : undefined;
}

function generateSessionNo() {
  const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const random = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `PS${stamp}${random}`;
}

function hasProviderConfig(value: unknown) {
  return Boolean(value && typeof value === "object" && Object.keys(value as Record<string, unknown>).length > 0);
}

function finiteNumber(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function textOrNull(value: unknown) {
  return typeof value === "string" && value.trim() ? value : null;
}

function textOrUndefined(value: unknown) {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function isMissingFunction(error: unknown) {
  return /reserve_payment_session|PGRST202|42883|schema cache/i.test(getSafeErrorMessage(error, ""));
}

function isUniqueViolation(error: unknown) {
  return Boolean(error && typeof error === "object" && (error as { code?: unknown }).code === "23505");
}

function errorCode(error: unknown) {
  if (error instanceof PaymentSessionError) return error.code;
  if (error && typeof error === "object" && typeof (error as { code?: unknown }).code === "string") {
    return String((error as { code?: unknown }).code);
  }
  return "PAYMENT_CREATE_FAILED";
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
