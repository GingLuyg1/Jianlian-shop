import "server-only";

import { createHash, randomUUID } from "crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { isOnlineFiatChannel } from "@/lib/payments/online-payment-policy.mjs";
import { getTrustedClientIp } from "@/lib/security/client-ip";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { resolveUserPaymentTrustProfile, type CustomerTrustProfile } from "@/lib/risk/customer-trust-service";

export type RiskBusinessType = "account" | "login" | "order" | "inventory" | "payment" | "recharge" | "refund" | "delivery";
export type RiskLevel = "low" | "medium" | "high" | "critical";
export type RiskAction = "allow" | "allow_with_monitoring" | "require_review" | "temporarily_block" | "deny";

export type RiskRuleCode =
  | "ACCOUNT_RECENTLY_CREATED_HIGH_VALUE"
  | "ACCOUNT_RESTRICTED_HIGH_RISK_ACTION"
  | "ORDER_UNPAID_BURST"
  | "ORDER_LARGE_QUANTITY"
  | "ORDER_SKU_REPEATED_RESERVATION"
  | "PAYMENT_SESSION_BURST"
  | "PAYMENT_CHANNEL_SWITCHING"
  | "PAYMENT_DUPLICATE_PROVIDER_TRADE"
  | "RECHARGE_REQUEST_BURST"
  | "RECHARGE_DUPLICATE_CLIENT_REQUEST"
  | "REFUND_REQUEST_BURST"
  | "REFUND_RATIO_HIGH"
  | "REFUND_DELIVERED_DIGITAL"
  | "SOURCE_SHARED_BY_ACCOUNTS"
  | "AML_FIAT_STRUCTURING_BURST"
  | "AML_FIAT_NEW_ACCOUNT_DAILY_LIMIT"
  | "AML_FIAT_WEEKLY_CUMULATIVE_LIMIT"
  | "AML_FIAT_SHARED_IP_MULTI_ACCOUNT"
  | "AML_FIAT_UNPAID_BURST"
  | "AML_FIAT_GLOBAL_SURGE"
  | "PROXY_PAY_MULTI_BUYER"
  | "CROSS_ACCOUNT_SAME_BUYER";

export const AML_STRUCTURING_BLOCK_MESSAGE = "账号高频拆单充值，联系客服处理解决";
export const PAYMENT_UNPAID_BURST_BLOCK_MESSAGE =
  "检测到短时间内多次拉起支付但未完成付款，为保护支付通道稳定已临时限制，请先完成已有待支付订单或 15 分钟后再试。";
export const AML_FIAT_30M_COUNT_THRESHOLD = 3;
export const AML_FIAT_30M_STRUCTURING_MIN_AMOUNT = 300;
export const AML_FIAT_30M_SMALL_TX_COUNT_THRESHOLD = 6;
export const AML_FIAT_30M_WHITELIST_COUNT_THRESHOLD = 10;
export const AML_FIAT_30M_WHITELIST_SMALL_TX_COUNT_THRESHOLD = 15;
export const AML_FIAT_WHITELIST_BASE_SINGLE_LIMIT_CNY = 500; // Matches TRUST_L0_REGISTERED_LIMIT_CNY
export const AML_FIAT_1H_AMOUNT_THRESHOLD = 1000;
export const AML_FIAT_NEW_ACCOUNT_24H_LIMIT = 1000;
export const AML_FIAT_7D_CUMULATIVE_LIMIT = 2000;
export const AML_FIAT_SHARED_IP_ACCOUNTS_THRESHOLD = 6;
export const AML_FIAT_15M_UNPAID_THRESHOLD = 6;
export const AML_FIAT_15M_IP_UNPAID_THRESHOLD = 18;
export const AML_FIAT_ACTIVE_UNPAID_SESSIONS_LIMIT = 4;
export const AML_FIAT_ACTIVE_IP_UNPAID_SESSIONS_LIMIT = 12;
export const AML_FIAT_1H_UNPAID_SESSIONS_LIMIT = 10;
export const AML_FIAT_1H_IP_UNPAID_SESSIONS_LIMIT = 30;
export const AML_FIAT_GLOBAL_5M_COUNT_THRESHOLD = 25;
export const AML_FIAT_GLOBAL_5M_ACCOUNTS_THRESHOLD = 15;
export const AML_FIAT_GLOBAL_5M_EXTREME_THRESHOLD = 50;
export const AML_FIAT_GLOBAL_15M_UNPAID_MIN_SESSIONS = 25;
export const AML_FIAT_GLOBAL_15M_UNPAID_RATIO = 0.9;
const FIAT_ORDER_METHODS = ["alipay", "alipay_invoice", "wechat", "wechat_pay"];
const FIAT_RECHARGE_CHANNELS = ["alipay", "alipay_invoice", "wechat"];
const EXTERNAL_FIAT_PROVIDERS = ["snpay", "liuhaoyi"];

export type RiskEvaluationInput = {
  supabase: SupabaseClient;
  request?: Request;
  userId?: string | null;
  businessType: RiskBusinessType;
  businessId?: string | null;
  requestId?: string | null;
  accountCreatedAt?: string | null;
  orderAmount?: number | null;
  currency?: string | null;
  paymentChannel?: string | null;
  productId?: string | null;
  skuId?: string | null;
  quantity?: number | null;
  customerEmail?: string | null;
  riskContext?: Record<string, unknown>;
  trustProfile?: CustomerTrustProfile | null;
  failClosed?: boolean;
};

export type RiskRuleHit = {
  rule_code: RiskRuleCode;
  weight: number;
  window_seconds: number;
  threshold: number;
  summary: string;
};

export type RiskEvaluationResult = {
  risk_level: RiskLevel;
  risk_score: number;
  matched_rules: RiskRuleHit[];
  recommended_action: RiskAction;
  review_required: boolean;
  expires_at: string | null;
  event_id?: string | null;
  request_id: string;
};

type CountQuery = {
  table: string;
  userId?: string | null;
  column?: string;
  value?: string | null;
  statuses?: string[];
  createdColumn?: string;
  windowSeconds: number;
};

