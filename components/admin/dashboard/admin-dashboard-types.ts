import type { AdminProduct } from "@/lib/supabase/admin-catalog";
import type { FinanceCostDataPayload } from "@/lib/admin/finance-cost";
import type {
  AdminTrafficTrendPayload,
  CrawlerTrafficBreakdown,
  DistributionTrafficBreakdown,
} from "@/lib/admin/nginx-traffic-metrics";
import type { RawOrderItemForDetail } from "@/components/admin/dashboard/AdminProductDetailDialog";

export type {
  AdminTrafficTrendPayload,
  CrawlerTrafficBreakdown,
  DistributionTrafficBreakdown,
};
import { normalizeDashboardPaymentChannel } from "@/lib/admin/dashboard-payment-schema.mjs";
import {
  getEffectiveOrderNetAmount,
  isEffectivePaidOrder,
} from "@/lib/reports/order-revenue-metrics";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

export { getEffectiveOrderNetAmount, isEffectivePaidOrder };

export type MetricValue = number | string | null;

export type MetricCard = {
  label: string;
  value: MetricValue;
  description: string;
  href?: string;
  tone?: "blue" | "green" | "orange" | "red" | "slate";
  change?: string | null;
  failed?: boolean;
};

export type TrendMetricCard = MetricCard & {
  trend: Array<number | null>;
};

export type DashboardOrder = {
  id: string;
  order_no: string;
  customer_email: string | null;
  product_name?: string | null;
  total_amount: number;
  refunded_amount?: number | string | null;
  status: string;
  payment_status: string;
  payment_method?: string | null;
  delivery_type: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
};

export type DashboardRecharge = {
  id: string;
  recharge_no: string;
  user_email: string | null;
  amount: number;
  requested_amount?: number | null;
  credited_amount?: number | null;
  channel_name: string | null;
  channel_code: string | null;
  status: string;
  review_mode?: string | null;
  exception_type?: string | null;
  error_summary?: string | null;
  paid_at?: string | null;
  created_at: string;
};

export type ChannelStat = {
  code: string;
  label: string;
  enabled: boolean | null;
  configured: boolean | null;
  initiated: number | null;
  successful: number | null;
  amount: number | null;
  exceptions: number | null;
  failed?: boolean;
};

export type TrendPoint = {
  date: string;
  payAmount: number | null;
  rechargeAmount: number | null;
  orderCount: number | null;
  paidCount: number | null;
  visitors: number | null;
  views: number | null;
  newUsers: number | null;
};

export type TrendMetricKey = "payAmount" | "rechargeAmount" | "orderCount" | "visitors" | "views";

export type TodoItem = {
  label: string;
  value: number | null;
  href: string;
  failed?: boolean;
};

export type ProductRank = {
  id: string;
  name: string;
  sales: number;
  amount: number;
  stock: number;
  status: string;
  updated_at: string | null;
};

export type SystemStatus = {
  label: string;
  value: "正常" | "部分配置" | "未接入" | "异常" | "未知" | "已过期" | "数据不完整" | "无权限";
  checkedAt: string | null;
  lastSuccessAt: string | null;
  detail?: string;
  href?: string;
};

export type DashboardRefundRequest = {
  id: string;
  order_id: string | null;
  requested_amount: number | string | null;
  approved_amount: number | string | null;
  status: string | null;
  completed_at: string | null;
  created_at: string | null;
};

