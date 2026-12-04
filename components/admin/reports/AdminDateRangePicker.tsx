"use client";

import { useMemo, useState } from "react";
import { differenceInCalendarDays, format } from "date-fns";
import { zhCN } from "date-fns/locale";
import type { DateRange } from "react-day-picker";
import { CalendarDays, Check, ChevronDown } from "lucide-react";

import glass from "@/components/admin/v2/AdminPremiumGlass.module.css";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type DateRangePresetOption = {
  key: string;
  label: string;
};

type AdminDateRangePickerProps = {
  start: string;
  end: string;
  activePreset: string;
  presets: readonly DateRangePresetOption[];
  onApplyRange: (next: { start: string; end: string }) => void;
  onSelectPreset: (presetKey: string) => void;
  className?: string;
};

function parseYmdToLocalDate(ymd: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return undefined;
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return undefined;
  return new Date(y, m - 1, d, 12, 0, 0);
}

function formatLocalDateToYmd(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

export default function AdminDateRangePicker({
  start,
  end,
  activePreset,
  presets,
  onApplyRange,
  onSelectPreset,
  className,
}: AdminDateRangePickerProps) {
  const [open, setOpen] = useState(false);
  const committedRange = useMemo<DateRange>(() => {
    const from = parseYmdToLocalDate(start);
    const to = parseYmdToLocalDate(end);
    return { from, to: to ?? from };
  }, [start, end]);

  const [draftRange, setDraftRange] = useState<DateRange | undefined>(committedRange);

  const dayCount = useMemo(() => {
    if (!committedRange.from || !committedRange.to) return 1;
    return Math.max(1, differenceInCalendarDays(committedRange.to, committedRange.from) + 1);
  }, [committedRange]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setDraftRange(committedRange);
    }
    setOpen(nextOpen);
  };

  const handleConfirm = () => {
    if (!draftRange?.from) {
      setOpen(false);
      return;
    }
    const fromDate = draftRange.from;
    const toDate = draftRange.to ?? draftRange.from;
    const orderedFrom = fromDate <= toDate ? fromDate : toDate;
    const orderedTo = fromDate <= toDate ? toDate : fromDate;
    onApplyRange({
      start: formatLocalDateToYmd(orderedFrom),
      end: formatLocalDateToYmd(orderedTo),
    });
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid="admin-date-range-trigger"
          aria-label="选择统计日期范围"
          className={cn(
            "inline-flex h-9 items-center gap-2 rounded-xl border border-white/90 bg-white/85 px-3 text-xs font-medium text-slate-700 shadow-[inset_0_1px_0_#fff,0_4px_12px_-6px_rgba(38,54,92,0.22)] transition-all hover:border-blue-200 hover:bg-white hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30",
            className
          )}
        >
          <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md bg-blue-50 text-blue-600">
            <CalendarDays className="h-3.5 w-3.5" />
          </span>
          <span className="font-mono tabular-nums text-[12px] text-slate-800">
            {start}
            <span className="mx-1.5 font-sans text-slate-400">至</span>
            {end}
          </span>
          <span className="rounded-md bg-slate-100/90 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
            共 {dayCount} 天
          </span>
          <ChevronDown className={cn("h-3.5 w-3.5 text-slate-400 transition-transform duration-200", open && "rotate-180")} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className={cn(glass.liquidPopover, "w-auto max-w-[calc(100vw-24px)] p-0")}
      >
        <div className="flex flex-col sm:flex-row">
          <div className="flex flex-row gap-1 overflow-x-auto border-b border-slate-200/70 bg-white/55 p-2.5 sm:w-[132px] sm:flex-col sm:border-b-0 sm:border-r">
            <div className="hidden px-2 pb-1 text-[11px] font-semibold text-slate-400 sm:block">快捷区间</div>
            {presets.map((item) => {
              const selected = activePreset === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    onSelectPreset(item.key);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex shrink-0 items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs font-medium transition-all",
                    selected
                      ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-[0_6px_14px_-6px_rgba(59,130,246,0.55)]"
                      : "text-slate-600 hover:bg-blue-50/80 hover:text-slate-900"
                  )}
                >
                  <span>{item.label}</span>
                  {selected ? <Check className="ml-1.5 h-3 w-3 shrink-0" /> : null}
                </button>
              );
            })}
          </div>

          <div className="p-3">
            <Calendar
              mode="range"
              locale={zhCN}
              numberOfMonths={2}
              defaultMonth={draftRange?.from ?? committedRange.from}
              selected={draftRange}
              onSelect={setDraftRange}
              disabled={{ after: new Date() }}
              className="p-0"
              classNames={{
                months: "flex flex-col gap-4 md:flex-row md:gap-5",
                month: "space-y-3",
                caption: "relative flex items-center justify-center pt-0.5",
                caption_label: "text-xs font-semibold text-slate-800",
                nav_button:
                  "inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200/80 bg-white/90 text-slate-600 shadow-2xs transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700",
                head_cell: "w-8 text-[11px] font-medium text-slate-400",
                row: "mt-1 flex w-full",
                cell: "relative h-8 w-8 p-0 text-center text-xs focus-within:relative focus-within:z-20 [&:has([aria-selected])]:bg-blue-50/90 [&:has([aria-selected].day-range-end)]:rounded-r-lg first:[&:has([aria-selected])]:rounded-l-lg last:[&:has([aria-selected])]:rounded-r-lg",
                day: "inline-flex h-8 w-8 items-center justify-center rounded-lg p-0 text-xs font-medium text-slate-700 transition-colors hover:bg-blue-50 hover:text-blue-700 aria-selected:opacity-100",
                day_selected:
                  "bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-[0_4px_10px_-3px_rgba(59,130,246,0.55)] hover:bg-blue-600 hover:text-white focus:bg-blue-600 focus:text-white",
                day_range_middle: "aria-selected:bg-blue-50/90 aria-selected:text-blue-700 aria-selected:shadow-none",
                day_today: "border border-blue-300/90 bg-blue-50/60 font-semibold text-blue-700",
                day_outside: "text-slate-300 opacity-60",
                day_disabled: "cursor-not-allowed text-slate-300 opacity-45",
              }}
            />

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5">
              <div className="font-mono text-[11px] text-slate-500">
                {draftRange?.from ? formatLocalDateToYmd(draftRange.from) : "请选择开始日期"}
                <span className="mx-1.5 font-sans text-slate-400">至</span>
                {draftRange?.to
                  ? formatLocalDateToYmd(draftRange.to)
                  : draftRange?.from
                    ? formatLocalDateToYmd(draftRange.from)
                    : "结束日期"}
              </div>
              <div className="flex items-center gap-1.5">
                <Button type="button" variant="ghost" size="sm" className="h-7 rounded-lg px-2.5 text-xs" onClick={() => setOpen(false)}>
                  取消
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-7 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 px-3 text-xs text-white shadow-xs hover:brightness-105"
                  disabled={!draftRange?.from}
                  onClick={handleConfirm}
                >
                  应用区间
                </Button>
              </div>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
