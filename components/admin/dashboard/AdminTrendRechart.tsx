"use client";

import { useEffect, useRef, useState } from "react";
import { init, use as registerChartModules } from "echarts/core";
import { LineChart } from "echarts/charts";
import { GridComponent, TooltipComponent, AriaComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import AdminEmptyState from "@/components/admin/AdminEmptyState";
import type {
  CrawlerTrafficBreakdown,
  DistributionTrafficBreakdown,
} from "@/lib/admin/nginx-traffic-metrics";
import { cn } from "@/lib/utils";

// Apache ECharts (Apache-2.0): https://github.com/apache/echarts
registerChartModules([LineChart, GridComponent, TooltipComponent, AriaComponent, CanvasRenderer]);

export type DashboardTrendPoint = {
  date: string;
  label: string;
  payAmount: number | null;
  rechargeAmount: number | null;
  orderCount: number | null;
  paidOrderCount?: number | null;
  views: number | null;
  visitors?: number | null;
  newUsers?: number | null;
  conversionRate?: number | null;
  distributionOrders?: number | null;
  distributionAmount?: number | null;
  distributionRequests?: number | null;
  crawlerRequests?: number | null;
  distributionDetail?: DistributionTrafficBreakdown | null;
  crawlerDetail?: CrawlerTrafficBreakdown | null;
};

export type TrafficTrendMeta = {
  available: boolean;
  unavailableReason: string | null;
  retentionDays: number;
};

export type TrendMetricKey =
  | "payAmount"
  | "rechargeAmount"
  | "orderCount"
  | "paidOrderCount"
  | "views"
  | "visitors"
  | "newUsers"
  | "conversionRate"
  | "distributionOrders"
  | "distributionAmount"
  | "distributionRequests"
  | "crawlerRequests";

const SERIES: ReadonlyArray<{
  key: TrendMetricKey;
  label: string;
  color: string;
  unit: "money" | "count" | "percent";
  yAxisId: "money" | "count" | "percent";
  emphasisWidth?: number;
}> = [
  { key: "payAmount", label: "支付金额", color: "#2563eb", unit: "money", yAxisId: "money", emphasisWidth: 2.75 },
  { key: "rechargeAmount", label: "充值金额", color: "#06b6d4", unit: "money", yAxisId: "money" },
  { key: "orderCount", label: "订单数量", color: "#8b5cf6", unit: "count", yAxisId: "count" },
  { key: "paidOrderCount", label: "成功订单数", color: "#e11d48", unit: "count", yAxisId: "count" },
  { key: "visitors", label: "访客数量", color: "#f97316", unit: "count", yAxisId: "count" },
  { key: "views", label: "访问量", color: "#10b981", unit: "count", yAxisId: "count", emphasisWidth: 2.5 },
  { key: "newUsers", label: "新增用户", color: "#d946ef", unit: "count", yAxisId: "count" },
  { key: "conversionRate", label: "访客转化率", color: "#eab308", unit: "percent", yAxisId: "percent" },
  { key: "distributionOrders", label: "分销订单", color: "#84cc16", unit: "count", yAxisId: "count" },
  { key: "distributionAmount", label: "分销金额", color: "#b45309", unit: "money", yAxisId: "money" },
  { key: "distributionRequests", label: "分销请求", color: "#0f766e", unit: "count", yAxisId: "count" },
  { key: "crawlerRequests", label: "爬虫流量", color: "#6366f1", unit: "count", yAxisId: "count" },
];

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return `rgba(63, 99, 220, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return `rgba(63, 99, 220, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatMetricValue(value: unknown, unit: "money" | "count" | "percent"): string {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  if (unit === "money") return `¥${n.toFixed(2)}`;
  if (unit === "percent") return `${Number(n.toFixed(1))}%`;
  return Math.round(n).toLocaleString("zh-CN");
}

function formatDistributionTooltipSection(detail: DistributionTrafficBreakdown): string {
  const summaryRows = [
    `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;font-size:11px;line-height:1.65;"><span style="color:#526075;">下游发卡 (/shared)</span><span style="font-weight:600;font-variant-numeric:tabular-nums;color:#0f766e;">${detail.shared.toLocaleString("zh-CN")}</span></div>`,
    `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;font-size:11px;line-height:1.65;"><span style="color:#526075;">授权 API (/api/v1)</span><span style="font-weight:600;font-variant-numeric:tabular-nums;color:#0f766e;">${detail.apiV1.toLocaleString("zh-CN")}</span></div>`,
  ].join("");

  const sourceRows =
    detail.topSources.length > 0
      ? `<table style="width:100%;border-collapse:collapse;margin-top:4px;font-size:10.5px;"><thead><tr style="color:#94a3b8;text-align:left;border-bottom:1px solid #e2e8f0;"><th style="padding:2px 6px 2px 0;font-weight:500;">来源</th><th style="padding:2px 6px 2px 0;font-weight:500;">渠道</th><th style="padding:2px 0;text-align:right;font-weight:500;">次数</th></tr></thead><tbody>${detail.topSources
          .map(
            (src) =>
              `<tr style="color:#334155;"><td style="padding:2px 6px 2px 0;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(src.label)}</td><td style="padding:2px 6px 2px 0;color:#64748b;white-space:nowrap;">${escapeHtml(src.channel === "shared" ? "下游发卡" : "API")}</td><td style="padding:2px 0;text-align:right;font-weight:600;font-variant-numeric:tabular-nums;">${src.count.toLocaleString("zh-CN")}</td></tr>`,
          )
          .join("")}</tbody></table>`
      : `<div style="margin-top:2px;font-size:10.5px;color:#94a3b8;">该时段暂无分销请求记录</div>`;

  return `<div style="margin-top:8px;padding-top:6px;border-top:1px dashed #cbd5e1;"><div style="margin-bottom:3px;font-size:11px;font-weight:600;color:#0f766e;">分销请求明细</div>${summaryRows}${sourceRows}</div>`;
}

function formatCrawlerGroupRows(items: Array<{ name: string; count: number }>, emptyLabel: string): string {
  if (items.length === 0) {
    return `<div style="font-size:10.5px;color:#94a3b8;line-height:1.5;">${escapeHtml(emptyLabel)}</div>`;
  }
  const visible = items.slice(0, 6);
  const overflow = items.slice(6);
  const rows = visible
    .map(
      (item) =>
        `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:10.5px;line-height:1.55;"><span style="color:#475569;white-space:nowrap;">${escapeHtml(item.name)}</span><span style="font-weight:600;font-variant-numeric:tabular-nums;color:#1e293b;">${item.count.toLocaleString("zh-CN")}</span></div>`,
    )
    .join("");
  const overflowRow =
    overflow.length > 0
      ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:10.5px;line-height:1.55;color:#64748b;"><span>其他 ${overflow.length} 类爬虫</span><span style="font-weight:600;font-variant-numeric:tabular-nums;">${overflow.reduce((s, x) => s + x.count, 0).toLocaleString("zh-CN")}</span></div>`
      : "";
  return `${rows}${overflowRow}`;
}

