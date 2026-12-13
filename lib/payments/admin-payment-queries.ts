import { sanitizeAdminEmail } from "@/lib/admin/guest-email";
import type { AdminPaymentRecord, PaymentBusinessType, UnifiedPaymentStatus } from "./admin-payment-types";
import { normalizeUnifiedPaymentStatus } from "./admin-payment-types";

export type PaymentListFilters = {
  search?: string;
  businessType?: string;
  channel?: string;
  status?: string;
  startDate?: string;
  endDate?: string;
  sort?: string;
  view?: string;
  exceptionType?: string;
  rechargeOnly?: boolean;
};

export const adminOrderPaymentSelect = `
  id,
  payment_no,
  order_id,
  user_id,
  payment_method,
  amount,
  currency,
  status,
  transaction_reference,
  user_note,
  admin_note,
  submitted_at,
  reviewed_at,
  created_at,
  updated_at,
  business_type,
  channel,
  network,
  business_amount,
  order_amount,
  order_currency,
  fee_amount,
  payable_amount,
  payable_currency,
  received_amount,
  received_currency,
  provider_trade_no,
  paid_at,
  callback_status,
  exception_type,
  error_summary,
  orders(order_no,total_amount,customer_email,payment_status,status,fulfillment_status)
`;

export const adminRechargeSelect = `
  id,
  recharge_no,
  user_id,
  user_email,
  channel,
  channel_code,
  channel_name,
  provider,
  currency,
  network,
  amount,
  requested_amount,
  fee_amount,
  payable_amount,
  received_amount,
  credited_amount,
  requested_cny_amount,
  expected_usdt_amount,
  actual_received_usdt,
  credited_cny_amount,
  settlement_currency,
  review_mode,
  status,
  provider_trade_no,
  transaction_reference,
  paid_at,
  callback_status,
  exception_type,
  error_summary,
  user_note,
  admin_note,
  expires_at,
  created_at,
  updated_at
`;

type AnyRow = Record<string, any>;

function numberValue(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function stringOrNull(value: unknown) {
  return typeof value === "string" && value.trim() ? value : null;
}

function decimalStringOrNull(value: unknown) {
  if (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value.trim())) return value.trim();
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return String(value);
  return null;
}

export function normalizeOrderPaymentRow(row: AnyRow): AdminPaymentRecord {
  const order = row.orders && typeof row.orders === "object" ? row.orders : null;
  const amount = numberValue(row.amount);
  const businessAmount = numberValue(row.order_amount ?? row.business_amount ?? order?.total_amount ?? amount);
  const businessCurrency = stringOrNull(row.order_currency) ?? stringOrNull(row.currency);
  const feeAmount = numberValue(row.fee_amount);
  const payableAmount = numberValue(row.payable_amount ?? amount);
  const payableCurrency = stringOrNull(row.payable_currency) ?? stringOrNull(row.currency);
  const receivedAmount = numberValue(row.received_amount ?? (row.status === "paid" ? amount : 0));
  const receivedCurrency = stringOrNull(row.received_currency) ?? (receivedAmount > 0 ? payableCurrency : null);
  const channel = stringOrNull(row.channel) ?? stringOrNull(row.payment_method);

  return {
    id: String(row.id ?? ""),
    source: "order_payments",
    user_id: stringOrNull(row.user_id),
    order_id: stringOrNull(row.order_id),
    fulfillment_status: stringOrNull(order?.fulfillment_status),
    payment_no: String(row.payment_no ?? ""),
    business_type: "order",
    business_no: stringOrNull(order?.order_no),
    user_email: sanitizeAdminEmail(order?.customer_email),
    channel,
    network: stringOrNull(row.network),
    business_amount: businessAmount,
    business_currency: businessCurrency,
    fee_amount: feeAmount,
    payable_amount: payableAmount,
    payable_currency: payableCurrency,
    received_amount: receivedAmount,
    received_currency: receivedCurrency,
    platform_net_amount: Math.max(receivedAmount - feeAmount, 0),
    status: normalizeUnifiedPaymentStatus(row.status === "submitted" || row.status === "under_review" ? "processing" : row.status),
    raw_status: stringOrNull(row.status),
    provider_trade_no: stringOrNull(row.provider_trade_no),
    payment_session_no: stringOrNull(row.payment_session_no ?? row.session_no),
    transaction_reference: stringOrNull(row.transaction_reference),
    callback_status: stringOrNull(row.callback_status),
    exception_type: stringOrNull(row.exception_type),
    error_summary: stringOrNull(row.error_summary),
    user_note: stringOrNull(row.user_note),
    admin_note: stringOrNull(row.admin_note),
    created_at: String(row.created_at ?? ""),
    paid_at: stringOrNull(row.paid_at ?? row.reviewed_at),
    updated_at: String(row.updated_at ?? row.created_at ?? ""),
  };
}

