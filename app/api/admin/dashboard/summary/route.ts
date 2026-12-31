import { CLOSED_ORDER_PAYMENTS, CLOSED_RECHARGES, sumActiveSkuStock, productUnits, lowStock } from "@/lib/admin/attention-counts";
import { NextResponse } from "next/server";

import { requireApiAdmin } from "@/lib/admin/api-auth";
import {
  countLatestReconciliationExceptions,
  DASHBOARD_PAYMENT_CALLBACKS_SELECT,
  DASHBOARD_PAYMENT_RECONCILIATIONS_DEDUPED_SELECT,
  isDashboardPaymentCallbackException,
  normalizeDashboardPaymentCallback,
} from "@/lib/admin/dashboard-payment-schema.mjs";
import { isReconciliationTrulyActionable } from "@/lib/payments/reconciliation-live-display";
import { expireOverduePaymentsAndRecharges } from "@/lib/payments/expire-stale-records";
import {
  getDashboardSummaryCache,
  setDashboardSummaryCache,
} from "@/lib/admin/dashboard-summary-cache";
import {
  ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES,
  countDistinctDeliveryAttentionOrders,
  isAutoDeliveryFailed,
  isInventoryShortageDelivery,
  isManualPendingDelivery,
} from "@/lib/orders/delivery-attention";
import {
  getEffectiveOrderNetAmount,
  isEffectivePaidOrder,
} from "@/lib/reports/order-revenue-metrics";
import {
  classifyRefundChannel,
  SUCCEEDED_REFUND_STATUSES,
} from "@/lib/refunds/refund-breakdown";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { requiresRechargeAdminAttention } from "@/lib/recharges/admin-attention";
import { getAdminTicketCountsFast } from "@/lib/tickets/server";
import { POSTGREST_PAGE_SIZE, selectAllPaginated } from "@/lib/supabase/paginated-select";

export const dynamic = "force-dynamic";

type DashboardCatalogItem = {
  id: string;
  name: string;
  slug: string;
  price: number;
  stock: number;
  status: string;
  delivery_type: string | null;
  created_at: string | null;
  updated_at: string | null;
};

type DashboardFastSummaryPayload = {
  cachedAt: string;
  today: {
    payAmount: number;
    yesterdayPayAmount: number;
    refundAmount: number;
    refundBalanceAmount: number;
    refundExternalAmount: number;
    rechargeAmount: number;
    yesterdayRechargeAmount: number;
    balanceConsumeAmount: number;
    orderCount: number;
    yesterdayOrderCount: number;
    paidOrderCount: number;
    yesterdayPaidOrderCount: number;
    buyersCount: number;
    uv: number;
    yesterdayUv: number;
    pv: number;
    yesterdayPv: number;
    newUsers: number;
    yesterdayNewUsers: number;
    invitedNewUsers: number;
    totalInvitedUsers: number;
    totalUsers: number;
  };
  todos: {
    pendingOrders: number;
    manualDelivery: number;
    autoDeliveryFailed: number;
    inventoryShortage: number;
    paymentExceptionSessions: number;
    callbackFailed: number;
    reconciliationFailed: number;
    pendingRecharges: number;
    lowStockProducts: number;
    activeProducts: number;
    totalProducts: number;
    soldOutProducts: number;
    pendingTickets: number;
    resolvedTickets: number;
  };
  catalog: {
    totalProducts: number;
    activeProducts: number;
    lowStockProducts: number;
    soldOutProducts: number;
    lowStock: DashboardCatalogItem[];
    soldOut: DashboardCatalogItem[];
    recentProducts: DashboardCatalogItem[];
    staleProducts: DashboardCatalogItem[];
  };
};

function shanghaiDayStartIso(offsetDays = 0): string {
  const now = new Date();
  const shanghaiStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const base = new Date(`${shanghaiStr}T00:00:00+08:00`);
  base.setUTCDate(base.getUTCDate() + offsetDays);
  return base.toISOString();
}

