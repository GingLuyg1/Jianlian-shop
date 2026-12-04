import { NextResponse } from "next/server";

import { requireApiAdmin } from "@/lib/admin/api-auth";
import {
  DASHBOARD_PAYMENT_CALLBACKS_SELECT,
  DASHBOARD_PAYMENT_RECONCILIATIONS_DEDUPED_SELECT,
  countLatestReconciliationExceptions,
  isDashboardPaymentCallbackException,
  normalizeDashboardPaymentCallback,
} from "@/lib/admin/dashboard-payment-schema.mjs";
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
    rechargeAmount: number;
    yesterdayRechargeAmount: number;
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
    bookmarks: number;
    totalBookmarks: number;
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
  await expireOverduePaymentsAndRecharges(getSupabaseServiceRoleClient()).catch(() => null);
  const todayIso = shanghaiDayStartIso(0);
  const yesterdayIso = shanghaiDayStartIso(-1);
  const tomorrowIso = shanghaiDayStartIso(1);
  const thirtyDaysAgoIso = shanghaiDayStartIso(-29);

  const [
    recentOrdersRes,
    recentRechargesRes,
    recentVisitsRes,
    bookmarksRes,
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
  ] = await Promise.all([
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("orders")
          .select("id,customer_email,total_amount,refunded_amount,status,payment_status,created_at,paid_at")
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
          .from("page_visit_events")
          .select("visit_date,visitor_key")
          .eq("page_path", "/__event/bookmark")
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
      .not("status", "in", "(paid,closed,cancelled,expired,refunded)"),
    service
      .from("account_recharges")
      .select("id", { count: "exact", head: true })
      .not("exception_type", "is", null)
      .not("status", "in", "(succeeded,paid,completed,closed,cancelled,expired,rejected)"),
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
    getAdminTicketCountsFast().catch(() => ({ total: 0, processing: 0, completed: 0, flagged: 0, unread: 0 })),
  ]);

  const todayMs = Date.parse(todayIso);
  const yesterdayMs = Date.parse(yesterdayIso);

  let payAmount = 0;
  let yesterdayPayAmount = 0;
  let orderCount = 0;
  let yesterdayOrderCount = 0;
  let paidOrderCount = 0;
  let yesterdayPaidOrderCount = 0;
  const todayBuyers = new Set<string>();

  for (const row of recentOrdersRes.rows) {
    const createdMs = Date.parse(String(row.created_at ?? ""));
    const isToday = Number.isFinite(createdMs) && createdMs >= todayMs;
    const isYesterday = Number.isFinite(createdMs) && createdMs >= yesterdayMs && createdMs < todayMs;
    if (isToday) orderCount += 1;
    else if (isYesterday) yesterdayOrderCount += 1;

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

  const todayBookmarkSet = new Set<string>();
  const totalBookmarkSet = new Set<string>();
  let todayBookmarkFallback = 0;
  let totalBookmarkFallback = 0;
  for (const row of bookmarksRes.rows) {
    const visitMs = Date.parse(String(row.visit_date ?? ""));
    const key = typeof row.visitor_key === "string" ? row.visitor_key.trim() : "";
    if (key) totalBookmarkSet.add(key);
    else totalBookmarkFallback += 1;
    if (Number.isFinite(visitMs) && visitMs >= todayMs) {
      if (key) todayBookmarkSet.add(key);
      else todayBookmarkFallback += 1;
    }
  }
  const bookmarks = todayBookmarkSet.size + todayBookmarkFallback;
  const totalBookmarks = totalBookmarkSet.size + totalBookmarkFallback;

  const deliveries = deliveriesRes.rows;
  const manualDelivery = countDistinctDeliveryAttentionOrders(deliveries, isManualPendingDelivery);
  const autoDeliveryFailed = countDistinctDeliveryAttentionOrders(deliveries, isAutoDeliveryFailed);
  const inventoryShortage = countDistinctDeliveryAttentionOrders(deliveries, isInventoryShortageDelivery);

  const callbackFailed = callbacksRes.rows
    .map(normalizeDashboardPaymentCallback)
    .filter(isDashboardPaymentCallbackException).length;

  const reconciliationFailed = countLatestReconciliationExceptions(reconciliationsRes.rows);

  const paymentExceptionSessions =
    Number(orderPaymentExceptionsRes.count ?? 0) + Number(rechargeExceptionsRes.count ?? 0);

  const pendingRecharges = pendingRechargesRes.rows.filter((r) =>
    requiresRechargeAdminAttention(r)
  ).length;

  const pendingTickets = ticketCounts.processing;
  const resolvedTickets = ticketCounts.completed;

  const activeSkuStockByProduct = new Map<string, number>();
  for (const sku of activeSkusRes.rows) {
    const pid = String(sku.product_id ?? "").trim();
    if (!pid) continue;
    const skuStock = Math.max(0, Math.trunc(safeNum(sku.stock)));
    activeSkuStockByProduct.set(pid, (activeSkuStockByProduct.get(pid) ?? 0) + skuStock);
  }

  const catalogProducts: DashboardCatalogItem[] = allProductsRes.rows.map((p) => {
    const id = String(p.id ?? "");
    const hasSkus = p.has_skus === true;
    const effectiveStock = hasSkus
      ? (activeSkuStockByProduct.get(id) ?? 0)
      : Math.max(0, Math.trunc(safeNum(p.stock)));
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

  const lowStockItems = catalogProducts.filter((p) => p.stock > 0 && p.stock <= 5);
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
      rechargeAmount,
      yesterdayRechargeAmount,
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
      bookmarks,
      totalBookmarks,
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
