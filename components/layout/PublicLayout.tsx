"use client";

import { ReactNode, Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Clock3, Copy, ExternalLink, Headphones, Mail, Megaphone, MessageCircle, Monitor, PanelLeftOpen, Send, Smartphone, Users } from "lucide-react";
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
}

export default function PublicLayout({
  children,
  contentClassName,
  viewportLocked = false,
  mobileViewportLocked = false,
  mobileNavigationUntilLg = false,
  immersiveHome = false,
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
const SUPPORT_TELEGRAM_GROUP_URL = "https://t.me/Jianlianshop";
const SUPPORT_TELEGRAM_CHANNEL_URL = "https://t.me/JianlianTz";
const SUPPORT_EMAIL = "Yac0000189@gmail.com";
const SUPPORT_HOURS = "12:00 - 24:00 (GMT+8)";
const SUPPORT_NOTE = "有问题均可留言，客服会在24小时内处理并留言。";
const FALLBACK_COPYRIGHT_YEAR = 2026;
let lastStorefrontLayoutWasHome = false;

function resolveSupportTelegramUrl(value: string | undefined) {
  const trimmed = (value ?? "").trim();
  return /^https:\/\/[^\s]+$/i.test(trimmed) ? trimmed : SUPPORT_TELEGRAM_URL;
}

function PublicLayoutContent({ children, contentClassName, viewportLocked = false, mobileViewportLocked = false, mobileNavigationUntilLg = false, immersiveHome = false }: PublicLayoutProps) {
  const [supportOpen, setSupportOpen] = useState(false);
  const [homeSidebarOpen, setHomeSidebarOpen] = useState(false);
  const [sidebarHandleVariant, setSidebarHandleVariant] = useState<SidebarHandleVariant>("caramel");
  const [homeHeroVariant, setHomeHeroVariant] = useState<"C" | "E" | "F" | "G">("C");
  const [copyrightYear, setCopyrightYear] = useState(FALLBACK_COPYRIGHT_YEAR);
  const supportTrigger = useRef<HTMLElement | null>(null);
  const autoOpenedSidebarRef = useRef(false);
  const dismissedAtBottomRef = useRef(false);
  const homeSidebarOpenRef = useRef(false);
  useEffect(() => {
    homeSidebarOpenRef.current = homeSidebarOpen;
  }, [homeSidebarOpen]);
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
  const sidebarDrawerMode = isHomeRoute || immersiveHome;
  const [revealSidebarOnMount, setRevealSidebarOnMount] = useState(
    () => !sidebarDrawerMode && lastStorefrontLayoutWasHome
  );

  useEffect(() => {
    if (sidebarDrawerMode) {
      setHomeSidebarOpen(false);
      autoOpenedSidebarRef.current = false;
      dismissedAtBottomRef.current = false;
      setRevealSidebarOnMount(false);
    } else if (lastStorefrontLayoutWasHome) {
      setRevealSidebarOnMount(true);
    }
    lastStorefrontLayoutWasHome = sidebarDrawerMode;
  }, [sidebarDrawerMode, pathname]);

  // 支持 URL 参数 ?handle=1..6 和 ?hero=C|E|F|G，方便预览与对比挑选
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
    if (heroParam === "C" || heroParam === "E" || heroParam === "F" || heroParam === "G") {
      setHomeHeroVariant(heroParam);
      window.dispatchEvent(new CustomEvent("jianlian:home-hero-variant", { detail: { variant: heroParam } }));
    }
  }, [pathname]);

  // 监听首页滚动至最后一页底部自动弹出侧边栏、往上滚自动收回侧边栏
  useEffect(() => {
    if (!sidebarDrawerMode || typeof window === "undefined") return;
    const onAutoSidebar = (event: Event) => {
      const open = Boolean((event as CustomEvent<{ open?: boolean }>).detail?.open);
      if (open) {
        if (!homeSidebarOpenRef.current && !dismissedAtBottomRef.current) {
          autoOpenedSidebarRef.current = true;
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
        revealOnMount={revealSidebarOnMount}
        edgeHandleVariant={sidebarHandleVariant}
      />

      <div
        data-testid="mobile-top-brand-bar"
        style={{ maxWidth: effectivePreviewMaxWidth }}
        className={cn(
          "fixed top-0 left-0 right-0 z-50 flex items-center justify-between gap-1.5 border-b border-border bg-white/95 px-2.5 py-2 shadow-sm backdrop-blur-sm",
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
        "transition-[margin-left] duration-[420ms] ease-[cubic-bezier(0.16,1,0.3,1)]",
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
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  data-testid="home-sidebar-open"
                  data-storefront-menu-trigger="true"
                  onClick={handleManualSidebarToggle}
                  aria-expanded={homeSidebarOpen}
                  aria-label={homeSidebarOpen ? "收起侧边栏导航" : "展开侧边栏导航"}
                  className="group inline-flex h-9 items-center gap-2 rounded-full border border-white/85 bg-white/62 px-3.5 text-[13px] font-semibold text-[#241B15] shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_4px_14px_-8px_rgba(89,56,30,0.28)] backdrop-blur-md transition-all duration-200 hover:-translate-y-[0.5px] hover:border-[#C85A26]/30 hover:bg-white/92 active:scale-[0.97]"
                >
                  <PanelLeftOpen className="h-4 w-4 text-[#BD5B2E] transition-transform duration-200 group-hover:scale-105" />
                  <span>导航菜单</span>
                </button>
                <div
                  className={cn(
                    "hidden items-center overflow-hidden transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] md:inline-flex",
                    homeSidebarOpen ? "max-w-0 opacity-0 px-0" : "max-w-[160px] opacity-100 px-1.5 py-0.5"
                  )}
                >
                  <JianlianBrandLockup iconSize={28} fontSize={19} animated={false} />
                </div>
              </div>
            ) : undefined
          }
        />
        {!immersiveHome && !isMobile ? (
          <div
            aria-hidden="true"
            className={cn(
              "hidden h-[76px] shrink-0",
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
        <footer
          data-testid="public-site-footer"
          className={cn(
            "mt-auto w-full shrink-0 bg-transparent px-[var(--storefront-content-padding-x)] py-3 text-[11px] leading-none text-[#7d6c5e]/90 md:pointer-events-none md:fixed md:bottom-0 md:left-0 md:right-0 md:z-20 md:mt-0 md:flex md:h-[24px] md:w-auto md:items-center md:bg-transparent md:px-[var(--storefront-content-padding-x)] md:py-0",
            mobileNavigationUntilLg ? "lg:left-[var(--storefront-main-offset)]" : "md:left-[var(--storefront-main-offset)]",
            isMobile && "mt-4 border-t border-orange-100/80 py-4 text-[11px]",
            immersiveHome && "!hidden md:!hidden",
          )}
        >
          <div
            className={cn(
              "mx-auto flex w-full max-w-[1540px] flex-wrap items-center justify-between gap-2 md:pointer-events-auto",
              !isMobile && "lg:w-[calc(100%-50px)] lg:max-w-[1490px]",
            )}
          >
            <span className="truncate">
              © {copyrightYear} {settings.site_name || "Jianlian"} · 一站式数字商品服务
            </span>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Link href="/account/orders" className="transition-colors hover:text-primary">
                订单查询
              </Link>
              <span aria-hidden="true" className="text-[#c9b8a8]">·</span>
              <Link href="/terms" className="transition-colors hover:text-primary">
                用户协议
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
      </main>

      {/* Floating preview controls on localhost / preview */}
      {showToggle ? (
        <div className="fixed bottom-3 left-4 z-50 flex max-w-[calc(100vw-32px)] items-center gap-1 overflow-x-auto whitespace-nowrap rounded-2xl border border-orange-200/90 bg-white/95 p-1 shadow-lg shadow-slate-900/10 backdrop-blur-md">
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
          {sidebarDrawerMode && !isMobile ? (
            <>
              <span className="mx-0.5 h-4 w-px bg-orange-200" />
              <span className="px-1 text-[10.5px] font-bold text-slate-500">首屏</span>
              {(
                [
                  { id: "C", label: "C 巨幕直搜" },
                  { id: "E", label: "E 高定橱窗" },
                  { id: "F", label: "F 实盘流廊" },
                  { id: "G", label: "G 场景选品" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`dev-hero-variant-${item.id}`}
                  onClick={() => {
                    setHomeHeroVariant(item.id);
                    window.dispatchEvent(new CustomEvent("jianlian:home-hero-variant", { detail: { variant: item.id } }));
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className={cn(
                    "rounded-lg px-2 py-1 text-[11px] font-bold transition-colors",
                    homeHeroVariant === item.id
                      ? "bg-[#C24D18] text-white shadow-sm"
                      : "text-slate-600 hover:bg-orange-50"
                  )}
                >
                  {item.label}
                </button>
              ))}
            </>
          ) : null}
        </div>
      ) : null}

      <Dialog open={supportOpen} onOpenChange={setSupportOpen}>
        <DialogContent overlayClassName="z-[100] bg-stone-950/45 backdrop-blur-[3px]" onCloseAutoFocus={(event) => {
          event.preventDefault();
          const trigger = supportTrigger.current?.isConnected ? supportTrigger.current : document.querySelector<HTMLElement>("[data-storefront-menu-trigger]");
          trigger?.focus();
        }} className="z-[101] max-h-[85dvh] w-[calc(100%-32px)] max-w-[460px] overflow-y-auto rounded-2xl border-slate-200 bg-white p-5 shadow-2xl sm:rounded-2xl">
          <DialogHeader className="flex-row items-center gap-3 space-y-0 pr-6 text-left">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-primary"><Headphones className="h-5 w-5" /></div>
            <div className="min-w-0 space-y-1">
              <DialogTitle>联系我们</DialogTitle>
              <DialogDescription>欢迎通过以下方式联系客服，或加入官方社群获取通知</DialogDescription>
            </div>
          </DialogHeader>
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-slate-50/50 px-3">
            <div className="flex min-w-0 items-center gap-3 py-3">
              <MessageCircle className="h-5 w-5 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">站内在线客服</div>
                <p className="mt-1 text-xs text-muted-foreground">实时文字 / 截图聊天，同步工单中心回复</p>
              </div>
              <Button
                type="button"
                size="sm"
                className="h-8 shrink-0"
                onClick={() => {
                  setSupportOpen(false);
                  openLiveChat();
                }}
              >
                打开聊天
              </Button>
            </div>
            <div className="flex min-w-0 items-center gap-3 py-3">
              <Send className="h-5 w-5 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">Telegram 客服</div>
                <p className="mt-1 text-xs text-muted-foreground">一对一售后咨询与加急处理</p>
              </div>
              <Button asChild size="sm" variant="outline" className="h-8 shrink-0"><a href={supportTelegramUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="mr-1 h-3.5 w-3.5" />打开</a></Button>
            </div>
            <div className="flex min-w-0 items-center gap-3 py-3">
              <Users className="h-5 w-5 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">Telegram 官方群组</div>
                <p className="mt-1 text-xs text-muted-foreground">用户交流、问题互助与实时动态</p>
              </div>
              <Button asChild size="sm" variant="outline" className="h-8 shrink-0"><a href={SUPPORT_TELEGRAM_GROUP_URL} target="_blank" rel="noopener noreferrer"><ExternalLink className="mr-1 h-3.5 w-3.5" />加入群组</a></Button>
            </div>
            <div className="flex min-w-0 items-center gap-3 py-3">
              <Megaphone className="h-5 w-5 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">Telegram 通知频道</div>
                <p className="mt-1 text-xs text-muted-foreground">补货提醒、新品上架与重要公告</p>
              </div>
              <Button asChild size="sm" variant="outline" className="h-8 shrink-0"><a href={SUPPORT_TELEGRAM_CHANNEL_URL} target="_blank" rel="noopener noreferrer"><ExternalLink className="mr-1 h-3.5 w-3.5" />订阅频道</a></Button>
            </div>
            <div className="flex min-w-0 items-center gap-3 py-3">
              <Mail className="h-5 w-5 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">Email</div>
                <p className="mt-1 break-all text-xs text-muted-foreground">{supportEmail}</p>
              </div>
              <Button type="button" size="sm" variant="outline" className="h-8 shrink-0" onClick={async () => {
                try { await navigator.clipboard.writeText(supportEmail); toast.success("邮箱已复制"); }
                catch { toast.error("复制失败，请手动复制邮箱"); }
              }}><Copy className="mr-1 h-3.5 w-3.5" />复制</Button>
            </div>
            <div className="flex min-w-0 items-start gap-3 py-3">
              <Clock3 className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <div className="min-w-0">
                <div className="text-sm font-medium">上班时间</div>
                <p className="mt-1 text-xs text-muted-foreground">{supportHours}</p>
              </div>
            </div>
          </div>
          <p className="text-center text-xs text-muted-foreground">{supportNote}</p>
        </DialogContent>
      </Dialog>
    </div>
  );
}
