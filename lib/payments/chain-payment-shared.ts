import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { isUniqueViolation } from "@/lib/payments/chain-decimal.mjs";

export const ACTIVE_CHAIN_SESSION_STATUSES = [
  "waiting_payment",
  "submitted",
  "confirming",
  "verified",
  "completing",
  "payment_failed",
  "underpaid",
  "manual_review",
] as const;

export const USER_RECOVERY_BLOCKED_STATUSES = [
  "underpaid",
  "manual_review",
  "payment_failed",
  "completing",
] as const;

export const MUTABLE_CHAIN_SESSION_STATUSES = [
  "waiting_payment",
  "submitted",
  "confirming",
  "verified",
  "payment_failed",
  "underpaid",
  "expired",
  "manual_review",
  "failed",
] as const;

export const CHAIN_SESSION_SELECT =
  "id,order_id,payment_session_id,payment_id,payment_method,network,chain_id,asset,token_contract,token_decimals,order_currency,order_amount,payment_currency,exchange_rate,exchange_rate_source,exchange_rate_fetched_at,exchange_rate_expires_at,expected_amount,expected_raw_amount,pricing_status,receive_address,status,expires_at,submitted_tx_hash,confirmed_amount,confirmed_raw_amount,confirmed_at,last_checked_at,failure_reason,manual_review_reason,manual_review_decision,manual_review_decided_at,manual_review_decided_by,manual_review_decision_reason,completion_attempt_id,completion_started_at,completion_error,created_at,updated_at";

export const USER_EXPIRED_PAYMENT_MESSAGE =
  "支付会话已过期。如您已完成链上转账，请联系客服并提供订单号和交易哈希。";

export type ChainErrorFactory = (code: string, message: string, status?: number) => Error;

export type ChainOrderRow = {
  id: string;
  order_no: string;
  user_id: string;
  status: string;
  payment_status: string | null;
  payment_method: string | null;
  payment_expires_at: string | null;
  total_amount: number | string;
  currency: string | null;
};

