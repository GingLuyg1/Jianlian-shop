/**
 * 5SIM「全球接码」精确计价与热门应用/国家中英文字典
 *
 * 定价口径（全部使用整数分防浮漂）：
 * - 实时成本（USD）× 站内汇率 × 1.5 倍
 * - 单笔最低加价 ¥0.50
 * - 保底售价 ¥1.00
 * - 均支持环境变量调参（FIVESIM_MARKUP_MULTIPLIER / FIVESIM_MIN_MARKUP_CNY / FIVESIM_MIN_SELL_PRICE_CNY）
 */

export const FIVESIM_DEFAULT_USDT_CNY_RATE = 7.2;
export const FIVESIM_DEFAULT_MARKUP_MULTIPLIER = 1.5;
export const FIVESIM_DEFAULT_MIN_MARKUP_CNY = 0.5;
export const FIVESIM_DEFAULT_MIN_SELL_PRICE_CNY = 1.0;

function positiveOrFallback(raw, fallback, min = 0, max = 10000) {
  const n = Number(raw);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

export function resolveFivesimPricingPolicy(env = {}) {
  return {
    multiplier: positiveOrFallback(
      env.FIVESIM_MARKUP_MULTIPLIER,
      FIVESIM_DEFAULT_MARKUP_MULTIPLIER,
      1.0,
      10.0
    ),
    minMarkupCny: positiveOrFallback(
      env.FIVESIM_MIN_MARKUP_CNY,
      FIVESIM_DEFAULT_MIN_MARKUP_CNY,
      0,
      500
    ),
    minSellPriceCny: positiveOrFallback(
      env.FIVESIM_MIN_SELL_PRICE_CNY,
      FIVESIM_DEFAULT_MIN_SELL_PRICE_CNY,
      0.01,
      500
    ),
  };
}

/**
 * 精确整数分计算 5SIM 零售人民币价格
 */
export function computeFivesimRetailPrice(input) {
  const upstreamCostUsd = Number(input?.upstreamCostUsd ?? 0);
  if (!Number.isFinite(upstreamCostUsd) || upstreamCostUsd <= 0) {
    throw new Error("FIVESIM_INVALID_UPSTREAM_COST");
  }

  const rate = positiveOrFallback(
    input?.usdtCnyRate,
    FIVESIM_DEFAULT_USDT_CNY_RATE,
    5,
    12
  );
  const multiplier = positiveOrFallback(
    input?.multiplier,
    FIVESIM_DEFAULT_MARKUP_MULTIPLIER,
    1.0,
    10.0
  );
  const minMarkupCny = positiveOrFallback(
    input?.minMarkupCny,
    FIVESIM_DEFAULT_MIN_MARKUP_CNY,
    0,
    500
  );
  const minSellPriceCny = positiveOrFallback(
    input?.minSellPriceCny,
    FIVESIM_DEFAULT_MIN_SELL_PRICE_CNY,
    0.01,
    500
  );

  // 向上取整至分，杜绝低估上游成本
  const baseCnyCents = Math.max(1, Math.ceil(upstreamCostUsd * rate * 100 - 1e-9));
  const multipliedCents = Math.ceil(baseCnyCents * multiplier - 1e-9);
  const minMarkupCents = baseCnyCents + Math.round(minMarkupCny * 100);
  const floorSellCents = Math.round(minSellPriceCny * 100);
  const sellCnyCents = Math.max(multipliedCents, minMarkupCents, floorSellCents);

  return {
    upstreamCostUsd: Number(upstreamCostUsd.toFixed(4)),
    usdtCnyRate: Number(rate.toFixed(4)),
    baseCostCny: Number((baseCnyCents / 100).toFixed(2)),
    sellPriceCny: Number((sellCnyCents / 100).toFixed(2)),
    markupCny: Number(((sellCnyCents - baseCnyCents) / 100).toFixed(2)),
    multiplier,
  };
}

export const FIVESIM_POPULAR_PRODUCTS = [
  // ── 热门置顶 ──
  { code: "telegram", name: "Telegram 飞机", category: "social", isHot: true, aliases: ["tg", "电报", "飞机"] },
  { code: "openai", name: "ChatGPT / OpenAI", category: "ai", isHot: true, aliases: ["chatgpt", "gpt", "ai"] },
  { code: "google", name: "Google / Gmail", category: "mail", isHot: true, aliases: ["gmail", "谷歌", "youtube"] },
  { code: "whatsapp", name: "WhatsApp", category: "social", isHot: true, aliases: ["wa", "绿泡泡"] },
  { code: "discord", name: "Discord", category: "social", isHot: true, aliases: ["dc"] },
  { code: "claudeai", name: "Claude AI", category: "ai", isHot: true, aliases: ["claude", "anthropic", "克劳德"] },
  { code: "apple", name: "Apple ID", category: "mail", isHot: true, aliases: ["icloud", "苹果"] },
  { code: "tiktok", name: "TikTok 抖音海外", category: "social", isHot: true, aliases: ["tt", "抖音", "国际版抖音"] },
  { code: "twitter", name: "X (Twitter)", category: "social", isHot: true, aliases: ["x", "推特"] },
  { code: "instagram", name: "Instagram", category: "social", isHot: true, aliases: ["ins", "ig"] },
  { code: "facebook", name: "Facebook", category: "social", isHot: true, aliases: ["fb", "脸书"] },
  { code: "googlevoice", name: "Google Voice", category: "social", isHot: true, aliases: ["gv", "谷歌语音"] },
  { code: "microsoft", name: "Microsoft / Outlook", category: "mail", isHot: true, aliases: ["outlook", "hotmail", "微软"] },
  { code: "amazon", name: "Amazon 亚马逊", category: "shopping", isHot: true, aliases: ["aws", "亚马逊"] },
  { code: "paypal", name: "PayPal", category: "finance", isHot: true, aliases: ["贝宝", "pp"] },
  { code: "redbook", name: "小红书 RedNote", category: "social", isHot: true, aliases: ["xiaohongshu", "xhs", "小红书"] },

  // ── AI 与开发者 ──
  { code: "perplexity", name: "Perplexity AI", category: "ai", isHot: false, aliases: ["pplx", "ai搜索"] },
  { code: "poeai", name: "Poe AI", category: "ai", isHot: false, aliases: ["poe", "quora"] },
  { code: "deepseek", name: "DeepSeek 深度求索", category: "ai", isHot: false, aliases: ["ds", "深度求索"] },
  { code: "kaggle", name: "Kaggle", category: "ai", isHot: false, aliases: ["数据科学", "竞赛"] },
  { code: "gitlab", name: "GitLab", category: "ai", isHot: false, aliases: ["git", "代码托管"] },
  { code: "twilio", name: "Twilio", category: "ai", isHot: false, aliases: ["云通信", "api"] },
  { code: "oraclecloud", name: "Oracle Cloud 甲骨文", category: "ai", isHot: false, aliases: ["oci", "甲骨文", "龟壳"] },
  { code: "alibabacloud", name: "阿里云国际", category: "ai", isHot: false, aliases: ["aliyun", "阿里云"] },
  { code: "tradingview", name: "TradingView", category: "finance", isHot: false, aliases: ["tv", "看盘", "行情"] },
  { code: "fiverr", name: "Fiverr", category: "shopping", isHot: false, aliases: ["外包", "接单"] },

  // ── 社媒、通信与交友 ──
  { code: "line", name: "LINE", category: "social", isHot: false, aliases: ["连我", "日韩"] },
  { code: "wechat", name: "WeChat 微信", category: "social", isHot: false, aliases: ["微信", "wx"] },
  { code: "tencentqq", name: "QQ 腾讯", category: "social", isHot: false, aliases: ["qq", "腾讯"] },
  { code: "snapchat", name: "Snapchat", category: "social", isHot: false, aliases: ["snap", "阅后即焚"] },
  { code: "linkedin", name: "LinkedIn 领英", category: "social", isHot: false, aliases: ["领英", "职场"] },
  { code: "reddit", name: "Reddit", category: "social", isHot: false, aliases: ["红迪"] },
  { code: "bluesky", name: "Bluesky", category: "social", isHot: false, aliases: ["bsky", "蓝天"] },
  { code: "signal", name: "Signal", category: "social", isHot: false, aliases: ["加密聊天"] },
  { code: "viber", name: "Viber", category: "social", isHot: false, aliases: ["通信"] },
  { code: "kakaotalk", name: "KakaoTalk", category: "social", isHot: false, aliases: ["kakao", "韩国"] },
  { code: "zalo", name: "Zalo", category: "social", isHot: false, aliases: ["越南"] },
  { code: "weibo", name: "微博 Weibo", category: "social", isHot: false, aliases: ["微博"] },
  { code: "skype", name: "Skype", category: "social", isHot: false, aliases: ["语音"] },
  { code: "imo", name: "imo", category: "social", isHot: false, aliases: ["视频通话"] },
  { code: "tinder", name: "Tinder", category: "social", isHot: false, aliases: ["交友", "约会"] },
  { code: "bumble", name: "Bumble", category: "social", isHot: false, aliases: ["交友"] },
  { code: "hinge", name: "Hinge", category: "social", isHot: false, aliases: ["交友"] },
  { code: "badoo", name: "Badoo", category: "social", isHot: false, aliases: ["交友"] },
  { code: "grindr", name: "Grindr", category: "social", isHot: false, aliases: ["交友"] },
  { code: "tantan", name: "探探 Tantan", category: "social", isHot: false, aliases: ["探探", "交友"] },

  // ── 邮箱与网盘 ──
  { code: "yahoo", name: "Yahoo 雅虎", category: "mail", isHot: false, aliases: ["雅虎", "邮箱"] },
  { code: "protonmail", name: "ProtonMail", category: "mail", isHot: false, aliases: ["proton", "质子邮箱"] },
  { code: "aol", name: "AOL Mail", category: "mail", isHot: false, aliases: ["aol", "邮箱"] },
  { code: "zoho", name: "Zoho Mail", category: "mail", isHot: false, aliases: ["企业邮箱", "zoho"] },
  { code: "naver", name: "Naver", category: "mail", isHot: false, aliases: ["韩国", "naver"] },
  { code: "mega", name: "MEGA 网盘", category: "mail", isHot: false, aliases: ["网盘", "云盘"] },

  // ── 跨境电商与购物 ──
  { code: "ebay", name: "eBay 易贝", category: "shopping", isHot: false, aliases: ["易贝", "跨境"] },
  { code: "shopee", name: "Shopee 虾皮", category: "shopping", isHot: false, aliases: ["虾皮", "东南亚"] },
  { code: "lazada", name: "Lazada 来赞达", category: "shopping", isHot: false, aliases: ["来赞达", "东南亚"] },
  { code: "temu", name: "Temu", category: "shopping", isHot: false, aliases: ["拼多多海外"] },
  { code: "shein", name: "SHEIN 希音", category: "shopping", isHot: false, aliases: ["希音"] },
  { code: "aliexpress", name: "AliExpress 速卖通", category: "shopping", isHot: false, aliases: ["速卖通"] },
  { code: "alibaba", name: "Alibaba 国际站", category: "shopping", isHot: false, aliases: ["阿里巴巴", "1688"] },
  { code: "shopify", name: "Shopify", category: "shopping", isHot: false, aliases: ["独立站"] },
  { code: "etsy", name: "Etsy", category: "shopping", isHot: false, aliases: ["手工电商"] },
  { code: "mercari", name: "Mercari 煤炉", category: "shopping", isHot: false, aliases: ["煤炉", "日本二手"] },
  { code: "walmart", name: "Walmart 沃尔玛", category: "shopping", isHot: false, aliases: ["沃尔玛"] },
  { code: "taobao", name: "淘宝 Taobao", category: "shopping", isHot: false, aliases: ["淘宝"] },
  { code: "jd", name: "京东 JD", category: "shopping", isHot: false, aliases: ["京东"] },
  { code: "nike", name: "Nike 耐克", category: "shopping", isHot: false, aliases: ["耐克", "snkrs"] },
  { code: "adidas", name: "Adidas 阿迪达斯", category: "shopping", isHot: false, aliases: ["阿迪"] },

  // ── 金融支付与加密 ──
  { code: "wise", name: "Wise", category: "finance", isHot: false, aliases: ["跨境汇款", "transferwise"] },
  { code: "revolut", name: "Revolut", category: "finance", isHot: false, aliases: ["数字银行", "欧卡"] },
  { code: "coinbase", name: "Coinbase", category: "finance", isHot: false, aliases: ["cb", "加密货币"] },
  { code: "cryptocom", name: "Crypto.com", category: "finance", isHot: false, aliases: ["cro", "加密货币"] },
  { code: "venmo", name: "Venmo", category: "finance", isHot: false, aliases: ["美区支付"] },
  { code: "alipay", name: "支付宝 Alipay", category: "finance", isHot: false, aliases: ["支付宝"] },
  { code: "gcash", name: "GCash", category: "finance", isHot: false, aliases: ["菲律宾钱包"] },

  // ── 影音、游戏与出行生活 ──
  { code: "netflix", name: "Netflix 奈飞", category: "media", isHot: false, aliases: ["奈飞", "流媒体"] },
  { code: "spotify", name: "Spotify", category: "media", isHot: false, aliases: ["声破天", "音乐"] },
  { code: "twitch", name: "Twitch", category: "media", isHot: false, aliases: ["直播", "游戏"] },
  { code: "bilibili", name: "哔哩哔哩 B站", category: "media", isHot: false, aliases: ["b站", "bilibili"] },
  { code: "steam", name: "Steam", category: "media", isHot: false, aliases: ["游戏", "v社"] },
  { code: "roblox", name: "Roblox", category: "media", isHot: false, aliases: ["罗布乐思", "游戏"] },
  { code: "blizzard", name: "Blizzard 暴雪战网", category: "media", isHot: false, aliases: ["战网", "暴雪"] },
  { code: "epicgames", name: "Epic Games", category: "media", isHot: false, aliases: ["epic", "游戏"] },
  { code: "uber", name: "Uber 优步", category: "life", isHot: false, aliases: ["优步", "打车"] },
  { code: "airbnb", name: "Airbnb 爱彼迎", category: "life", isHot: false, aliases: ["爱彼迎", "民宿"] },
  { code: "trip", name: "Trip.com 携程国际", category: "life", isHot: false, aliases: ["携程", "机票"] },
  { code: "grabtaxi", name: "Grab", category: "life", isHot: false, aliases: ["grab", "东南亚打车"] },
  { code: "gojek", name: "Gojek", category: "life", isHot: false, aliases: ["印尼打车"] },
  { code: "didi", name: "滴滴出行 Didi", category: "life", isHot: false, aliases: ["滴滴", "打车"] },
  { code: "doordash", name: "DoorDash", category: "life", isHot: false, aliases: ["北美外卖"] },
  { code: "deliveroo", name: "Deliveroo", category: "life", isHot: false, aliases: ["户户送", "外卖"] },
  { code: "foodpanda", name: "Foodpanda", category: "life", isHot: false, aliases: ["熊猫外卖"] },
  { code: "lyft", name: "Lyft", category: "life", isHot: false, aliases: ["北美打车"] },
  { code: "bolt", name: "Bolt", category: "life", isHot: false, aliases: ["欧洲打车"] },
  { code: "other", name: "其他通用项目 (Other)", category: "other", isHot: false, aliases: ["通用", "任意"] },
];

export const FIVESIM_COUNTRY_LABELS = {
  england: { zh: "英国", iso: "gb", prefix: "+44" },
  usa: { zh: "美国", iso: "us", prefix: "+1" },
  canada: { zh: "加拿大", iso: "ca", prefix: "+1" },
  germany: { zh: "德国", iso: "de", prefix: "+49" },
  netherlands: { zh: "荷兰", iso: "nl", prefix: "+31" },
  france: { zh: "法国", iso: "fr", prefix: "+33" },
  spain: { zh: "西班牙", iso: "es", prefix: "+34" },
  italy: { zh: "意大利", iso: "it", prefix: "+39" },
  poland: { zh: "波兰", iso: "pl", prefix: "+48" },
  portugal: { zh: "葡萄牙", iso: "pt", prefix: "+351" },
  sweden: { zh: "瑞典", iso: "se", prefix: "+46" },
  ireland: { zh: "爱尔兰", iso: "ie", prefix: "+353" },
  australia: { zh: "澳大利亚", iso: "au", prefix: "+61" },
  newzealand: { zh: "新西兰", iso: "nz", prefix: "+64" },
  hongkong: { zh: "中国香港", iso: "hk", prefix: "+852" },
  taiwan: { zh: "中国台湾", iso: "tw", prefix: "+886" },
  japan: { zh: "日本", iso: "jp", prefix: "+81" },
  southkorea: { zh: "韩国", iso: "kr", prefix: "+82" },
  singapore: { zh: "新加坡", iso: "sg", prefix: "+65" },
  malaysia: { zh: "马来西亚", iso: "my", prefix: "+60" },
  thailand: { zh: "泰国", iso: "th", prefix: "+66" },
  vietnam: { zh: "越南", iso: "vn", prefix: "+84" },
  indonesia: { zh: "印度尼西亚", iso: "id", prefix: "+62" },
  philippines: { zh: "菲律宾", iso: "ph", prefix: "+63" },
  india: { zh: "印度", iso: "in", prefix: "+91" },
  brazil: { zh: "巴西", iso: "br", prefix: "+55" },
  mexico: { zh: "墨西哥", iso: "mx", prefix: "+52" },
  colombia: { zh: "哥伦比亚", iso: "co", prefix: "+57" },
  argentina: { zh: "阿根廷", iso: "ar", prefix: "+54" },
  chile: { zh: "智利", iso: "cl", prefix: "+56" },
  russia: { zh: "俄罗斯", iso: "ru", prefix: "+7" },
  kazakhstan: { zh: "哈萨克斯坦", iso: "kz", prefix: "+7" },
  ukraine: { zh: "乌克兰", iso: "ua", prefix: "+380" },
  turkey: { zh: "土耳其", iso: "tr", prefix: "+90" },
  israel: { zh: "以色列", iso: "il", prefix: "+972" },
  uae: { zh: "阿联酋", iso: "ae", prefix: "+971" },
  saudiarabia: { zh: "沙特阿拉伯", iso: "sa", prefix: "+966" },
  southafrica: { zh: "南非", iso: "za", prefix: "+27" },
  nigeria: { zh: "尼日利亚", iso: "ng", prefix: "+234" },
  kenya: { zh: "肯尼亚", iso: "ke", prefix: "+254" },
  egypt: { zh: "埃及", iso: "eg", prefix: "+20" },
  morocco: { zh: "摩洛哥", iso: "ma", prefix: "+212" },
  romania: { zh: "罗马尼亚", iso: "ro", prefix: "+40" },
  czech: { zh: "捷克", iso: "cz", prefix: "+420" },
  austria: { zh: "奥地利", iso: "at", prefix: "+43" },
  belgium: { zh: "比利时", iso: "be", prefix: "+32" },
  estonia: { zh: "爱沙尼亚", iso: "ee", prefix: "+372" },
  latvia: { zh: "拉脱维亚", iso: "lv", prefix: "+371" },
  lithuania: { zh: "立陶宛", iso: "lt", prefix: "+370" },
};

export function getFivesimCountryLabel(countryCode, fallbackEn = "") {
  const key = String(countryCode ?? "").trim().toLowerCase();
  const known = FIVESIM_COUNTRY_LABELS[key];
  if (known) return known.zh;
  return fallbackEn || key;
}

export function getFivesimProductLabel(productCode) {
  const key = String(productCode ?? "").trim().toLowerCase();
  const hit = FIVESIM_POPULAR_PRODUCTS.find((p) => p.code === key);
  if (hit) return hit.name;
  return key ? key.charAt(0).toUpperCase() + key.slice(1) : "全球接码";
}

/**
 * 全球接码报价排序：有库存优先 -> 成功率高优先（差距 >= 5%）-> 价格低优先 -> 库存多优先
 */
export function sortTempPhoneCatalogOffers(offers) {
  return [...offers].sort((a, b) => {
    if ((a.stock > 0) !== (b.stock > 0)) return a.stock > 0 ? -1 : 1;
    const rateA = a.rate ?? -1;
    const rateB = b.rate ?? -1;
    if (Math.abs(rateA - rateB) >= 5) return rateB - rateA;
    if (a.sellPriceCny !== b.sellPriceCny) return a.sellPriceCny - b.sellPriceCny;
    return b.stock - a.stock;
  });
}

/**
 * 按订单实付人民币金额（扣除优惠券/增值服务费）与汇率，
 * 向下取整到 4 位小数计算 5SIM 允许的最大上游采购单价（maxPrice）。
 * 若实付金额异常或 <= 0，返回 0（fail-closed）。
 */
export function computeFivesimMaxAllowedUpstreamUsd({ effectivePaidCny, exchangeRate }) {
  const paid = Number(effectivePaidCny);
  if (!Number.isFinite(paid) || paid <= 0) return 0;
  const rate = positiveOrFallback(exchangeRate, FIVESIM_DEFAULT_USDT_CNY_RATE, 5, 12);
  const maxUsd = Math.floor((paid / rate) * 10_000 + 1e-9) / 10_000;
  return maxUsd > 0 ? maxUsd : 0;
}

/**
 * 在发起 5SIM 取号前校验实时报价是否超过订单实付成本上限。
 * 报价接口返回空时放行预检，但调用方仍必须在 buy 请求中强制传递 maxPrice 硬封顶。
 */
export function evaluateFivesimLiveQuoteGuard({ quotes, operator = "any", maxAllowedUpstreamUsd }) {
  const maxUsd = Number(maxAllowedUpstreamUsd);
  if (!Number.isFinite(maxUsd) || maxUsd <= 0) {
    return { allowed: false, code: "FIVESIM_PROFIT_GUARD_BLOCKED", liveCostUsd: null };
  }
  const list = Array.isArray(quotes) ? quotes : [];
  if (list.length === 0) {
    return { allowed: true, code: null, liveCostUsd: null, reason: "no_live_quote_rely_on_max_price" };
  }
  const targetOp = String(operator || "any").trim().toLowerCase() || "any";
  if (targetOp !== "any") {
    const matched = list.find((q) => String(q?.operator ?? "").trim().toLowerCase() === targetOp);
    if (matched) {
      const cost = Number(matched.cost);
      if (Number.isFinite(cost) && cost > maxUsd + 1e-9) {
        return { allowed: false, code: "FIVESIM_COST_EXCEEDS_PAID_PRICE", liveCostUsd: cost };
      }
      return { allowed: true, code: null, liveCostUsd: Number.isFinite(cost) ? cost : null };
    }
    return { allowed: true, code: null, liveCostUsd: null, reason: "operator_not_in_quote_rely_on_max_price" };
  }
  const inStock = list.filter((q) => Number(q?.count ?? 0) > 0 && Number.isFinite(Number(q?.cost)) && Number(q.cost) > 0);
  const candidates = inStock.length > 0
    ? inStock
    : list.filter((q) => Number.isFinite(Number(q?.cost)) && Number(q.cost) > 0);
  if (candidates.length === 0) {
    return { allowed: true, code: null, liveCostUsd: null, reason: "no_priced_quote_rely_on_max_price" };
  }
  const minCostUsd = Math.min(...candidates.map((q) => Number(q.cost)));
  if (minCostUsd > maxUsd + 1e-9) {
    return { allowed: false, code: "FIVESIM_COST_EXCEEDS_PAID_PRICE", liveCostUsd: minCostUsd };
  }
  return { allowed: true, code: null, liveCostUsd: minCostUsd };
}
