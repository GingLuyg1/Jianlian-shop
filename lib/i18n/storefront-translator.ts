"use client";

export type StorefrontLocale = "zh-CN" | "en";

export const STOREFRONT_LOCALE_STORAGE_KEY = "jianlian_storefront_locale";
export const STOREFRONT_LOCALE_CHANGE_EVENT = "jianlian:storefront-locale-change";

export const STOREFRONT_LOCALE_OPTIONS: ReadonlyArray<{
  code: StorefrontLocale;
  shortLabel: string;
  label: string;
}> = [
  { code: "zh-CN", shortLabel: "中文", label: "简体中文" },
  { code: "en", shortLabel: "EN", label: "English" },
];

/**
 * Exact full-string Chinese -> English translations for storefront UI.
 */
const EXACT_EN_MAP: Record<string, string> = {
  // Brand & Global Navigation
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
  "已收藏": "Bookmarked",
  "余额": "Balance",
  "登录 / 注册": "Sign In",
  "登录": "Sign In",
  "注册": "Sign Up",
  "退出登录": "Sign Out",
  "我的账号": "My Account",
  "我的订单": "My Orders",
  "售后退款": "Refunds",
  "账号安全": "Security",
  "隐私与导出": "Privacy & Export",
  "开发者 API": "Developer API",
  "用户协议": "Terms of Service",
  "隐私政策": "Privacy Policy",

  // Home Page
  "精选商品分类": "Featured Categories",
  "热门分类": "Popular Categories",
  "一站式数字商品服务": "One-Stop Digital Goods Store",
  "精选海外资源，支持即时履约与自助查单": "Curated global digital goods with instant delivery & self-service lookup",
  "查看全部": "View All",
  "实体卡": "Physical SIM",
  "热销": "Hot",
  "订阅": "Subscriptions",
  "直充": "Direct Top-Up",
  "即时到账": "Instant",
  "全站现货": "In Stock",
  "浏览全部商品": "Browse All Products",
  "立即浏览": "Explore Now",
  "购买前核对": "Check Before Buying",
  "按说明交付": "Clear Delivery",
  "交付后检验": "Inspect After Delivery",
  "地区、规格、库存与交付说明": "Region, specs, stock & delivery details",
  "自动发货即时发卡，人工按时履约": "Instant auto-delivery or timely manual fulfillment",
  "收到账号或卡密后请第一时间核验": "Verify your account or code right upon receipt",
  "仅提供合法合规数字服务": "Compliant digital services only",
  "推广返 3%": "Earn 3% Referral",
  "推广返佣 3%": "Earn 3% Commission",
  "国际漫游实体卡与低月租接码卡": "Global roaming & low-cost SMS verification SIMs",
  "海外主流社媒与常用工具成品账号": "Ready-to-use global social & utility accounts",
  "海外主流 AI 工具会员与额度充值": "Top global AI memberships & credit top-ups",
  "多区应用商店与游戏平台官方礼品卡": "Official multi-region app store & gaming gift cards",
  "支持多种支付方式，实时充值到账": "Multiple payment methods with instant credit",
  "一站浏览全站上架商品与实时库存": "Browse all listed products & live stock in one place",
  "美区 / 港区 / 日区等独享成品 ID": "US / HK / JP dedicated Apple IDs",
  "高品质稳定邮箱，支持多场景注册": "Reliable aged & fresh Gmail accounts",
  "ChatGPT Plus / Claude / Gemini 订阅": "ChatGPT Plus / Claude / Gemini plans",
  "英国原生实体卡，0 月租长期保号": "UK native physical SIM, zero monthly fee",
  "全天候自助交付与售后保障": "24/7 Auto Delivery & Support",

  // Catalog, Search & Filters
  "搜索": "Search",
  "搜索商品、SKU、规格或分类": "Search products, SKU, specs or category...",
  "搜索商品名称、关键词...": "Search products or keywords...",
  "仅看有货": "In Stock Only",
  "排序：": "Sort:",
  "推荐排序": "Recommended",
  "按销量排序": "Top Sales",
  "价格从低到高": "Price: Low to High",
  "价格从高到低": "Price: High to Low",
  "按曝光点击率与综合表现推荐": "Ranked by click-through rate & popularity",
  "热销商品优先展示": "Best-selling products first",
  "低价商品优先展示": "Lowest price first",
  "高价商品优先展示": "Highest price first",
  "库存充足": "In Stock",
  "库存紧张": "Low Stock",
  "暂无库存": "Out of Stock",
  "已售罄": "Sold Out",
  "自动发货": "Auto Delivery",
  "人工发货": "Manual Delivery",
  "立即购买": "Buy Now",
  "查看详情": "View Details",
  "全部": "All",
  "重置": "Reset",
  "刷新": "Refresh",
  "重试": "Retry",
  "取消": "Cancel",
  "确认": "Confirm",
  "返回": "Back",
  "上一页": "Prev",
  "下一页": "Next",
  "加载中...": "Loading...",
  "暂无相关商品": "No matching products found",
  "暂无记录": "No records yet",
  "清空筛选": "Clear Filters",

  // Product Detail & Checkout
  "选择规格": "Select Option",
  "购买数量": "Quantity",
  "收货邮箱": "Delivery Email",
  "接收卡密邮箱": "Delivery Email",
  "请输入接收卡密的邮箱地址": "Enter email to receive your order",
  "优惠券": "Coupon",
  "使用优惠券": "Apply Coupon",
  "输入优惠码": "Enter coupon code",
  "商品详情": "Product Details",
  "商品说明": "Description",
  "购买须知": "Buyer Notice",
  "售后保障": "After-Sales Support",
  "配套图文教程": "Illustrated Guides",
  "前往教程中心": "Open Tutorials",
  "立即查看": "Read Guide",
  "使用步骤": "How to Use",
  "常见问题": "FAQ",
  "商品说明、质保与交付规则": "Specifications, Warranty & Delivery",
  "售后与风控注意事项": "After-Sales & Risk Warnings",
  "注意事项": "Important Notes",
  "重要使用限制": "Critical Usage Restrictions",
  "质保政策": "Warranty Policy",
  "发货格式": "Delivery Format",
  "适用场景": "Use Cases",
  "商品内容": "Included",
  "改密与安全建议": "Security & Password Tips",
  "提交订单": "Place Order",
  "去支付": "Pay Now",
  "立即支付": "Pay Now",
  "支付方式": "Payment Method",
  "余额支付": "Account Balance",
  "支付宝": "Alipay",
  "微信支付": "WeChat Pay",
  "订单总额": "Order Total",
  "实付金额": "Amount Due",
  "商品总价": "Subtotal",
  "优惠减免": "Discount",
  "通道手续费": "Gateway Fee",
  "应付总额": "Total Payable",
  "应付金额": "Total Due",

  // Account Recharge & Orders
  "账户余额": "Account Balance",
  "当前余额": "Current Balance",
  "充值金额": "Top-Up Amount",
  "确认充值": "Top Up Now",
  "立即充值": "Top Up Now",
  "充值记录": "Top-Up History",
  "订单号": "Order No.",
  "支付状态": "Payment Status",
  "订单状态": "Order Status",
  "下单时间": "Order Time",
  "已支付": "Paid",
  "待支付": "Unpaid",
  "已完成": "Completed",
  "处理中": "Processing",
  "已取消": "Cancelled",
  "已过期": "Expired",
  "已退款": "Refunded",
  "查询订单": "Lookup Order",
  "输入订单号或下单邮箱": "Enter order number or email",

  // Promotion Center
  "商品 / 充值均返 3%": "3% on Orders & Top-Ups",
  "0 手续费转入余额": "0% Fee to Balance",
  "累计佣金": "Total Commission",
  "冻结待结算 (72h)": "Pending (72h)",
  "累计已转入": "Transferred",
  "可转余额": "Available",
  "转入余额": "Transfer",
  "最低转入余额门槛进度": "Transfer Threshold Progress",
  "立即转入 →": "Transfer Now →",
  "专属二维码海报": "QR Referral Posters",
  "专属推广工作台": "Referral Workbench",
  "固定唯一邀请码，短链与左侧 4 套二维码海报实时同步": "Permanent invite code synced with all 4 QR posters",
  "定制素材联系客服": "Custom Assets Support",
  "专属推广短链": "Your Referral Link",
  "永久绑定推荐关系": "Permanent Attribution",
  "复制短链": "Copy Link",
  "已复制": "Copied",
  "快捷推广话术（搭配海报转发）": "Quick Share Copy (Pair with Poster)",
  "复制话术": "Copy Text",
  "已复制话术": "Copied",
  "邀请注册": "Sign-Ups",
  "有效返佣笔数": "Qualified Orders",
  "有效计佣金额": "Qualified Volume",
  "固定返佣率": "Commission Rate",
  "推广流程与返佣规则": "How It Works & Rules",
  "商品返佣 3%": "3% Product Commission",
  "充值提佣 3% · 已开放": "3% Top-Up Commission · Live",
  "分享海报或短链": "Share Poster or Link",
  "好友独立注册": "Friend Registers",
  "消费或充值返 3%": "Earn 3% Commission",
  "右键复制含码海报或转发专属短链": "Copy QR poster or share your referral link",
  "系统自动绑定推广关系并校验 IP": "Auto-binds referral & verifies IP",
  "满额一键 0 手续费转入本站余额": "Transfer to store balance with 0% fee",
  "返佣记录": "Commission History",
  "转入余额记录": "Transfer History",
  "刷新记录": "Refresh",
  "被邀请好友": "Invited User",
  "来源 / 单号": "Source / Order No.",
  "计佣金额": "Base Amount",
  "佣金率": "Rate",
  "返佣金额": "Commission",
  "状态 · 全部": "Status · All",
  "时间": "Time",
  "一键复制海报": "Copy Poster",
  "下载高清原图": "Download HD",
  "大图": "Preview",
  "搜索好友 / 订单号 / 充值单号": "Search user / order / top-up no.",

  // Support & Tools
  "客服工作时间": "Support Hours",
  "提交工单": "Submit Ticket",
  "2FA 验证码生成器": "2FA Authenticator",
  "网络检测": "Network Check",
};