export type ChainSessionRow = {
  id: string;
  order_id: string;
  payment_session_id: string | null;
  payment_id: string | null;
  payment_method: string;
  network: string;
  chain_id: number;
  asset: string;
  token_contract: string;
  token_decimals: number;
  order_currency: string | null;
  order_amount: number | string | null;
  payment_currency: string | null;
  exchange_rate: number | string | null;
  exchange_rate_source: string | null;
  exchange_rate_fetched_at: string | null;
  exchange_rate_expires_at: string | null;
  expected_amount: number | string;
  expected_raw_amount: number | string;
  pricing_status: string | null;
  receive_address: string;
  status: string;
  expires_at: string;
  submitted_tx_hash: string | null;
  confirmed_amount: number | string | null;
  confirmed_raw_amount: number | string | null;
  confirmed_at: string | null;
  last_checked_at: string | null;
  failure_reason: string | null;
  manual_review_reason: string | null;
  manual_review_decision?: string | null;
  manual_review_decided_at?: string | null;
  manual_review_decided_by?: string | null;
  manual_review_decision_reason?: string | null;
  completion_attempt_id?: string | null;
  completion_started_at?: string | null;
  completion_error?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type ChainPricingSnapshot = {
  orderCurrency: string;
  orderAmount: string;
  paymentCurrency: "USDT";
  exchangeRate: string;
  exchangeRateSource: string;
  exchangeRateFetchedAt: string;
  exchangeRateExpiresAt: string;
  expectedAmount: string;
  expectedRawAmount: bigint;
  pricingStatus: "frozen";
};

export type ChainPaymentSessionRef = {
  id: string;
  sessionNo: string;
};

export function requireChainServiceClient(createError: ChainErrorFactory): SupabaseClient {
  const service = getSupabaseServiceRoleClient();
  if (!service) {
    throw createError("SERVICE_ROLE_NOT_CONFIGURED", "服务端支付密钥未配置，无法处理链上支付。", 503);
  }
  return service;
}

export async function loadOwnedChainOrder(
  service: SupabaseClient,
  orderNo: string,
  userId: string,
  createError: ChainErrorFactory
): Promise<ChainOrderRow> {
  const { data, error } = await service
    .from("orders")
    .select("id,order_no,user_id,status,payment_status,payment_method,payment_expires_at,total_amount,currency")
    .eq("order_no", orderNo.trim())
    .maybeSingle();
  if (error) throw error;
  if (!data || data.user_id !== userId) {
    throw createError("ORDER_NOT_FOUND", "订单不存在或无权访问。", 404);
  }
  return data as ChainOrderRow;
}

export function assertChainUserOrderAcceptsTxHash(
  order: ChainOrderRow,
  createError: ChainErrorFactory
): void {
  if (
    order.payment_status === "failed" ||
    ["expired", "failed", "cancelled", "closed", "refunded"].includes(order.status)
  ) {
    throw createError("PAYMENT_SESSION_EXPIRED", USER_EXPIRED_PAYMENT_MESSAGE, 410);
  }
}

export async function assertChainUserSessionAcceptsTxHash(
  service: SupabaseClient,
  session: ChainSessionRow,
  txHash: string,
  createError: ChainErrorFactory
): Promise<string | null> {
  if (["expired", "failed", "cancelled"].includes(session.status)) {
    throw createError("PAYMENT_SESSION_EXPIRED", USER_EXPIRED_PAYMENT_MESSAGE, 410);
  }

  const continuesSubmittedTransaction =
    ["submitted", "confirming"].includes(session.status) &&
    String(session.submitted_tx_hash ?? "").trim().toLowerCase() === txHash;

  if (Date.parse(session.expires_at) <= Date.now() && !continuesSubmittedTransaction) {
    throw createError("PAYMENT_SESSION_EXPIRED", USER_EXPIRED_PAYMENT_MESSAGE, 410);
  }

  if (!session.payment_session_id) return null;
  const { data, error } = await service
    .from("payment_sessions")
    .select("status,expires_at")
    .eq("id", session.payment_session_id)
    .maybeSingle();
  if (error) throw error;
  const status = String(data?.status ?? "").trim();
  if (["expired", "failed", "cancelled", "closed"].includes(status) && !continuesSubmittedTransaction) {
    throw createError("PAYMENT_SESSION_EXPIRED", USER_EXPIRED_PAYMENT_MESSAGE, 410);
  }
  return typeof data?.expires_at === "string" ? data.expires_at : null;
}

export async function loadPaymentSessionExpiresAt(
  service: SupabaseClient,
  paymentSessionId: string | null
): Promise<string | null> {
  if (!paymentSessionId) return null;
  const { data, error } = await service
    .from("payment_sessions")
    .select("expires_at")
    .eq("id", paymentSessionId)
    .maybeSingle();
  if (error) throw error;
  return typeof data?.expires_at === "string" ? data.expires_at : null;
}

export async function getReusableChainPaymentSession(
  service: SupabaseClient,
  orderId: string,
  paymentMethod: "usdt_bep20" | "usdt_trc20"
): Promise<ChainSessionRow | null> {
  const { data, error } = await service
    .from("chain_payment_sessions")
    .select(CHAIN_SESSION_SELECT)
    .eq("order_id", orderId)
    .eq("payment_method", paymentMethod)
    .in("status", [...ACTIVE_CHAIN_SESSION_STATUSES])
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data as ChainSessionRow | null) ?? null;
}

export async function getLatestChainPaymentSession(
  service: SupabaseClient,
  orderId: string,
  paymentMethod: "usdt_bep20" | "usdt_trc20"
): Promise<ChainSessionRow | null> {
  const { data, error } = await service
    .from("chain_payment_sessions")
    .select(CHAIN_SESSION_SELECT)
    .eq("order_id", orderId)
    .eq("payment_method", paymentMethod)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data as ChainSessionRow | null) ?? null;
}

export async function getChainSessionById(
  service: SupabaseClient,
  sessionId: string
): Promise<ChainSessionRow> {
  const { data, error } = await service
    .from("chain_payment_sessions")
    .select(CHAIN_SESSION_SELECT)
    .eq("id", sessionId)
    .single();
  if (error) throw error;
  return data as ChainSessionRow;
}

export async function isPaymentSessionPaid(
  service: SupabaseClient,
  paymentSessionId: string
): Promise<boolean> {
  const { data, error } = await service
    .from("payment_sessions")
    .select("status")
    .eq("id", paymentSessionId)
    .maybeSingle();
  if (error) return false;
  return data?.status === "paid";
}

