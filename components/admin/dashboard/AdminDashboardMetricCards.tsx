import { useId, type ReactNode } from "react";
import Link from "next/link";

import { cn } from "@/lib/utils";

type TrendValue = number | null;

export type MetricAccent = "blue" | "emerald" | "orange" | "violet" | "sky" | "amber";

export type MetricDelta = {
  prefix: string;
  deltaText: string;
  direction: "up" | "down" | "flat";
};

const ACCENT_COLORS: Record<MetricAccent, { stroke: string; fill: string; hoverBorder: string }> = {
  blue: { stroke: "#2563eb", fill: "#3b82f6", hoverBorder: "hover:border-blue-300" },
  emerald: { stroke: "#059669", fill: "#10b981", hoverBorder: "hover:border-emerald-300" },
  orange: { stroke: "#ea580c", fill: "#f97316", hoverBorder: "hover:border-orange-300" },
  violet: { stroke: "#8b5cf6", fill: "#a78bfa", hoverBorder: "hover:border-violet-300" },
  sky: { stroke: "#0284c7", fill: "#38bdf8", hoverBorder: "hover:border-sky-300" },
  amber: { stroke: "#d97706", fill: "#f59e0b", hoverBorder: "hover:border-amber-300" },
};

type MetricCardBaseProps = {
  label: string;
  value: string;
  subNote?: string | null;
  subNoteTone?: "muted" | "danger" | "emerald" | "warning";
  description: string;
  comparison?: string | null;
  delta?: MetricDelta | null;
  accent?: MetricAccent;
  href?: string;
  loading?: boolean;
};

type AdminMetricTrendCardProps = MetricCardBaseProps & {
  trend: TrendValue[];
};

type AdminMetricValueCardProps = MetricCardBaseProps & {
  tone?: "neutral" | "warning" | "danger";
  compact?: boolean;
};

function metricSurfaceClassName(interactive: boolean, compact = false, accent: MetricAccent = "blue") {
  return cn(
    "block min-w-0 bg-[var(--admin-v2-surface)] shadow-none",
    compact ? "h-full" : "rounded-[var(--admin-v2-surface-radius)] border border-[var(--admin-v2-border)]",
    interactive && "group transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-v2-primary)] focus-visible:ring-offset-2",
    interactive && (compact ? "hover:bg-[var(--admin-v2-selected)]" : ACCENT_COLORS[accent].hoverBorder)
  );
}

function MetricSurface({
  href,
  children,
  compact = false,
  accent = "blue",
}: {
  href?: string;
  children: ReactNode;
  compact?: boolean;
  accent?: MetricAccent;
}) {
  if (href) {
    return (
      <Link href={href} className={metricSurfaceClassName(true, compact, accent)}>
        {children}
      </Link>
    );
  }

  return <div className={metricSurfaceClassName(false, compact, accent)}>{children}</div>;
}

export function AdminMetricTrendCard({
  label,
  value,
  subNote,
  subNoteTone = "muted",
  description,
  comparison,
  delta,
  accent = "blue",
  href,
  loading = false,
  trend,
}: AdminMetricTrendCardProps) {
  return (
    <MetricSurface href={href} accent={accent}>
      <div className="flex min-h-[116px] flex-col px-3 py-2.5 sm:px-3.5">
        <div className="truncate text-xs font-medium leading-[18px] text-[var(--admin-v2-text-muted)]">
          {label}
        </div>
        <div
          title={value}
          className="mt-1 break-all text-xl font-bold leading-7 tracking-tight tabular-nums text-[var(--admin-v2-text-primary)] sm:truncate sm:text-[23px]"
        >
          {loading ? "..." : value}
        </div>
        {subNote && !loading ? (
          <div
            className={cn(
              "mt-0.5 truncate text-[11px] font-medium leading-4 tabular-nums",
              subNoteTone === "danger"
                ? "text-rose-600"
                : subNoteTone === "warning"
                  ? "text-amber-700"
                  : subNoteTone === "emerald"
                    ? "text-emerald-700"
                    : "text-slate-500"
            )}
          >
            {subNote}
          </div>
        ) : null}
        <div className="mt-auto flex min-w-0 flex-col gap-1 pt-2 sm:grid sm:grid-cols-[minmax(0,1fr)_68px] sm:items-end sm:gap-2">
          <div className="min-w-0 space-y-0.5 text-[11px] leading-4 text-[var(--admin-v2-text-muted)]">
            {delta ? (
              <div className="flex min-w-0 items-center gap-1 truncate tabular-nums">
                <span className="truncate">{delta.prefix}</span>
                {delta.deltaText ? (
                  <>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span
                      className={cn(
                        "shrink-0 font-semibold",
                        delta.direction === "up"
                          ? "text-emerald-600"
                          : delta.direction === "down"
                            ? "text-rose-600"
                            : "text-slate-500"
                      )}
                    >
                      {delta.deltaText}
                    </span>
                  </>
                ) : null}
              </div>
            ) : (
              <div className="break-words sm:truncate">{comparison || "暂无对比"}</div>
            )}
            <div className="break-words text-slate-400 sm:truncate">{description}</div>
          </div>
          <AdminMiniTrendChart values={trend} label={label} loading={loading} accent={accent} />
        </div>
      </div>
    </MetricSurface>
  );
}

