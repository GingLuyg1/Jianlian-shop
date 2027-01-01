"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchAdminTicketSummary, invalidateAdminTicketSummaryCache } from "@/lib/admin/ticket-summary-client";
import {
  getPresetDateRange,
  type DashboardDateFilterValue,
} from "@/components/admin/dashboard/AdminDateRangeFilter";
import type { ProductDetailModalData } from "@/components/admin/dashboard/AdminProductDetailDialog";
import { clearLegacyLocalTickets } from "@/lib/tickets/types";
import {
  computeFinanceCostSummary,
  isFiatOnlineGatewayMethod,
  type FinanceCostSummary,
  type FinanceProductCostRow,
} from "@/lib/admin/finance-cost";
import type { FinanceChannelFeeConfig } from "@/lib/finance/channel-fee-config";
import { hasSupabaseConfig } from "@/lib/supabase/client";
import {
  addDays,
  BUSINESS_TIME_ZONE,
  CHANNELS,
  formatBusinessDateKey,
  formatMoney,
  formatPercent,
  getEffectiveOrderNetAmount,
  isEffectivePaidOrder,
  isRechargeSucceeded,
  safeNumber,
  startOfToday,
  sumRows,
  type ChannelStat,
  type DashboardData,
  type DashboardFastSummary,
} from "@/components/admin/dashboard/admin-dashboard-types";
import { loadDashboardData } from "@/components/admin/dashboard/admin-dashboard-loader";
import { computeNextDashboardRefreshDelayMs, DASHBOARD_SERIES_CACHE_TTL_MS, retainLastSuccess } from "@/lib/admin/dashboard-health";