export type DashboardSeriesAgg = {
  query_start_iso?: string;
  daily_visits?: Array<{ day: string; pv: number; uv: number }>;
  visit_totals?: {
    today_pv?: number;
    today_uv?: number;
    yesterday_pv?: number;
    yesterday_uv?: number;
    week_pv?: number;
    week_uv?: number;
    month_pv?: number;
    month_uv?: number;
  };
  product_page_visits?: Array<{ day: string; page_path: string; pv: number; uv: number }>;
  daily_orders?: Array<{
    day: string;
    order_count: number;
    paid_count: number;
    pay_amount: number;
    balance_consume_amount: number;
    fiat_online_amount?: number;
    buyers_count: number;
  }>;
  daily_recharges?: Array<{
    day: string;
    total_count: number;
    succeeded_count: number;
    succeeded_amount: number;
    fiat_succeeded_amount?: number;
  }>;
  daily_fiat_flows?: Array<{
    day: string;
    source: "order" | "recharge";
    method: string;
    amount: number;
  }>;
  daily_users?: Array<{ day: string; new_users: number }>;
  user_totals?: {
    total_users?: number;
    admin_users?: number;
    today_new_users?: number;
    yesterday_new_users?: number;
    week_new_users?: number;
    paying_buyers_count?: number;
  };
  buyer_totals?: {
    today_buyers?: number;
    yesterday_buyers?: number;
    prev_yesterday_buyers?: number;
    week_buyers?: number;
    prev_week_buyers?: number;
    month_buyers?: number;
    prev_month_buyers?: number;
    window_buyers?: number;
  };
  daily_referrals?: Array<{ day: string; invited_count: number }>;
  total_referrals?: number;
  daily_refunds?: Array<{
    day: string;
    refund_count: number;
    refund_amount: number;
    balance_amount: number;
    external_amount: number;
  }>;
  channel_stats?: Array<{
    channel_code: string;
    initiated: number;
    successful: number;
    amount: number;
    exceptions: number;
  }>;
  daily_channel_stats?: Array<{
    day: string;
    channel_code: string;
    initiated: number;
    successful: number;
    amount: number;
    exceptions: number;
  }>;
  hourly_today?: Array<{
    hour: number;
    order_count: number;
    paid_count: number;
    pay_amount: number;
    recharge_amount: number;
    pv: number;
    uv: number;
    new_users: number;
    buyers_count: number;
  }>;
  hourly_yesterday?: Array<{
    hour: number;
    order_count: number;
    paid_count: number;
    pay_amount: number;
    recharge_amount: number;
    pv: number;
    uv: number;
    new_users: number;
    buyers_count: number;
  }>;
  product_ranks?: Array<{
    id: string;
    product_name: string;
    sales: number;
    amount: number;
  }>;
  todos?: {
    pending_orders?: number;
    manual_delivery?: number;
    auto_delivery_failed?: number;
    inventory_shortage?: number;
    callback_failed?: number;
    reconciliation_failed?: number;
    pending_recharges?: number;
  };
  recent_recharges?: DashboardRecharge[];
  channels?: Array<Record<string, unknown>>;
};

export type DashboardDistributionOrderPoint = {
  id: string;
  paidAt: string | null;
  createdAt: string;
  netAmount: number;
  costAmount: number;
  profitAmount: number;
  hasConfiguredCost: boolean;
};

export type DashboardDistributionSummary = {
  approvedAgentsCount: number;
  orders: DashboardDistributionOrderPoint[];
};

export type DashboardData = {
  trendMetrics: TrendMetricCard[];
  statusMetrics: MetricCard[];
  channels: ChannelStat[];
  trend7: TrendPoint[];
  trend30: TrendPoint[];
  todos: TodoItem[];
  salesRank: ProductRank[];
  amountRank: ProductRank[];
  lowStock: AdminProduct[];
  soldOut: AdminProduct[];
  recentProducts: AdminProduct[];
  staleProducts: AdminProduct[];
  recentOrders: DashboardOrder[];
  recentRecharges: DashboardRecharge[];
  userOverview: Array<{ label: string; value: MetricValue; failed?: boolean }>;
  visitorStats: Array<{ label: string; visitors: MetricValue; views: MetricValue; failed?: boolean }>;
  systemStatuses: SystemStatus[];
  rawSeries: {
    agg?: DashboardSeriesAgg | null;
    distribution?: DashboardDistributionSummary | null;
    traffic?: AdminTrafficTrendPayload | null;
    totalUsersCount?: number | null;
    adminUsersCount?: number | null;
    totalReferralsCount?: number | null;
    orders: DashboardOrder[] | null;
    recharges: DashboardRecharge[] | null;
    visits: Array<{ visit_date: string; visitor_key?: string | null; page_path?: string | null }> | null;
    users: Array<{ id: string; role?: string | null; created_at?: string | null }> | null;
    referrals?: Array<{ referred_user_id: string; created_at?: string | null }> | null;
    refundRequests?: DashboardRefundRequest[] | null;
    sessions: Array<Record<string, unknown>> | null;
    channelConfigs: ReturnType<typeof normalizeDashboardPaymentChannel>[] | null;
    sessionsFailed: boolean;
    orderItems: RawOrderItemForDetail[] | null;
    products: AdminProduct[] | null;
    financeCostData: FinanceCostDataPayload | null;
    fetchedSince: string;
  };
};

