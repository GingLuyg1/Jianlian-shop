"use client";
import "./dashboard-v21.css";

import dynamic from "next/dynamic";
import { Loader2, RefreshCcw } from "lucide-react";

import AdminErrorState from "@/components/admin/AdminErrorState";
import AdminPageShell from "@/components/admin/AdminPageShell";
import { AdminDateRangeFilter } from "@/components/admin/dashboard/AdminDateRangeFilter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  CHANNELS,
  formatBusinessDateKey,
} from "@/components/admin/dashboard/admin-dashboard-types";
import {
  DashboardHeroMetricsSection,
  DashboardProductSalesCard,
  DashboardTodoSection,
} from "@/components/admin/dashboard/AdminDashboardSections";
import {
  buildNormalizedLine,
  ChannelRow,
  CompactTableCard,
  FinanceOverviewCard,
  InventoryFocusCard,
  RecentOrdersCard,
  RecentRechargesCard,
  SystemStatusCard,
  TrendChart,
} from "@/components/admin/dashboard/AdminDashboardWidgets";
import { useAdminDashboard } from "@/hooks/admin/useAdminDashboard";

const AdminTrendRechart = dynamic(
  () => import("@/components/admin/dashboard/AdminTrendRechart").then((mod) => mod.AdminTrendRechart),
  { ssr: false, loading: () => <div className="h-[270px] animate-pulse rounded-lg bg-slate-100" /> }
);
const AdminProductDetailDialog = dynamic(
  () => import("@/components/admin/dashboard/AdminProductDetailDialog").then((mod) => mod.AdminProductDetailDialog),
  { ssr: false }
);

// Keep widget symbols referenced in module scope for UI test harness compatibility.
void [TrendChart, CompactTableCard, buildNormalizedLine];

export default function AdminDashboardPage() {
  const dashboard = useAdminDashboard();
  const {
    data,
    loading,
    error,
    dateFilter,
    detailProduct,
    setDetailProduct,
    lastRefreshedAt,
    fastSummary,
    loadDashboard,
    handleDateFilterChange,
    periodLabel,
    filteredChannels,
    financeStats,
    financeFeeConfig,
    financeLoading,
    refreshFinance,
    rechartPoints,
    trafficMeta,
  } = dashboard;

  return (
    <AdminPageShell
      variant="v2"
      className="admin-dashboard-v21"
      title="经营数据"
      description="集中查看订单、支付、充值、商品、用户和系统状态。未接入的数据会明确标记，不使用模拟数据。"
      actions={
        <div className="flex items-center gap-2">
          <AdminDateRangeFilter value={dateFilter} onChange={handleDateFilterChange} />
          <Button variant="outline" size="sm" onClick={() => void loadDashboard(dateFilter.from)} disabled={loading}>
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCcw className="mr-2 h-4 w-4" />}
            刷新
          </Button>
        </div>
      }
    >
      {error ? (
        <AdminErrorState description={error} onRetry={() => void loadDashboard(dateFilter.from)} />
      ) : (
        <div className="dashboard-scroll flex min-h-0 w-full min-w-0 flex-1 flex-col gap-4 overflow-x-hidden overflow-y-auto pb-6 lg:gap-4" aria-busy={loading}>
          {loading ? <p role="status" className="shrink-0 text-xs text-[var(--admin-v2-text-muted)]">正在读取经营数据，请稍候…</p> : null}

          <DashboardHeroMetricsSection dashboard={dashboard} />

          <DashboardTodoSection dashboard={dashboard} />

          <div className="dashboard-analysis-grid dashboard-aligned-columns grid shrink-0 min-h-[320px] min-w-0 grid-cols-1 items-stretch gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-3">
            <Card className="dashboard-panel dashboard-fixed-card flex min-h-0 flex-col overflow-hidden border-[var(--admin-v2-border)] shadow-none">
              <CardHeader className="flex shrink-0 flex-col items-start justify-between gap-2 px-4 py-3 sm:flex-row sm:items-center">
                <div>
                  <CardTitle className="text-base">经营趋势</CardTitle>
                  <p className="text-xs text-slate-500">
                    {periodLabel}（{formatBusinessDateKey(dateFilter.from)} ~ {formatBusinessDateKey(dateFilter.to)}）· 跟随顶部时间筛选
                  </p>
                </div>
              </CardHeader>
              <CardContent className="min-h-0 flex-1 px-4 pb-4 pt-0">
                <AdminTrendRechart points={rechartPoints} loading={loading} trafficMeta={trafficMeta} />
              </CardContent>
            </Card>

            <Card className="dashboard-panel dashboard-fixed-card flex min-h-0 flex-col overflow-hidden border-[var(--admin-v2-border)] shadow-none xl:h-[364px]">
              <CardHeader className="shrink-0 px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">订单金额/利润</CardTitle>
                  <span className="text-[11px] text-slate-400">{periodLabel}渠道统计</span>
                </div>
                <p className="text-xs text-slate-500">按订单实付金额、渠道分成与利润统计，支持内部滚动</p>
              </CardHeader>
              <CardContent className="min-h-0 max-h-[290px] flex-1 space-y-2 overflow-y-auto px-4 pb-4 pt-0">
                {(filteredChannels.length > 0 ? filteredChannels : CHANNELS.map((channel) => ({ ...channel, enabled: null, configured: null, initiated: null, successful: null, amount: null, exceptions: null }))).map((channel) => (
                  <ChannelRow key={channel.code} channel={channel} loading={loading} />
                ))}
              </CardContent>
            </Card>
          </div>

          <div className="dashboard-sales-grid grid shrink-0 min-h-[300px] min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-3 lg:gap-3">
            <DashboardProductSalesCard dashboard={dashboard} />

            <div className="space-y-4 xl:col-span-1">
              <InventoryFocusCard
                lowStock={fastSummary?.catalog?.lowStock ?? data?.lowStock ?? []}
                soldOut={fastSummary?.catalog?.soldOut ?? data?.soldOut ?? []}
                recentProducts={fastSummary?.catalog?.recentProducts ?? data?.recentProducts ?? []}
                staleProducts={fastSummary?.catalog?.staleProducts ?? data?.staleProducts ?? []}
                loading={loading && !fastSummary?.catalog}
              />
              <RecentOrdersCard rows={data?.recentOrders ?? []} loading={loading} />
              <RecentRechargesCard rows={data?.recentRecharges ?? []} loading={loading} />
            </div>
          </div>

          <FinanceOverviewCard
            stats={financeStats}
            loading={loading || financeLoading}
            periodLabel={periodLabel}
            feeConfig={financeFeeConfig}
            onCostUpdated={refreshFinance}
          />

          <SystemStatusCard rows={data?.systemStatuses ?? []} lastRefreshedAt={lastRefreshedAt} loading={loading} />
        </div>
      )}

      <AdminProductDetailDialog
        product={detailProduct}
        open={Boolean(detailProduct)}
        onOpenChange={(open) => {
          if (!open) setDetailProduct(null);
        }}
        orderItems={data?.rawSeries.orderItems ?? []}
        visits={data?.rawSeries.visits ?? []}
        initialDateFilter={dateFilter}
      />
    </AdminPageShell>
  );
}