export async function updateNonFinalChainSession(
  service: SupabaseClient,
  id: string,
  patch: Record<string, unknown>
): Promise<ChainSessionRow> {
  const { data, error } = await service
    .from("chain_payment_sessions")
    .update(patch)
    .eq("id", id)
    .in("status", [...MUTABLE_CHAIN_SESSION_STATUSES])
    .or("manual_review_decision.is.null,manual_review_decision.neq.rejected")
    .select(CHAIN_SESSION_SELECT)
    .maybeSingle();
  if (error) throw error;
  if (data) return data as ChainSessionRow;
  return getChainSessionById(service, id);
}

export async function prepareChainPaymentCompletion(
  service: SupabaseClient,
  input: {
    sessionId: string;
    txHash: string;
    confirmedAmount: string;
    confirmedRawAmount: string;
    allowRecovery: boolean;
    reviewAttemptId?: string | null;
  }
): Promise<{ result: string; attemptId: string | null }> {
  const { data, error } = await service.rpc("prepare_bep20_payment_completion", {
    p_session_id: input.sessionId,
    p_tx_hash: input.txHash,
    p_confirmed_amount: input.confirmedAmount,
    p_confirmed_raw_amount: input.confirmedRawAmount,
    p_allow_stale_retry: input.allowRecovery,
    p_review_attempt_id: input.reviewAttemptId ?? null,
  });
  if (error) throw error;
  const row = (data ?? {}) as { result?: unknown; attempt_id?: unknown };
  return {
    result: String(row.result ?? ""),
    attemptId: typeof row.attempt_id === "string" ? row.attempt_id : null,
  };
}

export async function finishChainPaymentCompletion(
  service: SupabaseClient,
  input: {
    sessionId: string;
    attemptId: string;
    status: "paid" | "payment_failed";
    errorMessage: string | null;
    reviewAttemptId?: string | null;
    staleErrorCode: string;
    invalidResultCode: string;
  },
  createError: ChainErrorFactory
): Promise<ChainSessionRow> {
  const { data, error } = await service.rpc("finish_bep20_payment_completion", {
    p_session_id: input.sessionId,
    p_attempt_id: input.attemptId,
    p_status: input.status,
    p_error_message: input.errorMessage,
    p_review_attempt_id: input.reviewAttemptId ?? null,
  });
  if (error) throw error;
  const result = String((data as { result?: unknown } | null)?.result ?? "");
  if (result === "stale_attempt") {
    throw createError(input.staleErrorCode, "链上支付完成尝试已失效。", 409);
  }
  const row = (data as { session?: unknown } | null)?.session;
  if (!row) {
    throw createError(input.invalidResultCode, "链上支付完成结果无效。", 500);
  }
  return row as ChainSessionRow;
}

export async function updateClaimedChainTransactionStatus(
  service: SupabaseClient,
  chainId: number,
  txHash: string,
  orderId: string,
  status: string
): Promise<void> {
  const { error } = await service
    .from("chain_transactions")
    .update({ status })
    .eq("chain_id", chainId)
    .eq("tx_hash", txHash)
    .eq("order_id", orderId);
  if (error) throw error;
}

