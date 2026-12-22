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
export type DailyBreakdownMap = Readonly<Record<string, Readonly<Record<string, number>>>>;

type TrendMode = "overview" | "source" | "device";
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

const SOURCE_PALETTE = ["#2563eb", "#0ea5e9", "#10b981", "#8b5cf6", "#f59e0b", "#64748b"] as const;
const DEVICE_COLORS: Record<string, string> = {
  桌面: "#2563eb",
  手机: "#f97316",
  平板: "#10b981",
  未知: "#94a3b8",
};
const DEVICE_ORDER = ["桌面", "手机", "平板", "未知"] as const;

function buildBreakdownTooltipSection(
  title: string,
  map: Readonly<Record<string, number>> | undefined,
  colorLookup: (name: string, idx: number) => string,
  maxItems = 4,
): string {
  if (!map) return "";
  const entries = Object.entries(map)
    .filter(([, count]) => Number(count) > 0)
    .sort((a, b) => b[1] - a[1]);
  if (!entries.length) return "";
  const total = entries.reduce((sum, [, c]) => sum + c, 0);
  const visible = entries.slice(0, maxItems);
  const restCount = entries.slice(maxItems).reduce((sum, [, c]) => sum + c, 0);
  if (restCount > 0) visible.push(["其他", restCount]);

  const chips = visible
    .map(([name, count], idx) => {
      const pct = total > 0 ? Math.round((count / total) * 100) : 0;
      const color = colorLookup(name, idx);
      return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;line-height:1.6;font-size:11px;"><span style="display:inline-flex;align-items:center;gap:5px;color:#475569;"><span style="display:inline-block;width:6px;height:6px;border-radius:999px;background:${escapeHtml(color)};"></span>${escapeHtml(name)}</span><span style="font-weight:600;font-variant-numeric:tabular-nums;color:#0f172a;">${escapeHtml(count.toLocaleString("zh-CN"))}（${pct}%）</span></div>`;
    })
    .join("");

  return `<div style="margin-top:8px;padding-top:7px;border-top:1px dashed rgba(203,213,225,0.8);"><div style="margin-bottom:3px;font-size:10px;font-weight:600;color:#64748b;">${escapeHtml(title)}</div>${chips}</div>`;
}

