"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, Home, LayoutGrid, Smartphone } from "lucide-react";

import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { cn } from "@/lib/utils";
import { useStorefrontLocale } from "@/lib/i18n/storefront-translator";
import { localizeShellReactNodeForEn } from "@/lib/i18n/localize-shell-react-node";

interface MobileBottomTabBarProps {
  mobileNavigationUntilLg?: boolean;
  hidden?: boolean;
}

export default function MobileBottomTabBar({
  mobileNavigationUntilLg = false,
  hidden = false,
}: MobileBottomTabBarProps) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const pathname = usePathname() || "/";
  const { isMobile, previewWidth } = useMobileStorefront();

  if (hidden) return null;

  const isEn = pathname === "/en" || pathname.startsWith("/en/");
  const normalizedPath =
    pathname === "/en" ? "/" : pathname.startsWith("/en/") ? pathname.slice(3) : pathname;

  const tabs = [
    {
      key: "home",
      label: isEn ? "Home" : "首页",
      href: isEn ? "/en" : "/",
      icon: Home,
      active: normalizedPath === "/",
    },
    {
      key: "catalog",
      label: isEn ? "Catalog" : "分类",
      href: isEn ? "/en/products/all" : "/products/all",
      icon: LayoutGrid,
      active: normalizedPath.startsWith("/products"),
    },
    {
      key: "sms",
      label: isEn ? "SMS" : "接码",
      href: isEn ? "/en/temp-phone" : "/temp-phone",
      icon: Smartphone,
      active: normalizedPath.startsWith("/temp-phone") || normalizedPath.startsWith("/api-otp"),
    },
    {
      key: "orders",
      label: isEn ? "Orders" : "订单",
      href: isEn ? "/en/orders" : "/account/orders",
      icon: ClipboardList,
      active:
        normalizedPath.startsWith("/account/orders") ||
        normalizedPath.startsWith("/orders") ||
        normalizedPath.startsWith("/order-query") ||
        normalizedPath.startsWith("/order-success"),
    },
  ];

  const maxWidthStyle = previewWidth && previewWidth <= 480 ? `${previewWidth}px` : undefined;

  return localizeShellReactNodeForEn(__jlIsEn, ((
    <nav
      data-testid="mobile-bottom-tab-bar"
      aria-label={isEn ? "Primary mobile navigation" : "手机端底部主导航"}
      style={maxWidthStyle ? { maxWidth: maxWidthStyle } : undefined}
      className={cn(
        "fixed bottom-0 left-0 right-0 z-[58] mx-auto border-t border-orange-200/80 bg-[#fffaf4]/92 pb-[max(6px,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-8px_24px_rgba(92,50,18,0.08)] backdrop-blur-xl",
        isMobile ? "block" : mobileNavigationUntilLg ? "lg:hidden" : "md:hidden"
      )}
    >
      <div className="grid grid-cols-4 items-center px-1.5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <Link
              key={tab.key}
              href={tab.href}
              aria-current={tab.active ? "page" : undefined}
              className={cn(
                "flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 transition-colors [-webkit-tap-highlight-color:transparent] active:scale-[0.97]",
                tab.active
                  ? "text-primary"
                  : "text-[#6e5d50] hover:text-[#2a2018]"
              )}
            >
              <span
                className={cn(
                  "flex h-6 w-10 items-center justify-center rounded-full transition-colors",
                  tab.active ? "bg-orange-100/90 text-primary" : "bg-transparent"
                )}
              >
                <Icon className={cn("h-[18px] w-[18px]", tab.active ? "stroke-[2.4]" : "stroke-[1.9]")} />
              </span>
              <span
                className={cn(
                  "text-[10.5px] leading-none",
                  tab.active ? "font-bold text-primary" : "font-medium"
                )}
              >
                {tab.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  )));
}
