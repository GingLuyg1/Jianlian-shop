import { NextResponse } from "next/server";

import { getServerAdminContext } from "@/lib/auth/require-admin";
import { expireOverduePaymentsAndRecharges } from "@/lib/payments/expire-stale-records";
import {
  adminOrderPaymentSelect,
  adminRechargeSelect,
  attachPaymentSessionRefs,
  isPaymentSchemaMissing,
  normalizeOrderPaymentRow,
  normalizeRechargeRow,
  sanitizePaymentError,
  sortPaymentRecords,
} from "@/lib/payments/admin-payment-queries";
import type { AdminPaymentRecord } from "@/lib/payments/admin-payment-types";
import { sanitizePostgrestFilterTerm } from "@/lib/security/postgrest-sanitize";
import { getShanghaiDayBoundsIso } from "@/lib/supabase/paginated-select";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const EXPIRE_SWEEP_COOLDOWN_MS = 60_000;
const MAX_MERGED_WINDOW = 1000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let lastExpireSweepAt = 0;

function triggerBackgroundExpireSweep(service: ReturnType<typeof getSupabaseServiceRoleClient>) {
  if (!service) return;
  const now = Date.now();
  if (now - lastExpireSweepAt < EXPIRE_SWEEP_COOLDOWN_MS) return;
  lastExpireSweepAt = now;
  void expireOverduePaymentsAndRecharges(service).catch(() => null);
}

function parsePositiveInt(raw: string | null, fallback: number, min: number, max: number) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function mapStatusToOrderPaymentStatuses(status: string): string[] | null {
  switch (status) {
    case "paid":
      return ["paid", "succeeded", "completed"];
    case "processing":
      return ["processing", "submitted", "under_review", "reviewing", "approved"];
    case "pending":
      return ["pending", "waiting_payment", "created", "unpaid"];
    case "failed":
      return ["failed", "rejected"];
    case "expired":
      return ["expired"];
    case "cancelled":
      return ["cancelled", "canceled", "closed"];
    case "refunded":
      return ["refunded", "partially_refunded"];
    default:
      return null;
  }
}

function mapStatusToRechargeStatuses(status: string): string[] | null {
  switch (status) {
    case "paid":
      return ["paid", "succeeded", "completed"];
    case "processing":
      return ["processing", "submitted", "under_review", "reviewing", "approved"];
    case "pending":
      return ["pending", "waiting_payment", "created"];
    case "failed":
      return ["failed", "rejected"];
    case "expired":
      return ["expired"];
    case "cancelled":
      return ["cancelled", "canceled", "closed"];
    case "refunded":
      return ["refunded"];
    default:
      return null;
  }
}