function formatCrawlerTooltipSection(detail: CrawlerTrafficBreakdown): string {
  return `<div style="margin-top:8px;padding-top:6px;border-top:1px dashed #cbd5e1;"><div style="margin-bottom:4px;font-size:11px;font-weight:600;color:#4f46e5;">爬虫流量明细</div><div style="margin-bottom:4px;"><div style="display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:10.5px;font-weight:600;color:#16a34a;margin-bottom:1px;"><span>官方爬虫</span><span style="font-variant-numeric:tabular-nums;">${detail.officialTotal.toLocaleString("zh-CN")}</span></div>${formatCrawlerGroupRows(detail.officialItems, "无官方爬虫记录")}</div><div><div style="display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:10.5px;font-weight:600;color:#ea580c;margin-bottom:1px;"><span>非官方 / 其他爬虫</span><span style="font-variant-numeric:tabular-nums;">${detail.unofficialTotal.toLocaleString("zh-CN")}</span></div>${formatCrawlerGroupRows(detail.unofficialItems, "无非官方爬虫记录")}</div></div>`;
}

export function buildAdminTrendChartOption(
  points: DashboardTrendPoint[],
  selected: TrendMetricKey[],
  options?: { reducedMotion?: boolean },
) {
  const activeSeries = SERIES.filter((item) => selected.includes(item.key));
  const unitBySeriesName = new Map(SERIES.map((item) => [item.label, item.unit]));
  const colorBySeriesName = new Map(SERIES.map((item) => [item.label, item.color]));
  const areaTopAlpha = activeSeries.length <= 2 ? 0.17 : activeSeries.length <= 4 ? 0.1 : 0.06;
  const showPermanentNodes = points.length <= 14;
  const animate = !options?.reducedMotion;

  return {
    animation: animate,
    animationDuration: 520,
    animationEasing: "cubicOut" as const,
    animationDurationUpdate: 340,
    animationEasingUpdate: "cubicOut" as const,
    aria: { enabled: true },
    tooltip: {
      trigger: "axis" as const,
      confine: true,
      backgroundColor: "rgba(255, 255, 255, 0.94)",
      borderColor: "rgba(226, 232, 240, 0.92)",
      borderWidth: 1,
      padding: [10, 12],
      textStyle: { color: "#202631", fontSize: 12 },
      extraCssText:
        "max-width: 340px; backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border-radius: 12px; box-shadow: 0 12px 30px rgba(32, 38, 49, 0.10);",
      axisPointer: {
        type: "line" as const,
        lineStyle: {
          color: "rgba(63, 99, 220, 0.30)",
          width: 1.5,
          type: [4, 4] as [number, number],
        },
      },
      formatter: (rawParams: unknown) => {
        const list = Array.isArray(rawParams) ? rawParams : rawParams ? [rawParams] : [];
        if (list.length === 0) return "";
        const first = list[0] as { axisValueLabel?: unknown; axisValue?: unknown; dataIndex?: unknown };
        const header = escapeHtml(String(first.axisValueLabel ?? first.axisValue ?? ""));
        const rows = list
          .map((entry) => {
            const item = entry as { seriesName?: unknown; value?: unknown };
            const name = String(item.seriesName ?? "");
            const color = colorBySeriesName.get(name) ?? "#3f63dc";
            const unit = unitBySeriesName.get(name) ?? "count";
            const formatted = formatMetricValue(item.value, unit);
            return `<div style="display:flex;align-items:center;justify-content:space-between;gap:18px;line-height:1.75;"><span style="display:inline-flex;align-items:center;gap:6px;color:#526075;"><span style="display:inline-block;width:7px;height:7px;border-radius:999px;background:${escapeHtml(color)};box-shadow:0 0 0 2px ${escapeHtml(hexToRgba(color, 0.18))};"></span>${escapeHtml(name)}</span><span style="font-weight:600;font-variant-numeric:tabular-nums;color:#202631;">${escapeHtml(formatted)}</span></div>`;
          })
          .join("");
        const dataIndex = typeof first.dataIndex === "number" ? first.dataIndex : -1;
        const point = dataIndex >= 0 && dataIndex < points.length ? points[dataIndex] : null;
        const showDistDetail = selected.includes("distributionRequests") && point?.distributionDetail;
        const showCrawlerDetail = selected.includes("crawlerRequests") && point?.crawlerDetail;
        const extraSections = [
          showDistDetail && point?.distributionDetail ? formatDistributionTooltipSection(point.distributionDetail) : "",
          showCrawlerDetail && point?.crawlerDetail ? formatCrawlerTooltipSection(point.crawlerDetail) : "",
        ].join("");
        return `<div style="min-width:190px;"><div style="margin-bottom:6px;font-size:11px;font-weight:600;color:#64748b;letter-spacing:0.01em;">${header}</div>${rows}${extraSections}</div>`;
      },
    },
    grid: { left: 16, right: 16, top: 40, bottom: 16, containLabel: true },
    xAxis: {
      type: "category" as const,
      data: points.map((p) => p.label),
      boundaryGap: false,
      axisLine: { lineStyle: { color: "rgba(148, 163, 184, 0.28)", width: 1 } },
      axisTick: { show: false },
      axisLabel: { color: "#64748b", fontSize: 11, margin: 11 },
    },
    yAxis: [
      {
        type: "value" as const,
        name: "金额 (元)",
        position: "left" as const,
        min: 0,
        splitNumber: 4,
        nameTextStyle: { color: "#64748b", fontSize: 11, padding: [0, 0, 8, 4] },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#64748b", fontSize: 11 },
        splitLine: { lineStyle: { type: [3, 4] as [number, number], color: "rgba(148, 163, 184, 0.22)" } },
      },
      {
        type: "value" as const,
        name: "数量 / %",
        position: "right" as const,
        min: 0,
        minInterval: 1,
        splitNumber: 4,
        nameTextStyle: { color: "#64748b", fontSize: 11, padding: [0, 4, 8, 0] },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#64748b", fontSize: 11 },
        splitLine: { show: false },
      },
    ],
    series: activeSeries.map((item) => {
      const lineWidth = item.emphasisWidth ?? 2.25;
      return {
        name: item.label,
        type: "line" as const,
        smooth: 0.42,
        smoothMonotone: "x" as const,
        connectNulls: false,
        symbol: "circle",
        showSymbol: showPermanentNodes,
        symbolSize: points.length === 1 ? 8 : 6,
        yAxisIndex: item.unit === "money" ? 0 : 1,
        itemStyle: {
          color: "#ffffff",
          borderColor: item.color,
          borderWidth: 2,
          shadowBlur: 4,
          shadowColor: hexToRgba(item.color, 0.22),
        },
        lineStyle: {
          color: item.color,
          width: lineWidth,
          cap: "round" as const,
          join: "round" as const,
          shadowBlur: 10,
          shadowOffsetY: 5,
          shadowColor: hexToRgba(item.color, 0.2),
        },
        areaStyle: {
          color: {
            type: "linear" as const,
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: hexToRgba(item.color, areaTopAlpha) },
              { offset: 0.78, color: hexToRgba(item.color, areaTopAlpha * 0.22) },
              { offset: 1, color: hexToRgba(item.color, 0) },
            ],
          },
        },
        emphasis: {
          focus: "series" as const,
          scale: true,
          lineStyle: {
            width: lineWidth + 0.75,
            shadowBlur: 14,
            shadowOffsetY: 6,
            shadowColor: hexToRgba(item.color, 0.32),
          },
          itemStyle: {
            color: item.color,
            borderColor: "#ffffff",
            borderWidth: 2.5,
            shadowBlur: 10,
            shadowColor: hexToRgba(item.color, 0.48),
          },
        },
        blur: {
          lineStyle: { opacity: 0.22 },
          areaStyle: { opacity: 0.02 },
          itemStyle: { opacity: 0.22 },
        },
        data: points.map((point) => {
          const raw = point[item.key];
          if (raw === null || raw === undefined) return null;
          const n = Number(raw);
          if (!Number.isFinite(n)) return null;
          if (item.unit === "money") return Number(n.toFixed(2));
          if (item.unit === "percent") return Number(n.toFixed(1));
          return Math.round(n);
        }),
      };
    }),
  };
}

