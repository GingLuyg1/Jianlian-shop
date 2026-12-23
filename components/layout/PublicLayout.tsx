"use client";

import { ReactNode, Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Clock3, Copy, Headphones, Mail, Megaphone, MessageCircle, Monitor, Send, Smartphone, Users } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

import { SettingsProvider, usePublicSettings } from "@/components/settings/SettingsProvider";
import { AuthProfileProvider } from "@/components/auth/AuthProfileProvider";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import MobileMenu from "./MobileMenu";
import MobileTopBarAuth from "./MobileTopBarAuth";
import PublicSidebar, { type SidebarHandleVariant } from "./PublicSidebar";
import PublicTopInfoBar, { InlineMobileAnnouncementPill } from "./PublicTopInfoBar";
import { JianlianBrandLockup } from "@/components/brand/JianlianBrandLockup";
import StorefrontLocaleToggle from "@/components/i18n/StorefrontLocaleToggle";
import RouteLoadingIndicator from "./RouteLoadingIndicator";
import { OPEN_PUBLIC_SUPPORT_EVENT, openLiveChat } from "@/lib/support/open-public-support";
import { clearCatalogRoutePending, getCatalogRoutePending, rebaseCatalogRoutePending, startCatalogPopstate } from "@/lib/motion/catalog-route-exit";
import {
  clearStorefrontPageExit,
  getLastStorefrontPageDirection,
  getLastStorefrontTransitionContext,
  getStorefrontPageTransitionGroup,
  isAnimatedStorefrontPagePath,
  isHomeStorefrontPath,
  startStorefrontPageExit,
} from "@/lib/motion/storefront-page-transition";
import { cn } from "@/lib/utils";
import { getSupabaseBrowserClient, hasSupabaseConfig } from "@/lib/supabase/client";
import { clearPublicProductPages } from "@/lib/catalog/public-product-query-cache";
import { invalidatePublicRechargeChannels, schedulePublicRechargeChannelsPrefetch } from "@/lib/catalog/public-recharge-channels";
import { ensureAccountRecordPreload } from "@/lib/account/record-auth";
import { applyStorefrontLocale, getSavedStorefrontLocale } from "@/lib/i18n/storefront-translator";

interface PublicLayoutProps {
  children: ReactNode;
  contentClassName?: string;
  viewportLocked?: boolean;
  mobileViewportLocked?: boolean;
  mobileNavigationUntilLg?: boolean;
  /** 旗舰首页自动隐藏侧边栏、顶部悬浮导航并隐藏固定底栏 */
  immersiveHome?: boolean;
  /** 桌面端默认将左侧主导航收为抽屉模式，同时保留顶部公告栏与底部页脚（用于居中商品浮层页） */
  drawerSidebar?: boolean;
  /** 移动端存在吸底购买栏（如 /api-otp、/temp-phone）时，为页脚预留底部安全留白防遮挡 */
  mobileFooterBottomInset?: boolean;
}

export default function PublicLayout({
  children,
  contentClassName,
  viewportLocked = false,
  mobileViewportLocked = false,
  mobileNavigationUntilLg = false,
  immersiveHome = false,
  drawerSidebar = false,
  mobileFooterBottomInset = false,
}: PublicLayoutProps) {
  const resolvedContentClassName = contentClassName
    ?? cn("p-4 md:p-6 max-w-7xl mx-auto", mobileNavigationUntilLg ? "lg:mt-0" : "md:mt-0");
  return (
    <SettingsProvider>
      <AuthProfileProvider>
        <PublicLayoutContent
          contentClassName={resolvedContentClassName}
          viewportLocked={viewportLocked}
          mobileViewportLocked={mobileViewportLocked}
          mobileNavigationUntilLg={mobileNavigationUntilLg}
          immersiveHome={immersiveHome}
          drawerSidebar={drawerSidebar}
          mobileFooterBottomInset={mobileFooterBottomInset}
        >
          {children}
        </PublicLayoutContent>
      </AuthProfileProvider>
    </SettingsProvider>
  );
}

// Approved storefront support card defaults. Live values are read from
// public site_settings (/admin/settings -> contact) with safe fallback.
const SUPPORT_TELEGRAM_URL = "https://t.me/Efiliil";
const SUPPORT_TELEGRAM_GROUP_URL = "https://t.me/XiluHub";
const SUPPORT_TELEGRAM_CHANNEL_URL = "https://t.me/XiluHubTZ";
const SUPPORT_EMAIL = "Xilu@jianlian.shop";
const SUPPORT_HOURS = "12:00 - 24:00 (GMT+8)";
const SUPPORT_NOTE = "有问题均可留言，客服会在24小时内处理并留言。";
const FALLBACK_COPYRIGHT_YEAR = 2026;
let lastStorefrontLayoutWasHome = false;
let lastHomeSidebarWasOpen = false;

function resolveSupportTelegramUrl(value: string | undefined) {
  const trimmed = (value ?? "").trim();
  return /^https:\/\/[^\s]+$/i.test(trimmed) ? trimmed : SUPPORT_TELEGRAM_URL;
}

