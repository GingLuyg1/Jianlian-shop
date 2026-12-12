"use client";

import Link from "next/link";
import { ArrowUpRight, Info, SearchCode } from "lucide-react";

import { cn } from "@/lib/utils";
import styles from "./AdminLiquidGlass.module.css";

export interface GlassOpsHintBannerProps {
  title: string;
  hint: string;
  lookupHref?: string;
  lookupLabel?: string;
  tone?: "info" | "warning";
  className?: string;
}

export function GlassOpsHintBanner({
  title,
  hint,
  lookupHref,
  lookupLabel = "打开查单工作台",
  tone = "info",
  className,
}: GlassOpsHintBannerProps) {
  return (
    <div
      className={cn(
        styles.glassCardSubtle,
        "mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-xs",
        tone === "warning" ? "border-amber-200/90 bg-amber-50/70 text-amber-950" : "text-slate-700",
        className
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Info className={cn("h-3.5 w-3.5 shrink-0", tone === "warning" ? "text-amber-600" : "text-[#3f63dc]")} />
        <span className="shrink-0 font-semibold text-slate-900">{title}：</span>
        <span className="min-w-0 truncate sm:whitespace-normal">{hint}</span>
      </div>
      {lookupHref ? (
        <Link
          prefetch={false}
          href={lookupHref}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#cddbf8] bg-[#eef4ff]/90 px-2.5 py-1 text-[11px] font-medium text-[#2f51bc] transition-colors hover:bg-[#e1ecff]"
        >
          <SearchCode className="h-3 w-3" />
          <span>{lookupLabel}</span>
          <ArrowUpRight className="h-3 w-3" />
        </Link>
      ) : null}
    </div>
  );
}
