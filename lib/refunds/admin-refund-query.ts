import type { SupabaseClient } from "@supabase/supabase-js";

import { pickPreferredEmail } from "@/lib/admin/guest-email";
import {
  getRefundReasonLabel,
  resolveRefundChannelDisplay,
} from "@/lib/refunds/refund-breakdown";
import { maskEmail } from "@/lib/refunds/refund-utils";
import { escapeIlikePattern, sanitizePostgrestFilterTerm } from "@/lib/security/postgrest-sanitize";

export type RefundQueryRow = Record<string, unknown>;

export const REFUND_SEARCH_MATCH_LIMIT = 50;
export const REFUND_CURSOR_BATCH_SIZE = 1000;
export const REFUND_CURSOR_MAX_PAGES = 50;
export const SEARCH_TOO_BROAD_MESSAGE = "搜索结果过多，请输入更完整的退款单号、订单号或用户邮箱。";

export class RefundSearchTooBroadError extends Error {
  constructor() {
    super(SEARCH_TOO_BROAD_MESSAGE);
    this.name = "RefundSearchTooBroadError";
  }
}

function rowIds(rows: RefundQueryRow[] | null | undefined) {
  return Array.from(new Set((rows ?? []).map((row) => String(row.id ?? "").trim()).filter(Boolean)));
}

