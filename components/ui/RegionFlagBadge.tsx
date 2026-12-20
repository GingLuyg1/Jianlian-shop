"use client";

import { useState } from "react";
import { simRegionFlagSrc } from "@/lib/catalog/storefront-category-visuals";
import { cn } from "@/lib/utils";

type RegionFlagSize = "sm" | "md" | "lg";

const SIZE_CLASSES: Record<RegionFlagSize, string> = {
  sm: "h-[16px] w-[24px] rounded-[4px] text-[9px]",
  md: "h-[24px] w-[36px] rounded-[5px] text-[10.5px]",
  lg: "h-[24px] w-[36px] rounded-[5px] text-[11px] lg:h-[29px] lg:w-[44px] lg:rounded-[6px] lg:text-xs",
};

/**
 * 标准 3:2 长方形国旗徽标（本地静态 SVG，零外链依赖，带微描边防白底国旗融底）。
 * 当遇到未内置国旗的新地区代码时，自动降级为同比例 3:2 长方形两字母代码徽标。
 */
export default function RegionFlagBadge({
  code,
  label,
  size = "lg",
  active = false,
  className,
}: {
  code: string;
  label?: string;
  size?: RegionFlagSize;
  active?: boolean;
  className?: string;
}) {
  const flagSrc = simRegionFlagSrc(code);
  const [failed, setFailed] = useState(false);

  if (flagSrc && !failed) {
    return (
      <span
        data-region-flag={code.toUpperCase()}
        className={cn(
          "relative inline-flex shrink-0 items-center justify-center overflow-hidden bg-[#f8f3ec] transition-all duration-200",
          SIZE_CLASSES[size],
          active
            ? "scale-[1.04] ring-1 ring-orange-500/60 shadow-[0_7px_16px_-6px_rgba(216,90,22,0.48),0_0_0_2px_rgba(249,115,22,0.16)]"
            : "ring-1 ring-inset ring-black/[0.11] shadow-[0_4px_10px_-5px_rgba(72,46,22,0.3)] group-hover:scale-[1.04]",
          className
        )}
      >
        <img
          src={flagSrc}
          alt={label ? `${label}国旗` : code}
          loading="eager"
          fetchPriority="high"
          decoding="sync"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] bg-gradient-to-b from-white/18 via-transparent to-black/[0.06] ring-1 ring-inset ring-black/[0.08]"
        />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      data-region-flag-fallback={code.toUpperCase()}
      className={cn(
        "inline-flex shrink-0 items-center justify-center font-bold tracking-wide transition-all duration-200",
        SIZE_CLASSES[size],
        active
          ? "bg-gradient-to-br from-[#f38d42] to-[#d85a16] text-white shadow-[0_6px_14px_-5px_rgba(216,90,22,0.55),inset_0_1px_0_rgba(255,255,255,0.38)]"
          : "border border-orange-200/75 bg-gradient-to-br from-white via-[#fffcf8] to-[#ffefe0]/85 text-[#c9581a] shadow-[inset_0_1px_0_#fff,0_4px_10px_-6px_rgba(125,78,38,0.28)] group-hover:scale-[1.03]",
        className
      )}
    >
      {code}
    </span>
  );
}
