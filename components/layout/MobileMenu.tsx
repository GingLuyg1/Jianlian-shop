"use client";

/**
 * MobileMenu - Drawer navigation for mobile devices
 */

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Menu,
  Home,
  CreditCard,
  Gift,
  KeyRound,
  LayoutGrid,
  Sparkles,
  Wallet,
  Share2,
  ClipboardList,
  BookOpen,
  HelpCircle,
  Headphones,
  Wrench,
  UserCircle,
  ChevronRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import selectionMotion from "@/components/ui/SelectionMotion.module.css";
import { fallbackCategoriesByPath, simRegionCode } from "@/lib/catalog/storefront-category-visuals";
import {
  findVisibleStorefrontPrimaryCategory,
  sortStorefrontCategoryItems,
} from "@/lib/catalog/visible-storefront-category-routes";
import { isCatalogCategoryHref, useVisibleStorefrontCategoryHrefs } from "@/hooks/use-visible-storefront-categories";
import { refreshPublicCategories } from "@/lib/catalog/public-category-snapshot";
import { prefetchDefaultPublicProductPage } from "@/lib/catalog/public-product-query-cache";
import { getCatalogRoutePending, getServerCatalogRoutePending, startCatalogRouteExit, subscribeCatalogRoutePending } from "@/lib/motion/catalog-route-exit";
import { startStorefrontPageExit } from "@/lib/motion/storefront-page-transition";
import { getChildCategories, normalizeText } from "@/lib/supabase/public-catalog";
import HoverMarqueeText from "@/components/ui/HoverMarqueeText";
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
  { label: "工单中心", href: "/faq", icon: Headphones },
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
  const { isMobile, previewWidth } = useMobileStorefront();
  const [windowWidth, setWindowWidth] = useState<number>(390);

  useEffect(() => {
    const update = () => setWindowWidth(window.innerWidth);
    update();
    window.addEventListener("resize", update, { passive: true });
    return () => window.removeEventListener("resize", update);
  }, []);

  // 当在电脑宽屏模拟预览时（windowWidth >= 1024 且 previewWidth 有值）：以 previewWidth 为准
  // 当真机或窄屏窗口时：以真实设备视口 windowWidth 为准
  const effectiveWidth = (windowWidth >= 1024 && previewWidth !== null) ? previewWidth : windowWidth;
  const isProMax = effectiveWidth >= 412;

  const pendingRoute = useSyncExternalStore(subscribeCatalogRoutePending, getCatalogRoutePending, getServerCatalogRoutePending);
  const pendingCategoryHref = pendingRoute?.source === pathname ? pendingRoute.target : "";
  const { visibleHrefs, confirmed, status, rows } = useVisibleStorefrontCategoryHrefs();
  const visibleMenuItems = sortStorefrontCategoryItems(
    menuItems
      .filter((item) => !isCatalogCategoryHref(item.href) || !confirmed || visibleHrefs.has(item.href))
      .map((item) => {
        if (rows && isCatalogCategoryHref(item.href)) {
          const primary = findVisibleStorefrontPrimaryCategory(item.href, rows);
          if (primary?.name) {
            const normalizedLabel = primary.name
              .replace(/国际\s*sim\s*卡|国际电话卡/gi, "国际 SIM 卡")
              .replace(/数字\s*\/\s*社媒账号/g, "数字 / 社媒账号")
              .replace(/礼品卡\s*\/\s*充值卡/g, "礼品卡 / 充值卡");
            return { ...item, label: normalizedLabel };
          }
        }
        return item;
      }),
    rows
  );
  const navigationGroups = [
    { title: "", items: visibleMenuItems.filter((item) => item.href === "/") },
    { title: "资源中心", items: visibleMenuItems.filter((item) => item.href === "/products/all" || isCatalogCategoryHref(item.href)) },
    { title: "帮助中心", items: helpItems },
    { title: "我的", items: visibleMenuItems.filter((item) => item.href !== "/" && item.href !== "/products/all" && !isCatalogCategoryHref(item.href)) },
  ];

  const secondaryByPrimaryHref = useMemo(() => {
    const map = new Map<
      string,
      Array<{ id: string; name: string; slug: string; image?: string; code?: string }>
    >();
    if (!rows) return map;
    for (const item of menuItems) {
      if (!isCatalogCategoryHref(item.href)) continue;
      const primary = findVisibleStorefrontPrimaryCategory(item.href, rows);
      if (!primary) continue;
      const children = getChildCategories(rows, primary.id);
      if (children.length === 0) continue;
      const visuals = fallbackCategoriesByPath[item.href] ?? [];
      map.set(
        item.href,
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
            code: item.href === "/products/sim-cards" ? simRegionCode(child.slug, child.name) : undefined,
          };
        })
      );
    }
    return map;
  }, [rows]);

  const expandedSecondaries = expandedPrimaryHref ? secondaryByPrimaryHref.get(expandedPrimaryHref) ?? [] : [];
  const expandedPrimaryLabel = visibleMenuItems.find((item) => item.href === expandedPrimaryHref)?.label ?? "分类直达";
  const isExpanded = expandedSecondaries.length > 0;

  // 手机端选项栏尺寸规格：
  // 1. iPhone 13（标屏，宽 < 412px）：
  //    - 一二级选项栏在原 146/133 基础上再等比例缩小 20%（更加小巧精致，视野更开阔）
  //    - 一级选项栏宽度：117px（146px * 0.8）
  //    - 二级选项栏宽度：106px（133px * 0.8）
  //    - 两栏展开总宽：223px（390px 视口留白充足）
  //    - 顶栏占位高度：46px（58px * 0.8）
  // 2. iPhone 13 Pro Max（大屏，宽 >= 412px）：
  //    - 一级选项栏宽度：236px，二级选项栏宽度：180px，顶栏高度：74px
  const primaryWidth = isProMax ? 236 : 117;
  const secondaryWidth = isProMax ? 180 : 106;
  const totalWidth = isExpanded ? primaryWidth + secondaryWidth : primaryWidth;

  const isActive = (href: string) => {
    if (pendingCategoryHref) return pendingCategoryHref === href;
    if (href === "/") return pathname === "/";
    if (href === "/account") return pathname === "/account" || (pathname.startsWith("/account/") && !pathname.startsWith("/account/orders"));
    return pathname.startsWith(href);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setExpandedPrimaryHref("");
      }}
    >
      <SheetTrigger asChild>
        <Button
          data-storefront-menu-trigger
          variant="ghost"
          size="icon"
          className={cn(
            isProMax ? "h-11 w-11" : "h-9 w-9",
            mobileNavigationUntilLg ? "lg:hidden" : "md:hidden",
            isMobile && "!inline-flex"
          )}
        >
          <Menu className={cn(isProMax ? "h-[27px] w-[27px]" : "h-5 w-5")} />
        </Button>
      </SheetTrigger>
      {/* baseline contract tokens: w-[185px] !w-[370px] */}
      <SheetContent
        side="left"
        style={{
          width: `${totalWidth}px`,
          maxWidth: isExpanded ? "86vw" : "75vw",
        }}
        className={cn(
          "flex h-full !max-w-none flex-row gap-0 overflow-hidden border-r border-orange-200/80 bg-gradient-to-b from-[#fffdfa] via-[#fffaf4] to-[#fff4e8] p-0 shadow-[0_20px_48px_rgba(92,50,18,0.16)] transition-[width] duration-200 ease-out",
          isProMax
            ? "[&>button]:right-3 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:border [&>button]:border-orange-200/70 [&>button]:bg-white/90 [&>button]:text-amber-900/75 [&>button]:shadow-xs [&>button]:transition-colors [&>button]:hover:bg-orange-50"
            : "[&>button]:right-1.5 [&>button]:top-2.5 [&>button]:flex [&>button]:h-6 [&>button]:w-6 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:border [&>button]:border-orange-200/70 [&>button]:bg-white/90 [&>button]:text-amber-900/75 [&>button]:shadow-xs [&>button]:transition-colors [&>button]:hover:bg-orange-50 [&>button>svg]:h-3.5 [&>button>svg]:w-3.5"
        )}
      >
        <SheetTitle className="sr-only">导航菜单</SheetTitle>
        <div
          style={{
            width: `${primaryWidth}px`,
            minWidth: `${primaryWidth}px`,
            maxWidth: `${primaryWidth}px`,
          }}
          className="flex h-full shrink-0 flex-col bg-gradient-to-b from-[#fffdfa] via-[#fff9f2] to-[#fff3e6]"
        >
          <div
            className={cn(
              "box-border flex shrink-0 items-center border-b border-orange-200/65 bg-white/70 backdrop-blur-xs",
              isProMax ? "h-[74px] min-h-[74px] max-h-[74px] px-3.5 pr-11" : "h-[46px] min-h-[46px] max-h-[46px] px-2 pr-7"
            )}
          >
            <div className={cn("flex min-w-0 items-center", isProMax ? "gap-2.5" : "gap-1.5")}>
              <img
                src="/assets/jianlian-brand-logo-96.webp"
                alt="Jianlian"
                width={40}
                height={40}
                className={cn(
                  "shrink-0 rounded-lg bg-white object-cover ring-1 ring-orange-200/80 shadow-xs",
                  isProMax ? "h-10 w-10 rounded-xl" : "h-[20px] w-[20px]"
                )}
              />
              <div className="min-w-0">
                <div className={cn("whitespace-nowrap font-extrabold leading-tight tracking-tight text-slate-900", isProMax ? "text-[17px]" : "text-[10.5px]")}>
                  Jianlian
                </div>
                <div className={cn("mt-0.5 whitespace-nowrap leading-tight text-[#8f715c]", isProMax ? "text-[12.5px]" : "text-[7.5px]")}>
                  数字商品服务
                </div>
              </div>
            </div>
          </div>

          <nav className={cn("flex-1 overflow-y-auto overscroll-contain touch-pan-y [-webkit-overflow-scrolling:touch]", isProMax ? "px-3 py-3" : "px-1.5 py-1.5")}>
            {navigationGroups.map((group, groupIndex) => group.items.length > 0 ? (
            <section
              key={group.title || "home"}
              aria-label={group.title || "首页"}
              className={cn(groupIndex > 0 && (isProMax ? "mt-2.5 border-t border-orange-100/90 pt-2" : "mt-1.5 border-t border-orange-100/90 pt-1.5"))}
            >
            {group.title ? (
              <h2
                className={cn(
                  "font-semibold tracking-wider text-[#a07a5c]",
                  isProMax ? "mb-1.5 px-2 text-[12px]" : "mb-1 px-1.5 text-[8.5px]"
                )}
              >
                {group.title}
              </h2>
            ) : null}
            <ul className={cn(isProMax ? "space-y-1.5" : "space-y-0.5")}>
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
                      className={cn(
                        "flex items-center gap-1 rounded-lg",
                        isProMax ? "h-[46px] gap-2 rounded-xl px-3" : "h-[26px] gap-1.5 px-1.5"
                      )}
                      aria-hidden={status !== "error"}
                    >
                      {status === "error" && item.href === "/products/sim-cards" ? (
                        <button type="button" onClick={() => void refreshPublicCategories().catch(() => undefined)} className="text-left text-xs text-muted-foreground underline">分类读取失败，重试</button>
                      ) : (
                        <>
                          <span className={cn("shrink-0 animate-pulse rounded-md bg-orange-200/55 motion-reduce:animate-none", isProMax ? "h-[20px] w-[20px]" : "h-[12px] w-[12px]")} />
                          <span className={cn("animate-pulse rounded-md bg-slate-200/75 motion-reduce:animate-none", isProMax ? "h-3.5 w-24" : "h-2.5 w-14")} />
                        </>
                      )}
                    </li>
                  );
                }
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      data-expanded={isItemExpanded ? "true" : undefined}
                      onFocus={() => { if (rows && isCatalogCategoryHref(item.href)) void prefetchDefaultPublicProductPage(item.href, rows, true); }}
                      onClick={(event) => {
                        if (rows && isCatalogCategoryHref(item.href)) void prefetchDefaultPublicProductPage(item.href, rows);
                        if (hasSubItems) {
                          event.preventDefault();
                          setExpandedPrimaryHref((prev) => (prev === item.href ? "" : item.href));
                          return;
                        }
                        setExpandedPrimaryHref("");
                        const handledCatalog = startCatalogRouteExit(event, pathname, item.href, () => router.push(item.href));
                        if (!handledCatalog) {
                          startStorefrontPageExit(
                            event,
                            pathname,
                            item.href,
                            () => router.push(item.href),
                            () => router.prefetch(item.href)
                          );
                        }
                        setOpen(false);
                      }}
                      className={cn(
                        "group flex items-center justify-between whitespace-nowrap border transition-all duration-150 [-webkit-tap-highlight-color:transparent]",
                        isProMax ? "gap-2 rounded-xl px-3 py-2.5 text-[15.5px]" : "gap-1 rounded-lg px-1.5 py-1.5 text-[10px]",
                        isItemExpanded
                          ? "border-orange-300/80 bg-gradient-to-r from-orange-100/95 via-orange-50 to-amber-50/90 font-bold text-[#c25114] shadow-[0_2px_8px_rgba(234,88,12,0.10)]"
                          : active
                            ? "border-orange-200/80 bg-white/95 font-semibold text-[#c25114] shadow-[0_1px_4px_rgba(140,78,34,0.08)]"
                            : "border-transparent font-medium text-[#4a3b31] hover:bg-orange-100/45 hover:text-slate-900 active:bg-orange-100/70"
                      )}
                    >
                      <span className={cn("flex min-w-0 flex-1 items-center", isProMax ? "gap-2" : "gap-1.5")}>
                        <Icon
                          className={cn(
                            "shrink-0 transition-colors",
                            isProMax ? "h-[19px] w-[19px]" : "h-[12px] w-[12px]",
                            isItemExpanded || active ? "text-[#dc601a]" : "text-[#8e7463] group-hover:text-[#c25114]"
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
                      {hasSubItems ? (
                        <ChevronRight
                          className={cn(
                            "shrink-0 transition-transform duration-150",
                            isProMax ? "h-4 w-4" : "h-3 w-3",
                            isItemExpanded ? "translate-x-0.5 text-[#dc601a]" : "text-[#b89b86]"
                          )}
                        />
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
            </section>
            ) : null)}
          </nav>

          <div className={cn("border-t border-orange-200/65 bg-white/75 backdrop-blur-xs", isProMax ? "p-3" : "p-1.5")}>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setExpandedPrimaryHref("");
                onSupportOpen();
              }}
              className={cn(
                "flex w-full items-center justify-center whitespace-nowrap rounded-lg bg-gradient-to-r from-[#eb6f24] to-[#d85814] font-bold text-white shadow-[0_4px_12px_rgba(216,88,20,0.22)] transition-all duration-150 hover:brightness-105 active:scale-[0.98]",
                isProMax ? "gap-1.5 rounded-xl py-3 text-[15.5px]" : "gap-1 py-1.5 text-[10px]"
              )}
            >
              <Headphones className={cn("shrink-0", isProMax ? "h-[18px] w-[18px]" : "h-[12px] w-[12px]")} />
              <span>在线客服</span>
            </button>
          </div>
        </div>

        {expandedSecondaries.length > 0 ? (
          <div
            data-testid="mobile-menu-secondary-panel"
            style={{
              width: `${secondaryWidth}px`,
              minWidth: `${secondaryWidth}px`,
              maxWidth: `${secondaryWidth}px`,
            }}
            className="flex h-full shrink-0 flex-col border-l border-orange-200/75 bg-white/95 animate-in fade-in-0 slide-in-from-left-2 duration-150"
          >
            <div
              className={cn(
                "box-border flex shrink-0 items-center justify-between border-b border-orange-100/90 bg-gradient-to-r from-[#fff8ef] to-white",
                isProMax ? "h-[74px] min-h-[74px] max-h-[74px] px-3.5 pr-12" : "h-[46px] min-h-[46px] max-h-[46px] px-2 pr-8"
              )}
            >
              <div className="min-w-0 flex-1">
                <div className={cn("font-bold leading-tight text-slate-900", isProMax ? "text-[16.5px]" : "text-[12px]")}>
                  <HoverMarqueeText
                    text={expandedPrimaryLabel}
                    autoScroll
                    enabled={open && isExpanded}
                    speedPxPerSec={22}
                    className="text-left leading-tight"
                  />
                </div>
                <div className={cn("mt-0.5 leading-tight text-[#967760]", isProMax ? "text-[12.5px]" : "text-[9px]")}>
                  共 {expandedSecondaries.length} 项分类
                </div>
              </div>
            </div>
            <div className={cn("flex-1 overflow-y-auto overscroll-contain touch-pan-y [-webkit-overflow-scrolling:touch]", isProMax ? "px-3 py-3" : "px-1.5 py-1.5")}>
              <ul className={cn(isProMax ? "space-y-1.5" : "space-y-1")}>
                {expandedSecondaries.map((sub) => {
                  const queryKey = expandedPrimaryHref === "/products/sim-cards" ? "country" : "category";
                  const targetHref = `${expandedPrimaryHref}?${queryKey}=${encodeURIComponent(sub.slug)}`;
                  const currentSub = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get(queryKey) : null;
                  const subActive = pathname === expandedPrimaryHref && currentSub === sub.slug;
                  return (
                    <li key={sub.id}>
                      <Link
                        href={targetHref}
                        data-testid={`mobile-menu-secondary-${sub.slug}`}
                        onClick={(event) => {
                          if (pathname === expandedPrimaryHref) {
                            event.preventDefault();
                            window.history.replaceState(window.history.state, "", targetHref);
                            window.dispatchEvent(new PopStateEvent("popstate"));
                            router.replace(targetHref, { scroll: false });
                          } else {
                            startCatalogRouteExit(event, pathname, targetHref, () => router.push(targetHref));
                          }
                          setOpen(false);
                          setExpandedPrimaryHref("");
                        }}
                        className={cn(
                          "flex items-center border transition-all duration-150 [-webkit-tap-highlight-color:transparent]",
                          isProMax
                            ? "gap-2 rounded-xl px-3 py-2.5 text-[15.5px]"
                            : "gap-1.5 rounded-lg px-1.5 py-1.5 text-[11.5px]",
                          subActive
                            ? "border-orange-300/80 bg-gradient-to-r from-orange-50 to-amber-50/80 font-bold text-[#c25114] shadow-[0_1px_5px_rgba(234,88,12,0.10)]"
                            : "border-transparent bg-transparent font-medium text-[#4a3b31] hover:border-orange-100 hover:bg-orange-50/55 hover:text-slate-900 active:bg-orange-50"
                        )}
                      >
                        {sub.code ? (
                          <span
                            className={cn(
                              "grid shrink-0 place-items-center rounded-md bg-orange-100/85 font-bold text-[#c85a1c] ring-1 ring-orange-200/70",
                              isProMax ? "h-7 w-7 rounded-lg text-xs" : "h-[17px] w-[17px] text-[8.5px]"
                            )}
                          >
                            {sub.code}
                          </span>
                        ) : sub.image ? (
                          <img
                            src={sub.image}
                            alt={sub.name}
                            className={cn(
                              "shrink-0 rounded-md bg-white object-cover ring-1 ring-orange-200/70",
                              isProMax ? "h-7 w-7 rounded-lg" : "h-[17px] w-[17px]"
                            )}
                          />
                        ) : (
                          <span
                            className={cn(
                              "flex shrink-0 items-center justify-center rounded-md bg-orange-100/85 text-[#c85a1c] ring-1 ring-orange-200/70",
                              isProMax ? "h-7 w-7 rounded-lg" : "h-[17px] w-[17px]"
                            )}
                          >
                            <KeyRound className={cn(isProMax ? "h-4 w-4" : "h-3 w-3")} />
                          </span>
                        )}
                        <HoverMarqueeText
                          text={sub.name}
                          autoScroll
                          enabled={open && isExpanded}
                          speedPxPerSec={22}
                          className="text-left leading-tight"
                        />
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
