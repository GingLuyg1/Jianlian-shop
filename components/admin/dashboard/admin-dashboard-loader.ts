import {
  countDistinctDeliveryAttentionOrders,
  isAutoDeliveryFailed,
  isInventoryShortageDelivery,
  isManualPendingDelivery,
} from "@/lib/orders/delivery-attention";
import {
  countLatestReconciliationExceptions,
  isDashboardPaymentCallbackException,
  isDashboardPaymentReconciliationException,
  normalizeDashboardPaymentCallback,
  normalizeDashboardPaymentChannel,
  normalizeDashboardPaymentReconciliation,
} from "@/lib/admin/dashboard-payment-schema.mjs";
import { listProducts, type AdminProduct } from "@/lib/supabase/admin-catalog";
import { requiresRechargeAdminAttention } from "@/lib/recharges/admin-attention";
import type { FinanceCostDataPayload } from "@/lib/admin/finance-cost";
import type { RawOrderItemForDetail } from "@/components/admin/dashboard/AdminProductDetailDialog";
import {
  addDays,
  BUSINESS_TIME_ZONE,
  CHANNELS,
  countRows,
  FAILED,
  formatBusinessDateKey,
  formatMoney,
  formatNumber,
  formatPercent,
  INITIALIZING,
  getEffectiveOrderNetAmount,
  isEffectivePaidOrder,
  isMissingTable,
  isRechargeSucceeded,
  makeTrend,
  NOT_CONNECTED,
  READ_FAILED,
  safeNumber,
  startOfToday,
  sumRows,
  type ChannelStat,
  type DashboardData,
  type DashboardOrder,
  type DashboardRecharge,
  type MetricCard,
  type MetricValue,
  type ProductRank,
  type SystemStatus,
  type TodoItem,
  type TrendMetricCard,
} from "@/components/admin/dashboard/admin-dashboard-types";

let cachedDashboardReadiness: any = null;
let cachedDashboardReadinessAt = 0;
const READINESS_CLIENT_CACHE_MS = 120_000;