/**
 * Phrase-level replacements applied (longest-first) when a text node still contains CJK characters.
 */
const PHRASE_EN_PAIRS: ReadonlyArray<[string, string]> = [
  ["严禁在系统“设置 / iCloud / 查找我的 iPhone”中登录，以免触发设备锁或个人隐私同步风险；请勿用于违规用途或多人共享。", "NEVER sign in via System Settings / iCloud / Find My iPhone, as this risks activation lock or privacy sync. Do not share or use for prohibited purposes."],
  ["重要提醒：质保首次登录；密码、密保问题等建议稳定使用 7 天后再修改。如遇异常，请第一时间联系在线客服协助处理。", "Important: First-login warranty included. Wait 7 days before changing password or security questions. Contact live support immediately for any issue."],
  ["牢记域名www.jianlian.shop，本站不提供任何中国大陆业务。网站出售的商品以及社媒服务仅限个人或团体合法电商拓客使用，严禁任何人利用购买的商品进行任何违法犯罪活动。", "Bookmark www.jianlian.shop. No mainland China services provided. All digital goods are strictly for lawful e-commerce & personal use; illegal use is strictly prohibited."],
  ["请牢记域名www.jianlian.shop，本站不提供任何中国大陆业务。网站出售的商品以及社媒服务仅限个人或团体合法电商拓客使用，严禁任何人利用购买的商品进行任何违法犯罪活动。", "Bookmark www.jianlian.shop. No mainland China services provided. All digital goods are strictly for lawful e-commerce & personal use; illegal use is strictly prohibited."],
  ["分享专属短链或二维码海报邀请好友注册，好友充值余额或购买「数字 / 社媒账号」「国际 SIM 卡（不含 SIM 卡服务）」即享 3% 返佣，冻结 72 小时无退款后自动解冻。", "Share your referral link or QR poster to invite friends. Earn 3% commission on their balance top-ups and eligible Digital/Social or Global SIM orders (72h settlement)."],
  ["已达门槛，可立即一键转入本站余额", "Threshold reached — ready to transfer to balance"],
  ["自动发货 · 售后质保", "Auto Delivery · Warranty"],
  ["支付后系统自动采购发放兑换码", "Auto-delivered code after payment"],
  ["自动发货，下单后即时交付", "Instant auto-delivery after checkout"],
  ["7×24h 自动发货与售后质保", "24/7 Auto Delivery & Support"],
  ["国际 SIM 卡（不含 SIM 卡服务）", "Global SIM Cards (excl. SIM services)"],
  ["数字 / 社媒账号", "Digital & Social"],
  ["礼品卡 / 充值卡", "Gift & Top-up Cards"],
  ["国际 SIM 卡", "Global SIM Cards"],
  ["AI 会员充值", "AI Subscriptions"],
  ["账号充值", "Top Up Balance"],
  ["全部商品", "All Products"],
  ["订单查询", "Order Lookup"],
  ["推广中心", "Affiliates"],
  ["个人中心", "Profile"],
  ["使用教程", "Tutorials"],
  ["工单中心", "Support Tickets"],
  ["实用工具", "Utilities"],
  ["在线客服", "Live Support"],
  ["质保首次登录", "First-Login Warranty"],
  ["建议 7 天后修改", "Change after 7 days"],
  ["独享成品账号", "Dedicated Ready Account"],
  ["仅限 App Store 登录", "App Store Login Only"],
  ["官方直采", "Official Direct"],
  ["自动发货", "Auto Delivery"],
  ["人工发货", "Manual Delivery"],
  ["库存充足", "In Stock"],
  ["库存紧张", "Low Stock"],
  ["暂无库存", "Out of Stock"],
  ["充值卡", "Gift Card"],
  ["礼品卡", "Gift Card"],
  ["成品号", "Ready Account"],
  ["邮箱", "Email"],
  ["老号", "Aged"],
  ["新号", "Fresh"],
  ["美区", "US"],
  ["港区", "HK"],
  ["日区", "JP"],
  ["英区", "UK"],
  ["韩区", "KR"],
  ["台区", "TW"],
  ["新加坡区", "SG"],
  ["印度区", "IN"],
  ["巴西区", "BR"],
  ["菲律宾区", "PH"],
  ["马来西亚区", "MY"],
  ["墨西哥区", "MX"],
  ["南非区", "ZA"],
  ["邀请码：", "Invite Code: "],
  ["单", " orders"],
  ["人", " users"],
  ["笔", ""],
];