export const RISK_RULES: Record<RiskRuleCode, Omit<RiskRuleHit, "summary"> & { enabled: boolean }> = {
  ACCOUNT_RECENTLY_CREATED_HIGH_VALUE: { rule_code: "ACCOUNT_RECENTLY_CREATED_HIGH_VALUE", enabled: true, weight: 35, window_seconds: 86400, threshold: 1 },
  ACCOUNT_RESTRICTED_HIGH_RISK_ACTION: { rule_code: "ACCOUNT_RESTRICTED_HIGH_RISK_ACTION", enabled: true, weight: 70, window_seconds: 300, threshold: 1 },
  ORDER_UNPAID_BURST: { rule_code: "ORDER_UNPAID_BURST", enabled: true, weight: 60, window_seconds: 900, threshold: 5 },
  ORDER_LARGE_QUANTITY: { rule_code: "ORDER_LARGE_QUANTITY", enabled: true, weight: 30, window_seconds: 300, threshold: 50 },
  ORDER_SKU_REPEATED_RESERVATION: { rule_code: "ORDER_SKU_REPEATED_RESERVATION", enabled: true, weight: 30, window_seconds: 1800, threshold: 3 },
  PAYMENT_SESSION_BURST: { rule_code: "PAYMENT_SESSION_BURST", enabled: true, weight: 60, window_seconds: 900, threshold: 6 },
  PAYMENT_CHANNEL_SWITCHING: { rule_code: "PAYMENT_CHANNEL_SWITCHING", enabled: true, weight: 35, window_seconds: 1800, threshold: 4 },
  PAYMENT_DUPLICATE_PROVIDER_TRADE: { rule_code: "PAYMENT_DUPLICATE_PROVIDER_TRADE", enabled: true, weight: 95, window_seconds: 86400, threshold: 1 },
  RECHARGE_REQUEST_BURST: { rule_code: "RECHARGE_REQUEST_BURST", enabled: true, weight: 60, window_seconds: 1800, threshold: 5 },
  RECHARGE_DUPLICATE_CLIENT_REQUEST: { rule_code: "RECHARGE_DUPLICATE_CLIENT_REQUEST", enabled: true, weight: 45, window_seconds: 86400, threshold: 1 },
  REFUND_REQUEST_BURST: { rule_code: "REFUND_REQUEST_BURST", enabled: true, weight: 40, window_seconds: 86400, threshold: 3 },
  REFUND_RATIO_HIGH: { rule_code: "REFUND_RATIO_HIGH", enabled: true, weight: 35, window_seconds: 2592000, threshold: 1 },
  REFUND_DELIVERED_DIGITAL: { rule_code: "REFUND_DELIVERED_DIGITAL", enabled: true, weight: 30, window_seconds: 2592000, threshold: 1 },
  SOURCE_SHARED_BY_ACCOUNTS: { rule_code: "SOURCE_SHARED_BY_ACCOUNTS", enabled: true, weight: 20, window_seconds: 86400, threshold: 3 },
  AML_FIAT_STRUCTURING_BURST: { rule_code: "AML_FIAT_STRUCTURING_BURST", enabled: true, weight: 75, window_seconds: 1800, threshold: AML_FIAT_30M_COUNT_THRESHOLD },
  AML_FIAT_NEW_ACCOUNT_DAILY_LIMIT: { rule_code: "AML_FIAT_NEW_ACCOUNT_DAILY_LIMIT", enabled: true, weight: 75, window_seconds: 86400, threshold: AML_FIAT_NEW_ACCOUNT_24H_LIMIT },
  AML_FIAT_WEEKLY_CUMULATIVE_LIMIT: { rule_code: "AML_FIAT_WEEKLY_CUMULATIVE_LIMIT", enabled: true, weight: 75, window_seconds: 604800, threshold: AML_FIAT_7D_CUMULATIVE_LIMIT },
  AML_FIAT_SHARED_IP_MULTI_ACCOUNT: { rule_code: "AML_FIAT_SHARED_IP_MULTI_ACCOUNT", enabled: true, weight: 90, window_seconds: 86400, threshold: AML_FIAT_SHARED_IP_ACCOUNTS_THRESHOLD },
  AML_FIAT_UNPAID_BURST: { rule_code: "AML_FIAT_UNPAID_BURST", enabled: true, weight: 70, window_seconds: 900, threshold: AML_FIAT_15M_UNPAID_THRESHOLD },
  AML_FIAT_GLOBAL_SURGE: { rule_code: "AML_FIAT_GLOBAL_SURGE", enabled: true, weight: 75, window_seconds: 300, threshold: AML_FIAT_GLOBAL_5M_COUNT_THRESHOLD },
  PROXY_PAY_MULTI_BUYER: { rule_code: "PROXY_PAY_MULTI_BUYER", enabled: true, weight: 75, window_seconds: 2592000, threshold: 2 },
  CROSS_ACCOUNT_SAME_BUYER: { rule_code: "CROSS_ACCOUNT_SAME_BUYER", enabled: true, weight: 55, window_seconds: 2592000, threshold: 2 },
};

const ORDER_RISK_WHITELIST_BUSINESS_TYPES = new Set<RiskBusinessType>(["order", "payment", "recharge"]);
const ACTIVE_ADMIN_LEVELS = new Set(["admin", "super_admin"]);
const RESTRICTED_RISK_STATUSES = new Set(["high_risk", "blocked", "restricted"]);

/**
 * Determine whether an account qualifies for the relaxed 30-minute fiat structuring count
 * threshold granted to explicitly admin-vetted customers.
 *
 * Strictly fail-closed positive allowlist — requires ALL of:
 * 1. Registered (non-guest) account (`trustProfile.isGuest !== true`).
 * 2. Explicit positive admin trust grant: `bypassNewAccountRisk === true` OR an elevated
 *    `customSingleLimitCny > TRUST_L0_REGISTERED_LIMIT_CNY (500)`.
 * 3. No explicit admin cap reduction (`customSingleLimitCny < 500` is restrictive, never trusted).
 * 4. No negative flags: `!blockFiatOrder`, `!blockFiatRecharge`.
 * 5. Positive status allowlist: neither `trustProfile.riskStatus` nor DB `profiles.risk_status`
 *    may be anything other than `"normal"` (blocks `watch`, `high_risk`, `blocked`, `restricted`, etc.),
 *    and DB `profiles.account_status` (when present) must be `"active"`.
 */
export function isAdminTrustedFiatWhitelist(
  trustProfile: Partial<CustomerTrustProfile> | null | undefined,
  profileRiskStatus?: string | null,
  profileAccountStatus?: string | null
): boolean {
  if (!trustProfile) return false;
  if (trustProfile.isGuest === true) return false;
  if (trustProfile.blockFiatOrder === true || trustProfile.blockFiatRecharge === true) {
    return false;
  }

  const trustRisk = typeof trustProfile.riskStatus === "string"
    ? trustProfile.riskStatus.trim().toLowerCase()
    : "";
  const dbRisk = typeof profileRiskStatus === "string"
    ? profileRiskStatus.trim().toLowerCase()
    : "";
  if ((trustRisk && trustRisk !== "normal") || (dbRisk && dbRisk !== "normal")) {
    return false;
  }

  const dbAccountStatus = typeof profileAccountStatus === "string"
    ? profileAccountStatus.trim().toLowerCase()
    : "";
  if (dbAccountStatus && dbAccountStatus !== "active") {
    return false;
  }

  const customLimit = trustProfile.customSingleLimitCny;
  const hasValidCustomLimit = typeof customLimit === "number" && Number.isFinite(customLimit);
  if (hasValidCustomLimit && customLimit < AML_FIAT_WHITELIST_BASE_SINGLE_LIMIT_CNY) {
    return false;
  }

  const hasElevatedCustomLimit =
    hasValidCustomLimit && customLimit > AML_FIAT_WHITELIST_BASE_SINGLE_LIMIT_CNY;
  return trustProfile.bypassNewAccountRisk === true || hasElevatedCustomLimit;
}

export async function isActiveRiskWhitelistedAdmin(
  supabase: SupabaseClient,
  userId?: string | null
): Promise<boolean> {
  const normalizedUserId = typeof userId === "string" ? userId.trim() : "";
  if (!normalizedUserId) return false;

  try {
    const reader = getSupabaseServiceRoleClient() ?? supabase;
    const { data, error } = await reader
      .from("admin_users")
      .select("user_id,admin_level,status")
      .eq("user_id", normalizedUserId)
      .maybeSingle();

    if (error || !data) return false;
    const row = data as { admin_level?: unknown; status?: unknown };
    return row.status === "active" && ACTIVE_ADMIN_LEVELS.has(String(row.admin_level ?? ""));
  } catch {
    // Fail closed: never bypass risk checks when admin_users lookup fails.
    return false;
  }
}

export async function evaluateRisk(input: RiskEvaluationInput): Promise<RiskEvaluationResult> {
  const requestId = normalizeRequestId(input.requestId);
  try {
    if (
      input.userId &&
      ORDER_RISK_WHITELIST_BUSINESS_TYPES.has(input.businessType) &&
      (await isActiveRiskWhitelistedAdmin(input.supabase, input.userId))
    ) {
      return {
        risk_level: "low",
        risk_score: 0,
        matched_rules: [],
        recommended_action: "allow",
        review_required: false,
        expires_at: null,
        request_id: requestId,
      };
    }

    const matchedRules = await matchRiskRules(input);
    const riskScore = Math.min(100, matchedRules.reduce((sum, rule) => sum + rule.weight, 0));
    const riskLevel = scoreToLevel(riskScore, matchedRules);
    const recommendedAction = actionForLevel(riskLevel, input.businessType);
    const result: RiskEvaluationResult = {
      risk_level: riskLevel,
      risk_score: riskScore,
      matched_rules: matchedRules,
      recommended_action: recommendedAction,
      review_required: recommendedAction === "require_review",
      expires_at: ["temporarily_block", "require_review"].includes(recommendedAction)
        ? new Date(Date.now() + 30 * 60 * 1000).toISOString()
        : null,
      request_id: requestId,
    };

    if (matchedRules.length > 0) {
      const event = await recordRiskEvent(input.supabase, {
        ...result,
        request_id: requestId,
        business_type: input.businessType,
        business_id: input.businessId ?? null,
        user_id: input.userId ?? null,
        source_hash: buildSourceHash(input.request),
        summary: matchedRules.map((rule) => rule.summary).join("; "),
        metadata: sanitizeRiskMetadata(input.riskContext),
      });
      result.event_id = event.eventId;
    }

    return result;
  } catch {
    if (input.failClosed) {
      return {
        risk_level: "high",
        risk_score: 80,
        matched_rules: [{ ...RISK_RULES.ACCOUNT_RESTRICTED_HIGH_RISK_ACTION, summary: "风险服务异常，高风险业务进入人工审核" }],
        recommended_action: "require_review",
        review_required: true,
        expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        request_id: requestId,
      };
    }
    return {
      risk_level: "low",
      risk_score: 0,
      matched_rules: [],
      recommended_action: "allow_with_monitoring",
      review_required: false,
      expires_at: null,
      request_id: requestId,
    };
  }
}