export async function ensureChainPaymentSessionRecord(
  service: SupabaseClient,
  input: {
    order: ChainOrderRow;
    channelCode: "usdt_bep20" | "usdt_trc20";
    provider: "bsc_rpc" | "tron_rpc";
    network: "BEP20" | "TRC20";
    sessionPrefix: "BEP20" | "TRC20";
    chainId: number;
    tokenContract: string;
    receiveAddress: string;
    pricing: ChainPricingSnapshot;
    expiresAt: string;
    syncExistingAmount?: boolean;
  }
): Promise<ChainPaymentSessionRef> {
  const { order, channelCode, provider, network, sessionPrefix, chainId, tokenContract, receiveAddress, pricing, expiresAt } = input;
  const { data: existing, error: existingError } = await service
    .from("payment_sessions")
    .select("id,session_no")
    .eq("business_type", "order")
    .eq("business_id", order.id)
    .eq("channel_code", channelCode)
    .in("status", ["pending", "processing"])
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (existingError) throw existingError;
  if (existing?.id && existing.session_no) {
    if (input.syncExistingAmount) {
      await service
        .from("payment_sessions")
        .update({
          requested_amount: pricing.expectedAmount,
          payable_amount: pricing.expectedAmount,
          wallet_address: receiveAddress,
        })
        .eq("id", existing.id)
        .in("status", ["pending", "processing"]);
    }
    return { id: String(existing.id), sessionNo: String(existing.session_no) };
  }

  const sessionNo = `${sessionPrefix}${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const payload = {
    session_no: sessionNo,
    business_type: "order",
    business_id: order.id,
    business_no: order.order_no,
    user_id: order.user_id,
    channel_code: channelCode,
    provider,
    currency: "USDT",
    network,
    requested_amount: pricing.expectedAmount,
    fee_amount: 0,
    payable_amount: pricing.expectedAmount,
    status: "pending",
    payment_type: "address",
    wallet_address: receiveAddress,
    expires_at: expiresAt,
    metadata: {
      chainId,
      asset: "USDT",
      tokenContract,
      orderCurrency: pricing.orderCurrency,
      orderAmount: pricing.orderAmount,
      exchangeRate: pricing.exchangeRate,
      exchangeRateSource: pricing.exchangeRateSource,
      exchangeRateFetchedAt: pricing.exchangeRateFetchedAt,
      exchangeRateExpiresAt: pricing.exchangeRateExpiresAt,
    },
  };
  const { data, error } = await service
    .from("payment_sessions")
    .insert(payload)
    .select("id,session_no")
    .single();
  if (!error && data?.id && data.session_no) {
    return { id: String(data.id), sessionNo: String(data.session_no) };
  }
  if (!isUniqueViolation(error)) throw error;

  const { data: raced, error: racedError } = await service
    .from("payment_sessions")
    .select("id,session_no")
    .eq("business_type", "order")
    .eq("business_id", order.id)
    .eq("channel_code", channelCode)
    .in("status", ["pending", "processing"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (racedError) throw racedError;
  if (!raced?.id || !raced.session_no) throw error;
  return { id: String(raced.id), sessionNo: String(raced.session_no) };
}

export async function ensureChainOrderPaymentRecord(
  service: SupabaseClient,
  input: {
    order: ChainOrderRow;
    paymentSession: ChainPaymentSessionRef;
    channelCode: "usdt_bep20" | "usdt_trc20";
    network: "BEP20" | "TRC20";
    pricing: ChainPricingSnapshot;
    conflictErrorCode: string;
  },
  createError: ChainErrorFactory
): Promise<string> {
  const { order, paymentSession, channelCode, network, pricing, conflictErrorCode } = input;
  const paymentNo = `AUTO-${paymentSession.sessionNo}`;
  const { data: existing, error: existingError } = await service
    .from("order_payments")
    .select("id,order_id,status")
    .eq("payment_no", paymentNo)
    .maybeSingle();
  if (existingError) throw existingError;
  if (existing) {
    if (String(existing.order_id) !== order.id) {
      throw createError(conflictErrorCode, "支付记录已被其他订单占用。", 409);
    }
    if (String(existing.status) !== "paid") {
      const { error: updateError } = await service
        .from("order_payments")
        .update({
          payment_session_id: paymentSession.id,
          payment_method: channelCode,
          channel: channelCode,
          network,
          payable_amount: pricing.expectedAmount,
          payable_currency: pricing.paymentCurrency,
        })
        .eq("id", existing.id)
        .eq("order_id", order.id);
      if (updateError) throw updateError;
    }
    return String(existing.id);
  }

  const payload = {
    payment_no: paymentNo,
    payment_session_id: paymentSession.id,
    order_id: order.id,
    user_id: order.user_id,
    payment_method: channelCode,
    amount: pricing.orderAmount,
    currency: pricing.orderCurrency,
    status: "pending",
    business_type: "order",
    channel: channelCode,
    network,
    business_amount: pricing.orderAmount,
    fee_amount: 0,
    payable_amount: pricing.expectedAmount,
    payable_currency: pricing.paymentCurrency,
    received_amount: 0,
    order_amount: pricing.orderAmount,
    order_currency: pricing.orderCurrency,
  };
  const { data, error } = await service
    .from("order_payments")
    .insert(payload)
    .select("id")
    .single();
  if (!error && data?.id) return String(data.id);
  if (!isUniqueViolation(error)) throw error;

  const { data: raced, error: racedError } = await service
    .from("order_payments")
    .select("id,order_id")
    .eq("payment_no", paymentNo)
    .maybeSingle();
  if (racedError) throw racedError;
  if (!raced?.id || String(raced.order_id) !== order.id) {
    throw createError(conflictErrorCode, "支付记录并发创建冲突。", 409);
  }
  return String(raced.id);
}
