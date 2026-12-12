export type LookupQueryKind =
  | "empty"
  | "uuid"
  | "order_no"
  | "recharge_no"
  | "session_no"
  | "payment_no"
  | "refund_no"
  | "balance_tx_no"
  | "reconciliation_no"
  | "tx_hash"
  | "email"
  | "provider_or_keyword";

export type ClassifiedLookupQuery = {
  kind: LookupQueryKind;
  label: string;
  normalized: string;
};

export type LookupAdvice = {
  tone: "neutral" | "info" | "success" | "warning" | "danger";
  title: string;
  detail: string;
  suggestedAction: string;
};

export function classifyLookupQuery(rawInput: unknown): ClassifiedLookupQuery;

export function deriveOrderLookupAdvice(input: {
  status?: string | null;
  paymentStatus?: string | null;
  deliveryStatus?: string | null;
  hasMismatchedReconciliation?: boolean;
  hasProviderPaidSignal?: boolean;
  hasPendingRefund?: boolean;
}): LookupAdvice;

export function deriveRechargeLookupAdvice(input: {
  status?: string | null;
  hasMismatchedReconciliation?: boolean;
}): LookupAdvice;