export function evaluateOrderRisk(input: Omit<RiskEvaluationInput, "businessType">) {
  return evaluateRisk({ ...input, businessType: "order", failClosed: true });
}

export function evaluatePaymentRisk(input: Omit<RiskEvaluationInput, "businessType">) {
  return evaluateRisk({ ...input, businessType: "payment", failClosed: true });
}

export function evaluateRechargeRisk(input: Omit<RiskEvaluationInput, "businessType">) {
  return evaluateRisk({ ...input, businessType: "recharge", failClosed: true });
}

export function evaluateRefundRisk(input: Omit<RiskEvaluationInput, "businessType">) {
  return evaluateRisk({ ...input, businessType: "refund", failClosed: true });
}

export function shouldBlockRisk(result: RiskEvaluationResult) {
  if (result.recommended_action === "deny" || result.recommended_action === "temporarily_block") {
    return riskResponseMessage(result);
  }
}

export function riskResponseMessage(result: RiskEvaluationResult) {
  if (result.matched_rules.some((rule) => rule.rule_code === "AML_FIAT_STRUCTURING_BURST")) {
    return AML_STRUCTURING_BLOCK_MESSAGE;
  }
  if (result.matched_rules.some((rule) => rule.rule_code === "AML_FIAT_GLOBAL_SURGE")) {
    return "当前法币下单高峰触发系统临时安全限流，请 5 分钟后再试或联系客服处理。";
  }
  if (
    result.matched_rules.some((rule) =>
      ["AML_FIAT_UNPAID_BURST", "PAYMENT_SESSION_BURST", "ORDER_UNPAID_BURST", "PAYMENT_CHANNEL_SWITCHING", "RECHARGE_REQUEST_BURST"].includes(
        rule.rule_code
      )
    )
  ) {
    return PAYMENT_UNPAID_BURST_BLOCK_MESSAGE;
  }
  if (result.recommended_action === "deny") return "当前操作命中高风险规则，已被拒绝，请联系客服处理。";
  if (result.recommended_action === "temporarily_block") return "当前操作触发安全风控限制，请稍后再试或联系客服处理。";
  if (result.recommended_action === "require_review") return "当前操作需要管理员人工审核，请稍后查看处理结果。";
  return "风险检查已记录。";
}

export function buildRiskBlockPayload(
  result: RiskEvaluationResult,
  trustProfile?: CustomerTrustProfile | null
) {
  const matchedRuleCodes = result.matched_rules.map((rule) => rule.rule_code);
  const isNewAccountRisk =
    Boolean(trustProfile?.newAccountRestricted) ||
    matchedRuleCodes.some(
      (code) =>
        code === "ACCOUNT_RECENTLY_CREATED_HIGH_VALUE" ||
        code === "AML_FIAT_NEW_ACCOUNT_DAILY_LIMIT" ||
        (code === "AML_FIAT_GLOBAL_SURGE" && Boolean(trustProfile?.isNewAccount || trustProfile?.isGuest))
    );
  return {
    riskBlocked: true as const,
    contactSupport: true as const,
    isNewAccountRisk,
    matchedRuleCodes,
    limitCny: trustProfile?.singleLimitCny ?? null,
    tierCode: trustProfile?.tierCode ?? null,
    tierLabel: trustProfile?.tierLabel ?? null,
    nextTierHint: trustProfile?.nextTierHint ?? null,
  };
}

