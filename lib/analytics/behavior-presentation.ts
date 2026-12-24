export type BehaviorEventKind =
  | "page"
  | "show"
  | "click"
  | "detail"
  | "sku"
  | "buy"
  | "order"
  | "paid"
  | "search"
  | "empty"
  | "failed"
  | "payment_error"
  | string;

export const BEHAVIOR_EVENT_LABELS: Record<string, string> = {
  show: "商品曝光",
  click: "点击商品",
  detail: "查看详情",
  sku: "选择规格",
  buy: "点击购买",
  order: "创建订单",
  paid: "支付成功",
  search: "站内搜索（有结果）",
  empty: "站内搜索（无结果）",
  failed: "订单支付失败",
  payment_error: "支付发起失败",
};

const EXACT_PATH_LABELS: Record<string, string> = {
  "/": "网站首页",
  "/products/all": "全部商品列表",
  "/products/account-recharge": "账号充值频道",
  "/products/ai-membership": "AI 会员充值频道",
  "/products/digital-accounts": "数字/社媒账号频道",
  "/products/gift-cards": "礼品卡频道",
  "/products/sim-cards": "国际 SIM 卡频道",
  "/products/sms-code": "短信接码频道",
  "/products/:id": "商品详情页",
  "/products/category/:slug": "商品分类页",
  "/checkout": "订单结算页",
  "/payment": "收银台支付页",
  "/order-success": "支付成功页",
  "/order-query": "订单查询页",
  "/order-tracking": "订单履约追踪页",
  "/orders": "我的订单页",
  "/my-orders": "我的订单页",
  "/account": "个人中心",
  "/account/orders": "我的订单列表",
  "/account/orders/:id": "订单详情页",
  "/account/security": "账号安全设置",
  "/account/api": "API 密钥管理",
  "/account/privacy": "隐私设置页",
  "/account/profile": "个人资料页",
  "/account/refunds": "退款记录页",
  "/login": "用户登录页",
  "/register": "新用户注册页",
  "/forgot-password": "找回密码页",
  "/reset-password": "重置密码页",
  "/tutorials": "使用教程",
  "/tutorials/:slug": "教程详情页",
  "/terms": "服务条款",
  "/privacy": "隐私政策",
  "/faq": "我的工单（旧路径）",
  "/tickets": "工单中心",
  "/api-docs": "API 接口文档",
  "/api-otp": "API 接码",
  "/temp-phone": "全球接码",
  "/tools": "实用工具箱",
  "/promotion": "优惠活动页",
  "/other": "其他站内页面",
};