export async function GET(request: Request) {
  const admin = await getServerAdminContext();
  if (!admin.ok) return NextResponse.json({ error: admin.message }, { status: admin.status });

  const { searchParams } = new URL(request.url);
  const page = parsePositiveInt(searchParams.get("page"), 1, 1, 10000);
  const pageSize = parsePositiveInt(searchParams.get("pageSize"), 20, 10, 100);
  const filters = {
    search: (searchParams.get("search") ?? "").trim(),
    businessType: searchParams.get("businessType") ?? "all",
    channel: (searchParams.get("channel") ?? "all").trim(),
    status: (searchParams.get("status") ?? "all").trim(),
    startDate: searchParams.get("startDate") ?? "",
    endDate: searchParams.get("endDate") ?? "",
    sort: searchParams.get("sort") ?? "created_desc",
    view: searchParams.get("view") ?? "all",
    exceptionType: searchParams.get("exceptionType") ?? "all",
  };

  const startBounds = filters.startDate ? getShanghaiDayBoundsIso(filters.startDate) : null;
  const endBounds = filters.endDate ? getShanghaiDayBoundsIso(filters.endDate) : null;
  const wantOrders = filters.businessType === "all" || filters.businessType === "order";
  const wantRecharges = filters.businessType === "all" || filters.businessType === "recharge";
  const isAmountSort = filters.sort === "amount_desc" || filters.sort === "amount_asc";
  const ascending = filters.sort === "created_asc" || filters.sort === "amount_asc";
  const from = (page - 1) * pageSize;
  const singleTableMode = wantOrders !== wantRecharges;
  const rangeFrom = singleTableMode ? from : 0;
  const rangeTo = singleTableMode
    ? from + pageSize - 1
    : Math.min(from + pageSize - 1, MAX_MERGED_WINDOW - 1);

  try {
    const service = getSupabaseServiceRoleClient();
    const reader = service ?? admin.supabase;
    // Non-blocking throttled expiration sweep (never stalls admin pagination).
    triggerBackgroundExpireSweep(service);

    const safeSearch = filters.search ? sanitizePostgrestFilterTerm(filters.search, 120) : "";
    const safeChannel =
      filters.channel && filters.channel !== "all"
        ? sanitizePostgrestFilterTerm(filters.channel, 60)
        : "";

    // Optional lightweight lookup for order_no / customer_email / session_no when search is provided
    let matchedOrderIds: string[] = [];
    let matchedRechargeIds: string[] = [];
    if (safeSearch) {
      const [orderMatches, sessionMatches] = await Promise.all([
        wantOrders
          ? reader
              .from("orders")
              .select("id")
              .or(`order_no.ilike.%${safeSearch}%,customer_email.ilike.%${safeSearch}%`)
              .limit(100)
          : Promise.resolve({ data: null, error: null }),
        reader
          .from("payment_sessions")
          .select("business_type,business_id")
          .or(
            `session_no.ilike.%${safeSearch}%,provider_order_no.ilike.%${safeSearch}%,provider_transaction_id.ilike.%${safeSearch}%`
          )
          .limit(100),
      ]);
      const orderIdSet = new Set<string>();
      const rechargeIdSet = new Set<string>();
      for (const row of (orderMatches.data ?? []) as Array<{ id?: unknown }>) {
        if (typeof row.id === "string" && row.id) orderIdSet.add(row.id);
      }
      for (const row of (sessionMatches.data ?? []) as Array<{ business_type?: unknown; business_id?: unknown }>) {
        const bId = typeof row.business_id === "string" ? row.business_id : "";
        if (!bId) continue;
        if (row.business_type === "recharge") rechargeIdSet.add(bId);
        else orderIdSet.add(bId);
      }
      matchedOrderIds = Array.from(orderIdSet).slice(0, 100);
      matchedRechargeIds = Array.from(rechargeIdSet).slice(0, 100);
    }

    const orderQueryPromise = wantOrders
      ? (() => {
          let q = admin.supabase
            .from("order_payments")
            .select(adminOrderPaymentSelect, { count: "exact" });
          if (startBounds) q = q.gte("created_at", startBounds.startIso);
          if (endBounds) q = q.lte("created_at", endBounds.endIso);
          if (filters.view === "exceptions") q = q.not("exception_type", "is", null);
          if (filters.exceptionType && filters.exceptionType !== "all") {
            q = q.eq("exception_type", filters.exceptionType);
          }
          if (safeChannel) {
            q = q.or(`channel.eq.${safeChannel},payment_method.eq.${safeChannel}`);
          }
          if (filters.status && filters.status !== "all") {
            const mapped = mapStatusToOrderPaymentStatuses(filters.status);
            if (mapped) q = q.in("status", mapped);
            else q = q.eq("status", filters.status);
          }
          if (safeSearch) {
            const clauses = [
              `payment_no.ilike.%${safeSearch}%`,
              `provider_trade_no.ilike.%${safeSearch}%`,
              `transaction_reference.ilike.%${safeSearch}%`,
            ];
            if (UUID_PATTERN.test(safeSearch)) {
              clauses.unshift(`id.eq.${safeSearch}`, `order_id.eq.${safeSearch}`, `user_id.eq.${safeSearch}`);
            }
            if (matchedOrderIds.length > 0) {
              clauses.push(`order_id.in.(${matchedOrderIds.join(",")})`);
            }
            q = q.or(clauses.join(","));
          }
          q = isAmountSort
            ? q.order("payable_amount", { ascending, nullsFirst: false }).order("created_at", { ascending: false })
            : q.order("created_at", { ascending });
          return q.range(rangeFrom, rangeTo);
        })()
      : Promise.resolve({ data: [] as Record<string, unknown>[], count: 0, error: null });

    const rechargeQueryPromise = wantRecharges
      ? (() => {
          let q = admin.supabase
            .from("account_recharges")
            .select(adminRechargeSelect, { count: "exact" });
          if (startBounds) q = q.gte("created_at", startBounds.startIso);
          if (endBounds) q = q.lte("created_at", endBounds.endIso);
          if (filters.view === "exceptions") q = q.not("exception_type", "is", null);
          if (filters.exceptionType && filters.exceptionType !== "all") {
            q = q.eq("exception_type", filters.exceptionType);
          }
          if (safeChannel) {
            q = q.or(`channel_code.eq.${safeChannel},channel.eq.${safeChannel}`);
          }
          if (filters.status && filters.status !== "all") {
            if (filters.status === "expired") {
              const overdueIso = new Date(Date.now() - 60_000).toISOString();
              q = q.or(
                `status.eq.expired,and(status.in.(pending,waiting_payment,created),expires_at.lt.${overdueIso})`
              );
            } else {
              const mapped = mapStatusToRechargeStatuses(filters.status);
              if (mapped) q = q.in("status", mapped);
              else q = q.eq("status", filters.status);
            }
          }
          if (safeSearch) {
            const clauses = [
              `recharge_no.ilike.%${safeSearch}%`,
              `user_email.ilike.%${safeSearch}%`,
              `provider_trade_no.ilike.%${safeSearch}%`,
              `transaction_reference.ilike.%${safeSearch}%`,
            ];
            if (UUID_PATTERN.test(safeSearch)) {
              clauses.unshift(`id.eq.${safeSearch}`, `user_id.eq.${safeSearch}`);
            }
            if (matchedRechargeIds.length > 0) {
              clauses.push(`id.in.(${matchedRechargeIds.join(",")})`);
            }
            q = q.or(clauses.join(","));
          }
          q = isAmountSort
            ? q.order("payable_amount", { ascending, nullsFirst: false }).order("created_at", { ascending: false })
            : q.order("created_at", { ascending });
          return q.range(rangeFrom, rangeTo);
        })()
      : Promise.resolve({ data: [] as Record<string, unknown>[], count: 0, error: null });

    const [orderResult, rechargeResult] = await Promise.all([orderQueryPromise, rechargeQueryPromise]);

    if (orderResult.error) throw orderResult.error;
    if (rechargeResult.error && !isPaymentSchemaMissing(rechargeResult.error)) throw rechargeResult.error;

    const orderRows = Array.isArray(orderResult.data) ? (orderResult.data as Record<string, unknown>[]) : [];
    const rechargeRows =
      !rechargeResult.error && Array.isArray(rechargeResult.data)
        ? (rechargeResult.data as Record<string, unknown>[])
        : [];

    const totalCount =
      (typeof orderResult.count === "number" ? orderResult.count : orderRows.length) +
      (!rechargeResult.error
        ? typeof rechargeResult.count === "number"
          ? rechargeResult.count
          : rechargeRows.length
        : 0);

    const normalized: AdminPaymentRecord[] = [
      ...orderRows.map(normalizeOrderPaymentRow),
      ...rechargeRows.map(normalizeRechargeRow),
    ];

    const pageSlice = singleTableMode
      ? normalized
      : sortPaymentRecords(normalized, filters.sort).slice(from, from + pageSize);

    // Enrich payment_sessions ONLY for the current page (<= pageSize rows).
    const payments = await attachPaymentSessionRefs(reader, pageSlice);

    return NextResponse.json({ payments, count: totalCount });
  } catch (error) {
    return NextResponse.json(
      { error: sanitizePaymentError(error) },
      { status: isPaymentSchemaMissing(error) ? 503 : 500 }
    );
  }
}
