"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Eye,
  Filter,
  GitBranch,
  Info,
  Layers,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Users,
} from "lucide-react";

import AdminPageShell from "@/components/admin/AdminPageShell";
import AdminEmptyState from "@/components/admin/AdminEmptyState";
import AdminErrorState from "@/components/admin/AdminErrorState";
import AdminTableSkeleton from "@/components/admin/AdminTableSkeleton";
import { GlassCard } from "@/components/admin/glass/GlassCard";
import AdminStatusBadge from "@/components/admin/v2/AdminStatusBadge";
import {
  BehaviorFunnelVisual,
  BehaviorHorizontalBarChart,
  BehaviorTrendChart,
  type FunnelStepRow,
} from "@/components/admin/behavior/BehaviorCharts";
import { Button } from "@/components/ui/button";
import type { report } from "@/lib/analytics/report";
import { cn } from "@/lib/utils";

type Report = ReturnType<typeof report>;

const TABS = [
  { id: 0, label: "流量概览", icon: BarChart3 },
  { id: 1, label: "匿名访问路径", icon: GitBranch },
  { id: 2, label: "转化漏斗", icon: Filter },
  { id: 3, label: "商品表现", icon: ShoppingBag },
] as const;

const DATE_PRESETS = [
  { label: "今日", daysAgo: 0 },
  { label: "近 7 天", daysAgo: 6 },
  { label: "近 14 天", daysAgo: 13 },
  { label: "近 30 天", daysAgo: 29 },
] as const;

const FILTER_FIELDS = {
  source: "外部来源",
  entry: "首次入口页",
  device: "设备类别",
  category: "商品分类",
  sku: "规格 SKU",
} as const;

type ProductSortKey = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

const PRODUCT_COLUMNS: ReadonlyArray<{
  index: ProductSortKey;
  label: string;
  align?: "left" | "right";
}> = [
  { index: 0, label: "商品", align: "left" },
  { index: 1, label: "分类", align: "left" },
  { index: 2, label: "展示", align: "right" },
  { index: 3, label: "点击", align: "right" },
  { index: 4, label: "详情", align: "right" },
  { index: 5, label: "选规格", align: "right" },
  { index: 6, label: "购买尝试", align: "right" },
  { index: 7, label: "下单", align: "right" },
  { index: 8, label: "支付订单", align: "right" },
  { index: 9, label: "支付金额", align: "right" },
  { index: 10, label: "详情转化", align: "right" },
];

const getBeijingDate = (ago: number) =>
  new Date(Date.now() + 28800000 - ago * 86400000).toISOString().slice(0, 10);

function parsePercent(value: string | number): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : -1;
  const cleaned = value.trim().replace("%", "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : -1;
}

function parseMoneySortable(value: string | number): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : -1;
  const matches = value.match(/\d+(?:\.\d+)?/g);
  if (!matches || !matches.length) return -1;
  return matches.reduce((sum, item) => sum + Number(item), 0);
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0 秒";
  if (seconds < 60) return `${seconds} 秒`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return secs > 0 ? `${mins} 分 ${secs} 秒` : `${mins} 分钟`;
}

