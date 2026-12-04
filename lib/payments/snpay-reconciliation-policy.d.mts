export const SNPAY_RECONCILIATION: Readonly<{
  pendingCadenceMs: number;
  expiredCadenceMs: number;
  lookbackMs: number;
  minimumAgeMs: number;
  batchSize: number;
  queryTimeoutMs: number;
  batchTimeoutMs: number;
}>;

export type SnpaySessionLike = {
  provider?: string | null;
  channel_code?: string | null;
  business_type?: string | null;
  business_id?: string | null;
  business_no?: string | null;
  user_id?: string | null;
  status?: string | null;
  currency?: string | null;
  payable_amount?: number | string | null;
  fee_amount?: number | string | null;
  provider_order_no?: string | null;
  session_no?: string | null;
  created_at?: string | null;
  expires_at?: string | null;
  last_synced_at?: string | null;
};

export type SnpayRechargeLike = {
  created_at?: string | null;
  expires_at?: string | null;
};

export type SnpayOrderLike = {
  id?: string | null;
  order_no?: string | null;
  user_id?: string | null;
  currency?: string | null;
  payment_method?: string | null;
  total_amount?: number | string | null;
  status?: string | null;
  payment_status?: string | null;
  reservation_released_at?: string | null;
  created_at?: string | null;
  payment_expires_at?: string | null;
};

export type SnpayProviderQueryLike = {
  found?: boolean;
  paid?: boolean;
  status?: string | null;
  currency?: string | null;
  amount?: number | string | null;
  paidAt?: string | null;
  providerChannel?: string | null;
  providerTransactionId?: string | null;
  rawSummary?: { outTradeNo?: string | null } | null;
  rawSummarySafe?: {
    signatureVerified?: boolean;
    timestampVerified?: boolean;
    identityVerified?: boolean;
  } | null;
};

export type SnpayReconciliationDecision = {
  kind: "not_found" | "manual_review" | "unpaid" | "complete" | "skipped";
  reason: string;
};

export function snpayCandidateReason(
  session: SnpaySessionLike | null | undefined,
  nowMs?: number,
  options?: { interactive?: boolean }
): string | null;

export function snpayPaidDecision(
  session: SnpaySessionLike,
  recharge: SnpayRechargeLike,
  provider: SnpayProviderQueryLike | null | undefined,
  nowMs?: number
): SnpayReconciliationDecision;

export function snpayOrderParentReason(
  session: SnpaySessionLike,
  order: SnpayOrderLike | null | undefined
): string | null;

export function snpayOrderPaidDecision(
  session: SnpaySessionLike,
  order: SnpayOrderLike | null | undefined,
  provider: SnpayProviderQueryLike | null | undefined,
  nowMs?: number
): SnpayReconciliationDecision;
