type PlainNavClickEvent = {
  button: number;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  preventDefault: () => void;
};

/**
 * 内页「轻幕侧滑定格（Crisp Deck Glide）」：
 * - 退场极速 70ms 柔压微撤（绝不透明闪白），同时并发 prefetch 抢跑加载目标页；
 * - 入场统一从右侧 12px 轻柔水平浮入落位，与左侧导航「点左出右」的空间直觉一致。
 */
export const STOREFRONT_PAGE_EXIT_DURATION_MS = 70;
/**
 * 首页 ↔ 内页双向无残影轻盈切换（纯 GPU 透明度淡出，零 5500px 整页 transform 劫持与残影停滞）：
 * - 正常设备 135ms、低配设备（data-perf-tier="lite"）95ms 完整淡出至 opacity: 0；
 * - 淡出完成后先锁死 visibility: hidden 并等待 1 帧把纯净暖瓷底刷到屏幕，再触发 router.push，
 *   彻底隔离重型首页卸载 / 目标页挂载的主线程尖峰，杜绝半透明残影卡顿。
 */
export const HOME_PAGE_EXIT_DURATION_MS = 135;
export const HOME_PAGE_EXIT_LITE_DURATION_MS = 95;

export type StorefrontPageDirection = "down" | "up";
export type StorefrontTransitionContext = "page" | "from-home" | "to-home";

const ANIMATED_PAGE_PREFIXES = [
  "/products",
  "/api-otp",
  "/api-docs",
  "/temp-phone",
  "/tutorials",
  "/faq",
  "/tickets",
  "/tools",
  "/promotion",
  "/account/orders",
  "/account",
  "/payment",
  "/order-success",
  "/terms",
  "/privacy",
] as const;

export function isHomeStorefrontPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const clean = pathname.split("?")[0];
  return clean === "/" || clean === "/en";
}

export function isAnimatedStorefrontPagePath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const clean = pathname.split("?")[0];
  if (isHomeStorefrontPath(clean)) return false;
  return ANIMATED_PAGE_PREFIXES.some((prefix) => clean === prefix || clean.startsWith(`${prefix}/`));
}

/**
 * 归类主模块标识：
 * - `/account/orders`（订单查询）与 `/account`（个人中心）分属两个一级导航，互相切换时触发完整进退场动画；
 * - 不同一级商品分类（`/products/digital-accounts`、`/products/ai-membership` 等）各属独立模块；
 * - 个人中心内部子页（账号资料 / 安全 / 隐私 / API）切换保留自身局部过渡，不重刷整个外框。
 */
export function getStorefrontPageTransitionGroup(pathname: string | null | undefined): string {
  const clean = (pathname ?? "").split("?")[0];
  if (isHomeStorefrontPath(clean)) return "home";
  if (clean === "/products/all" || clean.startsWith("/products/all/")) return "products-all";
  if (clean.startsWith("/products/sim-cards")) return "products-sim";
  if (clean.startsWith("/products/digital-accounts")) return "products-digital";
  if (clean.startsWith("/products/ai-membership")) return "products-ai";
  if (clean.startsWith("/products/gift-cards")) return "products-gift";
  if (clean === "/products/account-recharge" || clean.startsWith("/products/account-recharge/")) return "account-recharge";
  if (clean.startsWith("/products/category/")) return clean;
  if (clean === "/api-otp" || clean.startsWith("/api-otp/")) return "api-otp";
  if (clean === "/api-docs" || clean.startsWith("/api-docs/")) return "api-docs";
  if (clean === "/temp-phone" || clean.startsWith("/temp-phone/")) return "temp-phone";
  if (clean === "/tutorials" || clean.startsWith("/tutorials/")) return "tutorials";
  if (clean === "/faq" || clean.startsWith("/faq/")) return "faq";
  if (clean === "/tickets" || clean.startsWith("/tickets/")) return "tickets";
  if (clean === "/tools" || clean.startsWith("/tools/")) return "tools";
  if (clean === "/promotion" || clean.startsWith("/promotion/")) return "promotion";
  if (clean === "/account/orders" || clean.startsWith("/account/orders/")) return "orders";
  if (clean === "/account" || clean.startsWith("/account/")) return "account";
  if (clean === "/payment" || clean.startsWith("/payment/")) return "payment";
  if (clean === "/order-success" || clean.startsWith("/order-success/")) return "order-success";
  return clean || "other";
}