function PublicLayoutContent({ children, contentClassName, viewportLocked = false, mobileViewportLocked = false, mobileNavigationUntilLg = false, immersiveHome = false, drawerSidebar = false, mobileFooterBottomInset = false }: PublicLayoutProps) {
  const [supportOpen, setSupportOpen] = useState(false);
  const [emailCopied, setEmailCopied] = useState(false);
  const [homeSidebarOpen, setHomeSidebarOpen] = useState(false);
  const [sidebarHandleVariant, setSidebarHandleVariant] = useState<SidebarHandleVariant>("caramel");
  const [copyrightYear, setCopyrightYear] = useState(FALLBACK_COPYRIGHT_YEAR);
  const supportTrigger = useRef<HTMLElement | null>(null);
  const layoutRootRef = useRef<HTMLDivElement | null>(null);
  const topBarBrandSlotRef = useRef<HTMLDivElement | null>(null);
  const drawerDragRafRef = useRef<number | null>(null);
  const drawerSnapCleanupTimerRef = useRef<number | null>(null);
  const pendingDragPayloadRef = useRef<{ mainOffsetPx: number; topbarBrandOpacity: number } | null>(null);
  const autoOpenedSidebarRef = useRef(false);
  const dismissedAtBottomRef = useRef(false);
  const homeSidebarOpenRef = useRef(false);
  const bottomAutoSidebarZoneRef = useRef(false);
  const manualSidebarOpenedScrollYRef = useRef<number | null>(null);
  const openSupport = useCallback(() => {
    supportTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSupportOpen(true);
  }, []);
  useEffect(() => {
    const nowYear = new Date().getFullYear();
    if (nowYear > FALLBACK_COPYRIGHT_YEAR) setCopyrightYear(nowYear);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.storefrontActive = "true";
    const savedLocale = getSavedStorefrontLocale();
    if (savedLocale !== "zh-CN") {
      applyStorefrontLocale(savedLocale);
    }
  }, []);
  useEffect(() => {
    if (!hasSupabaseConfig()) return;
    // Public listings contain no account data; still discard them across
    // account changes so one browser session cannot reuse another's snapshot.
    const { data } = getSupabaseBrowserClient().auth.onAuthStateChange((event) => {
      if (["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED"].includes(event)) {
        clearPublicProductPages();
        invalidatePublicRechargeChannels();
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);
  const pathname = usePathname();
  const isHomeRoute = isHomeStorefrontPath(pathname);
  const sidebarDrawerMode = isHomeRoute || immersiveHome || drawerSidebar;
  useEffect(() => {
    homeSidebarOpenRef.current = homeSidebarOpen;
    if (sidebarDrawerMode) {
      lastHomeSidebarWasOpen = homeSidebarOpen;
    }
  }, [homeSidebarOpen, sidebarDrawerMode]);
  const [revealSidebarOnMount, setRevealSidebarOnMount] = useState(
    () => !sidebarDrawerMode && lastStorefrontLayoutWasHome && !lastHomeSidebarWasOpen
  );

  useEffect(() => {
    if (sidebarDrawerMode) {
      setHomeSidebarOpen(false);
      lastHomeSidebarWasOpen = false;
      autoOpenedSidebarRef.current = false;
      dismissedAtBottomRef.current = false;
      setRevealSidebarOnMount(false);
    } else if (lastStorefrontLayoutWasHome && !lastHomeSidebarWasOpen) {
      setRevealSidebarOnMount(true);
    } else {
      setRevealSidebarOnMount(false);
    }
    lastStorefrontLayoutWasHome = sidebarDrawerMode;
    if (!sidebarDrawerMode) {
      lastHomeSidebarWasOpen = false;
    }
  }, [sidebarDrawerMode, pathname]);

  // 支持 URL 参数 ?handle=1..6 和 ?hero=C|E，方便预览与对比挑选
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const handleParam = params.get("handle");
    if (handleParam === "1" || handleParam === "brass-pull") setSidebarHandleVariant("brass-pull");
    else if (handleParam === "2" || handleParam === "ribbon-bookmark") setSidebarHandleVariant("ribbon-bookmark");
    else if (handleParam === "3" || handleParam === "ceramic-dial") setSidebarHandleVariant("ceramic-dial");
    else if (handleParam === "4" || handleParam === "compass-cube") setSidebarHandleVariant("compass-cube");
    else if (handleParam === "5" || handleParam === "caramel") setSidebarHandleVariant("caramel");
    else if (handleParam === "6" || handleParam === "obsidian") setSidebarHandleVariant("obsidian");

    const heroParam = params.get("hero")?.toUpperCase();
    if (heroParam === "C" || heroParam === "E") {
      window.dispatchEvent(new CustomEvent("jianlian:home-hero-variant", { detail: { variant: heroParam } }));
    }
  }, [pathname]);

  // 监听首页滚动至最后一页底部自动弹出侧边栏、往上滚自动收回侧边栏
  useEffect(() => {
    if (!sidebarDrawerMode || typeof window === "undefined") return;
    const onAutoSidebar = (event: Event) => {
      const open = Boolean((event as CustomEvent<{ open?: boolean }>).detail?.open);
      bottomAutoSidebarZoneRef.current = open;
      if (open) {
        if (!homeSidebarOpenRef.current && !dismissedAtBottomRef.current) {
          autoOpenedSidebarRef.current = true;
          manualSidebarOpenedScrollYRef.current = null;
          setHomeSidebarOpen(true);
        }
      } else {
        dismissedAtBottomRef.current = false;
        if (autoOpenedSidebarRef.current) {
          autoOpenedSidebarRef.current = false;
          setHomeSidebarOpen(false);
        }
      }
    };
    window.addEventListener("jianlian:home-auto-sidebar", onAutoSidebar);
    return () => window.removeEventListener("jianlian:home-auto-sidebar", onAutoSidebar);
  }, [sidebarDrawerMode]);

  // 首页手动展开侧边栏后，若用户继续在主页面大幅垂直滚动（离开打开位置 >= 220px 且不在页底自动弹出区），自动优雅收起侧边栏
  useEffect(() => {
    if (!sidebarDrawerMode || !homeSidebarOpen || typeof window === "undefined") {
      manualSidebarOpenedScrollYRef.current = null;
      return;
    }
    if (!autoOpenedSidebarRef.current) {
      manualSidebarOpenedScrollYRef.current = window.scrollY;
    }
    const onWindowScroll = () => {
      if (autoOpenedSidebarRef.current || bottomAutoSidebarZoneRef.current) return;
      if (layoutRootRef.current?.dataset.sidebarDragging === "true") return;
      const openedAt = manualSidebarOpenedScrollYRef.current;
      if (openedAt === null) {
        manualSidebarOpenedScrollYRef.current = window.scrollY;
        return;
      }
      if (Math.abs(window.scrollY - openedAt) >= 220) {
        manualSidebarOpenedScrollYRef.current = null;
        setHomeSidebarOpen(false);
      }
    };
    window.addEventListener("scroll", onWindowScroll, { passive: true });
    return () => window.removeEventListener("scroll", onWindowScroll);
  }, [sidebarDrawerMode, homeSidebarOpen]);

  const handleManualSidebarToggle = useCallback(() => {
    setHomeSidebarOpen((prev) => {
      const next = !prev;
      if (!next && autoOpenedSidebarRef.current) {
        dismissedAtBottomRef.current = true;
      }
      autoOpenedSidebarRef.current = false;
      return next;
    });
  }, []);

  const handleManualSidebarClose = useCallback(() => {
    if (autoOpenedSidebarRef.current) {
      dismissedAtBottomRef.current = true;
    }
    autoOpenedSidebarRef.current = false;
    setHomeSidebarOpen(false);
  }, []);

  const handleManualSidebarOpenChange = useCallback((nextOpen: boolean) => {
    if (!nextOpen && autoOpenedSidebarRef.current) {
      dismissedAtBottomRef.current = true;
    }
    if (nextOpen) {
      dismissedAtBottomRef.current = false;
    }
    autoOpenedSidebarRef.current = false;
    setHomeSidebarOpen(nextOpen);
  }, []);

  const clearDrawerLayoutDragOverrides = useCallback(() => {
    if (drawerDragRafRef.current !== null) {
      window.cancelAnimationFrame(drawerDragRafRef.current);
      drawerDragRafRef.current = null;
    }
    if (drawerSnapCleanupTimerRef.current !== null) {
      window.clearTimeout(drawerSnapCleanupTimerRef.current);
      drawerSnapCleanupTimerRef.current = null;
    }
    pendingDragPayloadRef.current = null;
    const rootEl = layoutRootRef.current;
    if (rootEl) {
      delete rootEl.dataset.sidebarDragging;
      rootEl.style.removeProperty("--storefront-main-offset");
    }
    const brandSlotEl = topBarBrandSlotRef.current;
    if (brandSlotEl) {
      brandSlotEl.style.maxWidth = "";
      brandSlotEl.style.opacity = "";
      brandSlotEl.style.paddingLeft = "";
      brandSlotEl.style.paddingRight = "";
    }
  }, []);

  const handleDrawerDragStart = useCallback(() => {
    if (drawerSnapCleanupTimerRef.current !== null) {
      window.clearTimeout(drawerSnapCleanupTimerRef.current);
      drawerSnapCleanupTimerRef.current = null;
    }
    const rootEl = layoutRootRef.current;
    if (rootEl) {
      rootEl.dataset.sidebarDragging = "true";
    }
  }, []);

  const handleDrawerDragProgress = useCallback((mainOffsetPx: number, topbarBrandOpacity: number) => {
    pendingDragPayloadRef.current = { mainOffsetPx, topbarBrandOpacity };
    if (drawerDragRafRef.current !== null) return;
    drawerDragRafRef.current = window.requestAnimationFrame(() => {
      drawerDragRafRef.current = null;
      const payload = pendingDragPayloadRef.current;
      if (!payload) return;
      const rootEl = layoutRootRef.current;
      if (rootEl) {
        rootEl.style.setProperty("--storefront-main-offset", `${payload.mainOffsetPx.toFixed(1)}px`);
      }
      const brandSlotEl = topBarBrandSlotRef.current;
      if (brandSlotEl) {
        brandSlotEl.style.maxWidth = `${(payload.topbarBrandOpacity * 180).toFixed(1)}px`;
        brandSlotEl.style.opacity = payload.topbarBrandOpacity.toFixed(3);
        const padX = payload.topbarBrandOpacity > 0.08 ? "4px" : "0px";
        brandSlotEl.style.paddingLeft = padX;
        brandSlotEl.style.paddingRight = padX;
      }
    });
  }, []);

  const handleDrawerDragEnd = useCallback(
    (commitOpen: boolean, openEdge: number) => {
      if (drawerDragRafRef.current !== null) {
        window.cancelAnimationFrame(drawerDragRafRef.current);
        drawerDragRafRef.current = null;
      }
      pendingDragPayloadRef.current = null;

      const rootEl = layoutRootRef.current;
      const brandSlotEl = topBarBrandSlotRef.current;

      if (rootEl) {
        // 恢复 380ms 同步减速曲线，锁定松手帧后直接过渡到目标偏移
        delete rootEl.dataset.sidebarDragging;
        void rootEl.offsetWidth;
        rootEl.style.setProperty("--storefront-main-offset", commitOpen ? `${openEdge}px` : "0px");
      }
      if (brandSlotEl) {
        brandSlotEl.style.maxWidth = commitOpen ? "0px" : "180px";
        brandSlotEl.style.opacity = commitOpen ? "0" : "1";
        brandSlotEl.style.paddingLeft = commitOpen ? "0px" : "4px";
        brandSlotEl.style.paddingRight = commitOpen ? "0px" : "4px";
      }

      handleManualSidebarOpenChange(commitOpen);

      if (drawerSnapCleanupTimerRef.current !== null) {
        window.clearTimeout(drawerSnapCleanupTimerRef.current);
      }
      drawerSnapCleanupTimerRef.current = window.setTimeout(() => {
        clearDrawerLayoutDragOverrides();
      }, 410);
    },
    [clearDrawerLayoutDragOverrides, handleManualSidebarOpenChange]
  );

  useEffect(() => {
    if (!sidebarDrawerMode) {
      clearDrawerLayoutDragOverrides();
    }
    return () => clearDrawerLayoutDragOverrides();
  }, [sidebarDrawerMode, pathname, clearDrawerLayoutDragOverrides]);

  useEffect(() => {
    if (!homeSidebarOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") handleManualSidebarClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [homeSidebarOpen, handleManualSidebarClose]);
  useEffect(() => {
    if (
      pathname.startsWith("/products/account-recharge") ||
      pathname.startsWith("/checkout") ||
      pathname.startsWith("/payment") ||
      pathname.startsWith("/account")
    ) {
      return schedulePublicRechargeChannelsPrefetch();
    }
  }, [pathname]);
  useEffect(() => {
    if (
      pathname.startsWith("/account") ||
      pathname.startsWith("/checkout") ||
      pathname.startsWith("/payment") ||
      pathname.startsWith("/products/account-recharge") ||
      pathname.startsWith("/promotion")
    ) {
      ensureAccountRecordPreload();
    }
  }, [pathname]);
  useEffect(() => {
    window.addEventListener(OPEN_PUBLIC_SUPPORT_EVENT, openSupport);
    return () => window.removeEventListener(OPEN_PUBLIC_SUPPORT_EVENT, openSupport);
  }, [openSupport]);
  const router = useRouter();
  useEffect(() => {
    clearStorefrontPageExit();
    const pending = getCatalogRoutePending();
    const targetPath = pending?.target ? pending.target.split("?")[0] : "";
    if (!pending || targetPath === pathname) {
      clearCatalogRoutePending();
    } else if (rebaseCatalogRoutePending(pathname)) {
      router.replace(pending.target, { scroll: false });
    } else {
      clearCatalogRoutePending();
    }
  }, [pathname, router]);
  useEffect(() => {
    const onPopstate = () => startCatalogPopstate(pathname, window.location.pathname);
    window.addEventListener("popstate", onPopstate);
    return () => window.removeEventListener("popstate", onPopstate);
  }, [pathname]);
  const { settings } = usePublicSettings();
  const { isMobile, isProMax, previewWidth, mobilePreview, showToggle, setMobilePreviewSize, cycleMobilePreviewSize } = useMobileStorefront();
  const pagePlacement = pathname === "/" ? "home" : pathname.startsWith("/checkout") ? "checkout" : pathname.startsWith("/account") ? "account" : null;
  const pageAnnouncement = pagePlacement ? settings.announcements?.find((item) => item.placement === pagePlacement) : undefined;
  const globalAnnouncement = settings.announcements?.find((item) => item.placement === "global_top");
  const homeAnnouncement = settings.announcements?.find((item) => item.placement === "home");
  const announcement =
    pageAnnouncement?.content.trim() ||
    globalAnnouncement?.content.trim() ||
    homeAnnouncement?.content.trim() ||
    settings.top_announcement.trim();
  // Keep full-width announcement strip below the topbar on all mobile sizes (390px & 430px Pro Max)
  // so the mobile topbar always has spacious room for logo, EN/中文 toggle, and auth controls.
  const showInlineProMaxAnnouncement = false;
  const subtitle = settings.site_description || settings.site_subtitle || "数字商品服务";
  const supportTelegramUrl = resolveSupportTelegramUrl(settings.support_telegram);
  const supportEmail = settings.support_email?.trim() || SUPPORT_EMAIL;
  const supportHours = settings.support_hours?.trim() || SUPPORT_HOURS;
  const supportNote = settings.support_note?.trim() || SUPPORT_NOTE;

  const effectivePreviewMaxWidth = previewWidth ? `${previewWidth}px` : undefined;

  return (
    <div
      ref={layoutRootRef}
      data-storefront-ui
      data-mobile-active={isMobile ? "true" : undefined}
      style={{ maxWidth: effectivePreviewMaxWidth }}
      className={cn(
        viewportLocked && !isMobile ? "h-[100dvh] overflow-hidden" : "min-h-screen overflow-x-clip",
        "relative z-[1] bg-transparent [--storefront-content-padding-x:16px] [--storefront-main-offset:0px] [--storefront-sidebar-width:160px] lg:[--storefront-sidebar-width:232px]",
        !sidebarDrawerMode && "lg:[--storefront-main-offset:252px]",
        !sidebarDrawerMode && !mobileNavigationUntilLg && !isMobile && "md:[--storefront-main-offset:252px] md:[--storefront-sidebar-width:232px]",
        sidebarDrawerMode && !isMobile && "md:[--storefront-sidebar-width:232px]",
        sidebarDrawerMode && !isMobile && (homeSidebarOpen ? "lg:[--storefront-main-offset:252px] [--storefront-main-offset:252px]" : "[--storefront-main-offset:0px]"),
        isMobile && "[--storefront-content-padding-x:12px] lg:[--storefront-main-offset:0px]",
        mobilePreview && "mx-auto w-full border-x border-orange-200/80 shadow-[0_0_0_1px_rgba(214,180,148,0.45),0_20px_50px_-12px_rgba(89,56,30,0.28)]",
      )}
    >
      <Suspense fallback={null}>
        <RouteLoadingIndicator />
      </Suspense>
      <PublicSidebar
        onSupportOpen={openSupport}
        mobileNavigationUntilLg={mobileNavigationUntilLg}
        drawerMode={sidebarDrawerMode}
        drawerOpen={homeSidebarOpen}
        onDrawerClose={handleManualSidebarClose}
        onDrawerToggle={handleManualSidebarToggle}
        onDrawerOpenChange={handleManualSidebarOpenChange}
        onDrawerDragStart={handleDrawerDragStart}
        onDrawerDragProgress={handleDrawerDragProgress}
        onDrawerDragEnd={handleDrawerDragEnd}
        revealOnMount={revealSidebarOnMount}
        edgeHandleVariant={sidebarHandleVariant}
      />

      <div
        data-testid="mobile-top-brand-bar"
        style={{ maxWidth: effectivePreviewMaxWidth }}
        className={cn(
          "fixed top-0 left-0 right-0 z-50 flex items-center justify-between gap-1.5 border-b border-white/80 bg-white/[0.68] px-3 py-2 shadow-[0_10px_28px_-18px_rgba(133,82,43,0.28)] backdrop-blur-xl",
          mobileNavigationUntilLg ? "lg:hidden" : "md:hidden",
          isMobile && "!flex",
          mobilePreview && "mx-auto w-full border-x border-orange-200/80",
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <MobileMenu onSupportOpen={openSupport} mobileNavigationUntilLg={mobileNavigationUntilLg} />
          <Link href="/" className="flex min-w-0 items-center gap-1.5">
            <img
              src="/assets/jianlian-brand-logo-96-v2.webp"
              alt="Jianlian"
              width={26}
              height={26}
              className="h-6.5 w-6.5 shrink-0 rounded-md object-cover"
            />
            <div className="min-w-0">
              <div className="truncate text-[13px] font-black leading-tight text-slate-900">{settings.site_name || "Jianlian"}</div>
              <div className="truncate text-[9px] leading-tight text-muted-foreground">{subtitle}</div>
            </div>
          </Link>
        </div>

        {showInlineProMaxAnnouncement ? (
          <InlineMobileAnnouncementPill announcementText={announcement} />
        ) : null}

        <div className="flex shrink-0 items-center gap-1">
          {showToggle ? (
            <button
              type="button"
              data-testid="mobile-preview-header-toggle"
              onClick={cycleMobilePreviewSize}
              className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg border border-orange-200 bg-orange-50/70 px-1.5 text-[10px] font-semibold text-primary transition-colors hover:bg-orange-100"
              title="点击在 390px 标屏 / 430px 大屏 / 360px 小屏 / 全宽 之间切换"
            >
              {mobilePreview ? <Smartphone className="h-3 w-3" /> : <Monitor className="h-3 w-3" />}
              <span>{previewWidth ? `${previewWidth}px` : "全宽"}</span>
            </button>
          ) : null}
          <StorefrontLocaleToggle variant="mobile" />
          <MobileTopBarAuth />
        </div>
      </div>
      <div
        aria-hidden="true"
        className={cn(
          "h-[53px] shrink-0",
          mobileNavigationUntilLg ? "lg:hidden" : "md:hidden",
          isMobile && "!block",
        )}
      />

      <main className={cn(
        viewportLocked && !isMobile ? "relative z-10 flex h-[calc(100dvh-57px)] min-w-0 flex-col overflow-hidden md:h-[100dvh]" : "relative z-10 flex min-h-[100dvh] min-w-0 flex-col",
        sidebarDrawerMode && "transition-[margin-left] duration-[380ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
        mobileNavigationUntilLg ? "lg:ml-[var(--storefront-main-offset)]" : "md:ml-[var(--storefront-main-offset)]",
        pathname === "/" && !immersiveHome && !isMobile && "lg:pt-[10px]",
        isMobile && "!ml-0 !h-auto !min-h-[calc(100dvh-53px)] !overflow-visible !pb-3",
      )}>
        <PublicTopInfoBar
          announcementText={announcement || undefined}
          announcements={settings.announcements}
          mobileNavigationUntilLg={mobileNavigationUntilLg}
          hideMobileAnnouncement={showInlineProMaxAnnouncement}
          floatingOverlay={immersiveHome}
          sidebarPushed={sidebarDrawerMode && homeSidebarOpen && !isMobile}
          offsetForDockedSidebar={!sidebarDrawerMode && !isMobile}
          leftSlot={
            sidebarDrawerMode ? (
              <div
                ref={topBarBrandSlotRef}
                data-topbar-brand-slot="true"
                className={cn(
                  "hidden items-center overflow-hidden transition-all duration-[380ms] ease-[cubic-bezier(0.22,1,0.36,1)] md:inline-flex",
                  homeSidebarOpen ? "max-w-0 opacity-0 px-0" : "max-w-[180px] opacity-100 px-1 py-0"
                )}
              >
                <JianlianBrandLockup iconSize={26} fontSize={19} animated className="!gap-2 !px-1 !py-0" />
              </div>
            ) : undefined
          }
        />
        {!immersiveHome && !isMobile ? (
          <div
            aria-hidden="true"
            className={cn(
              "hidden h-[60px] shrink-0",
              mobileNavigationUntilLg ? "lg:block" : "md:block"
            )}
          />
        ) : null}
        <div
          data-storefront-page-stage="true"
          className={cn(
            "w-full",
            isHomeRoute && !isMobile && "relative z-30",
            viewportLocked && !isMobile ? "min-h-0 flex-1 md:!pb-[24px]" : "flex-1 md:!pb-0",
            contentClassName,
            !isMobile && !immersiveHome && "md:!pt-0",
            isMobile && !immersiveHome && "!pt-2.5",
            isMobile && immersiveHome && "!p-0",
            isMobile && !mobileViewportLocked && (showInlineProMaxAnnouncement ? "min-h-[calc(100dvh-53px)]" : "min-h-[calc(100dvh-95px)]"),
            isMobile && mobileViewportLocked && (showInlineProMaxAnnouncement
              ? "flex !h-[calc(100dvh-53px)] !max-h-[calc(100dvh-53px)] !min-h-[calc(100dvh-53px)] shrink-0 flex-col overflow-hidden !pb-2"
              : "flex !h-[calc(100dvh-95px)] !max-h-[calc(100dvh-95px)] !min-h-[calc(100dvh-95px)] shrink-0 flex-col overflow-hidden !pb-2"),
          )}
          style={{ paddingInline: immersiveHome ? "0px" : "var(--storefront-content-padding-x)" }}
        >
          {isHomeStorefrontPath(pathname) ? (
            <div
              key="storefront-home"
              className={cn(
                "storefront-home-enter w-full",
                ((viewportLocked && !isMobile) || (isMobile && mobileViewportLocked)) && "flex h-full min-h-0 flex-col",
              )}
            >
              {children}
            </div>
          ) : isAnimatedStorefrontPagePath(pathname) ? (
            <div
              key={getStorefrontPageTransitionGroup(pathname)}
              className={cn(
                getLastStorefrontTransitionContext() === "from-home"
                  ? "storefront-page-enter-from-home"
                  : getLastStorefrontPageDirection() === "up"
                    ? "storefront-page-enter-up"
                    : "storefront-page-enter-down",
                "w-full",
                ((viewportLocked && !isMobile) || (isMobile && mobileViewportLocked)) && "flex h-full min-h-0 flex-col",
              )}
            >
              {children}
            </div>
          ) : (
            children
          )}
        </div>
        {!immersiveHome ? (
        <footer
          data-testid="public-site-footer"
          className={cn(
            "mt-auto w-full shrink-0 bg-transparent px-[var(--storefront-content-padding-x)] py-3 text-[11px] leading-none text-[#7d6c5e]/90",
            mobileNavigationUntilLg
              ? "lg:pointer-events-none lg:fixed lg:bottom-0 lg:left-[var(--storefront-main-offset)] lg:right-0 lg:z-20 lg:mt-0 lg:flex lg:min-h-[24px] lg:w-auto lg:items-center lg:bg-transparent lg:px-[var(--storefront-content-padding-x)] lg:py-0.5"
              : "md:pointer-events-none md:fixed md:bottom-0 md:left-[var(--storefront-main-offset)] md:right-0 md:z-20 md:mt-0 md:flex md:min-h-[24px] md:w-auto md:items-center md:bg-transparent md:px-[var(--storefront-content-padding-x)] md:py-0.5",
            isMobile && "mt-4 border-t border-orange-100/80 py-4 text-[11px]",
            isMobile && mobileFooterBottomInset && "pb-24",
          )}
        >
          <div
            className={cn(
              "mx-auto flex w-full max-w-[1540px] flex-wrap items-center justify-between gap-x-2 gap-y-1",
              !isMobile && "lg:flex-nowrap",
              mobileNavigationUntilLg ? "lg:pointer-events-auto" : "md:pointer-events-auto",
              !isMobile && "lg:w-[calc(100%-50px)] lg:max-w-[1490px]",
            )}
          >
            <span className="min-w-0 truncate">
              © {copyrightYear} {settings.site_name || "Jianlian"} · 一站式数字商品服务
            </span>
            <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 sm:gap-x-2">
              <Link href="/account/orders" className="transition-colors hover:text-primary">
                订单查询
              </Link>
              <span aria-hidden="true" className="text-[#c9b8a8]">·</span>
              <Link href="/faq" className="transition-colors hover:text-primary">
                常见问题
              </Link>
              <span aria-hidden="true" className="text-[#c9b8a8]">·</span>
              <Link href="/tickets" className="transition-colors hover:text-primary">
                工单中心
              </Link>
              <span aria-hidden="true" className="text-[#c9b8a8]">·</span>
              <Link href="/terms" className="transition-colors hover:text-primary">
                用户协议
              </Link>
              <span aria-hidden="true" className="text-[#c9b8a8]">·</span>
              <Link href="/refund" className="transition-colors hover:text-primary">
                退款政策
              </Link>
              <span aria-hidden="true" className="text-[#c9b8a8]">·</span>
              <Link href="/privacy" className="transition-colors hover:text-primary">
                隐私政策
              </Link>
              <span aria-hidden="true" className="text-[#c9b8a8]">·</span>
              <button
                type="button"
                onClick={openSupport}
                className="font-medium text-primary transition-colors hover:underline"
              >
                联系我们
              </button>
            </div>
          </div>
        </footer>
        ) : null}
      </main>

      {/* Floating preview controls on localhost / preview (desktop only; mobile uses compact header toggle) */}
      {showToggle ? (
        <div className="fixed bottom-3 left-4 z-50 hidden max-w-[calc(100vw-32px)] items-center gap-1 overflow-x-auto whitespace-nowrap rounded-2xl border border-orange-200/90 bg-white/95 p-1 shadow-lg shadow-slate-900/10 backdrop-blur-md md:flex">
          <span className="flex items-center gap-1 px-1.5 text-[11px] font-bold text-slate-500">
            <Smartphone className="h-3.5 w-3.5 text-primary" />
            <span className="hidden sm:inline">视口</span>
          </span>
          <button
            type="button"
            onClick={() => setMobilePreviewSize(375)}
            className={cn(
              "rounded-xl px-2 py-1 text-xs font-semibold transition-colors",
              previewWidth === 375 ? "bg-primary text-white shadow-sm" : "text-slate-600 hover:bg-orange-50"
            )}
            title="375px 小屏适配 (iPhone SE / 4.7寸)"
          >
            375 小屏
          </button>
          <button
            type="button"
            onClick={() => setMobilePreviewSize(390)}
            className={cn(
              "rounded-xl px-2 py-1 text-xs font-semibold transition-colors",
              previewWidth === 390 ? "bg-primary text-white shadow-sm" : "text-slate-600 hover:bg-orange-50"
            )}
            title="390px 标屏适配 (iPhone 13/14/15 6.1寸)"
          >
            390 标屏
          </button>
          <button
            type="button"
            onClick={() => setMobilePreviewSize(430)}
            className={cn(
              "rounded-xl px-2 py-1 text-xs font-semibold transition-colors",
              previewWidth === 430 ? "bg-primary text-white shadow-sm" : "text-slate-600 hover:bg-orange-50"
            )}
            title="430px 大屏适配 (iPhone Pro Max 6.7寸)"
          >
            430 大屏
          </button>
          <button
            type="button"
            onClick={() => setMobilePreviewSize(1366)}
            className={cn(
              "rounded-xl px-2 py-1 text-xs font-semibold transition-colors",
              previewWidth === 1366 ? "bg-amber-600 text-white shadow-sm" : "text-slate-600 hover:bg-amber-50"
            )}
            title="1366px 经典笔记本视口"
          >
            1366 笔记本
          </button>
          <button
            type="button"
            onClick={() => setMobilePreviewSize(null)}
            className={cn(
              "rounded-xl px-2 py-1 text-xs font-semibold transition-colors",
              previewWidth === null ? "bg-slate-800 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
            )}
            title="恢复桌面全宽"
          >
            全宽
          </button>
          <Link
            href="/payment/demo?channel=wechat"
            prefetch={false}
            data-testid="local-payment-wechat-preview-trigger"
            onClick={(event) => {
              startStorefrontPageExit(
                event,
                pathname,
                "/payment/demo?channel=wechat",
                () => router.push("/payment/demo?channel=wechat"),
                () => router.prefetch("/payment/demo?channel=wechat")
              );
            }}
            className="flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100"
            title="打开站内独立微信付款页（非弹窗，含防投诉提示与自动跳转发货页演示）"
          >
            <span>微信付款页</span>
          </Link>
          <Link
            href="/payment/demo?channel=alipay"
            prefetch={false}
            data-testid="local-payment-alipay-preview-trigger"
            onClick={(event) => {
              startStorefrontPageExit(
                event,
                pathname,
                "/payment/demo?channel=alipay",
                () => router.push("/payment/demo?channel=alipay"),
                () => router.prefetch("/payment/demo?channel=alipay")
              );
            }}
            className="flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2 py-1 text-xs font-semibold text-sky-700 transition-colors hover:bg-sky-100"
            title="打开站内独立支付宝付款页（非弹窗，含防投诉提示与自动跳转发货页演示）"
          >
            <span>支付宝付款页</span>
          </Link>
          <Link
            href="/preview"
            className="flex items-center gap-1 rounded-xl bg-orange-500 px-2 py-1 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-orange-600"
            title="打开全尺寸响应式模拟工作室 (支持 375/390/430手机、1366/1440笔记本、1K/2K屏幕)"
          >
            <Monitor className="h-3 w-3" />
            <span>多端模拟器</span>
          </Link>
        </div>
      ) : null}

      <Dialog open={supportOpen} onOpenChange={setSupportOpen}>
        <DialogContent overlayClassName="z-[100] bg-[#1C140E]/32 backdrop-blur-[12px]" onCloseAutoFocus={(event) => {
          event.preventDefault();
          const trigger = supportTrigger.current?.isConnected ? supportTrigger.current : document.querySelector<HTMLElement>("[data-storefront-menu-trigger]");
          trigger?.focus();
        }} className="z-[101] max-h-[88dvh] w-[calc(100%-24px)] max-w-[496px] gap-0 overflow-y-auto rounded-[28px] border border-white/88 bg-gradient-to-br from-white/76 via-[#FDF7F0]/70 to-[#F8EEE3]/74 p-0 shadow-[0_32px_90px_-24px_rgba(32,20,10,0.36),0_10px_28px_-12px_rgba(133,82,43,0.18),inset_0_1.5px_0_rgba(255,255,255,0.98)] backdrop-blur-2xl sm:rounded-[28px]">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-10 top-0 z-10 h-[1.5px] bg-gradient-to-r from-transparent via-white/95 to-transparent"
          />
          <div className="relative overflow-hidden px-6 pt-6 pb-4">
            <div className="pointer-events-none absolute -top-16 -right-12 h-40 w-40 rounded-full bg-gradient-to-br from-[#F2914B]/20 via-[#FAD2B1]/14 to-transparent blur-2xl" />
            <div className="pointer-events-none absolute -top-10 left-8 h-28 w-28 rounded-full bg-sky-300/10 blur-2xl" />
            <DialogHeader className="relative flex-row items-center gap-3.5 space-y-0 pr-8 text-left">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] bg-gradient-to-br from-[#F08236] via-[#DE6720] to-[#BD4A12] text-white shadow-[0_10px_24px_-8px_rgba(208,92,26,0.6),inset_0_1px_0_rgba(255,255,255,0.45)]">
                <Headphones className="h-5 w-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2 [&_h2]:text-[19px] [&_h2]:font-bold [&_h2]:tracking-[-0.02em] [&_h2]:text-[#1F1711]">
                  <DialogTitle>联系我们</DialogTitle>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/22 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 backdrop-blur-sm">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.2)]" />
                    在线响应
                  </span>
                </div>
                <DialogDescription className="text-[13px] leading-5 text-[#6E5C4E]">欢迎通过以下方式联系客服，或加入官方社群获取通知</DialogDescription>
              </div>
            </DialogHeader>
          </div>

          <div className="space-y-3 px-5 pb-5">
            <div className="group relative overflow-hidden rounded-[22px] border border-white/85 bg-gradient-to-br from-[#FFF4E8]/78 via-[#FFFAF5]/72 to-white/68 p-4 shadow-[0_12px_30px_-18px_rgba(218,104,35,0.42),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:border-[#EA7D35]/50 hover:from-[#FFF4E8]/92 hover:to-white/88 hover:shadow-[0_18px_36px_-18px_rgba(218,104,35,0.5)]">
              <div className="flex items-center justify-between gap-3.5">
                <div className="flex min-w-0 items-center gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px] bg-gradient-to-br from-[#F08236] to-[#C85016] text-white shadow-[0_8px_18px_-8px_rgba(208,92,26,0.6)]">
                    <MessageCircle className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[15px] font-bold tracking-[-0.01em] text-[#1F1711]">站内在线客服</span>
                      <span className="rounded-full bg-[#EA7D35]/14 px-2 py-0.5 text-[10.5px] font-semibold text-[#B94D14]">推荐</span>
                    </div>
                    <p className="mt-0.5 text-[12px] leading-[1.45] text-[#6E5C4E]">实时文字 / 截图聊天，同步工单中心回复</p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  className="h-9 shrink-0 rounded-full bg-gradient-to-b from-[#EC7A30] to-[#CF5A19] px-4 text-[12.5px] font-semibold text-white shadow-[0_8px_20px_-8px_rgba(207,90,25,0.7),inset_0_1px_0_rgba(255,255,255,0.3)] transition-all hover:brightness-105 active:scale-[0.98]"
                  onClick={() => {
                    setSupportOpen(false);
                    openLiveChat();
                  }}
                >
                  打开聊天
                </Button>
              </div>
            </div>

            <div className="group flex items-center justify-between gap-3.5 rounded-[20px] border border-white/85 bg-white/58 p-3.5 shadow-[0_6px_18px_-14px_rgba(36,27,21,0.26),inset_0_1px_0_rgba(255,255,255,0.92)] backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:border-sky-400/45 hover:bg-white/84 hover:shadow-[0_14px_28px_-16px_rgba(14,165,233,0.3)]">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-[0_8px_16px_-8px_rgba(2,132,199,0.55)]">
                  <Send className="h-[18px] w-[18px]" />
                </div>
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold text-[#1F1711]">Telegram 客服</div>
                  <p className="mt-0.5 text-[12px] leading-[1.45] text-[#6E5C4E]">一对一售后咨询与加急处理</p>
                </div>
              </div>
              <a
                href={supportTelegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-white/90 bg-white/75 px-3.5 text-[12.5px] font-semibold text-[#2A2018] shadow-2xs transition-all hover:border-sky-400/40 hover:bg-sky-50 hover:text-sky-700"
              >
                打开
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <a
                href={SUPPORT_TELEGRAM_GROUP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex flex-col justify-between rounded-[20px] border border-white/85 bg-white/56 p-3.5 shadow-[0_6px_16px_-14px_rgba(36,27,21,0.24),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-400/45 hover:bg-white/84 hover:shadow-[0_14px_26px_-16px_rgba(99,102,241,0.28)]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-[0_8px_16px_-8px_rgba(99,102,241,0.55)]">
                      <Users className="h-[17px] w-[17px]" />
                    </div>
                    <ArrowUpRight className="h-4 w-4 text-[#9B8A7B] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-indigo-600" />
                  </div>
                  <div className="mt-2.5 text-[13.5px] font-semibold text-[#1F1711]">Telegram 官方群组</div>
                  <p className="mt-1 text-[11.5px] leading-[1.45] text-[#6E5C4E]">用户交流、问题互助与实时动态</p>
                </div>
                <span className="mt-3 inline-flex w-fit items-center rounded-full bg-indigo-500/12 px-2.5 py-1 text-[11.5px] font-semibold text-indigo-700 transition-colors group-hover:bg-indigo-600 group-hover:text-white">
                  加入群组
                </span>
              </a>

              <a
                href={SUPPORT_TELEGRAM_CHANNEL_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex flex-col justify-between rounded-[20px] border border-white/85 bg-white/56 p-3.5 shadow-[0_6px_16px_-14px_rgba(36,27,21,0.24),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:border-amber-400/50 hover:bg-white/84 hover:shadow-[0_14px_26px_-16px_rgba(245,158,11,0.28)]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-[0_8px_16px_-8px_rgba(245,158,11,0.55)]">
                      <Megaphone className="h-[17px] w-[17px]" />
                    </div>
                    <ArrowUpRight className="h-4 w-4 text-[#9B8A7B] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-orange-600" />
                  </div>
                  <div className="mt-2.5 text-[13.5px] font-semibold text-[#1F1711]">Telegram 通知频道</div>
                  <p className="mt-1 text-[11.5px] leading-[1.45] text-[#6E5C4E]">补货提醒、新品上架与重要公告</p>
                </div>
                <span className="mt-3 inline-flex w-fit items-center rounded-full bg-amber-500/14 px-2.5 py-1 text-[11.5px] font-semibold text-amber-800 transition-colors group-hover:bg-orange-500 group-hover:text-white">
                  订阅频道
                </span>
              </a>
            </div>

            <div className="rounded-[20px] border border-white/80 bg-white/48 px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.82)] backdrop-blur-md">
              <div className="flex min-w-0 items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-white/85 text-[#C45C1D] shadow-xs">
                    <Mail className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8B7869]">Email</div>
                    <p className="break-all text-[12.5px] font-medium text-[#2A2018]">{supportEmail}</p>
                  </div>
                </div>
                <button
                  type="button"
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-white/90 bg-white/80 px-3 text-[12px] font-semibold text-[#2A2018] shadow-2xs transition-all hover:border-[#EA7D35]/40 hover:bg-white hover:text-[#C45C1D] active:scale-[0.98]"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(supportEmail);
                      setEmailCopied(true);
                      toast.success("邮箱已复制");
                      window.setTimeout(() => setEmailCopied(false), 2000);
                    } catch {
                      toast.error("复制失败，请手动复制邮箱");
                    }
                  }}
                >
                  {emailCopied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {emailCopied ? "已复制" : "复制"}
                </button>
              </div>
              <div className="my-2.5 h-px bg-[#8A5E3A]/12" />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <div className="flex items-center gap-2 text-[#6E5C4E]">
                  <Clock3 className="h-3.5 w-3.5 shrink-0 text-[#C45C1D]" />
                  <span>上班时间</span>
                </div>
                <span className="font-semibold tabular-nums text-[#2A2018]">{supportHours}</span>
              </div>
            </div>

            <p className="pt-0.5 text-center text-[11.5px] leading-5 text-[#7A685B]">{supportNote}</p>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
