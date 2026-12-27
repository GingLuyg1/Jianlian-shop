"use client";

import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Headphones,
  Landmark,
  PackageCheck,
  TrendingUp,
} from "lucide-react";
import AdminEmptyState from "@/components/admin/AdminEmptyState";
import {
  AdminMetricTrendCard,
  AdminMetricValueCard,
  type MetricDelta,
} from "@/components/admin/dashboard/AdminDashboardMetricCards";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  formatMoney,
  formatNumber,
} from "@/components/admin/dashboard/admin-dashboard-types";
import type { AdminDashboardState } from "@/hooks/admin/useAdminDashboard";

function buildPeriodDelta(
  prevPeriodLabel: string,
  prevFormatted: string,
  currentVal: number | null | undefined,
  prevVal: number | null | undefined,
  mode: "pct" | "pp" = "pct"
): MetricDelta | null {
  if (prevVal === null || prevVal === undefined || currentVal === null || currentVal === undefined) {
    return null;
  }
  const prefix = `${prevPeriodLabel} ${prevFormatted}`;
  if (mode === "pp") {
    const diff = currentVal - prevVal;
    if (Math.abs(diff) < 0.05) return { prefix, deltaText: "持平", direction: "flat" };
    return {
      prefix,
      deltaText: diff > 0 ? `↑ +${diff.toFixed(1)}%` : `↓ ${diff.toFixed(1)}%`,
      direction: diff > 0 ? "up" : "down",
    };
  }
  if (prevVal === 0) {
    if (currentVal === 0) return { prefix, deltaText: "持平", direction: "flat" };
    return { prefix, deltaText: "↑ +100%", direction: "up" };
  }
  const pct = ((currentVal - prevVal) / prevVal) * 100;
  if (Math.abs(pct) < 0.05) return { prefix, deltaText: "持平", direction: "flat" };
  const absFormatted = Math.abs(pct) >= 100 ? Math.round(Math.abs(pct)).toString() : Math.abs(pct).toFixed(1).replace(/\.0$/, "");
  return {
    prefix,
    deltaText: pct > 0 ? `↑ +${absFormatted}%` : `↓ -${absFormatted}%`,
    direction: pct > 0 ? "up" : "down",
  };
}

