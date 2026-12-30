"use client";

import {
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronDown,
  CreditCard,
  LogIn,
  LogOut,
  Megaphone,
  Search,
} from "lucide-react";
import type { User } from "@supabase/supabase-js";

import { accountNavigation } from "@/components/account/account-navigation";
import { usePublicAuthProfile } from "@/components/auth/AuthProfileProvider";
import StorefrontLocaleToggle from "@/components/i18n/StorefrontLocaleToggle";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import type { PublicAnnouncement } from "@/lib/settings/types";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useMobileStorefront } from "@/hooks/use-mobile-storefront";
import { startStorefrontPageExit } from "@/lib/motion/storefront-page-transition";
import LiquidGlobalSearchBar from "./LiquidGlobalSearchBar";
import StorefrontAnnouncementModal from "./StorefrontAnnouncementModal";
import liquidStyles from "./LiquidGlassTopBar.module.css";
import { useStorefrontLocale } from "@/lib/i18n/storefront-translator";
import { localizeShellReactNodeForEn } from "@/lib/i18n/localize-shell-react-node";

interface PublicTopInfoBarProps {
  announcementText?: string;
  announcements?: PublicAnnouncement[];
  mobileNavigationUntilLg?: boolean;
  hideMobileAnnouncement?: boolean;
  leftSlot?: ReactNode;
  floatingOverlay?: boolean;
  sidebarPushed?: boolean;
  /** 侧边栏常驻停靠时顶栏自动避开侧边栏宽度 */
  offsetForDockedSidebar?: boolean;
}

const ANNOUNCEMENT_DURATION_MS = 35000;
const ANNOUNCEMENT_START_KEY = "jianlian_announcement_started_at";
const DEFAULT_FALLBACK_ANNOUNCEMENT = "请牢记唯一官方域名 www.jianlian.shop · 7×24h 自动发货，如有疑问请联系在线客服。";
let fallbackAnnouncementStart = Date.now();
let topBarHydrated = false;

const highlightedAnnouncementParts = [
  "24小时内",
  "拿到账号第一时间检查账号",
  "严禁用于违法犯罪活动",
];

function renderAnnouncementText(text: string) {
  const pattern = new RegExp(
    `(${highlightedAnnouncementParts
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|")})`,
    "g"
  );

  return text.split(pattern).map((part, index) =>
    highlightedAnnouncementParts.includes(part) ? (
      <span key={`${part}-${index}`} className="font-semibold text-red-600">
        {part}
      </span>
    ) : (
      part
    )
  );
}

function getDisplayName(user: User | null) {
  if (!user?.email) return "我的账号";
  return user.email;
}

function getAnnouncementAnimationDelay() {
  if (typeof window === "undefined") return 0;

  try {
    const storedStart = Number(
      window.localStorage.getItem(ANNOUNCEMENT_START_KEY)
    );
    const start =
      Number.isFinite(storedStart) && storedStart > 0 ? storedStart : Date.now();

    if (!storedStart) {
      window.localStorage.setItem(ANNOUNCEMENT_START_KEY, String(start));
    }

    const elapsed = (Date.now() - start) % ANNOUNCEMENT_DURATION_MS;
    return -(elapsed / 1000);
  } catch {
    const elapsed =
      (Date.now() - fallbackAnnouncementStart) % ANNOUNCEMENT_DURATION_MS;
    return -(elapsed / 1000);
  }
}

