import { NextResponse } from "next/server";

import { loadDashboardDistributionSummary } from "@/lib/admin/agent-distribution-metrics";
import { requireApiAdmin } from "@/lib/admin/api-auth";
import { DASHBOARD_SERIES_CACHE_TTL_MS } from "@/lib/admin/dashboard-health";
import { createKeyedTtlCache } from "@/lib/cache/server-memory-cache";
import {
  DASHBOARD_PAYMENT_CALLBACKS_SELECT,
  DASHBOARD_PAYMENT_CHANNELS_SELECT,
  DASHBOARD_PAYMENT_RECONCILIATIONS_DEDUPED_SELECT,
} from "@/lib/admin/dashboard-payment-schema.mjs";
import { ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES } from "@/lib/orders/delivery-attention";
import { SUCCEEDED_REFUND_STATUSES } from "@/lib/refunds/refund-breakdown";
import { POSTGREST_PAGE_SIZE, selectAllPaginated } from "@/lib/supabase/paginated-select";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const MAX_SERIES_ROWS = 20_000;
const MAX_VISITS_ROWS = 50_000;

const dashboardSeriesCache = createKeyedTtlCache<Record<string, unknown>>({
  // Egress guard: isolated in "dashboard_series" namespace so frequent summary invalidations
  // never bust the series cache, while staying strictly below the 3-minute health stale window.
  ttlMs: DASHBOARD_SERIES_CACHE_TTL_MS,
  maxEntries: 6,
  namespaces: ["dashboard_series"],
});

function isMissingRpcError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: unknown; message?: unknown; details?: unknown };
  const code = String(err.code ?? "").trim().toUpperCase();
  if (code === "42883" || code === "PGRST202") return true;
  const text = `${String(err.message ?? "")} ${String(err.details ?? "")}`.toLowerCase();
  return (
    text.includes("could not find the function") ||
    /function\s+[\w."]*admin_dashboard_series_agg[\w."]*\s+does not exist/i.test(text)
  );
}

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

