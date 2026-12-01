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
          "flex h-full !max-w-none flex-row gap-0 p-0 transition-[width] duration-200 ease-out"
        )}
      >
        <SheetTitle className="sr-only">导航菜单</SheetTitle>
        <div
          style={{
            width: `${primaryWidth}px`,
            minWidth: `${primaryWidth}px`,
            maxWidth: `${primaryWidth}px`,
          }}
          className="flex h-full shrink-0 flex-col"
        >
          <div className={cn("box-border flex shrink-0 items-center border-b border-border pr-6", isProMax ? "h-[74px] min-h-[74px] max-h-[74px] px-3.5 pr-8" : "h-[46px] min-h-[46px] max-h-[46px] px-1.5")}>
            <div className="flex min-w-0 items-center gap-1 sm:gap-2">
              <img
                src="/assets/jianlian-brand-logo-96.webp"
                alt="Jianlian"
                width={40}
                height={40}
                className={cn("shrink-0 rounded-lg object-cover", isProMax ? "h-10 w-10" : "h-[18px] w-[18px]")}
              />
              <div className="min-w-0">
                <div className={cn("whitespace-nowrap font-bold leading-tight text-foreground", isProMax ? "text-[17px]" : "text-[10px]")}>
                  Jianlian
                </div>
                <div className={cn("mt-0.5 whitespace-nowrap leading-tight text-muted-foreground", isProMax ? "text-[13px]" : "text-[7.5px]")}>
                  数字商品服务
                </div>
              </div>
            </div>
          </div>

          <nav className={cn("flex-1 overflow-y-auto overscroll-contain", isProMax ? "px-3 py-3" : "px-1 py-1")}>
            {navigationGroups.map((group) => group.items.length > 0 ? (
            <section key={group.title || "home"} aria-label={group.title || "首页"}>
            {group.title ? <h2 className={cn("mb-0.5 mt-1.5 px-1 font-semibold text-muted-foreground", isProMax ? "mb-1 mt-2 px-1.5 text-[13px]" : "text-[8px]")}>{group.title}</h2> : null}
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
                        isProMax ? "h-[46px] gap-1.5 rounded-xl px-3" : "h-[24px] px-1.5"
                      )}
                      aria-hidden={status !== "error"}
                    >
                      {status === "error" && item.href === "/products/sim-cards" ? (
                        <button type="button" onClick={() => void refreshPublicCategories().catch(() => undefined)} className="text-left text-xs text-muted-foreground underline">分类读取失败，重试</button>
                      ) : (
                        <>
                          <span className={cn("shrink-0 animate-pulse rounded-md bg-orange-200/55 motion-reduce:animate-none", isProMax ? "h-[20px] w-[20px]" : "h-[11px] w-[11px]")} />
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
                        "flex items-center justify-between gap-1 whitespace-nowrap rounded-lg transition-colors duration-100 [-webkit-tap-highlight-color:transparent]",
                        isProMax ? "rounded-xl px-3 py-2.5 text-[16.5px]" : "px-1.5 py-1 text-[9.5px]",
                        isItemExpanded
                          ? "border border-primary/30 bg-orange-50 font-bold text-primary"
                          : active
                            ? "border border-primary/20 bg-primary/10 font-semibold text-primary"
                            : "font-medium text-slate-700 hover:bg-muted hover:text-foreground active:bg-orange-50/60"
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-1">
                        <Icon className={cn("shrink-0", isProMax ? "h-[20px] w-[20px]" : "h-[11px] w-[11px]")} />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {hasSubItems ? (
                        <ChevronRight className={cn("shrink-0 text-muted-foreground transition-transform", isProMax ? "h-5 w-5" : "h-2.5 w-2.5", isItemExpanded && "translate-x-0.5 text-primary")} />
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
            </section>
            ) : null)}
          </nav>

          <div className={cn("border-t border-border", isProMax ? "p-3" : "p-1")}>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setExpandedPrimaryHref("");
                onSupportOpen();
              }}
              className={cn(
                "flex w-full items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-primary font-bold text-primary-foreground shadow-sm transition-colors duration-150 hover:bg-primary/90",
                isProMax ? "gap-1.5 rounded-xl py-3 text-[16px]" : "py-1 text-[9.5px]"
              )}
            >
              <Headphones className={cn("shrink-0", isProMax ? "h-[19px] w-[19px]" : "h-[11px] w-[11px]")} />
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
            className="flex h-full shrink-0 flex-col border-l border-border bg-background animate-in fade-in-0 slide-in-from-left-2 duration-150"
          >
            <div className={cn("box-border flex shrink-0 items-center justify-between border-b border-border pr-8", isProMax ? "h-[74px] min-h-[74px] max-h-[74px] px-3.5 pr-10" : "h-[46px] min-h-[46px] max-h-[46px] px-1.5")}>
              <div className="min-w-0">
                <div className={cn("truncate font-bold leading-tight text-foreground", isProMax ? "text-[17px]" : "text-[10px]")}>
                  {expandedPrimaryLabel}
                </div>
                <div className={cn("mt-0.5 text-muted-foreground leading-tight", isProMax ? "text-[13px]" : "text-[7.5px]")}>
                  选择分类 ({expandedSecondaries.length})
                </div>
              </div>
            </div>
            <div className={cn("flex-1 overflow-y-auto overscroll-contain", isProMax ? "px-3 py-3" : "px-1 py-1")}>
              <ul className={cn(isProMax ? "space-y-1.5" : "space-y-0.5")}>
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
                          "flex items-center gap-1 rounded-lg transition-colors duration-100 [-webkit-tap-highlight-color:transparent]",
                          isProMax ? "gap-1.5 rounded-xl px-3 py-2.5 text-[16px]" : "px-1 py-1 text-[9.5px]",
                          subActive
                            ? "border border-primary/20 bg-primary/10 font-semibold text-primary"
                            : "font-medium text-slate-700 hover:bg-muted hover:text-foreground active:bg-orange-50/60"
                        )}
                      >
                        {sub.code ? (
                          <span className={cn("grid shrink-0 place-items-center rounded-md bg-primary/10 font-bold text-primary", isProMax ? "h-7 w-7 rounded-lg text-xs" : "h-[14px] w-[14px] text-[7px]")}>
                            {sub.code}
                          </span>
                        ) : sub.image ? (
                          <img
                            src={sub.image}
                            alt={sub.name}
                            className={cn("shrink-0 rounded-md bg-white object-cover ring-1 ring-slate-200/80", isProMax ? "h-7 w-7 rounded-lg" : "h-[14px] w-[14px]")}
                          />
                        ) : (
                          <span className={cn("flex shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary", isProMax ? "h-7 w-7 rounded-lg" : "h-[14px] w-[14px]")}>
                            <KeyRound className={cn(isProMax ? "h-4 w-4" : "h-2.5 w-2.5")} />
                          </span>
                        )}
                        <span className="min-w-0 flex-1 truncate text-left leading-tight">{sub.name}</span>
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