async function matchRiskRules(input: RiskEvaluationInput): Promise<RiskRuleHit[]> {
  const hits: RiskRuleHit[] = [];
  const reader = getSupabaseServiceRoleClient() ?? input.supabase;
  const quantity = finiteNumber(input.quantity);
  const amount = finiteNumber(input.orderAmount);
  let profileCreatedAt = input.accountCreatedAt ?? null;
  let profileRiskStatus: string | null = null;
  let profileAccountStatus: string | null = null;
  let restrictedRiskHitAdded = false;

  if (input.userId) {
    const profile = await loadProfile(reader, input.userId);
    if (profile?.created_at) {
      const profileMs = Date.parse(profile.created_at);
      const currentMs = profileCreatedAt ? Date.parse(profileCreatedAt) : Number.NaN;
      if (Number.isFinite(profileMs) && (!Number.isFinite(currentMs) || profileMs < currentMs)) {
        profileCreatedAt = profile.created_at;
      }
    }
    profileRiskStatus = typeof profile?.risk_status === "string" ? profile.risk_status.trim().toLowerCase() : null;
    profileAccountStatus = typeof profile?.account_status === "string" ? profile.account_status.trim().toLowerCase() : null;
    if (profileRiskStatus && RESTRICTED_RISK_STATUSES.has(profileRiskStatus)) {
      addHit(hits, "ACCOUNT_RESTRICTED_HIGH_RISK_ACTION", "受限账户继续调用高风险接口");
      restrictedRiskHitAdded = true;
    }
  }

  const accountAgeSeconds = profileCreatedAt
    ? Math.max(0, (Date.now() - new Date(profileCreatedAt).getTime()) / 1000)
    : null;

  // Anti-money-laundering (AML) rules for online CNY fiat channels (order + recharge).
  const isFiatCheckoutOrRecharge =
    ["order", "recharge", "payment"].includes(input.businessType)
    && isOnlineFiatChannel(input.paymentChannel);

  const trustProfile =
    input.trustProfile !== undefined
      ? input.trustProfile
      : input.userId && isFiatCheckoutOrRecharge
        ? await resolveUserPaymentTrustProfile(reader, {
            userId: input.userId,
            accountCreatedAt: profileCreatedAt,
          }).catch(() => null)
        : null;
  const trustRiskStatus = typeof trustProfile?.riskStatus === "string"
    ? trustProfile.riskStatus.trim().toLowerCase()
    : null;
  if (!restrictedRiskHitAdded && trustRiskStatus && RESTRICTED_RISK_STATUSES.has(trustRiskStatus)) {
    addHit(hits, "ACCOUNT_RESTRICTED_HIGH_RISK_ACTION", "受限账户继续调用高风险接口");
    restrictedRiskHitAdded = true;
  }
  const bypassNewAccountRisk = Boolean(trustProfile?.bypassNewAccountRisk);

  if (
    !bypassNewAccountRisk
    && amount >= 1000
    && accountAgeSeconds != null
    && accountAgeSeconds < RISK_RULES.ACCOUNT_RECENTLY_CREATED_HIGH_VALUE.window_seconds
  ) {
    addHit(hits, "ACCOUNT_RECENTLY_CREATED_HIGH_VALUE", "新账户立即发起高金额操作");
  }

  if (isFiatCheckoutOrRecharge) {
    await matchFiatAmlRules(
      reader,
      input,
      amount,
      accountAgeSeconds,
      hits,
      trustProfile,
      profileRiskStatus,
      profileAccountStatus
    );
  }

  if (input.businessType === "order") {
    if (quantity >= RISK_RULES.ORDER_LARGE_QUANTITY.threshold) addHit(hits, "ORDER_LARGE_QUANTITY", "异常大数量下单");
    const unpaid = await boundedCount(reader, {
      table: "orders",
      userId: input.userId,
      statuses: ["pending_payment"],
      windowSeconds: RISK_RULES.ORDER_UNPAID_BURST.window_seconds,
    });
    if (unpaid >= RISK_RULES.ORDER_UNPAID_BURST.threshold) addHit(hits, "ORDER_UNPAID_BURST", "短时间创建大量未支付订单");

    if (input.skuId && input.userId) {
      const skuSince = new Date(
        Date.now() - RISK_RULES.ORDER_SKU_REPEATED_RESERVATION.window_seconds * 1000
      ).toISOString();
      const { count: skuCount } = await reader
        .from("order_items")
        .select("id,orders!inner(user_id,status)", { count: "exact", head: true })
        .eq("sku_id", input.skuId)
        .eq("orders.user_id", input.userId)
        .eq("orders.status", "pending_payment")
        .gte("created_at", skuSince);
      if (Number(skuCount ?? 0) >= RISK_RULES.ORDER_SKU_REPEATED_RESERVATION.threshold) {
        addHit(hits, "ORDER_SKU_REPEATED_RESERVATION", "同一 SKU 被重复预留");
      }
    }
  }

  if (input.businessType === "payment") {
    const unpaidSince = new Date(Date.now() - RISK_RULES.PAYMENT_SESSION_BURST.window_seconds * 1000).toISOString();
    let sessionQuery = reader
      .from("payment_sessions")
      .select("id,status,provider_order_no,payment_url,qr_code_url,wallet_address")
      .neq("status", "paid")
      .gte("created_at", unpaidSince)
      .order("created_at", { ascending: false });
    if (input.userId) sessionQuery = sessionQuery.eq("user_id", input.userId);
    const { data: unpaidSessionRows, error: unpaidSessionError } = await sessionQuery.limit(200);
    if (!unpaidSessionError && Array.isArray(unpaidSessionRows)) {
      const effectiveUnpaidCount = unpaidSessionRows.filter((row) => {
        const st = String((row as { status?: unknown }).status ?? "").toLowerCase();
        const hasCheckoutArtifact = Boolean(
          (row as { provider_order_no?: unknown }).provider_order_no ||
            (row as { payment_url?: unknown }).payment_url ||
            (row as { qr_code_url?: unknown }).qr_code_url ||
            (row as { wallet_address?: unknown }).wallet_address
        );
        return !(st === "failed" && !hasCheckoutArtifact);
      }).length;
      if (effectiveUnpaidCount >= RISK_RULES.PAYMENT_SESSION_BURST.threshold) {
        addHit(hits, "PAYMENT_SESSION_BURST", "短时间频繁拉起未支付会话");
      }
    }
  }

  if ((input.businessType === "payment" || input.businessType === "order") && input.userId) {
    try {
      const switchSince = new Date(Date.now() - RISK_RULES.PAYMENT_CHANNEL_SWITCHING.window_seconds * 1000).toISOString();
      const { data: recentUnpaidSessions } = await reader
        .from("payment_sessions")
        .select("channel_code")
        .eq("user_id", input.userId)
        .neq("status", "paid")
        .gte("created_at", switchSince)
        .limit(50);
      const distinctChannels = new Set<string>();
      for (const row of recentUnpaidSessions ?? []) {
        const ch = typeof (row as { channel_code?: unknown }).channel_code === "string"
          ? String((row as { channel_code: string }).channel_code).trim().toLowerCase()
          : "";
        if (ch) distinctChannels.add(ch);
      }
      if (input.paymentChannel) {
        const currentCh = String(input.paymentChannel).trim().toLowerCase();
        if (currentCh && currentCh !== "balance") distinctChannels.add(currentCh);
      }
      if (distinctChannels.size >= RISK_RULES.PAYMENT_CHANNEL_SWITCHING.threshold) {
        addHit(hits, "PAYMENT_CHANNEL_SWITCHING", "短时间频繁切换多个支付渠道且未付款");
      }
    } catch {
      // Non-fatal fallback if payment_sessions query is unavailable.
    }
  }

  if (input.businessType === "recharge") {
    const rechargeSince = new Date(
      Date.now() - RISK_RULES.RECHARGE_REQUEST_BURST.window_seconds * 1000
    ).toISOString();
    let rechargeQuery = reader
      .from("account_recharges")
      .select("id")
      .in("status", ["pending", "processing", "waiting_payment"])
      .gte("created_at", rechargeSince)
      .order("created_at", { ascending: false });
    if (input.userId) rechargeQuery = rechargeQuery.eq("user_id", input.userId);
    const { data: pendingRecharges, error: pendingRechargesErr } = await rechargeQuery.limit(100);
    if (!pendingRechargesErr && Array.isArray(pendingRecharges) && pendingRecharges.length > 0) {
      const rechargeIds = pendingRecharges
        .map((row) => String((row as { id?: unknown }).id ?? "").trim())
        .filter(Boolean);
      const gatewayFailedIds = new Set<string>();
      const checkoutCreatedIds = new Set<string>();
      if (rechargeIds.length > 0) {
        const { data: rechargeSessions, error: rsErr } = await reader
          .from("payment_sessions")
          .select("business_id,status,provider_order_no,payment_url,qr_code_url,wallet_address")
          .eq("business_type", "recharge")
          .in("business_id", rechargeIds)
          .order("created_at", { ascending: false })
          .limit(300);
        if (!rsErr && Array.isArray(rechargeSessions)) {
          for (const row of rechargeSessions) {
            const bid = String((row as { business_id?: unknown }).business_id ?? "").trim();
            if (!bid) continue;
            const st = String((row as { status?: unknown }).status ?? "").toLowerCase();
            const hasCheckoutArtifact = Boolean(
              (row as { provider_order_no?: unknown }).provider_order_no ||
                (row as { payment_url?: unknown }).payment_url ||
                (row as { qr_code_url?: unknown }).qr_code_url ||
                (row as { wallet_address?: unknown }).wallet_address
            );
            if (hasCheckoutArtifact) checkoutCreatedIds.add(bid);
            else if (st === "failed") gatewayFailedIds.add(bid);
          }
        }
      }
      const effectiveRecharges = rechargeIds.filter(
        (id) => !(gatewayFailedIds.has(id) && !checkoutCreatedIds.has(id))
      ).length;
      if (effectiveRecharges >= RISK_RULES.RECHARGE_REQUEST_BURST.threshold) {
        addHit(hits, "RECHARGE_REQUEST_BURST", "短时间大量充值申请");
      }
    }
  }

  if (input.businessType === "refund") {
    const refunds = await boundedCount(reader, {
      table: "refund_requests",
      userId: input.userId,
      windowSeconds: RISK_RULES.REFUND_REQUEST_BURST.window_seconds,
    });
    if (refunds >= RISK_RULES.REFUND_REQUEST_BURST.threshold) addHit(hits, "REFUND_REQUEST_BURST", "短时间多次退款申请");
    if (input.riskContext?.deliveryDelivered === true) addHit(hits, "REFUND_DELIVERED_DIGITAL", "已交付数字商品申请退款");
  }

  return hits;
}

function extractTrustedClientIp(request?: Request): string | null {
  return getTrustedClientIp(request);
}