export async function GET(request: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;

  const service = getSupabaseServiceRoleClient() ?? admin.supabase;
  const url = new URL(request.url);
  const rawSince = url.searchParams.get("since");
  const thirtyDaysAgoIso = shanghaiDayStartIso(-29);
  const tomorrowIso = shanghaiDayStartIso(1);

  let queryStartIso = thirtyDaysAgoIso;
  if (rawSince) {
    const parsed = Date.parse(rawSince);
    if (Number.isFinite(parsed)) {
      const candidate = new Date(parsed).toISOString();
      if (candidate < thirtyDaysAgoIso) {
        // Bound lookback to 366 days to protect server memory
        const maxLookbackIso = shanghaiDayStartIso(-366);
        queryStartIso = candidate < maxLookbackIso ? maxLookbackIso : candidate;
      }
    }
  }

  const forceFresh = url.searchParams.get("refresh") === "1";

  const payload = await dashboardSeriesCache.getOrLoad(
    queryStartIso,
    async () => {
      // Primary path: in-DB SQL aggregation RPC eliminates up to 210k-row PostgREST pulls.
      const distributionPromise = loadDashboardDistributionSummary(service, queryStartIso).catch(() => ({
        approvedAgentsCount: 0,
        orders: [],
      }));

      if (typeof (service as { rpc?: unknown }).rpc === "function") {
        const [{ data: aggData, error: aggError }, distribution] = await Promise.all([
          service.rpc("admin_dashboard_series_agg", {
            p_since: queryStartIso,
          }),
          distributionPromise,
        ]);
        if (!aggError && aggData && typeof aggData === "object" && !Array.isArray(aggData)) {
          const agg = aggData as Record<string, unknown>;
          const channelsData = Array.isArray(agg.channels) ? (agg.channels as Record<string, unknown>[]) : [];
          const recentRechargesData = Array.isArray(agg.recent_recharges)
            ? (agg.recent_recharges as Record<string, unknown>[])
            : [];
          const userTotals =
            agg.user_totals && typeof agg.user_totals === "object"
              ? (agg.user_totals as Record<string, unknown>)
              : {};
          return {
            checkedAt: new Date().toISOString(),
            deliveriesTruncated: false,
            queryStartIso: typeof agg.query_start_iso === "string" ? agg.query_start_iso : queryStartIso,
            agg,
            distribution,
            totalUsersCount: Number(userTotals.total_users ?? 0) || 0,
            adminUsersCount: Number(userTotals.admin_users ?? 0) || 0,
            totalReferralsCount: Number(agg.total_referrals ?? 0) || 0,
            orders: { data: [], error: null },
            recharges: { data: [], error: null },
            users: { data: [], error: null },
            sessions: { data: [], error: null },
            channels: { data: channelsData, error: null },
            callbacks: { data: [], error: null },
            reconciliations: { data: [], error: null },
            deliveries: { data: [], error: null },
            visits: { data: [], error: null },
            orderItems: { data: [], error: null },
            recentRecharges: { data: recentRechargesData, error: null },
            referrals: { data: [], error: null },
            refundRequests: { data: [], error: null },
            truncated: false,
          };
        }
        if (aggError && !isMissingRpcError(aggError)) {
          console.warn("[Admin Dashboard Series] admin_dashboard_series_agg failed, falling back:", aggError.message);
        }
      }

      // Backward-compatible fallback when migration has not yet been applied remotely.
      const [
        ordersRes,
        rechargesRes,
        usersRes,
        sessionsRes,
        channelsRes,
        callbacksRes,
        reconciliationsRes,
        deliveriesRes,
        visitsRes,
        orderItemsRes,
        recentRechargesRes,
        referralsRes,
        refundRequestsRes,
        totalUsersCountRes,
        adminUsersCountRes,
        totalReferralsCountRes,
        distribution,
      ] = await Promise.all([
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("orders")
          .select("id,order_no,customer_email,total_amount,refunded_amount,status,payment_status,payment_method,delivery_type,paid_at,created_at,updated_at")
          .gte("created_at", queryStartIso)
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: MAX_SERIES_ROWS }
    ),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("account_recharges")
          .select("id,recharge_no,user_email,amount,requested_amount,credited_amount,channel_name,channel_code,status,review_mode,exception_type,error_summary,paid_at,created_at")
          .gte("created_at", queryStartIso)
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: MAX_SERIES_ROWS }
    ),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("profiles")
          .select("id,email,role,created_at")
          .gte("created_at", queryStartIso)
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: MAX_SERIES_ROWS }
    ),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("payment_sessions")
          .select("id,channel_code,status,payable_amount,currency,provider_order_no,provider_transaction_id,created_at,paid_at,expires_at")
          .gte("created_at", thirtyDaysAgoIso)
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: MAX_SERIES_ROWS }
    ),
    service.from("payment_channels").select(DASHBOARD_PAYMENT_CHANNELS_SELECT),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("payment_callback_logs")
          .select(DASHBOARD_PAYMENT_CALLBACKS_SELECT)
          .gte("received_at", thirtyDaysAgoIso)
          .order("received_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: MAX_SERIES_ROWS }
    ),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("payment_reconciliations")
          .select(DASHBOARD_PAYMENT_RECONCILIATIONS_DEDUPED_SELECT)
          .gte("created_at", thirtyDaysAgoIso)
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: MAX_SERIES_ROWS }
    ),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("order_deliveries")
          .select("id,order_id,delivery_status,delivery_type,failure_reason,created_at,orders!inner(status,payment_status)")
          .gte("created_at", thirtyDaysAgoIso)
          .in("delivery_status", ["pending", "failed"])
          .eq("orders.payment_status", "paid")
          .in("orders.status", [...ACTIVE_DELIVERY_ATTENTION_ORDER_STATUSES])
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: MAX_SERIES_ROWS }
    ),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("page_visit_events")
          .select("visit_date,visitor_key,page_path")
          .gte("visit_date", queryStartIso)
          .lt("visit_date", tomorrowIso)
          .not("page_path", "like", "/admin%")
          .not("page_path", "like", "/__event/%")
          .order("visit_date", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: MAX_VISITS_ROWS }
    ),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("order_items")
          .select("order_id,product_id,product_name,quantity,line_total,created_at")
          .gte("created_at", queryStartIso)
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: MAX_SERIES_ROWS }
    ),
    service
      .from("account_recharges")
      .select("id,recharge_no,user_email,amount,channel_name,channel_code,status,created_at")
      .order("created_at", { ascending: false })
      .limit(7),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("referrals")
          .select("referred_user_id,created_at")
          .gte("created_at", queryStartIso)
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: MAX_SERIES_ROWS }
    ),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("refund_requests")
          .select("id,order_id,requested_amount,approved_amount,status,completed_at,created_at")
          .in("status", [...SUCCEEDED_REFUND_STATUSES])
          .gte("created_at", queryStartIso)
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message?: string } | null }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: MAX_SERIES_ROWS }
    ),
    service.from("profiles").select("id", { count: "exact", head: true }),
    service.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin"),
    service.from("referrals").select("id", { count: "exact", head: true }),
    distributionPromise,
  ]);

  const truncated = Boolean(
    ordersRes.truncated ||
      rechargesRes.truncated ||
      usersRes.truncated ||
      sessionsRes.truncated ||
      callbacksRes.truncated ||
      reconciliationsRes.truncated ||
      deliveriesRes.truncated ||
      visitsRes.truncated ||
      orderItemsRes.truncated
  );

      return {
        checkedAt: new Date().toISOString(),
        deliveriesTruncated: deliveriesRes.truncated,
        queryStartIso,
        distribution,
        totalUsersCount: totalUsersCountRes.error ? null : (totalUsersCountRes.count ?? null),
        adminUsersCount: adminUsersCountRes.error ? null : (adminUsersCountRes.count ?? null),
        totalReferralsCount: totalReferralsCountRes.error ? null : (totalReferralsCountRes.count ?? null),
        orders: { data: ordersRes.error ? null : ordersRes.rows, error: ordersRes.error ?? null },
        recharges: { data: rechargesRes.error ? null : rechargesRes.rows, error: rechargesRes.error ?? null },
        users: { data: usersRes.error ? null : usersRes.rows, error: usersRes.error ?? null },
        sessions: { data: sessionsRes.error ? null : sessionsRes.rows, error: sessionsRes.error ?? null },
        channels: { data: channelsRes.error ? null : (channelsRes.data ?? []), error: channelsRes.error ?? null },
        callbacks: { data: callbacksRes.error ? null : callbacksRes.rows, error: callbacksRes.error ?? null },
        reconciliations: { data: reconciliationsRes.error ? null : reconciliationsRes.rows, error: reconciliationsRes.error ?? null },
        deliveries: { data: deliveriesRes.error ? null : deliveriesRes.rows, error: deliveriesRes.error ?? null },
        visits: { data: visitsRes.error ? null : visitsRes.rows, error: visitsRes.error ?? null },
        orderItems: { data: orderItemsRes.error ? null : orderItemsRes.rows, error: orderItemsRes.error ?? null },
        recentRecharges: {
          data: recentRechargesRes.error ? null : (recentRechargesRes.data ?? []),
          error: recentRechargesRes.error ?? null,
        },
        referrals: {
          data: referralsRes.error ? null : referralsRes.rows,
          error: referralsRes.error ?? null,
        },
        refundRequests: {
          data: refundRequestsRes.error ? null : refundRequestsRes.rows,
          error: refundRequestsRes.error ?? null,
        },
        truncated,
      };
    },
    forceFresh
  );

  // Keep the privileged probe outside the shared series cache. Never return audit records.
  let auditReadable: boolean | null = null;
  if (admin.adminAuthorization?.admin_level === "super_admin") {
    try {
      const { error } = await service.from("admin_audit_logs").select("id", { head: true }).limit(1);
      auditReadable = !error;
    } catch {
      auditReadable = false;
    }
  }
  return NextResponse.json(
    { ...payload, auditReadable, auditCheckedAt: auditReadable === null ? null : new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } }
  );
}