export async function loadDashboardData(sinceDate?: Date, options?: { skipReadiness?: boolean }): Promise<DashboardData> {
  const today = startOfToday();
  const yesterday = addDays(today, -1);
  const thirtyDaysAgo = addDays(today, -29);
  const queryStart = sinceDate && sinceDate < thirtyDaysAgo ? sinceDate : thirtyDaysAgo;
  const weekAgo = addDays(today, -6);

  const shouldFetchReadiness =
    !options?.skipReadiness &&
    (!cachedDashboardReadiness || Date.now() - cachedDashboardReadinessAt > READINESS_CLIENT_CACHE_MS);

  const [
    seriesResult,
    productsResult,
    readinessResult,
    lowStockResult,
    financeCostResult,
    recentOrdersResult,
  ] = await Promise.allSettled([
    fetch(`/api/admin/dashboard/series?since=${encodeURIComponent(queryStart.toISOString())}`, { cache: "no-store" }).then(
      async (response) => {
        if (!response.ok) throw new Error("DASHBOARD_SERIES_UNAVAILABLE");
        return (await response.json()) as {
          orders: { data: DashboardOrder[] | null; error: unknown };
          recharges: { data: DashboardRecharge[] | null; error: unknown };
          users: { data: Array<{ id: string; role?: string | null; created_at?: string | null }> | null; error: unknown };
          sessions: { data: Array<Record<string, unknown>> | null; error: unknown };
          channels: { data: Array<Record<string, unknown>> | null; error: unknown };
          callbacks: { data: Array<Record<string, unknown>> | null; error: unknown };
          reconciliations: { data: Array<Record<string, unknown>> | null; error: unknown };
          deliveries: { data: Array<Record<string, unknown>> | null; error: unknown };
          visits: { data: Array<{ visit_date: string; visitor_key?: string | null; page_path?: string | null }> | null; error: unknown };
          bookmarks?: { data: Array<{ visit_date: string; visitor_key?: string | null }> | null; error: unknown };
          orderItems: { data: Array<Record<string, unknown>> | null; error: unknown };
          recentRecharges: { data: DashboardRecharge[] | null; error: unknown };
          truncated?: boolean;
        };
      }
    ),
    listProducts({ page: 1, pageSize: 500, sortBy: "updated_at", lite: true }),
    shouldFetchReadiness
      ? fetch("/api/admin/payments/readiness", { cache: "no-store" }).then(async (response) => {
          if (!response.ok) throw new Error("readiness unavailable");
          const data = await response.json();
          cachedDashboardReadiness = data;
          cachedDashboardReadinessAt = Date.now();
          return data;
        })
      : Promise.resolve(cachedDashboardReadiness),
    listProducts({ page: 1, pageSize: 1, stockLevel: "low", sortBy: "updated_at" }),
    fetch(`/api/admin/finance/cost-data?since=${encodeURIComponent(queryStart.toISOString())}`, { cache: "no-store" }).then(
      async (response) => {
        if (!response.ok) throw new Error("finance cost unavailable");
        return (await response.json()) as FinanceCostDataPayload;
      }
    ),
    fetch("/api/admin/orders?page=1&pageSize=7&sortBy=created_at&sortDirection=desc", { cache: "no-store" }).then(
      async (response) => {
        if (!response.ok) throw new Error("RECENT_ORDERS_UNAVAILABLE");
        return (await response.json()) as { orders?: Array<DashboardOrder & { items?: Array<{ product_name?: string }> }> };
      }
    ),
  ]);

  const series = seriesResult.status === "fulfilled" ? seriesResult.value : null;
  const ordersResult = series ? { status: "fulfilled" as const, value: series.orders } : { status: "rejected" as const, reason: new Error("series failed") };
  const rechargesResult = series ? { status: "fulfilled" as const, value: series.recharges } : { status: "rejected" as const, reason: new Error("series failed") };
  const usersResult = series ? { status: "fulfilled" as const, value: series.users } : { status: "rejected" as const, reason: new Error("series failed") };
  const paymentSessionsResult = series ? { status: "fulfilled" as const, value: series.sessions } : { status: "rejected" as const, reason: new Error("series failed") };
  const channelsResult = series ? { status: "fulfilled" as const, value: series.channels } : { status: "rejected" as const, reason: new Error("series failed") };
  const callbackResult = series ? { status: "fulfilled" as const, value: series.callbacks } : { status: "rejected" as const, reason: new Error("series failed") };
  const reconciliationResult = series ? { status: "fulfilled" as const, value: series.reconciliations } : { status: "rejected" as const, reason: new Error("series failed") };
  const deliveriesResult = series ? { status: "fulfilled" as const, value: series.deliveries } : { status: "rejected" as const, reason: new Error("series failed") };
  const visitsResult = series ? { status: "fulfilled" as const, value: series.visits } : { status: "rejected" as const, reason: new Error("series failed") };
  const bookmarksResult = series?.bookmarks ? { status: "fulfilled" as const, value: series.bookmarks } : { status: "rejected" as const, reason: new Error("series failed") };
  const orderItemsResult = series ? { status: "fulfilled" as const, value: series.orderItems } : { status: "rejected" as const, reason: new Error("series failed") };
  const recentRechargesResult = series ? { status: "fulfilled" as const, value: series.recentRecharges } : { status: "rejected" as const, reason: new Error("series failed") };

  const orders = ordersResult.status === "fulfilled" && !ordersResult.value.error
    ? ((ordersResult.value.data ?? []) as DashboardOrder[])
    : null;
  const recharges = rechargesResult.status === "fulfilled" && !rechargesResult.value.error
    ? ((rechargesResult.value.data ?? []) as DashboardRecharge[])
    : null;
  const products = productsResult.status === "fulfilled" ? productsResult.value.products : null;
  const productsTotalCount = productsResult.status === "fulfilled" ? productsResult.value.count : null;
  const lowStockCount = lowStockResult.status === "fulfilled" ? lowStockResult.value.count : null;
  const users = usersResult.status === "fulfilled" && !usersResult.value.error
    ? ((usersResult.value.data ?? []) as Array<{ id: string; role?: string | null; created_at?: string | null }>)
    : null;
  const sessions = paymentSessionsResult.status === "fulfilled" && !paymentSessionsResult.value.error
    ? ((paymentSessionsResult.value.data ?? []) as Array<Record<string, unknown>>)
    : null;
  const channels = channelsResult.status === "fulfilled" && !channelsResult.value.error
    ? ((channelsResult.value.data ?? []) as unknown as Array<Record<string, unknown>>).map(normalizeDashboardPaymentChannel)
    : null;
  const callbacks = callbackResult.status === "fulfilled" && !callbackResult.value.error
    ? ((callbackResult.value.data ?? []) as unknown as Array<Record<string, unknown>>).map(normalizeDashboardPaymentCallback)
    : null;
  const rawReconciliations = reconciliationResult.status === "fulfilled" && !reconciliationResult.value.error
    ? ((reconciliationResult.value.data ?? []) as Array<Record<string, unknown>>)
    : null;
  const reconciliations = rawReconciliations
    ? rawReconciliations.map(normalizeDashboardPaymentReconciliation)
    : null;
  const deliveries = deliveriesResult.status === "fulfilled" && !deliveriesResult.value.error
    ? ((deliveriesResult.value.data ?? []) as Array<Record<string, unknown>>)
    : null;
  const visits = visitsResult.status === "fulfilled" && !visitsResult.value.error
    ? ((visitsResult.value.data ?? []) as Array<{ visit_date: string; visitor_key?: string | null; page_path?: string | null }>)
    : null;
  const visitsMissing =
    visitsResult.status === "fulfilled" &&
    Boolean(visitsResult.value.error) &&
    isMissingTable(visitsResult.value.error);
  const visitsFailed =
    visitsResult.status === "rejected" ||
    (visitsResult.status === "fulfilled" && Boolean(visitsResult.value.error) && !visitsMissing);
  const readiness = readinessResult.status === "fulfilled" ? readinessResult.value : null;
  const financeCostData = financeCostResult.status === "fulfilled" ? financeCostResult.value : null;

  const todayOrders = orders ? orders.filter((order) => new Date(order.created_at) >= today) : null;
  const yesterdayOrders = orders ? orders.filter((order) => new Date(order.created_at) >= yesterday && new Date(order.created_at) < today) : null;
  const todayRecharges = recharges ? recharges.filter((row) => new Date(row.created_at) >= today) : null;
  const yesterdayRecharges = recharges ? recharges.filter((row) => new Date(row.created_at) >= yesterday && new Date(row.created_at) < today) : null;
  const todayUsers = users ? users.filter((row) => row.created_at && new Date(row.created_at) >= today) : null;
  const yesterdayUsers = users ? users.filter((row) => row.created_at && new Date(row.created_at) >= yesterday && new Date(row.created_at) < today) : null;
  const weekUsers = users ? users.filter((row) => row.created_at && new Date(row.created_at) >= weekAgo) : null;

  const todayPayAmount = sumRows(todayOrders, isEffectivePaidOrder, (order) => getEffectiveOrderNetAmount(order));
  const yesterdayPayAmount = sumRows(yesterdayOrders, isEffectivePaidOrder, (order) => getEffectiveOrderNetAmount(order));
  const todayRechargeAmount = sumRows(todayRecharges, (row) => isRechargeSucceeded(row.status), (row) => safeNumber(row.credited_amount ?? row.amount ?? row.requested_amount));
  const yesterdayRechargeAmount = sumRows(yesterdayRecharges, (row) => isRechargeSucceeded(row.status), (row) => safeNumber(row.credited_amount ?? row.amount ?? row.requested_amount));
  const todayPaidOrders = countRows(todayOrders, isEffectivePaidOrder);
  const yesterdayPaidOrders = countRows(yesterdayOrders, isEffectivePaidOrder);

  const todayVisitKey = formatBusinessDateKey(today);
  const yesterdayVisitKey = formatBusinessDateKey(yesterday);
  const todayVisits = visits ? visits.filter((visit) => formatBusinessDateKey(visit.visit_date) === todayVisitKey) : null;
  const yesterdayVisits = visits ? visits.filter((visit) => formatBusinessDateKey(visit.visit_date) === yesterdayVisitKey) : null;
  const weekVisits = visits ? visits.filter((visit) => new Date(visit.visit_date) >= weekAgo) : null;
  const monthVisits = visits;
  const todayVisitorSet = todayVisits ? new Set(todayVisits.map((visit) => visit.visitor_key).filter(Boolean)) : null;
  const yesterdayVisitorSet = yesterdayVisits ? new Set(yesterdayVisits.map((visit) => visit.visitor_key).filter(Boolean)) : null;
  const weekVisitorSet = weekVisits ? new Set(weekVisits.map((visit) => visit.visitor_key).filter(Boolean)) : null;
  const monthVisitorSet = monthVisits ? new Set(monthVisits.map((visit) => visit.visitor_key).filter(Boolean)) : null;
  const visitorMetric = (value: number | null | undefined): MetricValue => {
    if (visitsMissing) return INITIALIZING;
    if (visitsFailed) return READ_FAILED;
    return value ?? 0;
  };

  const channelStats = CHANNELS.map((channel) => {
    const config = channels?.find((row) => row.code === channel.code);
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
      failed: paymentSessionsResult.status === "rejected" || (paymentSessionsResult.status === "fulfilled" && Boolean(paymentSessionsResult.value.error)),
    };
  });

  const paidOrderIds = new Set((orders ?? []).filter(isEffectivePaidOrder).map((order) => order.id));
  const orderItemRowsResult =
    orderItemsResult.status === "fulfilled"
      ? orderItemsResult.value
      : { data: null, error: new Error("order_items failed") };
  const orderProductNameMap = new Map<string, string>();
  if (!orderItemRowsResult.error) {
    ((orderItemRowsResult.data ?? []) as any[]).forEach((item) => {
      if (item.order_id && item.product_name && !orderProductNameMap.has(item.order_id)) {
        orderProductNameMap.set(item.order_id, item.product_name);
      }
    });
  }
  const decoratedOrders: DashboardOrder[] = (orders ?? []).map((o) => ({
    ...o,
    product_name: orderProductNameMap.get(o.id) ?? "数字商品",
  }));
  const orderItems = orderItemRowsResult.error
    ? null
    : ((orderItemRowsResult.data ?? []) as RawOrderItemForDetail[])
        .filter((item) => item.order_id && paidOrderIds.has(item.order_id));
  const rankMap = new Map<string, ProductRank>();
  if (orderItems && products) {
    const productById = new Map(products.map((row) => [row.id, row]));
    orderItems.forEach((item) => {
      const id = item.product_id ?? item.product_name ?? "";
      if (!id) return;
      const product = item.product_id ? productById.get(item.product_id) : undefined;
      const previous = rankMap.get(id) ?? {
        id,
        name: product?.name ?? item.product_name ?? "未知商品",
        sales: 0,
        amount: 0,
        stock: product?.stock ?? 0,
        status: product?.status ?? "—",
        updated_at: product?.updated_at ?? null,
      };
      previous.sales += safeNumber(item.quantity);
      previous.amount += safeNumber(item.line_total);
      rankMap.set(id, previous);
    });
  }
  const ranks = Array.from(rankMap.values());

  const resolvedRecentOrders: DashboardOrder[] =
    recentOrdersResult.status === "fulfilled" && Array.isArray(recentOrdersResult.value?.orders)
      ? recentOrdersResult.value.orders.slice(0, 7).map((order: any) => {
          const items = order.order_items || order.items;
          const resolvedName =
            Array.isArray(items) && items.length > 0
              ? items.map((i: any) => i.product_name).filter(Boolean).join("、")
              : order.product_name || "数字商品";
          return { ...order, product_name: resolvedName };
        })
      : decoratedOrders.slice(0, 7);

  const resolvedRecentRecharges: DashboardRecharge[] =
    recentRechargesResult.status === "fulfilled" && !recentRechargesResult.value.error
      ? ((recentRechargesResult.value.data ?? []) as DashboardRecharge[])
      : recharges?.slice(0, 7) ?? [];

  const callbackReady = Boolean(
    readiness?.codeChecks?.unifiedCallbackRoute ?? readiness?.checks?.callbackRoute?.ok
  );
  const rechargeRpcReady = Boolean(
    readiness?.coreDatabase?.checks?.completeRechargeRpc ?? readiness?.checks?.rechargeRpc?.ok
  );
  const orderPaymentReady = Boolean(
    (readiness?.codeChecks?.completePaymentService &&
      readiness?.coreDatabase?.checks?.completeOrderRpc &&
      readiness?.coreDatabase?.checks?.completePaymentSessionRpc) ??
      readiness?.checks?.orderPaymentService?.ok
  );
  const reconciliationReady = Boolean(
    readiness?.codeChecks?.reconciliationRecoveryUsesCompletePayment ??
      readiness?.checks?.reconciliationUsesCompletePayment?.ok
  );

  const systemStatuses: SystemStatus[] = [
    { label: "数据库连接", value: orders || products || users ? "正常" : "异常" },
    { label: "支付平台接入", value: readiness?.status === "ready" ? "正常" : readiness?.status === "partial" ? "部分配置" : "未接入", href: "/admin/payments" },
    { label: "支付回调接口", value: callbackReady ? "正常" : "部分配置", href: "/admin/payments" },
    { label: "充值入账事务", value: rechargeRpcReady ? "正常" : readiness ? "异常" : "部分配置", href: "/admin/recharges" },
    { label: "订单支付事务", value: orderPaymentReady ? "正常" : "部分配置", href: "/admin/orders" },
    { label: "自动发货服务", value: deliveries === null ? "部分配置" : "正常", href: "/admin/inventory" },
    { label: "支付对账服务", value: reconciliationReady ? "正常" : "部分配置", href: "/admin/payments" },
    { label: "审计日志", value: "正常", href: "/admin/audit-logs" },
    { label: "最近部署版本", value: "正常" },
    { label: "系统刷新状态", value: "正常" },
  ];

  const trend7 = makeTrend(7, orders, recharges, visits, users);
  const trend30 = makeTrend(30, orders, recharges, visits, users);

  return {
    trendMetrics: [
      {
        label: "今日支付金额",
        value: todayPayAmount === null ? FAILED : formatMoney(todayPayAmount),
        description: "已支付订单金额",
        href: "/admin/orders?paymentStatus=paid",
        tone: "green",
        change: todayPayAmount !== null && yesterdayPayAmount !== null ? `${formatMoney(yesterdayPayAmount)} 昨日` : "—",
        trend: trend7.map((point) => point.payAmount),
      },
      {
        label: "今日充值金额",
        value: todayRechargeAmount === null ? FAILED : formatMoney(todayRechargeAmount),
        description: "已到账充值金额",
        href: "/admin/recharges?status=paid",
        tone: "green",
        change: todayRechargeAmount !== null && yesterdayRechargeAmount !== null ? `${formatMoney(yesterdayRechargeAmount)} 昨日` : "—",
        trend: trend7.map((point) => point.rechargeAmount),
      },
      {
        label: "今日订单数",
        value: todayOrders === null ? FAILED : todayOrders.length,
        description: "今日创建订单",
        href: "/admin/orders",
        tone: "blue",
        change: yesterdayOrders ? `${yesterdayOrders.length} 昨日` : "—",
        trend: trend7.map((point) => point.orderCount),
      },
      {
        label: "今日支付成功率",
        value: formatPercent(todayPaidOrders, todayOrders?.length ?? null),
        description: "已支付 / 今日订单",
        href: "/admin/payments",
        tone: "blue",
        change: yesterdayOrders ? `${formatPercent(yesterdayPaidOrders, yesterdayOrders.length)} 昨日` : "—",
        trend: trend7.map((point) => point.orderCount === null || point.paidCount === null || point.orderCount === 0
          ? null
          : (point.paidCount / point.orderCount) * 100),
      },
      {
        label: "今日访客数量（去重）",
        value: visitsMissing ? INITIALIZING : visitsFailed ? READ_FAILED : todayVisitorSet?.size ?? 0,
        description: `UV · ${BUSINESS_TIME_ZONE}`,
        tone: "slate",
        change: visits ? `昨日 ${yesterdayVisitorSet?.size ?? 0}` : visitsMissing ? "待执行访问统计 数据库结构升级" : "读取失败",
        failed: visitsFailed,
        trend: trend7.map((point) => point.visitors),
      },
      {
        label: "今日访问量",
        value: visitsMissing ? INITIALIZING : visitsFailed ? READ_FAILED : todayVisits?.length ?? 0,
        description: `PV · ${BUSINESS_TIME_ZONE}`,
        tone: "slate",
        change: visits ? `昨日 ${yesterdayVisits?.length ?? 0}` : visitsMissing ? "待执行访问统计 数据库结构升级" : "读取失败",
        failed: visitsFailed,
        trend: trend7.map((point) => point.views),
      },
      {
        label: "今日新增用户",
        value: todayUsers ? todayUsers.length : FAILED,
        description: "profiles 今日新增",
        href: "/admin/users",
        tone: "blue",
        change: yesterdayUsers ? `昨日 ${yesterdayUsers.length}` : "—",
        trend: trend7.map((point) => point.newUsers),
      },
    ],
    statusMetrics: [
      {
        label: "待处理订单",
        value: orders ? orders.filter((order) => order.payment_status === "paid" && ["paid", "processing"].includes(order.status)).length : FAILED,
        description: "已支付待处理",
        href: "/admin/orders?attention=pending_orders",
        tone: "orange",
        change: "—",
      },
      {
        label: "待人工交付",
        value: deliveries ? countDistinctDeliveryAttentionOrders(deliveries, isManualPendingDelivery) : NOT_CONNECTED,
        description: "人工处理交付",
        href: "/admin/orders?attention=manual_delivery",
        tone: "orange",
        change: "—",
      },
      {
        label: "支付异常",
        value: sessions ? sessions.filter((row) => ["failed", "expired"].includes(String(row.status))).length : NOT_CONNECTED,
        description: "失败或过期会话",
        href: "/admin/payments?view=exceptions",
        tone: "red",
        change: "—",
      },
      {
        label: "低库存商品",
        value: lowStockCount ?? (products ? products.filter((product) => product.stock > 0 && product.stock <= 5).length : FAILED),
        description: "库存 1-5",
        href: "/admin/products?stockLevel=low",
        tone: "orange",
        change: "—",
      },
      {
        label: "商品总数",
        value: productsTotalCount ?? (products ? products.length : FAILED),
        description: "products 总量",
        href: "/admin/products",
        tone: "slate",
        change: products ? `${products.filter((product) => product.status === "active").length}+ 已上架` : "—",
      },
    ],
    channels: channelStats,
    trend7,
    trend30,
    todos: [
      { label: "待处理订单", value: orders ? orders.filter((order) => order.payment_status === "paid" && ["paid", "processing"].includes(order.status)).length : null, href: "/admin/orders?attention=pending_orders" },
      { label: "待人工交付", value: deliveries ? countDistinctDeliveryAttentionOrders(deliveries, isManualPendingDelivery) : null, href: "/admin/orders?attention=manual_delivery" },
      { label: "自动发货失败", value: deliveries ? countDistinctDeliveryAttentionOrders(deliveries, isAutoDeliveryFailed) : null, href: "/admin/orders?attention=auto_delivery_failed" },
      { label: "库存不足订单", value: deliveries ? countDistinctDeliveryAttentionOrders(deliveries, isInventoryShortageDelivery) : null, href: "/admin/orders?attention=inventory_shortage" },
      { label: "支付回调失败", value: callbacks ? callbacks.filter(isDashboardPaymentCallbackException).length : null, href: "/admin/payments?view=callbacks&attention=failed" },
      { label: "对账异常", value: rawReconciliations ? countLatestReconciliationExceptions(rawReconciliations) : (reconciliations ? reconciliations.filter(isDashboardPaymentReconciliationException).length : null), href: "/admin/payments?view=reconciliations&attention=failed" },
      { label: "待处理充值", value: recharges ? recharges.filter((row) => requiresRechargeAdminAttention(row as Record<string, unknown>)).length : null, href: "/admin/recharges?view=review" },
      { label: "低库存商品", value: lowStockCount, href: "/admin/products?stockLevel=low" },
    ],
    salesRank: ranks.sort((a, b) => b.sales - a.sales).slice(0, 8),
    amountRank: [...ranks].sort((a, b) => b.amount - a.amount).slice(0, 8),
    lowStock: products ? products.filter((product) => product.stock > 0 && product.stock <= 5).slice(0, 8) : [],
    soldOut: products ? products.filter((product) => product.status === "sold_out" || product.stock === 0).slice(0, 8) : [],
    recentProducts: products ? [...products].sort((a, b) => new Date(b.created_at ?? b.updated_at ?? 0).getTime() - new Date(a.created_at ?? a.updated_at ?? 0).getTime()).slice(0, 8) : [],
    staleProducts: products ? [...products].sort((a, b) => new Date(a.updated_at ?? a.created_at ?? 0).getTime() - new Date(b.updated_at ?? b.created_at ?? 0).getTime()).slice(0, 8) : [],
    recentOrders: resolvedRecentOrders,
    recentRecharges: resolvedRecentRecharges,
    userOverview: [
      { label: "总用户", value: users ? users.length : FAILED },
      { label: "今日新增", value: todayUsers ? todayUsers.length : FAILED },
      { label: "本周新增", value: weekUsers ? weekUsers.length : FAILED },
      { label: "有消费用户", value: orders ? new Set(orders.filter((order) => isEffectivePaidOrder(order)).map((order) => order.customer_email).filter(Boolean)).size : FAILED },
      { label: "零消费用户", value: users && orders ? Math.max(users.length - new Set(orders.filter((order) => isEffectivePaidOrder(order)).map((order) => order.customer_email).filter(Boolean)).size, 0) : FAILED },
      { label: "管理员数量", value: users ? users.filter((row) => row.role === "admin").length : FAILED },
    ],
    visitorStats: [
      { label: "今日", visitors: visitorMetric(todayVisitorSet?.size), views: visitorMetric(todayVisits?.length), failed: visitsFailed },
      { label: "本周", visitors: visitorMetric(weekVisitorSet?.size), views: visitorMetric(weekVisits?.length), failed: visitsFailed },
      { label: "本月", visitors: visitorMetric(monthVisitorSet?.size), views: visitorMetric(monthVisits?.length), failed: visitsFailed },
    ],
    systemStatuses,
    rawSeries: {
      orders,
      recharges,
      visits,
      bookmarks:
        bookmarksResult.status === "fulfilled" && !bookmarksResult.value.error
          ? ((bookmarksResult.value.data ?? []) as Array<{ visit_date: string; visitor_key?: string | null }>)
          : null,
      users,
      sessions,
      channelConfigs: channels,
      sessionsFailed: paymentSessionsResult.status === "rejected" || (paymentSessionsResult.status === "fulfilled" && Boolean(paymentSessionsResult.value.error)),
      orderItems,
      products,
      financeCostData,
      fetchedSince: queryStart.toISOString(),
    },
  };
}