async function matchFiatAmlRules(
  supabase: SupabaseClient,
  input: RiskEvaluationInput,
  currentAmount: number,
  accountAgeSeconds: number | null,
  hits: RiskRuleHit[],
  trustProfile: CustomerTrustProfile | null = null,
  profileRiskStatus: string | null = null,
  profileAccountStatus: string | null = null
) {
  // Defense-in-depth: honor explicit admin fiat-block overrides even if a caller invokes risk checks directly.
  if (
    ((input.businessType === "order" || input.businessType === "payment") && trustProfile?.blockFiatOrder === true)
    || (input.businessType === "recharge" && trustProfile?.blockFiatRecharge === true)
  ) {
    if (!hits.some((hit) => hit.rule_code === "ACCOUNT_RESTRICTED_HIGH_RISK_ACTION")) {
      addHit(hits, "ACCOUNT_RESTRICTED_HIGH_RISK_ACTION", "管理员已禁止该账户发起在线法币交易");
    }
  }
  const now = Date.now();
  const since7d = new Date(now - 7 * 86400 * 1000).toISOString();
  const since24h = now - 86400 * 1000;
  const since1h = now - 3600 * 1000;
  const since30m = now - 1800 * 1000;
  const since15m = now - 900 * 1000;

  // 1. Resolve IP-linked & customer-email-linked user IDs (catches same-IP rings & rotating-IP same-email guest bots)
  const clientIp = extractTrustedClientIp(input.request);
  const normalizedCustomerEmail = typeof input.customerEmail === "string"
    ? input.customerEmail.trim().toLowerCase()
    : "";
  const selfUserIds = new Set<string>();
  const ipLinkedUserIds = new Set<string>();
  if (input.userId) {
    selfUserIds.add(input.userId);
    ipLinkedUserIds.add(input.userId);
  }
  if (clientIp) {
    try {
      const [regRes, loginRes] = await Promise.all([
        supabase.from("profiles").select("id").eq("registration_ip", clientIp).limit(50),
        supabase.from("profiles").select("id").eq("last_login_ip", clientIp).limit(50),
      ]);
      for (const row of regRes.data ?? []) {
        if (row && typeof row.id === "string") ipLinkedUserIds.add(row.id);
      }
      for (const row of loginRes.data ?? []) {
        if (row && typeof row.id === "string") ipLinkedUserIds.add(row.id);
      }
    } catch {
      // Fall back to user-scoped AML queries if IP columns are unavailable.
    }
  }
  if (normalizedCustomerEmail) {
    try {
      const emailOrdersRes = await supabase
        .from("orders")
        .select("user_id")
        .eq("customer_email", normalizedCustomerEmail)
        .in("payment_method", FIAT_ORDER_METHODS)
        .gte("created_at", since7d)
        .limit(100);
      for (const row of emailOrdersRes.data ?? []) {
        if (row && typeof row.user_id === "string") {
          selfUserIds.add(row.user_id);
          ipLinkedUserIds.add(row.user_id);
        }
      }
    } catch {
      // Fall back cleanly if email query fails.
    }
  }

  const scopedUserIds = Array.from(ipLinkedUserIds);
  if (scopedUserIds.length === 0) return;

  const since1hIso = new Date(since1h).toISOString();
  const [ordersRes, rechargesRes, unpaidFiatSessionsRes] = await Promise.all([
    supabase
      .from("orders")
      .select("id,user_id,total_amount,status,payment_status,payment_method,payment_expires_at,created_at")
      .in("user_id", scopedUserIds)
      .in("payment_method", FIAT_ORDER_METHODS)
      .gte("created_at", since7d)
      .limit(500),
    supabase
      .from("account_recharges")
      .select("id,user_id,amount,payable_amount,status,channel_code,expires_at,created_at")
      .in("user_id", scopedUserIds)
      .in("channel_code", FIAT_RECHARGE_CHANNELS)
      .gte("created_at", since7d)
      .limit(500),
    supabase
      .from("payment_sessions")
      .select("id,user_id,business_type,business_id,status,provider_order_no,payment_url,expires_at,created_at")
      .in("user_id", scopedUserIds)
      .in("provider", EXTERNAL_FIAT_PROVIDERS)
      .neq("status", "paid")
      .gte("created_at", since1hIso)
      .limit(200),
  ]);

  const orderRows = Array.isArray(ordersRes.data) ? ordersRes.data : [];
  const rechargeRows = Array.isArray(rechargesRes.data) ? rechargesRes.data : [];
  const unpaidFiatSessionRows = Array.isArray(unpaidFiatSessionsRes.data) ? unpaidFiatSessionsRes.data : [];

  let user30mPaidCount = 0;
  let user30mPaidAmount = 0;
  let ip30mPaidCount = 0;
  let ip30mPaidAmount = 0;
  let user1hAmount = 0;
  let ip1hAmount = 0;
  let user24hAmount = 0;
  let user7dAmount = 0;
  let user15mUnpaid = 0;
  let ip15mUnpaid = 0;
  let activeUnpaidFiatSessionsSelf = 0;
  let activeUnpaidFiatSessionsIp = 0;
  let unpaidFiatSessions15mSelf = 0;
  let unpaidFiatSessions15mIp = 0;
  let unpaidFiatSessions1hSelf = 0;
  let unpaidFiatSessions1hIp = 0;
  const ip24hPaidAccounts = new Set<string>();
  const gatewayFailedOrderIds = new Set<string>();
  const checkoutCreatedOrderIds = new Set<string>();
  const gatewayFailedRechargeIds = new Set<string>();
  const checkoutCreatedRechargeIds = new Set<string>();
  const activeUnpaidOrderIds = new Set<string>();
  const activeUnpaidRechargeIds = new Set<string>();
  const expiredSessionOrderIds = new Set<string>();
  const expiredSessionRechargeIds = new Set<string>();

  for (const row of unpaidFiatSessionRows) {
    const uid = String(row.user_id ?? "");
    const isSelf = Boolean(uid && selfUserIds.has(uid));
    const st = String(row.status ?? "").toLowerCase();
    const ts = Date.parse(String(row.created_at ?? ""));
    const exp = row.expires_at ? Date.parse(String(row.expires_at)) : Number.NaN;
    if (!Number.isFinite(ts)) continue;

    const businessType = String((row as Record<string, unknown>).business_type ?? "").toLowerCase();
    const businessId = String((row as Record<string, unknown>).business_id ?? "").trim();
    const hasCheckoutArtifact = Boolean(
      (row as Record<string, unknown>).provider_order_no || (row as Record<string, unknown>).payment_url
    );
    const isGatewayFailedWithoutCheckout = st === "failed" && !hasCheckoutArtifact;
    if (businessId) {
      if (businessType === "recharge") {
        if (hasCheckoutArtifact) checkoutCreatedRechargeIds.add(businessId);
        else if (isGatewayFailedWithoutCheckout) gatewayFailedRechargeIds.add(businessId);
      } else if (businessType === "order") {
        if (hasCheckoutArtifact) checkoutCreatedOrderIds.add(businessId);
        else if (isGatewayFailedWithoutCheckout) gatewayFailedOrderIds.add(businessId);
      }
    }
    // Upstream gateway failures (e.g. SNPAY_TIMEOUT) that never returned a checkout URL/order no
    // must not penalize the buyer's unpaid-session burst quota.
    if (isGatewayFailedWithoutCheckout) continue;

    unpaidFiatSessions1hIp += 1;
    if (isSelf) unpaidFiatSessions1hSelf += 1;
    if (ts >= since15m) {
      unpaidFiatSessions15mIp += 1;
      if (isSelf) unpaidFiatSessions15mSelf += 1;
    }
    const isActivePendingSession = ["pending", "processing"].includes(st) && (!Number.isFinite(exp) || exp > now);
    const isExpiredOrClosedSession =
      ["expired", "cancelled", "closed", "failed"].includes(st) || (Number.isFinite(exp) && exp <= now);
    if (isActivePendingSession) {
      activeUnpaidFiatSessionsIp += 1;
      if (isSelf) activeUnpaidFiatSessionsSelf += 1;
      if (businessId) {
        if (businessType === "recharge") activeUnpaidRechargeIds.add(businessId);
        else if (businessType === "order") activeUnpaidOrderIds.add(businessId);
      }
    } else if (isExpiredOrClosedSession && businessId) {
      if (businessType === "recharge") expiredSessionRechargeIds.add(businessId);
      else if (businessType === "order") expiredSessionOrderIds.add(businessId);
    }
  }

  const isCountableOrder = (status: string) =>
    !["cancelled", "expired", "closed", "failed", "refunded"].includes(status);
  const isPaidOrder = (status: string, paymentStatus: string) =>
    paymentStatus === "paid"
    || paymentStatus === "partially_refunded"
    || ["paid", "processing", "delivered", "completed"].includes(status);
  const isUnpaidOrder = (status: string, paymentStatus: string) =>
    status === "pending_payment"
    || (status === "pending" && (paymentStatus === "pending" || paymentStatus === "unpaid" || !paymentStatus))
    || (paymentStatus === "unpaid" && !["cancelled", "expired", "closed", "failed", "refunded"].includes(status));

  for (const row of orderRows) {
    const rowId = String(row.id ?? "").trim();
    const uid = String(row.user_id ?? "");
    const status = String(row.status ?? "").toLowerCase();
    const paymentStatus = String(row.payment_status ?? "").toLowerCase();
    const ts = Date.parse(String(row.created_at ?? ""));
    if (!Number.isFinite(ts)) continue;
    const isUnpaid = isUnpaidOrder(status, paymentStatus);
    if (
      rowId
      && isUnpaid
      && gatewayFailedOrderIds.has(rowId)
      && !checkoutCreatedOrderIds.has(rowId)
    ) {
      continue;
    }
    const rowAmount = finiteNumber(row.total_amount);
    const isSelf = Boolean(uid && selfUserIds.has(uid));

    if (ts >= since15m && isUnpaid) {
      ip15mUnpaid += 1;
      if (isSelf) user15mUnpaid += 1;
    }

    if (!isCountableOrder(status)) continue;

    const isPaid = isPaidOrder(status, paymentStatus);
    if (isPaid) {
      // Paid orders count toward both 30m structuring burst counters and 1h/24h/7d amount caps.
      if (ts >= since24h && uid) {
        ip24hPaidAccounts.add(isSelf ? (input.userId ?? uid) : uid);
      }
      if (ts >= since30m) {
        ip30mPaidCount += 1;
        ip30mPaidAmount += rowAmount;
        if (isSelf) {
          user30mPaidCount += 1;
          user30mPaidAmount += rowAmount;
        }
      }
      if (ts >= since1h) {
        ip1hAmount += rowAmount;
        if (isSelf) user1hAmount += rowAmount;
      }
      if (isSelf && ts >= since24h) {
        user24hAmount += rowAmount;
      }
      if (isSelf) {
        user7dAmount += rowAmount;
      }
      continue;
    }

    // Active unpaid orders NEVER inflate 30m paid structuring counts, but DO reserve
    // 1h/24h/7d cumulative amount caps while their payment session (or 15m checkout window)
    // is still live so concurrent multi-QR scans cannot breach ¥1000/1h or ¥600/24h caps.
    if (!isUnpaid) continue;
    const hasActiveSession = Boolean(rowId && activeUnpaidOrderIds.has(rowId));
    const hasOnlyExpiredSession = Boolean(rowId && expiredSessionOrderIds.has(rowId)) && !hasActiveSession;
    const rawOrderExp = (row as Record<string, unknown>).payment_expires_at ?? (row as Record<string, unknown>).expires_at;
    const orderExpMs = rawOrderExp ? Date.parse(String(rawOrderExp)) : Number.NaN;
    const isUnexpiredWindow = !Number.isFinite(orderExpMs) || orderExpMs > now;
    const isActiveUnpaidReservation =
      hasActiveSession || (!hasOnlyExpiredSession && ts >= since15m && isUnexpiredWindow);
    if (!isActiveUnpaidReservation) continue;

    if (ts >= since1h || hasActiveSession) {
      ip1hAmount += rowAmount;
      if (isSelf) user1hAmount += rowAmount;
    }
    if (isSelf && (ts >= since24h || hasActiveSession)) {
      user24hAmount += rowAmount;
    }
    if (isSelf) {
      user7dAmount += rowAmount;
    }
  }

  const isCountableRecharge = (status: string) =>
    !["cancelled", "expired", "closed", "failed", "rejected"].includes(status);
  const isPaidRecharge = (status: string) => ["paid", "succeeded", "completed"].includes(status);
  const isUnpaidRecharge = (status: string) => ["pending", "waiting_payment", "processing"].includes(status);

  for (const row of rechargeRows) {
    const rowId = String(row.id ?? "").trim();
    const uid = String(row.user_id ?? "");
    const status = String(row.status ?? "").toLowerCase();
    const ts = Date.parse(String(row.created_at ?? ""));
    if (!Number.isFinite(ts)) continue;
    const isUnpaid = isUnpaidRecharge(status);
    // Do not count unpaid recharges whose only payment session failed at the upstream gateway
    // without generating a checkout link/order no (prevents SNPAY_TIMEOUT from blocking immediate retry).
    if (
      rowId
      && isUnpaid
      && gatewayFailedRechargeIds.has(rowId)
      && !checkoutCreatedRechargeIds.has(rowId)
    ) {
      continue;
    }
    // Count recharge principal (amount) rather than fee-inclusive payable_amount so channel fees
    // never consume the customer's hourly/daily/weekly fiat limits.
    const rowAmount = finiteNumber(row.amount ?? row.payable_amount);
    const isSelf = Boolean(uid && selfUserIds.has(uid));

    if (ts >= since15m && isUnpaid) {
      ip15mUnpaid += 1;
      if (isSelf) user15mUnpaid += 1;
    }

    if (!isCountableRecharge(status)) continue;

    if (isPaidRecharge(status)) {
      // Paid recharges count toward both 30m paid structuring counters and 1h/24h/7d amount caps.
      if (ts >= since24h && uid) {
        ip24hPaidAccounts.add(isSelf ? (input.userId ?? uid) : uid);
      }
      if (ts >= since30m) {
        ip30mPaidCount += 1;
        ip30mPaidAmount += rowAmount;
        if (isSelf) {
          user30mPaidCount += 1;
          user30mPaidAmount += rowAmount;
        }
      }
      if (ts >= since1h) {
        ip1hAmount += rowAmount;
        if (isSelf) user1hAmount += rowAmount;
      }
      if (isSelf && ts >= since24h) {
        user24hAmount += rowAmount;
      }
      if (isSelf) {
        user7dAmount += rowAmount;
      }
      continue;
    }

    // Active unpaid recharges NEVER inflate 30m paid structuring counts, but DO reserve
    // 1h/24h/7d cumulative amount caps while their session (or 15m window) is live.
    if (!isUnpaid) continue;
    const hasActiveSession = Boolean(rowId && activeUnpaidRechargeIds.has(rowId));
    const hasOnlyExpiredSession = Boolean(rowId && expiredSessionRechargeIds.has(rowId)) && !hasActiveSession;
    const rawRechargeExp = (row as Record<string, unknown>).expires_at;
    const rechargeExpMs = rawRechargeExp ? Date.parse(String(rawRechargeExp)) : Number.NaN;
    const isUnexpiredWindow = !Number.isFinite(rechargeExpMs) || rechargeExpMs > now;
    const isActiveUnpaidReservation =
      hasActiveSession || (!hasOnlyExpiredSession && ts >= since15m && isUnexpiredWindow);
    if (!isActiveUnpaidReservation) continue;

    if (ts >= since1h || hasActiveSession) {
      ip1hAmount += rowAmount;
      if (isSelf) user1hAmount += rowAmount;
    }
    if (isSelf && (ts >= since24h || hasActiveSession)) {
      user24hAmount += rowAmount;
    }
    if (isSelf) {
      user7dAmount += rowAmount;
    }
  }

  // Only count current attempt as +1 for order/recharge creation (payment session reuses existing order/recharge).
  const attemptIncrement = input.businessType === "payment" ? 0 : 1;
  const attemptAmount = input.businessType === "payment" ? 0 : currentAmount;

  const bypassNewAccountRisk = Boolean(trustProfile?.bypassNewAccountRisk);
  const trustedFiatWhitelist = isAdminTrustedFiatWhitelist(trustProfile, profileRiskStatus, profileAccountStatus);
  const effective30mCountThreshold = trustedFiatWhitelist
    ? AML_FIAT_30M_WHITELIST_COUNT_THRESHOLD
    : AML_FIAT_30M_COUNT_THRESHOLD;
  const effective30mSmallTxCountThreshold = trustedFiatWhitelist
    ? AML_FIAT_30M_WHITELIST_SMALL_TX_COUNT_THRESHOLD
    : AML_FIAT_30M_SMALL_TX_COUNT_THRESHOLD;
  const effectiveIp30mCountThreshold = trustedFiatWhitelist
    ? Math.max(AML_FIAT_30M_SMALL_TX_COUNT_THRESHOLD, AML_FIAT_30M_WHITELIST_COUNT_THRESHOLD)
    : AML_FIAT_30M_SMALL_TX_COUNT_THRESHOLD;
  const effectiveHourlyLimit = trustProfile?.hourlyLimitCny ?? AML_FIAT_1H_AMOUNT_THRESHOLD;
  const effectiveIpHourlyLimit = Math.max(AML_FIAT_1H_AMOUNT_THRESHOLD * 2, effectiveHourlyLimit * 2);
  const effectiveNewAccount24hLimit = trustProfile?.newAccount24hLimitCny ?? AML_FIAT_NEW_ACCOUNT_24H_LIMIT;
  const effectiveWeeklyLimit = trustProfile?.weeklyLimitCny ?? AML_FIAT_7D_CUMULATIVE_LIMIT;

  // Rule 1: Short-term structuring burst (paid transactions + current attempt only)
  // - Standard user/email: >=3 paid fiat tx in 30m with combined amount >= ¥300 (true limit-splitting),
  //   OR >=6 paid fiat tx in 30m regardless of amount (card-testing burst),
  //   OR 1h paid cumulative exceeds user's dynamic trust threshold.
  // - Admin-trusted whitelist (explicitly granted bypassNewAccountRisk or elevated customSingleLimitCny > ¥500,
  //   with zero negative risk/block flags): 30m paid tx count thresholds relax to 10 (or 15 for small tx),
  //   while single-tx, 1h, 7d cumulative caps and unpaid-burst/shared-IP/global-surge protections remain strictly enforced.
  // - Shared VPN/NAT IP: higher thresholds (>=6 paid tx, or >=10 for whitelisted self-traffic, & >=max(¥900, 1h cap),
  //   or 1h > 2x hourly limit) so unrelated buyers behind the same overseas proxy exit node do not block one another.
  const user30mStructuring =
    (user30mPaidCount + attemptIncrement >= effective30mCountThreshold
      && user30mPaidAmount + attemptAmount >= AML_FIAT_30M_STRUCTURING_MIN_AMOUNT)
    || user30mPaidCount + attemptIncrement >= effective30mSmallTxCountThreshold;
  const ip30mStructuring =
    ip30mPaidCount + attemptIncrement >= effectiveIp30mCountThreshold
    && ip30mPaidAmount + attemptAmount >= Math.max(AML_FIAT_30M_STRUCTURING_MIN_AMOUNT * 3, effectiveHourlyLimit);
  if (
    user30mStructuring
    || ip30mStructuring
    || user1hAmount + attemptAmount > effectiveHourlyLimit
    || ip1hAmount + attemptAmount > effectiveIpHourlyLimit
  ) {
    addHit(hits, "AML_FIAT_STRUCTURING_BURST", "短时高频法币拆单或 1 小时累计达到风控阈值");
  }

  // Rule 2: New account (< 24h) daily cumulative fiat cap (skipped if admin lifted new-account risk)
  if (
    !bypassNewAccountRisk
    && accountAgeSeconds != null
    && accountAgeSeconds < 86400
    && user24hAmount + attemptAmount > effectiveNewAccount24hLimit
  ) {
    addHit(hits, "AML_FIAT_NEW_ACCOUNT_DAILY_LIMIT", "新注册账户 24 小时法币累计金额超限");
  }

  // Rule 3: Weekly (7d) cumulative fiat cap (scales with customer trust tier)
  if (user7dAmount + attemptAmount > effectiveWeeklyLimit) {
    addHit(hits, "AML_FIAT_WEEKLY_CUMULATIVE_LIMIT", "账户一周法币累计支付金额超限");
  }

  // Rule 4: Shared IP multi-account paid fiat activity (VPN-tolerant threshold; paid accounts only)
  const ip24hDistinctPaidCount = ip24hPaidAccounts.size + (input.userId && !ip24hPaidAccounts.has(input.userId) && currentAmount >= 100 ? 1 : 0);
  if (clientIp && ip24hDistinctPaidCount >= AML_FIAT_SHARED_IP_ACCOUNTS_THRESHOLD) {
    addHit(hits, "AML_FIAT_SHARED_IP_MULTI_ACCOUNT", "同 IP 24 小时内多账号发起大额法币支付");
  }

  // Rule 5: Anti-channel-death unpaid fiat burst cooldown (separate per-user and shared-IP limits to avoid false positives on office/campus NAT)
  if (
    user15mUnpaid >= AML_FIAT_15M_UNPAID_THRESHOLD
    || ip15mUnpaid >= AML_FIAT_15M_IP_UNPAID_THRESHOLD
    || activeUnpaidFiatSessionsSelf >= AML_FIAT_ACTIVE_UNPAID_SESSIONS_LIMIT
    || activeUnpaidFiatSessionsIp >= AML_FIAT_ACTIVE_IP_UNPAID_SESSIONS_LIMIT
    || unpaidFiatSessions15mSelf >= AML_FIAT_15M_UNPAID_THRESHOLD
    || unpaidFiatSessions15mIp >= AML_FIAT_15M_IP_UNPAID_THRESHOLD
    || unpaidFiatSessions1hSelf >= AML_FIAT_1H_UNPAID_SESSIONS_LIMIT
    || unpaidFiatSessions1hIp >= AML_FIAT_1H_IP_UNPAID_SESSIONS_LIMIT
  ) {
    addHit(
      hits,
      "AML_FIAT_UNPAID_BURST",
      `法币通道防刷拦截（本人活跃未付 ${activeUnpaidFiatSessionsSelf} / 15m未付 ${unpaidFiatSessions15mSelf} / 1h未付 ${unpaidFiatSessions1hSelf}；同IP 15m未付 ${unpaidFiatSessions15mIp}）`
    );
  }

  // Rule 6: Site-wide 5-minute fiat burst surge & 15-minute unpaid-ratio circuit breaker
  try {
    const since5mIso = new Date(now - 5 * 60 * 1000).toISOString();
    const since15mIso = new Date(since15m).toISOString();
    const [globalOrdersRes, globalRechargesRes, globalSessionsRes] = await Promise.all([
      supabase
        .from("orders")
        .select("id,user_id,status")
        .in("payment_method", FIAT_ORDER_METHODS)
        .gte("created_at", since5mIso)
        .limit(120),
      supabase
        .from("account_recharges")
        .select("id,user_id,status")
        .in("channel_code", FIAT_RECHARGE_CHANNELS)
        .gte("created_at", since5mIso)
        .limit(120),
      supabase
        .from("payment_sessions")
        .select("id,user_id,status,created_at")
        .in("provider", EXTERNAL_FIAT_PROVIDERS)
        .gte("created_at", since15mIso)
        .limit(200),
    ]);

    let global5mCount = 0;
    const global5mAccounts = new Set<string>();
    for (const row of globalOrdersRes.data ?? []) {
      const status = String(row.status ?? "").toLowerCase();
      if (!isCountableOrder(status)) continue;
      global5mCount += 1;
      if (typeof row.user_id === "string" && row.user_id) global5mAccounts.add(row.user_id);
    }
    for (const row of globalRechargesRes.data ?? []) {
      const status = String(row.status ?? "").toLowerCase();
      if (!isCountableRecharge(status)) continue;
      global5mCount += 1;
      if (typeof row.user_id === "string" && row.user_id) global5mAccounts.add(row.user_id);
    }

    let global5mSessionCount = 0;
    let global15mSessionsTotal = 0;
    let global15mSessionsUnpaid = 0;
    const since5mMs = now - 5 * 60 * 1000;
    for (const row of globalSessionsRes.data ?? []) {
      const status = String(row.status ?? "").toLowerCase();
      const ts = Date.parse(String(row.created_at ?? ""));
      global15mSessionsTotal += 1;
      if (status !== "paid") global15mSessionsUnpaid += 1;
      if (Number.isFinite(ts) && ts >= since5mMs) {
        global5mSessionCount += 1;
        if (typeof row.user_id === "string" && row.user_id) global5mAccounts.add(row.user_id);
      }
    }
    const effectiveGlobal5mCount = Math.max(global5mCount, global5mSessionCount);
    const globalUnpaidRatioTriggered =
      global15mSessionsTotal >= AML_FIAT_GLOBAL_15M_UNPAID_MIN_SESSIONS
      && global15mSessionsUnpaid / global15mSessionsTotal >= AML_FIAT_GLOBAL_15M_UNPAID_RATIO;

    const countLimit = envPositiveInt("AML_FIAT_GLOBAL_5M_COUNT_THRESHOLD", AML_FIAT_GLOBAL_5M_COUNT_THRESHOLD);
    const accountLimit = envPositiveInt("AML_FIAT_GLOBAL_5M_ACCOUNTS_THRESHOLD", AML_FIAT_GLOBAL_5M_ACCOUNTS_THRESHOLD);
    const extremeLimit = envPositiveInt("AML_FIAT_GLOBAL_5M_EXTREME_THRESHOLD", AML_FIAT_GLOBAL_5M_EXTREME_THRESHOLD);
    const isNewOrGuestAccount = !bypassNewAccountRisk && (accountAgeSeconds == null || accountAgeSeconds < 86400);
    const surgeDetected =
      effectiveGlobal5mCount + attemptIncrement >= countLimit ||
      global5mAccounts.size >= accountLimit ||
      globalUnpaidRatioTriggered;

    if (surgeDetected) {
      if (isNewOrGuestAccount || effectiveGlobal5mCount + attemptIncrement >= extremeLimit) {
        addHit(
          hits,
          "AML_FIAT_GLOBAL_SURGE",
          globalUnpaidRatioTriggered
            ? `全站 15 分钟法币未支付占比过高（${global15mSessionsUnpaid}/${global15mSessionsTotal}），已触发通道保护限流`
            : `全站 5 分钟法币下单突增（${effectiveGlobal5mCount} 笔 / ${global5mAccounts.size} 账号），已对新号/高频流量触发全局限流`
        );
      }
      void import("@/lib/security/payment-security-alert")
        .then((mod) =>
          mod.notifyPaymentSecurityAlert({
            type: "GLOBAL_FIAT_SURGE",
            dedupeKey: "fiat_5m_surge",
            title: globalUnpaidRatioTriggered ? "全站法币未支付率异常飙升（防死通道告警）" : "全站法币下单突增预警（疑似并发批量攻击）",
            summary: `过去 5 分钟全站法币拉起达到 ${effectiveGlobal5mCount} 笔（15 分钟未付 ${global15mSessionsUnpaid}/${global15mSessionsTotal}，涉及 ${global5mAccounts.size} 个账号），系统已对新注册/游客账号触发临时限流，请立即核查支付通道。`,
            businessId: input.businessId ?? null,
            details: {
              "5分钟全站法币笔数": effectiveGlobal5mCount,
              "15分钟未支付占比": `${global15mSessionsUnpaid}/${global15mSessionsTotal}`,
              "5分钟独立账号数": global5mAccounts.size,
              触发阈值: `${countLimit} 笔 或 ${accountLimit} 账号 或 15m未付率>=85%`,
              本次是否拦截: isNewOrGuestAccount || effectiveGlobal5mCount + attemptIncrement >= extremeLimit ? "已拦截" : "老号放行并监控",
            },
          })
        )
        .catch(() => undefined);
    }
  } catch {
    // Do not break single-user AML evaluation if global surge query fails.
  }
}

function envPositiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

async function boundedCount(supabase: SupabaseClient, query: CountQuery) {
  const createdColumn = query.createdColumn ?? "created_at";
  let builder = supabase
    .from(query.table)
    .select("id", { count: "exact", head: true })
    .gte(createdColumn, new Date(Date.now() - query.windowSeconds * 1000).toISOString());
  if (query.userId) builder = builder.eq("user_id", query.userId);
  if (query.column && query.value) builder = builder.eq(query.column, query.value);
  if (query.statuses?.length) builder = builder.in("status", query.statuses);
  const { count, error } = await builder.limit(500);
  if (error) return 0;
  return Math.min(count ?? 0, 500);
}

async function loadProfile(supabase: SupabaseClient, userId: string) {
  const { data, error } = await supabase
    .from("profiles")
    .select("id,risk_status,account_status,created_at")
    .eq("id", userId)
    .maybeSingle();
  if (error) return null;
  return data as { risk_status?: string | null; account_status?: string | null; created_at?: string | null } | null;
}

function addHit(hits: RiskRuleHit[], code: RiskRuleCode, summary: string) {
  const rule = RISK_RULES[code];
  if (!rule.enabled) return;
  hits.push({ rule_code: code, weight: rule.weight, window_seconds: rule.window_seconds, threshold: rule.threshold, summary });
}