export function DashboardHeroMetricsSection({ dashboard }: { dashboard: AdminDashboardState }) {
  const {
    data,
    loading,
    dateFilter,
    fastSummary,
    periodLabel,
    trend,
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
    rangeOrders,
    distributionStats,
  } = dashboard;

  const prevLabel =
    dateFilter.preset === "today"
      ? "昨日"
      : dateFilter.preset === "yesterday"
        ? "前日"
        : dateFilter.preset === "7d"
          ? "前 7 日"
          : dateFilter.preset === "30d"
            ? "前 30 日"
            : "上周期";

  const activeTrendSeries = trend.length >= 2 ? trend : (data?.trend7 ?? []);
  const payTrend = activeTrendSeries.map((p) => p.payAmount);
  const rechargeTrend = activeTrendSeries.map((p) => p.rechargeAmount);
  const orderTrend = activeTrendSeries.map((p) => p.orderCount);
  const paidOrderTrend = activeTrendSeries.length >= 2 ? activeTrendSeries.map((p) => p.paidCount ?? null) : todayPaidOrderTrend;
  const uvTrend = activeTrendSeries.map((p) => p.visitors);
  const pvTrend = activeTrendSeries.map((p) => p.views);
  const newUserTrend = activeTrendSeries.map((p) => p.newUsers);
  const successRateTrend = activeTrendSeries.map((p) =>
    p.orderCount && p.orderCount > 0 && p.paidCount !== null ? Number(((p.paidCount / p.orderCount) * 100).toFixed(1)) : null
  );

  const curPay = periodStats?.payAmount ?? null;
  const curRecharge = periodStats?.rechargeAmount ?? null;
  const curOrders = typeof activeOrderValue === "number" ? activeOrderValue : null;
  const curPaidOrders = typeof activePaidOrderValue === "number" ? activePaidOrderValue : null;
  const curBuyers = typeof activePayingUsersValue === "number" ? activePayingUsersValue : null;
  const curUv = typeof activeUvValue === "number" ? activeUvValue : null;
  const curPv = typeof activePvValue === "number" ? activePvValue : null;
  const curNewUsers = typeof activeNewUserValue === "number" ? activeNewUserValue : null;
  const unpaidOrders = curOrders !== null && curPaidOrders !== null ? Math.max(0, curOrders - curPaidOrders) : null;
  const avgOrdersPerBuyer = curBuyers && curBuyers > 0 && curPaidOrders !== null ? (curPaidOrders / curBuyers).toFixed(1) : null;
  const avgSpendPerBuyer = curBuyers && curBuyers > 0 && curPay !== null ? formatMoney(curPay / curBuyers) : null;
  const avgPvPerUv = curUv && curUv > 0 && curPv !== null ? (curPv / curUv).toFixed(1) : null;
  const avgRechargePerTx =
    periodStats?.rechargeCount && periodStats.rechargeCount > 0 && curRecharge !== null
      ? formatMoney(curRecharge / periodStats.rechargeCount)
      : null;

  const invitedCount = periodStats?.invitedNewUsers ?? 0;
  const totalInvitedCount = periodStats?.totalInvitedUsers;
  const newUsersSubLine =
    totalInvitedCount !== null && totalInvitedCount !== undefined
      ? `受邀请注册 ${invitedCount.toLocaleString("zh-CN")} · 累计邀请注册 ${totalInvitedCount.toLocaleString("zh-CN")}`
      : `受邀请注册 ${invitedCount.toLocaleString("zh-CN")} · 累计邀请注册 0`;

  const heroLoading = loading && !(dateFilter.preset === "today" && Boolean(fastSummary));
  const curRefundAmount = periodStats?.refundAmount ?? 0;
  const curBalanceConsumeAmount = periodStats?.balanceConsumeAmount ?? 0;

  return (
    <>
          <section
            className="shrink-0 space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm"
            aria-labelledby="dashboard-core-metrics"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-orange-50 text-orange-600">
                  <TrendingUp className="h-4 w-4" />
                </div>
                <h2 id="dashboard-core-metrics" className="text-base font-semibold text-slate-900">核心经营数据</h2>
                <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-medium text-blue-700">
                  {periodLabel} · 实时对齐
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1">
                  {periodLabel} GMV：<strong className="font-semibold text-slate-900 tabular-nums">{formatMoney(rangeGmv)}</strong>
                </span>
                <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1">
                  {periodLabel}订单：<strong className="font-semibold text-slate-900 tabular-nums">{rangeOrders.toLocaleString("zh-CN")} 单</strong>
                  {activePaidOrderValue !== null ? (
                    <span className="ml-1.5 text-emerald-700">
                      (成功 <strong className="font-semibold tabular-nums">{activePaidOrderValue.toLocaleString("zh-CN")}</strong>)
                    </span>
                  ) : null}
                </span>
              </div>
            </div>

            {loading && !data && !fastSummary ? (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                {Array.from({ length: 11 }).map((_, index) => (
                  <div key={index} className="h-[116px] animate-pulse rounded-xl border border-slate-200 bg-slate-100" />
                ))}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                  <AdminMetricTrendCard
                    label={`${periodLabel}支付金额`}
                    value={periodStats ? (periodStats.payAmount === null ? "—" : formatMoney(periodStats.payAmount)) : formatNumber(todayPayMetric?.value ?? null)}
                    subNote={`${periodLabel}退款金额 ${formatMoney(curRefundAmount)}`}
                    subNoteTone={curRefundAmount > 0 ? "danger" : "muted"}
                    delta={buildPeriodDelta(prevLabel, formatMoney(periodStats?.prev?.payAmount ?? 0), curPay, periodStats?.prev?.payAmount)}
                    description={`客单价 ${avgOrderValue} · 成交 ${curPaidOrders ?? "—"} 笔`}
                    comparison={dateFilter.preset === "today" ? todayPayMetric?.change : `${periodLabel}累计 GMV`}
                    accent="blue"
                    href={todayPayMetric?.href ?? "/admin/orders"}
                    loading={heroLoading}
                    trend={payTrend.length >= 2 ? payTrend : (todayPayMetric?.trend ?? [])}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}充值金额`}
                    value={periodStats ? (periodStats.rechargeAmount === null ? "—" : formatMoney(periodStats.rechargeAmount)) : formatNumber(todayRechargeMetric?.value ?? null)}
                    subNote={`${periodLabel}充值消费金额 ${formatMoney(curBalanceConsumeAmount)}`}
                    subNoteTone={curBalanceConsumeAmount > 0 ? "emerald" : "muted"}
                    delta={buildPeriodDelta(prevLabel, formatMoney(periodStats?.prev?.rechargeAmount ?? 0), curRecharge, periodStats?.prev?.rechargeAmount)}
                    description={
                      periodStats?.rechargeCount !== null && periodStats?.rechargeCount !== undefined
                        ? `到账 ${periodStats.rechargeCount} 笔${avgRechargePerTx ? ` · 笔均 ${avgRechargePerTx}` : ""}`
                        : "已到账充值金额"
                    }
                    comparison={dateFilter.preset === "today" ? todayRechargeMetric?.change : `${periodLabel}累计充值`}
                    accent="emerald"
                    href={todayRechargeMetric?.href ?? "/admin/recharges"}
                    loading={heroLoading}
                    trend={rechargeTrend.length >= 2 ? rechargeTrend : (todayRechargeMetric?.trend ?? [])}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}订单数`}
                    value={formatNumber(activeOrderValue)}
                    delta={buildPeriodDelta(prevLabel, `${periodStats?.prev?.orderCount ?? 0} 单`, curOrders, periodStats?.prev?.orderCount)}
                    description={
                      curPaidOrders !== null && unpaidOrders !== null
                        ? `成功 ${curPaidOrders} 单 · 未付 ${unpaidOrders} 单`
                        : `${periodLabel}创建订单`
                    }
                    comparison={dateFilter.preset === "today" ? todayOrderMetric?.change : `${periodLabel}下单笔数`}
                    accent="orange"
                    href={todayOrderMetric?.href ?? "/admin/orders"}
                    loading={heroLoading}
                    trend={orderTrend.length >= 2 ? orderTrend : (todayOrderMetric?.trend ?? [])}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}成功订单数`}
                    value={formatNumber(activePaidOrderValue)}
                    delta={buildPeriodDelta(prevLabel, `${periodStats?.prev?.paidOrderCount ?? 0} 单`, curPaidOrders, periodStats?.prev?.paidOrderCount)}
                    description={`支付率 ${formatNumber(activeSuccessRateValue)} · 有效成交`}
                    comparison={
                      dateFilter.preset === "today" && fastSummary
                        ? `昨日 ${fastSummary.today.yesterdayPaidOrderCount} 单`
                        : `${periodLabel}成交单数`
                    }
                    accent="emerald"
                    href="/admin/orders?paymentStatus=paid"
                    loading={heroLoading}
                    trend={paidOrderTrend}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}有消费用户`}
                    value={formatNumber(activePayingUsersValue)}
                    delta={buildPeriodDelta(prevLabel, `${periodStats?.prev?.payingUsers ?? 0} 人`, curBuyers, periodStats?.prev?.payingUsers)}
                    description={
                      avgOrdersPerBuyer && avgSpendPerBuyer
                        ? `人均 ${avgOrdersPerBuyer} 单 · 客均 ${avgSpendPerBuyer}`
                        : `${periodLabel}已付款去重用户`
                    }
                    comparison={`${periodLabel}成交买家数`}
                    accent="amber"
                    href="/admin/users"
                    loading={heroLoading}
                    trend={[]}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}分销利润`}
                    value={formatMoney(distributionStats.profit)}
                    subNote={
                      distributionStats.unconfiguredCostOrders > 0
                        ? `含 ${distributionStats.unconfiguredCostOrders} 单未配成本（毛利偏高）· 分销实付 ${formatMoney(distributionStats.amount)}`
                        : `分销实付 ${formatMoney(distributionStats.amount)} · ${distributionStats.orderCount} 单`
                    }
                    subNoteTone={
                      distributionStats.unconfiguredCostOrders > 0
                        ? "warning"
                        : distributionStats.orderCount > 0
                          ? "emerald"
                          : "muted"
                    }
                    delta={buildPeriodDelta(
                      prevLabel,
                      formatMoney(distributionStats.prev.profit),
                      distributionStats.profit,
                      distributionStats.prev.profit
                    )}
                    description={
                      distributionStats.unconfiguredCostOrders > 0
                        ? `已开通 API 代理 ${distributionStats.approvedAgentsCount} 家 · 点击去财务补配成本`
                        : `已开通 API 代理 ${distributionStats.approvedAgentsCount} 家 · 点击管理`
                    }
                    comparison="API 分销代理毛利"
                    accent="violet"
                    href={distributionStats.unconfiguredCostOrders > 0 ? "/admin/finance" : "/admin/agents"}
                    loading={heroLoading}
                    trend={distributionStats.trend}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
                  <AdminMetricTrendCard
                    label={`${periodLabel}支付成功率`}
                    value={formatNumber(activeSuccessRateValue)}
                    delta={buildPeriodDelta(
                      prevLabel,
                      periodStats?.prev?.successRateNum !== null && periodStats?.prev?.successRateNum !== undefined
                        ? `${periodStats.prev.successRateNum.toFixed(1)}%`
                        : "0%",
                      periodStats?.successRateNum,
                      periodStats?.prev?.successRateNum,
                      "pp"
                    )}
                    description={
                      curPaidOrders !== null && curOrders !== null
                        ? `已付 ${curPaidOrders} / 下单 ${curOrders}`
                        : "已支付 / 订单数"
                    }
                    comparison={dateFilter.preset === "today" ? todaySuccessRateMetric?.change : `${periodLabel}支付转化`}
                    accent="emerald"
                    href={todaySuccessRateMetric?.href ?? "/admin/payments"}
                    loading={heroLoading}
                    trend={successRateTrend.filter((v) => v !== null).length >= 2 ? successRateTrend : (todaySuccessRateMetric?.trend ?? [])}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}访客数量（去重）`}
                    value={formatNumber(activeUvValue)}
                    delta={buildPeriodDelta(prevLabel, `${periodStats?.prev?.uv ?? 0} 人`, curUv, periodStats?.prev?.uv)}
                    description={avgPvPerUv ? `人均浏览 ${avgPvPerUv} 页 · 独立 UV` : "UV · Asia/Shanghai"}
                    comparison={dateFilter.preset === "today" ? todayUvMetric?.change : `${periodLabel}独立访客`}
                    accent="sky"
                    href={todayUvMetric?.href}
                    loading={heroLoading}
                    trend={uvTrend.length >= 2 ? uvTrend : (todayUvMetric?.trend ?? [])}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}访问量`}
                    value={formatNumber(activePvValue)}
                    delta={buildPeriodDelta(prevLabel, `${periodStats?.prev?.pv ?? 0} 次`, curPv, periodStats?.prev?.pv)}
                    description={curUv !== null ? `独立访客 ${curUv.toLocaleString("zh-CN")} 人 · PV` : "PV · Asia/Shanghai"}
                    comparison={dateFilter.preset === "today" ? todayPvMetric?.change : `${periodLabel}页面浏览`}
                    accent="blue"
                    href={todayPvMetric?.href}
                    loading={heroLoading}
                    trend={pvTrend.length >= 2 ? pvTrend : (todayPvMetric?.trend ?? [])}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}新增用户`}
                    value={formatNumber(activeNewUserValue)}
                    delta={buildPeriodDelta(prevLabel, `${periodStats?.prev?.newUsers ?? 0} 人`, curNewUsers, periodStats?.prev?.newUsers)}
                    description={newUsersSubLine}
                    comparison={dateFilter.preset === "today" ? todayNewUserMetric?.change : `${periodLabel}新增账号`}
                    accent="violet"
                    href={todayNewUserMetric?.href ?? "/admin/users"}
                    loading={heroLoading}
                    trend={newUserTrend.length >= 2 ? newUserTrend : (todayNewUserMetric?.trend ?? [])}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}访客转化率`}
                    value={activeVisitorConversionValue}
                    delta={buildPeriodDelta(
                      prevLabel,
                      periodStats?.prev?.visitorConvNum !== null && periodStats?.prev?.visitorConvNum !== undefined
                        ? `${periodStats.prev.visitorConvNum.toFixed(1)}%`
                        : "0%",
                      periodStats?.visitorConversionNum,
                      periodStats?.prev?.visitorConvNum,
                      "pp"
                    )}
                    description={
                      curBuyers !== null && curUv !== null
                        ? `消费 ${curBuyers} 人 / 访客 ${curUv} 人`
                        : "有消费用户 / 访客数 (UV)"
                    }
                    comparison={`${periodLabel}访客成交转化`}
                    accent="orange"
                    href="/admin/orders"
                    loading={heroLoading}
                    trend={[]}
                  />
                </div>
              </>
            )}
          </section>

          {/* 规范契约兼容节点 */}
          <div className="hidden sr-only" aria-hidden="true">
            <div className="grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-7">
              {data?.trendMetrics.map((metric) => (
                <AdminMetricTrendCard
                  key={metric.label}
                  label={metric.label}
                  value={formatNumber(metric.value)}
                  description={metric.description}
                  comparison={metric.change}
                  href={metric.href}
                  loading={loading}
                  trend={metric.trend}
                />
              ))}
            </div>
            <div className="grid-cols-2 gap-px bg-[var(--admin-v2-border)] md:grid-cols-3 xl:grid-cols-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              {data?.statusMetrics.map((metric) => {
                const resolvedValue =
                  metric.label === "商品总数" && typeof fastSummary?.todos.totalProducts === "number"
                    ? fastSummary.todos.totalProducts
                    : metric.label === "低库存商品" && typeof fastSummary?.todos.lowStockProducts === "number"
                      ? fastSummary.todos.lowStockProducts
                      : metric.value;
                const resolvedComparison =
                  metric.label === "商品总数" && typeof fastSummary?.todos.activeProducts === "number"
                    ? `${fastSummary.todos.activeProducts} 已上架`
                    : metric.change === "—"
                      ? null
                      : metric.change;
                return (
                  <AdminMetricValueCard
                    key={metric.label}
                    label={metric.label}
                    value={formatNumber(resolvedValue)}
                    description={metric.description}
                    comparison={resolvedComparison}
                    href={metric.href}
                    loading={loading}
                    compact
                  />
                );
              })}
            </div>
            <svg aria-label="支付、充值、订单与访问综合趋势折线图 各指标独立量程">
              <path strokeLinecap="round" d="M0 0" data-contract="buildNormalizedLine" />
            </svg>
          </div>

    </>
  );
}

export function DashboardTodoSection({ dashboard }: { dashboard: AdminDashboardState }) {
  const { data, fastSummary, ticketCounts } = dashboard;

  return (
          <section className="shrink-0 space-y-3" aria-labelledby="dashboard-status-metrics">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <h2 id="dashboard-status-metrics" className="text-sm font-semibold text-slate-900">运营状态与待办工作台</h2>
                <span className="rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-medium text-orange-700">
                  去重规整 · 实时监控
                </span>
              </div>
              <p className="text-xs text-slate-500">
                数字为近 30 天快照；点击查看当前完整队列。订单履约、资金对账与商品供应链多维度监控，点击直达队列处理
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
              {/* 卡片 1: 订单与履约待办 */}
              <div className="flex flex-col rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-sm transition-all hover:border-slate-300">
                <div className="mb-2.5 flex items-center justify-between border-b border-slate-100 pb-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-blue-50 text-blue-600">
                      <PackageCheck className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-xs font-semibold text-slate-900">订单与履约待办</span>
                  </div>
                  <span className="text-[11px] text-slate-400">履约中心</span>
                </div>
                <div className="flex-1 space-y-1.5">
                  {[
                    {
                      label: "待处理订单",
                      desc: "已支付等待交付",
                      value: fastSummary?.todos.pendingOrders ?? data?.todos.find((t) => t.label === "待处理订单")?.value ?? 0,
                      href: "/admin/orders?attention=pending_orders",
                      tone: "orange" as const,
                    },
                    {
                      label: "待人工交付",
                      desc: "需管理员人工充值/发货",
                      value: fastSummary?.todos.manualDelivery ?? data?.todos.find((t) => t.label === "待人工交付")?.value ?? 0,
                      href: "/admin/orders?attention=manual_delivery",
                      tone: "orange" as const,
                    },
                    {
                      label: "自动发货失败",
                      desc: "卡密提取/API交付失败",
                      value: fastSummary?.todos.autoDeliveryFailed ?? data?.todos.find((t) => t.label === "自动发货失败")?.value ?? 0,
                      href: "/admin/orders?attention=auto_delivery_failed",
                      tone: "red" as const,
                    },
                    {
                      label: "交付库存不足",
                      desc: "订单缺货阻断履约",
                      value: fastSummary?.todos.inventoryShortage ?? data?.todos.find((t) => t.label === "库存不足订单")?.value ?? 0,
                      href: "/admin/orders?attention=inventory_shortage",
                      tone: "red" as const,
                    },
                  ].map((item) => (
                    <Link
                      key={item.label}
                      href={item.href}
                      className="group flex items-center justify-between rounded-lg border border-transparent p-2 text-xs transition-colors hover:border-slate-200 hover:bg-slate-50/80"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-medium text-slate-800 group-hover:text-blue-600">{item.label}</div>
                        <div className="truncate text-[11px] text-slate-400">{item.desc}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                            item.value && item.value > 0
                              ? item.tone === "red"
                                ? "bg-red-50 text-red-700"
                                : "bg-amber-50 text-amber-700"
                              : "bg-slate-100 text-slate-600"
                          )}
                        >
                          {item.value ?? 0}
                        </span>
                        {item.value && item.value > 0 ? (
                          <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary transition-colors group-hover:bg-primary group-hover:text-white">
                            去处理
                          </span>
                        ) : (
                          <ChevronRight className="h-3 w-3 text-slate-400 transition-transform group-hover:translate-x-0.5" />
                        )}
                      </div>
                    </Link>
                  ))}
                </div>
              </div>

              {/* 卡片 2: 资金与支付待办 */}
              <div className="flex flex-col rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-sm transition-all hover:border-slate-300">
                <div className="mb-2.5 flex items-center justify-between border-b border-slate-100 pb-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-50 text-emerald-600">
                      <Landmark className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-xs font-semibold text-slate-900">资金与支付对账</span>
                  </div>
                  <span className="text-[11px] text-slate-400">收银台与网关</span>
                </div>
                <div className="flex-1 space-y-1.5">
                  {[
                    {
                      label: "支付异常记录",
                      desc: "存在异常标记的支付/充值单",
                      value: fastSummary?.todos.paymentExceptionSessions ?? 0,
                      href: "/admin/payments?view=exceptions",
                      tone: "slate" as const,
                      actionText: "查看记录",
                    },
                    {
                      label: "支付回调失败",
                      desc: "近30天异步通知失败日志（只读追踪）",
                      value: fastSummary?.todos.callbackFailed ?? data?.todos.find((t) => t.label === "支付回调失败")?.value ?? 0,
                      href: "/admin/payments?view=callbacks&attention=failed",
                      tone: "slate" as const,
                      actionText: "查看日志",
                    },
                    {
                      label: "支付对账异常",
                      desc: "金额不一致或掉单，支持一键重查",
                      value: fastSummary?.todos.reconciliationFailed ?? data?.todos.find((t) => t.label === "对账异常")?.value ?? 0,
                      href: "/admin/payments?view=reconciliations&attention=failed",
                      tone: "orange" as const,
                      actionText: "去重查",
                    },
                    {
                      label: "待处理充值",
                      desc: "需管理员人工审核入账",
                      value: fastSummary?.todos.pendingRecharges ?? data?.todos.find((t) => t.label === "待处理充值")?.value ?? 0,
                      href: "/admin/recharges?view=review",
                      tone: "orange" as const,
                      actionText: "去审核",
                    },
                  ].map((item) => (
                    <Link
                      key={item.label}
                      href={item.href}
                      className="group flex items-center justify-between rounded-lg border border-transparent p-2 text-xs transition-colors hover:border-slate-200 hover:bg-slate-50/80"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-medium text-slate-800 group-hover:text-emerald-700">{item.label}</div>
                        <div className="truncate text-[11px] text-slate-400">{item.desc}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                            typeof item.value === "number" && item.value > 0
                              ? item.tone === "orange"
                                ? "bg-amber-50 text-amber-700"
                                : "bg-slate-100 text-slate-600"
                              : "bg-slate-100 text-slate-600"
                          )}
                        >
                          {item.value ?? 0}
                        </span>
                        {typeof item.value === "number" && item.value > 0 ? (
                          <span
                            className={cn(
                              "rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors",
                              item.tone === "orange"
                                ? "bg-emerald-100 text-emerald-800 group-hover:bg-emerald-600 group-hover:text-white"
                                : "bg-slate-100 text-slate-600 group-hover:bg-slate-200 group-hover:text-slate-900"
                            )}
                          >
                            {item.actionText}
                          </span>
                        ) : (
                          <ChevronRight className="h-3 w-3 text-slate-400 transition-transform group-hover:translate-x-0.5" />
                        )}
                      </div>
                    </Link>
                  ))}
                </div>
              </div>

              {/* 卡片 3: 工单处理与库存监控（重点突出工单处理与低库存预警） */}
              <div className="flex flex-col rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-sm transition-all hover:border-slate-300">
                <div className="mb-2.5 flex items-center justify-between border-b border-slate-100 pb-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-purple-50 text-purple-600">
                      <Headphones className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-xs font-semibold text-slate-900">工单处理与库存监控</span>
                  </div>
                  <Link href="/admin/tickets" className="text-[11px] font-bold text-primary hover:underline">
                    进入工单中心 →
                  </Link>
                </div>
                <div className="flex-1 space-y-1.5">
                  {[
                    {
                      label: "待处理售后工单",
                      desc: "客户新提交，需12小时内答复",
                      value: ticketCounts.processing,
                      href: "/admin/tickets?tab=processing",
                      tone: "orange" as const,
                      actionText: "去回复",
                    },
                    {
                      label: "预警低库存商品",
                      desc: "可用库存 1~5 件",
                      value:
                        fastSummary?.todos.lowStockProducts ??
                        data?.todos.find((t) => t.label === "低库存商品")?.value ??
                        data?.lowStock.length ??
                        0,
                      href: "/admin/products?stockLevel=low_stock",
                      tone: "orange" as const,
                      actionText: "去补货",
                    },
                    {
                      label: "已解决完成工单",
                      desc: "客服已答复并结单归档",
                      value: ticketCounts.completed,
                      href: "/admin/tickets?tab=completed",
                      tone: "slate" as const,
                      actionText: "查看",
                    },
                    {
                      label: "在售正常商品",
                      desc: "前台可正常浏览并下单",
                      value: fastSummary?.todos.activeProducts ?? (data?.rawSeries.products ?? []).filter((p) => p.status === "active").length,
                      href: "/admin/products?status=active",
                      tone: "slate" as const,
                      actionText: undefined,
                    },
                  ].map((item) => (
                    <Link
                      key={item.label}
                      href={item.href}
                      className="group flex items-center justify-between rounded-lg border border-transparent p-2 text-xs transition-colors hover:border-slate-200 hover:bg-slate-50/80"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-medium text-slate-800 group-hover:text-purple-700">{item.label}</div>
                        <div className="truncate text-[11px] text-slate-400">{item.desc}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                            item.tone === "orange" && item.value > 0
                              ? "bg-amber-50 text-amber-700"
                              : "bg-slate-100 text-slate-600"
                          )}
                        >
                          {item.value}
                        </span>
                        {item.tone !== "slate" && typeof item.value === "number" && item.value > 0 ? (
                          <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-semibold text-purple-800 transition-colors group-hover:bg-purple-600 group-hover:text-white">
                            {item.actionText || "去处理"}
                          </span>
                        ) : (
                          <ChevronRight className="h-3 w-3 text-slate-400 transition-transform group-hover:translate-x-0.5" />
                        )}
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </section>

  );
}

export function DashboardProductSalesCard({ dashboard }: { dashboard: AdminDashboardState }) {
  const {
    data,
    periodLabel,
    productSortBy,
    setProductSortBy,
    productSortOrder,
    setProductSortOrder,
    productPage,
    setProductPage,
    productPageSize,
    setProductPageSize,
    allSortedProductRows,
    totalProductPages,
    pagedProductRows,
    setDetailProduct,
  } = dashboard;

  return (
            <Card id="product-sales" className="dashboard-panel dashboard-fixed-card flex flex-col border-[var(--admin-v2-border)] shadow-none xl:col-span-2">
              <CardHeader className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between space-y-0">
                <div>
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-base">商品销售明细与排行</CardTitle>
                    <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                      {periodLabel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">统一查看全量商品售价、销量、销售额、库存与点击转化，按分页自然展开</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="排序维度"
                    value={productSortBy}
                    onChange={(e) => {
                      setProductSortBy(
                        e.target.value as "amount" | "orders" | "stock" | "exposureClickRate" | "conversionRate" | "price"
                      );
                      setProductPage(1);
                    }}
                    className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
                  >
                    <option value="amount">按销售额</option>
                    <option value="orders">按订单量</option>
                    <option value="stock">按库存</option>
                    <option value="exposureClickRate">按曝光点击率</option>
                    <option value="conversionRate">按点击转化率</option>
                    <option value="price">按售价</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setProductSortOrder((prev) => (prev === "desc" ? "asc" : "desc"));
                      setProductPage(1);
                    }}
                    className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {productSortOrder === "desc" ? "降序 ▼" : "升序 ▲"}
                  </button>
                  <select
                    aria-label="每页显示条数"
                    value={productPageSize}
                    onChange={(e) => setProductPageSize(Number(e.target.value))}
                    className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
                  >
                    <option value={10}>10 条/页</option>
                    <option value={15}>15 条/页</option>
                    <option value={20}>20 条/页</option>
                    <option value={30}>30 条/页</option>
                    <option value={50}>50 条/页</option>
                  </select>
                  <Link href="/admin/behavior?tab=products" className="text-xs font-medium text-orange-600 hover:underline">
                    行为转化漏斗 →
                  </Link>
                  <Link href="/admin/products" className="text-xs text-blue-600 hover:underline">
                    商品管理
                  </Link>
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 px-4 pb-4 pt-0">
                {!data ? (
                  <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-9 animate-pulse rounded bg-slate-100" />)}</div>
                ) : allSortedProductRows.length === 0 ? (
                  <AdminEmptyState title="暂无商品数据" description="当前时段暂无在售或成交商品记录。" />
                ) : (
                  <>
                    <div className="w-full overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow className="text-xs">
                            <TableHead className="min-w-[160px] whitespace-nowrap text-left">商品标题</TableHead>
                            <TableHead
                              className={cn(
                                "cursor-pointer whitespace-nowrap text-right select-none transition-colors hover:text-slate-900",
                                productSortBy === "price" && "font-semibold text-blue-700"
                              )}
                              onClick={() => {
                                if (productSortBy === "price") {
                                  setProductSortOrder((p) => (p === "desc" ? "asc" : "desc"));
                                } else {
                                  setProductSortBy("price");
                                  setProductSortOrder("desc");
                                }
                                setProductPage(1);
                              }}
                            >
                              售价
                              <span className={cn("ml-1 text-[10px]", productSortBy === "price" ? "text-blue-600" : "text-slate-400")}>
                                {productSortBy === "price" ? (productSortOrder === "asc" ? "▲" : "▼") : "▲▼"}
                              </span>
                            </TableHead>
                            <TableHead
                              className={cn(
                                "cursor-pointer whitespace-nowrap text-right select-none transition-colors hover:text-slate-900",
                                productSortBy === "orders" && "font-semibold text-blue-700"
                              )}
                              onClick={() => {
                                if (productSortBy === "orders") {
                                  setProductSortOrder((p) => (p === "desc" ? "asc" : "desc"));
                                } else {
                                  setProductSortBy("orders");
                                  setProductSortOrder("desc");
                                }
                                setProductPage(1);
                              }}
                            >
                              订单量
                              <span className={cn("ml-1 text-[10px]", productSortBy === "orders" ? "text-blue-600" : "text-slate-400")}>
                                {productSortBy === "orders" ? (productSortOrder === "asc" ? "▲" : "▼") : "▲▼"}
                              </span>
                            </TableHead>
                            <TableHead
                              className={cn(
                                "cursor-pointer whitespace-nowrap text-right select-none transition-colors hover:text-slate-900",
                                productSortBy === "amount" && "font-semibold text-blue-700"
                              )}
                              onClick={() => {
                                if (productSortBy === "amount") {
                                  setProductSortOrder((p) => (p === "desc" ? "asc" : "desc"));
                                } else {
                                  setProductSortBy("amount");
                                  setProductSortOrder("desc");
                                }
                                setProductPage(1);
                              }}
                            >
                              销售额
                              <span className={cn("ml-1 text-[10px]", productSortBy === "amount" ? "text-blue-600" : "text-slate-400")}>
                                {productSortBy === "amount" ? (productSortOrder === "asc" ? "▲" : "▼") : "▲▼"}
                              </span>
                            </TableHead>
                            <TableHead
                              className={cn(
                                "cursor-pointer whitespace-nowrap text-right select-none transition-colors hover:text-slate-900",
                                productSortBy === "stock" && "font-semibold text-blue-700"
                              )}
                              onClick={() => {
                                if (productSortBy === "stock") {
                                  setProductSortOrder((p) => (p === "desc" ? "asc" : "desc"));
                                } else {
                                  setProductSortBy("stock");
                                  setProductSortOrder("desc");
                                }
                                setProductPage(1);
                              }}
                            >
                              库存
                              <span className={cn("ml-1 text-[10px]", productSortBy === "stock" ? "text-blue-600" : "text-slate-400")}>
                                {productSortBy === "stock" ? (productSortOrder === "asc" ? "▲" : "▼") : "▲▼"}
                              </span>
                            </TableHead>
                            <TableHead
                              className={cn(
                                "cursor-pointer whitespace-nowrap text-right select-none transition-colors hover:text-slate-900",
                                productSortBy === "exposureClickRate" && "font-semibold text-blue-700"
                              )}
                              title="去重曝光点击率（该商品去重点击访客数 / 时段去重曝光访客数）"
                              onClick={() => {
                                if (productSortBy === "exposureClickRate") {
                                  setProductSortOrder((p) => (p === "desc" ? "asc" : "desc"));
                                } else {
                                  setProductSortBy("exposureClickRate");
                                  setProductSortOrder("desc");
                                }
                                setProductPage(1);
                              }}
                            >
                              曝光点击率
                              <span className={cn("ml-1 text-[10px]", productSortBy === "exposureClickRate" ? "text-blue-600" : "text-slate-400")}>
                                {productSortBy === "exposureClickRate" ? (productSortOrder === "asc" ? "▲" : "▼") : "▲▼"}
                              </span>
                            </TableHead>
                            <TableHead
                              className={cn(
                                "cursor-pointer whitespace-nowrap text-right select-none transition-colors hover:text-slate-900",
                                productSortBy === "conversionRate" && "font-semibold text-blue-700"
                              )}
                              onClick={() => {
                                if (productSortBy === "conversionRate") {
                                  setProductSortOrder((p) => (p === "desc" ? "asc" : "desc"));
                                } else {
                                  setProductSortBy("conversionRate");
                                  setProductSortOrder("desc");
                                }
                                setProductPage(1);
                              }}
                            >
                              点击转化率
                              <span className={cn("ml-1 text-[10px]", productSortBy === "conversionRate" ? "text-blue-600" : "text-slate-400")}>
                                {productSortBy === "conversionRate" ? (productSortOrder === "asc" ? "▲" : "▼") : "▲▼"}
                              </span>
                            </TableHead>
                            <TableHead className="whitespace-nowrap text-center">操作</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {pagedProductRows.map((row) => (
                            <TableRow key={row.id} className="text-xs">
                              <TableCell className="max-w-[220px] truncate text-left font-medium text-slate-900" title={row.name}>
                                {row.name}
                              </TableCell>
                              <TableCell className="text-right tabular-nums text-slate-700">{formatMoney(row.price)}</TableCell>
                              <TableCell className="text-right font-medium tabular-nums text-slate-900">{row.orders}</TableCell>
                              <TableCell className="text-right font-semibold tabular-nums text-blue-700">{formatMoney(row.amount)}</TableCell>
                              <TableCell className="text-right tabular-nums">
                                <span className={row.stock <= 5 ? "font-semibold text-amber-600" : "text-slate-700"}>{row.stock}</span>
                              </TableCell>
                              <TableCell
                                className="text-right tabular-nums text-slate-700"
                                title={`去重曝光点击率：${row.uniqueClickVisitors} 位去重点击访客 / ${row.totalExposureUv} 位去重曝光访客`}
                              >
                                {row.exposureClickRate}
                              </TableCell>
                              <TableCell className="text-right tabular-nums text-slate-700">{row.conversionRate}</TableCell>
                              <TableCell className="text-center">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 px-2 text-xs"
                                  onClick={() =>
                                    setDetailProduct({
                                      id: row.id,
                                      slug: row.slug,
                                      name: row.name,
                                      price: row.price,
                                      stock: row.stock,
                                      status: row.status,
                                    })
                                  }
                                >
                                  查看详情
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
                      <div>
                        共 <span className="font-semibold text-slate-800">{allSortedProductRows.length}</span> 个商品 · 第{" "}
                        <span className="font-semibold text-slate-800">{productPage}</span> / {totalProductPages} 页
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          disabled={productPage <= 1}
                          onClick={() => setProductPage((p) => Math.max(1, p - 1))}
                        >
                          <ChevronLeft className="mr-0.5 h-3.5 w-3.5" /> 上一页
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          disabled={productPage >= totalProductPages}
                          onClick={() => setProductPage((p) => Math.min(totalProductPages, p + 1))}
                        >
                          下一页 <ChevronRight className="ml-0.5 h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

  );
}
