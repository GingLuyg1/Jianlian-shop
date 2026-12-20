"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  ChevronRight,
  ChevronsRight,
  ClipboardList,
  CreditCard,
  Gift,
  Headphones,
  HelpCircle,
  Home,
  KeyRound,
  Layers,
  LayoutGrid,
  MessageCircle,
  Share2,
  Smartphone,
  Sparkles,
  Wallet,
  Wrench,
  UserCircle,
  Zap,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { useDynamicScrollFade } from "@/hooks/use-dynamic-scroll-fade";
import { useIsomorphicLayoutEffect } from "@/hooks/use-isomorphic-layout-effect";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { isCatalogCategoryHref, useVisibleStorefrontCategoryHrefs } from "@/hooks/use-visible-storefront-categories";
import {
  findVisibleStorefrontPrimaryCategory,
  formatStorefrontCategoryNavLabel,
  sortStorefrontCategoryItems,
} from "@/lib/catalog/visible-storefront-category-routes";
import { peekApiOtpCatalog, prefetchApiOtpCatalog } from "@/lib/catalog/api-otp-catalog-cache";
import { refreshPublicCategories } from "@/lib/catalog/public-category-snapshot";
import { peekDefaultPublicProductPage, prefetchDefaultPublicProductPage } from "@/lib/catalog/public-product-query-cache";
import { prefetchPublicProductCounts } from "@/lib/catalog/public-product-count-cache";
import {
  prewarmSimCarrierIcons,
  prewarmStorefrontCategoryIcons,
} from "@/lib/catalog/storefront-icon-preloader";
import {
  getCatalogRoutePending,
  getServerCatalogRoutePending,
  isCatalogStyleTransitionPath,
  startCatalogRouteExit,
  subscribeCatalogRoutePending,
} from "@/lib/motion/catalog-route-exit";
import { isLitePerfTierActive } from "@/lib/motion/perf-tier";
import { isHomeStorefrontPath, startStorefrontPageExit } from "@/lib/motion/storefront-page-transition";
import OptionLoadingSpinner from "@/components/ui/OptionLoadingSpinner";
import { JianlianBrandLockup } from "@/components/brand/JianlianBrandLockup";
import SidebarSlidingList from "./SidebarSlidingList";
import styles from "./PublicSidebarGlass.module.css";
import selectionMotion from "@/components/ui/SelectionMotion.module.css";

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

export type SidebarHandleVariant =
  | "brass-pull"
  | "ribbon-bookmark"
  | "ceramic-dial"
  | "compass-cube"
  | "caramel"
  | "obsidian"
  | "porcelain"
  | "orb";

type PublicSidebarProps = {
  onSupportOpen: () => void;
  mobileNavigationUntilLg?: boolean;
  /** 首页默认收起；通过侧边边缘手柄或顶栏展开时右侧推开靠右，收回时首页恢复居中 */
  drawerMode?: boolean;
  drawerOpen?: boolean;
  onDrawerClose?: () => void;
  onDrawerToggle?: () => void;
  revealOnMount?: boolean;
  /** 侧栏边缘展开按钮的视觉样式变体（供对比挑选，默认 caramel 焦糖竖签） */
  edgeHandleVariant?: SidebarHandleVariant;
};

// Persist primary sidebar scroll offset across page shell remounts so clicking
// middle/bottom level-1 items (e.g. 个人中心 / 订单查询) never snaps back to 0.
let lastPrimarySidebarScrollTop = 0;

function computeSmartSidebarScrollTop(nav: HTMLElement, link: HTMLElement): number {
  const maxScroll = Math.max(0, nav.scrollHeight - nav.clientHeight);
  if (maxScroll <= 0) return 0;
  const navRect = nav.getBoundingClientRect();
  const linkRect = link.getBoundingClientRect();
  const itemTopInNav = linkRect.top - navRect.top + nav.scrollTop;
  const itemCenter = itemTopInNav + linkRect.height / 2;
  // Top items clamp to 0 (show top), middle items center smoothly, bottom items clamp to maxScroll (show bottom).
  return Math.max(0, Math.min(maxScroll, Math.round(itemCenter - nav.clientHeight / 2)));
}