function scoreToLevel(score: number, hits: RiskRuleHit[]): RiskLevel {
  if (hits.some((hit) => hit.rule_code === "PAYMENT_DUPLICATE_PROVIDER_TRADE")) return "critical";
  if (score >= 80) return "critical";
  if (score >= 55) return "high";
  if (score >= 25) return "medium";
  return "low";
}

function actionForLevel(level: RiskLevel, businessType: RiskBusinessType): RiskAction {
  if (level === "critical") return "deny";
  if (level === "high") return ["refund", "delivery"].includes(businessType) ? "require_review" : "temporarily_block";
  if (level === "medium") return "allow_with_monitoring";
  return "allow";
}

export async function recordRiskEvent(
  supabase: SupabaseClient,
  input: RiskEvaluationResult & {
    business_type: RiskBusinessType;
    business_id: string | null;
    user_id: string | null;
    source_hash: string | null;
    summary: string;
    metadata: Record<string, unknown>;
  }
) {
  const writer = getSupabaseServiceRoleClient() ?? supabase;
  const fingerprint = createHash("sha256")
    .update([input.user_id ?? "anonymous", input.business_type, input.business_id ?? "none", input.matched_rules.map((rule) => rule.rule_code).sort().join(",")].join("|"))
    .digest("hex");
  const primaryRule = input.matched_rules[0]?.rule_code ?? "SOURCE_SHARED_BY_ACCOUNTS";
  const row = {
    fingerprint,
    rule_code: primaryRule,
    risk_level: input.risk_level,
    risk_score: input.risk_score,
    recommended_action: input.recommended_action,
    business_type: input.business_type,
    business_id: input.business_id,
    user_id: input.user_id,
    request_id: input.request_id,
    source_hash: input.source_hash,
    summary: input.summary.slice(0, 500),
    metadata: input.metadata,
    status: input.review_required ? "pending" : "open",
    expires_at: input.expires_at,
    last_seen_at: new Date().toISOString(),
  };

  const { data, error } = await writer
    .from("risk_events")
    .upsert(row, { onConflict: "fingerprint" })
    .select("id")
    .maybeSingle();

  if (error) {
    if (isRiskSchemaMissing(error)) return { ok: false as const, eventId: null, schemaMissing: true };
    throw error;
  }

  return { ok: true as const, eventId: typeof data?.id === "string" ? data.id : null, schemaMissing: false };
}