export function useAdminDashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [trendRange, setTrendRange] = useState<"7" | "30">("7");
  const [dateFilter, setDateFilter] = useState<DashboardDateFilterValue>(() => getPresetDateRange("today"));
  const [detailProduct, setDetailProduct] = useState<ProductDetailModalData | null>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);
  const [productSortBy, setProductSortBy] = useState<
    "amount" | "orders" | "stock" | "exposureClickRate" | "conversionRate" | "price"
  >("amount");
  const [productSortOrder, setProductSortOrder] = useState<"desc" | "asc">("desc");
  const [productPage, setProductPage] = useState(1);
  const [productPageSize, setProductPageSize] = useState(15);
  const [ticketCounts, setTicketCounts] = useState<{ processing: number; completed: number; total: number }>({
    processing: 0,
    completed: 0,
    total: 0,
  });
  const [fastSummary, setFastSummary] = useState<DashboardFastSummary | null>(null);
  const [financeRefreshSeq, setFinanceRefreshSeq] = useState(0);
  const [financeLoading, setFinanceLoading] = useState(false);
  const [authoritativeFinance, setAuthoritativeFinance] = useState<{
    fromKey: string;
    toKey: string;
    summary: FinanceCostSummary;
    feeConfig: FinanceChannelFeeConfig | null;
  } | null>(null);

  useEffect(() => {
    clearLegacyLocalTickets();
    let cancelled = false;
    const syncTickets = async (force = false) => {
      try {
        const counts = await fetchAdminTicketSummary({ force });
        if (!cancelled && counts) {
          setTicketCounts(counts);
        }
      } catch (err) {
        console.warn("[AdminDashboard] ticket summary fetch failed", err);
      }
    };
    void syncTickets(false);
    const onRefresh = () => {
      invalidateAdminTicketSummaryCache();
      void syncTickets(true);
    };
    window.addEventListener("jianlian-admin-badges-updated", onRefresh);
    return () => {
      cancelled = true;
      window.removeEventListener("jianlian-admin-badges-updated", onRefresh);
    };
  }, []);

  useEffect(() => {
    setProductPage(1);
  }, [dateFilter, productSortBy, productSortOrder, productPageSize]);

  const refreshInFlight = useMemo(() => ({ current: false }), []);
  const lastRefreshTimeRef = useMemo(() => ({ current: 0 }), []);
  const loadFastSummary = useCallback(async (forceRefresh = false) => {
    try {
      const res = await fetch(`/api/admin/dashboard/summary${forceRefresh ? "?refresh=1" : ""}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const summary = (await res.json().catch(() => null)) as DashboardFastSummary | null;
      if (!summary?.today || !summary?.todos) return;
      setFastSummary(summary);
      setTicketCounts({
        processing: summary.todos.pendingTickets,
        completed: summary.todos.resolvedTickets,
        total: summary.todos.pendingTickets + summary.todos.resolvedTickets,
      });
    } catch {
      // Fallback gracefully to full dashboard load.
    }
  }, []);

  const loadDashboard = useCallback(async (sinceDate?: Date, quiet = false, forceFreshOverride?: boolean) => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    if (!quiet) setLoading(true);
    setError("");

    if (!hasSupabaseConfig()) {
      setError("Supabase 未配置，暂时无法读取控制台数据。");
      setLoading(false);
      refreshInFlight.current = false;
      return;
    }

    // Fire fast server-side aggregated summary in parallel (30s cache) so top KPIs & todos render in 1-2s.
    const isManualRefresh = !quiet && Boolean(lastRefreshTimeRef.current);
    const shouldForceRefresh = forceFreshOverride ?? isManualRefresh;
    void loadFastSummary(isManualRefresh);
    if (isManualRefresh) {
      setFinanceRefreshSeq((n) => n + 1);
    }

    try {
      const nextData = await loadDashboardData(sinceDate, { forceRefresh: shouldForceRefresh });
      setData((previous) => ({
        ...nextData,
        systemStatuses: retainLastSuccess(nextData.systemStatuses, previous?.systemStatuses),
      }));
      lastRefreshTimeRef.current = Date.now();
      setLastRefreshedAt(new Date().toLocaleString("zh-CN", { hour12: false }));
    } catch (dashboardError) {
      console.error("[AdminDashboard] load failed", dashboardError);
      setError("控制台数据加载失败，请稍后重试。");
    } finally {
      refreshInFlight.current = false;
      setLoading(false);
    }
  }, [lastRefreshTimeRef, loadFastSummary, refreshInFlight]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const schedule = computeNextDashboardRefreshDelayMs(data?.systemStatuses, Date.now());
    let timer = 0;
    const refresh = (fromVisibility = false) => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      const elapsed = now - lastRefreshTimeRef.current;
      if (elapsed < 20_000) {
        if (fromVisibility) return;
        // Timer fired inside cooldown window: reschedule instead of silently dropping the one-shot timer.
        timer = window.setTimeout(() => refresh(false), Math.max(1_000, 20_000 - elapsed + 500));
        return;
      }
      const oldestAge = (data?.systemStatuses ?? []).reduce((maxAge, row) => {
        if (!row.checkedAt) return maxAge;
        const parsed = Date.parse(row.checkedAt);
        return Number.isFinite(parsed) ? Math.max(maxAge, now - parsed) : maxAge;
      }, 0);
      const needsFresh = schedule.forceFresh || oldestAge >= DASHBOARD_SERIES_CACHE_TTL_MS || (!fromVisibility && oldestAge >= 60_000);
      void loadDashboard(dateFilter.from, true, needsFresh);
    };
    // Keep foreground dashboard checks fresh before the 3-minute stale boundary while avoiding background polling.
    timer = window.setTimeout(() => refresh(false), schedule.delayMs);
    const onVisibilityChange = () => refresh(true);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [data?.systemStatuses, dateFilter.from, lastRefreshTimeRef, loadDashboard]);

  const handleDateFilterChange = useCallback(
    (next: DashboardDateFilterValue) => {
      setDateFilter(next);
      if (next.preset === "7d") setTrendRange("7");
      else if (next.preset === "30d") setTrendRange("30");
      if (data?.rawSeries?.fetchedSince && next.from < new Date(data.rawSeries.fetchedSince)) {
        void loadDashboard(next.from);
      }
    },
    [data?.rawSeries?.fetchedSince, loadDashboard]
  );

  const trend = trendRange === "7" ? data?.trend7 ?? [] : data?.trend30 ?? [];
  const periodLabel =
    dateFilter.preset === "today"
      ? "今日"
      : dateFilter.preset === "yesterday"
        ? "昨日"
        : dateFilter.preset === "7d"
          ? "近 7 日"
          : dateFilter.preset === "30d"
            ? "近 30 日"
            : "所选时段";

  const metricByLabel = new Map((data?.trendMetrics ?? []).map((item) => [item.label, item]));
  const todayPayMetric = metricByLabel.get("今日支付金额");
  const todayRechargeMetric = metricByLabel.get("今日充值金额");
  const todayOrderMetric = metricByLabel.get("今日订单数");
  const todaySuccessRateMetric = metricByLabel.get("今日支付成功率");
  const todayUvMetric = metricByLabel.get("今日访客数量（去重）");
  const todayPvMetric = metricByLabel.get("今日访问量");
  const todayNewUserMetric = metricByLabel.get("今日新增用户");

  const fromKey = formatBusinessDateKey(dateFilter.from);
  const toKey = formatBusinessDateKey(dateFilter.to);

  useEffect(() => {
    if (!fromKey || !toKey) return;
    const controller = new AbortController();
    setFinanceLoading(true);
    const refreshParam = financeRefreshSeq > 0 ? "&refresh=1" : "";
    fetch(
      `/api/admin/finance/summary?from=${encodeURIComponent(fromKey)}&to=${encodeURIComponent(toKey)}${refreshParam}`,
      { cache: "no-store", signal: controller.signal }
    )
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json().catch(() => null)) as {
          feeConfig?: FinanceChannelFeeConfig | null;
          metrics?: {
            rangeGmv: number;
            rangeRechargeAmount: number;
            totalRevenue: number;
            balancePaidAmount: number;
            totalCost: number;
            grossProfit: number;
            grossMargin: string;
            gatewayFee: number;
            referralCommission?: number;
            netProfit: number;
            unconfiguredCostItemCount: number;
            productCostRows: FinanceProductCostRow[];
          };
        } | null;
      })
      .then((payload) => {
        if (controller.signal.aborted || !payload?.metrics) return;
        const m = payload.metrics;
        const gmv = safeNumber(m.rangeGmv);
        const grossProfit = safeNumber(m.grossProfit);
        const grossMarginNumber = gmv > 0 ? (grossProfit / gmv) * 100 : 0;
        setAuthoritativeFinance({
          fromKey,
          toKey,
          feeConfig: payload.feeConfig ?? null,
          summary: {
            revenue: safeNumber(m.totalRevenue),
            gmv,
            recharge: safeNumber(m.rangeRechargeAmount),
            totalCost: safeNumber(m.totalCost),
            grossProfit,
            grossMargin: typeof m.grossMargin === "string" && m.grossMargin ? m.grossMargin : gmv > 0 ? `${grossMarginNumber.toFixed(1)}%` : "—",
            grossMarginNumber,
            gatewayEligibleAmount: 0,
            balancePaidAmount: safeNumber(m.balancePaidAmount),
            gatewayFee: safeNumber(m.gatewayFee),
            referralCommission: safeNumber(m.referralCommission),
            netProfit: safeNumber(m.netProfit),
            unconfiguredCostItemCount: safeNumber(m.unconfiguredCostItemCount),
            apiOrdersGmv: 0,
            apiOrdersCost: 0,
            productCostRows: Array.isArray(m.productCostRows) ? m.productCostRows : [],
          },
        });
      })
      .catch(() => {
        // Fallback to local summary calculation if authoritative endpoint fails transiently.
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setFinanceLoading(false);
        }
      });
    return () => {
      controller.abort();
    };
  }, [financeRefreshSeq, fromKey, toKey]);
  const dateKeyOf = useCallback((iso?: string | null) => {
    if (!iso) return "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
    return formatBusinessDateKey(new Date(iso));
  }, []);
  const inDateFilterRange = useCallback(
    (iso?: string | null) => {
      const k = dateKeyOf(iso);
      return Boolean(k && k >= fromKey && k <= toKey);
    },
    [dateKeyOf, fromKey, toKey]
  );

  const periodStats = useMemo(() => {
    if (!data) {
      if (!fastSummary || dateFilter.preset !== "today") return null;
      const t = fastSummary.today;
      const successRateNum = t.orderCount > 0 ? (t.paidOrderCount / t.orderCount) * 100 : null;
      const successRate = successRateNum !== null ? `${successRateNum.toFixed(1)}%` : "—";
      const visitorConversionNum = t.uv > 0 ? (t.buyersCount / t.uv) * 100 : null;
      const visitorConversionRate = visitorConversionNum !== null ? `${visitorConversionNum.toFixed(1)}%` : "—";
      return {
        payAmount: t.payAmount,
        refundAmount: typeof t.refundAmount === "number" ? t.refundAmount : 0,
        rechargeAmount: t.rechargeAmount,
        balanceConsumeAmount: typeof t.balanceConsumeAmount === "number" ? t.balanceConsumeAmount : 0,
        rechargeCount: null as number | null,
        orderCount: t.orderCount,
        paidOrderCount: t.paidOrderCount,
        payingUsers: t.buyersCount,
        visitorConversionRate,
        visitorConversionNum,
        successRate,
        successRateNum,
        uv: t.uv,
        pv: t.pv,
        newUsers: t.newUsers,
        invitedNewUsers: t.invitedNewUsers ?? null,
        totalInvitedUsers: t.totalInvitedUsers ?? null,
        totalUsers: t.totalUsers ?? null,
        prev: {
          payAmount: t.yesterdayPayAmount as number | null,
          rechargeAmount: t.yesterdayRechargeAmount as number | null,
          orderCount: t.yesterdayOrderCount as number | null,
          paidOrderCount: t.yesterdayPaidOrderCount as number | null,
          payingUsers: null as number | null,
          uv: t.yesterdayUv as number | null,
          pv: t.yesterdayPv as number | null,
          newUsers: t.yesterdayNewUsers as number | null,
          successRateNum: t.yesterdayOrderCount > 0 ? (t.yesterdayPaidOrderCount / t.yesterdayOrderCount) * 100 : null,
          visitorConvNum: null as number | null,
        },
      };
    }
    if (data.rawSeries.agg) {
      const agg = data.rawSeries.agg;
      const inRangeDay = (day?: string | null) => Boolean(day && day >= fromKey && day <= toKey);
      const rangeDays = Math.max(1, Math.round((dateFilter.to.getTime() - dateFilter.from.getTime()) / 86_400_000) + 1);
      const prevTo = addDays(dateFilter.from, -1);
      const prevFrom = addDays(dateFilter.from, -rangeDays);
      const prevFromKey = formatBusinessDateKey(prevFrom);
      const prevToKey = formatBusinessDateKey(prevTo);
      const inPrevDay = (day?: string | null) => Boolean(day && day >= prevFromKey && day <= prevToKey);

      const sumOrders = (predicate: (day?: string | null) => boolean) => {
        let payAmount = 0;
        let balanceConsumeAmount = 0;
        let orderCount = 0;
        let paidOrderCount = 0;
        let payingUsers = 0;
        for (const row of agg.daily_orders ?? []) {
          if (!predicate(row.day)) continue;
          payAmount += safeNumber(row.pay_amount);
          balanceConsumeAmount += safeNumber(row.balance_consume_amount);
          orderCount += safeNumber(row.order_count);
          paidOrderCount += safeNumber(row.paid_count);
          payingUsers += safeNumber(row.buyers_count);
        }
        return {
          payAmount: Number(payAmount.toFixed(2)),
          balanceConsumeAmount: Number(balanceConsumeAmount.toFixed(2)),
          orderCount,
          paidOrderCount,
          payingUsers,
        };
      };

      const sumRecharges = (predicate: (day?: string | null) => boolean) => {
        let amount = 0;
        let count = 0;
        for (const row of agg.daily_recharges ?? []) {
          if (!predicate(row.day)) continue;
          amount += safeNumber(row.succeeded_amount);
          count += safeNumber(row.succeeded_count);
        }
        return { amount: Number(amount.toFixed(2)), count };
      };

      const sumVisits = (predicate: (day?: string | null) => boolean) => {
        let pv = 0;
        let uv = 0;
        for (const row of agg.daily_visits ?? []) {
          if (!predicate(row.day)) continue;
          pv += safeNumber(row.pv);
          uv += safeNumber(row.uv);
        }
        return { pv, uv };
      };

      const sumUsers = (predicate: (day?: string | null) => boolean) => {
        let count = 0;
        for (const row of agg.daily_users ?? []) {
          if (!predicate(row.day)) continue;
          count += safeNumber(row.new_users);
        }
        return count;
      };

      const curOrders = sumOrders(inRangeDay);
      const prevOrders = sumOrders(inPrevDay);
      const curRecharges = sumRecharges(inRangeDay);
      const prevRecharges = sumRecharges(inPrevDay);
      const curVisitsRaw = sumVisits(inRangeDay);
      const prevVisitsRaw = sumVisits(inPrevDay);
      const todayBizKey = formatBusinessDateKey(startOfToday());
      const yesterdayBizKey = formatBusinessDateKey(addDays(startOfToday(), -1));

      let uv = curVisitsRaw.uv;
      let pv = curVisitsRaw.pv;
      if (dateFilter.preset === "today" || (fromKey === todayBizKey && toKey === todayBizKey)) {
        uv = safeNumber(agg.visit_totals?.today_uv ?? curVisitsRaw.uv);
        pv = safeNumber(agg.visit_totals?.today_pv ?? curVisitsRaw.pv);
      } else if (dateFilter.preset === "yesterday" || (fromKey === yesterdayBizKey && toKey === yesterdayBizKey)) {
        uv = safeNumber(agg.visit_totals?.yesterday_uv ?? curVisitsRaw.uv);
        pv = safeNumber(agg.visit_totals?.yesterday_pv ?? curVisitsRaw.pv);
      } else if (dateFilter.preset === "7d" && toKey === todayBizKey) {
        uv = safeNumber(agg.visit_totals?.week_uv ?? curVisitsRaw.uv);
        pv = safeNumber(agg.visit_totals?.week_pv ?? curVisitsRaw.pv);
      } else if (dateFilter.preset === "30d" && toKey === todayBizKey) {
        uv = safeNumber(agg.visit_totals?.month_uv ?? curVisitsRaw.uv);
        pv = safeNumber(agg.visit_totals?.month_pv ?? curVisitsRaw.pv);
      }

      const prevUv =
        dateFilter.preset === "today"
          ? safeNumber(agg.visit_totals?.yesterday_uv ?? prevVisitsRaw.uv)
          : prevVisitsRaw.uv;
      const prevPv =
        dateFilter.preset === "today"
          ? safeNumber(agg.visit_totals?.yesterday_pv ?? prevVisitsRaw.pv)
          : prevVisitsRaw.pv;

      let refundAmount = 0;
      for (const row of agg.daily_refunds ?? []) {
        if (!inRangeDay(row.day)) continue;
        refundAmount += safeNumber(row.refund_amount);
      }
      refundAmount = Number(refundAmount.toFixed(2));

      let invitedNewUsers = 0;
      for (const row of agg.daily_referrals ?? []) {
        if (!inRangeDay(row.day)) continue;
        invitedNewUsers += safeNumber(row.invited_count);
      }

      let payingUsers = curOrders.payingUsers;
      let prevPayingUsers = prevOrders.payingUsers;
      if (agg.buyer_totals) {
        if (dateFilter.preset === "today" || (fromKey === todayBizKey && toKey === todayBizKey)) {
          payingUsers = safeNumber(agg.buyer_totals.today_buyers ?? curOrders.payingUsers);
          prevPayingUsers = safeNumber(agg.buyer_totals.yesterday_buyers ?? prevOrders.payingUsers);
        } else if (dateFilter.preset === "yesterday" || (fromKey === yesterdayBizKey && toKey === yesterdayBizKey)) {
          payingUsers = safeNumber(agg.buyer_totals.yesterday_buyers ?? curOrders.payingUsers);
          prevPayingUsers = safeNumber(agg.buyer_totals.prev_yesterday_buyers ?? prevOrders.payingUsers);
        } else if (dateFilter.preset === "7d" && toKey === todayBizKey) {
          payingUsers = safeNumber(agg.buyer_totals.week_buyers ?? curOrders.payingUsers);
          prevPayingUsers = safeNumber(agg.buyer_totals.prev_week_buyers ?? prevOrders.payingUsers);
        } else if (dateFilter.preset === "30d" && toKey === todayBizKey) {
          payingUsers = safeNumber(agg.buyer_totals.month_buyers ?? curOrders.payingUsers);
          prevPayingUsers = safeNumber(agg.buyer_totals.prev_month_buyers ?? prevOrders.payingUsers);
        } else if (typeof agg.buyer_totals.window_buyers === "number" && Number.isFinite(agg.buyer_totals.window_buyers)) {
          payingUsers = Math.min(curOrders.payingUsers, Math.max(0, agg.buyer_totals.window_buyers));
        }
      }

      const newUsers = sumUsers(inRangeDay);
      const prevNewUsers = sumUsers(inPrevDay);
      const successRateNum =
        curOrders.orderCount > 0 ? (curOrders.paidOrderCount / curOrders.orderCount) * 100 : null;
      const successRate = successRateNum !== null ? `${successRateNum.toFixed(1)}%` : "—";
      const visitorConversionNum = uv > 0 ? (payingUsers / uv) * 100 : null;
      const visitorConversionRate = visitorConversionNum !== null ? `${visitorConversionNum.toFixed(1)}%` : "—";
      const prevSuccessRateNum =
        prevOrders.orderCount > 0 ? (prevOrders.paidOrderCount / prevOrders.orderCount) * 100 : null;
      const prevVisitorConvNum = prevUv > 0 ? (prevPayingUsers / prevUv) * 100 : null;

      return {
        payAmount: curOrders.payAmount,
        refundAmount,
        rechargeAmount: curRecharges.amount,
        balanceConsumeAmount: curOrders.balanceConsumeAmount,
        rechargeCount: curRecharges.count,
        orderCount: curOrders.orderCount,
        paidOrderCount: curOrders.paidOrderCount,
        payingUsers,
        visitorConversionRate,
        visitorConversionNum,
        successRate,
        successRateNum,
        uv,
        pv,
        newUsers,
        invitedNewUsers,
        totalInvitedUsers: safeNumber(agg.total_referrals),
        totalUsers: safeNumber(agg.user_totals?.total_users),
        prev: {
          payAmount: prevOrders.payAmount,
          rechargeAmount: prevRecharges.amount,
          orderCount: prevOrders.orderCount,
          paidOrderCount: prevOrders.paidOrderCount,
          payingUsers: prevPayingUsers,
          uv: prevUv,
          pv: prevPv,
          newUsers: prevNewUsers,
          successRateNum: prevSuccessRateNum,
          visitorConvNum: prevVisitorConvNum,
        },
      };
    }

    const orders = data.rawSeries.orders?.filter((row) => inDateFilterRange(row.created_at)) ?? null;
    const recharges = data.rawSeries.recharges?.filter((row) => inDateFilterRange(row.created_at)) ?? null;
    const visits = data.rawSeries.visits?.filter((row) => inDateFilterRange(row.visit_date)) ?? null;
    const users = data.rawSeries.users?.filter((row) => inDateFilterRange(row.created_at)) ?? null;
    const referrals = data.rawSeries.referrals?.filter((row) => inDateFilterRange(row.created_at)) ?? null;

    const paidOrderRows = orders?.filter((order) => isEffectivePaidOrder(order)) ?? null;
    const payAmount = paidOrderRows?.reduce((sum, order) => sum + getEffectiveOrderNetAmount(order), 0) ?? null;
    const balanceConsumeAmount = paidOrderRows
      ? paidOrderRows
          .filter((order) => String(order.payment_method ?? "").trim().toLowerCase() === "balance")
          .reduce((sum, order) => sum + getEffectiveOrderNetAmount(order), 0)
      : null;

    // 周期内退款金额：优先合并已完成 refund_requests（按 completed_at/created_at），再补齐 orders.refunded_amount（防重）
    const refundedOrderIdsInRange = new Set<string>();
    let refundAmount = 0;
    const periodRefundReqs = data.rawSeries.refundRequests?.filter((req) =>
      inDateFilterRange(req.completed_at ?? req.created_at)
    ) ?? [];
    for (const req of periodRefundReqs) {
      const amt = safeNumber(req.approved_amount ?? req.requested_amount);
      if (amt > 0) {
        refundAmount += amt;
        if (req.order_id) refundedOrderIdsInRange.add(req.order_id);
      }
    }
    const allOrdersForRefund = data.rawSeries.orders ?? [];
    for (const order of allOrdersForRefund) {
      const amt = safeNumber(order.refunded_amount);
      if (amt <= 0) continue;
      if (order.id && refundedOrderIdsInRange.has(order.id)) continue;
      if (inDateFilterRange(order.updated_at ?? order.created_at)) {
        refundAmount += amt;
      }
    }
    refundAmount = Number(refundAmount.toFixed(2));

    const paidOrders = paidOrderRows ? paidOrderRows.length : null;
    const payingUsers = paidOrderRows
      ? new Set(paidOrderRows.map((o) => o.customer_email).filter(Boolean)).size
      : null;
    const orderCount = orders ? orders.length : null;
    const succeededRechargeRows = recharges ? recharges.filter((r) => isRechargeSucceeded(r.status)) : null;
    const rechargeCount = succeededRechargeRows ? succeededRechargeRows.length : null;
    const rechargeAmount = sumRows(recharges, (r) => isRechargeSucceeded(r.status), (r) => safeNumber(r.credited_amount ?? r.amount ?? r.requested_amount));
    const successRateNum = orderCount && orderCount > 0 && paidOrders !== null ? (paidOrders / orderCount) * 100 : null;
    const successRate = successRateNum !== null ? `${successRateNum.toFixed(1)}%` : "—";
    const uv = visits ? new Set(visits.map((v) => v.visitor_key).filter(Boolean)).size : null;
    const pv = visits ? visits.length : null;
    const newUsers = users ? users.length : null;
    const invitedNewUsers = referrals ? referrals.length : null;
    const totalInvitedUsers =
      typeof data.rawSeries.totalReferralsCount === "number"
        ? data.rawSeries.totalReferralsCount
        : data.rawSeries.referrals
          ? data.rawSeries.referrals.length
          : null;
    const totalUsers =
      typeof data.rawSeries.totalUsersCount === "number"
        ? data.rawSeries.totalUsersCount
        : data.rawSeries.users
          ? data.rawSeries.users.length
          : null;
    const visitorConversionNum = uv !== null && uv > 0 && payingUsers !== null ? (payingUsers / uv) * 100 : null;
    const visitorConversionRate = visitorConversionNum !== null ? `${visitorConversionNum.toFixed(1)}%` : "—";

    // Previous comparable window stats (e.g., yesterday for today, previous 7d for 7d, previous 30d for 30d)
    const rangeDays = Math.max(1, Math.round((dateFilter.to.getTime() - dateFilter.from.getTime()) / 86_400_000) + 1);
    const prevTo = addDays(dateFilter.from, -1);
    const prevFrom = addDays(dateFilter.from, -rangeDays);
    const prevFromKey = formatBusinessDateKey(prevFrom);
    const prevToKey = formatBusinessDateKey(prevTo);
    const inPrevRange = (iso?: string | null) => {
      const k = dateKeyOf(iso);
      return Boolean(k && k >= prevFromKey && k <= prevToKey);
    };
    const prevOrders = data.rawSeries.orders?.filter((row) => inPrevRange(row.created_at)) ?? null;
    const prevRecharges = data.rawSeries.recharges?.filter((row) => inPrevRange(row.created_at)) ?? null;
    const prevVisits = data.rawSeries.visits?.filter((row) => inPrevRange(row.visit_date)) ?? null;
    const prevUsers = data.rawSeries.users?.filter((row) => inPrevRange(row.created_at)) ?? null;
    const prevPaidOrderRows = prevOrders?.filter((order) => isEffectivePaidOrder(order)) ?? null;
    const prevPayAmount = prevPaidOrderRows?.reduce((sum, order) => sum + getEffectiveOrderNetAmount(order), 0) ?? null;
    const prevRechargeAmount = sumRows(prevRecharges, (r) => isRechargeSucceeded(r.status), (r) => safeNumber(r.credited_amount ?? r.amount ?? r.requested_amount));
    const prevOrderCount = prevOrders ? prevOrders.length : null;
    const prevPaidOrderCount = prevPaidOrderRows ? prevPaidOrderRows.length : null;
    const prevPayingUsers = prevPaidOrderRows
      ? new Set(prevPaidOrderRows.map((o) => o.customer_email).filter(Boolean)).size
      : null;
    const prevUv = prevVisits ? new Set(prevVisits.map((v) => v.visitor_key).filter(Boolean)).size : null;
    const prevPv = prevVisits ? prevVisits.length : null;
    const prevNewUsers = prevUsers ? prevUsers.length : null;
    const prevSuccessRateNum = prevOrderCount && prevOrderCount > 0 && prevPaidOrderCount !== null ? (prevPaidOrderCount / prevOrderCount) * 100 : null;
    const prevVisitorConvNum = prevUv && prevUv > 0 && prevPayingUsers !== null ? (prevPayingUsers / prevUv) * 100 : null;

    return {
      payAmount,
      refundAmount,
      rechargeAmount,
      balanceConsumeAmount,
      rechargeCount,
      orderCount,
      paidOrderCount: paidOrders,
      payingUsers,
      visitorConversionRate,
      visitorConversionNum,
      successRate,
      successRateNum,
      uv,
      pv,
      newUsers,
      invitedNewUsers,
      totalInvitedUsers,
      totalUsers,
      prev: {
        payAmount: prevPayAmount,
        rechargeAmount: prevRechargeAmount,
        orderCount: prevOrderCount,
        paidOrderCount: prevPaidOrderCount,
        payingUsers: prevPayingUsers,
        uv: prevUv,
        pv: prevPv,
        newUsers: prevNewUsers,
        successRateNum: prevSuccessRateNum,
        visitorConvNum: prevVisitorConvNum,
      },
    };
  }, [data, dateFilter.from, dateFilter.preset, dateFilter.to, dateKeyOf, fastSummary, fromKey, inDateFilterRange, toKey]);

  const activePayValue = periodStats?.payAmount ?? null;
  const activeOrderValue = periodStats?.orderCount ?? null;
  const activePaidOrderValue = periodStats?.paidOrderCount ?? null;
  const todayPaidOrderTrend = useMemo(
    () => (data?.trend7 ?? []).map((point) => point.paidCount ?? null),
    [data?.trend7]
  );
  const activeRechargeValue = periodStats?.rechargeAmount ?? null;
  const activePayingUsersValue = periodStats?.payingUsers ?? null;
  const activeVisitorConversionValue = periodStats?.visitorConversionRate ?? "—";
  const activeSuccessRateValue = dateFilter.preset === "today" ? (todaySuccessRateMetric?.value ?? periodStats?.successRate ?? "—") : (periodStats?.successRate ?? "—");
  const activeUvValue = dateFilter.preset === "today" ? (todayUvMetric?.value ?? periodStats?.uv ?? null) : (periodStats?.uv ?? null);
  const activePvValue = dateFilter.preset === "today" ? (todayPvMetric?.value ?? periodStats?.pv ?? null) : (periodStats?.pv ?? null);
  const activeNewUserValue = dateFilter.preset === "today" ? (todayNewUserMetric?.value ?? periodStats?.newUsers ?? null) : (periodStats?.newUsers ?? null);

  const avgOrderValue =
    activePayValue !== null && activePaidOrderValue !== null && activePaidOrderValue > 0
      ? formatMoney(Math.round(Math.round(activePayValue * 100) / activePaidOrderValue) / 100)
      : "—";
  const rangeGmv = activePayValue ?? 0;
  const rangeRecharge = activeRechargeValue ?? 0;
  const rangeOrders = activeOrderValue ?? 0;

  const filteredChannels = useMemo<ChannelStat[]>(() => {
    if (!data) return [];
    const agg = data.rawSeries.agg;
    if (agg) {
      if (Array.isArray(agg.daily_channel_stats)) {
        const configs = data.rawSeries.channelConfigs;
        const aggByCode = new Map<string, { initiated: number; successful: number; amount: number; exceptions: number }>();
        for (const row of agg.daily_channel_stats) {
          if (!row.day || row.day < fromKey || row.day > toKey) continue;
          const code = String(row.channel_code ?? "");
          if (!code) continue;
          const cur = aggByCode.get(code) ?? { initiated: 0, successful: 0, amount: 0, exceptions: 0 };
          cur.initiated += safeNumber(row.initiated);
          cur.successful += safeNumber(row.successful);
          cur.amount += safeNumber(row.amount);
          cur.exceptions += safeNumber(row.exceptions);
          aggByCode.set(code, cur);
        }
        return CHANNELS.map((channel) => {
          const config = configs?.find((row) => row.code === channel.code);
          const stat = aggByCode.get(channel.code) ?? { initiated: 0, successful: 0, amount: 0, exceptions: 0 };
          return {
            code: channel.code,
            label: channel.label,
            enabled: config ? config.enabled : null,
            configured: config ? config.configured : null,
            initiated: stat.initiated,
            successful: stat.successful,
            amount: Number(stat.amount.toFixed(2)),
            exceptions: stat.exceptions,
            failed: data.rawSeries.sessionsFailed,
          };
        });
      }
      return data.channels;
    }
    const configs = data.rawSeries.channelConfigs;
    const sessions = data.rawSeries.sessions?.filter((s) => inDateFilterRange(String(s.created_at ?? ""))) ?? null;
    return CHANNELS.map((channel) => {
      const config = configs?.find((row) => row.code === channel.code);
      const rows = sessions?.filter((session) => session.channel_code === channel.code) ?? null;
      const exceptionRows = rows?.filter((session) => ["failed", "expired", "closed"].includes(String(session.status))) ?? null;
      return {
        code: channel.code,
        label: channel.label,
        enabled: config ? config.enabled : null,
        configured: config ? config.configured : null,
        initiated: rows ? rows.length : null,
        successful: rows ? rows.filter((row) => row.status === "paid").length : null,
        amount: rows ? rows.filter((row) => row.status === "paid").reduce((sum, row) => sum + safeNumber(row.payable_amount), 0) : null,
        exceptions: exceptionRows ? exceptionRows.length : null,
        failed: data.rawSeries.sessionsFailed,
      };
    });
  }, [data, fromKey, inDateFilterRange, toKey]);

  const allSortedProductRows = useMemo(() => {
    if (!data?.rawSeries.products) return [];
    const agg = data.rawSeries.agg ?? null;
    const items = (data.rawSeries.orderItems ?? []).filter((item) => inDateFilterRange(item.created_at));
    const visits = (data.rawSeries.visits ?? []).filter((v) => inDateFilterRange(v.visit_date));
    const salesByProduct = new Map<string, { orders: number; amount: number; name: string }>();
    if (items.length > 0) {
      for (const item of items) {
        const key = item.product_id ?? item.product_name ?? "";
        if (!key) continue;
        const cur = salesByProduct.get(key) ?? { orders: 0, amount: 0, name: item.product_name ?? "未知商品" };
        cur.orders += safeNumber(item.quantity);
        cur.amount += safeNumber(item.line_total);
        salesByProduct.set(key, cur);
      }
    } else if (agg && Array.isArray(agg.product_ranks)) {
      for (const rank of agg.product_ranks) {
        if (!rank.id) continue;
        salesByProduct.set(rank.id, {
          orders: safeNumber(rank.sales),
          amount: safeNumber(rank.amount),
          name: rank.product_name || "未知商品",
        });
      }
    }
    const clicksByToken = new Map<string, number>();
    const uniqueClickVisitorsByToken = new Map<string, Set<string>>();
    const uniqueClickCountByToken = new Map<string, number>();
    const allExposureVisitors = new Set<string>();
    const addUniqueClick = (token: string, visitorKey: string) => {
      let set = uniqueClickVisitorsByToken.get(token);
      if (!set) {
        set = new Set<string>();
        uniqueClickVisitorsByToken.set(token, set);
      }
      set.add(visitorKey);
    };
    if (agg && visits.length === 0) {
      for (const pvRow of agg.product_page_visits ?? []) {
        if (!pvRow.day || pvRow.day < fromKey || pvRow.day > toKey) continue;
        const p = pvRow.page_path ?? "";
        const m1 = p.match(/\/products\/([^/?#]+)/);
        if (m1?.[1]) {
          clicksByToken.set(m1[1], (clicksByToken.get(m1[1]) ?? 0) + safeNumber(pvRow.pv));
          uniqueClickCountByToken.set(m1[1], (uniqueClickCountByToken.get(m1[1]) ?? 0) + safeNumber(pvRow.uv));
        }
      }
    } else {
      for (const v of visits) {
        const p = v.page_path ?? "";
        const vk = String(v.visitor_key ?? "").trim();
        if (vk) allExposureVisitors.add(vk);
        if (!p) continue;
        const m1 = p.match(/\/products\/([^/?#]+)/);
        if (m1?.[1]) {
          clicksByToken.set(m1[1], (clicksByToken.get(m1[1]) ?? 0) + 1);
          if (vk) addUniqueClick(m1[1], vk);
        }
        const m2 = p.match(/[?&](?:p|product)=([^&#]+)/);
        if (m2?.[1]) {
          clicksByToken.set(m2[1], (clicksByToken.get(m2[1]) ?? 0) + 1);
          if (vk) addUniqueClick(m2[1], vk);
        }
      }
    }
    const totalExposureUv = agg && visits.length === 0 ? safeNumber(periodStats?.uv) : allExposureVisitors.size;
    const seenProductIds = new Set<string>();
    const rows = data.rawSeries.products.map((product) => {
      seenProductIds.add(product.id);
      const stats = salesByProduct.get(product.id) ?? { orders: 0, amount: 0, name: product.name };
      const clicks =
        (product.slug ? (clicksByToken.get(product.slug) ?? 0) : 0) +
        (product.id !== product.slug ? (clicksByToken.get(product.id) ?? 0) : 0);
      let uniqueClickVisitors = 0;
      if (agg && visits.length === 0) {
        uniqueClickVisitors =
          (product.slug ? (uniqueClickCountByToken.get(product.slug) ?? 0) : 0) +
          (product.id !== product.slug ? (uniqueClickCountByToken.get(product.id) ?? 0) : 0);
      } else {
        const uniqueClickSet = new Set<string>();
        if (product.slug) {
          uniqueClickVisitorsByToken.get(product.slug)?.forEach((vk) => uniqueClickSet.add(vk));
        }
        if (product.id && product.id !== product.slug) {
          uniqueClickVisitorsByToken.get(product.id)?.forEach((vk) => uniqueClickSet.add(vk));
        }
        uniqueClickVisitors = uniqueClickSet.size;
      }
      const numericExposureClickRate =
        totalExposureUv > 0 ? Math.min(100, (uniqueClickVisitors / totalExposureUv) * 100) : -1;
      const exposureClickRate = totalExposureUv > 0 ? `${numericExposureClickRate.toFixed(1)}%` : "—";
      const numericConversionRate = clicks > 0 ? (stats.orders / clicks) * 100 : -1;
      const conversionRate = clicks > 0 ? `${numericConversionRate.toFixed(1)}%` : "—";
      const effectiveStock = Number((product as { effective_stock?: number | null }).effective_stock ?? product.stock ?? 0);
      return {
        id: product.id,
        slug: product.slug,
        name: product.name,
        price: Number(product.price ?? 0),
        orders: stats.orders,
        amount: stats.amount,
        stock: Number.isFinite(effectiveStock) ? effectiveStock : 0,
        status: product.status,
        clicks,
        uniqueClickVisitors,
        totalExposureUv,
        numericExposureClickRate,
        exposureClickRate,
        numericConversionRate,
        conversionRate,
      };
    });

    Array.from(salesByProduct.entries()).forEach(([productId, stats]) => {
      if (seenProductIds.has(productId)) return;
      const clicks = clicksByToken.get(productId) ?? 0;
      const uniqueClickVisitors =
        agg && visits.length === 0
          ? (uniqueClickCountByToken.get(productId) ?? 0)
          : (uniqueClickVisitorsByToken.get(productId)?.size ?? 0);
      const numericExposureClickRate =
        totalExposureUv > 0 ? Math.min(100, (uniqueClickVisitors / totalExposureUv) * 100) : -1;
      const numericConversionRate = clicks > 0 ? (stats.orders / clicks) * 100 : -1;
      rows.push({
        id: productId,
        slug: productId,
        name: stats.name,
        price: stats.orders > 0 ? Number((stats.amount / stats.orders).toFixed(2)) : 0,
        orders: stats.orders,
        amount: stats.amount,
        stock: 0,
        status: "active",
        clicks,
        uniqueClickVisitors,
        totalExposureUv,
        numericExposureClickRate,
        exposureClickRate: totalExposureUv > 0 ? `${numericExposureClickRate.toFixed(1)}%` : "—",
        numericConversionRate,
        conversionRate: clicks > 0 ? `${numericConversionRate.toFixed(1)}%` : "—",
      });
    });

    return [...rows].sort((a, b) => {
      const mul = productSortOrder === "asc" ? 1 : -1;
      if (productSortBy === "price") {
        return (a.price - b.price) * mul || (a.amount - b.amount) * mul || a.name.localeCompare(b.name, "zh-CN") * mul;
      }
      if (productSortBy === "orders") {
        return (a.orders - b.orders) * mul || (a.amount - b.amount) * mul || (a.stock - b.stock) * mul || a.name.localeCompare(b.name, "zh-CN") * mul;
      }
      if (productSortBy === "stock") {
        return (a.stock - b.stock) * mul || (a.amount - b.amount) * mul || a.name.localeCompare(b.name, "zh-CN") * mul;
      }
      if (productSortBy === "exposureClickRate") {
        return (a.numericExposureClickRate - b.numericExposureClickRate) * mul || (a.uniqueClickVisitors - b.uniqueClickVisitors) * mul || (a.amount - b.amount) * mul || a.name.localeCompare(b.name, "zh-CN") * mul;
      }
      if (productSortBy === "conversionRate") {
        return (a.numericConversionRate - b.numericConversionRate) * mul || (a.clicks - b.clicks) * mul || (a.orders - b.orders) * mul || a.name.localeCompare(b.name, "zh-CN") * mul;
      }
      return (a.amount - b.amount) * mul || (a.orders - b.orders) * mul || (a.clicks - b.clicks) * mul || (a.stock - b.stock) * mul || a.name.localeCompare(b.name, "zh-CN") * mul;
    });
  }, [data, fromKey, inDateFilterRange, periodStats?.uv, productSortBy, productSortOrder, toKey]);

  const totalProductPages = Math.max(1, Math.ceil(allSortedProductRows.length / productPageSize));
  const pagedProductRows = useMemo(() => {
    const start = (productPage - 1) * productPageSize;
    return allSortedProductRows.slice(start, start + productPageSize);
  }, [allSortedProductRows, productPage, productPageSize]);

  const financeStats = useMemo<FinanceCostSummary>(() => {
    if (authoritativeFinance && authoritativeFinance.fromKey === fromKey && authoritativeFinance.toKey === toKey) {
      return authoritativeFinance.summary;
    }
    if (!data) {
      return {
        revenue: 0,
        gmv: 0,
        recharge: 0,
        totalCost: 0,
        grossProfit: 0,
        grossMargin: "—",
        grossMarginNumber: 0,
        gatewayEligibleAmount: 0,
        balancePaidAmount: 0,
        gatewayFee: 0,
        referralCommission: 0,
        netProfit: 0,
        unconfiguredCostItemCount: 0,
        apiOrdersGmv: 0,
        apiOrdersCost: 0,
        productCostRows: [],
      };
    }

    const paidOrders = (data.rawSeries.orders ?? []).filter(
      (o) => isEffectivePaidOrder(o) && inDateFilterRange(o.created_at)
    );
    const costData = data.rawSeries.financeCostData;
    if (data.rawSeries.agg && paidOrders.length === 0) {
      const agg = data.rawSeries.agg;
      const rawItems =
        costData && Array.isArray(costData.orderItems)
          ? costData.orderItems.filter((item) => inDateFilterRange(item.created_at))
          : [];
      const balancePaidAmount = Number((periodStats?.balanceConsumeAmount ?? 0).toFixed(2));
      const fiatFlowsInRange = (agg.daily_fiat_flows ?? []).filter(
        (flow) => Boolean(flow.day && flow.day >= fromKey && flow.day <= toKey && safeNumber(flow.amount) > 0)
      );
      const syntheticPaidOrders = fiatFlowsInRange
        .filter((flow) => flow.source === "order")
        .map((flow, idx) => ({
          id: `agg-order-${flow.day}-${flow.method}-${idx}`,
          total_amount: safeNumber(flow.amount),
          refunded_amount: 0,
          status: "paid",
          payment_status: "paid",
          payment_method: flow.method,
          created_at: `${flow.day}T12:00:00+08:00`,
        }));
      const syntheticPaidRecharges = fiatFlowsInRange
        .filter((flow) => flow.source === "recharge")
        .map((flow, idx) => ({
          id: `agg-recharge-${flow.day}-${flow.method}-${idx}`,
          channel_code: flow.method,
          credited_amount: safeNumber(flow.amount),
          amount: safeNumber(flow.amount),
          created_at: `${flow.day}T12:00:00+08:00`,
        }));

      // Fallback to daily_orders.fiat_online_amount / daily_recharges.fiat_succeeded_amount if daily_fiat_flows is absent
      if (syntheticPaidOrders.length === 0) {
        for (const row of agg.daily_orders ?? []) {
          if (!row.day || row.day < fromKey || row.day > toKey) continue;
          const fiatAmt = safeNumber(row.fiat_online_amount);
          if (fiatAmt > 0) {
            syntheticPaidOrders.push({
              id: `agg-order-fallback-${row.day}`,
              total_amount: fiatAmt,
              refunded_amount: 0,
              status: "paid",
              payment_status: "paid",
              payment_method: "alipay",
              created_at: `${row.day}T12:00:00+08:00`,
            });
          }
        }
      }
      const fallbackFiatRecharge = (agg.daily_recharges ?? [])
        .filter((row) => Boolean(row.day && row.day >= fromKey && row.day <= toKey))
        .reduce((sum, row) => sum + safeNumber(row.fiat_succeeded_amount), 0);

      const baseSummary = computeFinanceCostSummary({
        gmv: rangeGmv,
        recharge: rangeRecharge,
        fiatRecharge: syntheticPaidRecharges.length > 0 ? undefined : fallbackFiatRecharge,
        paidRecharges: syntheticPaidRecharges.length > 0 ? syntheticPaidRecharges : undefined,
        paidOrders: syntheticPaidOrders,
        orderItems: rawItems,
        products: data.rawSeries.products ?? [],
        costData,
      });
      const revenue = Number((Math.max(0, rangeGmv - balancePaidAmount) + rangeRecharge).toFixed(2));
      return {
        ...baseSummary,
        balancePaidAmount,
        revenue,
      };
    }
    const paidOrderIdSet = new Set(paidOrders.map((o) => o.id));
    const rawItems =
      costData && Array.isArray(costData.orderItems)
        ? costData.orderItems.filter((item) => item.order_id && paidOrderIdSet.has(item.order_id))
        : (data.rawSeries.orderItems ?? []).filter((item) => item.order_id && paidOrderIdSet.has(item.order_id));

    const rangePaidRecharges = (data.rawSeries.recharges ?? []).filter(
      (r) => isRechargeSucceeded(r.status) && inDateFilterRange(r.created_at)
    );
    const rangeFiatRecharge = rangePaidRecharges
      .filter((r) => isFiatOnlineGatewayMethod(r.channel_code))
      .reduce((sum, r) => sum + safeNumber(r.credited_amount ?? r.amount ?? r.requested_amount), 0);

    return computeFinanceCostSummary({
      gmv: rangeGmv,
      recharge: rangeRecharge,
      fiatRecharge: rangeFiatRecharge,
      paidRecharges: rangePaidRecharges,
      paidOrders,
      orderItems: rawItems,
      products: data.rawSeries.products ?? [],
      costData,
    });
  }, [authoritativeFinance, data, fromKey, inDateFilterRange, periodStats?.balanceConsumeAmount, rangeGmv, rangeRecharge, toKey]);

  const financeFeeConfig =
    authoritativeFinance && authoritativeFinance.fromKey === fromKey && authoritativeFinance.toKey === toKey
      ? authoritativeFinance.feeConfig
      : null;
  const distributionStats = useMemo(() => {
    const dist = data?.rawSeries?.distribution ?? null;
    const approvedAgentsCount = Math.max(0, Number(dist?.approvedAgentsCount ?? 0) || 0);
    const orders = Array.isArray(dist?.orders) ? dist!.orders : [];

    const rangeDays = Math.max(1, Math.round((dateFilter.to.getTime() - dateFilter.from.getTime()) / 86_400_000) + 1);
    const prevTo = addDays(dateFilter.from, -1);
    const prevFrom = addDays(dateFilter.from, -rangeDays);
    const prevFromKey = formatBusinessDateKey(prevFrom);
    const prevToKey = formatBusinessDateKey(prevTo);

    let profit = 0;
    let amount = 0;
    let cost = 0;
    let orderCount = 0;
    let unconfiguredCostOrders = 0;
    let prevProfit = 0;
    let prevAmount = 0;
    let prevOrderCount = 0;
    const profitByDay = new Map<string, number>();

    for (const order of orders) {
      const key = dateKeyOf(order.paidAt ?? order.createdAt);
      if (!key) continue;
      const net = safeNumber(order.netAmount);
      const cst = safeNumber(order.costAmount);
      const prf = safeNumber(order.profitAmount);
      profitByDay.set(key, (profitByDay.get(key) ?? 0) + prf);

      if (key >= fromKey && key <= toKey) {
        profit += prf;
        amount += net;
        cost += cst;
        orderCount += 1;
        if (!order.hasConfiguredCost) unconfiguredCostOrders += 1;
      } else if (key >= prevFromKey && key <= prevToKey) {
        prevProfit += prf;
        prevAmount += net;
        prevOrderCount += 1;
      }
    }

    const trendSeries = trend.length >= 2 ? trend : (data?.trend7 ?? []);
    const trendPoints = trendSeries.map((point) => Number((profitByDay.get(point.date) ?? 0).toFixed(2)));

    return {
      profit: Number(profit.toFixed(2)),
      amount: Number(amount.toFixed(2)),
      cost: Number(cost.toFixed(2)),
      orderCount,
      approvedAgentsCount,
      unconfiguredCostOrders,
      prev: {
        profit: Number(prevProfit.toFixed(2)),
        amount: Number(prevAmount.toFixed(2)),
        orderCount: prevOrderCount,
      },
      trend: trendPoints,
    };
  }, [data?.rawSeries?.distribution, data?.trend7, dateFilter.from, dateFilter.to, dateKeyOf, fromKey, toKey, trend]);

  const trafficMeta = useMemo(() => {
    const traffic = data?.rawSeries.traffic;
    if (!traffic) {
      return {
        available: false,
        unavailableReason: null as string | null,
        retentionDays: 14,
      };
    }
    return {
      available: traffic.available,
      unavailableReason: traffic.unavailableReason,
      retentionDays: traffic.retentionDays || 14,
    };
  }, [data?.rawSeries.traffic]);

  const rechartPoints = useMemo(() => {
    if (!data) return [];
    const sameDay = fromKey === toKey;
    const traffic = data.rawSeries.traffic;
    const trafficDailyByDay = new Map(
      traffic?.available ? traffic.daily.map((row) => [row.day, row]) : [],
    );
    const trafficHourlyToday = new Map(
      traffic?.available ? traffic.hourlyToday.map((row) => [Number(row.hour), row]) : [],
    );
    const trafficHourlyYesterday = new Map(
      traffic?.available ? traffic.hourlyYesterday.map((row) => [Number(row.hour), row]) : [],
    );
    const trafficForHour = (dayKey: string, hour: number) => {
      if (!traffic?.available) {
        return {
          distributionRequests: null,
          crawlerRequests: null,
          distributionDetail: null,
          crawlerDetail: null,
        };
      }
      const bucket =
        dayKey === traffic.todayKey
          ? trafficHourlyToday.get(hour)
          : dayKey === traffic.yesterdayKey
            ? trafficHourlyYesterday.get(hour)
            : undefined;
      if (!bucket) {
        return {
          distributionRequests: null,
          crawlerRequests: null,
          distributionDetail: null,
          crawlerDetail: null,
        };
      }
      return {
        distributionRequests: bucket.distribution.total,
        crawlerRequests: bucket.crawler.total,
        distributionDetail: bucket.distribution,
        crawlerDetail: bucket.crawler,
      };
    };
    const trafficForDay = (dayKey: string) => {
      if (!traffic?.available) {
        return {
          distributionRequests: null,
          crawlerRequests: null,
          distributionDetail: null,
          crawlerDetail: null,
        };
      }
      const bucket = trafficDailyByDay.get(dayKey);
      if (!bucket) {
        return {
          distributionRequests: null,
          crawlerRequests: null,
          distributionDetail: null,
          crawlerDetail: null,
        };
      }
      return {
        distributionRequests: bucket.distribution.total,
        crawlerRequests: bucket.crawler.total,
        distributionDetail: bucket.distribution,
        crawlerDetail: bucket.crawler,
      };
    };

    const distOrders = Array.isArray(data.rawSeries.distribution?.orders)
      ? data.rawSeries.distribution!.orders
      : [];
    const distByDay = new Map<string, { orders: number; amount: number }>();
    const distByHour = Array.from({ length: 24 }, () => ({ orders: 0, amount: 0 }));

    const hourOfIso = (iso?: string | null) => {
      if (!iso || !inDateFilterRange(iso)) return -1;
      const dt = new Date(iso);
      if (Number.isNaN(dt.getTime())) return -1;
      const hourStr = new Intl.DateTimeFormat("en-US", {
        timeZone: BUSINESS_TIME_ZONE,
        hour: "2-digit",
        hour12: false,
      }).format(dt);
      const h = Number(hourStr) % 24;
      return Number.isFinite(h) ? h : -1;
    };

    for (const order of distOrders) {
      const ts = order.paidAt ?? order.createdAt;
      const dKey = dateKeyOf(ts);
      const net = safeNumber(order.netAmount);
      if (dKey) {
        const cur = distByDay.get(dKey) ?? { orders: 0, amount: 0 };
        cur.orders += 1;
        cur.amount += net;
        distByDay.set(dKey, cur);
      }
      if (sameDay) {
        const h = hourOfIso(ts);
        if (h >= 0) {
          distByHour[h].orders += 1;
          distByHour[h].amount += net;
        }
      }
    }

    if (data.rawSeries.agg && (data.rawSeries.orders?.length ?? 0) === 0) {
      const agg = data.rawSeries.agg;
      if (sameDay) {
        const todayBizKey = formatBusinessDateKey(startOfToday());
        const yesterdayBizKey = formatBusinessDateKey(addDays(startOfToday(), -1));
        const hourlyRows =
          fromKey === todayBizKey
            ? agg.hourly_today
            : fromKey === yesterdayBizKey
              ? agg.hourly_yesterday
              : null;
        if (Array.isArray(hourlyRows) && hourlyRows.length > 0) {
          const byHour = new Map(hourlyRows.map((row) => [Number(row.hour), row]));
          return Array.from({ length: 24 }, (_, hour) => {
            const h = byHour.get(hour);
            const uv = safeNumber(h?.uv);
            const buyers = safeNumber(h?.buyers_count);
            return {
              date: `${fromKey} ${String(hour).padStart(2, "0")}:00`,
              label: `${String(hour).padStart(2, "0")}:00`,
              payAmount: Number(safeNumber(h?.pay_amount).toFixed(2)),
              rechargeAmount: Number(safeNumber(h?.recharge_amount).toFixed(2)),
              orderCount: safeNumber(h?.order_count),
              paidOrderCount: safeNumber(h?.paid_count),
              views: safeNumber(h?.pv),
              visitors: uv,
              newUsers: safeNumber(h?.new_users),
              conversionRate: uv > 0 ? Number(((buyers / uv) * 100).toFixed(1)) : 0,
              distributionOrders: distByHour[hour].orders,
              distributionAmount: Number(distByHour[hour].amount.toFixed(2)),
              ...trafficForHour(fromKey, hour),
            };
          });
        }
      }
      const ordersByDay = new Map((agg.daily_orders ?? []).map((row) => [row.day, row]));
      const rechargesByDay = new Map((agg.daily_recharges ?? []).map((row) => [row.day, row]));
      const visitsByDay = new Map((agg.daily_visits ?? []).map((row) => [row.day, row]));
      const usersByDay = new Map((agg.daily_users ?? []).map((row) => [row.day, row]));
      const points: Array<{
        date: string;
        label: string;
        payAmount: number;
        rechargeAmount: number;
        orderCount: number;
        paidOrderCount: number;
        views: number;
        visitors: number;
        newUsers: number;
        conversionRate: number;
        distributionOrders: number;
        distributionAmount: number;
        distributionRequests: number | null;
        crawlerRequests: number | null;
        distributionDetail: ReturnType<typeof trafficForDay>["distributionDetail"];
        crawlerDetail: ReturnType<typeof trafficForDay>["crawlerDetail"];
      }> = [];
      for (let d = new Date(dateFilter.from); d <= dateFilter.to; d = addDays(d, 1)) {
        const key = formatBusinessDateKey(d);
        const o = ordersByDay.get(key);
        const r = rechargesByDay.get(key);
        const v = visitsByDay.get(key);
        const u = usersByDay.get(key);
        const uv = safeNumber(v?.uv);
        const buyers = safeNumber(o?.buyers_count);
        const dStat = distByDay.get(key);
        points.push({
          date: key,
          label: key.slice(5),
          payAmount: Number(safeNumber(o?.pay_amount).toFixed(2)),
          rechargeAmount: Number(safeNumber(r?.succeeded_amount).toFixed(2)),
          orderCount: safeNumber(o?.order_count),
          paidOrderCount: safeNumber(o?.paid_count),
          views: safeNumber(v?.pv),
          visitors: uv,
          newUsers: safeNumber(u?.new_users),
          conversionRate: uv > 0 ? Number(((buyers / uv) * 100).toFixed(1)) : 0,
          distributionOrders: dStat?.orders ?? 0,
          distributionAmount: Number((dStat?.amount ?? 0).toFixed(2)),
          ...trafficForDay(key),
        });
      }
      return points;
    }

    if (sameDay) {
      const hourBuckets = Array.from({ length: 24 }, (_, hour) => ({
        date: `${fromKey} ${String(hour).padStart(2, "0")}:00`,
        label: `${String(hour).padStart(2, "0")}:00`,
        payAmount: 0,
        rechargeAmount: 0,
        orderCount: 0,
        paidOrderCount: 0,
        views: 0,
        visitors: 0,
        newUsers: 0,
        conversionRate: 0,
        distributionOrders: distByHour[hour].orders,
        distributionAmount: distByHour[hour].amount,
        ...trafficForHour(fromKey, hour),
        _uvSet: new Set<string>(),
        _buyerSet: new Set<string>(),
      }));
      const hourOf = (iso?: string | null) => {
        if (!iso || !inDateFilterRange(iso)) return -1;
        const dt = new Date(iso);
        if (Number.isNaN(dt.getTime())) return -1;
        const hourStr = new Intl.DateTimeFormat("en-US", {
          timeZone: BUSINESS_TIME_ZONE,
          hour: "2-digit",
          hour12: false,
        }).format(dt);
        const h = Number(hourStr) % 24;
        return Number.isFinite(h) ? h : -1;
      };
      for (const order of data.rawSeries.orders ?? []) {
        const h = hourOf(order.created_at);
        if (h >= 0) hourBuckets[h].orderCount += 1;
        if (isEffectivePaidOrder(order)) {
          const ph = hourOf(order.paid_at ?? order.created_at);
          if (ph >= 0) {
            hourBuckets[ph].paidOrderCount += 1;
            hourBuckets[ph].payAmount += getEffectiveOrderNetAmount(order);
            if (order.customer_email) hourBuckets[ph]._buyerSet.add(order.customer_email);
          }
        }
      }
      for (const row of data.rawSeries.recharges ?? []) {
        if (isRechargeSucceeded(row.status)) {
          const rh = hourOf(row.paid_at ?? row.created_at);
          if (rh >= 0) hourBuckets[rh].rechargeAmount += safeNumber(row.credited_amount ?? row.amount ?? row.requested_amount);
        }
      }
      for (const visit of data.rawSeries.visits ?? []) {
        const vh = hourOf(visit.visit_date);
        if (vh >= 0) {
          hourBuckets[vh].views += 1;
          if (visit.visitor_key) hourBuckets[vh]._uvSet.add(visit.visitor_key);
        }
      }
      for (const user of data.rawSeries.users ?? []) {
        const uh = hourOf(user.created_at);
        if (uh >= 0) hourBuckets[uh].newUsers += 1;
      }
      return hourBuckets.map(({ _uvSet, _buyerSet, ...rest }) => {
        const uv = _uvSet.size;
        return {
          ...rest,
          payAmount: Number(rest.payAmount.toFixed(2)),
          rechargeAmount: Number(rest.rechargeAmount.toFixed(2)),
          distributionAmount: Number(rest.distributionAmount.toFixed(2)),
          visitors: uv,
          conversionRate: uv > 0 ? Number(((_buyerSet.size / uv) * 100).toFixed(1)) : 0,
        };
      });
    }

    const dayBuckets = new Map<string, {
      date: string;
      label: string;
      payAmount: number;
      rechargeAmount: number;
      orderCount: number;
      paidOrderCount: number;
      views: number;
      visitors: number;
      newUsers: number;
      conversionRate: number;
      distributionOrders: number;
      distributionAmount: number;
      distributionRequests: number | null;
      crawlerRequests: number | null;
      distributionDetail: ReturnType<typeof trafficForDay>["distributionDetail"];
      crawlerDetail: ReturnType<typeof trafficForDay>["crawlerDetail"];
      _uvSet: Set<string>;
      _buyerSet: Set<string>;
    }>();
    for (let d = new Date(dateFilter.from); d <= dateFilter.to; d = addDays(d, 1)) {
      const key = formatBusinessDateKey(d);
      const dStat = distByDay.get(key);
      dayBuckets.set(key, {
        date: key,
        label: key.slice(5),
        payAmount: 0,
        rechargeAmount: 0,
        orderCount: 0,
        paidOrderCount: 0,
        views: 0,
        visitors: 0,
        newUsers: 0,
        conversionRate: 0,
        distributionOrders: dStat?.orders ?? 0,
        distributionAmount: dStat?.amount ?? 0,
        ...trafficForDay(key),
        _uvSet: new Set<string>(),
        _buyerSet: new Set<string>(),
      });
    }
    for (const order of data.rawSeries.orders ?? []) {
      const key = dateKeyOf(order.created_at);
      const bucket = dayBuckets.get(key);
      if (bucket) bucket.orderCount += 1;
      if (isEffectivePaidOrder(order)) {
        const payKey = dateKeyOf(order.paid_at ?? order.created_at);
        const payBucket = dayBuckets.get(payKey);
        if (payBucket) {
          payBucket.paidOrderCount += 1;
          payBucket.payAmount += getEffectiveOrderNetAmount(order);
          if (order.customer_email) payBucket._buyerSet.add(order.customer_email);
        }
      }
    }
    for (const row of data.rawSeries.recharges ?? []) {
      if (isRechargeSucceeded(row.status)) {
        const key = dateKeyOf(row.paid_at ?? row.created_at);
        const bucket = dayBuckets.get(key);
        if (bucket) bucket.rechargeAmount += safeNumber(row.credited_amount ?? row.amount ?? row.requested_amount);
      }
    }
    for (const visit of data.rawSeries.visits ?? []) {
      const key = dateKeyOf(visit.visit_date);
      const bucket = dayBuckets.get(key);
      if (bucket) {
        bucket.views += 1;
        if (visit.visitor_key) bucket._uvSet.add(visit.visitor_key);
      }
    }
    for (const user of data.rawSeries.users ?? []) {
      const key = dateKeyOf(user.created_at);
      const bucket = dayBuckets.get(key);
      if (bucket) bucket.newUsers += 1;
    }
    return Array.from(dayBuckets.values()).map(({ _uvSet, _buyerSet, ...rest }) => {
      const uv = _uvSet.size;
      return {
        ...rest,
        payAmount: Number(rest.payAmount.toFixed(2)),
        rechargeAmount: Number(rest.rechargeAmount.toFixed(2)),
        distributionAmount: Number(rest.distributionAmount.toFixed(2)),
        visitors: uv,
        conversionRate: uv > 0 ? Number(((_buyerSet.size / uv) * 100).toFixed(1)) : 0,
      };
    });
  }, [data, dateFilter.from, dateFilter.to, dateKeyOf, fromKey, inDateFilterRange, toKey]);


  const refreshFinance = useCallback(() => {
    setFinanceRefreshSeq((n) => n + 1);
  }, []);

  return {
    data,
    loading,
    error,
    trendRange,
    setTrendRange,
    dateFilter,
    detailProduct,
    setDetailProduct,
    lastRefreshedAt,
    productSortBy,
    setProductSortBy,
    productSortOrder,
    setProductSortOrder,
    productPage,
    setProductPage,
    productPageSize,
    setProductPageSize,
    ticketCounts,
    fastSummary,
    loadDashboard,
    handleDateFilterChange,
    trend,
    periodLabel,
    todayPayMetric,
    todayRechargeMetric,
    todayOrderMetric,
    todaySuccessRateMetric,
    todayUvMetric,
    todayPvMetric,
    todayNewUserMetric,
    periodStats,
    activeOrderValue,
    activePaidOrderValue,
    todayPaidOrderTrend,
    activePayingUsersValue,
    activeVisitorConversionValue,
    activeSuccessRateValue,
    activeUvValue,
    activePvValue,
    activeNewUserValue,
    avgOrderValue,
    rangeGmv,
    rangeRecharge,
    rangeOrders,
    filteredChannels,
    allSortedProductRows,
    totalProductPages,
    pagedProductRows,
    financeStats,
    financeFeeConfig,
    financeLoading,
    refreshFinance,
    distributionStats,
    rechartPoints,
    trafficMeta,
  };
}

export type AdminDashboardState = ReturnType<typeof useAdminDashboard>;
