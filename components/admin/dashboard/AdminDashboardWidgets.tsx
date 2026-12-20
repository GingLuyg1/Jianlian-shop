"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { currentDashboardStatus } from "@/lib/admin/dashboard-health";
import { ArrowRight, Database, ExternalLink, Lock, PencilLine } from "lucide-react";
import { statusLabel } from "@/lib/admin/display-labels";
import AdminEmptyState from "@/components/admin/AdminEmptyState";
import { ProductCostEditorDialog } from "@/components/admin/finance/ProductCostEditorDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getOrderStatusLabel, getPaymentStatusLabel } from "@/lib/orders/order-status";
import type { AdminProduct } from "@/lib/supabase/admin-catalog";
import type { FinanceCostSummary, FinanceProductCostRow } from "@/lib/admin/finance-cost";
import type { FinanceChannelFeeConfig } from "@/lib/finance/channel-fee-config";
import { cn } from "@/lib/utils";
import {
  formatDateTime,
  formatMoney,
  formatNumber,
  formatPercent,
  NOT_CONNECTED,
  type ChannelStat,
  type DashboardOrder,
  type DashboardRecharge,
  type MetricValue,
  type ProductRank,
  type SystemStatus,
  type TodoItem,
  type TrendMetricKey,
  type TrendPoint,
} from "@/components/admin/dashboard/admin-dashboard-types";

export function QuickLink({ href, label }: { href: string; label: string }) {
  return (
    <Button asChild variant="outline" size="sm" className="hidden lg:inline-flex">
      <Link href={href}>{label}</Link>
    </Button>
  );
}

