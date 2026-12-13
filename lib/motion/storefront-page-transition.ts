type PlainNavClickEvent = {
  button: number;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  preventDefault: () => void;
};

/**
 * 方案 D · 方向感联动滑移（Directional Slide，细腻轻量版）：
 * - 退场缓冲 180ms（轻柔顺滑收尾，减少切换等待感），同时并发 prefetch 抢跑加载目标页面；
 * - 入场根据菜单上下顺序或“首页 ↔ 内页”双向关系自动选用专属缓动曲线。
 */
export const STOREFRONT_PAGE_EXIT_DURATION_MS = 180;
/**
 * 首页专属 C2 · 经典轻浮淡入 / 淡出（细腻丝滑版）：
 * - 离开首页 160ms 轻柔微缩上浮淡出，同时并发 prefetch 抢跑目标页；
 * - 离开其他页面返回首页时，当前内容轻柔下沉淡出 + 左侧边栏同步优雅向左滑出收拢。
 */
export const HOME_PAGE_EXIT_DURATION_MS = 160;

export type StorefrontPageDirection = "down" | "up";
export type StorefrontTransitionContext = "page" | "from-home" | "to-home";

const ANIMATED_PAGE_PREFIXES = [
  "/products",
  "/api-otp",
  "/api-docs",
  "/temp-phone",
  "/tutorials",
  "/faq",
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
  if (clean === "/tools" || clean.startsWith("/tools/")) return 12;
  if (clean === "/products/account-recharge" || clean.startsWith("/products/account-recharge/")) return 20;
  if (clean === "/promotion" || clean.startsWith("/promotion/")) return 21;
  if (clean === "/account/orders" || clean.startsWith("/account/orders/")) return 22;
  if (clean === "/account" || clean.startsWith("/account/")) return 23;
  return 15;
}

let exitNavigateTimer: ReturnType<typeof setTimeout> | null = null;
let exitSafetyResetTimer: ReturnType<typeof setTimeout> | null = null;
let lastTransitionDirection: StorefrontPageDirection = "down";
let lastTransitionContext: StorefrontTransitionContext = "page";

export function getLastStorefrontPageDirection(): StorefrontPageDirection {
  return lastTransitionDirection;
}

export function getLastStorefrontTransitionContext(): StorefrontTransitionContext {
  return lastTransitionContext;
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
    if (stage) {
      stage.removeAttribute("data-page-exiting");
      stage.removeAttribute("data-page-direction");
      stage.removeAttribute("data-home-exiting");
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
    if (stage) {
      stage.removeAttribute("data-page-exiting");
      stage.removeAttribute("data-page-direction");
      stage.removeAttribute("data-home-exiting");
      stage.removeAttribute("data-returning-home");
    }
    if (sidebar) {
      sidebar.removeAttribute("data-sidebar-leaving");
    }
  }
}

export function clearStorefrontPageExit() {
  if (exitNavigateTimer) {
    clearTimeout(exitNavigateTimer);
    exitNavigateTimer = null;
  }
  if (exitSafetyResetTimer) {
    clearTimeout(exitSafetyResetTimer);
    exitSafetyResetTimer = null;
  }
  setStageExiting(false);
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
  if (exitNavigateTimer) clearTimeout(exitNavigateTimer);
  if (exitSafetyResetTimer) clearTimeout(exitSafetyResetTimer);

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

  const exitDuration = leavingHome ? HOME_PAGE_EXIT_DURATION_MS : STOREFRONT_PAGE_EXIT_DURATION_MS;
  const exitMode = leavingHome ? "home" : enteringHome ? "returning-home" : "page";
  setStageExiting(true, direction, exitMode);

  exitNavigateTimer = setTimeout(() => {
    exitNavigateTimer = null;
    navigate();
  }, exitDuration);

  // 兜底清除，防止偶发网络取消导致内容区停留在透明状态
  exitSafetyResetTimer = setTimeout(() => {
    exitSafetyResetTimer = null;
    setStageExiting(false);
  }, leavingHome ? 1800 : 2400);

  return true;
}