export function normalizeRechargeRow(row: AnyRow): AdminPaymentRecord {
  const requestedCnyAmount = decimalStringOrNull(row.requested_cny_amount);
  const expectedUsdtAmount = decimalStringOrNull(row.expected_usdt_amount);
  const actualReceivedUsdt = decimalStringOrNull(row.actual_received_usdt);
  const creditedCnyAmount = decimalStringOrNull(row.credited_cny_amount);
  const settlementCurrency = stringOrNull(row.settlement_currency);
  const businessAmount = numberValue(requestedCnyAmount ?? row.requested_amount ?? row.amount);
  const businessCurrency = stringOrNull(row.currency);
  const feeAmount = numberValue(row.fee_amount);
  const payableAmount = numberValue(row.payable_amount ?? businessAmount + feeAmount);
  const payableCurrency = stringOrNull(row.currency);
  const receivedAmount = numberValue(row.credited_amount ?? row.received_amount);
  const receivedCurrency = stringOrNull(row.currency);

  const rawStatus = stringOrNull(row.status);
  const expiresAtMs = typeof row.expires_at === "string" && row.expires_at ? Date.parse(row.expires_at) : NaN;
  const isOverdueUnpaid =
    (rawStatus === "pending" || rawStatus === "waiting_payment" || rawStatus === "created") &&
    !row.paid_at &&
    receivedAmount === 0 &&
    !stringOrNull(row.transaction_reference ?? row.submitted_tx_hash ?? row.tx_hash) &&
    Number.isFinite(expiresAtMs) &&
    expiresAtMs + 60_000 < Date.now();
  const effectiveStatus = isOverdueUnpaid ? "expired" : rawStatus;

  return {
    id: String(row.id ?? ""),
    source: "account_recharges",
    user_id: stringOrNull(row.user_id),
    provider: stringOrNull(row.provider),
    payment_no: String(row.recharge_no ?? ""),
    business_type: "recharge",
    business_no: String(row.recharge_no ?? ""),
    user_email: sanitizeAdminEmail(row.user_email),
    channel: stringOrNull(row.channel_code ?? row.channel),
    network: stringOrNull(row.network),
    business_amount: businessAmount,
    business_currency: businessCurrency,
    fee_amount: feeAmount,
    payable_amount: payableAmount,
    payable_currency: payableCurrency,
    received_amount: receivedAmount,
    received_currency: receivedCurrency,
    platform_net_amount: Math.max(receivedAmount - feeAmount, 0),
    status: normalizeUnifiedPaymentStatus(effectiveStatus),
    raw_status: effectiveStatus,
    provider_trade_no: stringOrNull(row.provider_trade_no),
    payment_session_no: stringOrNull(row.payment_session_no ?? row.session_no),
    transaction_reference: stringOrNull(row.transaction_reference ?? row.submitted_tx_hash ?? row.tx_hash),
    callback_status: stringOrNull(row.callback_status),
    exception_type: stringOrNull(row.exception_type),
    error_summary: stringOrNull(row.error_summary),
    user_note: stringOrNull(row.user_note),
    admin_note: stringOrNull(row.admin_note),
    created_at: String(row.created_at ?? ""),
    paid_at: stringOrNull(row.paid_at),
    updated_at: String(row.updated_at ?? row.created_at ?? ""),
    requested_cny_amount: requestedCnyAmount,
    expected_usdt_amount: expectedUsdtAmount,
    actual_received_usdt: actualReceivedUsdt,
    credited_cny_amount: creditedCnyAmount,
    settlement_currency: settlementCurrency,
    review_mode: stringOrNull(row.review_mode),
  };
}

export function filterPaymentRecords(rows: AdminPaymentRecord[], filters: PaymentListFilters) {
  const search = (filters.search ?? "").trim().toLowerCase();
  const start = filters.startDate ? new Date(`${filters.startDate}T00:00:00+08:00`).getTime() : null;
  const end = filters.endDate ? new Date(`${filters.endDate}T23:59:59.999+08:00`).getTime() : null;

  return rows.filter((row) => {
    if (filters.rechargeOnly && row.business_type !== "recharge") return false;
    if (filters.businessType && filters.businessType !== "all" && row.business_type !== filters.businessType) return false;
    if (filters.channel && filters.channel !== "all" && row.channel !== filters.channel) return false;
    if (filters.status && filters.status !== "all" && row.status !== filters.status) return false;
    if (filters.view === "exceptions" && !row.exception_type) return false;
    if (filters.exceptionType && filters.exceptionType !== "all" && row.exception_type !== filters.exceptionType) return false;
    if (start !== null && new Date(row.created_at).getTime() < start) return false;
    if (end !== null && new Date(row.created_at).getTime() > end) return false;
    if (!search) return true;
    return [row.id, row.user_id, row.order_id, row.payment_no, row.business_no, row.user_email, row.provider_trade_no, row.payment_session_no, row.transaction_reference]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(search));
  });
}