const CJK_REGEX = /[\u4e00-\u9fff]/;

const originalTextByNode = new WeakMap<Text, string>();
const originalAttrsByEl = new WeakMap<Element, Record<string, string>>();
const TRANSLATABLE_ATTRS = ["placeholder", "title", "aria-label"] as const;

let activeLocale: StorefrontLocale = "zh-CN";
let observer: MutationObserver | null = null;
let rafHandle = 0;

function translateString(original: string, locale: StorefrontLocale): string {
  if (locale === "zh-CN") return original;
  const trimmed = original.trim();
  if (!trimmed || !CJK_REGEX.test(trimmed)) return original;

  if (EXACT_EN_MAP[trimmed]) {
    return original.replace(trimmed, EXACT_EN_MAP[trimmed]);
  }

  // Dynamic numeric patterns
  const countMatch = trimmed.match(/^当前\s*(\d+)\s*个商品$/);
  if (countMatch) return original.replace(trimmed, `${countMatch[1]} products`);

  const soldMatch = trimmed.match(/^销量\s*(\d+)$/);
  if (soldMatch) return original.replace(trimmed, `Sold ${soldMatch[1]}`);

  const stockMatch = trimmed.match(/^库存\s*(\d+)$/);
  if (stockMatch) return original.replace(trimmed, `Stock ${stockMatch[1]}`);

  const pageMatch = trimmed.match(/^第\s*(\d+)\s*\/\s*(\d+)\s*页$/);
  if (pageMatch) return original.replace(trimmed, `Page ${pageMatch[1]} / ${pageMatch[2]}`);

  const totalMatch = trimmed.match(/^共\s*(\d+)\s*条$/);
  if (totalMatch) return original.replace(trimmed, `${totalMatch[1]} total`);

  const shortfallMatch = trimmed.match(/^还差\s*([¥$]?[\d.,]+)\s*即可转入（即时到账\s*·\s*0\s*手续费）$/);
  if (shortfallMatch) {
    return original.replace(trimmed, `${shortfallMatch[1]} more to transfer (Instant · 0% fee)`);
  }

  // Phrase-level fallback replacement
  let result = original;
  for (const [zh, en] of PHRASE_EN_PAIRS) {
    if (result.includes(zh)) {
      result = result.split(zh).join(en);
    }
  }
  return result;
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
    tag === "NOSCRIPT" ||
    tag === "SVG"
  ) {
    return true;
  }
  return Boolean(el.closest("[data-no-translate='true']"));
}