export function AdminMetricValueCard({
  label,
  value,
  description,
  comparison,
  href,
  loading = false,
  tone = "neutral",
  compact = false,
}: AdminMetricValueCardProps) {
  const dotTone = {
    neutral: "bg-slate-300",
    warning: "bg-amber-500",
    danger: "bg-red-500",
  }[tone];

  return (
    <MetricSurface href={href} compact={compact}>
      <div className={cn("flex flex-col justify-between px-3 py-2.5 sm:px-3.5", compact ? "min-h-[68px]" : "min-h-[92px]")}>
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dotTone)} aria-hidden="true" />
          <div className="truncate text-xs leading-[18px] text-[var(--admin-v2-text-muted)]">{label}</div>
        </div>
        <div className={cn("mt-0.5 truncate font-semibold text-[var(--admin-v2-text-primary)]", compact ? "text-lg leading-6" : "text-xl leading-7")}>
          {loading ? "..." : value}
        </div>
        <div className="mt-1 flex min-w-0 items-center justify-between gap-2 text-[11px] leading-4 text-[var(--admin-v2-text-muted)]">
          <span className="truncate">{description}</span>
          {comparison ? <span className="shrink-0">{comparison}</span> : null}
        </div>
      </div>
    </MetricSurface>
  );
}

export function AdminMiniTrendChart({
  values,
  label,
  loading = false,
  accent = "blue",
}: {
  values: TrendValue[];
  label: string;
  loading?: boolean;
  accent?: MetricAccent;
}) {
  const gradientId = useId();
  const palette = ACCENT_COLORS[accent];

  if (loading) {
    return <div className="h-9 w-[68px] animate-pulse rounded bg-[var(--admin-v2-surface-muted)]" />;
  }

  const finiteValues = values.filter((value): value is number => value !== null && Number.isFinite(value));
  if (finiteValues.length < 2) {
    return (
      <div className="flex h-9 w-[68px] items-end justify-end text-[10px] text-slate-300">
        —
      </div>
    );
  }

  const min = Math.min(...finiteValues);
  const max = Math.max(...finiteValues);
  const range = max - min || 1;
  const width = 68;
  const height = 34;
  const padding = 3;
  const xStep = values.length > 1 ? (width - padding * 2) / (values.length - 1) : 0;
  const points = values.map((value, index) => {
    if (value === null || !Number.isFinite(value)) return null;
    return {
      x: padding + index * xStep,
      y: height - padding - ((value - min) / range) * (height - padding * 2 - 2),
    };
  });

  const segments: Array<Array<{ x: number; y: number }>> = [];
  let currentSeg: Array<{ x: number; y: number }> = [];
  points.forEach((point) => {
    if (!point) {
      if (currentSeg.length > 0) segments.push(currentSeg);
      currentSeg = [];
      return;
    }
    currentSeg.push(point);
  });
  if (currentSeg.length > 0) segments.push(currentSeg);

  const lastPoint = [...points].reverse().find((point) => point !== null);
  const baselineY = height - padding;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-9 w-[68px] overflow-visible"
      role="img"
      aria-label={`${label}趋势`}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={palette.fill} stopOpacity="0.24" />
          <stop offset="100%" stopColor={palette.fill} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {segments.map((seg, index) => {
        const linePath = seg
          .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`)
          .join(" ");
        const areaPath =
          seg.length >= 2
            ? `${linePath} L${seg[seg.length - 1].x.toFixed(2)} ${baselineY} L${seg[0].x.toFixed(2)} ${baselineY} Z`
            : "";
        return (
          <g key={index}>
            {areaPath ? <path d={areaPath} fill={`url(#${gradientId})`} /> : null}
            <path
              d={linePath}
              fill="none"
              stroke={palette.stroke}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.75"
            />
          </g>
        );
      })}
      {lastPoint ? (
        <circle
          cx={lastPoint.x}
          cy={lastPoint.y}
          r="2.4"
          fill={palette.stroke}
          stroke="#ffffff"
          strokeWidth="1"
        />
      ) : null}
    </svg>
  );
}
