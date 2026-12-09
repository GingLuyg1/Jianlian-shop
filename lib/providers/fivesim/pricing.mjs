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
  { code: "telegram", name: "Telegram 飞机", category: "social", isHot: true, aliases: ["tg", "电报", "飞机"] },
  { code: "openai", name: "ChatGPT / OpenAI", category: "ai", isHot: true, aliases: ["chatgpt", "gpt", "ai"] },
  { code: "google", name: "Google / Gmail", category: "mail", isHot: true, aliases: ["gmail", "谷歌", "youtube"] },
  { code: "whatsapp", name: "WhatsApp", category: "social", isHot: true, aliases: ["wa", "绿泡泡"] },
  { code: "discord", name: "Discord", category: "social", isHot: true, aliases: ["dc"] },
  { code: "claude", name: "Claude AI", category: "ai", isHot: true, aliases: ["anthropic"] },
  { code: "apple", name: "Apple ID", category: "cloud", isHot: true, aliases: ["icloud", "苹果"] },
  { code: "tiktok", name: "TikTok 抖音海外", category: "social", isHot: true, aliases: ["tt", "抖音"] },
  { code: "twitter", name: "X (Twitter)", category: "social", isHot: true, aliases: ["x", "推特"] },
  { code: "instagram", name: "Instagram", category: "social", isHot: true, aliases: ["ins", "ig"] },
  { code: "facebook", name: "Facebook", category: "social", isHot: true, aliases: ["fb", "脸书"] },
  { code: "microsoft", name: "Microsoft / Outlook", category: "mail", isHot: false, aliases: ["outlook", "微软"] },
  { code: "amazon", name: "Amazon 亚马逊", category: "shopping", isHot: false, aliases: ["aws", "亚马逊"] },
  { code: "line", name: "LINE", category: "social", isHot: false, aliases: ["连我"] },
  { code: "wechat", name: "WeChat", category: "social", isHot: false, aliases: ["微信"] },
  { code: "steam", name: "Steam", category: "gaming", isHot: false, aliases: ["游戏"] },
  { code: "paypal", name: "PayPal", category: "finance", isHot: false, aliases: ["贝宝"] },
  { code: "binance", name: "Binance 币安", category: "finance", isHot: false, aliases: ["币安"] },
  { code: "uber", name: "Uber", category: "life", isHot: false, aliases: ["优步"] },
  { code: "netflix", name: "Netflix", category: "media", isHot: false, aliases: ["奈飞"] },
  { code: "spotify", name: "Spotify", category: "media", isHot: false, aliases: ["声破天"] },
  { code: "snapchat", name: "Snapchat", category: "social", isHot: false, aliases: ["snap"] },
  { code: "linkedin", name: "LinkedIn 领英", category: "social", isHot: false, aliases: ["领英"] },
  { code: "reddit", name: "Reddit", category: "social", isHot: false, aliases: ["红迪"] },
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
