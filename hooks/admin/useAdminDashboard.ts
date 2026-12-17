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
} from "@/lib/admin/finance-cost";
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
import { retainLastSuccess } from "@/lib/admin/dashboard-health";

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

  useEffect(() => {
    clearLegacyLocalTickets();
    let cancelled = false;
    const syncTickets = async (force = false) => {
      try {
        const counts = await fetchAdminTicketSummary({ force });
        if (!cancelled && counts) {
          setTicketCounts(counts);
        }
      } catch {}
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

  const loadDashboard = useCallback(async (sinceDate?: Date, quiet = false) => {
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
    void loadFastSummary(!quiet && Boolean(lastRefreshTimeRef.current));

    try {
      const nextData = await loadDashboardData(sinceDate, { forceRefresh: !quiet && Boolean(lastRefreshTimeRef.current) });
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
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastRefreshTimeRef.current < 20_000) return;
      void loadDashboard(dateFilter.from, true);
    };
    // Egress guard: background auto-refresh every 5 minutes (manual refresh / tab focus still refresh sooner).
    const timer = window.setInterval(refresh, 300_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [dateFilter.from, lastRefreshTimeRef, loadDashboard]);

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
    const totalInvitedUsers = data.rawSeries.referrals ? data.rawSeries.referrals.length : null;
    const totalUsers = data.rawSeries.users ? data.rawSeries.users.length : null;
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
  }, [data, dateFilter.from, dateFilter.preset, dateFilter.to, dateKeyOf, fastSummary, inDateFilterRange]);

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
  }, [data, inDateFilterRange]);

  const allSortedProductRows = useMemo(() => {
    if (!data?.rawSeries.products) return [];
    const items = (data.rawSeries.orderItems ?? []).filter((item) => inDateFilterRange(item.created_at));
    const visits = (data.rawSeries.visits ?? []).filter((v) => inDateFilterRange(v.visit_date));
    const salesByProduct = new Map<string, { orders: number; amount: number; name: string }>();
    for (const item of items) {
      const key = item.product_id ?? item.product_name ?? "";
      if (!key) continue;
      const cur = salesByProduct.get(key) ?? { orders: 0, amount: 0, name: item.product_name ?? "未知商品" };
      cur.orders += safeNumber(item.quantity);
      cur.amount += safeNumber(item.line_total);
      salesByProduct.set(key, cur);
    }
    const clicksByToken = new Map<string, number>();
    const uniqueClickVisitorsByToken = new Map<string, Set<string>>();
    const allExposureVisitors = new Set<string>();
    const addUniqueClick = (token: string, visitorKey: string) => {
      let set = uniqueClickVisitorsByToken.get(token);
      if (!set) {
        set = new Set<string>();
        uniqueClickVisitorsByToken.set(token, set);
      }
      set.add(visitorKey);
    };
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
    const totalExposureUv = allExposureVisitors.size;
    const seenProductIds = new Set<string>();
    const rows = data.rawSeries.products.map((product) => {
      seenProductIds.add(product.id);
      const stats = salesByProduct.get(product.id) ?? { orders: 0, amount: 0, name: product.name };
      const clicks =
        (product.slug ? (clicksByToken.get(product.slug) ?? 0) : 0) +
        (product.id !== product.slug ? (clicksByToken.get(product.id) ?? 0) : 0);
      const uniqueClickSet = new Set<string>();
      if (product.slug) {
        uniqueClickVisitorsByToken.get(product.slug)?.forEach((vk) => uniqueClickSet.add(vk));
      }
      if (product.id && product.id !== product.slug) {
        uniqueClickVisitorsByToken.get(product.id)?.forEach((vk) => uniqueClickSet.add(vk));
      }
      const uniqueClickVisitors = uniqueClickSet.size;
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
      const uniqueClickVisitors = uniqueClickVisitorsByToken.get(productId)?.size ?? 0;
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
  }, [data, inDateFilterRange, productSortBy, productSortOrder]);

  const totalProductPages = Math.max(1, Math.ceil(allSortedProductRows.length / productPageSize));
  const pagedProductRows = useMemo(() => {
    const start = (productPage - 1) * productPageSize;
    return allSortedProductRows.slice(start, start + productPageSize);
  }, [allSortedProductRows, productPage, productPageSize]);

  const financeStats = useMemo<FinanceCostSummary>(() => {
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
    const paidOrderIdSet = new Set(paidOrders.map((o) => o.id));
    const costData = data.rawSeries.financeCostData;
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
  }, [data, inDateFilterRange, rangeGmv, rangeRecharge]);
  const rechartPoints = useMemo(() => {
    if (!data) return [];
    const sameDay = fromKey === toKey;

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
        distributionOrders: 0,
        distributionAmount: 0,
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
      _uvSet: Set<string>;
      _buyerSet: Set<string>;
    }>();
    for (let d = new Date(dateFilter.from); d <= dateFilter.to; d = addDays(d, 1)) {
      const key = formatBusinessDateKey(d);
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
        distributionOrders: 0,
        distributionAmount: 0,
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
    rechartPoints,
  };
}

export type AdminDashboardState = ReturnType<typeof useAdminDashboard>;