export function buildSourceHash(request?: Request) {
  if (!request) return null;
  const ip = extractTrustedClientIp(request) ?? "";
  const ua = request.headers.get("user-agent") ?? "";
  const seed = `${ip.slice(0, 64)}|${summarizeUserAgent(ua)}`;
  return createHash("sha256").update(seed).digest("hex");
}

export function summarizeUserAgent(value: string | null) {
  if (!value) return null;
  return value.replace(/\s+/g, " ").slice(0, 120);
}

function sanitizeRiskMetadata(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const output: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (/password|token|secret|key|authorization|cookie|content|callback|payload/i.test(key)) continue;
    if (typeof raw === "string") output[key] = raw.slice(0, 160);
    else if (typeof raw === "number" || typeof raw === "boolean" || raw == null) output[key] = raw;
  }
  return output;
}

export function normalizeRequestId(value?: string | null) {
  const text = typeof value === "string" ? value.trim() : "";
  return text && text.length <= 160 ? text : randomUUID();
}

function finiteNumber(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function isRiskSchemaMissing(error: unknown) {
  const message = error && typeof error === "object" && "message" in error ? String((error as { message?: unknown }).message ?? "") : String(error ?? "");
  const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
  return /risk_events|risk_reviews|schema cache|Could not find the table/i.test(message) || ["42P01", "42703", "PGRST205"].includes(code);
}


