"use client";

import * as React from "react";
import { CalendarIcon, X } from "lucide-react";
import { format } from "date-fns";
import { zhCN } from "date-fns/locale";
import type { DateRange } from "react-day-picker";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const SHANGHAI_TZ = "Asia/Shanghai";

export type AdminDateRangeValue = {
  startDate: string;
  endDate: string;
};

export type AdminDateRangePickerProps = {
  startDate: string;
  endDate: string;
  onChange: (next: AdminDateRangeValue) => void;
  placeholder?: string;
  align?: "start" | "center" | "end";
  className?: string;
  disabled?: boolean;
};

function formatShanghaiYmd(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SHANGHAI_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function shiftShanghaiYmd(ymd: string, deltaDays: number): string {
  const base = new Date(`${ymd}T12:00:00+08:00`);
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return formatShanghaiYmd(base);
}

function parseYmdForCalendar(raw: string): Date | undefined {
  const value = String(raw ?? "").trim();
  if (!value) return undefined;
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) {
    const [y, m, d] = match[1].split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function toYmdFromCalendar(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

function computePresetRange(preset: "all" | "today" | "yesterday" | "7d" | "30d" | "month"): AdminDateRangeValue {
  if (preset === "all") return { startDate: "", endDate: "" };
  const today = formatShanghaiYmd(new Date());
  if (preset === "today") return { startDate: today, endDate: today };
  if (preset === "yesterday") {
    const yesterday = shiftShanghaiYmd(today, -1);
    return { startDate: yesterday, endDate: yesterday };
  }
  if (preset === "7d") return { startDate: shiftShanghaiYmd(today, -6), endDate: today };
  if (preset === "30d") return { startDate: shiftShanghaiYmd(today, -29), endDate: today };
  return { startDate: `${today.slice(0, 7)}-01`, endDate: today };
}

const PRESETS: Array<{ key: "all" | "today" | "yesterday" | "7d" | "30d" | "month"; label: string }> = [
  { key: "all", label: "全部时间" },
  { key: "today", label: "今天" },
  { key: "yesterday", label: "昨天" },
  { key: "7d", label: "近 7 天" },
  { key: "30d", label: "近 30 天" },
  { key: "month", label: "本月" },
];

export default function AdminDateRangePicker({
  startDate,
  endDate,
  onChange,
  placeholder = "全部时间",
  align = "end",
  className,
  disabled = false,
}: AdminDateRangePickerProps) {
  const [open, setOpen] = React.useState(false);
  const [draftRange, setDraftRange] = React.useState<DateRange | undefined>(() => {
    const from = parseYmdForCalendar(startDate);
    const to = parseYmdForCalendar(endDate);
    return from || to ? { from, to } : undefined;
  });

  React.useEffect(() => {
    if (!open) {
      const from = parseYmdForCalendar(startDate);
      const to = parseYmdForCalendar(endDate);
      setDraftRange(from || to ? { from, to } : undefined);
    }
  }, [startDate, endDate, open]);

  const hasValue = Boolean(startDate || endDate);
  const displayStart = startDate ? startDate.slice(0, 10) : "";
  const displayEnd = endDate ? endDate.slice(0, 10) : "";
  const label = !hasValue
    ? placeholder
    : displayStart && displayEnd
      ? displayStart === displayEnd
        ? displayStart
        : `${displayStart} ~ ${displayEnd}`
      : displayStart
        ? `${displayStart} 起`
        : `至 ${displayEnd}`;

  const activePreset = React.useMemo(() => {
    for (const preset of PRESETS) {
      const range = computePresetRange(preset.key);
      if (range.startDate === displayStart && range.endDate === displayEnd) {
        return preset.key;
      }
    }
    return null;
  }, [displayStart, displayEnd]);

  function applyDraft() {
    const nextStart = draftRange?.from ? toYmdFromCalendar(draftRange.from) : "";
    const nextEnd = draftRange?.to
      ? toYmdFromCalendar(draftRange.to)
      : nextStart;
    onChange({ startDate: nextStart, endDate: nextEnd });
    setOpen(false);
  }

  function handleClear(event?: React.MouseEvent) {
    event?.stopPropagation();
    setDraftRange(undefined);
    onChange({ startDate: "", endDate: "" });
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label="选择时间范围"
          className={cn(
            "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50",
            hasValue
              ? "border-orange-300 bg-orange-50/70 text-orange-800 hover:bg-orange-50"
              : "border-slate-200/90 bg-white/90 text-slate-700 hover:bg-slate-50",
            className
          )}
        >
          <CalendarIcon className={cn("h-3.5 w-3.5 shrink-0", hasValue ? "text-orange-600" : "text-slate-400")} />
          <span className="max-w-[190px] truncate tabular-nums" suppressHydrationWarning>
            {label}
          </span>
          {hasValue && !disabled ? (
            <span
              role="button"
              tabIndex={0}
              aria-label="清除时间筛选"
              onClick={handleClear}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  event.stopPropagation();
                  handleClear();
                }
              }}
              className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-orange-600/80 hover:bg-orange-200/60 hover:text-orange-800"
            >
              <X className="h-3 w-3" />
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto overflow-hidden rounded-2xl border-slate-200 p-0 shadow-xl" align={align}>
        <div className="flex flex-col sm:flex-row">
          <div className="flex flex-row flex-wrap gap-1 border-b border-slate-100 bg-slate-50/80 p-2 sm:w-28 sm:flex-col sm:border-b-0 sm:border-r">
            {PRESETS.map((preset) => {
              const selected = activePreset === preset.key;
              return (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => {
                    const range = computePresetRange(preset.key);
                    onChange(range);
                    setOpen(false);
                  }}
                  className={cn(
                    "whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors",
                    selected
                      ? "bg-orange-500 text-white shadow-sm"
                      : "text-slate-600 hover:bg-white hover:text-slate-900"
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-col">
            <Calendar
              mode="range"
              locale={zhCN}
              defaultMonth={draftRange?.from ?? new Date()}
              selected={draftRange}
              onSelect={setDraftRange}
              disabled={(date) => date > new Date()}
              numberOfMonths={2}
              initialFocus
            />
            <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-3 py-2">
              <span className="text-[11px] text-slate-500 tabular-nums">
                {draftRange?.from
                  ? draftRange.to
                    ? `${toYmdFromCalendar(draftRange.from)} ~ ${toYmdFromCalendar(draftRange.to)}`
                    : `${toYmdFromCalendar(draftRange.from)}（再选结束日或直接应用单日）`
                  : "未选择范围（展示全部）"}
              </span>
              <div className="flex items-center gap-1.5">
                <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => handleClear()}>
                  清除
                </Button>
                <Button type="button" size="sm" className="h-7 px-3 text-xs" onClick={applyDraft}>
                  应用
                </Button>
              </div>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
