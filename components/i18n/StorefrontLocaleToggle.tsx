"use client";

import { Globe } from "lucide-react";
import { useStorefrontLocale } from "@/lib/i18n/storefront-translator";
import { cn } from "@/lib/utils";

type StorefrontLocaleToggleProps = {
  variant?: "topbar" | "mobile" | "drawer" | "auth";
  className?: string;
};

export default function StorefrontLocaleToggle({
  variant = "topbar",
  className,
}: StorefrontLocaleToggleProps) {
  const { locale, toggleLocale } = useStorefrontLocale();
  const isZh = locale === "zh-CN";

  return (
    <button
      type="button"
      onClick={toggleLocale}
      data-no-translate="true"
      data-testid={`storefront-locale-toggle-${variant}`}
      aria-label={isZh ? "Switch to English" : "切换为简体中文"}
      title={isZh ? "点击切换为 English" : "Click to switch to 简体中文"}
      className={cn(
        variant === "topbar" &&
          "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full border border-orange-100/90 bg-white/[0.45] px-3 text-[12px] font-semibold text-slate-700 shadow-sm shadow-orange-100/60 transition-all hover:border-orange-200 hover:bg-orange-50/70 hover:text-primary sm:h-9 sm:px-3.5 sm:text-[12.5px]",
        variant === "mobile" &&
          "inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-full border border-orange-200/80 bg-white/90 px-2 text-[11px] font-semibold text-slate-700 shadow-xs transition-colors hover:border-orange-300 hover:bg-orange-50/80 hover:text-primary active:scale-[0.97]",
        variant === "drawer" &&
          "flex h-9 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-orange-200/80 bg-white/90 text-[12.5px] font-semibold text-slate-700 shadow-xs transition-colors hover:border-orange-300 hover:bg-orange-50/80 hover:text-primary active:scale-[0.98]",
        variant === "auth" &&
          "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-orange-200/80 bg-white/80 px-3.5 text-xs font-semibold text-slate-700 shadow-sm backdrop-blur-md transition-all hover:border-orange-300 hover:bg-white hover:text-primary",
        className
      )}
    >
      <Globe className={cn("shrink-0 text-orange-500", variant === "mobile" ? "h-3 w-3" : "h-3.5 w-3.5")} />
      <span className="whitespace-nowrap">
        {variant === "drawer"
          ? isZh
            ? "语言：中文 / EN"
            : "Language: EN / 中文"
          : isZh
            ? "中文"
            : "EN"}
      </span>
    </button>
  );
}
