"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { init, use as registerChartModules, type ECharts } from "echarts/core";
import { BarChart, LineChart } from "echarts/charts";
import { AriaComponent, GridComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import AdminEmptyState from "@/components/admin/AdminEmptyState";
import { cn } from "@/lib/utils";

registerChartModules([LineChart, BarChart, GridComponent, TooltipComponent, AriaComponent, CanvasRenderer]);

function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return `rgba(37, 99, 235, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return `rgba(37, 99, 235, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);
  return reduced;
}

function useEChartInstance(option: Record<string, unknown> | null) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<ECharts | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !option) {
      if (chartRef.current) {
        chartRef.current.dispose();
        chartRef.current = null;
      }
      return;
    }

    if (chartRef.current && (chartRef.current.isDisposed() || chartRef.current.getDom() !== el)) {
      if (!chartRef.current.isDisposed()) {
        chartRef.current.dispose();
      }
      chartRef.current = null;
    }

    const instance = chartRef.current ?? init(el, undefined, { renderer: "canvas" });
    chartRef.current = instance;
    instance.setOption(option, { notMerge: true, lazyUpdate: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        if (!instance.isDisposed()) instance.resize();
      });
      ro.observe(el);
    }

    const onResize = () => {
      if (!instance.isDisposed()) instance.resize();
    };
    window.addEventListener("resize", onResize);

    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, [option]);

  useEffect(() => {
    return () => {
      if (chartRef.current && !chartRef.current.isDisposed()) {
        chartRef.current.dispose();
      }
      chartRef.current = null;
    };
  }, []);

  return containerRef;
}

export type BehaviorTrendRow = readonly (string | number)[];

type TrendSeriesKey = "uv" | "pv" | "sessions";

const TREND_SERIES: ReadonlyArray<{
  key: TrendSeriesKey;
  index: 1 | 2 | 3;
  label: string;
  color: string;
}> = [
  { key: "uv", index: 1, label: "访客 UV", color: "#2563eb" },
  { key: "pv", index: 2, label: "浏览 PV", color: "#f97316" },
  { key: "sessions", index: 3, label: "访问会话", color: "#10b981" },
];

