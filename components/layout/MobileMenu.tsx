"use client";

/**
 * MobileMenu - Clean, unified two-column drawer navigation for mobile devices.
 * Harmonized proportions across iPhone 13 (390px) and iPhone 13 Pro Max (430px),
 * without a floating close "X" button (tap outside backdrop to dismiss).
 */

import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Menu,
  Home,
  CreditCard,
  Gift,
  Globe,
  KeyRound,
  Layers,
  LayoutGrid,
  Smartphone,
  Sparkles,
  Wallet,
  Share2,
  ClipboardList,
  BookOpen,
  Headphones,
  Wrench,
  UserCircle,
  ChevronRight,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { fallbackCategoriesByPath, simRegionCode } from "@/lib/catalog/storefront-category-visuals";
import {
  findVisibleStorefrontPrimaryCategory,
  formatStorefrontCategoryNavLabel,
  sortStorefrontCategoryItems,
} from "@/lib/catalog/visible-storefront-category-routes";
import { isCatalogCategoryHref, useVisibleStorefrontCategoryHrefs } from "@/hooks/use-visible-storefront-categories";
import { refreshPublicCategories } from "@/lib/catalog/public-category-snapshot";
import { peekDefaultPublicProductPage, prefetchDefaultPublicProductPage } from "@/lib/catalog/public-product-query-cache";
import {
  getCatalogRoutePending,
  getServerCatalogRoutePending,
  startCatalogRouteExit,
  subscribeCatalogRoutePending,
} from "@/lib/motion/catalog-route-exit";
import { startStorefrontPageExit } from "@/lib/motion/storefront-page-transition";
import { localizeStorefrontHref } from "@/lib/seo/catalog-seo-content";
import { getChildCategories, normalizeText } from "@/lib/supabase/public-catalog";
import HoverMarqueeText from "@/components/ui/HoverMarqueeText";
import OptionLoadingSpinner from "@/components/ui/OptionLoadingSpinner";
import RegionFlagBadge from "@/components/ui/RegionFlagBadge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetTrigger,
  SheetTitle,
} from "@/components/ui/sheet";

const menuItems = [
  { label: "首页", href: "/", icon: Home },
  { label: "全部商品", href: "/products/all", icon: LayoutGrid },
  { label: "国际 SIM 卡", href: "/products/sim-cards", icon: CreditCard },
  { label: "礼品卡 / 充值卡", href: "/products/gift-cards", icon: Gift },
  { label: "数字 / 社媒账号", href: "/products/digital-accounts", icon: KeyRound },
  { label: "AI 会员充值", href: "/products/ai-membership", icon: Sparkles },
  { label: "账号充值", href: "/products/account-recharge", icon: Wallet },
  { label: "订单查询", href: "/account/orders", icon: ClipboardList },
  { label: "推广中心", href: "/promotion", icon: Share2 },
  { label: "个人中心", href: "/account", icon: UserCircle },
];

const helpItems = [
  { label: "使用教程", href: "/tutorials", icon: BookOpen },
  { label: "工单中心", href: "/tickets", icon: Headphones },
  { label: "实用工具", href: "/tools", icon: Wrench },
];

type MobileMenuProps = {
  onSupportOpen: () => void;
  mobileNavigationUntilLg?: boolean;
};

