"use client";

export type StorefrontLocale = "zh-CN" | "zh-TW" | "en";

export const STOREFRONT_LOCALE_STORAGE_KEY = "jianlian_storefront_locale";
export const STOREFRONT_LOCALE_CHANGE_EVENT = "jianlian:storefront-locale-change";

export const STOREFRONT_LOCALE_OPTIONS: ReadonlyArray<{
  code: StorefrontLocale;
  shortLabel: string;
  label: string;
}> = [
  { code: "zh-CN", shortLabel: "简体", label: "简体中文" },
  { code: "zh-TW", shortLabel: "繁體", label: "繁體中文" },
  { code: "en", shortLabel: "EN", label: "English" },
];

const EXACT_EN_MAP: Record<string, string> = {
  "数字商品服务": "Digital Goods Service",
  "首页": "Home",
  "资源中心": "Catalog",
  "全部商品": "All Products",
  "国际 SIM 卡": "Global SIM Cards",
  "数字 / 社媒账号": "Digital & Social",
  "AI 会员充值": "AI Subscriptions",
  "礼品卡 / 充值卡": "Gift & Top-up Cards",
  "帮助中心": "Help Center",
  "使用教程": "Tutorials",
  "工单中心": "Support Tickets",
  "实用工具": "Utilities",
  "我的": "My Account",
  "账号充值": "Top Up Balance",
  "订单查询": "Order Lookup",
  "推广中心": "Affiliates",
  "个人中心": "Profile",
  "在线客服": "Live Support",
  "公告": "Notice",
  "收藏本站": "Bookmark",
  "已收藏": "Saved",
  "余额": "Balance",
  "登录 / 注册": "Sign In",
  "退出登录": "Sign Out",
  "搜索": "Search",
  "仅看有货": "In Stock",
  "排序：": "Sort:",
  "推荐排序": "Recommended",
  "按销量排序": "Top Sales",
  "价格从低到高": "Price: Low to High",
  "价格从高到低": "Price: High to Low",
  "库存充足": "In Stock",
  "库存紧张": "Low Stock",
  "暂无库存": "Out of Stock",
  "自动发货": "Auto Delivery",
  "人工发货": "Manual Delivery",
  "销量": "Sold",
  "立即购买": "Buy Now",
  "提交订单": "Place Order",
  "支付方式": "Payment Method",
  "余额支付": "Account Balance",
  "支付宝": "Alipay",
  "微信支付": "WeChat Pay",
  "联系邮箱": "Contact Email",
  "优惠券": "Coupon",
  "使用": "Apply",
  "分享商品": "Share",
  "用户协议": "Terms",
  "隐私政策": "Privacy",
  "热门商品": "Popular Products",
  "查看更多": "View More",
  "商品详情": "Product Details",
  "商品单价": "Unit Price",
  "商品库存": "Stock",
  "商品销量": "Sales",
  "商品发货方式": "Delivery",
  "联系在线客服": "Contact Support",
  "账户概览": "Overview",
  "我的订单": "My Orders",
  "安全设置": "Security",
  "售后退款": "Refunds",
  "隐私与导出": "Privacy & Export",
  "开放 API": "Open API",
};

const EXACT_TW_MAP: Record<string, string> = {
  "数字商品服务": "數字商品服務",
  "首页": "首頁",
  "资源中心": "資源中心",
  "全部商品": "全部商品",
  "国际 SIM 卡": "國際 SIM 卡",
  "数字 / 社媒账号": "數字 / 社媒帳號",
  "AI 会员充值": "AI 會員儲值",
  "礼品卡 / 充值卡": "禮品卡 / 儲值卡",
  "帮助中心": "幫助中心",
  "使用教程": "使用教學",
  "工单中心": "工單中心",
  "实用工具": "實用工具",
  "账号充值": "帳號儲值",
  "订单查询": "訂單查詢",
  "推广中心": "推廣中心",
  "个人中心": "個人中心",
  "在线客服": "線上客服",
  "公告": "公告",
  "收藏本站": "收藏本站",
  "已收藏": "已收藏",
  "余额": "餘額",
  "登录 / 注册": "登入 / 註冊",
  "退出登录": "登出",
  "搜索": "搜尋",
  "仅看有货": "僅看有貨",
  "排序：": "排序：",
  "推荐排序": "推薦排序",
  "按销量排序": "按銷量排序",
  "价格从低到高": "價格從低到高",
  "价格从高到低": "價格從高到低",
  "库存充足": "庫存充足",
  "库存紧张": "庫存緊張",
  "暂无库存": "暫無庫存",
  "自动发货": "自動發貨",
  "人工发货": "人工發貨",
  "销量": "銷量",
  "立即购买": "立即購買",
  "提交订单": "提交訂單",
  "支付方式": "支付方式",
  "余额支付": "餘額支付",
  "支付宝": "支付寶",
  "微信支付": "微信支付",
  "联系邮箱": "聯絡信箱",
  "优惠券": "優惠券",
  "分享商品": "分享商品",
  "用户协议": "用戶協議",
  "隐私政策": "隱私政策",
  "热门商品": "熱門商品",
  "查看更多": "查看更多",
  "商品详情": "商品詳情",
  "商品单价": "商品單價",
  "商品库存": "商品庫存",
  "商品销量": "商品銷量",
  "商品发货方式": "商品發貨方式",
  "联系在线客服": "聯絡線上客服",
  "账户概览": "帳戶概覽",
  "我的订单": "我的訂單",
  "安全设置": "安全設定",
  "售后退款": "售後退款",
  "隐私与导出": "隱私與匯出",
  "开放 API": "開放 API",
};