function safeNum(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function isMissingSummaryRpcError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: unknown; message?: unknown; details?: unknown };
  const code = String(err.code ?? "").trim().toUpperCase();
  if (code === "42883" || code === "PGRST202") return true;
  const text = `${String(err.message ?? "")} ${String(err.details ?? "")}`.toLowerCase();
  return (
    text.includes("could not find the function") ||
    /function\s+[\w."]*admin_dashboard_summary_agg[\w."]*\s+does not exist/i.test(text)
  );
}

function normalizeCatalogItems(raw: unknown): DashboardCatalogItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const p = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    return {
      id: String(p.id ?? ""),
      name: String(p.name ?? ""),
      slug: String(p.slug ?? ""),
      price: safeNum(p.price),
      stock: safeNum(p.stock),
      status: String(p.status ?? ""),
      delivery_type: typeof p.delivery_type === "string" ? p.delivery_type : null,
      created_at: typeof p.created_at === "string" ? p.created_at : null,
      updated_at: typeof p.updated_at === "string" ? p.updated_at : null,
    };
  });
}

function buildPayloadFromSummaryRpc(
  raw: Record<string, unknown>,
  ticketCounts: { processing: number; completed: number }
): DashboardFastSummaryPayload | null {
  const todayRaw = raw.today && typeof raw.today === "object" ? (raw.today as Record<string, unknown>) : null;
  const todosRaw = raw.todos && typeof raw.todos === "object" ? (raw.todos as Record<string, unknown>) : null;
  const catalogRaw = raw.catalog && typeof raw.catalog === "object" ? (raw.catalog as Record<string, unknown>) : null;
  if (!todayRaw || !todosRaw || !catalogRaw) return null;

  return {
    cachedAt: new Date().toISOString(),
    today: {
      payAmount: safeNum(todayRaw.payAmount),
      yesterdayPayAmount: safeNum(todayRaw.yesterdayPayAmount),
      refundAmount: Number(safeNum(todayRaw.refundAmount).toFixed(2)),
      refundBalanceAmount: Number(safeNum(todayRaw.refundBalanceAmount).toFixed(2)),
      refundExternalAmount: Number(safeNum(todayRaw.refundExternalAmount).toFixed(2)),
      rechargeAmount: safeNum(todayRaw.rechargeAmount),
      yesterdayRechargeAmount: safeNum(todayRaw.yesterdayRechargeAmount),
      balanceConsumeAmount: Number(safeNum(todayRaw.balanceConsumeAmount).toFixed(2)),
      orderCount: safeNum(todayRaw.orderCount),
      yesterdayOrderCount: safeNum(todayRaw.yesterdayOrderCount),
      paidOrderCount: safeNum(todayRaw.paidOrderCount),
      yesterdayPaidOrderCount: safeNum(todayRaw.yesterdayPaidOrderCount),
      buyersCount: safeNum(todayRaw.buyersCount),
      uv: safeNum(todayRaw.uv),
      yesterdayUv: safeNum(todayRaw.yesterdayUv),
      pv: safeNum(todayRaw.pv),
      yesterdayPv: safeNum(todayRaw.yesterdayPv),
      newUsers: safeNum(todayRaw.newUsers),
      yesterdayNewUsers: safeNum(todayRaw.yesterdayNewUsers),
      invitedNewUsers: safeNum(todayRaw.invitedNewUsers),
      totalInvitedUsers: safeNum(todayRaw.totalInvitedUsers),
      totalUsers: safeNum(todayRaw.totalUsers),
    },
    todos: {
      pendingOrders: safeNum(todosRaw.pendingOrders),
      manualDelivery: safeNum(todosRaw.manualDelivery),
      autoDeliveryFailed: safeNum(todosRaw.autoDeliveryFailed),
      inventoryShortage: safeNum(todosRaw.inventoryShortage),
      paymentExceptionSessions: safeNum(todosRaw.paymentExceptionSessions),
      callbackFailed: safeNum(todosRaw.callbackFailed),
      reconciliationFailed: safeNum(todosRaw.reconciliationFailed),
      pendingRecharges: safeNum(todosRaw.pendingRecharges),
      lowStockProducts: safeNum(todosRaw.lowStockProducts),
      activeProducts: safeNum(todosRaw.activeProducts),
      totalProducts: safeNum(todosRaw.totalProducts),
      soldOutProducts: safeNum(todosRaw.soldOutProducts),
      pendingTickets: ticketCounts.processing,
      resolvedTickets: ticketCounts.completed,
    },
    catalog: {
      totalProducts: safeNum(catalogRaw.totalProducts),
      activeProducts: safeNum(catalogRaw.activeProducts),
      lowStockProducts: safeNum(catalogRaw.lowStockProducts),
      soldOutProducts: safeNum(catalogRaw.soldOutProducts),
      lowStock: normalizeCatalogItems(catalogRaw.lowStock),
      soldOut: normalizeCatalogItems(catalogRaw.soldOut),
      recentProducts: normalizeCatalogItems(catalogRaw.recentProducts),
      staleProducts: normalizeCatalogItems(catalogRaw.staleProducts),
    },
  };
}