export function translateBehaviorPath(rawPath: string | null | undefined): {
  label: string;
  rawPath: string;
} {
  const trimmed = String(rawPath ?? "").trim();
  if (!trimmed || trimmed === "—") {
    return { label: "—", rawPath: trimmed || "—" };
  }
  if (trimmed === "无页面") {
    return { label: "无页面记录", rawPath: trimmed };
  }

  const withoutQuery = trimmed.split(/[?#]/)[0] || "/";
  const normalized =
    withoutQuery === "/"
      ? "/"
      : withoutQuery.replace(/^\/en(?=\/|$)/, "").replace(/\/+$/, "") || "/";

  if (EXACT_PATH_LABELS[normalized]) {
    return { label: EXACT_PATH_LABELS[normalized], rawPath: trimmed };
  }
  if (normalized.startsWith("/products/category/")) {
    return { label: "商品分类页", rawPath: trimmed };
  }
  if (normalized.startsWith("/products/")) {
    return { label: "商品详情页", rawPath: trimmed };
  }
  if (normalized.startsWith("/account/orders/")) {
    return { label: "订单详情页", rawPath: trimmed };
  }
  if (normalized.startsWith("/tutorials/")) {
    return { label: "教程详情页", rawPath: trimmed };
  }
  return { label: `其他页面（${normalized}）`, rawPath: trimmed };
}

export function translateBehaviorPathSequence(pathSequence: string): string {
  if (!pathSequence) return "—";
  return pathSequence
    .split(/\s*→\s*/)
    .map((segment) => translateBehaviorPath(segment).label)
    .join(" → ");
}

export type SessionTimelineRawEvent = {
  ts: number;
  time: string;
  k: BehaviorEventKind;
  path?: string;
  title?: string;
  sku?: string;
};

export type CollapsedShowItem = {
  time: string;
  title: string;
  sku?: string;
};

export type SessionTimelineEntry =
  | {
      type: "page";
      time: string;
      path: string;
      pathLabel: string;
    }
  | {
      type: "show_batch";
      time: string;
      endTime: string;
      count: number;
      uniqueProductCount: number;
      summary: string;
      items: CollapsedShowItem[];
    }
  | {
      type: "event";
      time: string;
      k: BehaviorEventKind;
      label: string;
      title?: string;
      sku?: string;
    };

const SHOW_COLLAPSE_GAP_MS = 2_000;

export function collapseSessionTimeline(
  events: readonly SessionTimelineRawEvent[],
): SessionTimelineEntry[] {
  const entries: SessionTimelineEntry[] = [];
  let pendingShows: SessionTimelineRawEvent[] = [];

  const flushShows = () => {
    if (pendingShows.length === 0) return;
    if (pendingShows.length === 1) {
      const only = pendingShows[0];
      entries.push({
        type: "event",
        time: only.time,
        k: "show",
        label: BEHAVIOR_EVENT_LABELS.show,
        title: only.title || undefined,
        sku: only.sku || undefined,
      });
    } else {
      const items: CollapsedShowItem[] = pendingShows.map((item) => ({
        time: item.time,
        title: item.title || "未命名商品",
        ...(item.sku ? { sku: item.sku } : {}),
      }));
      const uniqueTitles = new Set(items.map((item) => item.title));
      const uniqueProductCount = uniqueTitles.size;
      const summary =
        pendingShows.length > uniqueProductCount
          ? `浏览商品列表（曝光 ${uniqueProductCount} 款商品 · 共 ${pendingShows.length} 次）`
          : `浏览商品列表（曝光 ${uniqueProductCount} 款商品）`;
      entries.push({
        type: "show_batch",
        time: pendingShows[0].time,
        endTime: pendingShows[pendingShows.length - 1].time,
        count: pendingShows.length,
        uniqueProductCount,
        summary,
        items,
      });
    }
    pendingShows = [];
  };

  for (const event of events) {
    if (event.k === "show") {
      const prev = pendingShows[pendingShows.length - 1];
      if (prev && Number.isFinite(event.ts) && Number.isFinite(prev.ts) && event.ts - prev.ts > SHOW_COLLAPSE_GAP_MS) {
        flushShows();
      }
      pendingShows.push(event);
      continue;
    }

    flushShows();

    if (event.k === "page") {
      const raw = event.path || "/other";
      const translated = translateBehaviorPath(raw);
      entries.push({
        type: "page",
        time: event.time,
        path: raw,
        pathLabel: translated.label,
      });
      continue;
    }

    entries.push({
      type: "event",
      time: event.time,
      k: event.k,
      label: BEHAVIOR_EVENT_LABELS[event.k] || event.k,
      title: event.title || undefined,
      sku: event.sku || undefined,
    });
  }

  flushShows();
  return entries;
}

export type SessionAnomalyLevel = "normal" | "suspect" | "high_risk";

export type SessionAnomalyAssessment = {
  level: SessionAnomalyLevel;
  flagged: boolean;
  label: string;
  reasons: string[];
  metrics: {
    pageViews: number;
    distinctPaths: number;
    activeActions: number;
    showCount: number;
    durationSeconds: number;
    burstPagesIn10s: number;
    burstActionsIn10s: number;
    pagesPerMinute: number;
  };
};

function maxEventsInWindow(timestamps: readonly number[], windowMs: number): number {
  if (timestamps.length === 0) return 0;
  let maxCount = 1;
  let left = 0;
  for (let right = 0; right < timestamps.length; right += 1) {
    while (timestamps[right] - timestamps[left] > windowMs) {
      left += 1;
    }
    const count = right - left + 1;
    if (count > maxCount) maxCount = count;
  }
  return maxCount;
}

const BACKEND_ORDER_EVENT_KINDS = new Set(["order", "paid", "failed"]);
const DEEP_PRODUCT_ACTION_KINDS = new Set(["click", "detail", "sku", "buy"]);

export function classifySessionAnomaly(
  events: readonly { ts: number; k: BehaviorEventKind; path?: string }[],
): SessionAnomalyAssessment {
  const pageTimestamps: number[] = [];
  const activeActionTimestamps: number[] = [];
  const clientTimestamps: number[] = [];
  const distinctPaths = new Set<string>();
  let showCount = 0;
  let deepProductInteractions = 0;
  let hasOrderOrPaid = false;

  for (const event of events) {
    const validTs = Number.isFinite(event.ts);
    if (event.k === "show") {
      showCount += 1;
      if (validTs) clientTimestamps.push(event.ts);
      continue;
    }
    if (BACKEND_ORDER_EVENT_KINDS.has(event.k)) {
      if (event.k === "order" || event.k === "paid") hasOrderOrPaid = true;
      continue;
    }
    if (validTs) clientTimestamps.push(event.ts);
    if (event.k === "page") {
      if (validTs) {
        pageTimestamps.push(event.ts);
        if (event.path) distinctPaths.add(event.path);
      }
    } else {
      if (validTs) activeActionTimestamps.push(event.ts);
      if (DEEP_PRODUCT_ACTION_KINDS.has(event.k)) {
        deepProductInteractions += 1;
      }
    }
  }

  const pageViews = pageTimestamps.length;
  const activeActions = activeActionTimestamps.length;
  const durationSeconds =
    clientTimestamps.length < 2
      ? 0
      : Math.max(0, Math.round((clientTimestamps[clientTimestamps.length - 1] - clientTimestamps[0]) / 1000));

  const burstPagesIn10s = maxEventsInWindow(pageTimestamps, 10_000);
  const burstActionsIn10s = maxEventsInWindow(activeActionTimestamps, 10_000);
  const pagesPerMinute =
    durationSeconds >= 5
      ? Number(((pageViews / durationSeconds) * 60).toFixed(1))
      : pageViews >= 6
        ? pageViews * 12
        : 0;

  const highRiskReasons: string[] = [];
  const suspectReasons: string[] = [];

  if (burstPagesIn10s >= 8) {
    highRiskReasons.push(`10 秒内高频切页 ${burstPagesIn10s} 次`);
  }
  if (pageViews >= 12 && durationSeconds > 0 && pagesPerMinute >= 20) {
    highRiskReasons.push(`平均切页速率过高（约 ${Math.round(pagesPerMinute)} 页/分钟）`);
  }
  if (
    distinctPaths.size >= 8 &&
    durationSeconds <= 120 &&
    deepProductInteractions === 0 &&
    !hasOrderOrPaid
  ) {
    highRiskReasons.push(`2 分钟内遍历 ${distinctPaths.size} 个不同路径且无商品交互`);
  }
  if (burstActionsIn10s >= 15) {
    highRiskReasons.push(`10 秒内触发 ${burstActionsIn10s} 次主动交互`);
  }

  if (highRiskReasons.length === 0) {
    if (pageViews >= 25 && durationSeconds <= 180 && !hasOrderOrPaid) {
      suspectReasons.push(`3 分钟内密集访问 ${pageViews} 个页面`);
    }
    if (
      distinctPaths.size >= 6 &&
      durationSeconds <= 45 &&
      deepProductInteractions === 0 &&
      !hasOrderOrPaid
    ) {
      suspectReasons.push(`45 秒内连续访问 ${distinctPaths.size} 个不同路径且无商品点击`);
    }
    if (
      durationSeconds >= 3600 &&
      pageViews >= 20 &&
      deepProductInteractions === 0 &&
      !hasOrderOrPaid
    ) {
      suspectReasons.push(`超长驻留（${Math.round(durationSeconds / 60)} 分钟）伴随 ${pageViews} 次纯翻页`);
    }
    if (burstPagesIn10s >= 5 && deepProductInteractions === 0 && !hasOrderOrPaid) {
      suspectReasons.push(`10 秒内连续切页 ${burstPagesIn10s} 次且无商品交互`);
    }
  }

  const level: SessionAnomalyLevel =
    highRiskReasons.length > 0 ? "high_risk" : suspectReasons.length > 0 ? "suspect" : "normal";

  const label =
    level === "high_risk"
      ? "疑似爬虫/高频脚本"
      : level === "suspect"
        ? "疑似异常访问"
        : "正常访客";

  return {
    level,
    flagged: level !== "normal",
    label,
    reasons: highRiskReasons.length > 0 ? highRiskReasons : suspectReasons,
    metrics: {
      pageViews,
      distinctPaths: distinctPaths.size,
      activeActions,
      showCount,
      durationSeconds,
      burstPagesIn10s,
      burstActionsIn10s,
      pagesPerMinute,
    },
  };
}
