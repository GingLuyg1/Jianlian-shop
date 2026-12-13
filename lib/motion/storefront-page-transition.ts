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
 * - 退场缓冲 220ms（轻柔顺滑收尾，减少切换等待感），同时并发 prefetch 抢跑加载目标页面；
 * - 入场 460ms cubic-bezier(0.19, 1, 0.22, 1)，根据侧边栏菜单上下顺序智能决定上滑/下滑方向。
 */
export const STOREFRONT_PAGE_EXIT_DURATION_MS = 180;
/**
 * 首页专属 C2 · 经典轻浮淡入（细腻丝滑版）：
 * - 离开首页 160ms 轻柔上推 8px + 0.996 微缩淡出，同时并发 prefetch 抢跑目标页；
 * - 进入首页 400ms cubic-bezier(0.16, 1, 0.3, 1) 从容柔滑落位。
 */
export const HOME_PAGE_EXIT_DURATION_MS = 160;

export type StorefrontPageDirection = "down" | "up";

const ANIMATED_PAGE_PREFIXES = [
  "/products/all",
  "/api-otp",
  "/temp-phone",
  "/tutorials",
  "/faq",
  "/tools",
  "/products/account-recharge",
  "/promotion",
  "/account/orders",
  "/account",
] as const;

export function isHomeStorefrontPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return pathname.split("?")[0] === "/";
}

export function isAnimatedStorefrontPagePath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const clean = pathname.split("?")[0];
  return ANIMATED_PAGE_PREFIXES.some((prefix) => clean === prefix || clean.startsWith(`${prefix}/`));
}

/**
 * 归类主模块标识：
 * - `/account/orders`（订单查询）与 `/account`（个人中心）分属两个一级导航，互相切换时触发完整进退场动画；
 * - 个人中心内部子页（账号资料 / 安全 / 隐私 / API）切换保留自身局部过渡，不重刷整个外框。
 */
export function getStorefrontPageTransitionGroup(pathname: string | null | undefined): string {
  const clean = (pathname ?? "").split("?")[0];
  if (clean === "/products/all" || clean.startsWith("/products/all/")) return "products-all";
  if (clean === "/api-otp" || clean.startsWith("/api-otp/")) return "api-otp";
  if (clean === "/temp-phone" || clean.startsWith("/temp-phone/")) return "temp-phone";
  if (clean === "/tutorials" || clean.startsWith("/tutorials/")) return "tutorials";
  if (clean === "/faq" || clean.startsWith("/faq/")) return "faq";
  if (clean === "/tools" || clean.startsWith("/tools/")) return "tools";
  if (clean === "/products/account-recharge" || clean.startsWith("/products/account-recharge/")) return "account-recharge";
  if (clean === "/promotion" || clean.startsWith("/promotion/")) return "promotion";
  if (clean === "/account/orders" || clean.startsWith("/account/orders/")) return "orders";
  if (clean === "/account" || clean.startsWith("/account/")) return "account";
  return clean || "other";
}

function getStorefrontSidebarRank(pathname: string | null | undefined): number {
  const clean = (pathname ?? "").split("?")[0];
  if (clean === "/") return 0;
  if (clean === "/products/all" || clean.startsWith("/products/all/")) return 1;
  if (clean.startsWith("/products/sim-cards")) return 2;
  if (clean.startsWith("/products/digital-accounts")) return 3;
  if (clean.startsWith("/products/ai-membership")) return 4;
  if (clean.startsWith("/products/gift-cards")) return 5;
  if (clean === "/api-otp" || clean.startsWith("/api-otp/")) return 6;
  if (clean === "/temp-phone" || clean.startsWith("/temp-phone/")) return 7;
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

export function getLastStorefrontPageDirection(): StorefrontPageDirection {
  return lastTransitionDirection;
}

function setStageExiting(
  exiting: boolean,
  direction?: StorefrontPageDirection,
  mode: "page" | "home" = "page"
) {
  if (typeof document === "undefined") return;
  const stage = document.querySelector<HTMLElement>('[data-storefront-page-stage="true"]');
  if (!stage) return;
  if (exiting) {
    if (mode === "home") {
      stage.removeAttribute("data-page-exiting");
      stage.removeAttribute("data-page-direction");
      stage.setAttribute("data-home-exiting", "true");
    } else {
      stage.removeAttribute("data-home-exiting");
      stage.setAttribute("data-page-exiting", "true");
      stage.setAttribute("data-page-direction", direction ?? lastTransitionDirection);
    }
  } else {
    stage.removeAttribute("data-page-exiting");
    stage.removeAttribute("data-page-direction");
    stage.removeAttribute("data-home-exiting");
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
  const targetPath = targetHref.split("?")[0];
  const currentGroup = getStorefrontPageTransitionGroup(currentPath);
  const targetGroup = getStorefrontPageTransitionGroup(targetPath);

  // 同页面或同一导航模块内不做退场延迟
  if (currentPath === targetPath || currentGroup === targetGroup) return false;

  // 离开首页 `/` 走 C2 经典轻浮淡出（170ms）；帮助中心/我的页面走方案 D 方向感联动滑移（400ms）
  const leavingHome = isHomeStorefrontPath(currentPath);
  const animatedPage = isAnimatedStorefrontPagePath(currentPath) || isAnimatedStorefrontPagePath(targetPath);
  if (!leavingHome && !animatedPage) {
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

  // 在退场缓冲期间提前抢跑预加载目标页面资源
  try {
    prefetch?.();
  } catch {
    // ignore prefetch failures
  }

  const exitDuration = leavingHome ? HOME_PAGE_EXIT_DURATION_MS : STOREFRONT_PAGE_EXIT_DURATION_MS;
  setStageExiting(true, direction, leavingHome ? "home" : "page");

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