function getStorefrontSidebarRank(pathname: string | null | undefined): number {
  const clean = (pathname ?? "").split("?")[0];
  if (isHomeStorefrontPath(clean)) return 0;
  if (clean === "/products/all" || clean.startsWith("/products/all/")) return 1;
  if (clean.startsWith("/products/sim-cards")) return 2;
  if (clean.startsWith("/products/digital-accounts")) return 3;
  if (clean.startsWith("/products/ai-membership")) return 4;
  if (clean.startsWith("/products/gift-cards")) return 5;
  if (clean === "/api-otp" || clean.startsWith("/api-otp/")) return 6;
  if (clean === "/temp-phone" || clean.startsWith("/temp-phone/")) return 7;
  if (clean === "/api-docs" || clean.startsWith("/api-docs/")) return 8;
  if (clean === "/tutorials" || clean.startsWith("/tutorials/")) return 10;
  if (clean === "/faq" || clean.startsWith("/faq/")) return 11;
  if (clean === "/tickets" || clean.startsWith("/tickets/")) return 12;
  if (clean === "/tools" || clean.startsWith("/tools/")) return 12;
  if (clean === "/products/account-recharge" || clean.startsWith("/products/account-recharge/")) return 20;
  if (clean === "/promotion" || clean.startsWith("/promotion/")) return 21;
  if (clean === "/account/orders" || clean.startsWith("/account/orders/")) return 22;
  if (clean === "/account" || clean.startsWith("/account/")) return 23;
  return 15;
}

let exitNavigateTimer: ReturnType<typeof setTimeout> | null = null;
let exitCommitTimer: ReturnType<typeof setTimeout> | null = null;
let exitSafetyResetTimer: ReturnType<typeof setTimeout> | null = null;
let cancelStartFrame: (() => void) | null = null;
let cancelCommitFrame: (() => void) | null = null;
let cancelReleaseFrame: (() => void) | null = null;
let lastTransitionDirection: StorefrontPageDirection = "down";
let lastTransitionContext: StorefrontTransitionContext = "page";

function scheduleAnimationFrame(callback: () => void): () => void {
  if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
    const rafId = window.requestAnimationFrame(() => callback());
    return () => window.cancelAnimationFrame(rafId);
  }
  const timer = setTimeout(callback, 0);
  return () => clearTimeout(timer);
}

function cancelPendingTimers() {
  if (cancelStartFrame) {
    cancelStartFrame();
    cancelStartFrame = null;
  }
  if (cancelCommitFrame) {
    cancelCommitFrame();
    cancelCommitFrame = null;
  }
  if (cancelReleaseFrame) {
    cancelReleaseFrame();
    cancelReleaseFrame = null;
  }
  if (exitNavigateTimer) {
    clearTimeout(exitNavigateTimer);
    exitNavigateTimer = null;
  }
  if (exitCommitTimer) {
    clearTimeout(exitCommitTimer);
    exitCommitTimer = null;
  }
  if (exitSafetyResetTimer) {
    clearTimeout(exitSafetyResetTimer);
    exitSafetyResetTimer = null;
  }
}

export function getLastStorefrontPageDirection(): StorefrontPageDirection {
  return lastTransitionDirection;
}

export function getLastStorefrontTransitionContext(): StorefrontTransitionContext {
  return lastTransitionContext;
}

function clearStageExitAttributes() {
  if (typeof document === "undefined") return;
  const stage = document.querySelector<HTMLElement>('[data-storefront-page-stage="true"]');
  const sidebar = document.querySelector<HTMLElement>('[data-testid="public-desktop-sidebar"]');
  if (stage) {
    stage.removeAttribute("data-page-exiting");
    stage.removeAttribute("data-page-direction");
    stage.removeAttribute("data-home-exiting");
    stage.removeAttribute("data-home-exited");
    stage.removeAttribute("data-returning-home");
  }
  if (sidebar) {
    sidebar.removeAttribute("data-sidebar-leaving");
  }
}

function clearDocumentNavigationFlags() {
  if (typeof document === "undefined") return;
  delete document.documentElement.dataset.storefrontNavigating;
  delete document.documentElement.dataset.homeLeaving;
  delete document.documentElement.dataset.homeSidebarClosed;
}

function markStageExited() {
  if (typeof document === "undefined") return;
  const stage = document.querySelector<HTMLElement>('[data-storefront-page-stage="true"]');
  if (stage) {
    stage.setAttribute("data-home-exited", "true");
  }
}