export function InlineMobileAnnouncementPill({ announcementText }: { announcementText: string }) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  return localizeShellReactNodeForEn(__jlIsEn, ((
    <div
      data-testid="mobile-header-inline-announcement"
      className="flex h-8 min-w-0 flex-1 items-center gap-1.5 overflow-hidden rounded-full border border-orange-100/90 bg-white/[0.45] px-2.5 shadow-xs shadow-orange-100/50"
    >
      <span className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-orange-100 text-primary">
        <Megaphone className="h-3 w-3" />
      </span>
      <div className="min-w-0 flex-1 overflow-hidden whitespace-nowrap [mask-image:linear-gradient(to_right,black_0%,black_calc(100%-8px),transparent_100%)] [-webkit-mask-image:linear-gradient(to_right,black_0%,black_calc(100%-8px),transparent_100%)]">
        <div className="animate-marquee-track inline-flex min-w-max items-center leading-normal">
          <span className="pl-1 pr-10 text-[11.5px] leading-normal text-orange-700/90">
            {renderAnnouncementText(announcementText)}
          </span>
          <span
            className="pl-1 pr-10 text-[11.5px] leading-normal text-orange-700/90"
            aria-hidden="true"
          >
            {renderAnnouncementText(announcementText)}
          </span>
        </div>
      </div>
    </div>
  )));
}

