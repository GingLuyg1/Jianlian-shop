"use client";

import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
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
import {
  applySidebarDragRubberBand,
  computeSidebarDragGeometry,
  resolveSidebarDragCommit,
  SIDEBAR_DRAG_PANEL_LEFT_GUTTER,
} from "@/lib/motion/sidebar-drawer-drag";
import { isHomeStorefrontPath, startStorefrontPageExit } from "@/lib/motion/storefront-page-transition";
import { localizeStorefrontHref } from "@/lib/seo/catalog-seo-content";
import OptionLoadingSpinner from "@/components/ui/OptionLoadingSpinner";
import { JianlianBrandLockup } from "@/components/brand/JianlianBrandLockup";
import SidebarSlidingList from "./SidebarSlidingList";
import styles from "./PublicSidebarGlass.module.css";
import selectionMotion from "@/components/ui/SelectionMotion.module.css";
import { useStorefrontLocale } from "@/lib/i18n/storefront-translator";
import { localizeShellReactNodeForEn } from "@/lib/i18n/localize-shell-react-node";

const menuItems = [
  { label: "首页", href: "/", icon: Home },
  { label: "全部商品", href: "/products/all", icon: LayoutGrid },
  { label: "国际通讯卡", href: "/products/sim-cards", icon: CreditCard },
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
  /** 首页默认收起；通过侧边边缘手柄点击或拖拽展开时右侧推开靠右，收回时首页恢复居中 */
  drawerMode?: boolean;
  drawerOpen?: boolean;
  onDrawerClose?: () => void;
  onDrawerToggle?: () => void;
  onDrawerOpenChange?: (open: boolean) => void;
  onDrawerDragStart?: () => void;
  onDrawerDragProgress?: (mainOffsetPx: number, topbarBrandOpacity: number) => void;
  onDrawerDragEnd?: (commitOpen: boolean, openEdge: number) => void;
  revealOnMount?: boolean;
  /** 侧栏边缘展开按钮的视觉样式变体（供对比挑选，默认 caramel 一体化暖瓷⇄焦糖耳翼） */
  edgeHandleVariant?: SidebarHandleVariant;
};