function setStageExiting(
  exiting: boolean,
  direction?: StorefrontPageDirection,
  mode: "page" | "home" | "returning-home" = "page"
) {
  if (typeof document === "undefined") return;
  const stage = document.querySelector<HTMLElement>('[data-storefront-page-stage="true"]');
  const sidebar = document.querySelector<HTMLElement>('[data-testid="public-desktop-sidebar"]');

  if (exiting) {
    document.documentElement.dataset.storefrontNavigating = "true";
    if (mode === "home") {
      document.documentElement.dataset.homeLeaving = "true";
      const topbar = document.querySelector<HTMLElement>("[data-storefront-topbar]");
      if (topbar && topbar.dataset.sidebarPushed !== "true") {
        document.documentElement.dataset.homeSidebarClosed = "true";
      } else {
        delete document.documentElement.dataset.homeSidebarClosed;
      }
    } else {
      delete document.documentElement.dataset.homeLeaving;
      delete document.documentElement.dataset.homeSidebarClosed;
    }

    if (stage) {
      stage.removeAttribute("data-page-exiting");
      stage.removeAttribute("data-page-direction");
      stage.removeAttribute("data-home-exiting");
      stage.removeAttribute("data-home-exited");
      stage.removeAttribute("data-returning-home");

      if (mode === "home") {
        stage.setAttribute("data-home-exiting", "true");
      } else if (mode === "returning-home") {
        stage.setAttribute("data-returning-home", "true");
      } else {
        stage.setAttribute("data-page-exiting", "true");
        stage.setAttribute("data-page-direction", direction ?? lastTransitionDirection);
      }
    }
    if (sidebar) {
      if (mode === "returning-home") {
        sidebar.setAttribute("data-sidebar-leaving", "true");
      } else {
        sidebar.removeAttribute("data-sidebar-leaving");
      }
    }
  } else {
    clearDocumentNavigationFlags();
    clearStageExitAttributes();
  }
}

export function clearStorefrontPageExit() {
  cancelPendingTimers();
  clearStageExitAttributes();
  if (typeof document === "undefined") return;
  if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
    cancelReleaseFrame = scheduleAnimationFrame(() => {
      cancelReleaseFrame = null;
      clearDocumentNavigationFlags();
    });
  } else {
    clearDocumentNavigationFlags();
  }
}

export function startStorefrontPageExit(
  event: PlainNavClickEvent,
  currentPath: string,
  targetHref: string,
  navigate: () => void,
  prefetch?: () => void
): boolean {
  if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  const targetPath = targetHref.split(/[?#]/)[0];
  const currentGroup = getStorefrontPageTransitionGroup(currentPath);
  const targetGroup = getStorefrontPageTransitionGroup(targetPath);

  // 同页面或同一导航模块内不做退场延迟
  if (currentPath === targetPath || currentGroup === targetGroup) return false;

  const leavingHome = isHomeStorefrontPath(currentPath);
  const enteringHome = isHomeStorefrontPath(targetPath);
  const animatedPage = isAnimatedStorefrontPagePath(currentPath) || isAnimatedStorefrontPagePath(targetPath);
  if (!leavingHome && !enteringHome && !animatedPage) {
    return false;
  }

  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return false;
  }

  event.preventDefault();
  cancelPendingTimers();

  const currentRank = getStorefrontSidebarRank(currentPath);
  const targetRank = getStorefrontSidebarRank(targetPath);
  const direction: StorefrontPageDirection = targetRank >= currentRank ? "down" : "up";
  lastTransitionDirection = direction;
  lastTransitionContext = leavingHome ? "from-home" : enteringHome ? "to-home" : "page";

  // 在退场缓冲期间提前抢跑预加载目标页面资源
  try {
    prefetch?.();
  } catch {
    // ignore prefetch failures
  }

  const isLitePerf =
    typeof document !== "undefined" &&
    document.documentElement.dataset.perfTier === "lite";
  const exitDuration = leavingHome
    ? isLitePerf
      ? HOME_PAGE_EXIT_LITE_DURATION_MS
      : HOME_PAGE_EXIT_DURATION_MS
    : STOREFRONT_PAGE_EXIT_DURATION_MS;
  const exitMode = leavingHome ? "home" : enteringHome ? "returning-home" : "page";
  setStageExiting(true, direction, exitMode);

  if (leavingHome || enteringHome) {
    // 1. 等 1 帧让合成器提交退场起点，防止低配机点击首帧掉帧直接把退场吃空变成“立马硬切”
    // 2. 退场淡至 opacity: 0 后立即置 data-home-exited="true"（visibility: hidden 彻底清屏）
    // 3. 再刷 1 帧把纯净暖瓷背景呈现到屏幕，然后发起 router.push，把旧首页卸载与新页挂载尖峰与视觉完全隔离
    cancelStartFrame = scheduleAnimationFrame(() => {
      cancelStartFrame = null;
      exitNavigateTimer = setTimeout(() => {
        exitNavigateTimer = null;
        markStageExited();
        cancelCommitFrame = scheduleAnimationFrame(() => {
          cancelCommitFrame = null;
          exitCommitTimer = setTimeout(() => {
            exitCommitTimer = null;
            navigate();
          }, 0);
        });
      }, exitDuration);
    });
  } else {
    exitNavigateTimer = setTimeout(() => {
      exitNavigateTimer = null;
      navigate();
    }, exitDuration);
  }

  // 兜底清除，防止偶发网络取消导致内容区停留在透明状态
  exitSafetyResetTimer = setTimeout(() => {
    exitSafetyResetTimer = null;
    setStageExiting(false);
  }, leavingHome ? 2000 : 2400);

  return true;
}