const ZH_TW_CHAR_MAP: Record<string, string> = {
  "数": "數", "账": "帳", "号": "號", "员": "員", "礼": "禮", "单": "單", "订": "訂",
  "查": "查", "询": "詢", "广": "廣", "线": "線", "余": "餘", "额": "額", "登": "登",
  "录": "錄", "注": "註", "册": "冊", "搜": "搜", "仅": "僅", "货": "貨", "推": "推",
  "荐": "薦", "销": "銷", "价": "價", "格": "格", "库": "庫", "暂": "暫", "无": "無",
  "动": "動", "发": "發", "购": "購", "买": "買", "联": "聯", "邮": "郵", "箱": "箱",
  "优": "優", "惠": "惠", "议": "議", "隐": "隱", "热": "熱", "详": "詳", "设": "設",
  "置": "置", "导": "導", "开": "開", "国": "國", "际": "際", "实": "實", "个": "個",
  "页": "頁", "资": "資", "帮": "幫", "务": "務", "宝": "寶", "欢": "歡", "迎": "迎",
  "请": "請", "选": "選", "择": "擇", "点": "點", "击": "擊", "关": "關", "闭": "閉",
  "确": "確", "认": "認", "错": "錯", "误": "誤", "网": "網", "站": "站", "内": "內",
  "容": "容", "说": "說", "明": "明", "问": "問", "题": "題", "见": "見", "质": "質",
  "密": "密", "码": "碼", "换": "換", "绑": "綁", "验": "驗", "证": "證", "续": "續",
  "费": "費", "时": "時", "间": "間", "后": "後", "进": "進", "处": "處", "理": "理",
};

const originalTextByNode = new WeakMap<Text, string>();
let activeLocale: StorefrontLocale = "zh-CN";
let observer: MutationObserver | null = null;
let rafHandle = 0;

function translateString(original: string, locale: StorefrontLocale): string {
  if (locale === "zh-CN") return original;
  const trimmed = original.trim();
  if (!trimmed) return original;

  if (locale === "en") {
    if (EXACT_EN_MAP[trimmed]) {
      return original.replace(trimmed, EXACT_EN_MAP[trimmed]);
    }
    const countMatch = trimmed.match(/^当前\s*(\d+)\s*个商品$/);
    if (countMatch) return original.replace(trimmed, `${countMatch[1]} products`);
    const soldMatch = trimmed.match(/^销量\s*(\d+)$/);
    if (soldMatch) return original.replace(trimmed, `Sold ${soldMatch[1]}`);
    return original;
  }

  if (locale === "zh-TW") {
    if (EXACT_TW_MAP[trimmed]) {
      return original.replace(trimmed, EXACT_TW_MAP[trimmed]);
    }
    let out = "";
    for (const ch of original) {
      out += ZH_TW_CHAR_MAP[ch] ?? ch;
    }
    return out;
  }

  return original;
}

function shouldSkipElement(el: Element | null): boolean {
  if (!el) return true;
  const tag = el.tagName;
  if (
    tag === "SCRIPT" ||
    tag === "STYLE" ||
    tag === "CODE" ||
    tag === "PRE" ||
    tag === "TEXTAREA" ||
    tag === "INPUT" ||
    tag === "NOSCRIPT" ||
    tag === "SVG"
  ) {
    return true;
  }
  return Boolean(el.closest("[data-no-translate='true']"));
}

function applyLocaleToRoot(root: Node, locale: StorefrontLocale) {
  if (typeof document === "undefined") return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode() as Text | null;
  while (node) {
    const parent = node.parentElement;
    if (!shouldSkipElement(parent)) {
      let base = originalTextByNode.get(node);
      if (base === undefined) {
        base = node.nodeValue ?? "";
        originalTextByNode.set(node, base);
      }
      const nextValue = translateString(base, locale);
      if (node.nodeValue !== nextValue) {
        node.nodeValue = nextValue;
      }
    }
    node = walker.nextNode() as Text | null;
  }
}

export function getSavedStorefrontLocale(): StorefrontLocale {
  if (typeof window === "undefined") return "zh-CN";
  try {
    const raw = window.localStorage.getItem(STOREFRONT_LOCALE_STORAGE_KEY);
    if (raw === "zh-TW" || raw === "en" || raw === "zh-CN") return raw;
  } catch {
    // ignore
  }
  return "zh-CN";
}

export function applyStorefrontLocale(locale: StorefrontLocale) {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  activeLocale = locale;
  try {
    window.localStorage.setItem(STOREFRONT_LOCALE_STORAGE_KEY, locale);
  } catch {
    // ignore
  }
  document.documentElement.lang = locale;

  if (observer) {
    observer.disconnect();
    observer = null;
  }

  applyLocaleToRoot(document.body, locale);

  if (locale !== "zh-CN") {
    observer = new MutationObserver(() => {
      if (rafHandle) return;
      rafHandle = window.requestAnimationFrame(() => {
        rafHandle = 0;
        applyLocaleToRoot(document.body, activeLocale);
      });
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  window.dispatchEvent(new CustomEvent(STOREFRONT_LOCALE_CHANGE_EVENT, { detail: { locale } }));
}