function CompactDistributionStrip({
  title,
  rows,
  colorFor,
}: {
  title: string;
  rows: readonly (readonly [string, number])[];
  colorFor: (name: string, index: number) => string;
}) {
  const total = rows.reduce((sum, [, count]) => sum + Number(count || 0), 0);
  if (!rows.length || total <= 0) {
    return (
      <div className="rounded-xl border border-slate-200/75 bg-slate-50/70 px-3 py-2 text-xs text-slate-400">
        {title}：暂无会话记录
      </div>
    );
  }
  const top = rows.slice(0, 5);
  const rest = rows.slice(5).reduce((sum, [, count]) => sum + Number(count || 0), 0);
  const segments: Array<{ name: string; count: number; color: string; pct: number }> = [
    ...top.map(([name, count], idx) => ({
      name,
      count: Number(count || 0),
      color: colorFor(name, idx),
      pct: (Number(count || 0) / total) * 100,
    })),
    ...(rest > 0
      ? [{ name: "其他", count: rest, color: "#94a3b8", pct: (rest / total) * 100 }]
      : []),
  ];

  return (
    <div className="rounded-xl border border-slate-200/75 bg-white/75 px-3 py-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-slate-800">{title}</span>
        <span className="text-[11px] text-slate-500 tabular-nums">共 {total.toLocaleString("zh-CN")} 会话</span>
      </div>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
        {segments.map((seg) => (
          <div
            key={seg.name}
            title={`${seg.name}：${seg.count.toLocaleString("zh-CN")} 会话（${seg.pct.toFixed(1)}%）`}
            style={{ width: `${Math.max(seg.pct, 1.5)}%`, backgroundColor: seg.color }}
            className="h-full transition-all"
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 tabular-nums">
        {segments.map((seg) => (
          <span key={seg.name} className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: seg.color }} />
            <span className="max-w-[110px] truncate text-slate-700" title={seg.name}>
              {seg.name}
            </span>
            <strong className="font-semibold text-slate-900">{Math.round(seg.pct)}%</strong>
            <span className="text-slate-400">({seg.count})</span>
          </span>
        ))}
      </div>
    </div>
  );
}

export function BehaviorTrendChart({
  rows,
  sources = [],
  devices = [],
  dailySources,
  dailyDevices,
}: {
  rows: readonly BehaviorTrendRow[];
  sources?: readonly (readonly [string, number])[];
  devices?: readonly (readonly [string, number])[];
  dailySources?: DailyBreakdownMap;
  dailyDevices?: DailyBreakdownMap;
}) {
  const [mode, setMode] = useState<TrendMode>("overview");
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

  const sourceSeriesDefs = useMemo(() => {
    const topNames = sources.slice(0, 5).map(([name]) => name);
    const hasOther = sources.length > 5;
    const defs = topNames.map((name, idx) => ({
      key: name,
      label: name,
      color: SOURCE_PALETTE[idx % SOURCE_PALETTE.length],
      isOther: false,
    }));
    if (hasOther) {
      defs.push({
        key: "__other__",
        label: "其他来源",
        color: SOURCE_PALETTE[5],
        isOther: true,
      });
    }
    return defs;
  }, [sources]);

  const deviceSeriesDefs = useMemo(() => {
    const present = new Set(devices.map(([name]) => name));
    const ordered = DEVICE_ORDER.filter((d) => present.has(d));
    const extra = devices.map(([name]) => name).filter((name) => !DEVICE_ORDER.includes(name as (typeof DEVICE_ORDER)[number]));
    return [...ordered, ...extra].map((name, idx) => ({
      key: name,
      label: name,
      color: DEVICE_COLORS[name] ?? SOURCE_PALETTE[idx % SOURCE_PALETTE.length],
    }));
  }, [devices]);

  const option = useMemo(() => {
    if (!rows.length) return null;
    const labels = rows.map((row) => String(row[0] ?? "").slice(5) || String(row[0] ?? ""));
    const fullDates = rows.map((row) => String(row[0] ?? ""));

    let activeSeries: Array<{ label: string; color: string; data: number[] }> = [];
    if (mode === "overview") {
      activeSeries = TREND_SERIES.filter((s) => selected.includes(s.key)).map((s) => ({
        label: s.label,
        color: s.color,
        data: rows.map((row) => Number(row[s.index] ?? 0)),
      }));
    } else if (mode === "source") {
      const topSet = new Set(sourceSeriesDefs.filter((d) => !d.isOther).map((d) => d.key));
      activeSeries = sourceSeriesDefs.map((def) => ({
        label: def.label,
        color: def.color,
        data: fullDates.map((date) => {
          const dayMap = dailySources?.[date];
          if (!dayMap) return 0;
          if (!def.isOther) return Number(dayMap[def.key] ?? 0);
          return Object.entries(dayMap).reduce(
            (sum, [k, v]) => (topSet.has(k) ? sum : sum + Number(v || 0)),
            0,
          );
        }),
      }));
    } else {
      activeSeries = deviceSeriesDefs.map((def) => ({
        label: def.label,
        color: def.color,
        data: fullDates.map((date) => Number(dailyDevices?.[date]?.[def.key] ?? 0)),
      }));
    }

    const colorMap = new Map(activeSeries.map((s) => [s.label, s.color]));
    const sourceColorMap = new Map(sourceSeriesDefs.map((s) => [s.label, s.color]));
    const areaAlpha = activeSeries.length <= 1 ? 0.2 : activeSeries.length === 2 ? 0.14 : 0.08;

    return {
      animation: !reducedMotion,
      animationDuration: 420,
      animationEasing: "cubicOut",
      aria: { enabled: true },
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: "rgba(255, 255, 255, 0.96)",
        borderColor: "rgba(226, 232, 240, 0.95)",
        borderWidth: 1,
        padding: [10, 12],
        textStyle: { color: "#1e293b", fontSize: 12 },
        extraCssText:
          "backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border-radius: 12px; box-shadow: 0 12px 28px rgba(15, 23, 42, 0.12);",
        axisPointer: {
          type: "line",
          lineStyle: { color: "rgba(37, 99, 235, 0.28)", width: 1.5, type: [4, 4] },
        },
        formatter: (rawParams: unknown) => {
          const list = Array.isArray(rawParams) ? rawParams : rawParams ? [rawParams] : [];
          if (!list.length) return "";
          const first = list[0] as { dataIndex?: number; axisValueLabel?: unknown };
          const idx = typeof first.dataIndex === "number" ? first.dataIndex : -1;
          const dateStr = idx >= 0 && fullDates[idx] ? fullDates[idx] : String(first.axisValueLabel ?? "");
          const header = escapeHtml(dateStr);
          const lines = list
            .map((entry) => {
              const item = entry as { seriesName?: unknown; value?: unknown };
              const name = String(item.seriesName ?? "");
              const color = colorMap.get(name) ?? "#2563eb";
              const num = Number(item.value ?? 0);
              const val = Number.isFinite(num) ? Math.round(num).toLocaleString("zh-CN") : "—";
              const suffix = mode === "overview" ? "" : " 会话";
              return `<div style="display:flex;align-items:center;justify-content:space-between;gap:18px;line-height:1.7;"><span style="display:inline-flex;align-items:center;gap:6px;color:#475569;"><span style="display:inline-block;width:7px;height:7px;border-radius:999px;background:${escapeHtml(color)};box-shadow:0 0 0 2px ${escapeHtml(hexToRgba(color, 0.18))};"></span>${escapeHtml(name)}</span><span style="font-weight:600;font-variant-numeric:tabular-nums;color:#0f172a;">${escapeHtml(val)}${suffix}</span></div>`;
            })
            .join("");

          // Always append daily source & device breakdown on hover (skip redundant section when already in that mode).
          const sourceSection =
            mode !== "source"
              ? buildBreakdownTooltipSection(
                  "当日外部来源构成",
                  dailySources?.[dateStr],
                  (name, i) => sourceColorMap.get(name) ?? SOURCE_PALETTE[i % SOURCE_PALETTE.length],
                  4,
                )
              : "";
          const deviceSection =
            mode !== "device"
              ? buildBreakdownTooltipSection(
                  "当日设备类型分布",
                  dailyDevices?.[dateStr],
                  (name, i) => DEVICE_COLORS[name] ?? SOURCE_PALETTE[i % SOURCE_PALETTE.length],
                  4,
                )
              : "";

          return `<div style="min-width:196px;max-width:260px;"><div style="margin-bottom:6px;font-size:11px;font-weight:600;color:#64748b;">${header}</div>${lines}${sourceSection}${deviceSection}</div>`;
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
      series: activeSeries.map((s) => ({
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
          width: 2.3,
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
        data: s.data,
      })),
    };
  }, [rows, mode, selected, sourceSeriesDefs, deviceSeriesDefs, dailySources, dailyDevices, reducedMotion]);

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
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">每日流量趋势 · 来源与设备融合视图</h2>
          <p className="text-xs text-slate-500">
            按北京时间自然日聚合；可切换维度对比，鼠标悬停任意日期即可查看当日外部来源构成与设备分布
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 3 维模式切换 */}
          <div
            role="group"
            aria-label="趋势维度切换"
            className="inline-flex items-center rounded-xl border border-slate-200/90 bg-slate-100/80 p-0.5 text-xs"
          >
            {(
              [
                { id: "overview", label: "总趋势" },
                { id: "source", label: "按外部来源" },
                { id: "device", label: "按设备类型" },
              ] as const
            ).map((item) => {
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMode(item.id)}
                  className={cn(
                    "rounded-lg px-2.5 py-1 text-xs font-medium transition-all cursor-pointer",
                    active
                      ? "bg-white text-slate-950 shadow-2xs ring-1 ring-slate-200/80"
                      : "text-slate-600 hover:text-slate-900",
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {mode === "overview" ? (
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
                        : "border-transparent bg-slate-100/80 text-slate-400 hover:text-slate-600",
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
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
              {(mode === "source" ? sourceSeriesDefs : deviceSeriesDefs).map((item) => (
                <span key={item.key} className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />
                  {item.label}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div ref={containerRef} className="h-[272px] w-full" aria-label="每日流量趋势图" />

      {/* 周期外部来源与设备占比融合概览条 */}
      {(sources.length > 0 || devices.length > 0) ? (
        <div className="grid gap-2.5 pt-1 md:grid-cols-2">
          <CompactDistributionStrip
            title="外部来源构成"
            rows={sources}
            colorFor={(_, idx) => SOURCE_PALETTE[idx % SOURCE_PALETTE.length]}
          />
          <CompactDistributionStrip
            title="设备类别分布"
            rows={devices}
            colorFor={(name, idx) => DEVICE_COLORS[name] ?? SOURCE_PALETTE[idx % SOURCE_PALETTE.length]}
          />
        </div>
      ) : null}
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
        axisPointer: {
          type: "shadow",
          shadowStyle: {
            color: "rgba(148, 163, 184, 0.06)",
          },
        },
        confine: true,
        backgroundColor: "rgba(255, 255, 255, 0.96)",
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
          backgroundStyle: { color: "rgba(226, 232, 240, 0.36)", borderRadius: 999 },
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
          emphasis: {
            focus: "none",
            itemStyle: {
              shadowBlur: 10,
              shadowColor: hexToRgba(color, 0.28),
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
  const chartHeight = Math.max(176, Math.min(280, topRows.length * 34 + 28));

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
        <AdminEmptyState title={emptyTitle} description="当前筛选范围内暂无会话记录" className="min-h-[176px]" />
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
      animationDuration: 360,
      aria: { enabled: true },
      tooltip: {
        trigger: "axis",
        axisPointer: {
          type: "shadow",
          shadowStyle: {
            color: "rgba(148, 163, 184, 0.06)",
          },
        },
        confine: true,
        backgroundColor: "rgba(255, 255, 255, 0.96)",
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
          emphasis: {
            focus: "none",
            itemStyle: {
              shadowBlur: 10,
              shadowColor: "rgba(59, 130, 246, 0.25)",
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
          emphasis: {
            focus: "none",
            itemStyle: {
              shadowBlur: 10,
              shadowColor: "rgba(249, 115, 22, 0.25)",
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