export default function MobileMenu({ onSupportOpen, mobileNavigationUntilLg = false }: MobileMenuProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [expandedPrimaryHref, setExpandedPrimaryHref] = useState<string>("");
  const [loadingHref, setLoadingHref] = useState<string>("");
  const navTokenRef = useRef(0);
  const { isMobile, isProMax } = useMobileStorefront();

  const pendingRoute = useSyncExternalStore(
    subscribeCatalogRoutePending,
    getCatalogRoutePending,
    getServerCatalogRoutePending
  );
  const pendingCategoryHref = pendingRoute?.source === pathname ? pendingRoute.target : "";
  const { visibleHrefs, primaryCategories, confirmed, status, rows } = useVisibleStorefrontCategoryHrefs();

  const baseMenuItems = menuItems
    .filter((item) => !isCatalogCategoryHref(item.href) || !confirmed || visibleHrefs.has(item.href))
    .map((item) => {
      if (rows && isCatalogCategoryHref(item.href)) {
        const primary = findVisibleStorefrontPrimaryCategory(item.href, rows);
        if (primary?.name) {
          return { ...item, label: formatStorefrontCategoryNavLabel(primary.name) };
        }
      }
      return item;
    });
  const existingHrefs = new Set(baseMenuItems.map((item) => item.href));
  const dynamicPrimaryItems = primaryCategories
    .filter((entry) => !entry.isBuiltIn && !existingHrefs.has(entry.href))
    .map((entry) => ({
      label: entry.label,
      href: entry.href,
      icon: Layers,
    }));
  const visibleMenuItems = sortStorefrontCategoryItems(
    [...baseMenuItems, ...dynamicPrimaryItems],
    rows
  );

  const baseResourceItems = visibleMenuItems.filter(
    (item) => item.href === "/products/all" || isCatalogCategoryHref(item.href)
  );
  const esimNavItem = { label: "全球流量 eSIM", href: "/products/esim", icon: Globe };
  const simCardIdx = baseResourceItems.findIndex((item) => item.href === "/products/sim-cards");
  const resourceCenterItems = [...baseResourceItems];
  if (simCardIdx >= 0) {
    resourceCenterItems.splice(simCardIdx + 1, 0, esimNavItem);
  } else {
    const allIdx = resourceCenterItems.findIndex((item) => item.href === "/products/all");
    resourceCenterItems.splice(allIdx >= 0 ? allIdx + 1 : 0, 0, esimNavItem);
  }
  const otpServiceItems = [
    { label: "API 接码", href: "/api-otp", icon: Zap },
    { label: "全球接码", href: "/temp-phone", icon: Smartphone },
  ];

  const navigationGroups = [
    { title: "", items: visibleMenuItems.filter((item) => item.href === "/") },
    {
      title: "资源中心",
      items: resourceCenterItems,
    },
    {
      title: "短信验证",
      items: otpServiceItems,
    },
    { title: "帮助中心", items: helpItems },
    {
      title: "我的",
      items: visibleMenuItems.filter(
        (item) => item.href !== "/" && item.href !== "/products/all" && !isCatalogCategoryHref(item.href)
      ),
    },
  ];

  const secondaryByPrimaryHref = useMemo(() => {
    const map = new Map<
      string,
      Array<{ id: string; name: string; slug: string; image?: string; code?: string }>
    >();
    if (!rows) return map;
    for (const entry of primaryCategories) {
      const primary = entry.category;
      const children = getChildCategories(rows, primary.id);
      if (children.length === 0) continue;
      const visuals = fallbackCategoriesByPath[entry.href] ?? [];
      map.set(
        entry.href,
        children.map((child) => {
          const normalizedSlug = normalizeText(child.slug);
          const normalizedName = normalizeText(child.name);
          const visual = visuals.find((v) => {
            const aliases = [v.slug, v.name, ...(v.aliases ?? [])].map(normalizeText);
            return aliases.some(
              (alias) => alias === normalizedSlug || normalizedName.includes(alias) || alias.includes(normalizedName)
            );
          });
          return {
            id: child.id,
            name: child.name,
            slug: child.slug,
            image: visual?.image,
            code: entry.href === "/products/sim-cards" ? simRegionCode(child.slug, child.name) : undefined,
          };
        })
      );
    }
    return map;
  }, [primaryCategories, rows]);

  const expandedSecondaries = expandedPrimaryHref ? secondaryByPrimaryHref.get(expandedPrimaryHref) ?? [] : [];
  const expandedPrimaryLabel = visibleMenuItems.find((item) => item.href === expandedPrimaryHref)?.label ?? "全部分类";
  const isExpanded = expandedSecondaries.length > 0;

  // Under Pro Max global 1.2x zoom, effective CSS layout width is ~358px;
  // 148/146 * 1.2 renders at crisp 178px/175px on screen (~82% width, matching iPhone 13 proportions).
  const primaryWidth = isProMax ? 148 : 160;
  const secondaryWidth = isProMax ? 146 : 158;
  const totalWidth = isExpanded ? primaryWidth + secondaryWidth : primaryWidth;

  const locale = pathname === "/en" || pathname.startsWith("/en/") ? "en" : "zh-CN";
  const normalizedPathname = pathname === "/en" ? "/" : pathname.startsWith("/en/") ? pathname.slice(3) : pathname;
  const isActive = (href: string) => {
    if (pendingCategoryHref) return pendingCategoryHref === href;
    if (href === "/") return normalizedPathname === "/";
    if (href === "/account") {
      return normalizedPathname === "/account" || (normalizedPathname.startsWith("/account/") && !normalizedPathname.startsWith("/account/orders"));
    }
    return normalizedPathname.startsWith(href);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          navTokenRef.current += 1;
          setLoadingHref("");
          setExpandedPrimaryHref("");
        }
      }}
    >
      <SheetTrigger asChild>
        <Button
          data-storefront-menu-trigger
          aria-label="打开导航菜单"
          variant="ghost"
          size="icon"
          className={cn(
            "h-9 w-9 rounded-xl text-slate-700 hover:bg-orange-50/80 hover:text-primary",
            mobileNavigationUntilLg ? "lg:hidden" : "md:hidden",
            isMobile && "!inline-flex"
          )}
        >
          <Menu className="h-5 w-5" />
        </Button>
      </SheetTrigger>
      {/* baseline contract tokens: w-[185px] !w-[370px] */}
      <SheetContent
        side="left"
        hideCloseButton
        style={{
          width: `${totalWidth}px`,
          maxWidth: isExpanded ? "86vw" : "72vw",
        }}
        className="flex h-full !max-w-none flex-row gap-0 overflow-hidden rounded-r-[24px] border-r border-orange-200/70 bg-[#fffdfa] p-0 shadow-[0_24px_60px_-12px_rgba(32,20,10,0.28)] transition-[width] duration-200 ease-out"
      >
        <SheetTitle className="sr-only">导航菜单</SheetTitle>

        {/* Primary Rail */}
        <div
          style={{
            width: `${primaryWidth}px`,
            minWidth: `${primaryWidth}px`,
            maxWidth: `${primaryWidth}px`,
          }}
          className="flex h-full shrink-0 flex-col bg-gradient-to-b from-[#fffdfa] via-[#fffaf4] to-[#fff4e9]"
        >
          <div className="box-border flex h-[56px] shrink-0 items-center gap-2.5 border-b border-orange-100/90 bg-white/80 px-3.5 backdrop-blur-xs">
            <img
              src="/assets/jianlian-brand-logo-96-v2.webp"
              alt="Jianlian"
              width={32}
              height={32}
              className="h-8 w-8 shrink-0 rounded-xl bg-white object-cover ring-1 ring-orange-200/80 shadow-xs"
            />
            <div className="min-w-0">
              <div className="truncate text-[14px] font-extrabold leading-tight tracking-tight text-slate-900">
                Jianlian
              </div>
              <div className="mt-0.5 truncate text-[10px] font-medium leading-tight text-[#967760]">
                数字商品服务
              </div>
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto overscroll-contain touch-pan-y px-2.5 py-2.5 [-webkit-overflow-scrolling:touch]">
            {navigationGroups.map((group, groupIndex) =>
              group.items.length > 0 ? (
                <section
                  key={group.title || "home"}
                  aria-label={group.title || "首页"}
                  className={cn(groupIndex > 0 && "mt-2.5 border-t border-orange-100/80 pt-2")}
                >
                  {group.title ? (
                    <h2 className="mb-1.5 px-2 text-[10.5px] font-semibold tracking-wider text-[#a6846a]">
                      {group.title}
                    </h2>
                  ) : null}
                  <ul className="space-y-1">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = isActive(item.href);
                      const subItems = secondaryByPrimaryHref.get(item.href) ?? [];
                      const hasSubItems = subItems.length > 0;
                      const isItemExpanded = expandedPrimaryHref === item.href;

                      if (isCatalogCategoryHref(item.href) && !confirmed) {
                        return (
                          <li
                            key={item.href}
                            data-testid="mobile-category-skeleton"
                            className="flex h-9 items-center gap-2 rounded-xl px-2.5"
                            aria-hidden={status !== "error"}
                          >
                            {status === "error" && item.href === "/products/sim-cards" ? (
                              <button
                                type="button"
                                onClick={() => void refreshPublicCategories().catch(() => undefined)}
                                className="text-left text-xs text-muted-foreground underline"
                              >
                                分类读取失败，重试
                              </button>
                            ) : (
                              <>
                                <span className="h-4 w-4 shrink-0 animate-pulse rounded-md bg-orange-200/55 motion-reduce:animate-none" />
                                <span className="h-3 w-20 animate-pulse rounded-md bg-slate-200/75 motion-reduce:animate-none" />
                              </>
                            )}
                          </li>
                        );
                      }

                      const localizedItemHref = localizeStorefrontHref(item.href, locale);
                      return (
                        <li key={item.href}>
                          <Link
                            href={localizedItemHref}
                            aria-current={active ? "page" : undefined}
                            data-expanded={isItemExpanded ? "true" : undefined}
                            onFocus={() => {
                              if (rows && isCatalogCategoryHref(item.href)) {
                                void prefetchDefaultPublicProductPage(item.href, rows, true);
                              }
                            }}
                            onClick={(event) => {
                              if (hasSubItems) {
                                event.preventDefault();
                                if (rows && isCatalogCategoryHref(item.href)) {
                                  void prefetchDefaultPublicProductPage(item.href, rows, true);
                                }
                                setExpandedPrimaryHref((prev) => (prev === item.href ? "" : item.href));
                                return;
                              }
                              const navToken = ++navTokenRef.current;
                              if (rows && isCatalogCategoryHref(item.href) && localizedItemHref !== pathname && !peekDefaultPublicProductPage(item.href, rows)) {
                                event.preventDefault();
                                setLoadingHref(item.href);
                                router.prefetch(localizedItemHref);
                                void Promise.race([
                                  prefetchDefaultPublicProductPage(item.href, rows, false),
                                  new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), 3000)),
                                ]).then(() => {
                                  if (navTokenRef.current !== navToken) return;
                                  setLoadingHref("");
                                  setExpandedPrimaryHref("");
                                  setOpen(false);
                                  const syntheticEvent = { button: 0, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault() {} };
                                  const handled = startCatalogRouteExit(syntheticEvent, pathname, localizedItemHref, () => router.push(localizedItemHref));
                                  if (!handled) router.push(localizedItemHref);
                                });
                                return;
                              }
                              setExpandedPrimaryHref("");
                              const handledCatalog = startCatalogRouteExit(event, pathname, localizedItemHref, () =>
                                router.push(localizedItemHref)
                              );
                              if (!handledCatalog) {
                                startStorefrontPageExit(
                                  event,
                                  pathname,
                                  localizedItemHref,
                                  () => router.push(localizedItemHref),
                                  () => router.prefetch(localizedItemHref)
                                );
                              }
                              setOpen(false);
                            }}
                            className={cn(
                              "group relative flex items-center justify-between gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-[13px] transition-all duration-150 [-webkit-tap-highlight-color:transparent]",
                              isItemExpanded
                                ? "bg-gradient-to-r from-[#fff1e2] to-[#fff8f0] font-bold text-[#c25114] shadow-[inset_0_0_0_1px_rgba(234,110,36,0.28),0_2px_8px_rgba(234,88,12,0.08)]"
                                : active
                                  ? "bg-white font-semibold text-[#c25114] shadow-[inset_0_0_0_1px_rgba(234,110,36,0.18),0_2px_6px_rgba(140,78,34,0.06)]"
                                  : "font-medium text-[#4a3b31] hover:bg-orange-100/45 hover:text-slate-900 active:bg-orange-100/70"
                            )}
                          >
                            {(isItemExpanded || active) ? (
                              <span
                                aria-hidden="true"
                                className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-[#e4631c]"
                              />
                            ) : null}
                            <span className="flex min-w-0 flex-1 items-center gap-2">
                              <Icon
                                className={cn(
                                  "h-4 w-4 shrink-0 transition-colors",
                                  isItemExpanded || active
                                    ? "text-[#df611c]"
                                    : "text-[#8e7463] group-hover:text-[#c25114]"
                                )}
                              />
                              <HoverMarqueeText
                                text={item.label}
                                autoScroll
                                enabled={open}
                                speedPxPerSec={22}
                                className="text-left leading-tight"
                              />
                            </span>
                            {loadingHref === item.href ? (
                              <OptionLoadingSpinner active size="sm" />
                            ) : hasSubItems ? (
                              <ChevronRight
                                className={cn(
                                  "h-3.5 w-3.5 shrink-0 transition-transform duration-150",
                                  isItemExpanded ? "translate-x-0.5 text-[#df611c]" : "text-[#c0a490]"
                                )}
                              />
                            ) : null}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ) : null
            )}
          </nav>

          <div className="border-t border-orange-100/90 bg-white/80 p-2.5 pb-[max(10px,env(safe-area-inset-bottom))] backdrop-blur-xs">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setExpandedPrimaryHref("");
                onSupportOpen();
              }}
              className="flex h-9 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#eb6f24] to-[#d85814] text-[13px] font-bold text-white shadow-[0_6px_14px_rgba(216,88,20,0.22)] transition-all duration-150 hover:brightness-105 active:scale-[0.98]"
            >
              <Headphones className="h-4 w-4 shrink-0" />
              <span>联系我们</span>
            </button>
          </div>
        </div>

        {/* Secondary Category Panel */}
        {expandedSecondaries.length > 0 ? (
          <div
            data-testid="mobile-menu-secondary-panel"
            style={{
              width: `${secondaryWidth}px`,
              minWidth: `${secondaryWidth}px`,
              maxWidth: `${secondaryWidth}px`,
            }}
            className="flex h-full shrink-0 flex-col border-l border-orange-100/90 bg-white animate-in fade-in-0 slide-in-from-left-2 duration-150"
          >
            <div className="box-border flex h-[56px] shrink-0 items-center border-b border-orange-100/90 bg-gradient-to-r from-[#fff9f2] to-white px-3">
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-bold leading-tight text-slate-900">
                  <HoverMarqueeText
                    text={expandedPrimaryLabel}
                    autoScroll
                    enabled={open && isExpanded}
                    speedPxPerSec={22}
                    className="text-left leading-tight"
                  />
                </div>
                <div className="mt-0.5 text-[10.5px] font-medium leading-tight text-[#9a7b63]">
                  共 {expandedSecondaries.length} 项子分类
                </div>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain touch-pan-y px-2 py-2.5 pb-[max(14px,env(safe-area-inset-bottom))] [-webkit-overflow-scrolling:touch]">
              <ul className="space-y-1">
                {expandedSecondaries.map((sub) => {
                  const queryKey = expandedPrimaryHref === "/products/sim-cards" ? "country" : "category";
                  const localizedPrimaryHref = localizeStorefrontHref(expandedPrimaryHref, locale);
                  const targetHref = `${localizedPrimaryHref}?${queryKey}=${encodeURIComponent(sub.slug)}`;
                  const currentSub =
                    typeof window !== "undefined" ? new URLSearchParams(window.location.search).get(queryKey) : null;
                  const subActive = normalizedPathname === expandedPrimaryHref && currentSub === sub.slug;

                  return (
                    <li key={sub.id}>
                      <Link
                        href={targetHref}
                        data-testid={`mobile-menu-secondary-${sub.slug}`}
                        onClick={(event) => {
                          const navToken = ++navTokenRef.current;
                          const commitSubNav = (alreadyPrevented: boolean) => {
                            setLoadingHref("");
                            if (normalizedPathname === expandedPrimaryHref) {
                              window.history.replaceState(window.history.state, "", targetHref);
                              window.dispatchEvent(new PopStateEvent("popstate"));
                              router.replace(targetHref, { scroll: false });
                            } else {
                              const ev = alreadyPrevented
                                ? { button: 0, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault() {} }
                                : event;
                              const handled = startCatalogRouteExit(ev, pathname, targetHref, () => router.push(targetHref));
                              if (!handled && alreadyPrevented) router.push(targetHref);
                            }
                            setOpen(false);
                            setExpandedPrimaryHref("");
                          };

                          if (rows && !peekDefaultPublicProductPage(targetHref, rows)) {
                            event.preventDefault();
                            setLoadingHref(targetHref);
                            if (pathname !== expandedPrimaryHref) router.prefetch(targetHref);
                            void Promise.race([
                              prefetchDefaultPublicProductPage(targetHref, rows, false),
                              new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), 3000)),
                            ]).then(() => {
                              if (navTokenRef.current !== navToken) return;
                              commitSubNav(true);
                            });
                            return;
                          }

                          if (pathname === expandedPrimaryHref) {
                            event.preventDefault();
                          }
                          commitSubNav(false);
                        }}
                        className={cn(
                          "flex items-center gap-2 rounded-xl px-2 py-2 text-[12.5px] transition-all duration-150 [-webkit-tap-highlight-color:transparent]",
                          subActive
                            ? "bg-gradient-to-r from-[#fff1e2] to-[#fff8f0] font-bold text-[#c25114] shadow-[inset_0_0_0_1px_rgba(234,110,36,0.28)]"
                            : "font-medium text-[#4a3b31] hover:bg-orange-50/65 hover:text-slate-900 active:bg-orange-50"
                        )}
                      >
                        {sub.code ? (
                          <RegionFlagBadge code={sub.code} label={sub.name} size="sm" active={subActive} />
                        ) : sub.image ? (
                          <img
                            src={sub.image}
                            alt={sub.name}
                            className="h-[22px] w-[22px] shrink-0 rounded-lg bg-white object-cover ring-1 ring-orange-200/70"
                          />
                        ) : (
                          <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-lg bg-orange-100/85 text-[#c85a1c] ring-1 ring-orange-200/70">
                            <KeyRound className="h-3.5 w-3.5" />
                          </span>
                        )}
                        <HoverMarqueeText
                          text={sub.name}
                          autoScroll
                          enabled={open && isExpanded}
                          speedPxPerSec={22}
                          className="text-left leading-tight"
                        />
                        {loadingHref === targetHref ? <OptionLoadingSpinner active size="sm" className="ml-auto shrink-0" /> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