export function BehaviorTrendChart({ rows }: { rows: readonly BehaviorTrendRow[] }) {
  const [selected, setSelected] = useState<TrendSeriesKey[]>(["uv", "pv", "sessions"]);
  const reducedMotion = useReducedMotion();

  const toggleSeries = (key: TrendSeriesKey) => {
    setSelected((prev) => {
      if (prev.includes(key)) {
        return prev.length === 1 ? prev : prev.filter((item) => item !== key);
      }
      return [...prev, key];
    });
  };

  const option = useMemo(() => {
    if (!rows.length) return null;
    const labels = rows.map((row) => String(row[0] ?? "").slice(5) || String(row[0] ?? ""));
    const fullDates = rows.map((row) => String(row[0] ?? ""));
    const active = TREND_SERIES.filter((s) => selected.includes(s.key));
    const colorMap = new Map(TREND_SERIES.map((s) => [s.label, s.color]));
    const areaAlpha = active.length <= 1 ? 0.2 : active.length === 2 ? 0.14 : 0.1;

    return {
      animation: !reducedMotion,
      animationDuration: 460,
      animationEasing: "cubicOut",
      aria: { enabled: true },
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: "rgba(255, 255, 255, 0.95)",
        borderColor: "rgba(226, 232, 240, 0.95)",
        borderWidth: 1,
        padding: [10, 12],
        textStyle: { color: "#1e293b", fontSize: 12 },
        extraCssText:
          "backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border-radius: 12px; box-shadow: 0 12px 28px rgba(15, 23, 42, 0.10);",
        axisPointer: {
          type: "line",
          lineStyle: { color: "rgba(37, 99, 235, 0.28)", width: 1.5, type: [4, 4] },
        },
        formatter: (rawParams: unknown) => {
          const list = Array.isArray(rawParams) ? rawParams : rawParams ? [rawParams] : [];
          if (!list.length) return "";
          const first = list[0] as { dataIndex?: number; axisValueLabel?: unknown };
          const idx = typeof first.dataIndex === "number" ? first.dataIndex : -1;
          const header = escapeHtml(idx >= 0 && fullDates[idx] ? fullDates[idx] : String(first.axisValueLabel ?? ""));
          const lines = list
            .map((entry) => {
              const item = entry as { seriesName?: unknown; value?: unknown };
              const name = String(item.seriesName ?? "");
              const color = colorMap.get(name) ?? "#2563eb";
              const num = Number(item.value ?? 0);
              const val = Number.isFinite(num) ? Math.round(num).toLocaleString("zh-CN") : "—";
              return `<div style="display:flex;align-items:center;justify-content:space-between;gap:18px;line-height:1.75;"><span style="display:inline-flex;align-items:center;gap:6px;color:#475569;"><span style="display:inline-block;width:7px;height:7px;border-radius:999px;background:${escapeHtml(color)};box-shadow:0 0 0 2px ${escapeHtml(hexToRgba(color, 0.18))};"></span>${escapeHtml(name)}</span><span style="font-weight:600;font-variant-numeric:tabular-nums;color:#0f172a;">${escapeHtml(val)}</span></div>`;
            })
            .join("");
          return `<div style="min-width:152px;"><div style="margin-bottom:6px;font-size:11px;font-weight:600;color:#64748b;">${header}</div>${lines}</div>`;
        },
      },
      grid: { left: 12, right: 16, top: 20, bottom: 12, containLabel: true },
      xAxis: {
        type: "category",
        data: labels,
        boundaryGap: false,
        axisLine: { lineStyle: { color: "rgba(148, 163, 184, 0.28)" } },
        axisTick: { show: false },
        axisLabel: { color: "#64748b", fontSize: 11, margin: 10 },
      },
      yAxis: {
        type: "value",
        min: 0,
        minInterval: 1,
        splitNumber: 4,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#64748b", fontSize: 11 },
        splitLine: { lineStyle: { type: [3, 4], color: "rgba(148, 163, 184, 0.22)" } },
      },
      series: active.map((s) => ({
        name: s.label,
        type: "line",
        smooth: 0.4,
        smoothMonotone: "x",
        symbol: "circle",
        showSymbol: rows.length <= 14,
        symbolSize: rows.length === 1 ? 8 : 6,
        itemStyle: {
          color: "#ffffff",
          borderColor: s.color,
          borderWidth: 2,
        },
        lineStyle: {
          color: s.color,
          width: 2.4,
          cap: "round",
          join: "round",
        },
        areaStyle: {
          color: {
            type: "linear",
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: hexToRgba(s.color, areaAlpha) },
              { offset: 0.85, color: hexToRgba(s.color, areaAlpha * 0.16) },
              { offset: 1, color: hexToRgba(s.color, 0) },
            ],
          },
        },
        data: rows.map((row) => Number(row[s.index] ?? 0)),
      })),
    };
  }, [rows, selected, reducedMotion]);

  const containerRef = useEChartInstance(option);

  if (!rows.length) {
    return (
      <AdminEmptyState
        title="暂无趋势数据"
        description="调整日期范围或清除筛选项后即可查看每日 UV / PV / 会话趋势"
        className="min-h-[260px]"
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">每日流量趋势（UV / PV / 会话）</h2>
          <p className="text-xs text-slate-500">按北京时间自然日聚合，点击下方指标胶囊可切换曲线显隐</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {TREND_SERIES.map((series) => {
            const active = selected.includes(series.key);
            return (
              <button
                key={series.key}
                type="button"
                aria-pressed={active}
                onClick={() => toggleSeries(series.key)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                  active
                    ? "border-slate-300 bg-white text-slate-900 shadow-2xs"
                    : "border-transparent bg-slate-100/80 text-slate-400 hover:text-slate-600"
                )}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: active ? series.color : "#cbd5e1" }}
                />
                {series.label}
              </button>
            );
          })}
        </div>
      </div>
      <div ref={containerRef} className="h-[272px] w-full" aria-label="每日 UV PV 会话趋势图" />
    </div>
  );
}

