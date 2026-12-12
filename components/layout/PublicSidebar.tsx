"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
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
import { getCatalogRoutePending, getServerCatalogRoutePending, startCatalogRouteExit, subscribeCatalogRoutePending } from "@/lib/motion/catalog-route-exit";
import { startStorefrontPageExit } from "@/lib/motion/storefront-page-transition";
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

type PublicSidebarProps = {
  onSupportOpen: () => void;
  mobileNavigationUntilLg?: boolean;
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

export default function PublicSidebar({ onSupportOpen, mobileNavigationUntilLg = false }: PublicSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { isMobile } = useMobileStorefront();
  const { visibleHrefs, primaryCategories, confirmed, status, rows } = useVisibleStorefrontCategoryHrefs();
  const pendingCatalogRoute = useSyncExternalStore(subscribeCatalogRoutePending, getCatalogRoutePending, getServerCatalogRoutePending);
  const [clickedHref, setClickedHref] = useState<string>("");
  const navTokenRef = useRef(0);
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
    if (!rows) return;
    // Idle visits prepare lightweight counts, not every category's SKU/stock.
    const run = () => { void prefetchPublicProductCounts(); };
    const idle = window.requestIdleCallback?.(run);
    if (idle === undefined) run();
    return () => { if (idle !== undefined) window.cancelIdleCallback(idle); };
  }, [pathname, rows]);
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
  const firstDynamicIdx = resourceCenterItems.findIndex((item) => item.href.startsWith("/products/category/"));
  const apiOtpNavItem = { label: "API 接码", href: "/api-otp", icon: Zap };
  const tempPhoneNavItem = { label: "全球接码", href: "/temp-phone", icon: Smartphone };
  const resourceItemsWithApiOtp =
    firstDynamicIdx >= 0
      ? [
          ...resourceCenterItems.slice(0, firstDynamicIdx),
          apiOtpNavItem,
          tempPhoneNavItem,
          ...resourceCenterItems.slice(firstDynamicIdx),
        ]
      : [...resourceCenterItems, apiOtpNavItem, tempPhoneNavItem];

  const navigationGroups = [
    { title: "", items: visibleMenuItems.filter((item) => item.href === "/") },
    { title: "资源中心", items: resourceItemsWithApiOtp },
    { title: "帮助中心", items: helpItems },
    { title: "我的", items: visibleMenuItems.filter((item) => item.href !== "/" && item.href !== "/products/all" && !isCatalogCategoryHref(item.href)) },
  ];

  const layoutSignature = `${confirmed}:${visibleMenuItems.map((item) => item.href).join(",")}`;

  // Restore saved sidebar scroll immediately before first paint and smoothly
  // position the active item (top -> top, middle -> center, bottom -> bottom).
  useIsomorphicLayoutEffect(() => {
    const nav = navScrollFade.ref.current;
    if (!nav || isMobile) return;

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
        if (reduced) {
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

    const onScroll = () => {
      lastPrimarySidebarScrollTop = nav.scrollTop;
    };
    nav.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      lastPrimarySidebarScrollTop = nav.scrollTop;
      nav.removeEventListener("scroll", onScroll);
    };
  }, [pathname, layoutSignature, isMobile]);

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
            if (item.href === "/api-otp") void prefetchApiOtpCatalog(false);
          }}
          onFocus={() => {
            router.prefetch(item.href);
            if (rows && isCatalogCategoryHref(item.href)) void prefetchDefaultPublicProductPage(item.href, rows, true);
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
            if (targetPath === pathname) return;

            // Cancel any in-flight category prefetch wait from a previous click
            const navToken = ++navTokenRef.current;

            if (item.href === "/api-otp" && !peekApiOtpCatalog()) {
              event.preventDefault();
              setClickedHref(item.href);
              router.prefetch(item.href);
              void Promise.race([
                prefetchApiOtpCatalog(false),
                new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 2500)),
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
                  new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), 3200)),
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

  return (
    <aside className={cn(
      styles.panel,
      "fixed z-40 hidden w-[var(--storefront-sidebar-width)] flex-col",
      mobileNavigationUntilLg ? "lg:flex" : "md:flex",
      isMobile && "!hidden",
    )}>
      <div className={styles.brand}>
        <JianlianBrandLockup iconSize={41} fontSize={26} animated={true} />
      </div>

      <SidebarSlidingList activeKey={pathname} layoutKey={layoutSignature}>
        <nav
          ref={navScrollFade.ref}
          {...navScrollFade.scrollFadeProps}
          className="sidebar-scroll detail-scroll-fade flex-1 overflow-y-auto px-2 pb-4 pt-0"
        >
          {navigationGroups.map((group) => group.items.length > 0 ? (
            <section
              key={group.title || "home"}
              aria-label={group.title || "首页"}
              className={group.title === "资源中心" ? "catalog-enter-item" : undefined}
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
          onClick={onSupportOpen}
          className="mx-auto flex w-[calc(100%-6px)] select-none items-center justify-start gap-3 whitespace-nowrap rounded-lg bg-primary/90 px-3.5 py-2.5 text-left text-[15px] font-medium text-primary-foreground transition-colors duration-150 hover:bg-primary"
        >
          <Headphones className="h-5 w-5 shrink-0" />
          <span>联系我们</span>
        </button>
      </div>
    </aside>
  );
}