export const CHANNELS = [
  { code: "alipay", label: "支付宝" },
  { code: "alipay_invoice", label: "支付宝开票" },
  { code: "wechat", label: "微信支付" },
  { code: "usdt_trc20", label: "USDT-TRC20" },
  { code: "usdt_bep20", label: "USDT-BEP20" },
] as const;

export const INITIALIZING = "待初始化";
export const READ_FAILED = "读取失败";
export const BUSINESS_TIME_ZONE = "Asia/Shanghai";

export const NOT_CONNECTED = "未接入";
export const FAILED = "加载失败";

export function startOfToday() {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
}

export function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function formatDateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

const BUSINESS_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function formatBusinessDateKey(value: Date | string) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const formatted = BUSINESS_DATE_FORMATTER.format(date);
  return /^\d{4}-\d{2}-\d{2}$/.test(formatted) ? formatted : formatDateKey(date);
}

export function formatMoney(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return `¥${Number(value).toFixed(2)}`;
}

export function formatNumber(value: MetricValue) {
  if (value === null) return "—";
  if (typeof value === "number") return value.toLocaleString("zh-CN");
  return value;
}

export function formatPercent(success: number | null, total: number | null) {
  if (success === null || total === null) return NOT_CONNECTED;
  if (total === 0) return "—";
  return `${((success / total) * 100).toFixed(1)}%`;
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (number: number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function safeNumber(value: unknown) {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
}

export function isMissingTable(error: unknown) {
  const message = String((error as { message?: string } | null | undefined)?.message ?? error ?? "");
  return /PGRST205|42P01|schema cache|Could not find the table|relation .* does not exist/i.test(message);
}

export function aggregateByDate<T extends Record<string, unknown>>(
  rows: T[] | null,
  days: number,
  getDate: (row: T) => string | null | undefined,
  getValue: (row: T) => number,
) {
  if (!rows) return null;
  const today = startOfToday();
  const map = new Map<string, number>();
  for (let index = days - 1; index >= 0; index -= 1) {
    map.set(formatBusinessDateKey(addDays(today, -index)), 0);
  }

  rows.forEach((row) => {
    const rawDate = getDate(row);
    if (!rawDate) return;
    const key = formatBusinessDateKey(new Date(rawDate));
    if (!map.has(key)) return;
    map.set(key, (map.get(key) ?? 0) + getValue(row));
  });

  return map;
}

export function sumRows<T>(rows: T[] | null, predicate: (row: T) => boolean, mapper: (row: T) => number) {
  if (!rows) return null;
  // A second argument to isEffectivePaidOrder is a refund amount, never the array index.
  return rows.filter((row) => predicate(row)).reduce((sum, row) => sum + mapper(row), 0);
}

export function countRows<T>(rows: T[] | null, predicate: (row: T) => boolean) {
  if (!rows) return null;
  return rows.filter((row) => predicate(row)).length;
}

export function createEmptyTrend(days: number) {
  const today = startOfToday();
  return Array.from({ length: days }, (_, index) => {
    const date = addDays(today, index - days + 1);
    return {
      date: formatBusinessDateKey(date),
      payAmount: null,
      rechargeAmount: null,
      orderCount: null,
      paidCount: null,
      visitors: null,
      views: null,
      newUsers: null,
    };
  });
}

export function isRechargeSucceeded(status: string | null | undefined) {
  const normalized = String(status ?? "").trim().toLowerCase();
  return normalized === "paid" || normalized === "succeeded" || normalized === "success" || normalized === "completed";
}

export function makeTrend(
  days: number,
  orders: DashboardOrder[] | null,
  recharges: DashboardRecharge[] | null,
  visits: Array<{ visit_date: string; visitor_key?: string | null; page_path?: string | null }> | null,
  users: Array<{ created_at?: string | null }> | null,
) {
  const base = createEmptyTrend(days);
  const paidOrders = orders ? orders.filter((row) => isEffectivePaidOrder(row)) : null;
  const paidRecharges = recharges ? recharges.filter((row) => isRechargeSucceeded(row.status)) : null;
  const orderAmount = aggregateByDate(paidOrders, days, (row) => row.paid_at as string | undefined, (row) => getEffectiveOrderNetAmount(row));
  const orderCount = aggregateByDate(orders, days, (row) => row.created_at, () => 1);
  const paidCount = aggregateByDate(paidOrders, days, (row) => row.paid_at as string | undefined, () => 1);
  const rechargeAmount = aggregateByDate(paidRecharges, days, (row) => row.paid_at ?? row.created_at, (row) => safeNumber(row.credited_amount ?? row.amount ?? row.requested_amount));
  const newUsers = aggregateByDate(users, days, (row) => row.created_at, () => 1);

  let visitorMap: Map<string, Set<string>> | null = null;
  let viewMap: Map<string, number> | null = null;
  if (visits) {
    visitorMap = new Map();
    viewMap = new Map();
    base.forEach((point) => {
      visitorMap?.set(point.date, new Set());
      viewMap?.set(point.date, 0);
    });
    visits.forEach((visit) => {
      const key = formatBusinessDateKey(new Date(visit.visit_date));
      if (!visitorMap?.has(key)) return;
      if (visit.visitor_key) visitorMap.get(key)?.add(visit.visitor_key);
      viewMap?.set(key, (viewMap.get(key) ?? 0) + 1);
    });
  }

  return base.map((point) => ({
    ...point,
    payAmount: orderAmount ? orderAmount.get(point.date) ?? 0 : null,
    rechargeAmount: rechargeAmount ? rechargeAmount.get(point.date) ?? 0 : null,
    orderCount: orderCount ? orderCount.get(point.date) ?? 0 : null,
    paidCount: paidCount ? paidCount.get(point.date) ?? 0 : null,
    visitors: visitorMap ? visitorMap.get(point.date)?.size ?? 0 : null,
    views: viewMap ? viewMap.get(point.date) ?? 0 : null,
    newUsers: newUsers ? newUsers.get(point.date) ?? 0 : null,
  }));
}

export async function countQuery(
  table: string,
  filter?: (query: any) => any,
): Promise<{ count: number | null; failed: boolean; missing: boolean }> {
  const supabase = getSupabaseBrowserClient();
  let query = supabase.from(table).select("id", { count: "exact", head: true });
  if (filter) query = filter(query);
  const { count, error } = await query;
  if (error) return { count: null, failed: true, missing: isMissingTable(error) };
  return { count: count ?? 0, failed: false, missing: false };
}

export type DashboardFastSummary = {
  cachedAt: string;
  today: {
    payAmount: number;
    yesterdayPayAmount: number;
    refundAmount?: number;
    rechargeAmount: number;
    yesterdayRechargeAmount: number;
    balanceConsumeAmount?: number;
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
    invitedNewUsers?: number;
    totalInvitedUsers?: number;
    totalUsers?: number;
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
    activeProducts?: number;
    totalProducts?: number;
    soldOutProducts?: number;
    pendingTickets: number;
    resolvedTickets: number;
  };
  catalog?: {
    totalProducts: number;
    activeProducts: number;
    lowStockProducts: number;
    soldOutProducts: number;
    lowStock: AdminProduct[];
    soldOut: AdminProduct[];
    recentProducts: AdminProduct[];
    staleProducts: AdminProduct[];
  };
};