export function TrendChart({ points, loading }: { points: TrendPoint[]; loading: boolean }) {
  const [selectedMetricKeys, setSelectedMetricKeys] = useState<TrendMetricKey[]>([
    "payAmount",
    "orderCount",
    "visitors",
    "views",
  ]);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  if (loading) return <div className="h-full min-h-[220px] animate-pulse rounded-[var(--admin-v2-surface-radius)] bg-[var(--admin-v2-surface-muted)]" />;
  if (points.length === 0) return <AdminEmptyState title="暂无趋势数据" description="有真实订单、充值或访问记录后会显示趋势。" />;

  const series: ReadonlyArray<{
    key: TrendMetricKey;
    label: string;
    color: string;
    values: Array<number | null>;
    format: (val: number | null) => string;
  }> = [
    { key: "payAmount", label: "支付金额", color: "#2563eb", values: points.map((point) => point.payAmount), format: formatMoney },
    { key: "rechargeAmount", label: "充值金额", color: "#0ea5e9", values: points.map((point) => point.rechargeAmount), format: formatMoney },
    { key: "orderCount", label: "订单数量", color: "#6366f1", values: points.map((point) => point.orderCount), format: (value: number | null) => value === null ? "—" : `${Math.trunc(value).toLocaleString("zh-CN")} 单` },
    { key: "visitors", label: "访客数量", color: "#0d9488", values: points.map((point) => point.visitors), format: (value: number | null) => value === null ? "—" : `${Math.trunc(value).toLocaleString("zh-CN")} 人` },
    { key: "views", label: "访问量", color: "#64748b", values: points.map((point) => point.views), format: (value: number | null) => value === null ? "—" : `${Math.trunc(value).toLocaleString("zh-CN")} PV` },
  ];
  const chartWidth = 720;
  const chartHeight = 220;
  const padding = { top: 24, right: 16, bottom: 30, left: 16 };
  const chartSeries = series.map((item) => ({
    ...item,
    ...buildNormalizedLine(item.values, chartWidth, chartHeight, padding),
  }));
  const selectedSeries = chartSeries.filter((item) => selectedMetricKeys.includes(item.key));
  const labelStep = Math.max(1, Math.ceil(points.length / 6));
  const inspectionIndex = Math.min(points.length - 1, Math.max(0, activeIndex ?? points.length - 1));
  const activePoint = activeIndex !== null ? points[inspectionIndex] : null;
  const activeX = activeIndex !== null
    ? padding.left + (inspectionIndex / Math.max(points.length - 1, 1)) * (chartWidth - padding.left - padding.right)
    : null;

  const toggleMetric = (key: TrendMetricKey) => {
    setSelectedMetricKeys((current) => {
      if (!current.includes(key)) return [...current, key];
      if (current.length === 1) return current;
      return current.filter((item) => item !== key);
    });
  };

  return (
    <div className="flex min-h-[220px] min-w-0 flex-col">
      <div className="mb-2 flex flex-wrap gap-1.5" aria-label="经营趋势指标">
        {series.map((item) => {
          const selected = selectedMetricKeys.includes(item.key);
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={selected}
              onClick={() => toggleMetric(item.key)}
              className={cn(
                "inline-flex h-11 items-center gap-1.5 rounded-[var(--admin-v2-control-radius)] border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-v2-primary)] sm:h-8",
                selected
                  ? "border-[var(--admin-v2-border)] bg-white text-[var(--admin-v2-text-secondary)]"
                  : "border-transparent bg-[var(--admin-v2-surface-muted)] text-[var(--admin-v2-text-muted)] opacity-60",
              )}
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: selected ? item.color : "#cbd5e1" }} aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>
      <div className="relative shrink-0 overflow-hidden rounded-[var(--admin-v2-surface-radius)] border border-[var(--admin-v2-border)] bg-white px-2 py-2">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="h-[200px] w-full touch-pan-y sm:h-[240px]"
          preserveAspectRatio="none"
          role="img"
          aria-label="支付、充值、订单与访问综合趋势折线图"
          onPointerMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            const viewBoxX = ((event.clientX - rect.left) / Math.max(rect.width, 1)) * chartWidth;
            const ratio = Math.min(1, Math.max(0, (viewBoxX - padding.left) / (chartWidth - padding.left - padding.right)));
            setActiveIndex(Math.round(ratio * Math.max(points.length - 1, 0)));
          }}
          onPointerLeave={() => setActiveIndex(null)}
        >
          {[0.25, 0.5, 0.75].map((ratio) => {
            const y = padding.top + ratio * (chartHeight - padding.top - padding.bottom);
            return <path key={ratio} d={`M${padding.left} ${y} H${chartWidth - padding.right}`} stroke="#e2e8f0" strokeDasharray="3 4" strokeWidth="1" />;
          })}
          {activeX !== null ? <path d={`M${activeX} ${padding.top} V${chartHeight - padding.bottom}`} stroke="#94a3b8" strokeDasharray="3 3" strokeWidth="1" /> : null}
          {selectedSeries.flatMap((item) => item.paths.map((path, index) => (
            <path key={`${item.key}-${index}`} d={path} fill="none" stroke={item.color} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
          )))}
          {selectedSeries.flatMap((item) => item.points.map((point, index) => point ? (
            <circle key={`${item.key}-${index}`} cx={point.x} cy={point.y} r={index === activeIndex ? "4" : "2.5"} fill={item.color} stroke="white" strokeWidth="1.25">
              <title>{`${points[index].date} · ${item.label} ${item.format(item.values[index])}`}</title>
            </circle>
          ) : null))}
          {points.map((point, index) => {
            if (index !== 0 && index !== points.length - 1 && index % labelStep !== 0) return null;
            const x = padding.left + (index / Math.max(points.length - 1, 1)) * (chartWidth - padding.left - padding.right);
            return <text key={point.date} x={x} y={chartHeight - 7} textAnchor={index === 0 ? "start" : index === points.length - 1 ? "end" : "middle"} fill="#64748b" fontSize="10" className="hidden sm:block">{point.date.slice(5)}</text>;
          })}
        </svg>
        {activePoint && activeX !== null ? (
          <div
            className={cn(
              "pointer-events-none absolute top-3 z-10 hidden min-w-[180px] rounded-[var(--admin-v2-control-radius)] border border-[var(--admin-v2-border)] bg-white p-2.5 text-xs shadow-lg sm:block",
              activeIndex !== null && activeIndex >= points.length / 2 ? "-translate-x-[calc(100%+8px)]" : "translate-x-2",
            )}
            style={{ left: `${(activeX / chartWidth) * 100}%` }}
            role="tooltip"
          >
            <div className="mb-1.5 font-semibold text-[var(--admin-v2-text-primary)]">{activePoint.date}</div>
            <div className="space-y-1 text-[var(--admin-v2-text-secondary)]">
              {selectedSeries.map((item) => (
                <div key={item.key} className="flex items-center justify-between gap-4">
                  <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />{item.label}</span>
                  <span className="font-medium tabular-nums text-[var(--admin-v2-text-primary)]">{item.format(item.values[inspectionIndex])}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      <div className="mt-1 flex justify-between text-xs text-[var(--admin-v2-text-muted)] sm:hidden" aria-hidden="true">
        <span>{points[0].date.slice(5)}</span><span>{points[Math.floor((points.length - 1) / 2)].date.slice(5)}</span><span>{points[points.length - 1].date.slice(5)}</span>
      </div>
      <label className="mt-3 text-xs text-[var(--admin-v2-text-muted)]">
        查看每日数据（拖动或使用方向键）
        <input type="range" min={0} max={points.length - 1} value={inspectionIndex} onChange={(event) => setActiveIndex(Number(event.target.value))} aria-label="查看趋势日期" aria-valuetext={points[inspectionIndex].date} className="block h-11 w-full accent-blue-600" />
      </label>
      <div className="grid grid-cols-2 gap-2 rounded-lg bg-[var(--admin-v2-surface-muted)] p-3 text-xs" aria-live="polite">
        <div className="col-span-2 font-medium">{points[inspectionIndex].date}</div>
        {selectedSeries.map((item) => <div key={item.key} className="min-w-0"><span className="text-[var(--admin-v2-text-muted)]">{item.label}</span><div className="break-words font-semibold tabular-nums">{item.format(item.values[inspectionIndex])}</div></div>)}
      </div>
    </div>
  );
}

export function buildNormalizedLine(
  values: Array<number | null>,
  width: number,
  height: number,
  padding: { top: number; right: number; bottom: number; left: number },
) {
  const finiteValues = values.filter((value): value is number => value !== null && Number.isFinite(value));
  if (finiteValues.length === 0) return { paths: [] as string[], points: values.map(() => null) as Array<{ x: number; y: number } | null> };

  const min = Math.min(...finiteValues);
  const max = Math.max(...finiteValues);
  const range = max - min || 1;
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const points = values.map((value, index) => {
    if (value === null || !Number.isFinite(value)) return null;
    return {
      x: padding.left + (index / Math.max(values.length - 1, 1)) * plotWidth,
      y: padding.top + (1 - (value - min) / range) * plotHeight,
    };
  });
  const paths: string[] = [];
  let currentPath = "";
  points.forEach((point) => {
    if (!point) {
      if (currentPath) paths.push(currentPath);
      currentPath = "";
      return;
    }
    currentPath += `${currentPath ? " L" : "M"}${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
  });
  if (currentPath) paths.push(currentPath);
  return { paths, points };
}

export function ChannelRow({ channel, loading }: { channel: ChannelStat; loading: boolean }) {
  const statusText = channel.configured === null ? NOT_CONNECTED : channel.enabled ? "已启用" : channel.configured ? "已停用" : "未配置";
  const successRate = formatPercent(channel.successful, channel.initiated);
  return (
    <Link href={`/admin/payments?channel=${channel.code}`} className="block rounded-lg border border-slate-200 bg-white p-2.5 transition-colors hover:border-blue-300 hover:bg-blue-50/40">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold text-slate-900">{channel.label}</span>
          <Badge
            variant="outline"
            className={cn(
              "h-5 shrink-0 border px-1.5 text-[10px] font-medium",
              channel.enabled
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-slate-200 bg-slate-100 text-slate-600"
            )}
          >
            {loading ? "加载中" : statusText}
          </Badge>
        </div>
        <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">
          {formatMoney(channel.amount)}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-4 gap-1.5 text-center text-[11px]">
        <div className="rounded bg-slate-50 px-1.5 py-1">
          <div className="text-[10px] text-slate-500">发起</div>
          <div className="font-semibold tabular-nums text-slate-800">{formatNumber(channel.initiated)}</div>
        </div>
        <div className="rounded bg-slate-50 px-1.5 py-1">
          <div className="text-[10px] text-slate-500">成功</div>
          <div className="font-semibold tabular-nums text-slate-800">{formatNumber(channel.successful)}</div>
        </div>
        <div className="rounded bg-slate-50 px-1.5 py-1">
          <div className="text-[10px] text-slate-500">成功率</div>
          <div className="font-semibold tabular-nums text-slate-800">{successRate}</div>
        </div>
        <div className="rounded bg-slate-50 px-1.5 py-1">
          <div className="text-[10px] text-slate-500">异常</div>
          <div className={cn("font-semibold tabular-nums", Number(channel.exceptions) > 0 ? "text-red-600" : "text-slate-800")}>
            {formatNumber(channel.exceptions)}
          </div>
        </div>
      </div>
    </Link>
  );
}

export function MiniStat({ label, value, danger }: { label: string; value: MetricValue; danger?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg bg-[var(--admin-v2-surface-muted)] px-2 py-2">
      <div className="text-xs text-[var(--admin-v2-text-muted)]">{label}</div>
      <div className={`break-words text-sm font-semibold tabular-nums ${danger && Number(value) > 0 ? "text-red-600" : "text-slate-900"}`}>
        {formatNumber(value)}
      </div>
    </div>
  );
}

export function TodoLink({ item }: { item: TodoItem }) {
  const urgent = Number(item.value ?? 0) > 0;
  return (
    <Link href={item.href} className={`min-h-[64px] cursor-pointer bg-white px-3 py-2 transition-colors hover:bg-[var(--admin-v2-selected)] focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--admin-v2-primary)] ${urgent ? "text-[var(--admin-v2-danger-foreground)]" : "text-[var(--admin-v2-text-muted)]"}`}>
      <div className="truncate text-xs">{item.label}</div>
      <div className={`mt-0.5 text-lg font-semibold leading-6 ${urgent ? "text-[var(--admin-v2-danger-foreground)]" : "text-[var(--admin-v2-text-secondary)]"}`}>{item.value ?? NOT_CONNECTED}</div>
    </Link>
  );
}

export function ProductListCard({ title, rows, type, loading }: { title: string; rows: ProductRank[]; type: "sales" | "amount"; loading: boolean }) {
  return (
    <Card className="dashboard-panel dashboard-fixed-card flex min-h-0 flex-col overflow-hidden border-[var(--admin-v2-border)] shadow-none">
      <CardHeader className="shrink-0 px-4 py-3">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="min-h-0 flex-1 overflow-auto px-4 pb-4 pt-0">
        {loading ? <ListSkeleton /> : rows.length === 0 ? (
          <AdminEmptyState title="暂无销量数据" description="订单明细产生后会显示真实排行。" className="min-h-[180px]" />
        ) : (
          <div className="space-y-2">
            {rows.map((row, index) => (
              <Link key={row.id} href={`/admin/products?search=${encodeURIComponent(row.name)}`} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm hover:bg-slate-50">
                <div className="min-w-0">
                  <div className="break-words font-medium text-slate-900 sm:truncate" title={row.name}>{index + 1}. {row.name}</div>
                  <div className="text-xs text-slate-500">库存 {row.stock} · {statusLabel(row.status)}</div>
                </div>
                <div className="shrink-0 text-right text-sm font-semibold text-slate-950">
                  {type === "sales" ? `${row.sales} 件` : formatMoney(row.amount)}
                </div>
              </Link>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function InventoryFocusCard({
  lowStock,
  soldOut,
  recentProducts,
  staleProducts,
  loading,
}: {
  lowStock: AdminProduct[];
  soldOut: AdminProduct[];
  recentProducts: AdminProduct[];
  staleProducts: AdminProduct[];
  loading: boolean;
}) {
  const groups = [
    { label: "低库存", rows: lowStock },
    { label: "售罄", rows: soldOut },
    { label: "最近新增", rows: recentProducts },
    { label: "长期未售", rows: staleProducts },
  ];
  return (
    <Card className="dashboard-panel dashboard-fixed-card flex min-h-0 flex-col overflow-hidden border-[var(--admin-v2-border)] shadow-none">
      <CardHeader className="shrink-0 px-4 py-3">
        <CardTitle className="text-base">商品经营</CardTitle>
      </CardHeader>
      <CardContent className="min-h-0 flex-1 overflow-auto px-4 pb-4 pt-0">
        {loading ? <ListSkeleton /> : (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
            {groups.map((group) => (
              <div key={group.label} className="rounded-xl border p-3">
                <div className="mb-2 flex items-center justify-between">
                  <div className="text-sm font-semibold text-slate-900">{group.label}</div>
                  <Link href="/admin/products" className="text-xs text-orange-600">查看全部</Link>
                </div>
                {group.rows.length === 0 ? (
                  <div className="py-4 text-center text-xs text-slate-400">暂无数据</div>
                ) : group.rows.slice(0, 3).map((product) => (
                  <Link key={product.id} href={`/admin/products?search=${encodeURIComponent(product.slug)}`} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                    <span className="truncate text-slate-700">{product.name}</span>
                    <span className="shrink-0 text-slate-500">{product.stock}</span>
                  </Link>
                ))}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function RecentOrdersCard({ rows, loading }: { rows: DashboardOrder[]; loading: boolean }) {
  return (
    <CompactTableCard
      title="最近订单"
      loading={loading}
      emptyTitle="暂无订单"
      headers={["时间", "订单号", "商品名称", "金额", "状态"]}
      rows={rows.slice(0, 7).map((order) => [
        formatDateTime(order.created_at),
        order.order_no,
        order.product_name || (order as any).order_items?.map((i: any) => i.product_name).filter(Boolean).join("、") || "数字商品",
        formatMoney(order.total_amount),
        `${getPaymentStatusLabel(order.payment_status as any)} / ${getOrderStatusLabel(order.status as any)}`,
      ])}
      minRows={7}
      href="/admin/orders"
    />
  );
}

export function RecentRechargesCard({ rows, loading }: { rows: DashboardRecharge[]; loading: boolean }) {
  return (
    <CompactTableCard
      title="最近充值"
      loading={loading}
      emptyTitle="暂无充值"
      headers={["时间", "充值单号", "用户", "金额", "渠道", "状态"]}
      minRows={7}
      rows={rows.slice(0, 7).map((row) => [
        formatDateTime(row.created_at),
        row.recharge_no,
        row.user_email ?? "—",
        formatMoney(row.amount),
        row.channel_name ?? (row.channel_code ? statusLabel(row.channel_code) : "—"),
        statusLabel(row.status),
      ])}
      href="/admin/recharges"
    />
  );
}

export function CompactTableCard({
  title,
  loading,
  emptyTitle,
  headers,
  rows,
  minRows = 0,
  href,
}: {
  title: string;
  loading: boolean;
  emptyTitle: string;
  headers: string[];
  rows: string[][];
  minRows?: number;
  href: string;
}) {
  return (
    <Card className="dashboard-panel dashboard-fixed-card flex min-h-0 flex-col overflow-hidden border-[var(--admin-v2-border)] shadow-none">
      <CardHeader className="flex shrink-0 flex-row items-center justify-between px-4 py-3">
        <CardTitle className="text-base">{title}</CardTitle>
        <Link href={href} className="inline-flex items-center text-xs text-orange-600">
          查看全部 <ArrowRight className="ml-1 h-3 w-3" />
        </Link>
      </CardHeader>
      <CardContent className="min-h-0 flex-1 overflow-auto px-4 pb-4 pt-0">
        {loading ? <ListSkeleton /> : rows.length === 0 ? (
          <AdminEmptyState title={emptyTitle} description="有真实数据后会显示在这里。" className="min-h-[180px]" />
        ) : (
          <>
          <div className="space-y-3 md:hidden">
            {rows.slice(0, 7).map((row, index) => <dl key={`${title}-mobile-${index}`} className="rounded-[var(--admin-v2-control-radius)] border border-[var(--admin-v2-border)] p-3">
              {row.map((cell, cellIndex) => <div key={headers[cellIndex]} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2 py-1 text-sm">
                <dt className="text-[var(--admin-v2-text-muted)]">{headers[cellIndex]}</dt>
                <dd className="min-w-0 break-all text-[var(--admin-v2-text-primary)]">{cell}</dd>
              </div>)}
            </dl>)}
          </div>
          <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                {headers.map((header) => (
                  <TableHead key={header} className="h-8 whitespace-nowrap text-xs">{header}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice(0, 7).map((row, index) => (
                <TableRow key={`${title}-${index}`}>
                  {row.map((cell, cellIndex) => (
                    <TableCell key={`${title}-${index}-${cellIndex}`} title={cell} className="h-9 max-w-[160px] truncate whitespace-nowrap py-2 text-xs">
                      {cell}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
              {Array.from({ length: Math.max(0, minRows - rows.length) }, (_, index) => (
                <TableRow key={`empty-${index}`} aria-label={rows.length === 0 && index === 0 ? emptyTitle : "空行"}>
                  {headers.map((header, column) => <TableCell key={header} className="h-9 whitespace-nowrap py-2 text-xs text-slate-400">{rows.length === 0 && index === 0 && column === 0 ? emptyTitle : "—"}</TableCell>)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function formatFeeRatePct(rate: number): string {
  const pct = Number((rate * 100).toFixed(2));
  return `${pct}%`;
}

export function FinanceOverviewCard({
  stats,
  loading,
  periodLabel,
  feeConfig,
  onCostUpdated,
}: {
  stats: FinanceCostSummary;
  loading: boolean;
  periodLabel: string;
  feeConfig?: FinanceChannelFeeConfig | null;
  onCostUpdated?: () => void | Promise<void>;
}) {
  const [editingCostRow, setEditingCostRow] = useState<FinanceProductCostRow | null>(null);
  return (
    <Card className="dashboard-panel shrink-0 overflow-hidden border-[var(--admin-v2-border)] shadow-none">
      <CardHeader className="flex flex-col items-start justify-between gap-2 px-4 py-3 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <CardTitle className="text-base">财务与成本对账看板</CardTitle>
            <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
              {periodLabel}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            营收核算、上游真实采购成本与 SKU 供货底价核算、毛利率及第三方支付通道成本（仅管理员后台可见）
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="default" size="sm" className="h-7 text-xs bg-blue-600 text-white hover:bg-blue-700">
            <Link href="/admin/finance" className="inline-flex items-center gap-1">
              进入财务独立看板 <ExternalLink className="h-3 w-3" />
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm" className="h-7 text-xs">
            <Link href="/admin/payments">支付对账服务</Link>
          </Button>
          <Button asChild variant="outline" size="sm" className="h-7 text-xs">
            <Link href="/admin/balance-ledger">余额流水</Link>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 px-4 pb-4 pt-0">
        {loading ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-20 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
              <div className="text-xs text-slate-500">去重实收现金流入</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-slate-900">
                {formatMoney(stats.revenue)}
              </div>
              <div className="mt-1 text-[10px] text-slate-400">
                GMV {formatMoney(stats.gmv)} − 余额支付 {formatMoney(stats.balancePaidAmount)} + 成功充值 {formatMoney(stats.recharge)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
              <div className="text-xs text-slate-500">已售商品采购成本</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-slate-900">
                {formatMoney(stats.totalCost)}
              </div>
              <div className="mt-1 text-[10px] text-slate-400">
                {stats.unconfiguredCostItemCount > 0
                  ? `含 ${stats.unconfiguredCostItemCount} 款未填成本商品`
                  : "按上游实际采购价 / SKU 底价核算"}
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
              <div className="text-xs font-medium text-emerald-800">预估商品毛利</div>
              <div className={cn("mt-1 text-lg font-bold tabular-nums", stats.grossProfit < 0 ? "text-rose-600" : "text-emerald-700")}>
                {formatMoney(stats.grossProfit)}
              </div>
              <div className="mt-1 text-[10px] text-emerald-600/80">
                订单 GMV - 商品采购成本
              </div>
            </div>

            <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3">
              <div className="text-xs font-medium text-blue-800">综合毛利率</div>
              <div className={cn("mt-1 text-lg font-bold tabular-nums", stats.grossMarginNumber < 0 ? "text-rose-600" : "text-blue-700")}>
                {stats.grossMargin}
              </div>
              <div className="mt-1 text-[10px] text-blue-600/80">
                商品毛利 / 订单 GMV
              </div>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3">
              <div className="flex items-center justify-between gap-1 text-xs font-medium text-amber-800">
                <span>通道与提现损耗</span>
                <span className="inline-flex items-center gap-0.5 rounded bg-amber-100/80 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                  <Lock className="h-2.5 w-2.5" />
                  按单锁价
                </span>
              </div>
              <div className={cn("mt-1 text-lg font-bold tabular-nums", stats.gatewayFee < 0 ? "text-emerald-700" : "text-amber-700")}>
                {stats.gatewayFee < 0 ? `盈余 +${formatMoney(Math.abs(stats.gatewayFee))}` : formatMoney(stats.gatewayFee)}
              </div>
              <div className="mt-1 text-[10px] text-amber-600/80">
                {(() => {
                  const aliEff = feeConfig?.channels?.alipay?.effectiveLossRate ?? 0.01;
                  const wxEff = feeConfig?.channels?.wechat?.effectiveLossRate ?? 0.01;
                  const aliLabel = aliEff < 0 ? `我吃${formatFeeRatePct(Math.abs(aliEff))}` : `我出${formatFeeRatePct(aliEff)}`;
                  const wxLabel = wxEff < 0 ? `我吃${formatFeeRatePct(Math.abs(wxEff))}` : `我出${formatFeeRatePct(wxEff)}`;
                  return `支付宝${formatFeeRatePct(feeConfig?.channels?.alipay?.buyerRate ?? 0.03)}/开票${formatFeeRatePct(feeConfig?.channels?.alipay_invoice?.buyerRate ?? 0.08)}(${aliLabel}) · 微信${formatFeeRatePct(feeConfig?.channels?.wechat?.buyerRate ?? 0.045)}(${wxLabel})，余额/USDT ¥0`;
                })()}
              </div>
            </div>

            <div className="rounded-xl border border-emerald-300 bg-gradient-to-br from-emerald-100/50 to-white p-3">
              <div className="text-xs font-semibold text-emerald-900">预估净利润</div>
              <div className={cn("mt-1 text-lg font-bold tabular-nums", stats.netProfit < 0 ? "text-rose-600" : "text-emerald-800")}>
                {formatMoney(stats.netProfit)}
              </div>
              <div className="mt-1 text-[10px] text-emerald-700/80">
                扣除采购成本与通道手续费
              </div>
            </div>
          </div>
        )}

        {stats.productCostRows.length > 0 ? (
          <details className="group rounded-xl border border-slate-200 bg-white">
            <summary className="flex cursor-pointer items-center justify-between px-4 py-2.5 text-xs font-medium text-slate-700 select-none hover:bg-slate-50">
              <div className="flex items-center gap-2">
                <span>商品成本与毛利测算表（共 {stats.productCostRows.length} 款有销量商品）</span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">仅后台财务展示</span>
              </div>
              <span className="text-[11px] text-blue-600 group-open:hidden">展开成本明细 ▸</span>
              <span className="text-[11px] text-slate-400 hidden group-open:inline">收起 ▾</span>
            </summary>
            <div className="border-t border-slate-200 p-2 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="text-xs">
                    <TableHead className="min-w-[160px]">商品名称</TableHead>
                    <TableHead className="text-right whitespace-nowrap">成交均价</TableHead>
                    <TableHead className="text-right whitespace-nowrap">单位成本</TableHead>
                    <TableHead className="text-right whitespace-nowrap">销量</TableHead>
                    <TableHead className="text-right whitespace-nowrap">销售额</TableHead>
                    <TableHead className="text-right whitespace-nowrap">总成本</TableHead>
                    <TableHead className="text-right whitespace-nowrap">预估毛利</TableHead>
                    <TableHead className="text-right whitespace-nowrap">毛利率</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stats.productCostRows.map((row) => (
                    <TableRow key={row.id} className="text-xs">
                      <TableCell className="max-w-[220px] truncate font-medium text-slate-900" title={row.name}>
                        {row.name}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-slate-700">{formatMoney(row.price)}</TableCell>
                      <TableCell className="text-right tabular-nums text-slate-600">
                        {row.cost !== null ? (
                          <button
                            type="button"
                            disabled={!row.productId}
                            onClick={() => row.productId && setEditingCostRow(row)}
                            title={row.productId ? "点击编辑商品与规格采购成本" : "历史订单未关联商品 ID"}
                            className={cn(
                              "inline-flex items-center justify-end gap-1 rounded px-1.5 py-0.5 transition-colors",
                              row.productId
                                ? "cursor-pointer hover:bg-orange-50 hover:text-orange-700"
                                : "cursor-default"
                            )}
                          >
                            <span>{formatMoney(row.cost)}</span>
                            {row.costSource === "supplier_actual" ? (
                              <span className="rounded bg-emerald-50 px-1 py-0.5 text-[10px] text-emerald-700">实采</span>
                            ) : null}
                            {row.productId ? <PencilLine className="h-3 w-3 text-slate-400" /> : null}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!row.productId}
                            onClick={() => row.productId && setEditingCostRow(row)}
                            title={row.productId ? "点击填写商品采购成本" : "历史订单未关联商品 ID"}
                            className={cn(
                              "inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 transition-colors",
                              row.productId
                                ? "cursor-pointer hover:border-orange-300 hover:bg-orange-100 hover:text-orange-800"
                                : "cursor-default opacity-70"
                            )}
                          >
                            <span>未填成本</span>
                            {row.productId ? <PencilLine className="h-2.5 w-2.5" /> : null}
                          </button>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-medium text-slate-900">{row.quantity}</TableCell>
                      <TableCell className="text-right tabular-nums text-blue-700">{formatMoney(row.salesAmount)}</TableCell>
                      <TableCell className="text-right tabular-nums text-slate-700">{formatMoney(row.totalCost)}</TableCell>
                      <TableCell className={cn("text-right tabular-nums font-semibold", row.profit < 0 ? "text-rose-600" : "text-emerald-700")}>
                        {formatMoney(row.profit)}
                      </TableCell>
                      <TableCell className={cn("text-right tabular-nums", row.marginNumber < 0 ? "text-rose-600 font-semibold" : "text-slate-700")}>
                        {row.margin}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="mt-2 text-[10px] text-slate-400 px-2">
                🔒 说明：成本优先采纳上游供应商实际采购扣款价（标注「实采」）与 SKU 供货底价，不将前台划线原价误算为成本；点击「未填成本」或任意单位成本即可直接编辑并同步至商品管理。
              </div>
            </div>
          </details>
        ) : null}
      </CardContent>
      <ProductCostEditorDialog
        row={editingCostRow}
        onClose={() => setEditingCostRow(null)}
        onSaved={() => onCostUpdated?.()}
      />
    </Card>
  );
}

export function SystemStatusCard({ rows, lastRefreshedAt, loading }: { rows: SystemStatus[]; lastRefreshedAt: string | null; loading: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 15_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return (
    <Card className="shrink-0 overflow-hidden border-[var(--admin-v2-border)] shadow-none">
      <CardHeader className="flex flex-row items-center justify-between px-4 py-3">
        <div>
          <CardTitle className="text-base">系统运行状态</CardTitle>
          <p className="text-xs text-slate-500">最近刷新尝试 {lastRefreshedAt ?? "—"} · 本页记录各项检查最近成功时间，超过 3 分钟未更新会标记过期。</p>
        </div>
        <Database className="h-5 w-5 text-slate-400" />
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-2 px-4 pb-4 pt-0 md:grid-cols-5">
        {loading ? Array.from({ length: 10 }).map((_, index) => (
          <div key={index} className="h-14 animate-pulse rounded-xl bg-slate-100" />
        )) : rows.map((row) => (
          <StatusItem key={row.label} row={row} now={now} />
        ))}
      </CardContent>
    </Card>
  );
}

export function StatusItem({ row, now }: { row: SystemStatus; now: number }) {
  const value = currentDashboardStatus(row, now);
  const tone = value === "正常" ? "text-green-600 bg-green-50" : value === "异常" ? "text-red-600 bg-red-50" : ["部分配置", "已过期", "数据不完整"].includes(value) ? "text-orange-600 bg-orange-50" : "text-slate-500 bg-slate-100";
  const content = (
    <div className="rounded-xl border bg-white px-3 py-2">
      <div className="truncate text-xs text-slate-500">{row.label}</div>
      <div className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${tone}`}>{value}</div>
      {row.detail ? <div className="mt-1 font-mono text-xs text-slate-600">{row.detail}</div> : null}
      <div className="mt-1 text-[11px] tabular-nums text-slate-500">最近成功 {formatDateTime(row.lastSuccessAt)}</div>
    </div>
  );
  return row.href ? <Link href={row.href}>{content}</Link> : content;
}

export function ListSkeleton() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 5 }).map((_, index) => (
        <div key={index} className="h-10 animate-pulse rounded-lg bg-slate-100" />
      ))}
    </div>
  );
}