function boundedRowIds(rows: RefundQueryRow[] | null | undefined) {
  if ((rows?.length ?? 0) > REFUND_SEARCH_MATCH_LIMIT) throw new RefundSearchTooBroadError();
  return rowIds(rows);
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function findRefundIdsForSearch(supabase: SupabaseClient, q: string) {
  const pattern = `%${escapeIlikePattern(q)}%`;
  const safeOrTerm = sanitizePostgrestFilterTerm(q);
  const orPattern = safeOrTerm ? `%${safeOrTerm}%` : "";
  const isUuid = UUID_PATTERN.test(q);
  const [
    refundMatches,
    providerRefundMatches,
    sessionMatches,
    orderMatches,
    orderEmailMatches,
    profileMatches,
    uuidRefundMatches,
  ] = await Promise.all([
    supabase.from("refund_requests").select("id").ilike("refund_no", pattern).limit(REFUND_SEARCH_MATCH_LIMIT + 1),
    supabase.from("refund_requests").select("id").ilike("provider_refund_id", pattern).limit(REFUND_SEARCH_MATCH_LIMIT + 1),
    orPattern
      ? supabase
          .from("payment_sessions")
          .select("business_id")
          .eq("business_type", "order")
          .or(`provider_order_no.ilike.${orPattern},provider_transaction_id.ilike.${orPattern},session_no.ilike.${orPattern}`)
          .limit(REFUND_SEARCH_MATCH_LIMIT + 1)
      : Promise.resolve({ data: [] as RefundQueryRow[], error: null }),
    supabase.from("orders").select("id").ilike("order_no", pattern).limit(REFUND_SEARCH_MATCH_LIMIT + 1),
    supabase.from("orders").select("id").ilike("customer_email", pattern).limit(REFUND_SEARCH_MATCH_LIMIT + 1),
    supabase.from("profiles").select("id").ilike("email", pattern).limit(REFUND_SEARCH_MATCH_LIMIT + 1),
    isUuid
      ? supabase
          .from("refund_requests")
          .select("id")
          .or(`id.eq.${q},order_id.eq.${q},user_id.eq.${q}`)
          .limit(REFUND_SEARCH_MATCH_LIMIT + 1)
      : Promise.resolve({ data: [] as RefundQueryRow[], error: null }),
  ]);

  if (refundMatches.error) throw refundMatches.error;
  if (providerRefundMatches.error) throw providerRefundMatches.error;
  if (orderMatches.error) throw orderMatches.error;
  if (orderEmailMatches.error) throw orderEmailMatches.error;
  if (profileMatches.error) throw profileMatches.error;
  if (uuidRefundMatches.error) throw uuidRefundMatches.error;

  const directRefundIds = Array.from(
    new Set([
      ...boundedRowIds(refundMatches.data as RefundQueryRow[] | null),
      ...boundedRowIds(providerRefundMatches.data as RefundQueryRow[] | null),
      ...boundedRowIds(uuidRefundMatches.data as RefundQueryRow[] | null),
    ])
  );
  const sessionOrderIds = ((sessionMatches.data ?? []) as RefundQueryRow[])
    .map((row) => String(row.business_id ?? "").trim())
    .filter(Boolean);
  const orderIds = Array.from(
    new Set([
      ...boundedRowIds(orderMatches.data as RefundQueryRow[] | null),
      ...boundedRowIds(orderEmailMatches.data as RefundQueryRow[] | null),
      ...sessionOrderIds,
    ])
  );
  if (orderIds.length > REFUND_SEARCH_MATCH_LIMIT) throw new RefundSearchTooBroadError();
  const userIds = boundedRowIds(profileMatches.data as RefundQueryRow[] | null);
  const [orderRefundMatches, userRefundMatches] = await Promise.all([
    orderIds.length
      ? supabase.from("refund_requests").select("id").in("order_id", orderIds).limit(REFUND_SEARCH_MATCH_LIMIT + 1)
      : Promise.resolve({ data: [] as RefundQueryRow[], error: null }),
    userIds.length
      ? supabase.from("refund_requests").select("id").in("user_id", userIds).limit(REFUND_SEARCH_MATCH_LIMIT + 1)
      : Promise.resolve({ data: [] as RefundQueryRow[], error: null }),
  ]);

  if (orderRefundMatches.error) throw orderRefundMatches.error;
  if (userRefundMatches.error) throw userRefundMatches.error;

  const matchingRefundIds = Array.from(
    new Set([
      ...directRefundIds,
      ...boundedRowIds(orderRefundMatches.data as RefundQueryRow[] | null),
      ...boundedRowIds(userRefundMatches.data as RefundQueryRow[] | null),
    ])
  );
  if (matchingRefundIds.length > REFUND_SEARCH_MATCH_LIMIT) throw new RefundSearchTooBroadError();
  return matchingRefundIds;
}

export async function loadProfilesById(supabase: SupabaseClient, rows: RefundQueryRow[]) {
  const userIds = Array.from(new Set(rows.map((row) => String(row.user_id ?? "").trim()).filter(Boolean)));
  if (!userIds.length) return new Map<string, RefundQueryRow>();

  const map = new Map<string, RefundQueryRow>();
  for (let i = 0; i < userIds.length; i += 200) {
    const chunk = userIds.slice(i, i + 200);
    const { data, error } = await supabase
      .from("profiles")
      .select("id,email,display_name")
      .in("id", chunk);
    if (error) throw error;
    for (const profile of (data ?? []) as RefundQueryRow[]) {
      map.set(String(profile.id ?? ""), profile);
    }
  }
  return map;
}

export async function loadAllRefundSummaryRows(
  supabase: SupabaseClient,
  options?: { startIso?: string; endIso?: string }
): Promise<{ ok: true; rows: RefundQueryRow[] } | { ok: false }> {
  const allRows: RefundQueryRow[] = [];
  for (let pageIdx = 0; pageIdx < REFUND_CURSOR_MAX_PAGES; pageIdx += 1) {
    const batchFrom = pageIdx * REFUND_CURSOR_BATCH_SIZE;
    const batchTo = batchFrom + REFUND_CURSOR_BATCH_SIZE - 1;
    let query = supabase
      .from("refund_requests")
      .select("id,status,refund_method,provider_status,reason_code,approved_amount,requested_amount,orders(payment_method)")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(batchFrom, batchTo);
    if (options?.startIso) query = query.gte("created_at", options.startIso);
    if (options?.endIso) query = query.lte("created_at", options.endIso);
    const { data, error } = await query;
    if (error) {
      console.error("[Admin Refunds] summary cursor page failed", { pageIdx, message: error.message });
      return { ok: false };
    }
    const batch = (data ?? []) as RefundQueryRow[];
    allRows.push(...batch);
    if (batch.length < REFUND_CURSOR_BATCH_SIZE) {
      break;
    }
  }
  return { ok: true, rows: allRows };
}

export function applyRefundStatusFilter<
  T extends { eq: (col: string, val: string) => T; in: (col: string, vals: string[]) => T }
>(query: T, status: string | undefined): T {
  if (!status || status === "all") return query;
  if (status === "in_flight") {
    return query.in("status", ["requested", "reviewing", "approved", "processing"]);
  }
  if (status === "failed_or_rejected") {
    return query.in("status", ["failed", "rejected"]);
  }
  return query.eq("status", status);
}

export function isRefundDisplayChannelFilter(
  channel: string | undefined
): channel is "alipay" | "wechat" | "usdt" | "other" {
  return channel === "alipay" || channel === "wechat" || channel === "usdt" || channel === "other";
}

export async function loadDisplayChannelFilteredPage(
  supabase: SupabaseClient,
  options: {
    channel: "alipay" | "wechat" | "usdt" | "other";
    status?: string;
    start?: string;
    end?: string;
    matchingRefundIds: string[] | null;
    from: number;
    to: number;
    maxMatched?: number;
  }
): Promise<{ rows: RefundQueryRow[]; total: number; error: unknown | null }> {
  const matched: RefundQueryRow[] = [];
  const hasLimit = typeof options.maxMatched === "number" && options.maxMatched > 0;
  let exceededLimit = false;
  for (let pageIdx = 0; pageIdx < REFUND_CURSOR_MAX_PAGES; pageIdx += 1) {
    const batchFrom = pageIdx * REFUND_CURSOR_BATCH_SIZE;
    const batchTo = batchFrom + REFUND_CURSOR_BATCH_SIZE - 1;
    let batchQuery = supabase
      .from("refund_requests")
      .select("*,orders(order_no,customer_email,total_amount,currency,status,payment_status,payment_method,delivery_type,created_at)")
      .in("refund_method", ["external", "manual"])
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(batchFrom, batchTo);

    batchQuery = applyRefundStatusFilter(batchQuery, options.status);
    if (options.start) batchQuery = batchQuery.gte("created_at", options.start);
    if (options.end) batchQuery = batchQuery.lte("created_at", options.end);
    if (options.matchingRefundIds) batchQuery = batchQuery.in("id", options.matchingRefundIds);

    const { data, error } = await batchQuery;
    if (error) return { rows: [], total: 0, error };
    const batch = (data ?? []) as RefundQueryRow[];
    for (const row of batch) {
      const resolved = resolveRefundChannelDisplay(row);
      const hits =
        options.channel === "other"
          ? resolved.key === "other" || resolved.key === "usdt"
          : resolved.key === options.channel;
      if (hits) {
        matched.push(row);
        if (hasLimit && matched.length > options.maxMatched!) {
          exceededLimit = true;
          break;
        }
      }
    }
    if (exceededLimit || batch.length < REFUND_CURSOR_BATCH_SIZE) {
      break;
    }
  }
  return {
    rows: matched.slice(options.from, options.to + 1),
    total: matched.length,
    error: null,
  };
}

function money(value: unknown) {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function normalizeAdminRefund(row: RefundQueryRow, profile: RefundQueryRow | null) {
  const order = row.orders && typeof row.orders === "object" ? (row.orders as RefundQueryRow) : null;
  const snapshot =
    row.delivery_status_snapshot && typeof row.delivery_status_snapshot === "object"
      ? (row.delivery_status_snapshot as RefundQueryRow)
      : {};
  const deliveredCount = Number(snapshot.delivered_count ?? 0);
  const requested = money(row.requested_amount);
  const approved = row.approved_amount == null ? null : money(row.approved_amount);
  const createdAt = text(row.created_at);
  const resolvedEmail = pickPreferredEmail(order?.customer_email, profile?.email) ?? "";
  const channelDisplay = resolveRefundChannelDisplay({
    refund_method: row.refund_method,
    provider_status: row.provider_status,
    reason_code: row.reason_code,
    payment_method: order?.payment_method,
  });
  const reasonCode = String(row.reason_code ?? "other");
  return {
    id: String(row.id ?? ""),
    refundNo: String(row.refund_no ?? ""),
    orderNo: String(order?.order_no ?? ""),
    userId: String(row.user_id ?? ""),
    userEmail: resolvedEmail,
    userLabel: resolvedEmail ? maskEmail(resolvedEmail) : "游客（未绑定邮箱）",
    requestedAmount: requested,
    approvedAmount: approved,
    currency: String(row.currency ?? order?.currency ?? "CNY"),
    paymentMethod: String(order?.payment_method ?? "-"),
    refundMethod: String(row.refund_method ?? "balance"),
    channelKey: channelDisplay.key,
    channelLabel: channelDisplay.label,
    reasonCode,
    reasonLabel: getRefundReasonLabel(reasonCode),
    reasonDetail: text(row.reason_detail),
    contactInfo: text(row.contact_info),
    status: String(row.status ?? "requested"),
    providerRefundId: text(row.provider_refund_id),
    providerStatus: text(row.provider_status),
    deliveryDelivered: deliveredCount > 0,
    deliverySnapshot: snapshot,
    reviewNote: text(row.review_note),
    userVisibleNote: text(row.user_visible_note),
    createdAt,
    reviewedAt: text(row.reviewed_at),
    completedAt: text(row.completed_at),
    failedAt: text(row.failed_at),
    waitHours: createdAt ? Math.max(0, Math.round((Date.now() - new Date(createdAt).getTime()) / 36_000) / 100) : null,
    order,
  };
}