export default function PublicSidebar({
  onSupportOpen,
  mobileNavigationUntilLg = false,
  drawerMode = false,
  drawerOpen = false,
  onDrawerClose,
  onDrawerToggle,
  revealOnMount = false,
  edgeHandleVariant = "caramel",
}: PublicSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { isMobile } = useMobileStorefront();
  const { visibleHrefs, primaryCategories, confirmed, status, rows } = useVisibleStorefrontCategoryHrefs();
  const pendingCatalogRoute = useSyncExternalStore(subscribeCatalogRoutePending, getCatalogRoutePending, getServerCatalogRoutePending);
  const [clickedHref, setClickedHref] = useState<string>("");
  const navTokenRef = useRef(0);
  const initialScrollSyncedRef = useRef(false);
  const navScrollFade = useDynamicScrollFade<HTMLElement>([pathname, confirmed, status]);

  useEffect(() => {
    if (!clickedHref) return;
    const targetPath = clickedHref.split("?")[0];
    const reached = targetPath === "/" ? pathname === "/" : pathname === targetPath || (targetPath === "/account" && pathname.startsWith("/account") && !pathname.startsWith("/account/orders"));
    if (reached && (!pendingCatalogRoute || pendingCatalogRoute.target.split("?")[0] === pathname)) {
      const timer = window.setTimeout(() => setClickedHref(""), 90);
      return () => window.clearTimeout(timer);
    }
    const maxTimer = window.setTimeout(() => setClickedHref(""), 4500);
    return () => window.clearTimeout(maxTimer);
  }, [clickedHref, pathname, pendingCatalogRoute]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    // Idle prefetch eliminates route chunk stall on home <-> inner page switches.
    const run = () => {
      if (pathname === "/" || pathname === "/en") {
        router.prefetch("/products/all");
        router.prefetch("/products/digital-accounts");
        router.prefetch("/products/sim-cards");
        router.prefetch("/products/ai-membership");
        router.prefetch("/products/gift-cards");
      } else {
        router.prefetch("/");
      }
      if (rows) void prefetchPublicProductCounts();
      prewarmStorefrontCategoryIcons();
      if (pathname.startsWith("/products/sim-cards") || pathname.startsWith("/products/all") || pathname === "/" || pathname === "/en") {
        prewarmSimCarrierIcons();
      }
    };
    const idle = window.requestIdleCallback?.(run);
    const fallbackTimer = idle === undefined ? window.setTimeout(run, 260) : undefined;
    return () => {
      if (idle !== undefined) window.cancelIdleCallback(idle);
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
    };
  }, [pathname, rows, router]);
  const baseMenuItems = menuItems
    .filter((item) => !isCatalogCategoryHref(item.href) || !confirmed || visibleHrefs.has(item.href))
    .map((item) => {
      if (rows && isCatalogCategoryHref(item.href)) {
        const primary = findVisibleStorefrontPrimaryCategory(item.href, rows);
        if (primary?.name) return { ...item, label: formatStorefrontCategoryNavLabel(primary.name) };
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
  const resourceCenterItems = visibleMenuItems.filter(
    (item) => item.href === "/products/all" || isCatalogCategoryHref(item.href)
  );
  const otpServiceItems = [
    { label: "API 接码", href: "/api-otp", icon: Zap },
    { label: "全球接码", href: "/temp-phone", icon: Smartphone },
  ];

  const navigationGroups = [
    { title: "", items: visibleMenuItems.filter((item) => item.href === "/") },
    { title: "资源中心", items: resourceCenterItems },
    { title: "短信验证", items: otpServiceItems },
    { title: "帮助中心", items: helpItems },
    { title: "我的", items: visibleMenuItems.filter((item) => item.href !== "/" && item.href !== "/products/all" && !isCatalogCategoryHref(item.href)) },
  ];

  const layoutSignature = `${confirmed}:${visibleMenuItems.map((item) => item.href).join(",")}`;

  // Restore saved sidebar scroll immediately before first paint and smoothly
  // position the active item (top -> top, middle -> center, bottom -> bottom).
  useIsomorphicLayoutEffect(() => {
    const nav = navScrollFade.ref.current;
    if (!nav || isMobile || (drawerMode && !drawerOpen)) return;

    const maxScroll = Math.max(0, nav.scrollHeight - nav.clientHeight);
    if (lastPrimarySidebarScrollTop > 0 && nav.scrollTop === 0) {
      nav.scrollTop = Math.min(lastPrimarySidebarScrollTop, maxScroll);
    }

    const activeLink = nav.querySelector<HTMLElement>('[data-sidebar-active="true"]');
    if (activeLink) {
      const targetTop = computeSmartSidebarScrollTop(nav, activeLink);
      if (Math.abs(nav.scrollTop - targetTop) > 4) {
        const reduced =
          typeof window !== "undefined" &&
          typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (!initialScrollSyncedRef.current || reduced || isLitePerfTierActive()) {
          nav.scrollTop = targetTop;
          lastPrimarySidebarScrollTop = targetTop;
        } else {
          nav.scrollTo({ top: targetTop, behavior: "smooth" });
          lastPrimarySidebarScrollTop = targetTop;
        }
      } else {
        lastPrimarySidebarScrollTop = nav.scrollTop;
      }
    }
    initialScrollSyncedRef.current = true;

    const onScroll = () => {
      lastPrimarySidebarScrollTop = nav.scrollTop;
    };
    nav.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      lastPrimarySidebarScrollTop = nav.scrollTop;
      nav.removeEventListener("scroll", onScroll);
    };
  }, [pathname, layoutSignature, isMobile, drawerMode, drawerOpen]);

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    if (href === "/account") return pathname === "/account" || (pathname.startsWith("/account/") && !pathname.startsWith("/account/orders"));
    return pathname.startsWith(href);
  };

  const renderLink = (item: (typeof menuItems)[number]) => {
    const Icon = item.icon;
    const active = isActive(item.href);

    if (isCatalogCategoryHref(item.href) && !confirmed) {
      return (
        <li
          key={item.href}
          data-testid="sidebar-category-skeleton"
          className="mx-auto flex h-[46px] w-[calc(100%-6px)] items-center gap-3 rounded-xl px-3.5 text-[15px] text-muted-foreground"
          aria-hidden={status !== "error"}
        >
          {status === "error" && item.href === "/products/sim-cards" ? (
            <button type="button" onClick={() => void refreshPublicCategories().catch(() => undefined)} className="text-left underline">分类读取失败，重试</button>
          ) : (
            <>
              <span className="h-5 w-5 shrink-0 animate-pulse rounded-md bg-orange-200/55 motion-reduce:animate-none" />
              <span className="h-4 flex-1 max-w-[118px] animate-pulse rounded-md bg-slate-200/75 motion-reduce:animate-none" />
            </>
          )}
        </li>
      );
    }

    return (
      <li key={item.href}>
        <Link
          href={item.href}
          prefetch={true}
          data-sidebar-link={item.href}
          data-sidebar-active={active ? "true" : undefined}
          aria-current={active ? "page" : undefined}
          onMouseEnter={() => {
            router.prefetch(item.href);
            if (rows && isCatalogCategoryHref(item.href)) void prefetchDefaultPublicProductPage(item.href, rows, true);
            if (item.href === "/products/sim-cards" || item.href === "/products/all") prewarmSimCarrierIcons();
            if (item.href === "/api-otp") void prefetchApiOtpCatalog(false);
          }}
          onFocus={() => {
            router.prefetch(item.href);
            if (rows && isCatalogCategoryHref(item.href)) void prefetchDefaultPublicProductPage(item.href, rows, true);
            if (item.href === "/products/sim-cards" || item.href === "/products/all") prewarmSimCarrierIcons();
            if (item.href === "/api-otp") void prefetchApiOtpCatalog(false);
          }}
          onClick={(event) => {
            if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const navEl = navScrollFade.ref.current;
            if (navEl) {
              const targetTop = computeSmartSidebarScrollTop(navEl, event.currentTarget);
              lastPrimarySidebarScrollTop = targetTop;
              if (Math.abs(navEl.scrollTop - targetTop) > 4) {
                navEl.scrollTo({ top: targetTop, behavior: "smooth" });
              }
            }
            const targetPath = item.href.split(/[?#]/)[0];
            if (targetPath === pathname) {
              if (drawerMode && drawerOpen) onDrawerClose?.();
              return;
            }
            // Keep an already-open homepage drawer docked in place when navigating
            // to an inner page so the layout never closes, reflows, and re-pops.
            if (drawerMode && drawerOpen && (targetPath === "/" || targetPath === "/en")) {
              onDrawerClose?.();
            }

            // Cancel any in-flight category prefetch wait from a previous click
            const navToken = ++navTokenRef.current;

            // 首页展开侧栏点击任意内页（含商品分类 / API 接码）时，立即启动无残影首页退场并并发预热数据，
            // 绝不先僵住 150ms 或绕过首页退场直接 router.push 硬切。
            if (isHomeStorefrontPath(pathname)) {
              setClickedHref(item.href);
              const handledHomeExit = startStorefrontPageExit(
                event,
                pathname,
                item.href,
                () => router.push(item.href),
                () => {
                  router.prefetch(item.href);
                  if (item.href === "/api-otp" && !peekApiOtpCatalog()) {
                    void prefetchApiOtpCatalog(false);
                  } else if (rows && isCatalogCategoryHref(item.href)) {
                    void prefetchDefaultPublicProductPage(item.href, rows, false);
                  }
                }
              );
              if (handledHomeExit) return;
            }

            if (item.href === "/api-otp" && !peekApiOtpCatalog()) {
              event.preventDefault();
              setClickedHref(item.href);
              router.prefetch(item.href);
              void Promise.race([
                prefetchApiOtpCatalog(false),
                new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 150)),
              ]).then(() => {
                if (navTokenRef.current !== navToken) return;
                if (isCatalogStyleTransitionPath(pathname)) {
                  router.push(item.href);
                  return;
                }
                const syntheticEvent = {
                  button: 0,
                  altKey: false,
                  ctrlKey: false,
                  metaKey: false,
                  shiftKey: false,
                  preventDefault() {},
                };
                const handled = startStorefrontPageExit(
                  syntheticEvent,
                  pathname,
                  item.href,
                  () => router.push(item.href),
                  () => router.prefetch(item.href)
                );
                if (!handled) {
                  router.push(item.href);
                }
              });
              return;
            }

            if (rows && isCatalogCategoryHref(item.href)) {
              const alreadyWarm = Boolean(peekDefaultPublicProductPage(item.href, rows));
              if (!alreadyWarm) {
                event.preventDefault();
                setClickedHref(item.href);
                router.prefetch(item.href);
                void Promise.race([
                  prefetchDefaultPublicProductPage(item.href, rows, false),
                  new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), 150)),
                ]).then(() => {
                  if (navTokenRef.current !== navToken) return;
                  const syntheticEvent = {
                    button: 0,
                    altKey: false,
                    ctrlKey: false,
                    metaKey: false,
                    shiftKey: false,
                    preventDefault() {},
                  };
                  const handled = startCatalogRouteExit(syntheticEvent, pathname, item.href, () => router.push(item.href));
                  if (!handled) {
                    router.push(item.href);
                  }
                });
                return;
              }
            }

            setClickedHref(item.href);
            const handledCatalog = startCatalogRouteExit(event, pathname, item.href, () => router.push(item.href));
            if (!handledCatalog) {
              if (
                (item.href === "/api-otp" || item.href === "/temp-phone" || pathname === "/api-otp" || pathname === "/temp-phone") &&
                isCatalogStyleTransitionPath(pathname) &&
                isCatalogStyleTransitionPath(item.href)
              ) {
                event.preventDefault();
                router.push(item.href);
                return;
              }
              startStorefrontPageExit(
                event,
                pathname,
                item.href,
                () => router.push(item.href),
                () => router.prefetch(item.href)
              );
            }
          }}
          className={cn(
            selectionMotion.item,
            "relative mx-auto flex h-[46px] w-[calc(100%-6px)] items-center justify-start gap-3 whitespace-nowrap rounded-xl px-3.5 text-left text-[15px] transition-colors duration-150",
            "text-muted-foreground hover:bg-muted hover:text-foreground"
          )}
        >
          <Icon className="h-5 w-5 shrink-0" />
          <span className="truncate">{item.label}</span>
          <OptionLoadingSpinner
            active={clickedHref === item.href || pendingCatalogRoute?.target.split("?")[0] === item.href}
            size="sm"
            className="ml-auto"
          />
        </Link>
      </li>
    );
  };

  const isHidden = drawerMode && !drawerOpen;

  return (
    <>
      {drawerMode && !isMobile ? (
        <button
          type="button"
          data-testid="home-sidebar-edge-toggle"
          data-handle-variant={edgeHandleVariant}
          onClick={() => (onDrawerToggle ? onDrawerToggle() : onDrawerClose?.())}
          aria-expanded={drawerOpen}
          aria-label={drawerOpen ? "收起侧边导航栏" : "展开侧边导航栏"}
          title={drawerOpen ? "收起导航栏" : "展开导航栏"}
          className={cn(
            styles.edgeHandle,
            edgeHandleVariant === "brass-pull" && styles.edgeHandleBrassPull,
            edgeHandleVariant === "ribbon-bookmark" && styles.edgeHandleRibbon,
            edgeHandleVariant === "ceramic-dial" && styles.edgeHandleDial,
            edgeHandleVariant === "compass-cube" && styles.edgeHandleCompass,
            edgeHandleVariant === "caramel" && styles.edgeHandleCaramel,
            edgeHandleVariant === "obsidian" && styles.edgeHandleObsidian,
            edgeHandleVariant === "porcelain" && styles.edgeHandlePorcelain,
            edgeHandleVariant === "orb" && styles.edgeHandleOrb,
            "group hidden flex-col items-center justify-center gap-1.5 focus:outline-none",
            mobileNavigationUntilLg ? "lg:flex" : "md:flex",
            drawerOpen && styles.edgeHandleExpanded,
          )}
        >
          {edgeHandleVariant === "brass-pull" ? (
            <svg
              aria-hidden="true"
              viewBox="0 0 46 112"
              className="h-[112px] w-[46px] overflow-visible drop-shadow-[0_10px_18px_rgba(128,68,26,0.34)]"
            >
              <defs>
                <linearGradient id="brassMetalFace" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#FFF5E6" />
                  <stop offset="35%" stopColor="#E6B27E" />
                  <stop offset="72%" stopColor="#C86A2E" />
                  <stop offset="100%" stopColor="#944216" />
                </linearGradient>
                <linearGradient id="brassBackPlate" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#8F4B22" />
                  <stop offset="100%" stopColor="#F5DAC0" />
                </linearGradient>
              </defs>
              {/* 实体金属背板底座 */}
              <path d="M0 10 C8 10 12 15 12 22 L12 90 C12 97 8 102 0 102 Z" fill="url(#brassBackPlate)" />
              <circle cx="6" cy="22" r="2.2" fill="#FFF7EE" opacity="0.85" />
              <circle cx="6" cy="90" r="2.2" fill="#FFF7EE" opacity="0.85" />
              {/* 立体弧形拉环主体 */}
              <path
                d="M10 26 C28 26 36 38 36 56 C36 74 28 86 10 86 L10 75 C21 75 26 67 26 56 C26 45 21 37 10 37 Z"
                fill="url(#brassMetalFace)"
                stroke="#FFF7EE"
                strokeWidth="1.2"
                strokeOpacity="0.72"
              />
              {/* 中心精密指向刻痕 */}
              <path
                d={drawerOpen ? "M24 51 L19 56 L24 61" : "M19 51 L24 56 L19 61"}
                fill="none"
                stroke="#FFFDF9"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : edgeHandleVariant === "ribbon-bookmark" ? (
            <span className="relative z-10 flex items-center gap-1 text-[11px] font-extrabold tracking-widest">
              <span>{drawerOpen ? "收起" : "目录"}</span>
              <ChevronRight
                className={cn(
                  "h-3.5 w-3.5 shrink-0 transition-transform duration-300",
                  drawerOpen && "rotate-180"
                )}
              />
            </span>
          ) : edgeHandleVariant === "ceramic-dial" ? (
            <span className="relative flex h-full w-full flex-col items-center justify-center">
              <span className="h-1.5 w-4 rounded-full bg-[#C85A26] shadow-[0_0_8px_rgba(200,90,38,0.55)]" />
              <ChevronRight
                className={cn(
                  "mt-2 h-3.5 w-3.5 text-[#7A5236] transition-transform duration-300",
                  drawerOpen && "rotate-180"
                )}
              />
            </span>
          ) : edgeHandleVariant === "compass-cube" ? (
            <span className="relative flex h-full w-full items-center justify-center">
              <svg aria-hidden="true" viewBox="0 0 40 40" className="h-8 w-8">
                <circle cx="20" cy="20" r="15" fill="none" stroke="#C85A26" strokeOpacity="0.24" strokeWidth="1.4" strokeDasharray="3 3" />
                <polygon points="20,8 24.5,20 20,17.5 15.5,20" fill="#C85A26" />
                <polygon points="20,32 24.5,20 20,22.5 15.5,20" fill="#241B15" opacity="0.28" />
                <circle cx="20" cy="20" r="2.2" fill="#FFFFFF" stroke="#C85A26" strokeWidth="1.4" />
              </svg>
            </span>
          ) : edgeHandleVariant === "caramel" ? (
            <>
              <span
                aria-hidden="true"
                className={cn(
                  "relative z-10 h-1.5 w-1.5 rounded-full transition-all duration-300",
                  drawerOpen
                    ? "bg-[#D96325]/60"
                    : "bg-[#FFF3E6] shadow-[0_0_0_3px_rgba(255,243,230,0.22)]"
                )}
              />
              <ChevronsRight
                className={cn(
                  "relative z-10 h-4 w-4 shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]",
                  drawerOpen ? "rotate-180 group-hover:-translate-x-0.5" : "group-hover:translate-x-0.5"
                )}
              />
              <span className="relative z-10 text-[11px] font-extrabold leading-none tracking-[0.16em] [writing-mode:vertical-rl]">
                {drawerOpen ? "收起" : "分类"}
              </span>
            </>
          ) : edgeHandleVariant === "obsidian" ? (
            <>
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-65" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
              <span className="text-[11px] font-bold leading-none tracking-widest [writing-mode:vertical-rl]">
                {drawerOpen ? "收起" : "目录"}
              </span>
              <ChevronRight
                className={cn(
                  "h-3.5 w-3.5 shrink-0 text-amber-300 transition-transform duration-300",
                  drawerOpen && "rotate-180"
                )}
              />
            </>
          ) : edgeHandleVariant === "porcelain" ? (
            <>
              <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[#FAF0E4] text-[#C24D18]">
                <LayoutGrid className="h-3.5 w-3.5" />
              </span>
              <span className="text-[10.5px] font-extrabold leading-none tracking-wider [writing-mode:vertical-rl]">
                {drawerOpen ? "收起" : "全部分类"}
              </span>
              <ChevronRight
                className={cn(
                  "h-3.5 w-3.5 shrink-0 text-[#C24D18] transition-transform duration-300",
                  drawerOpen && "rotate-180"
                )}
              />
            </>
          ) : (
            <>
              <ChevronsRight
                className={cn(
                  "h-5 w-5 shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]",
                  drawerOpen && "rotate-180"
                )}
              />
              <span className="pointer-events-none absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-[#8A5E3A]/15 bg-white/95 px-2 py-0.5 text-[10px] font-extrabold text-[#241B15] shadow-sm">
                {drawerOpen ? "收起" : "分类"}
              </span>
            </>
          )}
          <span className="pointer-events-none absolute left-full ml-3 whitespace-nowrap rounded-full border border-[#241B15]/10 bg-[#1B1511] px-2.5 py-1 text-[11px] font-semibold tracking-wide text-[#FAF6EF] opacity-0 shadow-md transition-opacity duration-200 group-hover:opacity-100">
            {drawerOpen ? "收起左侧导航栏" : "展开全部商品分类"}
          </span>
        </button>
      ) : null}
      <aside
        data-testid="public-desktop-sidebar"
        data-sidebar-drawer-mode={drawerMode ? "true" : "false"}
        data-sidebar-open={isHidden ? "false" : "true"}
        aria-hidden={isHidden ? true : undefined}
        className={cn(
          styles.panel,
          "fixed z-40 hidden w-[var(--storefront-sidebar-width)] flex-col",
          mobileNavigationUntilLg ? "lg:flex" : "md:flex",
          isMobile && "!hidden",
          isHidden && styles.panelHidden,
          drawerMode && drawerOpen && styles.panelOverlayOpen,
          !drawerMode && revealOnMount && styles.panelReveal,
        )}
      >
        <div className={cn(styles.brandCard, "relative")}>
          <JianlianBrandLockup iconSize={39} fontSize={27} animated className="!gap-2.5 !px-1.5 !py-0" />
        </div>

        <div className={styles.navCard}>
          <SidebarSlidingList activeKey={pathname} layoutKey={layoutSignature}>
            <nav
              ref={navScrollFade.ref}
              {...navScrollFade.scrollFadeProps}
              className="sidebar-scroll detail-scroll-fade flex-1 overflow-y-auto px-2 pb-4 pt-3"
            >
              {navigationGroups.map((group) => group.items.length > 0 ? (
                <section
                  key={group.title || "home"}
                  aria-label={group.title || "首页"}
                >
                  {group.title ? <h2 className={styles.groupTitle}>{group.title}</h2> : null}
                  <ul className="space-y-1.5">{group.items.map(renderLink)}</ul>
                </section>
              ) : null)}
            </nav>
          </SidebarSlidingList>

          <div className="shrink-0 border-t border-orange-100/70 px-3 py-4">
            <button
              type="button"
              onClick={() => {
                if (drawerMode && drawerOpen) onDrawerClose?.();
                onSupportOpen();
              }}
              className="mx-auto flex w-[calc(100%-6px)] select-none items-center justify-start gap-3 whitespace-nowrap rounded-xl border border-[#241B15]/14 bg-white/80 px-3.5 py-2.5 text-left text-[15px] font-semibold text-[#241B15] shadow-2xs transition-all duration-200 hover:border-[#241B15] hover:bg-[#241B15] hover:text-[#FAF6EF]"
            >
              <Headphones className="h-5 w-5 shrink-0" />
              <span>联系我们</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