function applyLocaleToAttributes(root: Node, locale: StorefrontLocale) {
  if (!(root instanceof Element || root instanceof Document)) return;
  const elements = root.querySelectorAll("[placeholder],[title],[aria-label]");
  elements.forEach((el) => {
    if (el.closest("[data-no-translate='true']")) return;
    let saved = originalAttrsByEl.get(el);
    if (!saved) {
      saved = {};
      originalAttrsByEl.set(el, saved);
    }
    for (const attr of TRANSLATABLE_ATTRS) {
      const current = el.getAttribute(attr);
      if (current === null) continue;
      if (saved[attr] === undefined) {
        saved[attr] = current;
      }
      const next = translateString(saved[attr], locale);
      if (current !== next) {
        el.setAttribute(attr, next);
      }
    }
  });
}

function applyLocaleToRoot(root: Node, locale: StorefrontLocale) {
  if (typeof document === "undefined") return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode() as Text | null;
  while (node) {
    const parent = node.parentElement;
    if (!shouldSkipElement(parent) && parent?.tagName !== "INPUT") {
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
  applyLocaleToAttributes(root, locale);
}

export function getSavedStorefrontLocale(): StorefrontLocale {
  if (typeof window === "undefined") return "zh-CN";
  try {
    const raw = window.localStorage.getItem(STOREFRONT_LOCALE_STORAGE_KEY);
    if (raw === "en" || raw === "zh-CN") return raw;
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