export function sortPaymentRecords(rows: AdminPaymentRecord[], sort = "created_desc") {
  const nextRows = [...rows];
  nextRows.sort((a, b) => {
    if (sort === "created_asc") return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    if (sort === "amount_desc") return b.payable_amount - a.payable_amount;
    if (sort === "amount_asc") return a.payable_amount - b.payable_amount;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });
  return nextRows;
}

export function isPaymentSchemaMissing(error: unknown) {
  const message = error && typeof error === "object" && "message" in error
    ? String((error as { message?: unknown }).message ?? "")
    : String(error ?? "");
  return /order_payments|account_recharges|payment_callback_logs|payment_channels|schema cache|PGRST205|42P01|42703/i.test(message);
}

export function sanitizePaymentError(error: unknown, fallback = "支付数据加载失败") {
  if (isPaymentSchemaMissing(error)) return "支付数据库尚未初始化，请先执行支付管理 migration。";
  return fallback;
}

type PaymentSessionLookupClient = {
  from: (table: string) => any;
};

export async function attachPaymentSessionRefs(
  client: PaymentSessionLookupClient | null | undefined,
  records: AdminPaymentRecord[],
): Promise<AdminPaymentRecord[]> {
  if (!client || records.length === 0) return records;

  const missingBusinessIds = new Set<string>();
  for (const record of records) {
    if (record.provider_trade_no && record.payment_session_no) continue;
    const bizId = record.source === "account_recharges" ? record.id : record.order_id;
    if (bizId) missingBusinessIds.add(bizId);
  }
  if (missingBusinessIds.size === 0) return records;

  const sessionMap = new Map<string, { providerOrderNo: string | null; sessionNo: string | null; paid: boolean }>();
  const idList = Array.from(missingBusinessIds);
  const chunkSize = 200;

  try {
    for (let i = 0; i < idList.length; i += chunkSize) {
      const chunk = idList.slice(i, i + chunkSize);
      const { data, error } = await client
        .from("payment_sessions")
        .select("business_type,business_id,session_no,provider_order_no,provider_transaction_id,status,created_at")
        .in("business_id", chunk)
        .order("created_at", { ascending: false });
      if (error || !Array.isArray(data)) continue;
      for (const row of data as Record<string, unknown>[]) {
        const bType = stringOrNull(row.business_type);
        const bId = stringOrNull(row.business_id);
        if (!bType || !bId) continue;
        const key = `${bType}:${bId}`;
        const providerOrderNo = stringOrNull(row.provider_order_no) ?? stringOrNull(row.provider_transaction_id);
        const sessionNo = stringOrNull(row.session_no);
        const paid = row.status === "paid";
        const current = sessionMap.get(key);
        if (!current) {
          sessionMap.set(key, { providerOrderNo, sessionNo, paid });
        } else if ((!current.providerOrderNo && providerOrderNo) || (paid && providerOrderNo && !current.paid)) {
          sessionMap.set(key, {
            providerOrderNo: providerOrderNo ?? current.providerOrderNo,
            sessionNo: sessionNo ?? current.sessionNo,
            paid: paid || current.paid,
          });
        } else if (!current.sessionNo && sessionNo) {
          sessionMap.set(key, { ...current, sessionNo });
        }
      }
    }
  } catch {
    return records;
  }

  if (sessionMap.size === 0) return records;

  return records.map((record) => {
    const bizType = record.source === "account_recharges" ? "recharge" : "order";
    const bizId = record.source === "account_recharges" ? record.id : record.order_id;
    if (!bizId) return record;
    const match = sessionMap.get(`${bizType}:${bizId}`);
    if (!match) return record;
    const nextProviderTradeNo = record.provider_trade_no ?? match.providerOrderNo;
    const nextSessionNo = record.payment_session_no ?? match.sessionNo;
    if (nextProviderTradeNo === record.provider_trade_no && nextSessionNo === record.payment_session_no) {
      return record;
    }
    return {
      ...record,
      provider_trade_no: nextProviderTradeNo,
      payment_session_no: nextSessionNo,
    };
  });
}
