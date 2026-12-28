"use client";

import { usePathname, useRouter } from "next/navigation";
import { Globe } from "lucide-react";
import { useStorefrontLocale } from "@/lib/i18n/storefront-translator";
import { cn } from "@/lib/utils";
import liquidStyles from "@/components/layout/LiquidGlassTopBar.module.css";

type StorefrontLocaleToggleProps = {
  variant?: "topbar" | "mobile" | "drawer" | "auth";
  compact?: boolean;
  className?: string;
};

export default function StorefrontLocaleToggle({
  variant = "topbar",
  compact = false,
  className,
}: StorefrontLocaleToggleProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { locale, toggleLocale } = useStorefrontLocale();
  const isZh = locale === "zh-CN";

  const handleToggle = () => {
    const nextIsZh = !isZh;
    toggleLocale();
    if (!pathname) return;
    const search = typeof window !== "undefined" ? window.location.search : "";
    if (nextIsZh && (pathname === "/en" || pathname.startsWith("/en/"))) {
      const stripped = pathname === "/en" ? "/" : pathname.slice(3) || "/";
      const targetPath = stripped === "/orders" ? "/account/orders" : stripped;
      router.push(`${targetPath}${search}`);
      return;
    }
    if (!nextIsZh && !pathname.startsWith("/en")) {
      const enTarget =
        pathname === "/"
          ? "/en"
          : pathname === "/account/orders" || pathname === "/order-query"
            ? "/en/orders"
            : pathname.startsWith("/products/") ||
                pathname === "/temp-phone" ||
                pathname === "/api-otp" ||
                pathname === "/api-docs" ||
                pathname === "/tickets" ||
                pathname === "/login" ||
                pathname === "/register" ||
                pathname === "/tutorials" ||
                pathname === "/tools"
              ? `/en${pathname}`
              : null;
      if (enTarget) {
        router.push(`${enTarget}${search}`);
      }
    }
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      data-no-translate="true"
      data-testid={`storefront-locale-toggle-${variant}`}
      aria-label={isZh ? "Switch to English" : "切换为简体中文"}
      title={isZh ? "点击切换为 English" : "Click to switch to 简体中文"}
      className={cn(
        variant === "topbar" &&
          "inline-flex h-9 shrink-0 items-center justify-center rounded-full border border-orange-100/90 bg-white/[0.45] px-2.5 text-[12.5px] font-semibold text-slate-700 shadow-sm shadow-orange-100/60 transition-colors hover:border-orange-200 hover:bg-orange-50/70 hover:text-primary",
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
      {variant === "topbar" ? (
        <span className={liquidStyles.collapsibleText} data-compact={compact ? "true" : "false"}>
          <span className={liquidStyles.collapsibleTextInner}>{isZh ? "中文" : "EN"}</span>
        </span>
      ) : (
        <span>
          {variant === "drawer"
            ? isZh
              ? "语言：中文 / EN"
              : "Language: EN / 中文"
            : isZh
              ? "中文"
              : "EN"}
        </span>
      )}
    </button>
  );
}