const RECONCILIATION_ACTIONABLE_RESULTS = new Set([
  "mismatched",
  "query_failed",
  "manual_review",
  "pending",
]);

const RECONCILIATION_COUNT_SELECT =
  "id,payment_session_id,business_id,result,provider_status,risk_level,checked_at,created_at";

async function countTrulyActionableReconciliations(
  service: NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>> | { from: (...args: any[]) => any },
  sinceIso: string
): Promise<number | null> {
  try {
    const res = await selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("payment_reconciliations")
          .select(RECONCILIATION_COUNT_SELECT)
          .gte("created_at", sinceIso)
          .order("checked_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{
          data: Record<string, unknown>[] | null;
          error: { message?: string } | null;
        }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: 10000 }
    );
    if (res.error) return null;

    const latestByGroup = new Map<string, Record<string, unknown>>();
    for (const row of res.rows) {
      const key =
        (typeof row.payment_session_id === "string" && row.payment_session_id.trim()) ||
        (typeof row.business_id === "string" && row.business_id.trim()) ||
        (typeof row.id === "string" && row.id.trim()) ||
        "";
      if (!key) continue;
      if (!latestByGroup.has(key)) {
        latestByGroup.set(key, row);
      }
    }

    const latestRows = Array.from(latestByGroup.values());
    const candidateSessionIds = Array.from(
      new Set(
        latestRows
          .filter(
            (r) =>
              RECONCILIATION_ACTIONABLE_RESULTS.has(String(r.result ?? "").trim().toLowerCase()) &&
              typeof r.payment_session_id === "string" &&
              r.payment_session_id.trim().length > 0
          )
          .map((r) => String(r.payment_session_id).trim())
      )
    );

    const sessionStatusById = new Map<string, string>();
    for (let i = 0; i < candidateSessionIds.length; i += 200) {
      const chunk = candidateSessionIds.slice(i, i + 200);
      const { data: sessionRows } = await service
        .from("payment_sessions")
        .select("id,status")
        .in("id", chunk);
      if (Array.isArray(sessionRows)) {
        for (const s of sessionRows as Array<{ id?: string | null; status?: string | null }>) {
          if (s.id && s.status) {
            sessionStatusById.set(String(s.id), String(s.status));
          }
        }
      }
    }

    let count = 0;
    for (const row of latestRows) {
      const sid = typeof row.payment_session_id === "string" ? row.payment_session_id.trim() : "";
      const liveStatus = sid ? sessionStatusById.get(sid) : undefined;
      if (
        isReconciliationTrulyActionable({
          result: String(row.result ?? ""),
          session_status: liveStatus ?? null,
          provider_status: typeof row.provider_status === "string" ? row.provider_status : null,
          risk_level: typeof row.risk_level === "string" ? row.risk_level : null,
        })
      ) {
        count += 1;
      }
    }
    return count;
  } catch {
    return null;
  }
}

function isRechargeSucceeded(status: unknown): boolean {
  return status === "succeeded" || status === "paid" || status === "completed";
}