export function BehaviorHorizontalBarChart({
  title,
  subtitle,
  rows,
  color = "#2563eb",
  accentColor = "#60a5fa",
  emptyTitle = "暂无分布数据",
  maxItems = 8,
}: {
  title: string;
  subtitle?: string;
  rows: readonly (readonly [string, number])[];
  color?: string;
  accentColor?: string;
  emptyTitle?: string;
  maxItems?: number;
}) {
  const reducedMotion = useReducedMotion();
  const topRows = useMemo(() => rows.slice(0, maxItems), [rows, maxItems]);
  const totalCount = useMemo(() => rows.reduce((sum, [, count]) => sum + Number(count || 0), 0), [rows]);

  const option = useMemo(() => {
    if (!topRows.length) return null;
    const reversed = [...topRows].reverse();
    const names = reversed.map(([label]) => (label.length > 18 ? `${label.slice(0, 17)}…` : label));
    const fullNames = reversed.map(([label]) => label);
    const values = reversed.map(([, value]) => Number(value || 0));

    return {
      animation: !reducedMotion,
      animationDuration: 420,
      aria: { enabled: true },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        confine: true,
        backgroundColor: "rgba(255, 255, 255, 0.95)",
        borderColor: "rgba(226, 232, 240, 0.95)",
        borderWidth: 1,
        padding: [8, 12],
        textStyle: { color: "#1e293b", fontSize: 12 },
        extraCssText:
          "backdrop-filter: blur(10px); border-radius: 10px; box-shadow: 0 10px 24px rgba(15, 23, 42, 0.10);",
        formatter: (rawParams: unknown) => {
          const item = (Array.isArray(rawParams) ? rawParams[0] : rawParams) as
            | { dataIndex?: number; value?: number }
            | undefined;
          if (!item) return "";
          const idx = typeof item.dataIndex === "number" ? item.dataIndex : -1;
          const name = idx >= 0 && fullNames[idx] ? fullNames[idx] : "";
          const count = Number(item.value ?? 0);
          const pct = totalCount > 0 ? ((count / totalCount) * 100).toFixed(1) : "0.0";
          return `<div><div style="font-weight:600;color:#0f172a;margin-bottom:4px;">${escapeHtml(name)}</div><div style="color:#475569;font-variant-numeric:tabular-nums;">会话数：<strong style="color:#0f172a;">${escapeHtml(count.toLocaleString("zh-CN"))}</strong>（${escapeHtml(pct)}%）</div></div>`;
        },
      },
      grid: { left: 8, right: 44, top: 8, bottom: 8, containLabel: true },
      xAxis: {
        type: "value",
        min: 0,
        minInterval: 1,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#94a3b8", fontSize: 11 },
        splitLine: { lineStyle: { type: [3, 4], color: "rgba(148, 163, 184, 0.18)" } },
      },
      yAxis: {
        type: "category",
        data: names,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#334155", fontSize: 12, width: 110, overflow: "truncate" },
      },
      series: [
        {
          type: "bar",
          data: values,
          barMaxWidth: 18,
          showBackground: true,
          backgroundStyle: { color: "rgba(226, 232, 240, 0.4)", borderRadius: 999 },
          itemStyle: {
            borderRadius: 999,
            color: {
              type: "linear",
              x: 0,
              y: 0,
              x2: 1,
              y2: 0,
              colorStops: [
                { offset: 0, color },
                { offset: 1, color: accentColor },
              ],
            },
          },
          label: {
            show: true,
            position: "right",
            color: "#334155",
            fontSize: 11,
            fontWeight: 600,
            formatter: (params: { value?: unknown }) => {
              const v = Number(params.value ?? 0);
              const pct = totalCount > 0 ? Math.round((v / totalCount) * 100) : 0;
              return `${v.toLocaleString("zh-CN")} (${pct}%)`;
            },
          },
        },
      ],
    };
  }, [topRows, totalCount, color, accentColor, reducedMotion]);

  const containerRef = useEChartInstance(option);
  const chartHeight = Math.max(190, Math.min(310, topRows.length * 36 + 34));

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
        </div>
        {totalCount > 0 ? (
          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">
            总计 {totalCount.toLocaleString("zh-CN")}
          </span>
        ) : null}
      </div>
      {!topRows.length ? (
        <AdminEmptyState title={emptyTitle} description="当前筛选范围内暂无会话记录" className="min-h-[190px]" />
      ) : (
        <div ref={containerRef} style={{ height: `${chartHeight}px` }} className="w-full" aria-label={title} />
      )}
    </div>
  );
}

export type FunnelStepRow = readonly (string | number)[];