export function AdminTrendRechart({
  points,
  loading,
  trafficMeta,
}: {
  points: DashboardTrendPoint[];
  loading: boolean;
  trafficMeta?: TrafficTrendMeta | null;
}) {
  const host = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ReturnType<typeof init> | null>(null);
  const [selected, setSelected] = useState<TrendMetricKey[]>([
    "payAmount",
    "orderCount",
    "paidOrderCount",
    "visitors",
    "views",
  ]);
  const hasChart = !loading && points.length > 0;
  const trafficSelected =
    selected.includes("distributionRequests") || selected.includes("crawlerRequests");
  const trafficNotice = trafficSelected
    ? trafficMeta && !trafficMeta.available && trafficMeta.unavailableReason
      ? trafficMeta.unavailableReason
      : `分销请求与爬虫流量来自服务器近 ${trafficMeta?.retentionDays ?? 14} 天访问日志，超出窗口显示为 —；悬停趋势点可查看分类明细`
    : null;

  useEffect(() => {
    if (!hasChart || !host.current) return;
    const chart = init(host.current, undefined, { renderer: "canvas" });
    chartRef.current = chart;
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(host.current);
    return () => {
      observer.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, [hasChart]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !hasChart) return;
    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    chart.setOption(buildAdminTrendChartOption(points, selected, { reducedMotion }), { notMerge: true });
  }, [points, selected, hasChart]);

  if (loading) return <div className="h-[270px] animate-pulse rounded-xl bg-slate-100/80" />;
  if (!points.length) return <AdminEmptyState title="暂无趋势数据" description="有真实记录后显示趋势。" />;

  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="mb-2.5 flex flex-wrap gap-1.5" aria-label="经营趋势指标">
        {SERIES.map((item) => {
          const isActive = selected.includes(item.key);
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={isActive}
              onClick={() =>
                setSelected((current) =>
                  current.includes(item.key)
                    ? current.length === 1
                      ? current
                      : current.filter((key) => key !== item.key)
                    : [...current, item.key],
                )
              }
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-all duration-150",
                isActive
                  ? "text-slate-900 shadow-[0_1px_3px_rgba(32,38,49,0.06)]"
                  : "border-transparent bg-slate-100/80 text-slate-500 hover:bg-slate-200/65 hover:text-slate-700",
              )}
              style={
                isActive
                  ? {
                      borderColor: hexToRgba(item.color, 0.36),
                      backgroundColor: hexToRgba(item.color, 0.08),
                    }
                  : undefined
              }
            >
              <span
                className="h-2 w-2 rounded-full transition-transform duration-150"
                style={{
                  backgroundColor: isActive ? item.color : hexToRgba(item.color, 0.45),
                  boxShadow: isActive ? `0 0 0 2.5px ${hexToRgba(item.color, 0.2)}` : "none",
                }}
              />
              {item.label}
            </button>
          );
        })}
      </div>
      {trafficNotice ? (
        <div
          className={cn(
            "mb-2 rounded-lg border px-2.5 py-1 text-[11px] leading-snug",
            trafficMeta && !trafficMeta.available
              ? "border-amber-200/80 bg-amber-50/70 text-amber-800"
              : "border-slate-200/80 bg-slate-50/80 text-slate-600",
          )}
        >
          {trafficNotice}
        </div>
      ) : null}
      <div
        ref={host}
        data-testid="dashboard-echarts"
        role="img"
        aria-label="经营趋势曲线图"
        className="w-full min-w-0 flex-1 rounded-xl border border-slate-200/75 bg-gradient-to-b from-white via-white to-slate-50/45"
        style={{ minHeight: 264 }}
      />
    </div>
  );
}
