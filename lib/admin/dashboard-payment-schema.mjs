export const DASHBOARD_PAYMENT_CHANNELS_SELECT =
  "code,display_name,enabled,configured,provider,network,merchant_id,api_url";

export const DASHBOARD_PAYMENT_CALLBACKS_SELECT =
  "id,channel,business_id,process_result,received_at";

export const DASHBOARD_PAYMENT_RECONCILIATIONS_SELECT =
  "id,result,created_at";

export const DASHBOARD_PAYMENT_RECONCILIATIONS_DEDUPED_SELECT =
  "id,payment_session_id,business_id,result,checked_at,created_at";

export const DASHBOARD_PAYMENT_CALLBACK_EXCEPTION_RESULTS = [
  "signature_failed",
  "amount_mismatch",
  "currency_mismatch",
  "business_not_found",
  "order_not_found",
  "processing_failed",
];

const CALLBACK_EXCEPTION_RESULTS = new Set(DASHBOARD_PAYMENT_CALLBACK_EXCEPTION_RESULTS);

const RECONCILIATION_EXCEPTION_RESULTS = new Set([
  "mismatched",
  "query_failed",
  "manual_review",
]);

function text(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function normalizeDashboardPaymentChannel(row) {
  return {
    code: text(row?.code),
    label: text(row?.display_name),
    enabled: row?.enabled === true,
    configured: row?.configured === true,
    provider: text(row?.provider),
    network: text(row?.network),
    merchantId: text(row?.merchant_id),
    apiUrl: text(row?.api_url),
  };
}

export function normalizeDashboardPaymentCallback(row) {
  return {
    id: text(row?.id),
    channel: text(row?.channel),
    businessId: text(row?.business_id),
    status: text(row?.process_result),
    createdAt: text(row?.received_at),
  };
}

export function normalizeDashboardPaymentReconciliation(row) {
  return {
    id: text(row?.id),
    status: text(row?.result),
    createdAt: text(row?.created_at),
  };
}

export function isDashboardPaymentCallbackException(row) {
  return CALLBACK_EXCEPTION_RESULTS.has(text(row?.status));
}

export function isDashboardPaymentReconciliationException(row) {
  return RECONCILIATION_EXCEPTION_RESULTS.has(text(row?.status));
}

export function countLatestReconciliationExceptions(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  const latestByGroup = new Map();
  for (const row of rows) {
    const key = text(row?.payment_session_id) ?? text(row?.business_id) ?? text(row?.id);
    if (!key) continue;
    const ts = Date.parse(String(row?.checked_at ?? row?.created_at ?? "")) || 0;
    const prev = latestByGroup.get(key);
    if (!prev || ts >= prev.ts) {
      latestByGroup.set(key, { ts, status: text(row?.result ?? row?.status) });
    }
  }
  let count = 0;
  for (const entry of latestByGroup.values()) {
    if (RECONCILIATION_EXCEPTION_RESULTS.has(entry.status)) count += 1;
  }
  return count;
}