export function BehaviorFunnelVisual({
  visitorRows,
  sessionRows,
}: {
  visitorRows: readonly FunnelStepRow[];
  sessionRows: readonly FunnelStepRow[];
}) {
  const reducedMotion = useReducedMotion();

  const option = useMemo(() => {
    if (!visitorRows.length && !sessionRows.length) return null;
    const steps = (visitorRows.length ? visitorRows : sessionRows).map((r) => String(r[0] ?? ""));
    const visitorCounts = visitorRows.map((r) => Number(r[1] ?? 0));
    const sessionCounts = sessionRows.map((r) => Number(r[1] ?? 0));

    return {
      animation: !reducedMotion,
      animationDuration: 450,
      aria: { enabled: true },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        confine: true,
        backgroundColor: "rgba(255, 255, 255, 0.95)",
        borderColor: "rgba(226, 232, 240, 0.95)",
        borderWidth: 1,
        padding: [10, 12],
        textStyle: { color: "#1e293b", fontSize: 12 },
        extraCssText:
          "backdrop-filter: blur(12px); border-radius: 12px; box-shadow: 0 12px 26px rgba(15, 23, 42, 0.10);",
        formatter: (rawParams: unknown) => {
          const list = Array.isArray(rawParams) ? rawParams : rawParams ? [rawParams] : [];
          if (!list.length) return "";
          const first = list[0] as { dataIndex?: number; axisValueLabel?: unknown };
          const idx = typeof first.dataIndex === "number" ? first.dataIndex : -1;
          const title = escapeHtml(String(first.axisValueLabel ?? ""));
          const vRow = idx >= 0 ? visitorRows[idx] : undefined;
          const sRow = idx >= 0 ? sessionRows[idx] : undefined;
          return `<div style="min-width:190px;"><div style="font-weight:600;color:#0f172a;margin-bottom:6px;">${title}</div>${
            vRow
              ? `<div style="display:flex;justify-content:space-between;gap:14px;line-height:1.75;"><span style="color:#2563eb;font-weight:600;">按访客顺序到达</span><span style="font-variant-numeric:tabular-nums;font-weight:600;color:#0f172a;">${escapeHtml(String(vRow[1]))}（累计 ${escapeHtml(String(vRow[5]))}）</span></div>`
              : ""
          }${
            sRow
              ? `<div style="display:flex;justify-content:space-between;gap:14px;line-height:1.75;"><span style="color:#f97316;font-weight:600;">按会话顺序到达</span><span style="font-variant-numeric:tabular-nums;font-weight:600;color:#0f172a;">${escapeHtml(String(sRow[1]))}（累计 ${escapeHtml(String(sRow[5]))}）</span></div>`
              : ""
          }</div>`;
        },
      },
      grid: { left: 12, right: 16, top: 24, bottom: 12, containLabel: true },
      xAxis: {
        type: "category",
        data: steps,
        axisLine: { lineStyle: { color: "rgba(148, 163, 184, 0.28)" } },
        axisTick: { show: false },
        axisLabel: { color: "#334155", fontSize: 12, fontWeight: 500 },
      },
      yAxis: {
        type: "value",
        min: 0,
        minInterval: 1,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#64748b", fontSize: 11 },
        splitLine: { lineStyle: { type: [3, 4], color: "rgba(148, 163, 184, 0.22)" } },
      },
      series: [
        {
          name: "按访客人数",
          type: "bar",
          barMaxWidth: 28,
          barGap: "24%",
          itemStyle: {
            borderRadius: [8, 8, 2, 2],
            color: {
              type: "linear",
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: "#3b82f6" },
                { offset: 1, color: "#93c5fd" },
              ],
            },
          },
          data: visitorCounts,
        },
        {
          name: "按会话数",
          type: "bar",
          barMaxWidth: 28,
          itemStyle: {
            borderRadius: [8, 8, 2, 2],
            color: {
              type: "linear",
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: "#f97316" },
                { offset: 1, color: "#fdba74" },
              ],
            },
          },
          data: sessionCounts,
        },
      ],
    };
  }, [visitorRows, sessionRows, reducedMotion]);

  const containerRef = useEChartInstance(option);

  if (!visitorRows.length && !sessionRows.length) {
    return (
      <AdminEmptyState
        title="暂无转化漏斗数据"
        description="当前筛选条件下未检测到带行为埋点的有效会话"
        className="min-h-[240px]"
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">访客 vs 会话双视角顺序转化对比</h3>
          <p className="text-xs text-slate-500">柱高对应 5 个关键步骤的顺序到达规模，悬浮可查看两视角累计转化率</p>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-blue-500" />
            按访客人数
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-orange-500" />
            按会话数
          </span>
        </div>
      </div>
      <div ref={containerRef} className="h-[250px] w-full" aria-label="访客与会话转化漏斗对比图" />
    </div>
  );
}