export async function GET(request: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;

  const forceRefresh = new URL(request.url).searchParams.get("refresh") === "1";
  const cachedPayload = !forceRefresh
    ? getDashboardSummaryCache<DashboardFastSummaryPayload>()
    : null;
  if (cachedPayload) {
    return NextResponse.json(cachedPayload, {
      headers: { "Cache-Control": "no-store", "X-Dashboard-Cache": "HIT" },
    });
  }

  const service = getSupabaseServiceRoleClient() ?? admin.supabase;
  void expireOverduePaymentsAndRecharges(getSupabaseServiceRoleClient()).catch(() => null);

  const ticketCountsPromise = getAdminTicketCountsFast().catch(() => ({
    total: 0,
    processing: 0,
    completed: 0,
    flagged: 0,
    unread: 0,
  }));

  // Primary path: 2 lightweight calls (SQL aggregate RPC + fast ticket counts) instead of 18 queries / ~100k rows.
  if (typeof (service as { rpc?: unknown }).rpc === "function") {
    const [rpcRes, fastTickets] = await Promise.all([
      service.rpc("admin_dashboard_summary_agg"),
      ticketCountsPromise,
    ]);
    if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === "object" && !Array.isArray(rpcRes.data)) {
      const rpcPayload = buildPayloadFromSummaryRpc(
        rpcRes.data as Record<string, unknown>,
        fastTickets
      );
      if (rpcPayload) {
        if (rpcPayload.todos.reconciliationFailed > 0) {
          const thirtyDaysAgoIso = new Date(Date.now() - 30 * 86_400_000).toISOString();
          const actionableCount = await countTrulyActionableReconciliations(service, thirtyDaysAgoIso);
          if (actionableCount !== null) {
            rpcPayload.todos.reconciliationFailed = actionableCount;
          }
        }
        setDashboardSummaryCache(rpcPayload);
        return NextResponse.json(rpcPayload, {
          headers: { "Cache-Control": "no-store", "X-Dashboard-Cache": "MISS" },
        });
      }
    } else if (rpcRes.error && !isMissingSummaryRpcError(rpcRes.error)) {
      console.warn("[Admin Dashboard Summary] admin_dashboard_summary_agg failed, falling back:", rpcRes.error.message);
    }
  }

  const todayIso = shanghaiDayStartIso(0);
  const yesterdayIso = shanghaiDayStartIso(-1);
  const tomorrowIso = shanghaiDayStartIso(1);
  const thirtyDaysAgoIso = shanghaiDayStartIso(-29);

  const [
    recentOrdersRes,
    recentRechargesRes,
    recentVisitsRes,
    newUsersRes,
    pendingOrdersCountRes,
    deliveriesRes,
    orderPaymentExceptionsRes,
    rechargeExceptionsRes,
    callbacksRes,
    reconciliationsRes,
    pendingRechargesRes,
    allProductsRes,
    activeSkusRes,
    ticketCounts,
    totalUsersCountRes,
    todayReferralsCountRes,
    totalReferralsCountRes,
    recentRefundRequestsRes,
  ] = await Promise.all([
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("orders")
          .select("id,customer_email,total_amount,refunded_amount,status,payment_status,payment_method,created_at,paid_at,updated_at")
          .gte("created_at", yesterdayIso)
          .lt("created_at", tomorrowIso)
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: 10000 }
    ),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("account_recharges")
          .select("id,amount,requested_amount,credited_amount,status,created_at,paid_at")
          .gte("created_at", yesterdayIso)
          .lt("created_at", tomorrowIso)
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: 10000 }
    ),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("page_visit_events")
          .select("visit_date,visitor_key")
          .gte("visit_date", yesterdayIso)
          .lt("visit_date", tomorrowIso)
          .not("page_path", "like", "/admin%")
          .not("page_path", "like", "/__event/%")
          .order("visit_date", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: 20000 }
    ),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("profiles")
          .select("id,created_at")
          .gte("created_at", yesterdayIso)
          .lt("created_at", tomorrowIso)
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: 10000 }
    ),
    service
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("payment_status", "paid")
      .in("status", ["paid", "processing"])
      .gte("created_at", thirtyDaysAgoIso),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("order_deliveries")
          .select("order_id,delivery_status,delivery_type,failure_reason,orders!inner(status,payment_status)")
          .gte("created_at", thirtyDaysAgoIso)
          .in("delivery_status", ["pending", "failed"])
          .eq("orders.payment_status", "paid")
          .in("orders.status", [...ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES])
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: 10000 }
    ),
    service
      .from("order_payments")
      .select("id", { count: "exact", head: true })
      .not("exception_type", "is", null)
      .not("status", "in", CLOSED_ORDER_PAYMENTS),
    service
      .from("account_recharges")
      .select("id", { count: "exact", head: true })
      .not("exception_type", "is", null)
      .not("status", "in", CLOSED_RECHARGES),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("payment_callback_logs")
          .select(DASHBOARD_PAYMENT_CALLBACKS_SELECT)
          .gte("received_at", thirtyDaysAgoIso)
          .order("received_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: 10000 }
    ),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("payment_reconciliations")
          .select(DASHBOARD_PAYMENT_RECONCILIATIONS_DEDUPED_SELECT)
          .gte("created_at", thirtyDaysAgoIso)
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: 10000 }
    ),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("account_recharges")
          .select("status,review_mode,exception_type,error_summary")
          .gte("created_at", thirtyDaysAgoIso)
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: 10000 }
    ),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("products")
          .select("id,name,slug,price,stock,status,has_skus,delivery_type,created_at,updated_at")
          .neq("slug", "sms-code")
          .not("slug", "ilike", "sms-code-%")
          .neq("slug", "api-otp-gmail-service")
          .not("slug", "ilike", "api-otp-%")
          .neq("slug", "temp-phone-5sim-service")
          .not("slug", "ilike", "temp-phone-%")
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: 10000 }
    ),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("product_skus")
          .select("product_id,stock,status")
          .eq("status", "active")
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: 20000 }
    ),
    ticketCountsPromise,
    service.from("profiles").select("id", { count: "exact", head: true }),
    service
      .from("referrals")
      .select("id", { count: "exact", head: true })
      .gte("created_at", todayIso)
      .lt("created_at", tomorrowIso),
    service
      .from("referrals")
      .select("id", { count: "exact", head: true }),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("refund_requests")
          .select("id,order_id,requested_amount,approved_amount,status,refund_method,provider_status,completed_at,created_at,orders(payment_method)")
          .in("status", [...SUCCEEDED_REFUND_STATUSES])
          .gte("created_at", thirtyDaysAgoIso)
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: 5000 }
    ),
  ]);

  const todayMs = Date.parse(todayIso);
  const yesterdayMs = Date.parse(yesterdayIso);

  let payAmount = 0;
  let yesterdayPayAmount = 0;
  let balanceConsumeAmount = 0;
  let refundAmount = 0;
  let refundBalanceAmount = 0;
  let refundExternalAmount = 0;
  const refundedOrderIdsFromRequests = new Set<string>();
  let orderCount = 0;
  let yesterdayOrderCount = 0;
  let paidOrderCount = 0;
  let yesterdayPaidOrderCount = 0;
  const todayBuyers = new Set<string>();

  for (const row of recentRefundRequestsRes.rows) {
    const completedMs = Date.parse(String(row.completed_at ?? row.created_at ?? ""));
    if (!Number.isFinite(completedMs) || completedMs < todayMs) continue;
    const amt = safeNum(row.approved_amount ?? row.requested_amount);
    if (amt > 0) {
      refundAmount += amt;
      if (classifyRefundChannel(row) === "balance") refundBalanceAmount += amt;
      else refundExternalAmount += amt;
      if (typeof row.order_id === "string" && row.order_id) {
        refundedOrderIdsFromRequests.add(row.order_id);
      }
    }
  }

  for (const row of recentOrdersRes.rows) {
    const createdMs = Date.parse(String(row.created_at ?? ""));
    const isToday = Number.isFinite(createdMs) && createdMs >= todayMs;
    const isYesterday = Number.isFinite(createdMs) && createdMs >= yesterdayMs && createdMs < todayMs;
    if (isToday) orderCount += 1;
    else if (isYesterday) yesterdayOrderCount += 1;

    const refundedAmt = safeNum(row.refunded_amount);
    if (refundedAmt > 0) {
      const refundTs = Date.parse(String(row.updated_at ?? row.created_at ?? ""));
      const orderId = typeof row.id === "string" ? row.id : "";
      if (Number.isFinite(refundTs) && refundTs >= todayMs && (!orderId || !refundedOrderIdsFromRequests.has(orderId))) {
        refundAmount += refundedAmt;
      }
    }

    const orderRevenueRow = {
      status: typeof row.status === "string" ? row.status : null,
      payment_status: typeof row.payment_status === "string" ? row.payment_status : null,
      total_amount: typeof row.total_amount === "number" || typeof row.total_amount === "string" ? row.total_amount : 0,
      refunded_amount: typeof row.refunded_amount === "number" || typeof row.refunded_amount === "string" ? row.refunded_amount : 0,
    };
    if (isEffectivePaidOrder(orderRevenueRow)) {
      const netAmount = getEffectiveOrderNetAmount(orderRevenueRow);
      if (isToday) {
        paidOrderCount += 1;
        payAmount += netAmount;
        if (String(row.payment_method ?? "").trim().toLowerCase() === "balance") {
          balanceConsumeAmount += netAmount;
        }
        if (typeof row.customer_email === "string" && row.customer_email) {
          todayBuyers.add(row.customer_email);
        }
      } else if (isYesterday) {
        yesterdayPaidOrderCount += 1;
        yesterdayPayAmount += netAmount;
      }
    }
  }

  let rechargeAmount = 0;
  let yesterdayRechargeAmount = 0;
  for (const row of recentRechargesRes.rows) {
    if (!isRechargeSucceeded(row.status)) continue;
    const createdMs = Date.parse(String(row.created_at ?? ""));
    const amt = safeNum(row.credited_amount ?? row.amount ?? row.requested_amount);
    if (Number.isFinite(createdMs) && createdMs >= todayMs) rechargeAmount += amt;
    else if (Number.isFinite(createdMs) && createdMs >= yesterdayMs && createdMs < todayMs) yesterdayRechargeAmount += amt;
  }

  let pv = 0;
  let yesterdayPv = 0;
  const todayUvSet = new Set<string>();
  const yesterdayUvSet = new Set<string>();
  for (const row of recentVisitsRes.rows) {
    const visitMs = Date.parse(String(row.visit_date ?? ""));
    const key = typeof row.visitor_key === "string" ? row.visitor_key : "";
    if (Number.isFinite(visitMs) && visitMs >= todayMs) {
      pv += 1;
      if (key) todayUvSet.add(key);
    } else if (Number.isFinite(visitMs) && visitMs >= yesterdayMs && visitMs < todayMs) {
      yesterdayPv += 1;
      if (key) yesterdayUvSet.add(key);
    }
  }

  let newUsers = 0;
  let yesterdayNewUsers = 0;
  for (const row of newUsersRes.rows) {
    const ms = Date.parse(String(row.created_at ?? ""));
    if (Number.isFinite(ms) && ms >= todayMs) newUsers += 1;
    else if (Number.isFinite(ms) && ms >= yesterdayMs && ms < todayMs) yesterdayNewUsers += 1;
  }

  const deliveries = deliveriesRes.rows;
  const manualDelivery = countDistinctDeliveryAttentionOrders(deliveries, isManualPendingDelivery);
  const autoDeliveryFailed = countDistinctDeliveryAttentionOrders(deliveries, isAutoDeliveryFailed);
  const inventoryShortage = countDistinctDeliveryAttentionOrders(deliveries, isInventoryShortageDelivery);

  const callbackFailed = callbacksRes.rows
    .map(normalizeDashboardPaymentCallback)
    .filter(isDashboardPaymentCallbackException).length;

  const fallbackActionableReconciliations =
    countLatestReconciliationExceptions(reconciliationsRes.rows) > 0
      ? await countTrulyActionableReconciliations(service, thirtyDaysAgoIso)
      : 0;
  const reconciliationFailed =
    fallbackActionableReconciliations !== null
      ? fallbackActionableReconciliations
      : countLatestReconciliationExceptions(reconciliationsRes.rows);

  const paymentExceptionSessions =
    Number(orderPaymentExceptionsRes.count ?? 0) + Number(rechargeExceptionsRes.count ?? 0);

  const pendingRecharges = pendingRechargesRes.rows.filter((r) =>
    requiresRechargeAdminAttention(r)
  ).length;

  const pendingTickets = ticketCounts.processing;
  const resolvedTickets = ticketCounts.completed;

  const activeSkuStockByProduct = sumActiveSkuStock(activeSkusRes.rows);

  const catalogProducts: DashboardCatalogItem[] = allProductsRes.rows.map((p) => {
    const id = String(p.id ?? "");
    const effectiveStock = productUnits(p, activeSkuStockByProduct);
    return {
      id,
      name: String(p.name ?? ""),
      slug: String(p.slug ?? ""),
      price: safeNum(p.price),
      stock: effectiveStock,
      status: String(p.status ?? ""),
      delivery_type: typeof p.delivery_type === "string" ? p.delivery_type : null,
      created_at: typeof p.created_at === "string" ? p.created_at : null,
      updated_at: typeof p.updated_at === "string" ? p.updated_at : null,
    };
  });

  const lowStockItems = catalogProducts.filter((p) => lowStock(p.stock));
  const soldOutItems = catalogProducts.filter((p) => p.status === "sold_out" || p.stock <= 0);
  const lowStockProducts = lowStockItems.length;
  const activeProducts = catalogProducts.filter((p) => p.status === "active").length;
  const totalProducts = catalogProducts.length;
  const soldOutProducts = soldOutItems.length;

  const lowStockTop8 = [...lowStockItems].sort((a, b) => a.stock - b.stock).slice(0, 8);
  const soldOutTop8 = [...soldOutItems]
    .sort((a, b) => Date.parse(b.updated_at ?? "") - Date.parse(a.updated_at ?? ""))
    .slice(0, 8);
  const recentProductsTop8 = [...catalogProducts]
    .sort((a, b) => Date.parse(b.created_at ?? "") - Date.parse(a.created_at ?? ""))
    .slice(0, 8);
  const staleProductsTop8 = [...catalogProducts]
    .sort((a, b) => Date.parse(a.updated_at ?? "") - Date.parse(b.updated_at ?? ""))
    .slice(0, 8);

  const payload: DashboardFastSummaryPayload = {
    cachedAt: new Date().toISOString(),
    today: {
      payAmount,
      yesterdayPayAmount,
      refundAmount: Number(refundAmount.toFixed(2)),
      refundBalanceAmount: Number(refundBalanceAmount.toFixed(2)),
      refundExternalAmount: Number(refundExternalAmount.toFixed(2)),
      rechargeAmount,
      yesterdayRechargeAmount,
      balanceConsumeAmount: Number(balanceConsumeAmount.toFixed(2)),
      orderCount,
      yesterdayOrderCount,
      paidOrderCount,
      yesterdayPaidOrderCount,
      buyersCount: todayBuyers.size,
      uv: todayUvSet.size,
      yesterdayUv: yesterdayUvSet.size,
      pv,
      yesterdayPv,
      newUsers,
      yesterdayNewUsers,
      invitedNewUsers: todayReferralsCountRes.error ? 0 : (todayReferralsCountRes.count ?? 0),
      totalInvitedUsers: totalReferralsCountRes.error ? 0 : (totalReferralsCountRes.count ?? 0),
      totalUsers: totalUsersCountRes.error ? 0 : (totalUsersCountRes.count ?? 0),
    },
    todos: {
      pendingOrders: pendingOrdersCountRes.count ?? 0,
      manualDelivery,
      autoDeliveryFailed,
      inventoryShortage,
      paymentExceptionSessions,
      callbackFailed,
      reconciliationFailed,
      pendingRecharges,
      lowStockProducts,
      activeProducts,
      totalProducts,
      soldOutProducts,
      pendingTickets,
      resolvedTickets,
    },
    catalog: {
      totalProducts,
      activeProducts,
      lowStockProducts,
      soldOutProducts,
      lowStock: lowStockTop8,
      soldOut: soldOutTop8,
      recentProducts: recentProductsTop8,
      staleProducts: staleProductsTop8,
    },
  };

  setDashboardSummaryCache(payload);

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store", "X-Dashboard-Cache": "MISS" },
  });
}