export default function PublicTopInfoBar({
  announcementText,
  announcements,
  mobileNavigationUntilLg = false,
  hideMobileAnnouncement = false,
  leftSlot,
  floatingOverlay = false,
  sidebarPushed = false,
  offsetForDockedSidebar = false,
}: PublicTopInfoBarProps) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const router = useRouter();
  const pathname = usePathname();
  const { isMobile } = useMobileStorefront();
  const { user: rawUser, profile, authReady, balance, signOut } = usePublicAuthProfile();
  const user = rawUser && !isGuestAuthUser(rawUser) ? rawUser : null;
  const displayBalance = user ? balance : 0;
  const [announcementDelay, setAnnouncementDelay] = useState(() =>
    topBarHydrated ? getAnnouncementAnimationDelay() : 0
  );

  // 高帧率滚动方向感知状态：顶部/向上滚 -> 公告内容；向下滚（或主动打开搜索）-> 全局搜索栏
  const [islandScrolled, setIslandScrolled] = useState(false);
  const [centerMode, setCenterMode] = useState<"announcement" | "search">("announcement");
  const [searchActive, setSearchActive] = useState(false);
  const [searchFocusNonce, setSearchFocusNonce] = useState(0);
  const [announcementModalOpen, setAnnouncementModalOpen] = useState(false);
  const [compactNarrow, setCompactNarrow] = useState(false);
  const [compactWithSidebar, setCompactWithSidebar] = useState(false);

  const lastWindowYRef = useRef(0);
  const lastModeSwitchAtRef = useRef(0);
  const scrollTargetPositionsRef = useRef<WeakMap<EventTarget, number>>(new WeakMap());
  const searchActiveRef = useRef(false);

  useEffect(() => {
    searchActiveRef.current = searchActive;
    if (searchActive) {
      setCenterMode("search");
      setAnnouncementModalOpen(false);
    }
  }, [searchActive]);

  useEffect(() => {
    topBarHydrated = true;
    setAnnouncementDelay(getAnnouncementAnimationDelay());
  }, []);

  useEffect(() => {
    setAnnouncementModalOpen(false);
    setIslandScrolled(false);
    setCenterMode("announcement");
    lastWindowYRef.current = typeof window !== "undefined" ? window.scrollY : 0;
  }, [pathname]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mqNarrow = window.matchMedia("(max-width: 1259px)");
    const mqSidebar = window.matchMedia("(max-width: 1379px)");
    const syncBreakpoints = () => {
      setCompactNarrow(mqNarrow.matches);
      setCompactWithSidebar(mqSidebar.matches);
    };
    syncBreakpoints();
    mqNarrow.addEventListener?.("change", syncBreakpoints);
    mqSidebar.addEventListener?.("change", syncBreakpoints);
    return () => {
      mqNarrow.removeEventListener?.("change", syncBreakpoints);
      mqSidebar.removeEventListener?.("change", syncBreakpoints);
    };
  }, []);

  // 单 rAF 合批监听 window 与内页容器滚动方向，杜绝高频重渲染并拉满高刷帧率
  useEffect(() => {
    if (isMobile || typeof window === "undefined") return;

    let rafId = 0;
    let pendingTarget: HTMLElement | null = null;
    let pendingWindow = false;

    const applyDirectionalScroll = (currentY: number, prevY: number) => {
      const delta = currentY - prevY;
      setIslandScrolled((prev) => {
        const next = currentY > 26;
        return prev === next ? prev : next;
      });

      if (searchActiveRef.current) return;

      const now = performance.now();
      if (currentY <= 24) {
        setCenterMode((prev) => (prev === "announcement" ? prev : "announcement"));
        lastModeSwitchAtRef.current = now;
        return;
      }

      if (now - lastModeSwitchAtRef.current < 140) return;

      if (delta > 10 && currentY > 40) {
        setCenterMode((prev) => {
          if (prev !== "search") lastModeSwitchAtRef.current = now;
          return "search";
        });
      } else if (delta < -10) {
        setCenterMode((prev) => {
          if (prev !== "announcement") lastModeSwitchAtRef.current = now;
          return "announcement";
        });
      }
    };

    const flushFrame = () => {
      rafId = 0;
      if (pendingWindow) {
        pendingWindow = false;
        const currentY = window.scrollY;
        const prevY = lastWindowYRef.current;
        if (Math.abs(currentY - prevY) >= 4 || currentY <= 24) {
          lastWindowYRef.current = currentY;
          applyDirectionalScroll(currentY, prevY);
        }
      }
      if (pendingTarget) {
        const target = pendingTarget;
        pendingTarget = null;
        if (target.scrollHeight <= target.clientHeight + 40) return;
        const currentY = target.scrollTop;
        const prevY = scrollTargetPositionsRef.current.get(target) ?? 0;
        if (Math.abs(currentY - prevY) >= 5 || currentY <= 24) {
          scrollTargetPositionsRef.current.set(target, currentY);
          applyDirectionalScroll(currentY, prevY);
        }
      }
    };

    const onWindowScroll = () => {
      pendingWindow = true;
      if (!rafId) rafId = window.requestAnimationFrame(flushFrame);
    };

    const onCapturedScroll = (event: Event) => {
      const target = event.target;
      if (!target || target === document || target === window) return;
      if (!(target instanceof HTMLElement)) return;
      if (target.closest('[data-testid="public-desktop-sidebar"]') || target.closest('[role="dialog"]')) return;

      pendingTarget = target;
      if (!rafId) rafId = window.requestAnimationFrame(flushFrame);
    };

    const onShortcutKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        setCenterMode("search");
        setSearchFocusNonce((n) => n + 1);
      }
    };

    lastWindowYRef.current = window.scrollY;
    window.addEventListener("scroll", onWindowScroll, { passive: true });
    document.addEventListener("scroll", onCapturedScroll, { passive: true, capture: true });
    document.addEventListener("keydown", onShortcutKey);

    return () => {
      window.removeEventListener("scroll", onWindowScroll);
      document.removeEventListener("scroll", onCapturedScroll, { capture: true });
      document.removeEventListener("keydown", onShortcutKey);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isMobile]);

  const pointerRafRef = useRef(0);
  const handleLiquidPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.currentTarget;
    const clientX = event.clientX;
    const clientY = event.clientY;
    if (pointerRafRef.current) return;
    pointerRafRef.current = window.requestAnimationFrame(() => {
      pointerRafRef.current = 0;
      const rect = target.getBoundingClientRect();
      target.style.setProperty("--mx", `${clientX - rect.left}px`);
      target.style.setProperty("--my", `${clientY - rect.top}px`);
    });
  }, []);

  const handleTopBarLinkClick = useCallback(
    (event: ReactMouseEvent<HTMLAnchorElement>, href: string) => {
      startStorefrontPageExit(
        event,
        pathname,
        href,
        () => router.push(href),
        () => router.prefetch(href)
      );
    },
    [pathname, router]
  );

  if (isMobile && hideMobileAnnouncement) {
    return null;
  }

  const isEn = pathname === "/en" || Boolean(pathname?.startsWith("/en/"));

  const handleSignOut = async () => {
    await signOut();
    router.push(isEn ? "/en" : "/");
    router.refresh();
  };

  const resolvedAnnouncement = announcementText?.trim() || DEFAULT_FALLBACK_ANNOUNCEMENT;

  // 移动端保留原紧凑公告条（点击同样可弹出站内公告弹窗）
  if (isMobile) {
    if (!announcementText) return null;
    return (
      <>
        <div data-storefront-topbar className="relative !top-0 z-30 bg-transparent">
          <div className="mx-auto !flex max-w-[1540px] items-center gap-2 !pb-0 !pt-2.5 px-[var(--storefront-content-padding-x)]">
            <button
              type="button"
              onClick={() => setAnnouncementModalOpen(true)}
              className="relative z-10 min-w-0 flex-1 overflow-hidden text-left"
            >
              <div className="flex h-8 items-center gap-2 rounded-full border border-orange-100/90 bg-white/[0.45] px-3 shadow-sm shadow-orange-100/60 [contain:layout_paint]">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-100 text-primary">
                  <Megaphone className="h-3.5 w-3.5" />
                </span>
                <span className="shrink-0 text-[12px] font-semibold text-orange-700">公告</span>
                <span className="h-3.5 w-px shrink-0 bg-orange-200" />
                <div className="min-w-0 flex-1 overflow-hidden pl-1.5 whitespace-nowrap [mask-image:linear-gradient(to_right,transparent_0%,black_10px,black_calc(100%-10px),transparent_100%)] [-webkit-mask-image:linear-gradient(to_right,transparent_0%,black_10px,black_calc(100%-10px),transparent_100%)]">
                  <div className="animate-marquee-track inline-flex min-w-max items-center leading-normal">
                    <span className="pl-2 pr-12 text-[12px] leading-normal text-orange-700/90">
                      {renderAnnouncementText(announcementText)}
                    </span>
                    <span className="pl-2 pr-12 text-[12px] leading-normal text-orange-700/90" aria-hidden="true">
                      {renderAnnouncementText(announcementText)}
                    </span>
                  </div>
                </div>
              </div>
            </button>
          </div>
        </div>

        <StorefrontAnnouncementModal
          open={announcementModalOpen}
          onClose={() => setAnnouncementModalOpen(false)}
          announcements={announcements}
          fallbackAnnouncementText={resolvedAnnouncement}
        />
      </>
    );
  }

  // 桌面端全站统一：高帧率纯 GPU 分体悬浮液态玻璃导航岛
  const hasLeftSidebarSpace = sidebarPushed || offsetForDockedSidebar;
  const isCompactIcons =
    islandScrolled ||
    compactNarrow ||
    (hasLeftSidebarSpace && compactWithSidebar);
  const showSearchMode = centerMode === "search" || searchActive;

  return localizeShellReactNodeForEn(__jlIsEn, ((
    <>
      <div
        data-storefront-topbar
        data-sidebar-pushed={hasLeftSidebarSpace ? "true" : undefined}
        data-topbar-mode={showSearchMode ? "search" : "announcement"}
        data-topbar-compact={isCompactIcons ? "true" : "false"}
        style={{
          left: offsetForDockedSidebar
            ? "var(--storefront-main-offset, 252px)"
            : "var(--storefront-main-offset, 0px)",
        }}
        className={cn(
          "pointer-events-none fixed right-0 top-3 z-50 hidden",
          mobileNavigationUntilLg ? "lg:block" : "md:block",
          floatingOverlay
            ? "px-4 transition-[left] duration-380 ease-apple sm:px-6 xl:px-10"
            : "px-4 lg:px-7"
        )}
      >
        <div
          className={cn(
            "mx-auto flex w-full items-center gap-2.5",
            floatingOverlay ? "max-w-[1490px]" : "max-w-[1490px]"
          )}
        >
          {/* 主液态玻璃胶囊岛：左侧入口（如有）+ 中央「公告 ⇄ 全局搜索」高帧率纯 GPU 变形槽 */}
          <div
            data-testid="liquid-glass-topbar"
            data-scrolled={islandScrolled ? "true" : undefined}
            onPointerMove={handleLiquidPointerMove}
            className={cn(
              "pointer-events-auto flex h-[38px] min-w-0 flex-1 items-center gap-2 px-2",
              liquidStyles.liquidIsland
            )}
          >
            <div aria-hidden="true" className={liquidStyles.liquidSpecularLayer} />

            {leftSlot ? (
              <div className="relative z-10 flex shrink-0 items-center gap-2">{leftSlot}</div>
            ) : null}

            {/* 中央智能变形舞台：顶部/上滚呈现公告（点击可打开公告弹窗），下滚丝滑切入全局搜索 */}
            <div data-testid="liquid-center-morph" className={cn("relative z-20", liquidStyles.morphStage)}>
              {/* 公告层 */}
              <div
                data-testid="liquid-topbar-announcement-pane"
                data-active={!showSearchMode ? "true" : "false"}
                aria-hidden={showSearchMode}
                className={cn(liquidStyles.morphPane, liquidStyles.morphPaneAnnouncement)}
              >
                <div className="flex h-[28px] w-full min-w-0 items-center gap-1.5 rounded-[9px] border border-white/70 bg-white/40 pl-2 pr-1">
                  <button
                    type="button"
                    data-testid="liquid-topbar-announcement-trigger"
                    onClick={() => setAnnouncementModalOpen(true)}
                    className="group flex min-w-0 flex-1 items-center gap-1.5 text-left"
                    title="点击查看完整站内公告"
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#FAF0E4]/90 text-[#C24D18] transition-transform duration-200 group-hover:scale-105">
                      <Megaphone className="h-3 w-3" />
                    </span>
                    <span className="hidden shrink-0 text-[11.5px] font-bold tracking-wide text-[#9A4B24] sm:inline">
                      公告
                    </span>
                    <span className="hidden h-3 w-px shrink-0 bg-[#8A5E3A]/15 sm:inline-block" />
                    <div className="min-w-0 flex-1 overflow-hidden whitespace-nowrap [mask-image:linear-gradient(to_right,transparent_0%,black_10px,black_calc(100%-14px),transparent_100%)] [-webkit-mask-image:linear-gradient(to_right,transparent_0%,black_10px,black_calc(100%-14px),transparent_100%)]">
                      <div
                        className="animate-marquee-track inline-flex min-w-max items-center leading-normal"
                        style={{ animationDelay: `${announcementDelay}s` }}
                      >
                        <span className="px-2 pr-14 text-[12px] font-medium leading-normal text-[#5A4638]">
                          {renderAnnouncementText(resolvedAnnouncement)}
                        </span>
                        <span className="px-2 pr-14 text-[12px] font-medium leading-normal text-[#5A4638]" aria-hidden="true">
                          {renderAnnouncementText(resolvedAnnouncement)}
                        </span>
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid="liquid-topbar-open-search"
                    onClick={() => {
                      setCenterMode("search");
                      setSearchFocusNonce((n) => n + 1);
                    }}
                    aria-label="展开全站搜索"
                    title="搜索全站商品 (⌘K)"
                    className="inline-flex h-[22px] shrink-0 items-center justify-center rounded-md border border-white/80 bg-white/70 px-2 text-[11px] font-semibold text-[#5C4B3E] transition hover:border-[#C85A26]/30 hover:bg-white hover:text-[#C24D18]"
                  >
                    <Search className="h-3.5 w-3.5 shrink-0" />
                    <span className={liquidStyles.collapsibleText} data-compact={isCompactIcons ? "true" : "false"}>
                      <span className={liquidStyles.collapsibleTextInner}>搜索</span>
                    </span>
                  </button>
                </div>
              </div>

              {/* 全局实时搜索层 */}
              <div
                data-testid="liquid-topbar-search-pane"
                data-active={showSearchMode ? "true" : "false"}
                aria-hidden={!showSearchMode}
                className={cn(liquidStyles.morphPane, liquidStyles.morphPaneSearch)}
              >
                <LiquidGlobalSearchBar
                  onActiveChange={setSearchActive}
                  focusTrigger={searchFocusNonce}
                />
              </div>
            </div>
          </div>

          {/* 右侧分体液态玻璃工具岛：喇叭公告按钮（语言正左侧）+ 语言 + 余额 + 登录 */}
          <div
            data-testid="liquid-glass-tools-island"
            data-scrolled={islandScrolled ? "true" : undefined}
            onPointerMove={handleLiquidPointerMove}
            className={cn(
              "pointer-events-auto flex h-[38px] shrink-0 items-center gap-1 px-1.5",
              liquidStyles.liquidIsland
            )}
          >
            <div aria-hidden="true" className={liquidStyles.liquidSpecularLayer} />

            {/* 1. 公告按钮（统一喇叭图标，位于语言切换正左侧，点击弹出双栏站内公告弹窗） */}
            <button
              type="button"
              data-testid="topbar-announcement-toggle"
              onClick={() => setAnnouncementModalOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={announcementModalOpen}
              aria-label="打开站内公告"
              title="站内公告"
              className={cn(
                "relative z-20 inline-flex h-7 shrink-0 items-center justify-center rounded-lg px-2 text-[12px] font-semibold text-[#4A3B31]",
                liquidStyles.liquidSubPill
              )}
            >
              <span className="relative flex shrink-0 items-center justify-center">
                <Megaphone className="h-3.5 w-3.5 text-[#C85A26]" />
                <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-[#D96325]" />
              </span>
              <span
                className={liquidStyles.collapsibleText}
                data-compact={isCompactIcons ? "true" : "false"}
              >
                <span className={liquidStyles.collapsibleTextInner}>公告</span>
              </span>
            </button>

            {/* 2. 语言切换（紧邻公告喇叭右侧；紧凑态丝滑折叠文字仅显图标） */}
            <StorefrontLocaleToggle
              variant="topbar"
              compact={isCompactIcons}
              className={cn("relative z-10 !h-7 !rounded-lg !px-2 !text-[12px]", liquidStyles.liquidSubPill)}
            />

            {/* 3. 账户余额（紧凑态丝滑折叠文字仅显钱包图标） */}
            <Link
              href={user ? (isEn ? "/en/products/account-recharge" : "/products/account-recharge") : (isEn ? "/en/login" : "/login")}
              onClick={(event) =>
                handleTopBarLinkClick(
                  event,
                  user ? (isEn ? "/en/products/account-recharge" : "/products/account-recharge") : (isEn ? "/en/login" : "/login")
                )
              }
              title={`账户余额：¥${displayBalance.toFixed(2)}`}
              aria-label={`账户余额 ¥${displayBalance.toFixed(2)}`}
              className={cn(
                "relative z-10 inline-flex h-7 shrink-0 items-center justify-center rounded-lg px-2 text-[12px] font-semibold text-[#4A3B31]",
                liquidStyles.liquidSubPill
              )}
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-100/90 text-primary">
                <CreditCard className="h-3.5 w-3.5" />
              </span>
              <span
                className={liquidStyles.collapsibleText}
                data-compact={isCompactIcons ? "true" : "false"}
              >
                <span className={cn("gap-1.5", liquidStyles.collapsibleTextInner)}>
                  <span className="text-[12px] text-[#7A685B]">余额</span>
                  {!authReady || (user && !profile) ? (
                    <span className="inline-block h-3.5 w-10 animate-pulse rounded bg-orange-100/70" />
                  ) : (
                    <span className="font-mono text-[12.5px] font-bold text-[#C24D18]">
                      {`¥${displayBalance.toFixed(2)}`}
                    </span>
                  )}
                </span>
              </span>
            </Link>

            {/* 4. 登录 / 账户入口 */}
            <div className="relative z-10 flex h-7 items-center">
              {!authReady ? (
                <div className="h-7 w-[92px] animate-pulse rounded-full bg-orange-100/70" aria-hidden="true" />
              ) : user ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className={cn(
                        "group h-7 rounded-full text-[12px] font-semibold",
                        liquidStyles.liquidSubPill,
                        isCompactIcons ? "max-w-[120px] px-2" : "max-w-[164px] px-2.5"
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate text-left text-slate-800">
                        {getDisplayName(user)}
                      </span>
                      <ChevronDown className="ml-1 h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 group-data-[state=open]:rotate-180 group-data-[state=open]:text-primary" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    sideOffset={10}
                    className="w-[200px] rounded-2xl border border-orange-100/90 bg-white/95 p-1.5 shadow-[0_18px_42px_-12px_rgba(124,72,32,0.18),0_4px_12px_-4px_rgba(15,23,42,0.06)] ring-1 ring-white/90 backdrop-blur-xl"
                  >
                    <div className="space-y-0.5">
                      {accountNavigation.map((item) => {
                        const Icon = item.icon;
                        const active =
                          item.href === "/account"
                            ? pathname === "/account"
                            : Boolean(pathname?.startsWith(item.href));

                        return (
                          <DropdownMenuItem
                            key={item.href}
                            asChild
                            className="cursor-pointer rounded-xl px-2.5 py-2 text-[13px] font-medium text-slate-700 transition-all focus:bg-orange-50/90 focus:text-primary"
                          >
                            <Link
                              href={item.href}
                              onClick={(event) => handleTopBarLinkClick(event, item.href)}
                              className={cn(
                                "flex items-center gap-2.5",
                                active && "bg-orange-50/95 font-bold text-primary shadow-2xs"
                              )}
                            >
                              <span
                                className={cn(
                                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors",
                                  active
                                    ? "border-orange-200 bg-white text-primary shadow-2xs"
                                    : "border-orange-100/70 bg-orange-50/50 text-slate-600"
                                )}
                              >
                                <Icon className="h-3.5 w-3.5" />
                              </span>
                              <span className="flex-1 truncate">{item.label}</span>
                            </Link>
                          </DropdownMenuItem>
                        );
                      })}
                    </div>
                    <div className="my-1.5 h-px bg-gradient-to-r from-transparent via-orange-100 to-transparent" />
                    <DropdownMenuItem
                      onClick={handleSignOut}
                      className="group cursor-pointer rounded-xl px-2.5 py-2 text-[13px] font-semibold text-rose-600 transition-all focus:bg-rose-50/90 focus:text-rose-700"
                    >
                      <span className="mr-2.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-100 bg-rose-50/70 text-rose-600 transition-colors group-focus:border-rose-200 group-focus:bg-rose-100/80">
                        <LogOut className="h-3.5 w-3.5" />
                      </span>
                      <span>退出登录</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <Button
                  size="sm"
                  className={cn(
                    "h-7 rounded-lg border border-[#241B15]/90 bg-[#241B15] text-[12px] font-semibold text-[#FAF6EF] shadow-sm shadow-stone-900/15 transition-colors hover:bg-[#382B22]",
                    isCompactIcons ? "px-2.5" : "px-3"
                  )}
                  asChild
                >
                  <Link href={isEn ? "/en/login" : "/login"} onClick={(event) => handleTopBarLinkClick(event, isEn ? "/en/login" : "/login")}>
                    <LogIn className="mr-1.5 h-3.5 w-3.5" />
                    <span>{isCompactIcons ? (isEn ? "Sign In" : "登录") : (isEn ? "Sign In" : "登录 / 注册")}</span>
                  </Link>
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 全站双栏站内公告弹窗（暖瓷液态玻璃高定版） */}
      <StorefrontAnnouncementModal
        open={announcementModalOpen}
        onClose={() => setAnnouncementModalOpen(false)}
        announcements={announcements}
        fallbackAnnouncementText={resolvedAnnouncement}
      />
    </>
  )));
}