function FunnelPerspectiveCard({
  title,
  subtitle,
  tone,
  rows,
}: {
  title: string;
  subtitle: string;
  tone: "blue" | "orange";
  rows: readonly FunnelStepRow[];
}) {
  const maxStep = Math.max(1, Number(rows[0]?.[1] ?? 0));

  return (
    <GlassCard padding="md" className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
        </div>
        <AdminStatusBadge tone={tone === "blue" ? "info" : "warning"} size="compact">
          {rows.length} 步漏斗
        </AdminStatusBadge>
      </div>

      {!rows.length ? (
        <AdminEmptyState title="暂无漏斗数据" className="min-h-[180px]" />
      ) : (
        <div className="space-y-2.5">
          {rows.map((row, idx) => {
            const stepName = String(row[0] ?? "");
            const strictCount = Number(row[1] ?? 0);
            const skipCount = Number(row[2] ?? 0);
            const prevRate = String(row[3] ?? "—");
            const dropRate = String(row[4] ?? "—");
            const cumRate = String(row[5] ?? "—");
            const widthPct = Math.max(strictCount > 0 ? 6 : 0, Math.min(100, (strictCount / maxStep) * 100));

            return (
              <div
                key={stepName}
                className="rounded-xl border border-slate-200/75 bg-white/75 p-3 transition-colors hover:border-slate-300/90"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold tabular-nums",
                        tone === "blue" ? "bg-blue-100 text-blue-700" : "bg-orange-100 text-orange-700"
                      )}
                    >
                      {idx + 1}
                    </span>
                    <span className="text-xs font-semibold text-slate-900">{stepName}</span>
                    {skipCount > 0 ? (
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500 tabular-nums">
                        跳步 +{skipCount}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                    <span className="font-bold text-slate-900">{strictCount.toLocaleString("zh-CN")}</span>
                    <span className="text-emerald-700">上步 {prevRate}</span>
                    <span className="text-rose-600">流失 {dropRate}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                      累计 {cumRate}
                    </span>
                  </div>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all duration-300",
                      tone === "blue"
                        ? "bg-gradient-to-r from-blue-600 to-sky-400"
                        : "bg-gradient-to-r from-orange-500 to-amber-400"
                    )}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </GlassCard>
  );
}

export default function BehaviorPage() {
  const [tab, setTab] = useState<number>(0);
  const [data, setData] = useState<Report>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(true);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [showMethodology, setShowMethodology] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);

  // 商品表现表排序与搜索
  const [productQuery, setProductQuery] = useState("");
  const [productSortKey, setProductSortKey] = useState<ProductSortKey>(8);
  const [productSortDir, setProductSortDir] = useState<"asc" | "desc">("desc");

  const [params, setParams] = useState(
    () => new URLSearchParams({ from: getBeijingDate(6), to: getBeijingDate(0) })
  );

  const offset = Math.max(0, Number(params.get("offset")) || 0);
  const currentFrom = params.get("from") || "";
  const currentTo = params.get("to") || "";

  const activeAdvancedCount = useMemo(() => {
    let count = 0;
    if (params.get("start") && params.get("start") !== "00:00") count += 1;
    if (params.get("end") && params.get("end") !== "23:59") count += 1;
    for (const key of Object.keys(FILTER_FIELDS)) {
      if (params.get(key)) count += 1;
    }
    return count;
  }, [params]);

  const change = useCallback((key: string, value: string) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (key !== "offset") next.delete("offset");
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    });
  }, []);

  const applyDatePreset = useCallback((daysAgo: number) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("offset");
      next.set("from", getBeijingDate(daysAgo));
      next.set("to", getBeijingDate(0));
      return next;
    });
  }, []);

  const resetFilters = useCallback(() => {
    setParams(new URLSearchParams({ from: getBeijingDate(6), to: getBeijingDate(0) }));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setPending(true);
    setError("");
    fetch("/api/admin/behavior?" + params.toString(), {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((d) => {
        if (controller.signal.aborted) return;
        if (d.error || !d.metrics) setError(d.error || "无访问权限");
        else setData(d);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("读取失败，请刷新重试");
      })
      .finally(() => {
        if (!controller.signal.aborted) setPending(false);
      });
    return () => controller.abort();
  }, [params, refreshToken]);

  const handleProductSort = (key: ProductSortKey) => {
    if (productSortKey === key) {
      setProductSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setProductSortKey(key);
      setProductSortDir(key === 0 || key === 1 ? "asc" : "desc");
    }
  };

  const sortedProducts = useMemo(() => {
    const rows = data?.products ?? [];
    const q = productQuery.trim().toLowerCase();
    const filtered = q
      ? rows.filter(
          (row) =>
            String(row[0] ?? "").toLowerCase().includes(q) ||
            String(row[1] ?? "").toLowerCase().includes(q)
        )
      : [...rows];

    filtered.sort((a, b) => {
      const va = a[productSortKey];
      const vb = b[productSortKey];
      let cmp = 0;
      if (productSortKey === 0 || productSortKey === 1) {
        cmp = String(va ?? "").localeCompare(String(vb ?? ""), "zh-CN");
      } else if (productSortKey === 9) {
        cmp = parseMoneySortable(va) - parseMoneySortable(vb);
      } else if (productSortKey === 10) {
        cmp = parsePercent(va) - parsePercent(vb);
      } else {
        cmp = Number(va ?? 0) - Number(vb ?? 0);
      }
      return productSortDir === "asc" ? cmp : -cmp;
    });

    return filtered;
  }, [data?.products, productQuery, productSortKey, productSortDir]);

  const uv = Number(data?.metrics?.[0] ?? 0);
  const pv = Number(data?.metrics?.[1] ?? 0);
  const sessionsCount = Number(data?.metrics?.[2] ?? 0);
  const pvPerSession = sessionsCount > 0 ? (pv / sessionsCount).toFixed(2) : "—";
  const maxEntryCount = useMemo(
    () => Math.max(1, ...(data?.entries ?? []).map(([, count]) => Number(count || 0))),
    [data?.entries]
  );
  const maxPathCount = useMemo(
    () => Math.max(1, ...(data?.paths ?? []).map(([, count]) => Number(count || 0))),
    [data?.paths]
  );
  const maxEventCount = useMemo(
    () => Math.max(1, ...(data?.events ?? []).map(([, count]) => Number(count || 0))),
    [data?.events]
  );

  const pageSize = 25;
  const currentPage = Math.floor(offset / pageSize) + 1;
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / pageSize));

  return (
    <AdminPageShell
      variant="v2"
      title="用户行为分析"
      description="匿名流量趋势、来源与设备分布、访客/会话双视角转化漏斗及商品转化表现"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowMethodology((v) => !v)}
            aria-expanded={showMethodology}
            className="h-9 gap-1.5 rounded-xl bg-white/85 text-xs"
          >
            <Info className="h-3.5 w-3.5 text-blue-600" />
            <span>口径说明</span>
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", showMethodology && "rotate-180")} />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRefreshToken((n) => n + 1)}
            disabled={pending}
            className="h-9 gap-1.5 rounded-xl bg-white/85 text-xs"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", pending && "animate-spin")} />
            <span>刷新</span>
          </Button>
        </div>
      }
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1 pb-4 text-slate-900">
        {/* 紧凑筛选条 + 可收起更多筛选 */}
        <GlassCard padding="sm" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-xl border border-slate-200/90 bg-slate-100/75 p-0.5">
                {DATE_PRESETS.map((preset) => {
                  const isActive =
                    currentFrom === getBeijingDate(preset.daysAgo) &&
                    currentTo === getBeijingDate(0);
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => applyDatePreset(preset.daysAgo)}
                      className={cn(
                        "rounded-lg px-2.5 py-1 text-xs font-medium transition-all cursor-pointer",
                        isActive
                          ? "bg-white text-slate-950 shadow-2xs ring-1 ring-slate-200/80"
                          : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <input
                  aria-label="开始日期"
                  type="date"
                  value={currentFrom}
                  onChange={(e) => change("from", e.target.value)}
                  className="h-8 rounded-xl border border-slate-200/90 bg-white px-2.5 text-xs text-slate-800 outline-none focus:border-blue-400"
                />
                <span className="text-slate-400">至</span>
                <input
                  aria-label="结束日期"
                  type="date"
                  value={currentTo}
                  onChange={(e) => change("to", e.target.value)}
                  className="h-8 rounded-xl border border-slate-200/90 bg-white px-2.5 text-xs text-slate-800 outline-none focus:border-blue-400"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-expanded={showMoreFilters}
                onClick={() => setShowMoreFilters((v) => !v)}
                className={cn(
                  "h-8 gap-1.5 rounded-xl bg-white text-xs",
                  (showMoreFilters || activeAdvancedCount > 0) && "border-blue-300 bg-blue-50/60 text-blue-700"
                )}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>更多筛选</span>
                {activeAdvancedCount > 0 ? (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-bold text-white">
                    {activeAdvancedCount}
                  </span>
                ) : null}
                <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", showMoreFilters && "rotate-180")} />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={resetFilters}
                className="h-8 gap-1 rounded-xl px-2.5 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>重置</span>
              </Button>
            </div>
          </div>

          {showMoreFilters ? (
            <div className="grid grid-cols-2 gap-2.5 border-t border-slate-200/75 pt-3 text-xs md:grid-cols-4 xl:grid-cols-7">
              <label className="space-y-1">
                <span className="block font-medium text-slate-600">起始时间</span>
                <input
                  type="time"
                  value={params.get("start") || "00:00"}
                  onChange={(e) => change("start", e.target.value)}
                  className="h-8 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-800 outline-none focus:border-blue-400"
                />
              </label>
              <label className="space-y-1">
                <span className="block font-medium text-slate-600">截止时间</span>
                <input
                  type="time"
                  value={params.get("end") || "23:59"}
                  onChange={(e) => change("end", e.target.value)}
                  className="h-8 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-800 outline-none focus:border-blue-400"
                />
              </label>
              {(Object.keys(FILTER_FIELDS) as (keyof typeof FILTER_FIELDS)[]).map((key) => (
                <label key={key} className="space-y-1">
                  <span className="block font-medium text-slate-600">{FILTER_FIELDS[key]}</span>
                  <select
                    value={params.get(key) || ""}
                    onChange={(e) => change(key, e.target.value)}
                    className="h-8 w-full rounded-xl border border-slate-200 bg-white px-2 text-xs text-slate-800 outline-none focus:border-blue-400"
                  >
                    <option value="">全部</option>
                    {data?.options[key].map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          ) : null}
        </GlassCard>

        {/* 可折叠口径说明面板 */}
        {showMethodology ? (
          <GlassCard variant="subtle" padding="sm" className="space-y-2 border-blue-200/75 bg-blue-50/45 text-xs leading-5 text-slate-600">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-900">统计口径与数据边界说明</span>
              {data ? (
                <AdminStatusBadge tone="warning" size="compact">
                  历史/设备未知浏览 {data.historical.toLocaleString("zh-CN")} 次 · 无会话标识 {data.missing.toLocaleString("zh-CN")} 次
                </AdminStatusBadge>
              ) : null}
            </div>
            <ul className="list-disc space-y-1 pl-4">
              <li>北京时间，按区间内首次浏览归因；「直接或站内」含来源缺失，不能直接判断是否自然流量。</li>
              <li>商品筛选保留接触该商品的整个会话，但商品表现指标仅统计匹配事件；历史无埋点浏览不进入漏斗，拦截、跨设备与跨日截断可能导致缺失。</li>
              <li>转化漏斗要求同一会话内依次到达，购买与订单匹配商品和规格，支付匹配原订单；仅跳步到达单独列示，不进入顺序转化率，区间外付款不计。</li>
              <li>商品展示按页面卡片可见一半去重；未绑定规格的展示与点击不分摊至 SKU；详情转化按浏览详情后支付同商品会话占比，金额为确认支付总额（含后续退款）。</li>
            </ul>
          </GlassCard>
        ) : null}

        {/* 视图切换胶囊导航 + 历史浏览轻量提示 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav
            aria-label="用户行为分析视图切换"
            className="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-white/90 bg-white/75 p-1 shadow-[0_8px_20px_-14px_rgba(30,41,59,0.22)] backdrop-blur-md"
          >
            {TABS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTab(item.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer",
                    active
                      ? "bg-slate-900 text-white shadow-sm"
                      : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-950"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {data && (data.historical > 0 || data.missing > 0) ? (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200/80 bg-amber-50/75 px-3 py-1.5 text-xs text-amber-900">
              <Clock className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span className="tabular-nums">
                历史/设备未知浏览 <strong>{data.historical.toLocaleString("zh-CN")}</strong> 次（无会话标识{" "}
                <strong>{data.missing.toLocaleString("zh-CN")}</strong> 次，仅计入 UV/PV）
              </span>
            </div>
          ) : null}
        </div>

        {/* 主体内容区：加载 / 错误 / 4 个分析视图 */}
        {pending && !data ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <GlassCard key={idx} padding="md" className="h-24 animate-pulse">
                  <div className="h-3 w-20 rounded bg-slate-200" />
                  <div className="mt-4 h-7 w-24 rounded bg-slate-200" />
                </GlassCard>
              ))}
            </div>
            <GlassCard padding="none">
              <AdminTableSkeleton rows={6} />
            </GlassCard>
          </div>
        ) : error ? (
          <GlassCard padding="md">
            <AdminErrorState
              title="行为分析数据读取失败"
              description={error}
              onRetry={() => setRefreshToken((n) => n + 1)}
            />
          </GlassCard>
        ) : data ? (
          <>
            {/* Tab 0：流量概览 */}
            {tab === 0 ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                  <GlassCard variant="elevated" interactive padding="md" className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                      <span>访客数 UV</span>
                      <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                        <Users className="h-3.5 w-3.5" />
                      </span>
                    </div>
                    <div className="text-2xl font-bold tracking-tight tabular-nums text-slate-950">
                      {uv.toLocaleString("zh-CN")}
                    </div>
                    <div className="text-[11px] text-slate-500">按匿名访客标识去重</div>
                  </GlassCard>

                  <GlassCard variant="elevated" interactive padding="md" className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                      <span>页面浏览量 PV</span>
                      <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
                        <Eye className="h-3.5 w-3.5" />
                      </span>
                    </div>
                    <div className="text-2xl font-bold tracking-tight tabular-nums text-slate-950">
                      {pv.toLocaleString("zh-CN")}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">单会话均浏览 {pvPerSession} 页</div>
                  </GlassCard>

                  <GlassCard variant="elevated" interactive padding="md" className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                      <span>有效访问会话</span>
                      <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                        <Activity className="h-3.5 w-3.5" />
                      </span>
                    </div>
                    <div className="text-2xl font-bold tracking-tight tabular-nums text-slate-950">
                      {sessionsCount.toLocaleString("zh-CN")}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">明细可查 {data.total.toLocaleString("zh-CN")} 条会话</div>
                  </GlassCard>

                  <GlassCard variant="elevated" interactive padding="md" className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                      <span>单页跳出率</span>
                      <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
                        <Compass className="h-3.5 w-3.5" />
                      </span>
                    </div>
                    <div className="text-2xl font-bold tracking-tight tabular-nums text-slate-950">
                      {data.bounce}
                    </div>
                    <div className="text-[11px] text-slate-500">仅访问 1 个页面的会话占比</div>
                  </GlassCard>
                </div>

                {/* 每日 UV / PV / 会话趋势折线面积图 */}
                <GlassCard padding="md">
                  <BehaviorTrendChart rows={data.trend} />
                </GlassCard>

                {/* 外部来源 & 设备分布横向条形图 */}
                <div className="grid gap-4 xl:grid-cols-2">
                  <GlassCard padding="md">
                    <BehaviorHorizontalBarChart
                      title="外部来源分布"
                      subtitle="按区间内会话首次落地归因（Top 8）"
                      rows={data.sources}
                      color="#2563eb"
                      accentColor="#60a5fa"
                      emptyTitle="暂无外部来源记录"
                    />
                  </GlassCard>
                  <GlassCard padding="md">
                    <BehaviorHorizontalBarChart
                      title="设备类别分布"
                      subtitle="桌面 / 手机 / 平板会话占比"
                      rows={data.devices}
                      color="#f97316"
                      accentColor="#fbbf24"
                      emptyTitle="暂无设备分布记录"
                    />
                  </GlassCard>
                </div>

                {/* 首次入口页排行 */}
                <GlassCard padding="md" className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">首次落地入口页排行</h3>
                      <p className="text-xs text-slate-500">用户进入站点的首个页面及对应会话量</p>
                    </div>
                    <AdminStatusBadge tone="neutral" size="compact">
                      共 {data.entries.length} 个入口页
                    </AdminStatusBadge>
                  </div>
                  {!data.entries.length ? (
                    <AdminEmptyState title="暂无入口页记录" className="min-h-[160px]" />
                  ) : (
                    <div className="grid gap-2 md:grid-cols-2">
                      {data.entries.slice(0, 12).map(([entryPath, count], idx) => {
                        const pct = Math.max(4, Math.round((Number(count) / maxEntryCount) * 100));
                        return (
                          <div
                            key={entryPath}
                            className="rounded-xl border border-slate-200/75 bg-white/80 px-3 py-2.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-[10px] font-bold text-slate-600">
                                  {idx + 1}
                                </span>
                                <span className="truncate font-mono text-slate-800" title={entryPath}>
                                  {entryPath}
                                </span>
                              </div>
                              <span className="shrink-0 font-semibold tabular-nums text-slate-900">
                                {Number(count).toLocaleString("zh-CN")} 会话
                              </span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </GlassCard>
              </div>
            ) : null}

            {/* Tab 1：匿名访问路径 */}
            {tab === 1 ? (
              <div className="space-y-4">
                <div className="grid gap-4 xl:grid-cols-2">
                  <GlassCard padding="md" className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">高频浏览路径</h3>
                        <p className="text-xs text-slate-500">按完整页面访问轨迹聚合</p>
                      </div>
                      <AdminStatusBadge tone="info" size="compact">
                        单页跳出率 {data.bounce}
                      </AdminStatusBadge>
                    </div>
                    {!data.paths.length ? (
                      <AdminEmptyState title="暂无页面路径记录" className="min-h-[180px]" />
                    ) : (
                      <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                        {data.paths.slice(0, 15).map(([pathSeq, count]) => {
                          const pct = Math.max(4, Math.round((Number(count) / maxPathCount) * 100));
                          return (
                            <div key={pathSeq} className="rounded-xl border border-slate-200/75 bg-white/80 p-2.5">
                              <div className="flex items-start justify-between gap-2 text-xs">
                                <span className="break-all font-mono text-[11px] leading-5 text-slate-800">
                                  {pathSeq}
                                </span>
                                <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-blue-700">
                                  {Number(count).toLocaleString("zh-CN")}
                                </span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                                <div className="h-full rounded-full bg-blue-500/80" style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </GlassCard>

                  <GlassCard padding="md" className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">关键行为事件分布</h3>
                        <p className="text-xs text-slate-500">展示、点击、详情、选规格、购买与支付事件汇总</p>
                      </div>
                      <MousePointerClick className="h-4 w-4 text-orange-500" />
                    </div>
                    {!data.events.length ? (
                      <AdminEmptyState title="暂无关键行为事件" className="min-h-[180px]" />
                    ) : (
                      <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                        {data.events.map(([eventName, count]) => {
                          const pct = Math.max(4, Math.round((Number(count) / maxEventCount) * 100));
                          return (
                            <div key={eventName} className="rounded-xl border border-slate-200/75 bg-white/80 p-2.5">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-medium text-slate-800">{eventName}</span>
                                <span className="font-semibold tabular-nums text-slate-900">
                                  {Number(count).toLocaleString("zh-CN")} 次
                                </span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-orange-500 to-amber-400"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </GlassCard>
                </div>

                {/* 匿名会话路径明细卡片化 */}
                <GlassCard padding="md" className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        匿名会话路径明细 · 共 {data.total.toLocaleString("zh-CN")} 次会话
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        停留时长按首末客户端事件估算（单次事件为 0 秒，不含最后一页后续时间）
                      </p>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-600 tabular-nums">
                      <span>
                        第 {currentPage} / {totalPages} 页
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={offset <= 0}
                        onClick={() => change("offset", String(Math.max(0, offset - pageSize)))}
                        className="h-8 gap-1 rounded-xl px-2.5 text-xs"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        上一页
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={offset + pageSize >= data.total}
                        onClick={() => change("offset", String(offset + pageSize))}
                        className="h-8 gap-1 rounded-xl px-2.5 text-xs"
                      >
                        下一页
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  {!data.details.length ? (
                    <AdminEmptyState title="暂无匿名会话明细" description="尝试放宽筛选条件或扩大时间范围" />
                  ) : (
                    <div className="space-y-2.5">
                      {data.details.map((session, i) => (
                        <details
                          key={`${session.start}-${i}`}
                          className="group rounded-2xl border border-slate-200/80 bg-white/85 px-4 py-3 transition-colors open:border-blue-200/90 open:bg-white"
                        >
                          <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-slate-800">{session.start}</span>
                              <AdminStatusBadge tone="info" size="compact">
                                {session.source}
                              </AdminStatusBadge>
                              <AdminStatusBadge tone="neutral" size="compact">
                                {session.device}
                              </AdminStatusBadge>
                              <span className="truncate font-mono text-[11px] text-slate-600">
                                {session.entry} → {session.exit}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-2 tabular-nums text-slate-600">
                              <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-medium">
                                {session.pv} 页
                              </span>
                              <span className="rounded-lg bg-orange-50 px-2 py-0.5 font-medium text-orange-800">
                                约 {formatDuration(session.seconds)}
                              </span>
                              <ChevronDown className="h-3.5 w-3.5 text-slate-400 transition-transform group-open:rotate-180" />
                            </div>
                          </summary>

                          <ol className="mt-3 space-y-2 border-l-2 border-blue-100 pl-4 text-xs">
                            {session.steps.map((step, stepIdx) => (
                              <li key={stepIdx} className="relative leading-5 text-slate-700">
                                <span
                                  aria-hidden="true"
                                  className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full border-2 border-blue-500 bg-white"
                                />
                                <span className="break-all font-mono text-[11px]">{step}</span>
                              </li>
                            ))}
                          </ol>
                        </details>
                      ))}
                    </div>
                  )}
                </GlassCard>
              </div>
            ) : null}

            {/* Tab 2：转化漏斗 */}
            {tab === 2 ? (
              <div className="space-y-4">
                <GlassCard padding="md">
                  <BehaviorFunnelVisual visitorRows={data.visitor} sessionRows={data.session} />
                </GlassCard>
                <div className="grid gap-4 xl:grid-cols-2">
                  <FunnelPerspectiveCard
                    title="访客视角转化漏斗（按设备匿名标识去重）"
                    subtitle="不跨会话拼接，统计严格顺序到达各步的独立访客数"
                    tone="blue"
                    rows={data.visitor}
                  />
                  <FunnelPerspectiveCard
                    title="会话视角转化漏斗（按单次访问会话）"
                    subtitle="同一会话内依次到达，购买与订单匹配商品及规格"
                    tone="orange"
                    rows={data.session}
                  />
                </div>
              </div>
            ) : null}

            {/* Tab 3：商品表现 */}
            {tab === 3 ? (
              <GlassCard padding="md" className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      商品全链路表现（{sortedProducts.length} 款）
                    </h3>
                    <p className="text-xs text-slate-500">
                      点击任意列头可升降序排序；详情转化为浏览商品详情后完成同商品支付的会话占比
                    </p>
                  </div>
                  <div className="relative w-64">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={productQuery}
                      onChange={(e) => setProductQuery(e.target.value)}
                      placeholder="筛选商品名称或分类…"
                      className="h-8 w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-800 outline-none focus:border-blue-400"
                    />
                  </div>
                </div>

                {!sortedProducts.length ? (
                  <AdminEmptyState
                    icon={<Layers className="h-5 w-5" />}
                    title="暂无商品表现记录"
                    description="当前筛选条件或关键词下无匹配的商品行为数据"
                  />
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200/80 bg-white/90">
                    <table className="w-full min-w-[980px] text-left text-xs tabular-nums">
                      <thead className="bg-slate-50/95 text-slate-600">
                        <tr className="border-b border-slate-200/80">
                          {PRODUCT_COLUMNS.map((col) => {
                            const active = productSortKey === col.index;
                            return (
                              <th
                                key={col.index}
                                className={cn(
                                  "whitespace-nowrap px-3 py-2.5 font-semibold",
                                  col.align === "right" && "text-right"
                                )}
                              >
                                <button
                                  type="button"
                                  onClick={() => handleProductSort(col.index)}
                                  className={cn(
                                    "inline-flex items-center gap-1 transition-colors hover:text-slate-950 cursor-pointer",
                                    col.align === "right" && "flex-row-reverse",
                                    active && "text-blue-700"
                                  )}
                                >
                                  <span>{col.label}</span>
                                  {active ? (
                                    productSortDir === "asc" ? (
                                      <ArrowUp className="h-3 w-3" />
                                    ) : (
                                      <ArrowDown className="h-3 w-3" />
                                    )
                                  ) : (
                                    <ArrowUpDown className="h-3 w-3 opacity-40" />
                                  )}
                                </button>
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sortedProducts.map((row, idx) => {
                          const convStr = String(row[10] ?? "—");
                          const convNum = Math.max(0, Math.min(100, parsePercent(convStr)));
                          return (
                            <tr key={`${row[0]}-${idx}`} className="transition-colors hover:bg-blue-50/35">
                              <td className="max-w-[220px] truncate px-3 py-2.5 font-medium text-slate-900" title={String(row[0])}>
                                {row[0]}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px]">{row[1]}</span>
                              </td>
                              <td className="px-3 py-2.5 text-right text-slate-700">{row[2]}</td>
                              <td className="px-3 py-2.5 text-right text-slate-700">{row[3]}</td>
                              <td className="px-3 py-2.5 text-right text-slate-700">{row[4]}</td>
                              <td className="px-3 py-2.5 text-right text-slate-700">{row[5]}</td>
                              <td className="px-3 py-2.5 text-right text-slate-700">{row[6]}</td>
                              <td className="px-3 py-2.5 text-right font-medium text-slate-900">{row[7]}</td>
                              <td className="px-3 py-2.5 text-right font-semibold text-emerald-700">{row[8]}</td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold text-slate-900">{row[9]}</td>
                              <td className="w-[138px] px-3 py-2.5 text-right">
                                <div className="flex items-center justify-end gap-2">
                                  <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
                                    <div
                                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400"
                                      style={{ width: `${convNum}%` }}
                                    />
                                  </div>
                                  <span className="w-11 text-right font-semibold text-slate-800">{convStr}</span>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </GlassCard>
            ) : null}
          </>
        ) : null}
      </div>
    </AdminPageShell>
  );
}