// Persist primary sidebar scroll offset across page shell remounts so clicking
// middle/bottom level-1 items (e.g. 个人中心 / 订单查询) never snaps back to 0.
let lastPrimarySidebarScrollTop = 0;
const prefetchedPublicHrefs = new Map<string, number>();
const PUBLIC_PREFETCH_TTL_MS = 60_000;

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
  onDrawerOpenChange,
  onDrawerDragStart,
  onDrawerDragProgress,
  onDrawerDragEnd,
  revealOnMount = false,
  edgeHandleVariant = "caramel",
}: PublicSidebarProps) {
  const { locale: __jlLocale } = useStorefrontLocale();
  const __jlIsEn = __jlLocale === "en";
  const pathname = usePathname();
  const router = useRouter();
  const { isMobile } = useMobileStorefront();
  const { visibleHrefs, primaryCategories, confirmed, status, rows } = useVisibleStorefrontCategoryHrefs();
  const pendingCatalogRoute = useSyncExternalStore(subscribeCatalogRoutePending, getCatalogRoutePending, getServerCatalogRoutePending);
  const [clickedHref, setClickedHref] = useState<string>("");
  const [isDragging, setIsDragging] = useState(false);
  const [isSnapping, setIsSnapping] = useState(false);
  const useIntegratedCaramelHandle = drawerMode && !isMobile && edgeHandleVariant === "caramel";
  const navTokenRef = useRef(0);
  const initialScrollSyncedRef = useRef(false);
  const asideRef = useRef<HTMLElement | null>(null);
  const brandCardRef = useRef<HTMLDivElement | null>(null);
  const navCardRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<HTMLButtonElement | null>(null);
  const scrimRef = useRef<HTMLDivElement | null>(null);
  const glazeRef = useRef<HTMLSpanElement | null>(null);
  const seamBridgeRef = useRef<HTMLSpanElement | null>(null);
  const filletTopRef = useRef<SVGSVGElement | null>(null);
  const filletBottomRef = useRef<SVGSVGElement | null>(null);
  const caramelContentRef = useRef<HTMLSpanElement | null>(null);
  const porcelainContentRef = useRef<HTMLSpanElement | null>(null);
  const caramelChevronRef = useRef<SVGSVGElement | null>(null);
  const porcelainChevronRef = useRef<SVGSVGElement | null>(null);
  const snapTimerRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);
  const suppressClickTimerRef = useRef<number | null>(null);
  const dragStateRef = useRef<{
    source: "handle" | "panel";
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastTime: number;
    velocityX: number;
    initialOpen: boolean;
    sidebarWidth: number;
    active: boolean;
    currentProgress: number;
  } | null>(null);
  const navScrollFade = useDynamicScrollFade<HTMLElement>([pathname, confirmed, status]);

  const clearInlineDragStyles = useCallback(() => {
    const asideEl = asideRef.current;
    const brandEl = brandCardRef.current;
    const navCardEl = navCardRef.current;
    const handleEl = handleRef.current;
    const scrimEl = scrimRef.current;

    if (asideEl) {
      asideEl.classList.remove(styles.panelDragging, styles.panelSnapping);
      asideEl.style.transform = "";
      asideEl.style.opacity = "";
      asideEl.style.pointerEvents = "";
    }
    if (brandEl) {
      brandEl.style.opacity = "";
      brandEl.style.pointerEvents = "";
    }
    if (navCardEl) {
      navCardEl.style.opacity = "";
      navCardEl.style.pointerEvents = "";
    }
    if (handleEl) {
      handleEl.classList.remove(styles.edgeHandleDragging, styles.edgeHandleSnapping);
      handleEl.style.transform = "";
      delete handleEl.dataset.dragCommit;
    }
    if (glazeRef.current) glazeRef.current.style.opacity = "";
    if (seamBridgeRef.current) seamBridgeRef.current.style.opacity = "";
    if (filletTopRef.current) filletTopRef.current.style.opacity = "";
    if (filletBottomRef.current) filletBottomRef.current.style.opacity = "";
    if (caramelContentRef.current) caramelContentRef.current.style.opacity = "";
    if (porcelainContentRef.current) porcelainContentRef.current.style.opacity = "";
    if (caramelChevronRef.current) caramelChevronRef.current.style.transform = "";
    if (porcelainChevronRef.current) porcelainChevronRef.current.style.transform = "";
    if (scrimEl) {
      scrimEl.classList.remove(styles.dragScrimDragging);
      scrimEl.style.opacity = "0";
    }
  }, []);

  useEffect(() => {
    if (!drawerMode || isMobile) {
      if (snapTimerRef.current !== null) {
        window.clearTimeout(snapTimerRef.current);
        snapTimerRef.current = null;
      }
      dragStateRef.current = null;
      suppressNextClickRef.current = false;
      clearInlineDragStyles();
      setIsDragging(false);
      setIsSnapping(false);
    }
  }, [drawerMode, isMobile, pathname, clearInlineDragStyles]);

  // Any external drawerOpen change (e.g. Escape, scroll auto-collapse, bottom auto-open)
  // while not actively dragging or snapping must clear stale inline drag transforms/opacities.
  useEffect(() => {
    if (!isDragging && !isSnapping && !dragStateRef.current?.active) {
      clearInlineDragStyles();
    }
  }, [drawerOpen, isDragging, isSnapping, clearInlineDragStyles]);

  useEffect(() => {
    return () => {
      if (snapTimerRef.current !== null) {
        window.clearTimeout(snapTimerRef.current);
        snapTimerRef.current = null;
      }
      if (suppressClickTimerRef.current !== null) {
        window.clearTimeout(suppressClickTimerRef.current);
        suppressClickTimerRef.current = null;
      }
    };
  }, []);

  const applyDragVisualFrame = useCallback(
    (progress: number, initialOpen: boolean, sidebarWidth: number, velocityX: number) => {
      const asideEl = asideRef.current;
      const brandEl = brandCardRef.current;
      const navCardEl = navCardRef.current;
      const handleEl = handleRef.current;
      const scrimEl = scrimRef.current;
      const geom = computeSidebarDragGeometry(progress, sidebarWidth);

      if (useIntegratedCaramelHandle) {
        if (asideEl) {
          asideEl.style.transform = `translate3d(${geom.panelTranslateX.toFixed(2)}px, 0, 0)`;
          asideEl.style.opacity = "1";
        }
        if (brandEl) {
          brandEl.style.opacity = geom.panelOpacity.toFixed(3);
          brandEl.style.pointerEvents = "none";
        }
        if (navCardEl) {
          navCardEl.style.opacity = geom.panelOpacity.toFixed(3);
          navCardEl.style.pointerEvents = "none";
        }
        if (glazeRef.current) {
          glazeRef.current.style.opacity = geom.caramelOverlayOpacity.toFixed(3);
        }
        if (caramelContentRef.current) {
          caramelContentRef.current.style.opacity = geom.caramelOverlayOpacity.toFixed(3);
        }
        if (porcelainContentRef.current) {
          porcelainContentRef.current.style.opacity = (1 - geom.caramelOverlayOpacity).toFixed(3);
        }
        if (seamBridgeRef.current) {
          seamBridgeRef.current.style.opacity = geom.seamBlendOpacity.toFixed(3);
        }
        if (filletTopRef.current) {
          filletTopRef.current.style.opacity = geom.seamBlendOpacity.toFixed(3);
        }
        if (filletBottomRef.current) {
          filletBottomRef.current.style.opacity = geom.seamBlendOpacity.toFixed(3);
        }
        const rotateValue = `rotate(${geom.chevronRotateDeg.toFixed(1)}deg)`;
        if (caramelChevronRef.current) caramelChevronRef.current.style.transform = rotateValue;
        if (porcelainChevronRef.current) porcelainChevronRef.current.style.transform = rotateValue;
      } else {
        if (asideEl) {
          asideEl.style.transform = `translate3d(${geom.panelTranslateX.toFixed(2)}px, 0, 0)`;
          asideEl.style.opacity = geom.panelOpacity.toFixed(3);
          asideEl.style.pointerEvents = "none";
        }
        if (handleEl) {
          const deltaX = (progress - (initialOpen ? 1 : 0)) * geom.openEdge;
          handleEl.style.transform = `translate3d(${deltaX.toFixed(2)}px, -50%, 0)`;
        }
      }

      if (handleEl) {
        const willSwitch = resolveSidebarDragCommit(initialOpen, progress, velocityX) !== initialOpen;
        handleEl.dataset.dragCommit = willSwitch ? "true" : "false";
      }
      if (scrimEl) {
        scrimEl.style.opacity = geom.scrimOpacity.toFixed(3);
      }

      // 实时通知外层布局同步收缩右侧主页面与悬浮顶栏
      onDrawerDragProgress?.(geom.mainOffsetPx, geom.topbarBrandOpacity);
    },
    [onDrawerDragProgress, useIntegratedCaramelHandle]
  );

  const finishSidebarDrag = useCallback(
    (commitOpen: boolean, sidebarWidth: number, initialOpen: boolean, waitForPointerUp = false) => {
      suppressNextClickRef.current = true;
      if (suppressClickTimerRef.current !== null) {
        window.clearTimeout(suppressClickTimerRef.current);
        suppressClickTimerRef.current = null;
      }
      const scheduleSuppressReset = () => {
        if (suppressClickTimerRef.current !== null) {
          window.clearTimeout(suppressClickTimerRef.current);
        }
        suppressClickTimerRef.current = window.setTimeout(() => {
          suppressNextClickRef.current = false;
          suppressClickTimerRef.current = null;
        }, 260);
      };
      if (waitForPointerUp && typeof window !== "undefined") {
        window.addEventListener("pointerup", scheduleSuppressReset, { once: true, capture: true });
        suppressClickTimerRef.current = window.setTimeout(() => {
          window.removeEventListener("pointerup", scheduleSuppressReset, true);
          suppressNextClickRef.current = false;
          suppressClickTimerRef.current = null;
        }, 2000);
      } else {
        scheduleSuppressReset();
      }

      const asideEl = asideRef.current;
      const brandEl = brandCardRef.current;
      const navCardEl = navCardRef.current;
      const handleEl = handleRef.current;
      const scrimEl = scrimRef.current;
      const openEdge = SIDEBAR_DRAG_PANEL_LEFT_GUTTER + (sidebarWidth > 0 ? sidebarWidth : 232);

      // 1. 离开拖拽无过渡态并切入与右侧页面同速的 380ms 流畅流体减速曲线
      asideEl?.classList.remove(styles.panelDragging);
      handleEl?.classList.remove(styles.edgeHandleDragging);
      scrimEl?.classList.remove(styles.dragScrimDragging);
      if (handleEl) delete handleEl.dataset.dragCommit;

      asideEl?.classList.add(styles.panelSnapping);
      handleEl?.classList.add(styles.edgeHandleSnapping);

      // 2. 触发单次 reflow 锁定起点帧，确保浏览器从松手坐标直接丝滑插值到终点
      if (asideEl) void asideEl.offsetWidth;

      // 3. 同步写入终态坐标（侧栏 + 一体耳翼 + 右侧主页面 + 悬浮顶栏同频同步落位）
      if (useIntegratedCaramelHandle) {
        if (asideEl) {
          asideEl.style.transform = commitOpen
            ? "translate3d(0px, 0, 0)"
            : `translate3d(-${openEdge}px, 0, 0)`;
          asideEl.style.opacity = "1";
        }
        if (brandEl) {
          brandEl.style.opacity = commitOpen ? "1" : "0";
          brandEl.style.pointerEvents = commitOpen ? "" : "none";
        }
        if (navCardEl) {
          navCardEl.style.opacity = commitOpen ? "1" : "0";
          navCardEl.style.pointerEvents = commitOpen ? "" : "none";
        }
        if (glazeRef.current) glazeRef.current.style.opacity = commitOpen ? "0" : "1";
        if (caramelContentRef.current) caramelContentRef.current.style.opacity = commitOpen ? "0" : "1";
        if (porcelainContentRef.current) porcelainContentRef.current.style.opacity = commitOpen ? "1" : "0";
        if (seamBridgeRef.current) seamBridgeRef.current.style.opacity = commitOpen ? "1" : "0";
        if (filletTopRef.current) filletTopRef.current.style.opacity = commitOpen ? "1" : "0";
        if (filletBottomRef.current) filletBottomRef.current.style.opacity = commitOpen ? "1" : "0";
        const targetRotate = commitOpen ? "rotate(180deg)" : "rotate(0deg)";
        if (caramelChevronRef.current) caramelChevronRef.current.style.transform = targetRotate;
        if (porcelainChevronRef.current) porcelainChevronRef.current.style.transform = targetRotate;
      } else {
        if (asideEl) {
          asideEl.style.transform = commitOpen
            ? "translate3d(0px, 0, 0)"
            : `translate3d(-${openEdge + 16}px, 0, 0)`;
          asideEl.style.opacity = commitOpen ? "1" : "0";
          asideEl.style.pointerEvents = commitOpen ? "" : "none";
        }
        if (handleEl) {
          handleEl.style.transform = "";
        }
      }
      if (scrimEl) {
        scrimEl.style.opacity = "0";
      }

      setIsDragging(false);
      setIsSnapping(true);

      if (onDrawerDragEnd) {
        onDrawerDragEnd(commitOpen, openEdge);
      } else if (commitOpen !== initialOpen) {
        if (onDrawerOpenChange) {
          onDrawerOpenChange(commitOpen);
        } else if (commitOpen) {
          onDrawerToggle?.();
        } else {
          onDrawerClose?.();
        }
      }

      if (snapTimerRef.current !== null) {
        window.clearTimeout(snapTimerRef.current);
      }
      snapTimerRef.current = window.setTimeout(() => {
        clearInlineDragStyles();
        setIsSnapping(false);
        snapTimerRef.current = null;
      }, 410);
    },
    [
      clearInlineDragStyles,
      onDrawerClose,
      onDrawerDragEnd,
      onDrawerOpenChange,
      onDrawerToggle,
      useIntegratedCaramelHandle,
    ]
  );

  const handleEdgePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (!drawerMode || isMobile) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      event.stopPropagation();

      if (snapTimerRef.current !== null) {
        window.clearTimeout(snapTimerRef.current);
        snapTimerRef.current = null;
        clearInlineDragStyles();
        setIsSnapping(false);
      }

      const sidebarWidth = asideRef.current?.offsetWidth || 232;
      dragStateRef.current = {
        source: "handle",
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastTime: performance.now(),
        velocityX: 0,
        initialOpen: drawerOpen,
        sidebarWidth,
        active: false,
        currentProgress: drawerOpen ? 1 : 0,
      };
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic or unsupported pointer capture environments degrade safely.
      }
    },
    [clearInlineDragStyles, drawerMode, drawerOpen, isMobile]
  );

  const handleEdgePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const state = dragStateRef.current;
      if (!state || state.source !== "handle" || state.pointerId !== event.pointerId) return;
      event.stopPropagation();

      const dx = event.clientX - state.startX;
      const dy = event.clientY - state.startY;

      if (!state.active) {
        if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy) * 0.85) return;
        state.active = true;
        onDrawerDragStart?.();
        asideRef.current?.classList.add(styles.panelDragging);
        handleRef.current?.classList.add(styles.edgeHandleDragging);
        scrimRef.current?.classList.add(styles.dragScrimDragging);
        setIsDragging(true);
      }

      event.preventDefault();
      const now = performance.now();
      const dt = Math.max(1, now - state.lastTime);
      const instantVx = (event.clientX - state.lastX) / dt;
      state.velocityX = state.velocityX * 0.35 + instantVx * 0.65;
      state.lastX = event.clientX;
      state.lastTime = now;

      const openEdge = SIDEBAR_DRAG_PANEL_LEFT_GUTTER + state.sidebarWidth;
      const rawProgress = state.initialOpen ? 1 + dx / openEdge : dx / openEdge;
      const progress = applySidebarDragRubberBand(rawProgress);
      state.currentProgress = progress;

      applyDragVisualFrame(progress, state.initialOpen, state.sidebarWidth, state.velocityX);
    },
    [applyDragVisualFrame, onDrawerDragStart]
  );

  const handleEdgePointerEnd = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>, cancelled = false) => {
      const state = dragStateRef.current;
      if (!state || state.source !== "handle" || state.pointerId !== event.pointerId) return;
      event.stopPropagation();
      dragStateRef.current = null;
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore release errors when capture already ended.
      }

      if (!state.active) return;
      const commitOpen = cancelled
        ? state.initialOpen
        : resolveSidebarDragCommit(state.initialOpen, state.currentProgress, state.velocityX);
      finishSidebarDrag(commitOpen, state.sidebarWidth, state.initialOpen);
    },
    [finishSidebarDrag]
  );

  const handlePanelPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (!drawerMode || !drawerOpen || isMobile) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (handleRef.current?.contains(event.target as Node)) return;

      const sidebarWidth = asideRef.current?.offsetWidth || 232;
      dragStateRef.current = {
        source: "panel",
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastTime: performance.now(),
        velocityX: 0,
        initialOpen: true,
        sidebarWidth,
        active: false,
        currentProgress: 1,
      };
    },
    [drawerMode, drawerOpen, isMobile]
  );

  const handlePanelPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const state = dragStateRef.current;
      if (!state || state.source !== "panel" || state.pointerId !== event.pointerId) return;

      const dx = event.clientX - state.startX;
      const dy = event.clientY - state.startY;

      if (!state.active) {
        if (dx > -14 || Math.abs(dx) <= Math.abs(dy) * 1.4) return;
        state.active = true;
        onDrawerDragStart?.();
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Safe fallback if pointer capture is unavailable.
        }
        asideRef.current?.classList.add(styles.panelDragging);
        handleRef.current?.classList.add(styles.edgeHandleDragging);
        scrimRef.current?.classList.add(styles.dragScrimDragging);
        setIsDragging(true);
      }

      event.preventDefault();
      const now = performance.now();
      const dt = Math.max(1, now - state.lastTime);
      const instantVx = (event.clientX - state.lastX) / dt;
      state.velocityX = state.velocityX * 0.35 + instantVx * 0.65;
      state.lastX = event.clientX;
      state.lastTime = now;

      const openEdge = SIDEBAR_DRAG_PANEL_LEFT_GUTTER + state.sidebarWidth;
      const rawProgress = 1 + dx / openEdge;
      const progress = applySidebarDragRubberBand(rawProgress);
      state.currentProgress = progress;

      applyDragVisualFrame(progress, true, state.sidebarWidth, state.velocityX);
    },
    [applyDragVisualFrame, onDrawerDragStart]
  );

  const handlePanelPointerEnd = useCallback(
    (event: ReactPointerEvent<HTMLElement>, cancelled = false) => {
      const state = dragStateRef.current;
      if (!state || state.source !== "panel" || state.pointerId !== event.pointerId) return;
      dragStateRef.current = null;
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore release errors.
      }

      if (!state.active) return;
      const commitOpen = cancelled
        ? true
        : resolveSidebarDragCommit(true, state.currentProgress, state.velocityX);
      finishSidebarDrag(commitOpen, state.sidebarWidth, true);
    },
    [finishSidebarDrag]
  );

  // Safety net: if pointerup/cancel occurs outside captured target, Escape is pressed,
  // or the window loses focus, never leave the drawer stuck mid-drag with stale inline translate3d().
  useEffect(() => {
    if (!isDragging || typeof window === "undefined") return;
    const settleAbortedDrag = (cancelled: boolean) => {
      const state = dragStateRef.current;
      if (!state) return;
      dragStateRef.current = null;
      try {
        if (handleRef.current?.hasPointerCapture(state.pointerId)) {
          handleRef.current.releasePointerCapture(state.pointerId);
        }
        if (asideRef.current?.hasPointerCapture(state.pointerId)) {
          asideRef.current.releasePointerCapture(state.pointerId);
        }
      } catch {
        // Ignore release errors when capture already ended.
      }
      if (!state.active) {
        clearInlineDragStyles();
        setIsDragging(false);
        return;
      }
      const commitOpen = cancelled
        ? state.initialOpen
        : resolveSidebarDragCommit(state.initialOpen, state.currentProgress, state.velocityX);
      finishSidebarDrag(commitOpen, state.sidebarWidth, state.initialOpen, cancelled);
    };
    const onWindowPointerUp = () => settleAbortedDrag(false);
    const onWindowPointerCancel = () => settleAbortedDrag(true);
    const onWindowBlur = () => settleAbortedDrag(true);
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        settleAbortedDrag(true);
      }
    };
    window.addEventListener("pointerup", onWindowPointerUp, true);
    window.addEventListener("pointercancel", onWindowPointerCancel, true);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("keydown", onWindowKeyDown, true);
    return () => {
      window.removeEventListener("pointerup", onWindowPointerUp, true);
      window.removeEventListener("pointercancel", onWindowPointerCancel, true);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("keydown", onWindowKeyDown, true);
    };
  }, [isDragging, clearInlineDragStyles, finishSidebarDrag]);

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
      const currentLocale = pathname === "/en" || pathname.startsWith("/en/") ? "en" : "zh-CN";
      const normalizedPath = pathname === "/en" ? "/" : pathname.startsWith("/en/") ? pathname.slice(3) : pathname;
      if (normalizedPath === "/") {
        router.prefetch(localizeStorefrontHref("/products/all", currentLocale));
        router.prefetch(localizeStorefrontHref("/products/digital-accounts", currentLocale));
        router.prefetch(localizeStorefrontHref("/products/sim-cards", currentLocale));
        router.prefetch(localizeStorefrontHref("/products/ai-membership", currentLocale));
        router.prefetch(localizeStorefrontHref("/products/gift-cards", currentLocale));
      } else {
        router.prefetch(localizeStorefrontHref("/", currentLocale));
      }
      if (rows) void prefetchPublicProductCounts();
      prewarmStorefrontCategoryIcons();
      if (normalizedPath.startsWith("/products/sim-cards") || normalizedPath.startsWith("/products/all") || normalizedPath === "/") {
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

  const locale = pathname === "/en" || pathname.startsWith("/en/") ? "en" : "zh-CN";
  const normalizedPathname = pathname === "/en" ? "/" : pathname.startsWith("/en/") ? pathname.slice(3) : pathname;
  const isActive = (href: string) => {
    if (href === "/") return normalizedPathname === "/";
    if (href === "/account") return normalizedPathname === "/account" || (normalizedPathname.startsWith("/account/") && !normalizedPathname.startsWith("/account/orders"));
    return normalizedPathname.startsWith(href);
  };

  const renderLink = (item: (typeof menuItems)[number]) => {
    const Icon = item.icon;
    const active = isActive(item.href);
    const localizedHref = localizeStorefrontHref(item.href, locale);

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
          href={localizedHref}
          prefetch={true}
          data-sidebar-link={item.href}
          data-sidebar-active={active ? "true" : undefined}
          aria-current={active ? "page" : undefined}
          onMouseEnter={() => {
            const now = Date.now();
            if (now - (prefetchedPublicHrefs.get(localizedHref) ?? 0) >= PUBLIC_PREFETCH_TTL_MS) {
              prefetchedPublicHrefs.set(localizedHref, now);
              router.prefetch(localizedHref);
            }
            if (rows && isCatalogCategoryHref(item.href)) void prefetchDefaultPublicProductPage(item.href, rows, true);
            if (item.href === "/products/sim-cards" || item.href === "/products/all") prewarmSimCarrierIcons();
            if (item.href === "/api-otp") void prefetchApiOtpCatalog(false);
          }}
          onFocus={() => {
            const now = Date.now();
            if (now - (prefetchedPublicHrefs.get(localizedHref) ?? 0) >= PUBLIC_PREFETCH_TTL_MS) {
              prefetchedPublicHrefs.set(localizedHref, now);
              router.prefetch(localizedHref);
            }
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
                localizedHref,
                () => router.push(localizedHref),
                () => {
                  router.prefetch(localizedHref);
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
              router.prefetch(localizedHref);
              void Promise.race([
                prefetchApiOtpCatalog(false),
                new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 150)),
              ]).then(() => {
                if (navTokenRef.current !== navToken) return;
                if (isCatalogStyleTransitionPath(pathname)) {
                  router.push(localizedHref);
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
                  localizedHref,
                  () => router.push(localizedHref),
                  () => router.prefetch(localizedHref)
                );
                if (!handled) {
                  router.push(localizedHref);
                }
              });
              return;
            }

            if (rows && isCatalogCategoryHref(item.href)) {
              const alreadyWarm = Boolean(peekDefaultPublicProductPage(item.href, rows));
              if (!alreadyWarm) {
                event.preventDefault();
                setClickedHref(item.href);
                router.prefetch(localizedHref);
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
                  const handled = startCatalogRouteExit(syntheticEvent, pathname, localizedHref, () => router.push(localizedHref));
                  if (!handled) {
                    router.push(localizedHref);
                  }
                });
                return;
              }
            }

            setClickedHref(item.href);
            const handledCatalog = startCatalogRouteExit(event, pathname, localizedHref, () => router.push(localizedHref));
            if (!handledCatalog) {
              if (
                (item.href === "/api-otp" || item.href === "/temp-phone" || pathname === "/api-otp" || pathname === "/temp-phone" || pathname === "/en/api-otp" || pathname === "/en/temp-phone") &&
                isCatalogStyleTransitionPath(pathname) &&
                isCatalogStyleTransitionPath(localizedHref)
              ) {
                event.preventDefault();
                router.push(localizedHref);
                return;
              }
              startStorefrontPageExit(
                event,
                pathname,
                localizedHref,
                () => router.push(localizedHref),
                () => router.prefetch(localizedHref)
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
  const shouldShowHomeNudge = drawerMode && !drawerOpen && !isMobile && !isDragging && !isSnapping;

  const edgeHandleElement = drawerMode && !isMobile ? (
    <button
      ref={handleRef}
      type="button"
      data-testid="home-sidebar-edge-toggle"
      data-handle-variant={edgeHandleVariant}
      data-handle-integrated={useIntegratedCaramelHandle ? "true" : "false"}
      data-home-nudge={shouldShowHomeNudge ? "true" : "false"}
      data-dragging={isDragging ? "true" : "false"}
      onPointerDown={handleEdgePointerDown}
      onPointerMove={handleEdgePointerMove}
      onPointerUp={(event) => handleEdgePointerEnd(event, false)}
      onPointerCancel={(event) => handleEdgePointerEnd(event, true)}
      onLostPointerCapture={(event) => handleEdgePointerEnd(event, true)}
      onDragStart={(event) => event.preventDefault()}
      onClick={(event) => {
        event.stopPropagation();
        if (suppressNextClickRef.current) {
          suppressNextClickRef.current = false;
          return;
        }
        if (onDrawerToggle) onDrawerToggle();
        else onDrawerClose?.();
      }}
      aria-expanded={drawerOpen}
      aria-label={drawerOpen ? "点击或向左拖回收起侧边导航栏" : "点击或向右拖出展开侧边导航栏"}
      title={drawerOpen ? "点击或向左拖回收起导航栏" : "点击或向右拖出展开导航栏"}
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
        isDragging && styles.edgeHandleDragging,
        isSnapping && styles.edgeHandleSnapping,
        shouldShowHomeNudge && styles.edgeHandleHomeNudge,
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
          <path d="M0 10 C8 10 12 15 12 22 L12 90 C12 97 8 102 0 102 Z" fill="url(#brassBackPlate)" />
          <circle cx="6" cy="22" r="2.2" fill="#FFF7EE" opacity="0.85" />
          <circle cx="6" cy="90" r="2.2" fill="#FFF7EE" opacity="0.85" />
          <path
            d="M10 26 C28 26 36 38 36 56 C36 74 28 86 10 86 L10 75 C21 75 26 67 26 56 C26 45 21 37 10 37 Z"
            fill="url(#brassMetalFace)"
            stroke="#FFF7EE"
            strokeWidth="1.2"
            strokeOpacity="0.72"
          />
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
          {/* 无缝溶缝桥与上下内凹圆弧：展开时消除侧栏右边框竖线，与侧边栏物理/视觉融成一整块暖瓷 */}
          <span
            ref={seamBridgeRef}
            aria-hidden="true"
            data-testid="sidebar-handle-seam-bridge"
            className={styles.edgeHandleSeamBridge}
          />
          <svg
            ref={filletTopRef}
            aria-hidden="true"
            viewBox="0 0 15 15"
            className={cn(styles.edgeHandleFillet, styles.edgeHandleFilletTop)}
          >
            <path d="M 0 0 L 0 15 L 15 15 L 15 14.5 A 14 14 0 0 1 0.5 0 Z" fill="#fdf8f2" />
            <path d="M 0.5 0 A 14 14 0 0 0 14.5 14" fill="none" stroke="#ead8c8" strokeWidth="1" />
          </svg>
          <svg
            ref={filletBottomRef}
            aria-hidden="true"
            viewBox="0 0 15 15"
            className={cn(styles.edgeHandleFillet, styles.edgeHandleFilletBottom)}
          >
            <path d="M 0 15 L 0 0 L 15 0 L 15 0.5 A 14 14 0 0 0 0.5 15 Z" fill="#fcf6ef" />
            <path d="M 0.5 15 A 14 14 0 0 1 14.5 1" fill="none" stroke="#ead8c8" strokeWidth="1" />
          </svg>
          {/* 焦糖釉面表层：随拖出进度平滑溶退至 0，露出底层与侧栏同源的暖瓷一体件 */}
          <span ref={glazeRef} aria-hidden="true" className={styles.edgeHandleCaramelGlaze} />
          {/* 收起态焦糖文字层 */}
          <span
            ref={caramelContentRef}
            aria-hidden={drawerOpen}
            className={cn(styles.edgeHandleContentLayer, styles.edgeHandleLayerCaramel)}
          >
            <span className="relative h-1.5 w-1.5 rounded-full bg-[#FFF3E6] shadow-[0_0_0_3px_rgba(255,243,230,0.22)]">
              {shouldShowHomeNudge ? (
                <span aria-hidden="true" className={styles.edgeHandleDotHalo} />
              ) : null}
            </span>
            <ChevronsRight
              ref={caramelChevronRef}
              className={cn(
                "h-4 w-4 shrink-0 transition-transform duration-300 ease-apple",
                isDragging && "!transition-none",
                drawerOpen ? "rotate-180" : "group-hover:translate-x-0.5",
                shouldShowHomeNudge && styles.edgeHandleChevronNudge
              )}
            />
            <span className="text-[11px] font-extrabold leading-none tracking-[0.16em] [writing-mode:vertical-rl]">
              分类
            </span>
          </span>
          {/* 展开态暖瓷一体文字层 */}
          <span
            ref={porcelainContentRef}
            aria-hidden={!drawerOpen}
            className={cn(styles.edgeHandleContentLayer, styles.edgeHandleLayerPorcelain)}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#D96325]/70" />
            <ChevronsRight
              ref={porcelainChevronRef}
              className={cn(
                "h-4 w-4 shrink-0 transition-transform duration-300 ease-apple",
                isDragging && "!transition-none",
                drawerOpen ? "rotate-180 group-hover:-translate-x-0.5" : ""
              )}
            />
            <span className="text-[11px] font-extrabold leading-none tracking-[0.16em] [writing-mode:vertical-rl]">
              收起
            </span>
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
              "h-5 w-5 shrink-0 transition-transform duration-300 ease-apple-out",
              drawerOpen && "rotate-180"
            )}
          />
          <span className="pointer-events-none absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-[#8A5E3A]/15 bg-white/95 px-2 py-0.5 text-[10px] font-extrabold text-[#241B15] shadow-sm">
            {drawerOpen ? "收起" : "分类"}
          </span>
        </>
      )}
      <span
        className={cn(
          "pointer-events-none absolute left-full ml-3 whitespace-nowrap rounded-full border border-[#241B15]/10 bg-[#1B1511] px-2.5 py-1 text-[11px] font-semibold tracking-wide text-[#FAF6EF] opacity-0 shadow-md transition-opacity duration-200 group-hover:opacity-100",
          isDragging && "!opacity-0"
        )}
      >
        {drawerOpen ? "点击或向左拖回导航栏" : "点击或向右拖出导航栏"}
      </span>
    </button>
  ) : null;

  return localizeShellReactNodeForEn(__jlIsEn, ((
    <>
      {drawerMode && !isMobile ? (
        <div
          ref={scrimRef}
          aria-hidden="true"
          data-testid="home-sidebar-drag-scrim"
          className={cn(styles.dragScrim, isDragging && styles.dragScrimDragging)}
        />
      ) : null}
      {!useIntegratedCaramelHandle ? edgeHandleElement : null}
      <aside
        ref={asideRef}
        data-testid="public-desktop-sidebar"
        data-sidebar-drawer-mode={drawerMode ? "true" : "false"}
        data-sidebar-open={isHidden ? "false" : "true"}
        data-sidebar-dragging={isDragging ? "true" : "false"}
        aria-hidden={!useIntegratedCaramelHandle && isHidden && !isDragging ? true : undefined}
        onPointerDown={handlePanelPointerDown}
        onPointerMove={handlePanelPointerMove}
        onPointerUp={(event) => handlePanelPointerEnd(event, false)}
        onPointerCancel={(event) => handlePanelPointerEnd(event, true)}
        onLostPointerCapture={(event) => handlePanelPointerEnd(event, true)}
        onDragStart={(event) => {
          if (drawerMode && drawerOpen && !isMobile) event.preventDefault();
        }}
        onClickCapture={(event) => {
          if (suppressNextClickRef.current) {
            suppressNextClickRef.current = false;
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        className={cn(
          styles.panel,
          "fixed z-40 hidden w-[var(--storefront-sidebar-width)] flex-col",
          mobileNavigationUntilLg ? "lg:flex" : "md:flex",
          isMobile && "!hidden",
          useIntegratedCaramelHandle && styles.panelIntegratedDrawer,
          isHidden && styles.panelHidden,
          isDragging && styles.panelDragging,
          isSnapping && styles.panelSnapping,
          drawerMode && drawerOpen && styles.panelOverlayOpen,
          !drawerMode && revealOnMount && styles.panelReveal,
        )}
      >
        <div
          ref={brandCardRef}
          aria-hidden={useIntegratedCaramelHandle && isHidden && !isDragging ? true : undefined}
          className={cn(styles.brandCard, "relative")}
        >
          <JianlianBrandLockup iconSize={39} fontSize={27} animated className="!gap-2.5 !px-1.5 !py-0" />
        </div>

        <div className={styles.navCardShell}>
          <div
            ref={navCardRef}
            aria-hidden={useIntegratedCaramelHandle && isHidden && !isDragging ? true : undefined}
            className={styles.navCard}
          >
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
          {useIntegratedCaramelHandle ? edgeHandleElement : null}
        </div>
      </aside>
    </>
  )));
}
