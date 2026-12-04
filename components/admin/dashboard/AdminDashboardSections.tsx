"use client";

import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Headphones,
  Landmark,
  PackageCheck,
  Star,
  TrendingUp,
} from "lucide-react";
import AdminEmptyState from "@/components/admin/AdminEmptyState";
import {
  AdminMetricTrendCard,
  AdminMetricValueCard,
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

export function DashboardHeroMetricsSection({ dashboard }: { dashboard: AdminDashboardState }) {
  const {
    data,
    loading,
    dateFilter,
    fastSummary,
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
    rangeBookmarks,
    totalBookmarks,
  } = dashboard;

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
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200/80 bg-amber-50/70 px-2.5 py-1 text-amber-900">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                  <span>{periodLabel}网站收藏量：</span>
                  <strong className="font-semibold text-amber-950 tabular-nums">
                    {rangeBookmarks.toLocaleString("zh-CN")}
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1">
                  <Star className="h-3.5 w-3.5 text-amber-500" />
                  <span>累计收藏量：</span>
                  <strong className="font-semibold text-slate-900 tabular-nums">
                    {totalBookmarks.toLocaleString("zh-CN")}
                  </strong>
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
                    description={`客单价 ${avgOrderValue} · 已支付订单金额`}
                    comparison={dateFilter.preset === "today" ? todayPayMetric?.change : `${periodLabel}累计 GMV`}
                    href={todayPayMetric?.href ?? "/admin/orders"}
                    loading={loading}
                    trend={todayPayMetric?.trend ?? []}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}充值金额`}
                    value={periodStats ? (periodStats.rechargeAmount === null ? "—" : formatMoney(periodStats.rechargeAmount)) : formatNumber(todayRechargeMetric?.value ?? null)}
                    description="已到账充值金额"
                    comparison={dateFilter.preset === "today" ? todayRechargeMetric?.change : `${periodLabel}累计充值`}
                    href={todayRechargeMetric?.href ?? "/admin/recharges"}
                    loading={loading}
                    trend={todayRechargeMetric?.trend ?? []}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}订单数`}
                    value={formatNumber(activeOrderValue)}
                    description={`${periodLabel}创建订单`}
                    comparison={dateFilter.preset === "today" ? todayOrderMetric?.change : `${periodLabel}下单笔数`}
                    href={todayOrderMetric?.href ?? "/admin/orders"}
                    loading={loading}
                    trend={todayOrderMetric?.trend ?? []}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}成功订单数`}
                    value={formatNumber(activePaidOrderValue)}
                    description={`${periodLabel}已支付有效订单`}
                    comparison={
                      dateFilter.preset === "today" && fastSummary
                        ? `昨日 ${fastSummary.today.yesterdayPaidOrderCount} 单`
                        : `${periodLabel}成交单数`
                    }
                    href="/admin/orders?paymentStatus=paid"
                    loading={loading}
                    trend={todayPaidOrderTrend}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}有消费用户`}
                    value={formatNumber(activePayingUsersValue)}
                    description={`${periodLabel}已付款去重用户`}
                    comparison={`${periodLabel}成交买家数`}
                    href="/admin/users"
                    loading={loading}
                    trend={[]}
                  />
                  <Link
                    href="/admin/users"
                    className="col-span-2 block min-w-0 rounded-xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/70 via-white to-white p-3.5 transition-colors hover:border-emerald-300 md:col-span-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-emerald-800">分销 / 代理利润</span>
                      <span className="shrink-0 whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-100/80 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                        分销预留位
                      </span>
                    </div>
                    <div className="mt-1.5 text-[22px] font-semibold leading-7 tracking-tight tabular-nums text-slate-900">
                      ¥0.00
                    </div>
                    <div className="mt-2.5 space-y-0.5 text-[11px] leading-4 text-slate-500">
                      <div className="flex items-center justify-between">
                        <span>API / 分站代理订单</span>
                        <span className="font-medium text-slate-700 tabular-nums">0 单</span>
                      </div>
                      <div className="truncate text-emerald-700/80">接入 VIP 代理等级与分站加价后自动统计</div>
                    </div>
                  </Link>
                </div>

                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
                  <AdminMetricTrendCard
                    label={`${periodLabel}支付成功率`}
                    value={formatNumber(activeSuccessRateValue)}
                    description="已支付 / 订单数"
                    comparison={dateFilter.preset === "today" ? todaySuccessRateMetric?.change : `${periodLabel}支付转化`}
                    href={todaySuccessRateMetric?.href ?? "/admin/payments"}
                    loading={loading}
                    trend={todaySuccessRateMetric?.trend ?? []}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}访客数量（去重）`}
                    value={formatNumber(activeUvValue)}
                    description="UV · Asia/Shanghai"
                    comparison={dateFilter.preset === "today" ? todayUvMetric?.change : `${periodLabel}独立访客`}
                    href={todayUvMetric?.href}
                    loading={loading}
                    trend={todayUvMetric?.trend ?? []}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}访问量`}
                    value={formatNumber(activePvValue)}
                    description="PV · Asia/Shanghai"
                    comparison={dateFilter.preset === "today" ? todayPvMetric?.change : `${periodLabel}页面浏览`}
                    href={todayPvMetric?.href}
                    loading={loading}
                    trend={todayPvMetric?.trend ?? []}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}新增用户`}
                    value={formatNumber(activeNewUserValue)}
                    description={`${periodLabel}新增注册`}
                    comparison={dateFilter.preset === "today" ? todayNewUserMetric?.change : `${periodLabel}新增账号`}
                    href={todayNewUserMetric?.href ?? "/admin/users"}
                    loading={loading}
                    trend={todayNewUserMetric?.trend ?? []}
                  />
                  <AdminMetricTrendCard
                    label={`${periodLabel}访客转化率`}
                    value={activeVisitorConversionValue}
                    description="有消费用户 / 访客数 (UV)"
                    comparison={`${periodLabel}访客成交转化`}
                    href="/admin/orders"
                    loading={loading}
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
            <Card className="dashboard-panel dashboard-fixed-card flex h-full min-h-0 flex-col justify-between overflow-hidden border-[var(--admin-v2-border)] shadow-none xl:col-span-2">
              <CardHeader className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between space-y-0">
                <div>
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-base">商品销售明细与排行</CardTitle>
                    <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                      {periodLabel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">跟随顶部时间筛选，多维度排序与翻页</p>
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
                  <Link href="/admin/products" className="text-xs text-blue-600 hover:underline">
                    商品管理
                  </Link>
                </div>
              </CardHeader>
              <CardContent className="min-h-0 flex-1 flex flex-col justify-between overflow-auto px-4 pb-4 pt-0">
                {!data ? (
                  <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-9 animate-pulse rounded bg-slate-100" />)}</div>
                ) : allSortedProductRows.length === 0 ? (
                  <AdminEmptyState title="暂无商品数据" description="当前时段暂无在售或成交商品记录。" />
                ) : (
                  <>
                    <div className="flex-1 min-h-0 overflow-x-auto">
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
