export type GiftCardBrandKey =
  | "playstation"
  | "xbox"
  | "nintendo"
  | "amazon"
  | "airbnb"
  | "minecraft"
  | "blizzard"
  | "twitch"
  | "google_play"
  | "steam"
  | "netflix"
  | "openai"
  | "roblox"
  | "valorant"
  | "uber"
  | "doordash"
  | "walmart"
  | "shopee"
  | "nordvpn"
  | "flightgift"
  | "discord";

export interface GiftCardDetailProduct {
  id?: string;
  slug?: string | null;
  name: string;
  category?: string | null;
  category_id?: string | null;
  price?: number | null;
  short_description?: string | null;
  description?: string | null;
  detail?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface GiftCardDetailSku {
  sku_title?: string | null;
  sku_code?: string | null;
  price?: number | null;
}

export interface GiftCardUseCaseCategory {
  title: string;
  badge: string;
  items: Array<{ name: string; desc: string }>;
}

export interface GiftCardStep {
  step: string;
  title: string;
  desc: string;
}

export interface GiftCardBrandTheme {
  heroGradient: string;
  heroGlowA: string;
  heroGlowB: string;
  badgeClass: string;
  accentText: string;
  accentBgSoft: string;
  accentBorder: string;
  accentIconBg: string;
  buttonBg: string;
  codeText: string;
  guaranteeBorder: string;
  guaranteeBg: string;
  guaranteeTitle: string;
}

export interface GiftCardBrandProfile {
  key: GiftCardBrandKey;
  brandName: string;
  shortName: string;
  englishBadge: string;
  tagline: string;
  introSummary: (regionLabel: string, countryName: string, currencyCode: string) => string;
  theme: GiftCardBrandTheme;
  codeFormat: {
    title: string;
    subtitle: string;
    sampleCode: string;
    sampleComment: string;
    anatomy: [string, string, string, string];
    promises: [string, string, string];
  };
  officialRedeemUrl: string;
  officialRedeemLabel: string;
  guarantees: Array<{ title: string; desc: string }>;
  highlights: (regionLabel: string, countryName: string) => Array<{
    title: string;
    tag: string;
    desc: string;
  }>;
  useCases: GiftCardUseCaseCategory[];
  deviceTabs: {
    primaryLabel: string;
    secondaryLabel: string;
    primarySteps: (regionLabel: string, countryName: string, currencyCode: string) => GiftCardStep[];
    secondarySteps: (regionLabel: string, countryName: string, currencyCode: string) => GiftCardStep[];
  };
  warnings: (regionLabel: string, countryName: string, currencyCode: string) => Array<{
    title: string;
    desc: string;
  }>;
  crossSell?: {
    title: string;
    subtitle: string;
    href: string;
    buttonLabel: string;
  };
  faqs: (regionLabel: string, countryName: string, currencyCode: string, countryCode?: string) => Array<{
    q: string;
    a: string;
  }>;
  specs: (
    productName: string,
    regionLabel: string,
    countryName: string,
    countryCode: string,
    currencyCode: string,
    denominationText: string,
  ) => Array<[string, string]>;
}

const CATEGORY_ID_TO_BRAND: Record<string, GiftCardBrandKey> = {
  "c99751ab-677e-4f53-8277-5b2f807c35bf": "playstation",
  "1f4a27c2-40fa-4090-8b4d-b5a9ec1d2ccf": "xbox",
  "f0a87d10-889e-4116-aa45-eb2474925b54": "nintendo",
  "76e2c369-05f9-4abb-a29e-3051bed4e0d1": "amazon",
  "235a5c4e-1ea3-47c8-bb07-b1875228b17e": "airbnb",
  "f6e3e7ee-ea6d-4b4d-836b-700c929ac237": "minecraft",
  "dbbcdce7-0101-4310-a860-757c546ce5d9": "blizzard",
  "824c1839-a308-4e3b-8772-fa9f1d9c4f63": "twitch",
  "39ff244a-f2d8-42fe-9a97-2e23f5c4dbf4": "google_play",
  "9efd0f37-28e5-4ba3-8c4e-31c890f51283": "steam",
  "bf057f3c-45ef-4c3a-9c71-1f3cfe313d14": "netflix",
};

const CATEGORY_SLUG_TO_BRAND: Record<string, GiftCardBrandKey> = {
  "playstation-gift-card": "playstation",
  "xbox-gift-card": "xbox",
  "nintendo-gift-card": "nintendo",
  "amazon-gift-card": "amazon",
  "airbnb-gift-card": "airbnb",
  "minecraft-gift-card": "minecraft",
  "blizzard-gift-card": "blizzard",
  "twitch-gift-card": "twitch",
  "google-play-gift-card": "google_play",
  "steam-gift-card": "steam",
  "netflix-gift-card": "netflix",
  "openai-gift-card": "openai",
  "roblox-gift-card": "roblox",
  "valorant-gift-card": "valorant",
  "riot-gift-card": "valorant",
  "uber-gift-card": "uber",
  "uber-eats-gift-card": "uber",
  "doordash-gift-card": "doordash",
  "walmart-gift-card": "walmart",
  "shopee-gift-card": "shopee",
  "nordvpn-gift-card": "nordvpn",
  "flightgift-gift-card": "flightgift",
  "discord-gift-card": "discord",
};

export function resolveGiftCardBrand(
  product: GiftCardDetailProduct | null | undefined,
): GiftCardBrandKey | null {
  if (!product) return null;
  const catId = String(product.category_id ?? product.metadata?.categoryId ?? "").trim();
  if (catId && CATEGORY_ID_TO_BRAND[catId]) return CATEGORY_ID_TO_BRAND[catId];

  const catSlug = String(product.metadata?.categorySlug ?? product.metadata?.category_slug ?? "").toLowerCase();
  if (catSlug && CATEGORY_SLUG_TO_BRAND[catSlug]) return CATEGORY_SLUG_TO_BRAND[catSlug];

  const metaBrand = String(product.metadata?.brand_family ?? "").toLowerCase();
  if (metaBrand && metaBrand in BRAND_PROFILES) return metaBrand as GiftCardBrandKey;

  const id = String(product.id ?? "").toLowerCase();
  const slug = String(product.slug ?? "").toLowerCase();
  const spid = String(product.metadata?.supplier_product_id ?? "").toLowerCase();
  const name = String(product.name ?? "");
  const nameLower = name.toLowerCase();
  const joined = `${id} ${slug} ${spid}`;

  // Avoid catching digital accounts (e.g. Steam/Discord/Twitch accounts under digital-accounts)
  // or AI membership top-ups/accounts (e.g. ChatGPT Plus recharge under ai-membership).
  const catPath = String(product.metadata?.category_path ?? "").toLowerCase();
  const hasExplicitGiftCardWord = /礼品卡|gift\s*card|充值卡/i.test(name);
  const isAiMembershipProduct =
    product.category === "ai-membership" ||
    catPath.startsWith("ai-membership") ||
    id.startsWith("ai-") ||
    slug.startsWith("ai-") ||
    /代充|会员代订|成品号|独享号|共享号/.test(name) ||
    (!hasExplicitGiftCardWord &&
      /(?:chatgpt|openai)/i.test(`${joined} ${nameLower}`) &&
      /(?:^|[\s_-])(?:plus|pro|team)(?:$|[\s_-])|订阅|月卡|年卡/i.test(`${joined} ${nameLower}`));
  const looksLikeGiftCard =
    product.category === "gift-cards" ||
    slug.startsWith("bitrefill-") ||
    id.startsWith("bitrefill-") ||
    Boolean(spid) ||
    /礼品卡|充值卡|点卡|激活码|会员卡|游戏时间卡|gift\s*card/i.test(name);
  const isAccountProduct =
    id.startsWith("dig-") ||
    slug.startsWith("dig-") ||
    catPath.startsWith("digital-accounts") ||
    (!looksLikeGiftCard && (product.category === "digital-accounts" || /账号|成品号|白号|老号/.test(name)));
  if (isAccountProduct) return null;

  if (/playstation|sony-playstation|\bpsn\b/.test(joined) || /playstation|psn/i.test(nameLower)) return "playstation";
  if (/\bxbox\b|xboxlive|xboxhu|xboxsk/.test(joined) || /\bxbox\b|game\s*pass/i.test(nameLower)) return "xbox";
  if (/nintendo/.test(joined) || /nintendo|任天堂|eshop/i.test(nameLower)) return "nintendo";
  if (/amazon/.test(joined) || /amazon|亚马逊/i.test(nameLower)) return "amazon";
  if (/airbnb/.test(joined) || /airbnb|爱彼迎/i.test(nameLower)) return "airbnb";
  if (/minecraft/.test(joined) || /minecraft|我的世界|minecoin/i.test(nameLower)) return "minecraft";
  if (/blizzard|battle_net|battlenet/.test(joined) || /blizzard|battle\.net|暴雪|战网/i.test(nameLower)) return "blizzard";
  if (/bitrefill-twitch|\btwitch-/.test(joined) || (nameLower.includes("twitch") && /礼品卡|充值卡|gift/i.test(name))) return "twitch";
  if (/google-play/.test(joined) || /google\s*play/i.test(nameLower)) return "google_play";
  if (/bitrefill-steam|\bsteam-/.test(joined) || (nameLower.includes("steam") && /礼品卡|充值卡|钱包|gift/i.test(name))) return "steam";
  if (/netflix/.test(joined) || /netflix|奈飞/i.test(nameLower)) return "netflix";

  // OpenAI / ChatGPT gift card: strictly scoped to gift-cards or explicit bitrefill-openai / openai-(gift|card|pin|<region>) slugs;
  // NEVER matches ai-membership ChatGPT recharges, subscriptions, or accounts (even when category is omitted).
  if (
    !isAiMembershipProduct &&
    (
      /(?:^|\s)(?:bitrefill-openai|openai-(?:gift|card|pin|us|usa|uk|gb|eu|ca|au|jp|de|fr|es|it|nl|sg|hk|tw|kr|tr|br|mx|in))(?:-|\s|$)/.test(joined) ||
      (product.category === "gift-cards" && (/openai|chatgpt/i.test(joined) || /openai|chatgpt/i.test(nameLower))) ||
      (/openai|chatgpt/i.test(nameLower) && /礼品卡|充值卡|gift\s*card/i.test(name))
    )
  ) {
    return "openai";
  }
  if (/roblox/.test(joined) || /roblox|罗布乐思|robux/i.test(nameLower)) return "roblox";
  if (/valorant|riot-games|riot-points|league-of-legends/.test(joined) || /valorant|无畏契约|瓦罗兰特|riot\s*(?:pin|points|gift)|拳头点卡/i.test(nameLower)) return "valorant";
  if (/\buber(?:-|$)|uber-eats/.test(joined) || /\buber\b|uber\s*eats|优步/i.test(nameLower)) return "uber";
  if (/doordash/.test(joined) || /doordash|多达外卖/i.test(nameLower)) return "doordash";
  if (/walmart/.test(joined) || /walmart|沃尔玛/i.test(nameLower)) return "walmart";
  if (/shopee/.test(joined) || /shopee|虾皮/i.test(nameLower)) return "shopee";
  if (/nordvpn|nord-vpn/.test(joined) || /nord\s*vpn/i.test(nameLower)) return "nordvpn";
  if (/flightgift|flight-gift/.test(joined) || /flight\s*gift/i.test(nameLower)) return "flightgift";
  if (
    /bitrefill-discord|\bdiscord-(?:nitro|gift|card|us|usa|eu|uk|ca|au)/.test(joined) ||
    (nameLower.includes("discord") && /礼品卡|充值卡|nitro|gift\s*card/i.test(name) && !/账号|成品号|白号|老号/.test(name))
  ) {
    return "discord";
  }

  return null;
}

export function isKoreaGooglePlayProduct(product: GiftCardDetailProduct): boolean {
  const slug = String(product.slug ?? product.metadata?.slug ?? "").trim().toLowerCase();
  const supplierProductId = String(product.metadata?.supplier_product_id ?? "").trim().toLowerCase();
  if (
    slug === "google-play-korea" ||
    slug === "bitrefill-google-play-korea" ||
    supplierProductId === "google-play-korea"
  ) {
    return true;
  }
  return resolveGiftCardBrand(product) === "google_play" && resolveGiftCardRegion(product).code === "KR";
}

export function isResidentRestrictedGiftCard(product: GiftCardDetailProduct): boolean {
  const slug = String(product.slug ?? product.metadata?.slug ?? "").trim().toLowerCase();
  const supplierProductId = String(product.metadata?.supplier_product_id ?? "").trim().toLowerCase();
  if (
    slug === "airbnb-brazil" ||
    slug === "bitrefill-airbnb-brazil" ||
    supplierProductId === "airbnb-brazil"
  ) {
    return true;
  }
  return resolveGiftCardBrand(product) === "airbnb" && resolveGiftCardRegion(product).code === "BR";
}


export interface GiftCardRegionInfo {
  code: string;
  countryName: string;
  regionLabel: string;
  currencyCode: string;
  tierBadge: string;
  regionalTip: string;
}

const COUNTRY_META: Record<string, { zh: string; short: string; currency: string; tier?: "low" | "asia" | "major" | "global" }> = {
  US: { zh: "美国", short: "美区", currency: "USD", tier: "major" },
  HK: { zh: "中国香港", short: "港区", currency: "HKD", tier: "asia" },
  JP: { zh: "日本", short: "日区", currency: "JPY", tier: "asia" },
  TR: { zh: "土耳其", short: "土耳其区", currency: "TRY", tier: "low" },
  GB: { zh: "英国", short: "英区", currency: "GBP", tier: "major" },
  SG: { zh: "新加坡", short: "新加坡区", currency: "SGD", tier: "asia" },
  DE: { zh: "德国", short: "德国区", currency: "EUR", tier: "major" },
  FR: { zh: "法国", short: "法国区", currency: "EUR", tier: "major" },
  CA: { zh: "加拿大", short: "加拿大区", currency: "CAD", tier: "major" },
  AU: { zh: "澳大利亚", short: "澳洲区", currency: "AUD", tier: "major" },
  NZ: { zh: "新西兰", short: "新西兰区", currency: "NZD", tier: "major" },
  ES: { zh: "西班牙", short: "西班牙区", currency: "EUR", tier: "major" },
  IT: { zh: "意大利", short: "意大利区", currency: "EUR", tier: "major" },
  NL: { zh: "荷兰", short: "荷兰区", currency: "EUR", tier: "major" },
  PL: { zh: "波兰", short: "波兰区", currency: "PLN", tier: "low" },
  BR: { zh: "巴西", short: "巴西区", currency: "BRL", tier: "low" },
  MX: { zh: "墨西哥", short: "墨西哥区", currency: "MXN", tier: "low" },
  AR: { zh: "阿根廷", short: "阿根廷区", currency: "ARS", tier: "low" },
  CO: { zh: "哥伦比亚", short: "哥伦比亚区", currency: "COP", tier: "low" },
  IN: { zh: "印度", short: "印度区", currency: "INR", tier: "low" },
  ID: { zh: "印度尼西亚", short: "印尼区", currency: "IDR", tier: "low" },
  ZA: { zh: "南非", short: "南非区", currency: "ZAR", tier: "low" },
  AE: { zh: "阿联酋", short: "阿联酋区", currency: "AED" },
  SA: { zh: "沙特阿拉伯", short: "沙特区", currency: "SAR" },
  KW: { zh: "科威特", short: "科威特区", currency: "USD" },
  QA: { zh: "卡塔尔", short: "卡塔尔区", currency: "USD" },
  LB: { zh: "黎巴嫩", short: "黎巴嫩区", currency: "USD" },
  BH: { zh: "巴林", short: "巴林区", currency: "USD" },
  EG: { zh: "埃及", short: "埃及区", currency: "EGP", tier: "low" },
  TH: { zh: "泰国", short: "泰国区", currency: "THB", tier: "asia" },
  MY: { zh: "马来西亚", short: "马来西亚区", currency: "MYR", tier: "asia" },
  VN: { zh: "越南", short: "越南区", currency: "VND", tier: "low" },
  TW: { zh: "中国台湾", short: "台区", currency: "TWD", tier: "asia" },
  KR: { zh: "韩国", short: "韩区", currency: "KRW", tier: "asia" },
  CH: { zh: "瑞士", short: "瑞士区", currency: "CHF", tier: "major" },
  AT: { zh: "奥地利", short: "奥地利区", currency: "EUR" },
  BE: { zh: "比利时", short: "比利时区", currency: "EUR" },
  IE: { zh: "爱尔兰", short: "爱尔兰区", currency: "EUR" },
  PT: { zh: "葡萄牙", short: "葡萄牙区", currency: "EUR" },
  DK: { zh: "丹麦", short: "丹麦区", currency: "DKK" },
  NO: { zh: "挪威", short: "挪威区", currency: "NOK" },
  SE: { zh: "瑞典", short: "瑞典区", currency: "SEK" },
  FI: { zh: "芬兰", short: "芬兰区", currency: "EUR" },
  CZ: { zh: "捷克", short: "捷克区", currency: "CZK" },
  SK: { zh: "斯洛伐克", short: "斯洛伐克区", currency: "EUR" },
  HU: { zh: "匈牙利", short: "匈牙利区", currency: "HUF" },
  RO: { zh: "罗马尼亚", short: "罗马尼亚区", currency: "RON" },
  HR: { zh: "克罗地亚", short: "克罗地亚区", currency: "EUR" },
  LU: { zh: "卢森堡", short: "卢森堡区", currency: "EUR" },
  CL: { zh: "智利", short: "智利区", currency: "CLP", tier: "low" },
  PE: { zh: "秘鲁", short: "秘鲁区", currency: "PEN", tier: "low" },
  UY: { zh: "乌拉圭", short: "乌拉圭区", currency: "UYU" },
  EU: { zh: "欧洲", short: "欧服 / 欧洲区", currency: "EUR", tier: "major" },
  XI: { zh: "国际通用", short: "国际版", currency: "USD", tier: "global" },
};

export function resolveGiftCardRegion(product: GiftCardDetailProduct): GiftCardRegionInfo {
  const metaCode = String(product.metadata?.country_code ?? "").trim().toUpperCase();
  const regionStr = String(product.metadata?.country_region ?? "");
  const shortDesc = String(product.short_description ?? product.description ?? "");
  const codeMatch =
    (metaCode && COUNTRY_META[metaCode] ? metaCode : null) ||
    regionStr.match(/\(([A-Z]{2})\)/)?.[1] ||
    shortDesc.match(/\(([A-Z]{2})\)/)?.[1] ||
    null;

  let code = codeMatch || "";
  if (!code) {
    const joined = `${product.name} ${product.slug ?? ""} ${product.id ?? ""}`.toLowerCase();
    for (const [k, info] of Object.entries(COUNTRY_META)) {
      if (joined.includes(info.zh) || joined.includes(info.short)) {
        code = k;
        break;
      }
    }
  }
  if (!code) code = "US";

  const info = COUNTRY_META[code] ?? { zh: code, short: `${code}区`, currency: "USD" };
  const faceCurrency =
    String(product.metadata?.face_currency ?? "").trim().toUpperCase() ||
    shortDesc.match(/\b(USD|EUR|GBP|JPY|HKD|TRY|BRL|MXN|CAD|AUD|NZD|SGD|INR|PLN|CHF|SAR|AED|ZAR|EGP|ARS|COP|THB|MYR|TWD|KRW|IDR|VND|NOK|SEK|DKK|CZK|HUF|RON|CLP|PEN|UYU)\b/)?.[1] ||
    info.currency;

  const tierBadge =
    info.tier === "global"
      ? "🌍 国际通用版"
      : info.tier === "low"
        ? "🔥 高性价比低价区"
        : info.tier === "asia"
          ? "⚡ 华人热门主力区"
          : info.tier === "major"
            ? "⭐ 全球热门大区"
            : "🌐 官方原区直供";

  const regionalTip =
    info.tier === "global"
      ? "本商品为国际版官方激活码/点卡，支持主流海外微软/国际服账号自助兑换，免海外双币信用卡。"
      : info.tier === "low"
        ? `${info.zh}区常年具备明显汇率与定价优势，是开通会员、购买数字版大作或日常充值的省钱热门区；兑换前请确认您的账号国家/地区与本卡一致。`
        : info.tier === "asia"
          ? `${info.zh}区拥有完善的中文支持与热门内容库，兑换流畅稳定，深受国内玩家与海外华人用户欢迎。`
          : `本商品为官方正版数字卡密直供，专供${info.zh} (${code}) 区域账号使用，充值入账后按官方规则永久有效。`;

  return {
    code,
    countryName: info.zh,
    regionLabel: info.short,
    currencyCode: faceCurrency,
    tierBadge,
    regionalTip,
  };
}

export function extractGiftCardDenominationText(
  product: GiftCardDetailProduct,
  skus?: GiftCardDetailSku[],
  currencyCode?: string,
): string {
  const validSkus = (skus ?? []).filter((s) => s.sku_title && String(s.sku_title).trim());
  if (validSkus.length === 1) return String(validSkus[0].sku_title).trim();
  if (validSkus.length > 1) {
    const first = String(validSkus[0].sku_title).trim();
    const last = String(validSkus[validSkus.length - 1].sku_title).trim();
    if (first !== last) return `${first} ~ ${last}（共 ${validSkus.length} 档）`;
    return `${first}（共 ${validSkus.length} 档）`;
  }
  const text = `${product.short_description ?? ""} ${product.description ?? ""}`;
  const m = text.match(/面额\s*([0-9.]+\s*-\s*[0-9.]+\s*[A-Z]{3})/);
  if (m) return m[1];
  const m2 = text.match(/(\d+\s*个官方档位\s*\([A-Z]{3}\))/);
  if (m2) return m2[1];
  return currencyCode ? `按右侧所选 ${currencyCode} 规格档位为准` : "按右侧规格选择为准";
}

export const BRAND_PROFILES: Record<GiftCardBrandKey, GiftCardBrandProfile> = {
  playstation: {
    key: "playstation",
    brandName: "PlayStation Store (PSN)",
    shortName: "PSN 礼品卡",
    englishBadge: "PlayStation Official PIN",
    tagline: "官方一手直供 12 位 PSN 兑换码 · 畅买 PS5/PS4 大作与 PS Plus 会员",
    introSummary: (r, c, cur) =>
      `适用于 ${c}区 (${cur}) PlayStation Network 账号钱包充值。免绑海外信用卡、零黑卡封号风险，支持购买 PlayStation Store 数字版游戏、DLC 扩展包及开通/续费 PS Plus 档位会员。`,
    theme: {
      heroGradient: "from-[#00225E] via-[#003791] to-[#0B1D3F]",
      heroGlowA: "bg-blue-400/25",
      heroGlowB: "bg-cyan-400/15",
      badgeClass: "border-blue-300/35 bg-blue-400/15 text-blue-100",
      accentText: "text-[#00439C]",
      accentBgSoft: "bg-blue-50/50",
      accentBorder: "border-blue-200/85",
      accentIconBg: "bg-blue-100 text-[#00439C]",
      buttonBg: "bg-[#00439C] hover:bg-[#00347A]",
      codeText: "text-[#00439C]",
      guaranteeBorder: "border-blue-200/90",
      guaranteeBg: "from-blue-50 via-sky-50/40 to-white",
      guaranteeTitle: "text-blue-900",
    },
    codeFormat: {
      title: "PSN 官方 12 位卡密交付格式说明",
      subtitle: "支付成功后系统自动提取官方库存并派发 12 位数字字母组合兑换码（可在「我的订单」一键复制）：",
      sampleCode: "ABCD-EFGH-JKLM",
      sampleComment: "// PlayStation Store 12 位标准兑换码（示例格式）",
      anatomy: ["① 12 位官方激活码", "② 对应国家/币种锁区", "③ 充入 PSN 电子钱包", "④ 余额永久有效不过期"],
      promises: ["官方一手直供拒绝黑卡", "免海外卡规避 PS 商店拒付", "支持 PS5 / PS4 / 网页端 / PS App"],
    },
    officialRedeemUrl: "https://store.playstation.com/",
    officialRedeemLabel: "前往 PlayStation Store 官网兑换",
    guarantees: [
      { title: "零黑卡防 BAN 机保障", desc: "全部卡密均为官方正版授权一手库存直发，杜绝盗刷黑卡导致的 PSN 账号永久封禁风险。" },
      { title: "7×24h 全自动秒级发码", desc: "支付宝 / 微信 / USDT / 站内余额付款后，系统自动配码并回传卡密至「我的订单」。" },
      { title: "无效码优先核查兜底", desc: "若首次兑换遇到官方提示代码异常，请保留含账号地区和错误提示的完整截图联系客服核验。" },
    ],
    highlights: (r, c) => [
      { title: "免绑海外信用卡", tag: "告别拒付", desc: `无需申请${c}当地银行卡或 PayPal，直接用人民币/余额为您的${r} PSN 钱包充入官方余额。` },
      { title: "PS Plus 会员通用", tag: "一二三档", desc: "钱包入账后可直接开通或续费 PS Plus Essential / Extra / Deluxe 会员，解锁海量二档游戏库。" },
      { title: "多档面额自由叠加", tag: "灵活凑单", desc: "可单买小额补差价，也可多张礼品卡连续充入同一 PSN 钱包，自动累计余额。" },
      { title: "全平台无缝同步", tag: "PS5 / PS4", desc: "在网页端、PS App 或主机端任一入口兑换成功后，余额即刻同步至同账号下的所有设备。" },
      { title: "数字版大作随心购", tag: "预购 & 折扣", desc: "不错过索尼黑五、夏日特卖与新游预购，钱包余额付款秒出库直接下载。" },
      { title: "余额永不过期", tag: "长期保值", desc: "兑换码充入 PlayStation 钱包后长期保留，无需担心到期清零。" },
    ],
    useCases: [
      {
        title: "PS Plus 会员订阅（一/二/三档）",
        badge: "联机 + 会免库",
        items: [
          { name: "PS Plus Essential 一档", desc: "解锁线上多人联机、云存档与每月精选免费游戏" },
          { name: "PS Plus Extra / Deluxe 二三档", desc: "畅玩数百款 3A 大作游戏目录、试玩版与经典游戏库" },
        ],
      },
      {
        title: "PS5 / PS4 独占与热门 3A 大作",
        badge: "特卖折扣必囤",
        items: [
          { name: "索尼第一方与热门新游", desc: "战神、最后生还者、黑神话悟空、蜘蛛侠、艾尔登法环等" },
          { name: "季票 & DLC 扩展内容", desc: "游戏本体扩展包、豪华升级包随时余额秒买" },
        ],
      },
      {
        title: "热门网游内购与虚拟货币",
        badge: "零汇率折损",
        items: [
          { name: "FC Points / NBA 2K VC / COD 点数", desc: "体育与射击年货游戏商城内购直接扣钱包余额" },
          { name: "原神 / 崩铁 / Apex 联机氪金", desc: "主机端绑定账号直接使用对应区 PSN 钱包结算" },
        ],
      },
      {
        title: "跨区低价淘游与语言区优选",
        badge: "玩家省钱秘籍",
        items: [
          { name: "港服 / 日服主力区", desc: "中文版覆盖率高、日系大作首发快、国内下载体验稳" },
          { name: "土区 / 美区 / 阿根廷等热门区", desc: "享受地区差异定价与特惠活动，搭配对应区账号更划算" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "PS5 / PS4 主机端",
      secondaryLabel: "网页端 / PS App",
      primarySteps: (r, c, cur) => [
        { step: "01", title: `核对 PSN 为${r}`, desc: `在主机上登录国家/地区设置为【${c}】的 PlayStation 账号，确保商店货币为 ${cur}。` },
        { step: "02", title: "进入 PlayStation Store", desc: "在主机主界面打开 PlayStation Store，滚动至顶部/左侧菜单选择「兑换代码（Redeem Codes）」。" },
        { step: "03", title: "输入 12 位兑换码", desc: "准确输入从本站「我的订单」获取的 12 位官方卡密（不区分大小写，无需输入连字符）。" },
        { step: "04", title: "确认入账即刻消费", desc: `核对页面显示的 ${cur} 面额无误后点击「兑换」，资金即刻充入 PSN 钱包。` },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: "登录官网或 PS App", desc: `打开 store.playstation.com 或手机 PlayStation App，登录您的【${c}】账号。` },
        { step: "02", title: "打开「兑换代码」入口", desc: "点击页面右上角头像，在下拉菜单中选择「兑换代码（Redeem Code）」。" },
        { step: "03", title: "粘贴 12 位卡密", desc: "直接粘贴订单内复制的 12 位兑换码并点击「继续」。" },
        { step: "04", title: `钱包 ${cur} 余额秒到账`, desc: "确认金额并点击兑换，余额实时同步至您的 PS5 / PS4 主机。" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 严格锁区（不支持跨服兑换）", desc: `本商品为【${c} / ${cur}】专用 PSN 礼品卡，仅限注册地区为${c}的 PlayStation 账号使用。港服、美服、日服、土服彼此完全隔离，跨区购买无法兑换且不支持退换。` },
      { title: "2. 请注意 PSN 钱包上限", desc: "索尼官方对各地区 PSN 钱包余额设有单账号存储上限（如美区常见上限为 $250 等），大额连充前请先查看当前钱包剩余空间。" },
      { title: "3. 一次性数字卡密切勿泄露", desc: "卡密发出后请尽快兑换到本人账号，切勿截图发给他人或在不明代充群粘贴，避免被盗用。" },
    ],
    faqs: (r, c, cur) => [
      { q: `我的港服/国行账号可以兑换这张${r} PSN 礼品卡吗？`, a: `不可以。PSN 礼品卡严格绑定账号注册时选定的国家/地区，本卡仅限【${c} (${cur})】账号兑换。如果您的账号属于其他区，请返回 PlayStation 分类选择对应国家的商品。` },
      { q: "充进钱包的余额可以直接开 PS Plus 会员吗？", a: "可以！只要钱包余额大于等于所选 PS Plus 套餐价格，结账时直接选择使用钱包余额支付即可。部分地区开通自动续费时可能需要账号里已有绑定支付方式或按季/年购入。" },
      { q: "为什么网页兑换时偶尔提示「发生错误」？", a: "通常是浏览器网络环境波动或频繁重试触发索尼短暂频控。建议改用 PS5/PS4 主机端或手机 PS App 兑换，或切换纯净网络并等待 15 分钟后再试。" },
      { q: "买多张卡密可以叠加到同一个账号吗？", a: "完全支持！只要不超过该地区 PSN 钱包总额上限，您可以分多次购入并逐张兑换累计余额。" },
      { q: "付款后多久能拿到兑换码？", a: "本站官方正版卡密库全自动直发，付款成功后通常数秒至几十秒内即可自动发放卡密，可在支付成功页和「我的订单」随时查看。" },
      { q: "遇到提示「代码无效」或「已被使用」怎么售后？", a: "请第一时间截取包含「您的 PSN 账号地区显示 + 输入错误提示」的完整屏幕截图，并附上订单号点击下方在线客服，我们将立即核查官方发码凭证为您处理。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用账号地区", `${c} (${code}) — 仅限${r} PlayStation Network 账号`],
      ["可选规格 / 面额", denom],
      ["交付格式", "12 位 PlayStation 官方数字兑换码（PIN），支付后系统自动发放"],
      ["支持设备", "PlayStation 5 / PlayStation 4 / 网页端 Store / PlayStation App"],
      ["售后保障", "官方一手正版直供；一次性卡密发出后不支持无理由退换，异常码凭证核实兜底"],
    ],
  },

  xbox: {
    key: "xbox",
    brandName: "Xbox / Game Pass",
    shortName: "Xbox 礼品卡",
    englishBadge: "Xbox & Microsoft Official 25-Digit PIN",
    tagline: "微软官方 25 位兑换码 · 畅享 Xbox Game Pass 与微软商店千款大作",
    introSummary: (r, c, cur) =>
      `适用于 ${c}区 (${cur}) 微软 / Xbox 账号余额充值或对应区域 Xbox Game Pass 会员兑换。支持 Xbox Series X|S、Xbox One 及 Windows PC 微软商店双端消费，官方直供不封号。`,
    theme: {
      heroGradient: "from-[#0A4D16] via-[#107C10] to-[#082E10]",
      heroGlowA: "bg-emerald-400/25",
      heroGlowB: "bg-lime-400/15",
      badgeClass: "border-emerald-300/35 bg-emerald-400/15 text-emerald-100",
      accentText: "text-[#107C10]",
      accentBgSoft: "bg-emerald-50/50",
      accentBorder: "border-emerald-200/85",
      accentIconBg: "bg-emerald-100 text-[#107C10]",
      buttonBg: "bg-[#107C10] hover:bg-[#0D660D]",
      codeText: "text-[#107C10]",
      guaranteeBorder: "border-emerald-200/90",
      guaranteeBg: "from-emerald-50 via-green-50/40 to-white",
      guaranteeTitle: "text-emerald-900",
    },
    codeFormat: {
      title: "Xbox / Microsoft 25 位官方卡密交付格式",
      subtitle: "付款完成后系统全自动直发微软官方 25 位 5×5 字符兑换码（支持网页端一键粘贴兑换）：",
      sampleCode: "XXXXX-XXXXX-XXXXX-XXXXX-XXXXX",
      sampleComment: "// Microsoft / Xbox 25 位标准官方兑换码（示例格式）",
      anatomy: ["① 25 位微软官方代码", "② 自动对应区域与档位", "③ PC 与 Xbox 主机双端通用", "④ 余额永不过期 / 会员即刻生效"],
      promises: ["微软正规通道杜绝黑卡封号", "免绑外币信用卡轻松消费", "7×24h 支付后秒级自动发码"],
    },
    officialRedeemUrl: "https://redeem.microsoft.com/",
    officialRedeemLabel: "前往微软官方兑换页",
    guarantees: [
      { title: "官方正版库存直供", desc: "全部卡密均为官方正版一手直供库存，绝非黑卡/盗刷代购，保护您的微软主号长期安全。" },
      { title: "主机 + PC 跨端畅玩", desc: "充入微软余额或开通 XGP 会员后，Xbox Series X|S 与 Windows 11/10 Xbox App 同步可用。" },
      { title: "售后核查极速响应", desc: "若兑换遇到报错，请保留完整报错页面截图与订单号联系在线客服，第一时间核实处理。" },
    ],
    highlights: (r, c) => [
      { title: "支持 XGP 会员体系", tag: "海量游戏库", desc: "支持购买/续费 Xbox Game Pass（含 Ultimate / Premium / Essential / Core 等对应档位）或余额抵扣。" },
      { title: "免绑海外银行卡", tag: "无风控拒付", desc: `无需准备${c}本地信用卡，支付宝 / 微信 / USDT / 余额直接购买，即刻拿到 25 位官方码。` },
      { title: "Xbox & PC 双端通用", tag: "Play Anywhere", desc: "微软生态余额与 XGP 终极会员可同时用于主机端与 PC 端微软商店购买游戏及扩展内容。" },
      { title: "热门低价区覆盖全", tag: "土区 / 巴西 / 印度", desc: "同步覆盖美/港/日主流大区及土耳其、巴西、印度、墨西哥、哥伦比亚等高性价比热门区。" },
      { title: "官方一键网页兑换", tag: "30 秒完成", desc: "无需繁琐操作，打开 redeem.microsoft.com 粘贴 25 位兑换码即可立即生效。" },
      { title: "7×24h 自动发码", tag: "即买即玩", desc: "全天无休自动实时直发，深夜想开黑买游戏或续费 XGP 也能秒到账。" },
    ],
    useCases: [
      {
        title: "Xbox Game Pass 会员畅玩",
        badge: "首发即入库",
        items: [
          { name: "XGP Ultimate / Premium / Essential", desc: "畅玩数百款主机与 PC 精品大作、EA Play 及联机权限" },
          { name: "微软第一方大作首发直玩", desc: "使命召唤、极限竞速、光环、星空、夺宝奇兵等首发畅玩" },
        ],
      },
      {
        title: "Microsoft Store 买断大作 & DLC",
        badge: "史低特卖必备",
        items: [
          { name: "Xbox Series X|S / One 数字游戏", desc: "GTA、荒野大镖客、赛博朋克 2077、艾尔登法环等随时入库" },
          { name: "游戏通行证与扩展包", desc: "各类赛季通行证、皮肤礼包和 DLC 直接扣微软余额" },
        ],
      },
      {
        title: "Windows PC 应用与游戏内购",
        badge: "PC 玩家适用",
        items: [
          { name: "PC 端 Xbox App 游戏", desc: "余额充入微软账号后可直接购买 PC 版正版游戏与 Minecraft 点数" },
          { name: "微软商店正版软件", desc: "支持对应区域 Microsoft Store 内的付费应用与工具" },
        ],
      },
      {
        title: "热门高性价比区域优势",
        badge: "玩家精选",
        items: [
          { name: "美区 / 港区 / 日区", desc: "兑换门槛低、网络适配友好、长期稳定续费首选" },
          { name: "土耳其 / 巴西 / 印度 / 墨西哥区", desc: "低价区性价比突出，兑换时请务必匹配对应区域账号与网络环境" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "网页端兑换（推荐）",
      secondaryLabel: "Xbox 主机 / PC App",
      primarySteps: (r, c, cur) => [
        { step: "01", title: "确认微软账号区域", desc: `在 account.microsoft.com 确认您的账号国家/地区已设置为【${c}】（低价区建议配合同区纯净网络）。` },
        { step: "02", title: "打开微软官方兑换页", desc: "浏览器访问 redeem.microsoft.com 并登录需要充值或开通会员的 Microsoft 账号。" },
        { step: "03", title: "粘贴 25 位官方卡密", desc: "将本站「我的订单」内复制的 25 位兑换码粘贴进输入框并点击「下一步」。" },
        { step: "04", title: `核对 ${cur} 权益并确认`, desc: "核对页面显示的金额或 XGP 会员时长无误后点击「确认」，余额/会员立即到账。" },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: "打开 Store 商店", desc: `在 Xbox 主机按西瓜键打开「Store」，或在 Windows 打开「Xbox App」并登录【${c}】账号。` },
        { step: "02", title: "进入「兑换（Redeem）」", desc: "在左侧导航栏或右上角头像菜单中点击「兑换代码」。" },
        { step: "03", title: "输入 25 位激活码", desc: "依次输入 25 位卡密，系统会自动识别对应面额或 Game Pass 套餐。" },
        { step: "04", title: `完成 ${cur} 充值生效`, desc: "确认后账户余额或会员期限立即更新，马上可下载游戏。" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 严格匹配区域（特别是低价区网络要求）", desc: `本卡密仅限【${c} (${cur})】区域使用。微软对土耳其、巴西、阿根廷、印度等低价区实行严格地域校验，兑换此类区域代码时请确保账号地区与当前网络 IP 均与目标区一致。` },
      { title: "2. 区分「余额礼品卡」与「Game Pass 会员卡」", desc: "下单前请看清商品名称与右侧 SKU 档位：标注 Game Pass 的为会员时长卡，标注面额的为微软商店余额卡；若当前已有其他未到期 XGP 套餐，叠加规则以微软官方换算为准。" },
      { title: "3. 一次性官方 PIN 码售出不退", desc: "25 位兑换码一经系统发出无法回收，请勿泄露给他人，购买前请再次核对账号与所需地区。" },
    ],
    faqs: (r, c, cur) => [
      { q: "兑换时提示「此代码是在其他地区购买的 / Check the instructions」怎么办？", a: `这是微软检测到您当前账号区域或网络 IP 与【${c}】不一致。请先在微软账户个人资料将国家/地区改为【${c}】，并切换至对应地区的干净网络后打开浏览器无痕窗口访问 redeem.microsoft.com 重新兑换。` },
      { q: "余额礼品卡可以在 Windows 电脑上用吗？", a: "可以！Xbox 礼品卡充入的是您的 Microsoft 微软账户对应区域余额，在 Xbox 主机和 Windows 微软商店 / Xbox App 上完全通用。" },
      { q: "Xbox Game Pass Essential / Premium / Ultimate 有什么区别？", a: "Essential（原 Core）侧重主机联机与精选库；Premium/Standard 提供更丰富的主机游戏库；Ultimate 终极版则一站包含主机 + PC 全游戏库、首发大作、EA Play 与云游戏。" },
      { q: "兑换会员卡时微软要求绑定备用支付方式怎么办？", a: "部分区域订阅类代码兑换时，微软可能会询问是否开启定期账单（Recurring Billing），一般可在页面选择取消/跳过自动续费，或按微软页面提示完善对应区账单地址。" },
      { q: "余额充进去会过期吗？", a: "正规 Xbox 礼品卡兑换入微软账户后余额永久有效，不会过期；而标注月数的 Game Pass 会员卡兑换后则从当天起按对应月数计时。" },
      { q: "卡密遇到异常如何联系售后？", a: "请完整截取 redeem.microsoft.com 的错误提示（包含具体报错英文/中文代码），携带订单号联系在线客服，我们会迅速核验官方发码流水并为您处理。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用账号地区", `${c} (${code}) — 仅限${r} Microsoft / Xbox 账号`],
      ["可选规格 / 面额", denom],
      ["交付格式", "25 位 Microsoft / Xbox 官方数字兑换码（PIN），支付后自动发码"],
      ["支持平台", "Xbox Series X|S / Xbox One / Windows PC / redeem.microsoft.com"],
      ["售后保障", "官方直供零黑卡风险；一次性卡密发出后不支持无理由退换，异常码可核查兜底"],
    ],
  },

  nintendo: {
    key: "nintendo",
    brandName: "Nintendo eShop",
    shortName: "任天堂 eShop 卡",
    englishBadge: "Nintendo eShop 16-Digit Official PIN",
    tagline: "任天堂官方 16 位点卡 · Switch 买游戏、任亏券与 Switch Online 会员必备",
    introSummary: (r, c, cur) =>
      `适用于 ${c}区 (${cur}) Nintendo Account eShop 余额充值或 Switch Online 联机会员激活。杜绝黑卡 BAN 机隐患，轻松购入任亏券、第一方独占大作与 DLC，支持 Switch 全系列主机及网页端兑换。`,
    theme: {
      heroGradient: "from-[#99000B] via-[#D80010] to-[#5B0008]",
      heroGlowA: "bg-red-400/25",
      heroGlowB: "bg-rose-400/15",
      badgeClass: "border-red-300/35 bg-red-400/15 text-red-100",
      accentText: "text-[#D80010]",
      accentBgSoft: "bg-red-50/45",
      accentBorder: "border-red-200/85",
      accentIconBg: "bg-red-100 text-[#D80010]",
      buttonBg: "bg-[#D80010] hover:bg-[#B8000E]",
      codeText: "text-[#C80010]",
      guaranteeBorder: "border-red-200/90",
      guaranteeBg: "from-red-50 via-rose-50/35 to-white",
      guaranteeTitle: "text-red-900",
    },
    codeFormat: {
      title: "任天堂官方 16 位 eShop 兑换码交付格式",
      subtitle: "下单付款后系统实时直发 16 位任天堂官方下载/充值序列号（通常以 B/C/E 开头）：",
      sampleCode: "B0XX-XXXX-XXXX-XXXX",
      sampleComment: "// Nintendo eShop 16 位官方兑换码（示例格式）",
      anatomy: ["① 16 位官方序列号", "② 零黑卡不 BAN 主机", "③ 自动匹配同区 eShop", "④ 余额入账无过期时间"],
      promises: ["坚决拒绝低价黑卡保护主机", "免外币卡/PayPal 直接买游戏", "支持 Switch / Switch 2 / 网页端"],
    },
    officialRedeemUrl: "https://ec.nintendo.com/redeem/",
    officialRedeemLabel: "前往任天堂官方兑换页",
    guarantees: [
      { title: "拒绝黑卡 · 守护主机安全", desc: "任天堂对黑卡盗刷打击极严（直接 BAN 号甚至 BAN 机）。本站 100% 正规持牌渠道直供，安心充主号。" },
      { title: "即买即得 · 7×24h 自动发码", desc: "支付成功后几秒至几十秒自动出码，新游发售零点抢先预载不用等人工。" },
      { title: "无忧售后 · 流水可追溯", desc: "若遇无法兑换情况，保留 Switch 报错代码截图与订单号联系客服，核实官方发码流水后妥善处理。" },
    ],
    highlights: (r, c) => [
      { title: "100% 正规白卡", tag: "拒绝 BAN 机", desc: "每一张 eShop 点卡均由正规海外渠道实时直供，远离淘宝低价黑卡带来的封号/封机隐患。" },
      { title: "任亏券 & 大作必备", tag: "买一换二更省", desc: "港服/日服/美服余额可直接购买任天堂游戏兑换券（任亏券），换两款第一方大作立省数百元。" },
      { title: "支持 Switch Online 会员", tag: "联机 & 云存档", desc: "可用余额开通或直接选购 Switch Online 会员卡，畅玩动森、喷射战士、马车联机与云备份。" },
      { title: "免绑海外信用卡", tag: "无拒付限制", desc: `无需申请${c}本地信用卡或解决 PayPal 锁区问题，输入 16 位代码余额即刻到账。` },
      { title: "主机 & 网页双端兑换", tag: "操作超简单", desc: "支持在 Switch 主机 eShop 或电脑/手机访问 ec.nintendo.com/redeem 快速粘贴兑换。" },
      { title: "覆盖 23 国热门服", tag: "港/日/美/巴齐全", desc: "一键切换港服、日服、美服、巴西低价区与欧服，满足不同服淘史低游戏需求。" },
    ],
    useCases: [
      {
        title: "任天堂第一方大作 & 任亏券",
        badge: "Switch 必玩",
        items: [
          { name: "塞尔达 / 马里奥 / 宝可梦 / 动森", desc: "数字版首发零点开玩，省去插拔卡带烦恼" },
          { name: "任天堂游戏兑换券（任亏券）", desc: "配合 Switch Online 会员，用余额买券兑换两款第一方神作超划算" },
        ],
      },
      {
        title: "Nintendo Switch Online 会员",
        badge: "联机刚需",
        items: [
          { name: "个人 / 家庭联机会员", desc: "畅玩斯普拉遁、马里奥赛车、大乱斗全球联机与云存档保护" },
          { name: "扩充包（含 N64 / GBA 经典库）", desc: "解锁怀旧经典游戏库与多款第一方 DLC 免费畅玩" },
        ],
      },
      {
        title: "eShop 史低特卖 & 独立精品",
        badge: "淘游党最爱",
        items: [
          { name: "巴西 / 墨西哥 / 波兰低价服", desc: "独立游戏与第三方大作常年史低价，搭配同区点卡省上加省" },
          { name: "港服 / 日服中文独占", desc: "中文版覆盖率最高，日系 RPG、乙女与二次元大作同步首发" },
        ],
      },
      {
        title: "DLC 扩充票与游戏内购",
        badge: "无缝直买",
        items: [
          { name: "宝可梦 / 异度神剑 / 火焰纹章 DLC", desc: "直接在对应游戏所属区 eShop 用余额购入扩充票" },
          { name: "堡垒之夜 / Apex / 独立小品", desc: "eShop 余额零门槛结账，无需反复输卡号" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "Switch 主机兑换",
      secondaryLabel: "手机 / 电脑网页兑换",
      primarySteps: (r, c, cur) => [
        { step: "01", title: `确认账号地区为【${c}】`, desc: `先在 accounts.nintendo.com 确认您的 Nintendo Account 国家/地区为【${c}】（注意：有余额时无法直接换区）。` },
        { step: "02", title: "进入主机 Nintendo eShop", desc: "在 Switch 主界面点击橙色购物袋图标进入 eShop，选择对应账号登录。" },
        { step: "03", title: "点击「输入序号（Enter Code）」", desc: "在左侧菜单最下方选择「输入序号 / Redeem Code」，输入本站发放的 16 位官方卡密。" },
        { step: "04", title: `确认 ${cur} 余额/会员入账`, desc: "核对金额或会员信息并点击确认，余额即刻到账，马上可以选购心仪大作。" },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: "访问官方网页兑换站", desc: `手机或电脑打开 ec.nintendo.com/redeem 并登录地区为【${c}】的任天堂账号。` },
        { step: "02", title: "粘贴 16 位官方卡密", desc: "直接复制本站订单里的 16 位兑换码粘贴进输入框，免去手柄逐字输入的麻烦。" },
        { step: "03", title: "点击下一步核验", desc: `系统将展示对应的 ${cur} 充值金额或 Switch Online 会员时长。` },
        { step: "04", title: "秒同步至 Switch 主机", desc: "点击确认后即刻入账，打开 Switch eShop 即可看到更新后的余额。" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 严格区分区服 & 换区清零提醒", desc: `本卡密仅限账号国家设置为【${c} (${cur})】的 Nintendo Account 使用。特别提醒：当账户内留有未花完的余额时，任天堂不允许随意切换国家/地区（或切换可能提示需清空余额），建议按需选购合适面额。` },
      { title: "2. 国行腾讯版 Switch 不适用", desc: "腾讯国行未解锁主机无法连接海外 Nintendo eShop，本商品仅适用于日版、港版、美版、欧版等海外版 Switch 主机及海外任天堂账号。" },
      { title: "3. 区分「余额点卡」与「Switch Online 会员卡」", desc: "下单前请确认商品标题：标有 Switch Online 的为联机会员兑换码，标有 eShop 面额的为商店余额卡。" },
    ],
    faqs: (r, c, cur, code) => {
      const isUsRegion = String(code ?? "").trim().toUpperCase() === "US";
      return [
        {
          q: isUsRegion
            ? "我的账号目前在其他区服，可以改区到美服再兑换吗？"
            : `我的任天堂账号目前在其他区服，可以改区到${r}再兑换吗？`,
          a: `前提是您的账号当前余额必须为 0 且没有开启自动续费订阅。若余额为 0，可先去 accounts.nintendo.com 将国家/地区改为【${c}】，再使用本【${r}】点卡充值。`,
        },
        { q: "会买到黑卡导致我的 Switch 被 BAN 机吗？", a: "绝对不会。本站全系采用官方正版一手数字卡密库存直发，每笔订单均有完整官方发码流水可追溯，彻底杜绝黑卡风险。" },
        { q: "为什么买任亏券的时候还是无法结账？", a: "购买「任天堂游戏兑换券（任亏券）」需要账号本身处于 Nintendo Switch Online 付费会员有效期内（7 天免费试用不含在内），请先开通正式会员再用余额买券。" },
        isUsRegion
          ? {
              q: "美服买游戏怎么避开消费税？",
              a: "如果使用美服 eShop 账号，在结账要求填写邮编（ZIP Code）时，填写美国免税州邮编（如俄勒冈 97201、特拉华 19801、新罕布什尔 03101）即可享受 0 消费税。",
            }
          : {
              q: `${r} eShop 账号地区与结账需要注意什么？`,
              a: `本商品仅适用于国家/地区设置为【${c}】、结算币种为 ${cur} 的 Nintendo Account 账号。兑换及购游前请先在 accounts.nintendo.com 核对账号国家/地区与本卡密所属区域（${r}）完全一致，并按当地商店规则完成结账。`,
            },
        { q: "充值卡有使用期限吗？", a: "建议收到卡密后第一时间兑换入账；一旦充入 Nintendo eShop 账户余额后，余额长期有效不过期。" },
        { q: "兑换提示错误代码（如 2813-xxxx）怎么办？", a: "多数情况是账号地区与点卡地区不符（如用日服号兑港服卡）。请先核对 accounts.nintendo.com 地区设置；若地区完全一致仍报错，请拍照保留完整报错代码联系客服核查。" },
      ];
    },
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用账号地区", `${c} (${code}) — 仅限${r} Nintendo Account 账号`],
      ["可选规格 / 面额", denom],
      ["交付格式", "16 位任天堂官方 eShop 兑换码（PIN），付款后自动秒发"],
      ["支持主机", "海外版 Nintendo Switch / Switch OLED / Switch Lite / Switch 2（国行不适用）"],
      ["售后保障", "100% 正规白卡杜绝 BAN 机；一次性卡密发出后不支持无理由退换，异常可核实兜底"],
    ],
  },

  amazon: {
    key: "amazon",
    brandName: "Amazon 亚马逊",
    shortName: "亚马逊礼品卡",
    englishBadge: "Amazon Official Claim Code",
    tagline: "亚马逊官方礼品卡 Claim Code · 跨境海淘购物、Kindle 电子书与 Prime 会员首选",
    introSummary: (r, c, cur) =>
      `适用于 ${c}站 (${cur}) 亚马逊官网余额充值（或对应区域 Prime 会员）。免绑海外双币卡、无砍单拒付烦恼，充入 Gift Card Balance 后下单直抵货款与运费，支持全站自营及第三方商品。`,
    theme: {
      heroGradient: "from-[#131921] via-[#232F3E] to-[#1A202C]",
      heroGlowA: "bg-amber-400/25",
      heroGlowB: "bg-orange-500/20",
      badgeClass: "border-amber-300/35 bg-amber-400/15 text-amber-100",
      accentText: "text-amber-700",
      accentBgSoft: "bg-amber-50/50",
      accentBorder: "border-amber-200/85",
      accentIconBg: "bg-amber-100 text-amber-700",
      buttonBg: "bg-[#E47911] hover:bg-[#C9680B]",
      codeText: "text-amber-800",
      guaranteeBorder: "border-amber-200/90",
      guaranteeBg: "from-amber-50 via-orange-50/40 to-white",
      guaranteeTitle: "text-amber-950",
    },
    codeFormat: {
      title: "Amazon 官方 Claim Code 交付格式说明",
      subtitle: "支付成功后系统自动向正规渠道直供亚马逊官方 14 位礼品卡兑换码（Claim Code）：",
      sampleCode: "XXXX-XXXXXX-XXXX",
      sampleComment: "// Amazon Gift Card Claim Code 标准兑换格式（示例）",
      anatomy: ["① 14 位官方 Claim Code", "② 严格对应站点域名", "③ 充入 Gift Card Balance", "④ 余额长期有效自动抵扣"],
      promises: ["正规实体/数字授权渠道货源", "大幅降低新卡海淘风控砍单率", "下单秒发可随时查询复制"],
    },
    officialRedeemUrl: "https://www.amazon.co.jp/gc/redeem",
    officialRedeemLabel: "参考亚马逊礼品卡兑换入口（按所购站点域名访问）",
    guarantees: [
      { title: "纯净白卡货源防封号", desc: "亚马逊对来路不明的廉价黑卡/礼品卡极其敏感。本站全部采用官方正版一手库存直供，保障买家账户信誉。" },
      { title: "免海外信用卡海淘", desc: "无需准备多币种外卡、无需担心银行风控拒付或外汇入账延迟，直接抵扣站点本币消费。" },
      { title: "自动发码 + 凭证核查", desc: "付款后自动出码，若遇站点兑换报错请第一时间保留完整截图联系客服核查。" },
    ],
    highlights: (r, c) => [
      { title: "日亚 / 德亚 / 新亚等 10 站", tag: "海淘热门站点", desc: `本卡专用于${c}亚马逊官方站点，满足日淘动漫手办数码、欧淘母婴厨具、海外直邮等多元消费。` },
      { title: "实物 + 数字商品通用", tag: "全站抵扣", desc: "余额可用于亚马逊自营与第三方实物海淘、Kindle 电子书、数字游戏代码及数字影音消费。" },
      { title: "多张叠加灵活结算", tag: "按需凑单", desc: "支持多张礼品卡连续充入账户余额，结账时自动抵扣商品价、国际运费及预估税费。" },
      { title: "远离黑卡冻结风险", tag: "官方直供", desc: "杜绝来源不明的低价代充/黑卡，守护您的亚马逊账号和历史订单安全。" },
      { title: "有效期超长省心", tag: "长期保值", desc: "亚马逊多数站点礼品卡余额有效期长达 10 年甚至永久有效（以对应站点官方条款为准）。" },
      { title: "7×24h 自动发码", tag: "抢购秒下单", desc: "遇到 Prime Day、黑五限时秒杀无需等人工发卡，支付完成秒提 Claim Code。" },
    ],
    useCases: [
      {
        title: "日亚 / 德亚 / 澳亚海淘好物",
        badge: "跨境购物主力",
        items: [
          { name: "数码 3C / 动漫周边 / 美妆药妆", desc: "日本站 amazon.co.jp 买手办、CD、日系护肤与电子产品超方便" },
          { name: "欧洲精品厨具 / 保健品 / 服饰", desc: "德国、西班牙、新加坡、澳洲站点官方直邮或转运无忧" },
        ],
      },
      {
        title: "Kindle 电子书 & 数字内容",
        badge: "秒买秒看",
        items: [
          { name: "外文原版书 / 日文漫画轻小说", desc: "日亚等站点 Kindle 商店余额直扣，免绑外卡轻松购书" },
          { name: "数字软件 / 电子版内容", desc: "站点内支持余额结算的数字出版物与正版软件" },
        ],
      },
      {
        title: "留学生 & 海外华人日常采购",
        badge: "生活日用",
        items: [
          { name: "留学教材 / 宿舍日用 / 家电", desc: "在德国、澳洲、日本、新加坡等地留学的日常网购刚需" },
          { name: "亲友送礼 / 节日心意卡", desc: "直接将礼品卡发给当地亲友，自由选购心仪商品" },
        ],
      },
      {
        title: "大促秒杀 & 余额提前蓄水",
        badge: "抢购不掉链",
        items: [
          { name: "Prime Day / 黑五 / 年末大促", desc: "提前充入 Gift Card Balance，抢购结账快人一步" },
          { name: "Amazon Prime 会员", desc: "印度等站点亦提供官方 Prime 会员订阅卡，享免邮与 Prime Video" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "网页端兑换",
      secondaryLabel: "Amazon App 兑换",
      primarySteps: (r, c, cur) => [
        { step: "01", title: `访问【${c}】亚马逊官网`, desc: `请务必打开对应国家的亚马逊独立域名（如日本站 amazon.co.jp、德国站 amazon.de、新加坡站 amazon.sg 等）。` },
        { step: "02", title: "进入 Gift Cards 兑换页", desc: "登录后点击顶部「Account & Lists」→「Gift cards」→「Redeem a Gift Card」。" },
        { step: "03", title: "粘贴官方 Claim Code", desc: "复制本站「我的订单」发放的兑换码，粘贴进输入框后点击「Apply to your balance」。" },
        { step: "04", title: `${cur} 余额入账即可下单`, desc: "页面提示余额已到账后，购物结账时勾选「Use your Gift Card Balance」自动抵扣。" },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: `切换 App 国家至【${c}】`, desc: "打开 Amazon Shopping App，在底部菜单或设置里确认当前国家/地区与币种为对应站点。" },
        { step: "02", title: "进入账户 → 管理礼品卡余额", desc: "点击「Your Account」→「Manage gift card balance」→「Redeem another gift card」。" },
        { step: "03", title: "输入官方 Claim Code", desc: "粘贴卡密点击「Apply to your balance」，系统实时入账。" },
        { step: "04", title: `使用 ${cur} 余额结账`, desc: "选购商品结算时将自动优先使用您的礼品卡余额。" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 严格区分亚马逊各国家独立站点！", desc: `亚马逊不同国家网站账号/余额彼此完全独立。本卡仅限【${c}站 (${cur})】使用，无法在美亚 amazon.com 或其他国家站点兑换，请务必核对商品标题中的站点域名！` },
      { title: "2. 新注册亚马逊账号请勿一次性大额充值", desc: "亚马逊风控系统对刚注册的新号立刻充入大额礼品卡并下单高价值电子产品极其敏感。建议养号并绑定真实收货信息后，先小额试单再逐步增加消费金额。" },
      { title: "3. 严禁用于购买其他礼品卡", desc: "根据亚马逊官方规则，Gift Card Balance 余额通常不能用来再次购买亚马逊或第三方品牌礼品卡。" },
    ],
    faqs: (r, c, cur) => [
      { q: `这张${r}亚马逊礼品卡可以在美亚 amazon.com 用吗？`, a: `不可以！亚马逊各国家站点余额不互通。本商品仅限【${c} (${cur})】对应站点使用（例如日亚仅限 amazon.co.jp，德亚仅限 amazon.de）。` },
      { q: "为什么买亚马逊卡特别强调不要贪图 6 折/7 折低价卡？", a: "市面上明显低于面值汇率太多的亚马逊卡几乎都是盗刷信用卡购买的黑卡，充入账号后极易被亚马逊直接锁号并清零余额。本站采用正规持牌通道原价直供，保障账号安全。" },
      { q: "新注册的日亚/德亚账号充值安全吗？", a: "请先用稳定纯净的网络注册并完善账单/收货地址，建议首单先小额充值试买普通日用品，切勿刚注册几分钟就连续充入数张大额礼品卡。" },
      { q: "余额用不完会过期吗？", a: "日本站、德国站等主流站点礼品卡余额通常具有长达 10 年或永久有效期（具体以对应站点官方条款为准），本次未花完的余额会自动留在账户下次抵扣。" },
      { q: "礼品卡余额可以抵扣国际运费和进口税吗？", a: "可以！在支持直邮中国的商品结账时，Gift Card Balance 会自动连同商品价格、运费及预估税费一并抵扣。" },
      { q: "如果兑换码提示无法使用怎么处理？", a: "请第一时间确认您访问的是否为对应国家站点域名，并保留包含站点 URL 与报错提示的完整截图联系在线客服核查。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用亚马逊站点", `${c} (${code}) 专属站点 — 仅限该国独立域名兑换`],
      ["可选规格 / 面额", denom],
      ["交付格式", "Amazon 官方数字 Claim Code（PIN），付款后自动发放"],
      ["适用商品", "对应站点实物海淘、Kindle 电子书、数字内容及运费税费抵扣"],
      ["售后保障", "正规白卡渠道防封号；一次性兑换码发出后不支持无理由退换"],
    ],
  },

  airbnb: {
    key: "airbnb",
    brandName: "Airbnb 爱彼迎",
    shortName: "Airbnb 礼品卡",
    englishBadge: "Airbnb Official Travel Gift Card",
    tagline: "爱彼迎全球民宿 & 体验官方礼品卡 · 余额永不过期 · 支持多张叠加预订",
    introSummary: (r, c, cur) =>
      `适用于 ${c}区 (${cur}) Airbnb 账户余额充值。出境自由行、海外留学过渡住宿与商旅出差神器，无需担心国内双币卡境外验证失败，充入账户后永不过期且支持多张叠加支付房费。`,
    theme: {
      heroGradient: "from-[#9F1239] via-[#E11D48] to-[#881337]",
      heroGlowA: "bg-rose-400/25",
      heroGlowB: "bg-pink-400/20",
      badgeClass: "border-rose-300/35 bg-rose-400/15 text-rose-100",
      accentText: "text-[#E11D48]",
      accentBgSoft: "bg-rose-50/45",
      accentBorder: "border-rose-200/85",
      accentIconBg: "bg-rose-100 text-[#E11D48]",
      buttonBg: "bg-[#E11D48] hover:bg-[#BE123C]",
      codeText: "text-[#BE123C]",
      guaranteeBorder: "border-rose-200/90",
      guaranteeBg: "from-rose-50 via-pink-50/35 to-white",
      guaranteeTitle: "text-rose-900",
    },
    codeFormat: {
      title: "Airbnb 官方礼品卡 PIN 码交付格式说明",
      subtitle: "支付完成后系统自动直供并交付爱彼迎官方电子礼品卡代码（可在网页或 App 一键充值）：",
      sampleCode: "AIRB-XXXX-XXXX-XXXX",
      sampleComment: "// Airbnb Digital Gift Card PIN（示例格式，以实际官方发码为准）",
      anatomy: ["① 官方电子礼品卡 PIN", "② 绑定对应结算地区", "③ 余额永不过期可跨次用", "④ 支持预订全球任意民宿"],
      promises: ["官方持牌渠道拒绝盗刷卡", "订房免外卡 3DS 拒付烦恼", "支持支付宝/微信/USDT 结算"],
    },
    officialRedeemUrl: "https://www.airbnb.com/gift",
    officialRedeemLabel: "前往 Airbnb 官方兑换页",
    guarantees: [
      { title: "官方正版 · 住得安心", desc: "拒绝黑卡代订导致临入住被取消订单！正规渠道直供官方卡密，用您本人账号直接订房。" },
      { title: "余额永不过期 · 可多张叠加", desc: "爱彼迎官方礼品卡一经兑换入账永不过期，长途大额住宿可分多次购买累加余额支付。" },
      { title: "全球房源通用预订", desc: "充入对应币种账户余额后，可预订全球 220+ 国家和地区的精品民宿、别墅与当地体验。" },
    ],
    highlights: (r, c) => [
      { title: "覆蓋 22 国主流出行币种", tag: "美/英/加/澳/欧", desc: `本卡专用于${c}区域 Airbnb 账户，支持多档大额面值，出境游/留学订房省心便捷。` },
      { title: "余额永不过期", tag: "长期有效", desc: "兑换进您的 Airbnb 账户后不设过期日，本次旅行用不完下次出游继续自动抵扣。" },
      { title: "支持多张叠加订长租", tag: "无压力大额付", desc: "预订多晚高端民宿或留学首月过渡房时，可连续充入多张礼品卡凑齐房费。" },
      { title: "本人账号直订更安全", tag: "拒绝代订风险", desc: "告别第三方代订导致的房东核验纠纷与临时砍单，所有行程与保障归您本人账号所有。" },
      { title: "民宿 + 当地体验全适用", tag: "一卡玩转", desc: "不仅能抵扣全球房源住宿与清洁服务费，还可直接支付 Airbnb Experiences 特色体验。" },
      { title: "7×24h 自动发码", tag: "临时订房救急", desc: "人在海外临时续住或改行程，随时下单秒提 PIN 码入账，无需等待人工回复。" },
    ],
    useCases: [
      {
        title: "出境自由行 & 特色民宿预订",
        badge: "全球房源可用",
        items: [
          { name: "日韩欧美精品民宿 / 度假别墅", desc: "充入对应区账户余额后，可预订全球各地任意 Airbnb 房源" },
          { name: "家庭亲子 / 好友拼团大房型", desc: "多张礼品卡叠加支付大额房费，分摊更轻松" },
        ],
      },
      {
        title: "留学生初到过渡 & 短期旅居",
        badge: "留学刚需",
        items: [
          { name: "开学前 1~4 周过渡短租", desc: "刚落地海外还没有当地银行卡？礼品卡余额直接订好落脚处" },
          { name: "数字游民旅居 / 跨国出差", desc: "按需充值控制预算，订单账单清晰方便报销" },
        ],
      },
      {
        title: "Airbnb Experiences 特色体验",
        badge: "地道玩法",
        items: [
          { name: "当地向导城市漫步 / 美食课", desc: "余额同样支持预订各地达人主办的特色体验活动" },
          { name: "小众户外探险与摄影跟拍", desc: "一站式余额抵扣，无需重复绑定境外信用卡" },
        ],
      },
      {
        title: "高格调旅行礼赠",
        badge: "送礼体面",
        items: [
          { name: "蜜月 / 毕业 / 节日旅行基金", desc: "把官方电子兑换码送给海外亲友或即将出行的朋友，自由挑选目的地" },
          { name: "余额永不过期不浪费", desc: "随时规划出行，不强制限定入住日期" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "网页端兑换",
      secondaryLabel: "Airbnb App 兑换",
      primarySteps: (r, c, cur) => [
        { step: "01", title: "确认账号所在国家/地区", desc: `请确认您的 Airbnb 账号所在国家/付款方式地区与【${c} (${cur})】匹配（Airbnb 礼品卡按居住地/币种发行）。` },
        { step: "02", title: "打开 airbnb.com/gift", desc: "登录您的 Airbnb 账号后，进入官方礼品卡页面点击「兑换礼品卡（Redeem a gift card）」。" },
        { step: "03", title: "粘贴官方 PIN 代码", desc: "输入本站「我的订单」交付的礼品卡 PIN 码并点击「兑换」。" },
        { step: "04", title: `${cur} 余额永久入账`, desc: "兑换成功后余额保存在「付款与收款 → 礼品卡余额」，下次订房结账时自动抵扣。" },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: "打开 Airbnb 手机 App", desc: `登录您的【${c}】Airbnb 账号，点击右下角「个人资料（Profile）」。` },
        { step: "02", title: "进入「付款和收款」", desc: "选择「付款和收款（Payments & payouts）」→「礼金券和礼品卡（Credits & coupons）」。" },
        { step: "03", title: "点击「添加礼品卡」", desc: "输入订单内的 PIN 码完成核验并添加至账户。" },
        { step: "04", title: `订房自动抵扣 ${cur} 房费`, desc: "预订任何房源或体验时，系统会自动优先从礼品卡余额中扣款。" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 严格匹配账户发行地区（重要！）", desc: `根据 Airbnb 官方规则，礼品卡通常要求兑换人的账号居住地/支付方式地区位于【${c} (${cur})】。如果您持有的是中国大陆身份证认证的国区账号，可能无法兑换海外区 Airbnb 礼品卡，请务必确认您的账号支持【${c}】礼品卡后再下单！` },
      { title: "2. 不可用于超 28 晚长租或修改历史订单", desc: "Airbnb 官方规定：礼品卡余额适用于大多数 28 晚以下的常规住宿与体验预订，通常不能直接用于 28 晚及以上的月租订单或补缴历史已确认订单的差价。" },
      { title: "3. 一次性数字卡密不可退换", desc: "礼品卡一经发出无法撤销，购买前请再次核对账号地区与所需面额。" },
    ],
    faqs: (r, c, cur) => [
      { q: "我的 Airbnb 账号能用这张海外礼品卡吗？", a: `Airbnb 礼品卡受发行国家/地区限制，本卡专供【${c} (${cur})】地区账户使用（通常需要对应国家支付方式或居住地配置）。如果不确定，建议先买最小面额测试或咨询客服。` },
      { q: `充入 ${cur} 礼品卡余额后，可以预订其他国家的民宿吗？`, a: "可以！地区限制仅针对「账户归属地兑换礼品卡」这一步；一旦成功入账，余额可以预订全球各地（如日本、泰国、欧洲、美国等）的 Airbnb 房源，系统会自动按汇率折算。" },
      { q: "Airbnb 礼品卡有有效期吗？", a: "官方 Airbnb 礼品卡兑换入账后永不过期，未用完的余额会一直保留在您的账户里。" },
      { q: "订房时余额不够总房费怎么办？", a: "支持混合支付！结账时系统会先扣除全部礼品卡余额，剩余差额部分再用其他方式补齐，或者您也可以多买一张礼品卡补足余额。" },
      { q: "如果取消预订，用礼品卡付的钱会退回哪里？", a: "按照对应房源的退订政策，可退还金额将原路退回至您的 Airbnb 礼品卡余额，不会丢失。" },
      { q: "兑换时提示地区不符合或卡密异常怎么办？", a: "若提示地区不符合属于账号区域限制；若同区账号提示代码无效，请保留完整报错页面截图与订单号联系在线客服核查。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用发行地区", `${c} (${code}) — 需对应${r} Airbnb 账户兑换`],
      ["可选规格 / 面额", denom],
      ["交付格式", "Airbnb 官方电子礼品卡 PIN 码，支付后自动发放"],
      ["余额有效期", "兑换入账后永不过期，支持多张叠加与全球房源预订"],
      ["售后保障", "官方直供本人账号直订；一次性卡密发出后不支持无理由退换"],
    ],
  },

  minecraft: {
    key: "minecraft",
    brandName: "Minecraft 我的世界",
    shortName: "Minecraft 国际版",
    englishBadge: "Minecraft Official 25-Digit Code",
    tagline: "Mojang / 微软官方正版激活码 & Minecoins 国际版点数卡 · 畅玩全球正版服务器",
    introSummary: (r, c, cur) =>
      `覆盖 Minecraft Java & Bedrock 国际版正版游戏激活码及 Minecoins 商城点数卡（${c} / ${cur}）。绑定您本人微软账号永久拥有正版资格，畅玩 Hypixel 等国际大服与官方市场海量模组皮肤！`,
    theme: {
      heroGradient: "from-[#1B4332] via-[#2D6A4F] to-[#1A2E22]",
      heroGlowA: "bg-emerald-400/25",
      heroGlowB: "bg-green-400/20",
      badgeClass: "border-emerald-300/35 bg-emerald-400/15 text-emerald-100",
      accentText: "text-[#2D6A4F]",
      accentBgSoft: "bg-emerald-50/45",
      accentBorder: "border-emerald-200/85",
      accentIconBg: "bg-emerald-100 text-[#2D6A4F]",
      buttonBg: "bg-[#2D6A4F] hover:bg-[#1B4332]",
      codeText: "text-[#1B4332]",
      guaranteeBorder: "border-emerald-200/90",
      guaranteeBg: "from-emerald-50 via-green-50/40 to-white",
      guaranteeTitle: "text-emerald-950",
    },
    codeFormat: {
      title: "Minecraft 官方 25 位激活码交付格式",
      subtitle: "付款后系统实时直供并派发微软 / Mojang 官方 25 位正版激活码（支持官网直接兑换）：",
      sampleCode: "XXXXX-XXXXX-XXXXX-XXXXX-XXXXX",
      sampleComment: "// Minecraft / Microsoft 官方 25 位正版兑换码（示例格式）",
      anatomy: ["① 25 位官方正版代码", "② 绑定本人微软账号", "③ 永久入库非租号/黑号", "④ 畅连全球正版大服"],
      promises: ["本人微软主号直接激活永久有效", "远离租号/共享号随时改密风险", "7×24h 支付后自动秒发"],
    },
    officialRedeemUrl: "https://www.minecraft.net/en-us/redeem",
    officialRedeemLabel: "前往 Minecraft 官方兑换页",
    guarantees: [
      { title: "本人账号永久正版入库", desc: "区别于廉价黑号或共享成品号，使用官方激活码直接激活到您自己的 Microsoft 账号，永不找回。" },
      { title: "官方正版库存直供", desc: "官方正版一手库存直发，支持正常改名、换皮肤、登录官方启动器与第三方主流启动器（PCL2 / HMCL）。" },
      { title: "极速秒发 + 售后核查", desc: "支付完成后秒级发货；若遇区域或兑换疑问可随时联系在线客服协助排查。" },
    ],
    highlights: (r, c) => [
      { title: "正版永久所有权", tag: "非共享黑号", desc: "官方 25 位激活码直接绑定到您的个人微软账号，随时改 ID、换皮肤、重装系统云端永久保留。" },
      { title: "畅玩 Hypixel 等国际大服", tag: "正版验证通过", desc: "拥有官方正版通行证后，无障碍进入 Hypixel、2b2t、Wynncraft 等全球顶级正版联机服务器。" },
      { title: "完美兼容主流启动器", tag: "PCL2 / HMCL", desc: "除官方 Minecraft Launcher 外，完整支持 PCL2、HMCL、MultiMC、Prism 等玩家必备启动器微软正版登录。" },
      { title: "提供 Minecoins 国际点数", tag: "市场模组皮肤", desc: "基岩版玩家亦可选购 Minecoins 点数卡，在官方 Marketplace 购入精选材质包、联动地图与皮肤。" },
      { title: "免绑海外信用卡", tag: "支付宝/微信直付", desc: "告别官网外币卡扣款失败，人民币一键结算秒提正版代码。" },
      { title: "7×24h 自动发货", tag: "随时开服", desc: "周末假期和朋友临时约联机，下单即刻拿到激活码马上进服开挖。" },
    ],
    useCases: [
      {
        title: "Minecraft Java 国际版",
        badge: "PC 模组 & 大服首选",
        items: [
          { name: "海量免费 Mod 整合包", desc: "支持 Forge / Fabric / NeoForge 成千上万款工业、魔法、光影整合包" },
          { name: "全球正版联机服务器", desc: "Hypixel 起床战争、空岛生存、SMP 好友正版验证服畅通无阻" },
        ],
      },
      {
        title: "Java & Bedrock 双版本合集",
        badge: "跨平台联机",
        items: [
          { name: "一次激活双端畅玩", desc: "PC 端同时拥有 Java 版与基岩版，支持与手机/主机好友跨平台联机" },
          { name: "官方启动器一站管理", desc: "登录 Microsoft 账号即可自动同步更新最新版本" },
        ],
      },
      {
        title: "Minecoins 国际版点数",
        badge: "基岩版商城货币",
        items: [
          { name: "官方 Marketplace 正版联动", desc: "购入星战、海绵宝宝、侏罗纪等官方授权地图与精良皮肤包" },
          { name: "Realms 领域服 & 动作表情", desc: "丰富角色外观装扮，手机/PC/主机基岩版跨设备同步点数" },
        ],
      },
      {
        title: "学生与好友送礼佳品",
        badge: "永不过时神作",
        items: [
          { name: "直接发送 25 位激活码", desc: "无需索要对方密码，收到激活码充进自己的微软账号即可激活" },
          { name: "远离黑号被封尴尬", desc: "正规激活码杜绝淘宝低价黑号玩几天就失效的糟心体验" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "Minecraft 官网兑换（推荐）",
      secondaryLabel: "微软官方兑换页",
      primarySteps: (_r, c) => [
        { step: "01", title: "准备个人微软账号", desc: `先登录 account.microsoft.com 确认您的个人微软账号地区与商品版本（${c}）匹配。` },
        { step: "02", title: "打开 minecraft.net/redeem", desc: "访问 Minecraft 官方兑换页，登录您的 Microsoft 账号并选择对应的「Java / Bedrock / Minecoins」兑换框。" },
        { step: "03", title: "粘贴 25 位正版码", desc: "复制本站「我的订单」交付的 25 位激活码粘贴进去并点击「Redeem」。" },
        { step: "04", title: "启动游戏畅玩正版", desc: "兑换成功后打开官方启动器（或 PCL2 / HMCL）登录该微软账号，设置游戏名即可开始游玩！" },
      ],
      secondarySteps: (_r, c) => [
        { step: "01", title: "访问 redeem.microsoft.com", desc: `使用浏览器登录您准备绑定正版资格的 Microsoft 账号（核对地区：${c}）。` },
        { step: "02", title: "输入 25 位代码", desc: "直接粘贴订单内的 25 位兑换码，系统会自动识别 Minecraft 游戏版本或 Minecoins 数量。" },
        { step: "03", title: "确认兑换入库", desc: "点击确认后即永久绑定至当前微软账号。" },
        { step: "04", title: "安装启动器登录", desc: "在 Microsoft Store 下载 Minecraft Launcher 登录即可下载游玩。" },
      ],
    },
    warnings: (r, c) => [
      { title: "1. 务必区分「游戏激活码」与「Minecoins 点数卡」", desc: "下单前请仔细查看商品标题：标注 Java / Java & Bedrock 的是正版游戏本体激活码；标注 Minecoins 的是游戏内商城消费点数（需先拥有基岩版游戏本体才能在游戏内花掉）。" },
      { title: "2. 请确认版本地区要求", desc: `标注「国际版 (XI)」的通常适用于大多数海外区域微软账号；标注具体国家（如【${c}】）的请务必先将微软账号国家/地区调整为对应区域再兑换，避免提示跨区限制。` },
      { title: "3. 网易国服不通用", desc: "本商品为 Mojang / Microsoft 官方正版国际服产品，不能用于网易代理的中国版我的世界。" },
    ],
    faqs: (_r, c) => [
      { q: "激活码激活后，可以登录 PCL2、HMCL 等第三方启动器吗？", a: "完全可以！激活码会将正版资格直接写入您的 Microsoft 微软账号，之后无论是官方启动器还是 PCL2 / HMCL，选择「微软登录」即可畅玩。" },
      { q: "和网上二三十块的低价成品号有什么区别？", a: "低价号多为盗号或共享黑号，随时可能被原号主找回或被封禁；本站发售的官方 25 位激活码直接绑定到您自己的微软账号上，100% 永久独享、安全无忧。" },
      { q: "Minecoins 点数卡可以当成游戏本体用来激活游戏吗？", a: "不可以！Minecoins 仅用于 Minecraft 基岩版内置商城（Marketplace）购买皮肤、材质包、地图与模组，若您还没有正版游戏本体，请先选购「Minecraft Java 国际版激活码」。" },
      { q: "购买后提示地区不匹配怎么办？", a: `请登录 account.microsoft.com 将个人资料中的国家/地区修改为商品对应的区域（${c}，国际版常见建议美区），并刷新网络后在浏览器无痕模式重试兑换。` },
      { q: "可以改游戏昵称和换皮肤吗？", a: "可以！正版激活后可随时在 minecraft.net 个人主页免费修改游戏 ID（每 30 天可改一次）并自由上传自定义皮肤。" },
      { q: "收到卡密无法兑换怎么申请售后？", a: "请保留完整的官网兑换报错截图（含报错信息及账号区域设置）和订单号，联系下方在线客服核验官方发码流水。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用区域 / 版本", `${c} (${code}) · 官方正版国际服（不支持网易中国版）`],
      ["可选规格 / 面额", denom],
      ["交付格式", "25 位 Microsoft / Mojang 官方正版兑换码，支付后自动秒发"],
      ["支持平台", "Windows / macOS / Linux（Java 版）及全平台基岩版（视所选 SKU）"],
      ["售后保障", "本人微软账号永久绑定；一次性数字代码发出后不支持无理由退换"],
    ],
  },

  blizzard: {
    key: "blizzard",
    brandName: "Blizzard 暴雪战网 Battle.net",
    shortName: "暴雪战网点卡",
    englishBadge: "Battle.net Official Balance PIN",
    tagline: "暴雪战网国际服官方余额卡 & 魔兽时间卡 · 魔兽世界 / 暗黑4 / 炉石 / 守望先锋通充",
    introSummary: (r, c, cur) =>
      `适用于 ${c} (${cur}) 暴雪战网国际服 Battle.net 账户余额充值（或对应区域魔兽世界 60 天游戏时间）。免外币卡直充战网点，畅买《魔兽世界》月卡资料片、《暗黑破坏神4》《炉石传说》《守望先锋2》礼包！`,
    theme: {
      heroGradient: "from-[#061326] via-[#0B294D] to-[#0A192F]",
      heroGlowA: "bg-sky-400/25",
      heroGlowB: "bg-cyan-400/20",
      badgeClass: "border-sky-300/35 bg-sky-400/15 text-sky-100",
      accentText: "text-sky-700",
      accentBgSoft: "bg-sky-50/50",
      accentBorder: "border-sky-200/85",
      accentIconBg: "bg-sky-100 text-sky-700",
      buttonBg: "bg-sky-600 hover:bg-sky-700",
      codeText: "text-sky-800",
      guaranteeBorder: "border-sky-200/90",
      guaranteeBg: "from-sky-50 via-blue-50/35 to-white",
      guaranteeTitle: "text-sky-900",
    },
    codeFormat: {
      title: "Battle.net 暴雪战网官方兑换码交付格式",
      subtitle: "付款后系统自动直供暴雪国际服官方平衡卡/时间卡兑换码（支持网页端与战网客户端一键兑换）：",
      sampleCode: "XXXX-XXXX-XXXXXX-XXXX-XXXX",
      sampleComment: "// Blizzard Battle.net Balance / Game Time Code（示例格式）",
      anatomy: ["① 战网官方数字代码", "② 严格匹配战网币种区", "③ 充入战网余额即刻到账", "④ 暴雪全家桶跨游戏通用"],
      promises: ["正规海外渠道杜绝黑卡封号", "国际服免绑外卡轻松充值", "7×24h 支付后全自动秒发"],
    },
    officialRedeemUrl: "https://account.battle.net/overview",
    officialRedeemLabel: "前往暴雪战网官方兑换页",
    guarantees: [
      { title: "官方直供零封号风险", desc: "全部卡密源自海外正规持牌渠道，远离黑卡代充导致的战网封号或负余额锁定。" },
      { title: "暴雪全家桶全系通用", desc: "战网余额充入后，可在魔兽世界、暗黑破坏神 4、炉石传说、守望先锋 2 等游戏商城自由消费。" },
      { title: "自动发码 + 核验保障", desc: "无需排队等待人工代充，不索要战网账号密码，自己亲手充入更安全。" },
    ],
    highlights: (r, c) => [
      { title: "美服 / 欧服主流大区", tag: "国际服刚需", desc: `专供【${c}】国际服战网账号使用，直充官方余额，不经过第三方代登账号。` },
      { title: "魔兽月卡 & 资料片直买", tag: "艾泽拉斯必备", desc: "余额可直接购入《魔兽世界》正式服/怀旧服游戏时间、资料片典藏包、时光徽章与坐骑服务。" },
      { title: "暗黑 4 / 炉石 / OW2 全通", tag: "一卡全玩", desc: "支持购买《暗黑破坏神 4》本体/DLC/白金币、《炉石传说》预购合集及《守望先锋 2》战令金币。" },
      { title: "零密码泄露风险", tag: "自助充值", desc: "全程无需把您的战网账号密码交给任何人，拿到卡密自己在暴雪官网粘贴兑换即可。" },
      { title: "免海外双币卡", tag: "结算便捷", desc: "无需海外银行卡或外区 PayPal，支付宝 / 微信 / USDT / 站内余额一键秒买。" },
      { title: "7×24h 全自动秒发", tag: "开荒不掉队", desc: "新赛季新版本上线即买即充，不用等人工客服上线。" },
    ],
    useCases: [
      {
        title: "魔兽世界 World of Warcraft",
        badge: "正式服 & 怀旧服",
        items: [
          { name: "60 天游戏时间 / 资料片升级", desc: "余额直接购买游戏时间、地心之战等新资料片与角色转服服务" },
          { name: "战网商城坐骑 / 时光徽章", desc: "官方余额结算秒到账，告别国际服支付风控" },
        ],
      },
      {
        title: "暗黑破坏神 4 & 暗黑 2 重制版",
        badge: "刷宝党必备",
        items: [
          { name: "游戏本体 / 憎恨之躯等资料片", desc: "直接用战网余额购买完整版与赛季通行证" },
          { name: "白金币 Platinum 商城外观", desc: "选购限定幻化护甲与坐骑外观" },
        ],
      },
      {
        title: "炉石传说 Hearthstone",
        badge: "新版本预购",
        items: [
          { name: "扩展包超级合集 / 符文石", desc: "新版本预购卡包、酒馆战棋礼遇与皮肤合集直接抵扣" },
          { name: "免跨区外卡烦恼", desc: "美服/欧服炉石老玩家稳定充值的最稳方案" },
        ],
      },
      {
        title: "守望先锋 2 & 动视暴雪精选",
        badge: "战网全家桶",
        items: [
          { name: "守望先锋金币 / 高级战令", desc: "购买赛季神话皮肤与联动外观组合包" },
          { name: "使命召唤 / 星际争霸 / 魔兽争霸", desc: "暴雪战网商城内支持余额结算的全部数字产品" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "网页端兑换（推荐）",
      secondaryLabel: "Battle.net 客户端",
      primarySteps: (r, c, cur) => [
        { step: "01", title: `核对战网账号结算币种为 ${cur}`, desc: `登录 account.battle.net，在账号详情确认您的注册国家/结算货币与【${c} (${cur})】一致。` },
        { step: "02", title: "找到「兑换代码（Redeem a Code）」", desc: "在账号概览页（Account Overview）顶部即可看到「兑换代码」输入框。" },
        { step: "03", title: "粘贴官方卡密", desc: "复制本站「我的订单」内自动发放的兑换码，粘贴进输入框并点击「兑换代码」。" },
        { step: "04", title: `${cur} 余额/时间秒入账`, desc: "确认兑换信息后余额或游戏时间即刻生效，立即进入战网消费！" },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: "打开 Battle.net 桌面客户端", desc: `登录您的【${c}】国际服战网账号。` },
        { step: "02", title: "进入「商店」→「兑换代码」", desc: "点击顶部「商店（Shop）」标签，在右上角选择「服务 → 兑换代码（Redeem a Code）」。" },
        { step: "03", title: "输入官方兑换码", desc: "粘贴订单内获取的卡密并确认提交。" },
        { step: "04", title: `查收 ${cur} 战网点数`, desc: "右上角战网余额实时刷新，即可在客户端内直接购买游戏或道具。" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 严格区分美服 (USD) / 欧服 (EUR) / 亚服与国服！", desc: `暴雪战网礼品卡严格按账号注册地区与钱包币种隔离。本商品为【${c} / ${cur}】专用卡密，不能充入网易中国国服战网、台湾亚服（TWD）或其他不同币种的战网账号！` },
      { title: "2. 战网余额上限提醒", desc: "暴雪官方对未绑定安全令与已绑定安全令的战网钱包余额设有不同上限，大额充值前请确保当前余额未达上限。" },
      { title: "3. 区分「余额卡」与「魔兽 60 天时间卡」", desc: "选购时请核对标题与 SKU 名称：Battle.net 余额卡为通用点数，World of Warcraft 60 天时间卡则专用于充值魔兽世界游戏时间。" },
    ],
    faqs: (r, c, cur) => [
      { q: "我的国服战网账号或者台服（亚服）账号能用吗？", a: `不能！暴雪战网国服、台服(TWD)、美服(USD)、欧服(EUR) 钱包币种完全独立。本卡仅限结算币种为【${cur}】的【${c}】战网账号使用。` },
      { q: "美服余额可以买《魔兽世界》月卡吗？", a: "可以！充入战网余额后，在暴雪商城搜索「Game Time（60 Days）」即可直接用战网余额购买非自动续费的 60 天游戏时间，无需绑定信用卡。" },
      { q: "充完余额多久能到账？安全吗？", a: "兑换成功后通常实时到账（暴雪极少数情况下有 1-3 小时风控审核期）。本站 100% 正规渠道白卡直供，不索要账号密码，安全稳定。" },
      { q: "为什么战网商店里有些自动订阅看不到余额支付选项？", a: "暴雪的「循环自动续费订阅（Subscription）」通常要求绑卡，如果您想纯用战网余额付款，请选择一次性购买的「60 Days Game Time（游戏时间）」或游戏内商城道具。" },
      { q: "卡密有有效期吗？", a: "建议购买后尽快兑换入账；一旦入账成为您的 Battle.net Balance 余额，长期有效。" },
      { q: "兑换提示币种不匹配或错误怎么办？", a: "请先在 account.battle.net 核对账号注册国家与币种；若完全匹配仍报错，请完整截图联系在线客服核验处理。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用战网大区", `${c} (${code}) — 仅限结算币种为 ${cur} 的国际服战网账号`],
      ["可选规格 / 面额", denom],
      ["交付格式", "Blizzard Battle.net 官方数字兑换码（PIN），支付后自动发码"],
      ["适用游戏", "魔兽世界 / 暗黑破坏神 4 / 炉石传说 / 守望先锋 2 等战网全系游戏"],
      ["售后保障", "官方直供拒绝黑卡；一次性数字卡密发出后不支持无理由退换"],
    ],
  },

  twitch: {
    key: "twitch",
    brandName: "Twitch 直播平台",
    shortName: "Twitch 礼品卡",
    englishBadge: "Twitch Official Gift Card PIN",
    tagline: "Twitch 官方礼品卡 · 订阅喜爱主播 (Subs)、赠送会员、购买 Bits 欢呼与 Twitch Turbo 去广告",
    introSummary: (r, c, cur) =>
      `适用于 ${c}区 (${cur}) Twitch 账户余额充值。免绑海外信用卡即可畅享主播频道订阅、送礼订阅（Gift Subs）、购买 Bits 互动打赏及开通 Twitch Turbo 全站免广告特权，还能搭配领取各类游戏掉宝与订阅福利！`,
    theme: {
      heroGradient: "from-[#3B0764] via-[#6D28D9] to-[#2E1065]",
      heroGlowA: "bg-purple-400/25",
      heroGlowB: "bg-fuchsia-400/20",
      badgeClass: "border-purple-300/35 bg-purple-400/15 text-purple-100",
      accentText: "text-[#7C3AED]",
      accentBgSoft: "bg-purple-50/50",
      accentBorder: "border-purple-200/85",
      accentIconBg: "bg-purple-100 text-[#7C3AED]",
      buttonBg: "bg-[#7C3AED] hover:bg-[#6D28D9]",
      codeText: "text-[#6D28D9]",
      guaranteeBorder: "border-purple-200/90",
      guaranteeBg: "from-purple-50 via-violet-50/35 to-white",
      guaranteeTitle: "text-purple-950",
    },
    codeFormat: {
      title: "Twitch 官方礼品卡代码交付格式说明",
      subtitle: "付款完成后系统自动直供 Twitch 官方电子礼品卡兑换码，网页端 10 秒完成入账：",
      sampleCode: "TWCH-XXXX-XXXX-XXXX",
      sampleComment: "// Twitch Official Gift Card Code（示例格式，以实际交付为准）",
      anatomy: ["① Twitch 官方礼品卡码", "② 对应国家币种余额", "③ 网页直兑免外卡绑卡", "④ 订阅/Bits/Turbo 通用"],
      promises: ["海外正规持牌渠道官方直供", "无 30% 移动端苹果内购溢价", "7×24h 支付后自动秒级发码"],
    },
    officialRedeemUrl: "https://www.twitch.tv/redeem",
    officialRedeemLabel: "前往 Twitch 官方兑换页",
    guarantees: [
      { title: "网页直充省去 App 溢价", desc: "在 iOS/Android App 内买订阅或 Bits 往往更贵，使用 Twitch 官方礼品卡在网页端消费立省渠道抽成！" },
      { title: "免海外双币卡零拒付", desc: "无需海外信用卡或 PayPal，直接用支付宝 / 微信 / USDT 购买对应区礼品卡秒充余额。" },
      { title: "官方正版 + 售后可查", desc: "一手正规渠道直供不封号；若遇卡密异常保留完整报错截图联系客服第一时间核查。" },
    ],
    highlights: (r, c) => [
      { title: "覆盖 12 大主流区", tag: "美/英/欧/加/澳", desc: `本卡专用于【${c}】区域 Twitch 账户消费，支持多档灵活面额随用随充。` },
      { title: "主播订阅 & 送礼订阅", tag: "Subs & Gift Subs", desc: "余额可直接开通 Tier 1/2/3 主播订阅，解锁专属表情包、徽章、无广告看台及游戏订阅掉宝。" },
      { title: "Bits 欢呼打赏通用", tag: "弹幕互动", desc: "直接用礼品卡余额购买 Bits 欢呼币，在直播间发送酷炫特效弹幕支持你喜欢的主播。" },
      { title: "开通 Twitch Turbo", tag: "全站去广告", desc: "支持抵扣 Twitch Turbo 会员，实现全站绝大多数直播间免看片头插播广告。" },
      { title: "余额长期有效", tag: "随时抵扣", desc: "兑换进 Twitch 钱包余额后，后续在网页端消费时自动优先从礼品卡余额中扣除。" },
      { title: "7×24h 自动发码", tag: "不错过掉宝", desc: "遇到热门游戏活动「订阅送限定皮肤/道具」时，秒买秒充立刻拿下限定奖励。" },
    ],
    useCases: [
      {
        title: "频道订阅 & 订阅掉宝活动",
        badge: "玩家高频刚需",
        items: [
          { name: "主播 Tier 1 / 2 / 3 订阅", desc: "解锁主播专属聊天表情、身份徽章与回放观看权限" },
          { name: "游戏官方「赠送订阅」掉宝", desc: "经常有瓦罗兰特、魔兽、命运2、Rust 等送订阅领限定外观活动" },
        ],
      },
      {
        title: "Bits 欢呼互动打赏",
        badge: "比手机端更省",
        items: [
          { name: "网页端购买 Bits 更划算", desc: "绕开苹果/谷歌应用商店抽成，用余额买 Bits 到手更多" },
          { name: "点亮聊天室炫酷徽章", desc: "与海外电竞选手、Vtuber、游戏主播零距离互动" },
        ],
      },
      {
        title: "Twitch Turbo 全站特权",
        badge: "重度观众最爱",
        items: [
          { name: "全站无广告流畅看播", desc: "彻底告别每换一个直播间就看 30 秒广告的烦恼" },
          { name: "专属聊天色彩与表情套装", desc: "支持延长直播录像（VOD）保留时长至 60 天" },
        ],
      },
      {
        title: "送给海外好友/水友的礼物",
        badge: "即买即送",
        items: [
          { name: "直播间抽奖 / 社群福利", desc: "购买官方卡密直接发放，方便社群运营与好友互赠" },
          { name: "多档面额按需挑", desc: "小额试用与大额支持档位一应俱全" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "电脑 / 手机网页端兑换",
      secondaryLabel: "使用余额消费指引",
      primarySteps: (r, c, cur) => [
        { step: "01", title: `核对账户区域为【${c}】`, desc: `请确认您使用的 Twitch 账户所在区域及网络环境与【${c} (${cur})】一致。` },
        { step: "02", title: "访问 twitch.tv/redeem", desc: "浏览器打开官方兑换页并登录您的 Twitch 账号。" },
        { step: "03", title: "粘贴礼品卡兑换码", desc: "复制本站「我的订单」交付的官方卡密，粘贴进兑换框并点击「兑换（Redeem）」。" },
        { step: "04", title: `${cur} 钱包余额即刻入账`, desc: "兑换成功后金额存入您的 Twitch Gift Card Balance，可在钱包页面查看。" },
      ],
      secondarySteps: (_r, _c, cur) => [
        { step: "01", title: "进入目标主播直播间", desc: "打开电脑浏览器（推荐网页端省渠道费），访问您想订阅或送礼的主播频道。" },
        { step: "02", title: "点击「订阅」或「购买 Bits」", desc: "选择需要的订阅档位、赠送份数或 Bits 数量。" },
        { step: "03", title: `自动优先扣除 ${cur} 余额`, desc: "结账时系统会自动优先使用您的 Twitch Gift Card Balance 余额付款。" },
        { step: "04", title: "权益实时点亮", desc: "付款完成后徽章、表情或活动掉宝进度即刻生效！" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 严格区分发行国家/币种", desc: `Twitch 礼品卡仅限在对应国家/地区和对应币种环境下兑换与使用。本卡为【${c} (${cur})】专用卡密，兑换时建议网络环境与所在地区一致，跨区使用可能报错。` },
      { title: "2. 请在网页端兑换与消费", desc: "Twitch 礼品卡余额仅支持通过网页端（twitch.tv）兑换和消费，无法在 iOS App Store 或 Google Play 内购弹窗中直接使用。" },
      { title: "3. 一次性官方卡密不可退换", desc: "数字卡密发出后无法二次销售，收到后请尽快充入本人账户切勿泄露。" },
    ],
    crossSell: {
      title: "还没有海外 Twitch 成品账号？",
      subtitle: "本站「数字 / 社媒账号」专区同步提供多平台成品号与社媒账号，一站配齐。",
      href: "/products/digital-accounts",
      buttonLabel: "去逛数字账号专区",
    },
    faqs: (r, c, cur) => [
      { q: `这张${r} Twitch 礼品卡可以跨区使用吗？`, a: `不可以。Twitch 官方对礼品卡实施国家/币种校验，本卡专供【${c} (${cur})】地区兑换使用，请确保账户区域与网络出口匹配。` },
      { q: "为什么我在 iPhone Twitch App 里看不到刚刚充进去的余额？", a: "因为苹果/谷歌限制应用内第三方钱包支付，Twitch 礼品卡余额需要在电脑或手机浏览器打开 twitch.tv 网页端使用，网页端订完后 App 里一样同步享有订阅与表情权益！" },
      { q: "用礼品卡余额赠送订阅，能触发游戏掉宝（Drops）活动吗？", a: "可以！只要游戏官方活动说明支持常规/赠送订阅触发，用礼品卡余额在网页端完成订阅与银行卡付款效果完全一致。" },
      { q: "礼品卡余额可以买 Twitch Turbo 去广告会员吗？", a: "可以，支持在网页端使用礼品卡余额抵扣 Twitch Turbo 月度订阅。" },
      { q: "付款后多久能收到卡密？", a: "系统 7×24h 全自动实时发码，付款后数秒至几十秒内即可在「我的订单」复制使用。" },
      { q: "如果遇到兑换提示地区不符或无效码怎么办？", a: "请先切换对应国家网络并在浏览器无痕模式重试；若确认同区仍提示无效，请截取完整报错页面联系在线客服核查。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用国家 / 币种", `${c} (${code}) — 仅限${r} (${cur}) Twitch 网页端兑换`],
      ["可选规格 / 面额", denom],
      ["交付格式", "Twitch 官方电子礼品卡兑换码（PIN），付款后自动秒发"],
      ["适用消费", "主播订阅 (Subs) / 赠送订阅 / Bits 欢呼币 / Twitch Turbo 会员"],
      ["售后保障", "正规海外渠道直供；一次性卡密发出后不支持无理由退换"],
    ],
  },

  google_play: {
    key: "google_play",
    brandName: "Google Play 谷歌商店",
    shortName: "Google Play 礼品卡",
    englishBadge: "Google Play Official PIN",
    tagline: "谷歌商店官方礼品卡 · 安卓海外应用内购、手游氪金、YouTube 与 AI 会员充值",
    introSummary: (r, c, cur) =>
      `适用于 ${c}区 (${cur}) Google Play 账号余额充值。免绑海外信用卡，畅买 Google Play 正版 App、海外手游月卡礼包、Google One 云存储、YouTube Premium 及支持谷歌内购的 AI 工具。`,
    theme: {
      heroGradient: "from-[#0B3B2E] via-[#0F766E] to-[#0E293B]",
      heroGlowA: "bg-teal-400/25",
      heroGlowB: "bg-emerald-400/20",
      badgeClass: "border-teal-300/35 bg-teal-400/15 text-teal-100",
      accentText: "text-teal-700",
      accentBgSoft: "bg-teal-50/50",
      accentBorder: "border-teal-200/85",
      accentIconBg: "bg-teal-100 text-teal-700",
      buttonBg: "bg-teal-600 hover:bg-teal-700",
      codeText: "text-teal-800",
      guaranteeBorder: "border-teal-200/90",
      guaranteeBg: "from-teal-50 via-emerald-50/35 to-white",
      guaranteeTitle: "text-teal-950",
    },
    codeFormat: {
      title: "Google Play 官方礼品卡 PIN 交付格式",
      subtitle: "支付成功后系统全自动直供谷歌官方 16~20 位兑换码（请在同区纯净环境下兑换）：",
      sampleCode: "XXXX-XXXX-XXXX-XXXX",
      sampleComment: "// Google Play Gift Card Official Code（示例格式）",
      anatomy: ["① 谷歌官方正版 PIN", "② 严格锁区 + 锁 IP 环境", "③ 充入 Play 账户余额", "④ 余额永久有效不过期"],
      promises: ["海外持牌渠道一手白卡直供", "全自动 7×24h 支付秒发", "附站内 Google 锁区防踩坑教程"],
    },
    officialRedeemUrl: "https://play.google.com/redeem",
    officialRedeemLabel: "前往 Google Play 官方兑换页",
    guarantees: [
      { title: "官方直供杜绝黑卡", desc: "全部代码均为官方正版一手直供库存，避免黑卡导致谷歌支付资料被永久封停。" },
      { title: "7×24h 自动发码", desc: "支持支付宝 / 微信 / USDT / 站内余额结算，支付后自动发货至「我的订单」。" },
      { title: "附完整谷歌防锁区指引", desc: "针对谷歌严格的跨区风控，详情页与站内教程中心均提供清晰避坑提示。" },
    ],
    highlights: (r, c) => [
      { title: "覆盖 22 国热门区", tag: "日/韩/台/土/英/欧", desc: `本卡专供【${c}】谷歌商店账号使用，满足各区手游课金、应用订阅与影音会员需求。` },
      { title: "海外手游课金主力", tag: "免绑外卡", desc: "支持日服/韩服/台服/欧美服各类热门二次元手游、SLG 与动作游戏应用内直充。" },
      { title: "订阅 AI & 影音服务", tag: "Google 内购", desc: "支持 Google One、YouTube Premium、ChatGPT / Gemini 等支持 Play 账单扣款的服务。" },
      { title: "余额永不过期", tag: "长期有效", desc: "成功充入 Google Play 账户余额后永不过期，随时抵扣应用购置与续费。" },
      { title: "多档面额随心选", tag: "小额试水更稳", desc: "建议首次充值的新账号先购入最小面额测试账号风控与节点纯净度，确认丝滑再加大额。" },
      { title: "7×24h 自动发货", tag: "极速取码", desc: "无需人工代充无需交出谷歌账号密码，全程自助更安全。" },
    ],
    useCases: [
      {
        title: "外服热门手游内购氪金",
        badge: "安卓玩家必备",
        items: [
          { name: "日服 / 韩服 / 国际服二游大作", desc: "蔚蓝档案、赛马娘、FGO、崩铁、胜利女神等谷歌商店内购直付" },
          { name: "月卡 / 战令 / 限定抽卡礼包", desc: "账号余额充足时一键付款，告别海外卡拒付" },
        ],
      },
      {
        title: "AI 工具 & 效率软件订阅",
        badge: "应用内直扣",
        items: [
          { name: "Google One / Gemini / ChatGPT", desc: "安卓端通过 Google Play 订阅扣余额更省心" },
          { name: "正版付费工具与应用", desc: "买断各类安卓精品生产力、影音播放与系统增强 App" },
        ],
      },
      {
        title: "流媒体 & 电子书内容",
        badge: "娱乐全覆盖",
        items: [
          { name: "YouTube Premium / 频道会员", desc: "免广告看视频、后台播放与 YouTube Music" },
          { name: "Google Play 图书与影视", desc: "正版电子书、漫画及高清电影租借购入" },
        ],
      },
      {
        title: "低价区高性价比优选",
        badge: "省钱攻略",
        items: [
          { name: "土耳其 / 巴西 / 印尼 / 印度等区", desc: "部分订阅与内购费率优势显著，需严格配合对应区干净 IP 与付款资料" },
          { name: "日本 / 台湾 / 韩国主力服", desc: "手游与中文/日系内容最丰富的安卓生态区" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "安卓手机 Play 商店",
      secondaryLabel: "网页端兑换",
      primarySteps: (r, c, cur) => [
        { step: "01", title: `核对谷歌付款资料与 IP 均为【${c}】`, desc: `打开 pay.google.com 确认您的付款资料国家为【${c}】，且当前手机节点为【${c}】纯净住宅/稳定 IP（非常重要！）。` },
        { step: "02", title: "打开 Google Play 商店", desc: "点击右上角个人头像 →「付款和订阅（Payments & subscriptions）」→「兑换代码（Redeem code）」。" },
        { step: "03", title: "粘贴官方兑换码", desc: "复制本站「我的订单」内自动发放的卡密粘贴进去并点击「兑换」。" },
        { step: "04", title: `确认 ${cur} 余额入账`, desc: "页面确认金额后余额立即到账，即可用于应用购置与游戏内购。" },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: "开启同区纯净网络", desc: `先确保电脑浏览器网络出口位于【${c}】，避免使用多人共享机场节点。` },
        { step: "02", title: "访问 play.google.com/redeem", desc: `登录地区为【${c}】的 Google 账号。` },
        { step: "03", title: "输入卡密点击兑换", desc: "粘贴订单内获取的 Google Play 官方兑换码。" },
        { step: "04", title: `同步至同账号安卓设备`, desc: `兑换成功的 ${cur} 余额会自动同步到您的安卓手机 Play 商店。` },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 谷歌锁区风控极严：必须「账号地区 + 付款资料 + 干净同区 IP」三一致！", desc: `Google Play 近年实行全球最严厉的锁区机制：如果您人在非【${c}】地区、或使用低质量共享代理 IP 兑换/消费，谷歌极可能提示「需要更多信息才能兑换 / 您只能在 ${c} 使用此余额」。强烈建议先买最小面额测试您的网络与账号环境！` },
      { title: "2. 跨区或风控拦截非卡密质量问题", desc: "若因账号存在多个国家付款资料、IP 纯净度不足、或刚改区未满冷却期导致谷歌拒绝兑换或限制消费，卡密本身有效且无法回收，不属质量问题不支持退款。" },
      { title: "3. 一次性数字卡密请妥善保管", desc: "系统自动发码后请立即核验并勿泄露给第三方。" },
    ],
    crossSell: {
      title: "需要 Google 账号改区、付款资料设置与防锁区教程？",
      subtitle: "点击查阅站内 Google 使用教程中心，或选购优质海外 Gmail 账号。",
      href: "/tutorials?topic=google-region",
      buttonLabel: "查看 Google 教程",
    },
    faqs: (r, c, cur) => [
      { q: "兑换时提示「我们需要更多信息才能兑换您的礼品卡 / We need more info」怎么办？", a: "这是谷歌风控系统拦截了当前账号或网络环境（常见于共享节点 IP、新号无消费记录或账号绑定过多地区付款资料）。建议按页面提示或更换纯净同区住宅 IP，切勿盲目重复高频提交。" },
      { q: "兑换成功了，但游戏内购时提示「只能在对应国家使用」怎么办？", a: `这是谷歌在消费环节同样校验您的网络 IP 与设备定位。消费时请同样保持【${c}】纯净节点，关闭手机定位授权给 Play 服务，并确保 pay.google.com 中仅保留【${c}】一个付款资料。` },
      { q: "新手第一次买 Google Play 礼品卡有什么建议？", a: "强烈建议先购买本商品最小面额（如 5/10 元等低面额档位）实测能否丝滑兑换和消费，验证您的账号与网络完全没问题后再买大额！" },
      { q: `我的美区/日区账号可以混用这张${r}卡吗？`, a: `不可以。本卡严格限定【${c} (${cur})】Google Play 账号，跨区无法兑换。` },
      { q: "余额充进去会过期吗？", a: "不会过期，Google Play 礼品卡余额一旦成功入账长期有效。" },
      { q: "卡密如果提示「已被兑换 / 代码无效」如何售后？", a: "请第一时间完整截取 Google Play 报错画面（含时间与报错文字）并联系在线客服，我们会立即核对官方出码流水。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用谷歌区域", `${c} (${code}) — 需账号地区、付款资料、网络 IP 均为${c}`],
      ["可选规格 / 面额", denom],
      ["交付格式", "Google Play 官方数字兑换码（PIN），付款后自动发码"],
      ["风控提醒", "谷歌锁区严格，首次使用强烈建议先购最小面额测试账号与网络环境"],
      ["售后保障", "官方直供白卡；因跨区/IP 风控导致拦截不支持退换，无效码可核查兜底"],
    ],
  },

  steam: {
    key: "steam",
    brandName: "Steam 钱包充值卡",
    shortName: "Steam 充值卡",
    englishBadge: "Steam Wallet Official 15-Digit PIN",
    tagline: "Steam 官方 15 位钱包充值码 · 全球 21 国热门区 · 零红信风险安全买大作",
    introSummary: (r, c, cur) =>
      `适用于结算货币为 ${cur} 的 ${c}区 Steam 账号钱包充值。官方正规持牌直供，彻底远离低价黑卡/饰品倒余额导致的 Steam 红信封号风险，畅买夏促冬促史低 3A 大作、CS2 皮肤与游戏内购！`,
    theme: {
      heroGradient: "from-[#0F172A] via-[#1B2838] to-[#1E3A5F]",
      heroGlowA: "bg-sky-400/20",
      heroGlowB: "bg-indigo-400/20",
      badgeClass: "border-sky-300/35 bg-sky-400/15 text-sky-100",
      accentText: "text-[#1B4B72]",
      accentBgSoft: "bg-slate-50/75",
      accentBorder: "border-slate-200/90",
      accentIconBg: "bg-sky-100 text-[#1B4B72]",
      buttonBg: "bg-[#1B2838] hover:bg-[#121D29]",
      codeText: "text-[#1B4B72]",
      guaranteeBorder: "border-sky-200/90",
      guaranteeBg: "from-slate-50 via-sky-50/40 to-white",
      guaranteeTitle: "text-slate-900",
    },
    codeFormat: {
      title: "Steam 官方 15 位钱包充值码交付格式",
      subtitle: "支付完成后系统自动向正规渠道直供 15 位官方 Steam Wallet Code（支持客户端与网页一键粘贴）：",
      sampleCode: "XXXXX-XXXXX-XXXXX",
      sampleComment: "// Steam Wallet Official 15-Digit Code（示例格式）",
      anatomy: ["① 15 位官方钱包代码", "② 零红信白卡货源", "③ 立即解锁 5 美元社区限制", "④ 余额永久有效不过期"],
      promises: ["正规渠道绝无红信/黄信风险", "无需交出账号密码自助充值", "支持全区主流热门币种"],
    },
    officialRedeemUrl: "https://store.steampowered.com/account/redeemwalletcode",
    officialRedeemLabel: "前往 Steam 官方网页兑换钱包充值码",
    guarantees: [
      { title: "拒绝黑卡 · 零红信保障", desc: "市面上挂刀/低价黑卡随时可能触发 Valve 红信封禁交易与社区权限。本站正规渠道白卡直供，大号安心充。" },
      { title: "5 美元新号一键解除限制", desc: "外区新号首次充值满等值 $5 USD 即可立即解除加好友、发评测与社区市场受限状态。" },
      { title: "7×24h 自动发码秒入账", desc: "夏促、秋促、冬促、黑五史低大促随时下单秒出码，不错过任何限时特惠。" },
    ],
    highlights: (r, c) => [
      { title: "覆盖 21 个 Steam 热门区", tag: "美/港/欧/印/越/阿等", desc: `本卡专供【${c}】商店币种的 Steam 账号，满足外区账号稳定充值与日常买游戏刚需。` },
      { title: "零红信正规白卡", tag: "大号安全首选", desc: "正规持牌渠道直供官方卡密，避免盗刷黑卡带来的账号红信与库存冻结风险。" },
      { title: "支持解锁外区新号限制", tag: "加好友 & 市场", desc: "新注册的外区账号充入等值 5 美元及以上官方充值卡，可快速解除受限账户状态。" },
      { title: "买游戏 & 社区市场全通用", tag: "CS2 / Dota2", desc: "钱包资金可直接购买全站数字游戏、DLC、CS2/Dota2 武器箱钥匙与社区市场饰品。" },
      { title: "余额永不过期", tag: "大促提前囤", desc: "充入 Steam 钱包后长期有效，提前备好余额坐等夏促/冬促一键清愿望单。" },
      { title: "7×24h 自动秒发", tag: "极速畅玩", desc: "无需排队等人工发货，支付宝 / 微信 / USDT 支付后立即取码兑换。" },
    ],
    useCases: [
      {
        title: "热门 3A 大作与外区独占锁区游戏",
        badge: "告别国区锁区",
        items: [
          { name: "国区未上架 / 锁区精品大作", desc: "美区、港区、欧区、日区轻松入库全球无阉割完整版游戏" },
          { name: "夏促 / 冬促 / 黑五史低清愿望单", desc: "官方余额结账秒入库，支持按 Steam 官方政策 2 小时内无忧退款至钱包" },
        ],
      },
      {
        title: "CS2 / Dota2 / Apex 社区市场与内购",
        badge: "饰品 & 战令",
        items: [
          { name: "CS2 优先状态 / 钥匙 / 贴纸胶囊", desc: "官方钱包直充，安全稳定不触发异常交易审查" },
          { name: "Dota 2 本子 / 游戏内商城", desc: "Apex 金币、PUBG G-Coin、战争雷霆等游戏内余额直付" },
        ],
      },
      {
        title: "Steam 新号解除 $5 受限状态",
        badge: "解锁社交权限",
        items: [
          { name: "开放添加好友 & 组队邀请", desc: "充入等值 5 美元以上即可恢复完整社区社交功能" },
          { name: "开放创意工坊 & 社区市场", desc: "自由交易卡牌、皮肤并升级个人 Steam 账号等级" },
        ],
      },
      {
        title: "软件工具与 Steam Deck 游戏库",
        badge: "多场景适用",
        items: [
          { name: "Wallpaper Engine / Lossless Scaling", desc: "Steam 商店正版桌面神软与效率工具直接余额购入" },
          { name: "Steam Deck 掌机随时买随时玩", desc: "掌机端与 PC 端钱包余额实时同步" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "Steam 网页端（推荐）",
      secondaryLabel: "Steam PC 客户端",
      primarySteps: (r, c, cur) => [
        { step: "01", title: `核对 Steam 钱包币种为 ${cur}`, desc: `打开 Steam 账户明细，确认您当前的商店国家/钱包货币为【${c} / ${cur}】（Valve 已禁止大多数跨币种充值卡兑换）。` },
        { step: "02", title: "打开官方充值码兑换页", desc: "访问 store.steampowered.com/account/redeemwalletcode 并登录您的 Steam 账号。" },
        { step: "03", title: "粘贴 15 位官方卡密", desc: "复制本站「我的订单」交付的 15 位 Steam 钱包代码粘贴进去并点击「继续」。" },
        { step: "04", title: `${cur} 余额即刻到账`, desc: "核对金额无误后余额秒入账，马上可以清空愿望单！" },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: "打开 Steam 桌面客户端", desc: `登录您的【${c} (${cur})】Steam 账号。` },
        { step: "02", title: "点击「游戏」→「兑换 Steam 钱包充值码」", desc: "在客户端顶部菜单栏选择「游戏（Games）」→「兑换 Steam 钱包充值码（Redeem a Steam Wallet Code）」。" },
        { step: "03", title: "输入 15 位充值码", desc: "粘贴卡密点击「继续」完成校验。" },
        { step: "04", title: `右上角 ${cur} 余额即时更新`, desc: "入账后即可直接在商店与市场消费。" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. Steam 严格执行「同币种兑换规则」（不可跨币种！）", desc: `Valve 官方已规定：数字钱包充值码必须与账号当前钱包货币完全一致！本商品为【${cur} (${c})】专用码，国区人民币 (CNY) 或其他不同币种账号将提示「无法在您的国家/地区激活」，下单前请务必核对账号右上角钱包货币！` },
      { title: "2. 不可仅凭礼品卡强行跨区转区", desc: "Steam 更改商店国家/地区需要对应国家的本地支付方式，单纯输入其他币种的充值码通常无法自动转区，请勿买错币种尝试转区。" },
      { title: "3. 一次性官方卡密不可退换", desc: "15 位充值码发出后无法二次核销或回收，请务必核对币种后再付款。" },
    ],
    crossSell: {
      title: "需要现成的外区 Steam 成品账号？",
      subtitle: "本站「数字 / 社媒账号 → Steam」专区提供多区成品账号，搭配对应币种钱包卡直接开玩。",
      href: "/products/digital-accounts?category=steam",
      buttonLabel: "去选购 Steam 账号",
    },
    faqs: (r, c, cur) => [
      { q: `我的 Steam 国区账号（CNY）能用这张 ${cur} 充值卡吗？`, a: `不可以！Valve 已经关闭绝大多数跨币种充值卡自动换汇功能。本卡仅限钱包货币为【${cur}】的【${c}】账号充值（若为全新从未消费过的空白号，需确认注册地区及首次激活规则）。` },
      { q: "充值卡会不会导致我的 Steam 账号吃红信？", a: "不会！红信通常源于黑卡盗刷或违规跨区低价倒卖。本站卡密全部通过海外持牌正规数字卡密通道直供，安全正规。" },
      { q: "充完以后能在社区市场直接买 CS2 皮肤吗？", a: "如果您的账号本身已经开启 Steam 手机令牌满 15 天且不是新解除限制的受限号，官方充值卡入账后余额可立即在社区市场消费，无冷却等待期。" },
      { q: "兑换时提示「此 Steam 钱包充值码无法在您所在国家/地区激活」怎么办？", a: `说明您的 Steam 账号当前商店币种不是【${cur}】（或账号区域与该卡不符）。请检查右上角账号明细中的「国家/地区」设置。` },
      { q: "充值码有过期时间吗？", a: "正规 Steam 钱包充值码兑换入账后余额永久有效，不会清零。" },
      { q: "如果同币种账号提示「代码无效」怎么售后？", a: "请截取包含「Steam 账号明细币种显示 + 兑换报错提示」的完整截图，附上订单号联系在线客服核查官方发码记录。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用商店币种", `${c} (${code}) — 仅限钱包货币为 ${cur} 的 Steam 账号`],
      ["可选规格 / 面额", denom],
      ["交付格式", "15 位 Steam Wallet 官方数字充值码（PIN），付款后自动秒发"],
      ["适用消费", "Steam 游戏本体 / DLC / 游戏内购 / 社区市场 / 解除 $5 限制"],
      ["售后保障", "官方白卡零红信风险；一次性数字卡密发出后不支持无理由退换"],
    ],
  },

  netflix: {
    key: "netflix",
    brandName: "Netflix 奈飞礼品卡",
    shortName: "Netflix 礼品卡",
    englishBadge: "Netflix Official Subscription PIN",
    tagline: "Netflix 官方礼品卡充值码 · 免绑海外信用卡 · 独享 4K 杜比视界原画观影",
    introSummary: (r, c, cur) =>
      `适用于 ${c}区 (${cur}) Netflix 账号免外卡续费与开号。告别共享拼车号被踢、同户验证拦截与记录串号困扰，自己掌控主账号，充入礼品卡余额按月自动扣费，丝滑畅看 4K HDR 全球原创新剧！`,
    theme: {
      heroGradient: "from-[#450A0A] via-[#991B1B] to-[#18181B]",
      heroGlowA: "bg-red-500/25",
      heroGlowB: "bg-rose-500/20",
      badgeClass: "border-red-300/35 bg-red-500/20 text-red-100",
      accentText: "text-[#DC2626]",
      accentBgSoft: "bg-red-50/45",
      accentBorder: "border-red-200/85",
      accentIconBg: "bg-red-100 text-[#DC2626]",
      buttonBg: "bg-[#E50914] hover:bg-[#B91C1C]",
      codeText: "text-[#B91C1C]",
      guaranteeBorder: "border-red-200/90",
      guaranteeBg: "from-red-50 via-rose-50/35 to-white",
      guaranteeTitle: "text-red-950",
    },
    codeFormat: {
      title: "Netflix 官方 11 位礼品卡 PIN 交付格式",
      subtitle: "支付成功后系统全自动直供并交付奈飞官方礼品卡兑换码（支持网页端直接续费或新号开户）：",
      sampleCode: "XXXX-XXXX-XXX",
      sampleComment: "// Netflix Official Gift Card PIN（示例格式，以实际交付为准）",
      anatomy: ["① 奈飞官方礼品卡 PIN", "② 严格匹配账户币种区", "③ 免绑外卡自动抵扣月费", "④ 余额用完自动停扣不透支"],
      promises: ["彻底告别拼车同户验证烦恼", "零海外信用卡扣款风控", "7×24h 支付后全自动秒发"],
    },
    officialRedeemUrl: "https://www.netflix.com/redeem",
    officialRedeemLabel: "前往 Netflix 官方兑换页",
    guarantees: [
      { title: "官方直供 · 稳定续费不掉会员", desc: "正规持牌渠道官方卡密，充入您自己的 Netflix 账号，无需担心合租车主跑路或翻车。" },
      { title: "免海外信用卡 · 绝不自动乱扣费", desc: "使用礼品卡余额按月抵扣，余额用尽后仅自动暂停续费，无需绑定个人信用卡，零乱扣费隐患。" },
      { title: "全自动发码 · 售后核查兜底", desc: "付款秒发 PIN 码，若遇无效码请保留完整截图联系在线客服核查。" },
    ],
    highlights: (r, c) => [
      { title: "独享主号告别同户限制", tag: "自己当车主", desc: "Netflix 现已严打跨设备拼车，用礼品卡为本人账号充值，彻底告别「您不在同户家庭」弹窗。" },
      { title: "支持 4K 杜比视界 Premium", tag: "顶级视听", desc: "余额入账后可自由在账户设置里选择标准版或 4K 超高清 Premium 套餐，随心切换。" },
      { title: "支持老号续费 & 新号激活", tag: "一卡两用", desc: `支持为已有【${c}】账号无缝续费，也支持在对应区环境下用礼品卡作为唯一支付方式注册新号。` },
      { title: "免绑海外双币信用卡", tag: "无拒付烦恼", desc: "绕开奈飞对虚拟卡和国内双币卡的频繁拒付，输入 PIN 码即可轻松观看。" },
      { title: "余额可按天精确折算", tag: "不浪费一分钱", desc: "即使余额不足整月，Netflix 也会自动按比例换算可观看天数，并用完提前邮件提醒。" },
      { title: "覆盖 13 国热门区域", tag: "多区可选", desc: "覆盖美、英、澳、欧、巴西、墨西哥、波兰、南非等 13 国官方礼品卡，满足各区老号续费。" },
    ],
    useCases: [
      {
        title: "4K 超高清剧集 & 电影大片",
        badge: "无删减原画",
        items: [
          { name: "怪奇物语 / 鱿鱼游戏 / 三体 / 纸牌屋", desc: "官方自制顶级剧集全球同步首发，支持简繁中文字幕" },
          { name: "4K HDR + Dolby Atmos 空间音频", desc: "电视、Apple TV、Mac、iPhone 全端拉满顶级画质" },
        ],
      },
      {
        title: "摆脱拼车翻车 & 独立观影记录",
        badge: "独享更舒心",
        items: [
          { name: "专属推荐算法 & 独立片单", desc: "再也不用忍受拼车陌生人改密码、删观影进度或抢占屏幕名额" },
          { name: "随时改套餐 / 随时暂停", desc: "追完剧不充卡即自动停扣，想看新剧再来充一张即可恢复" },
        ],
      },
      {
        title: "已有海外老号续费刚需",
        badge: "无缝衔接",
        items: [
          { name: "巴西 / 墨西哥 / 欧洲 / 美英老号", desc: "手头已有对应区 Netflix 账号？充入同币种礼品卡直接延长期限" },
          { name: "支持多张叠加一次充半年/一年", desc: "连续兑换多张礼品卡自动累加账户余额，省去每月操作" },
        ],
      },
      {
        title: "海外追番 & 纪录片学习",
        badge: "语言学习利器",
        items: [
          { name: "日漫新番 & 双语字幕学习", desc: "配合浏览器双语插件看剧学英语/日语，画质清晰稳定" },
          { name: "高分自然/科技/历史纪录片", desc: "海量 4K 纪录片全家人共享观影乐趣" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "已有账号续费",
      secondaryLabel: "全新账号用卡开通",
      primarySteps: (r, c, cur) => [
        { step: "01", title: `确认账号账单币种为 ${cur}`, desc: `登录 Netflix 账户页查看「会员资格与账单」，确认您的账户结算货币与【${c} (${cur})】一致。` },
        { step: "02", title: "访问 netflix.com/redeem", desc: "在浏览器打开官方兑换入口（或在账户设置点击「兑换礼品卡或促销代码」）。" },
        { step: "03", title: "输入官方礼品卡 PIN 码", desc: "粘贴本站「我的订单」内自动发放的卡密并点击「兑换」。" },
        { step: "04", title: `${cur} 余额入账自动顺延`, desc: "兑换成功后余额立即记入账户，下个账单日自动优先扣减余额！" },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: `切换至【${c}】干净网络`, desc: `注册新号时请先开启【${c}】稳定原生流媒体解锁节点，访问 netflix.com/redeem。` },
        { step: "02", title: "直接输入卡密开启注册", desc: "在兑换页粘贴卡密后按提示输入您的新邮箱并设置登录密码。" },
        { step: "03", title: "选择观影套餐档位", desc: "根据需求选择 Standard 或 4K Premium 套餐，确认用礼品卡余额支付。" },
        { step: "04", title: "完成开号即刻追剧", desc: `提示绑定手机时按指引完成即可开始畅享 ${cur} 区 Netflix 全站内容。` },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 严格匹配账户币种（重要！）", desc: `Netflix 礼品卡只能充入「账单货币与礼品卡货币完全一致」的账号。本卡专供【${c} / ${cur}】账号使用；若您的账号通过 Apple/Google 第三方代扣订阅，需先取消第三方代扣待周期结束后再用礼品卡续费。` },
      { title: "2. 观影需自备支持解锁 Netflix 的海外网络", desc: "本商品为官方充值卡密，不包含网络代理工具；新号注册及跨区观影请配合稳定的海外流媒体解锁节点，部分区域新号可能受 30 天地区锁观看限制。" },
      { title: "3. 一次性官方 PIN 码售出不退", desc: "礼品卡一经发出无法回收，下单前请务必确认您的 Netflix 账号币种与本卡一致。" },
    ],
    faqs: (r, c, cur) => [
      { q: `我的 Netflix 账号目前是其他国家的币种，能用这张 ${cur} 卡吗？`, a: `不可以！Netflix 要求礼品卡币种必须与账号账单币种一致。如果您的账号当前不是【${cur}】，请返回 Netflix 分类选择与您账号一致的国家，或待当前会员完全过期后在对应区重新激活。` },
      { q: "我的账号是通过 Apple 内购或运营商套餐扣费的，怎么用礼品卡？", a: "通过 Apple / 运营商代扣的账号无法直接叠加官方礼品卡。需先关闭第三方自动续费，等当前周期彻底到期变成未订阅状态后，再访问 netflix.com/redeem 用礼品卡恢复会员。" },
      { q: "余额充进去不够整月怎么办？", a: "不用担心！Netflix 会自动按天精确折算您的余额可观看天数，例如够看 18 天就会完整给您 18 天会员，不会吞掉零头。" },
      { q: "兑换时提示「此代码无法在您的国家/地区使用」怎么办？", a: `请检查两处：① 您当前浏览器网络 IP 是否位于【${c}】；② 您的账号历史账单币种是否为【${cur}】。两者匹配后刷新页面重试即可。` },
      { q: "能把多张礼品卡一起充进同一个账号吗？", a: "可以！支持连续兑换多张同币种礼品卡，金额自动累加，下期扣款依次顺延。" },
      { q: "卡密如果提示「代码无效」或「已被兑换」如何处理？", a: "请第一时间完整截取 Netflix 兑换页的报错提示与订单号联系在线客服，我们会立即核查官方发货记录。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用账单区域", `${c} (${code}) — 仅限账单货币为 ${cur} 的 Netflix 账号`],
      ["可选规格 / 面额", denom],
      ["交付格式", "Netflix 官方礼品卡 PIN 码，支付后 7×24h 自动发码"],
      ["支持画质", "支持 Standard / 4K 超高清 Premium 套餐抵扣（具体套餐在官网任选）"],
      ["售后保障", "官方正规白卡；一次性数字卡密发出后不支持无理由退换"],
    ],
  },

  openai: {
    key: "openai",
    brandName: "OpenAI / ChatGPT 官方礼品卡",
    shortName: "OpenAI 礼品卡",
    englishBadge: "OpenAI Official Gift Card PIN",
    tagline: "OpenAI 官方数字礼品卡 · 免绑海外信用卡自助充值 ChatGPT 余额",
    introSummary: (r, c, cur) =>
      `适用于 ${c}区 (${cur}) OpenAI / ChatGPT 个人账号官方自助充值。无需交出账号密码、免绑海外 Visa/MasterCard 信用卡，在官方页面输入卡密即可充入账单余额，用于 ChatGPT Plus / Pro 订阅或官方消费抵扣。`,
    theme: {
      heroGradient: "from-[#064E3B] via-[#047857] to-[#0F172A]",
      heroGlowA: "bg-emerald-400/25",
      heroGlowB: "bg-teal-300/20",
      badgeClass: "border-emerald-300/35 bg-emerald-400/15 text-emerald-100",
      accentText: "text-[#059669]",
      accentBgSoft: "bg-emerald-50/50",
      accentBorder: "border-emerald-200/85",
      accentIconBg: "bg-emerald-100 text-[#059669]",
      buttonBg: "bg-[#10A37F] hover:bg-[#059669]",
      codeText: "text-[#047857]",
      guaranteeBorder: "border-emerald-200/90",
      guaranteeBg: "from-emerald-50 via-teal-50/35 to-white",
      guaranteeTitle: "text-emerald-950",
    },
    codeFormat: {
      title: "OpenAI 官方礼品卡 PIN 交付格式",
      subtitle: "支付成功后系统全自动直供并派发 OpenAI 官方数字兑换码（可在「我的订单」一键复制）：",
      sampleCode: "OAI-XXXX-XXXX-XXXX",
      sampleComment: "// OpenAI Official Gift Card PIN（示例格式，以实际交付为准）",
      anatomy: ["① OpenAI 官方正版卡密", "② 对应国家/币种账号", "③ 全程免交账号密码", "④ 7×24h 支付后自动秒发"],
      promises: ["官方一手正版授权直供", "免海外信用卡防 Stripe 拒付", "本人账号自主兑换更安全"],
    },
    officialRedeemUrl: "https://chatgpt.com/",
    officialRedeemLabel: "前往 ChatGPT / OpenAI 官网兑换",
    guarantees: [
      { title: "官方一手正版直供", desc: "正规持牌渠道官方数字卡密，避免黑卡或异常虚拟卡导致的 OpenAI 封号风险。" },
      { title: "全程无需交出账号密码", desc: "发码后由您在自己账号内自助核销，隐私与聊天记录完全掌握在本人手中。" },
      { title: "异常码优先核查兜底", desc: "如首次兑换提示代码异常，请保留含账号地区与错误提示的完整截图联系在线客服核验。" },
    ],
    highlights: (r, c) => [
      { title: "绕开外币卡拒付", tag: "告别 Stripe 拦截", desc: `无需申请${c}当地银行卡或高手续费虚拟卡，用人民币/余额即可自助获取官方卡密。` },
      { title: "本人主号安全自主充", tag: "零共享风控", desc: "直接兑换至您的个人 OpenAI 账号，无需提供账号密码，彻底告别代充风控与共享掉线。" },
      { title: "支持订阅与余额抵扣", tag: "Plus / Pro", desc: "按 OpenAI 官方礼品卡条款抵扣 ChatGPT 订阅计划或适用官方数字服务账单。" },
      { title: "多档面额灵活选购", tag: "按需充值", desc: "覆盖主流面额档位，按月按季灵活安排预算，用多少充多少不担心自动乱扣费。" },
      { title: "7×24h 全自动秒发", tag: "即买即用", desc: "系统全天自动实时配码，深夜续费或紧急工作需要也能几秒拿到卡密。" },
      { title: "官方正规账单留痕", tag: "安心稳定", desc: "白卡正规来源，稳定长期使用个人账号，不留异常拒付记录。" },
    ],
    useCases: [
      {
        title: "ChatGPT 个人订阅续费",
        badge: "主力刚需",
        items: [
          { name: "ChatGPT Plus / Pro 订阅抵扣", desc: "在支持礼品卡支付的区域账号内直接用于订阅续费与计划升级" },
          { name: "免绑信用卡防自动续扣", desc: "适合不想长期绑定个人银行卡的用户，按需充入余额可控消费" },
        ],
      },
      {
        title: "高效办公与学习助手",
        badge: "生产力加倍",
        items: [
          { name: "深度研究 / 编程 / 文档分析", desc: "解锁最新旗舰模型、代码解释器、长上下文与图像生成等核心能力" },
          { name: "多端同步个人知识库", desc: "Web、iOS、Android 与桌面客户端同一账号同步保存历史记录" },
        ],
      },
      {
        title: "亲友与团队礼品馈赠",
        badge: "实用好礼",
        items: [
          { name: "独立卡密随时转赠", desc: "发码后可将官方兑换码作为实用数字礼品赠予同事、朋友或留学生" },
          { name: "零敏感信息交接", desc: "受赠方直接充入本人账号即可使用，无需交换任何密码" },
        ],
      },
      {
        title: "对比站内 AI 代充专区",
        badge: "按需选择",
        items: [
          { name: "礼品卡：适合已有对应区账号自助充", desc: "自主核销、免交密码，适合熟悉对应国家区规则的个人用户" },
          { name: "AI 会员代充/成品号：开箱即用", desc: "如无外区环境或需要直接拿现成号，可前往本站 AI 会员专区选购" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "网页端自助兑换（推荐）",
      secondaryLabel: "账号地区核对指引",
      primarySteps: (r, c, cur) => [
        { step: "01", title: `核对账号地区为【${c} (${cur})】`, desc: `登录您的 ChatGPT / OpenAI 账号，确认账户计费国家/币种与本卡【${c} / ${cur}】一致。` },
        { step: "02", title: "进入官方账单 / 兑换入口", desc: "在 chatgpt.com 账户设置 → 订阅/账单管理中找到礼品卡兑换（Redeem Gift Card）入口。" },
        { step: "03", title: "粘贴官方礼品卡 PIN 码", desc: "复制本站「我的订单」自动发放的纯兑换码，确认无前后空格后提交。" },
        { step: "04", title: `${cur} 余额/权益立即生效`, desc: "核销成功后余额即刻计入账户，可在订阅结算时直接抵扣使用。" },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: "区分官方礼品卡与代充服务", desc: "本商品为官方数字卡密（PIN），由买家自行在 OpenAI 官方入口兑换，非人工登录代充。" },
        { step: "02", title: `使用【${c}】纯净网络环境`, desc: `兑换时建议使用与卡密地区【${c}】一致的稳定网络环境，避免触发 OpenAI 地区风控校验。` },
        { step: "03", title: "确认未存在冲突的第三方订阅", desc: "若账号当前通过 Apple App Store / Google Play 内购续费，请先等第三方订阅周期结束。" },
        { step: "04", title: `按需勾选 ${cur} 计划完成抵扣`, desc: "入账后即可在账户订阅页面直接启用对应计划。" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 严格区分礼品卡地区与币种", desc: `本商品为【${c} (${cur})】OpenAI 官方礼品卡，仅支持对应区域与币种的账号兑换；跨区账号可能导致官方拒绝核销。` },
      { title: "2. 请区分「官方礼品卡」与「AI 会员代充/成品号」", desc: "本商品自动发放官方纯 PIN 兑换码供个人账号自助使用；如果您希望购买现成独享号或代充服务，请前往「AI 会员充值」专区。" },
      { title: "3. 一次性数字卡密售出不退换", desc: "官方卡密一经发出无法二次回收，请务必在付款前核对您的账号地区及兑换说明。" },
    ],
    crossSell: {
      title: "想直接购买开箱即用的 ChatGPT Plus 独享号或代充？",
      subtitle: "本站「AI 会员充值 → ChatGPT」提供 Plus/Pro 成品号与官充方案，免折腾外区环境。",
      href: "/products/ai-membership?category=chatgpt",
      buttonLabel: "去选购 ChatGPT 会员",
    },
    faqs: (r, c, cur, countryCode) => [
      { q: "OpenAI 礼品卡和站内「AI 会员充值」有什么区别？", a: "OpenAI 礼品卡发放的是官方正版纯兑换码（PIN），由您在自己的账号中自助兑换，免交密码；「AI 会员充值」则提供现成成品号或直充方案，适合不想折腾地区/账单设置的用户。" },
      { q: `非 ${c} 区的 OpenAI 账号能兑换这张 ${cur} 卡密吗？`, a: `不可以。OpenAI 礼品卡按发行国家与结算币种锁区，本卡仅适用于【${c} (${cur})】地区账号，请勿跨区购买。` },
      countryCode === "US"
        ? { q: "美区 OpenAI 账单地址怎么填能免消费税？", a: "如果使用美区账号在官方结账页要求补充美国账单地址，填写美国免税州地址（如俄勒冈 Oregon 97201、特拉华 Delaware 19801）即可避免额外消费税。" }
        : { q: `在 ${c} 区兑换时对网络环境有什么建议？`, a: `建议在兑换前切换至与【${c}】匹配的稳定纯净网络，并确保账号账单地区设置为【${c}】，可大幅降低官方风控拦截概率。` },
      { q: "付款后多久拿到卡密？", a: "7×24h 全自动直供，付款成功后通常数秒至几十秒自动交付至「我的订单」与您的联系邮箱。" },
      { q: "遇到提示代码异常怎么售后？", a: "请完整截取官方兑换页的报错提示与当前账号区域页面，携带订单号联系在线客服，我们会第一时间核查发码凭证。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用账号地区", `${c} (${code}) — 仅限对应 ${cur} 区域 OpenAI / ChatGPT 账号`],
      ["可选规格 / 面额", denom],
      ["交付格式", "OpenAI 官方数字礼品卡兑换码（PIN），付款后 7×24h 自动发码"],
      ["适用场景", "ChatGPT 个人订阅与 OpenAI 官方礼品卡适用余额抵扣"],
      ["售后保障", "官方一手正版直供；一次性卡密发出后不支持无理由退换，异常码凭证核实兜底"],
    ],
  },

  roblox: {
    key: "roblox",
    brandName: "Roblox 罗布乐思",
    shortName: "Roblox 礼品卡",
    englishBadge: "Roblox Official Robux PIN",
    tagline: "Roblox 官方数字点卡 · 兑换 Robux 虚拟币 & Roblox Premium 会员",
    introSummary: (r, c, cur) =>
      `适用于 ${c}区 (${cur}) Roblox 账号自助充值。官方正版一手 PIN 码直发，免绑海外信用卡，充入 Roblox Credit 后可在官网自由兑换 Robux 游戏币、开通 Roblox Premium 会员并领取官方限定虚拟饰品。`,
    theme: {
      heroGradient: "from-[#1E293B] via-[#334155] to-[#0F172A]",
      heroGlowA: "bg-slate-400/25",
      heroGlowB: "bg-sky-400/15",
      badgeClass: "border-slate-300/35 bg-slate-400/15 text-slate-100",
      accentText: "text-slate-800",
      accentBgSoft: "bg-slate-50/75",
      accentBorder: "border-slate-200/90",
      accentIconBg: "bg-slate-200 text-slate-800",
      buttonBg: "bg-slate-900 hover:bg-slate-800",
      codeText: "text-slate-900",
      guaranteeBorder: "border-slate-200/90",
      guaranteeBg: "from-slate-50 via-zinc-50/40 to-white",
      guaranteeTitle: "text-slate-900",
    },
    codeFormat: {
      title: "Roblox 官方 PIN 兑换码交付格式",
      subtitle: "支付成功后系统自动提取官方库存并派发 Roblox 礼品卡 PIN 码（支持官网网页端一键兑换）：",
      sampleCode: "RI-XXXX-XXXX-XXXX",
      sampleComment: "// Roblox Official Gift Card PIN（示例格式，以实际交付为准）",
      anatomy: ["① Roblox 官方正版 PIN", "② 充入 Roblox 账号余额", "③ 自由换购 Robux/会员", "④ 兑换即送官方限定饰品"],
      promises: ["官方一手白卡零封号风险", "无需提供 Roblox 账号密码", "支持 PC / 手机浏览器一键兑换"],
    },
    officialRedeemUrl: "https://www.roblox.com/redeem",
    officialRedeemLabel: "前往 Roblox 官方兑换页",
    guarantees: [
      { title: "官方一手直供防封号", desc: "全部卡密均为 Roblox 官方正规分销一手库存，杜绝黑卡与盗刷代充导致的账号封禁。" },
      { title: "免交密码全程自助", desc: "无需把 Roblox 账号和密码交给第三方代充，拿到 PIN 码在 roblox.com/redeem 亲自核销。" },
      { title: "秒级发码售后兜底", desc: "7×24h 自动发码，若首次兑换遇到报错请保留完整截图联系客服核查发码凭证。" },
    ],
    highlights: (r, c) => [
      { title: "自由兑换 Robux", tag: "热门皮肤道具", desc: "充入 Roblox Credit 余额后，可在官网 Robux 商店直接购买对应档位 Robux 游戏币。" },
      { title: "支持开通 Premium", tag: "月度会员福利", desc: "可用账户余额开通 Roblox Premium 会员，享受每月赠送 Robux、道具交易及专属折扣。" },
      { title: "赠官方虚拟限定物品", tag: "每月轮换饰品", desc: "官方兑换 Roblox 礼品卡时通常会按当月活动附赠专属虚拟 avatar 装扮道具。" },
      { title: "免绑海外信用卡", tag: "人民币直购", desc: `无需申请${c}当地银行卡，支付宝 / 微信 / USDT / 余额付款即可极速获得官方卡密。` },
      { title: "全平台进度互通", tag: "PC / 手机 / 主机", desc: "在浏览器兑换 Robux 后，立即同步至您的 PC、iOS、Android、Xbox 与 PlayStation 客户端。" },
      { title: "家长控制友好", tag: "预算可控", desc: "用礼品卡固定面额给孩子充值，避免绑定家长信用卡导致误操作大额扣款。" },
    ],
    useCases: [
      {
        title: "Robux 游戏币与热门玩法通行证",
        badge: "高频刚需",
        items: [
          { name: "Blox Fruits / Adopt Me / Brookhaven", desc: "购买热门体验内的 Game Pass 通行证、双倍经验与稀有宠物道具" },
          { name: "角色外观与限定 Avatar 装扮", desc: "在 Roblox Avatar 商店购入炫酷皮肤、表情动作与 UGC 创意饰品" },
        ],
      },
      {
        title: "Roblox Premium 官方会员",
        badge: "进阶玩家必选",
        items: [
          { name: "每月固定返还 Robux", desc: "开通会员后每月自动发放对应档位 Robux 与购买加成福利" },
          { name: "解锁道具交易与创作分成", desc: "支持交易限量饰品并享受平台专属会员特权" },
        ],
      },
      {
        title: "安全送礼与青少年零花预算",
        badge: "免绑卡更安心",
        items: [
          { name: "生日/节日数字游戏礼卡", desc: "独立 PIN 码发给朋友或孩子即可直接兑换，无需共享支付方式" },
          { name: "多张卡密自由叠加", desc: "支持连续兑换多张同币种礼品卡累计账户 Credit 余额" },
        ],
      },
      {
        title: "全端通用即时同步",
        badge: "一处充全端用",
        items: [
          { name: "网页兑换全平台可用", desc: "在浏览器兑换完成后，手机 App 与电脑客户端刷新即可看到最新 Robux" },
          { name: "官方账单安全稳定", desc: "拒绝灰产 Robux 转账风控，稳保珍贵高等级主号安全" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "浏览器网页兑换（官方唯一）",
      secondaryLabel: "Credit 转 Robux 步骤",
      primarySteps: (r, c, cur) => [
        { step: "01", title: "浏览器打开 roblox.com/redeem", desc: "Roblox 礼品卡仅支持在浏览器网页端兑换（App 内无输入入口），请先登录您的国际服 Roblox 账号。" },
        { step: "02", title: "粘贴官方礼品卡 PIN 码", desc: "复制本站「我的订单」交付的完整卡密粘贴到 Code 输入框中。" },
        { step: "03", title: "点击 Redeem 确认入账", desc: `系统校验后将把对应 ${cur} 金额存入您的 Roblox Credit 余额，并可能赠送当月限定装扮。` },
        { step: "04", title: "一键转换为 Robux", desc: "在兑换成功弹窗直接点击「Convert to Robux」或前往官方购买页用 Credit 余额换购 Robux。" },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: "进入账户 Settings → Billing", desc: `登录 roblox.com 查看 Roblox Credit 余额，确认刚刚充入的 ${cur} 金额已到账。` },
        { step: "02", title: "选择 Robux 套餐或 Premium", desc: "打开 Robux 购买页或 Premium 订阅页，选择不超过当前余额的套餐档位。" },
        { step: "03", title: "付款方式选择 Roblox Credit", desc: "在结账页面勾选使用「Roblox Credit」抵扣，无需再填信用卡。" },
        { step: "04", title: "点击提交秒到账", desc: "Robux 即刻发放到账户，零头余额也可在 Billing 页面直接按汇率转换为 Robux。" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 仅支持国际服 Roblox 账号（需匹配币种区域）", desc: `Roblox 已逐步实行区域币种校验，本卡为【${c} (${cur})】官方卡密，请确认您的国际服 Roblox 账号国家/币种与本卡一致；不支持国服罗布乐思。` },
      { title: "2. 请在浏览器网页端兑换（非 App 内）", desc: "iOS / Android 版 Roblox App 不提供礼品卡输入框，请使用手机或电脑浏览器访问 roblox.com/redeem 完成兑换。" },
      { title: "3. 一次性数字卡密发出不退换", desc: "PIN 码一经系统派发无法回收，请核对账号与币种后再下单。" },
    ],
    faqs: (r, c, cur) => [
      { q: "为什么兑换完显示的是钱（Roblox Credit）而不是直接变成 Robux？", a: "这是 Roblox 官方的标准流程：礼品卡会先充入您的 Roblox Credit 余额，随后点击「Convert to Robux」或在买 Robux/Premium 时选择用 Credit 付款即可立刻变成 Robux！" },
      { q: `我的账号不是 ${c} 区能用这张 ${cur} Roblox 礼品卡吗？`, a: `不建议跨区购买。Roblox 官方已加强礼品卡发行国家与账号地区的一致性校验，请确保您的账号区域与本卡【${c} (${cur})】一致。` },
      { q: "国服（腾讯罗布乐思）可以用吗？", a: "不可以！本商品仅限国际服官网（roblox.com）账号使用。" },
      { q: "兑换后剩余的一点点零钱 Credit 会浪费吗？", a: "不会！在 roblox.com/redeem 或账户 Billing 页面中，官方提供「Convert to Robux」按钮，可将剩余 Credit 按比例直接换算成 Robux。" },
      { q: "如果兑换提示 Invalid Code 怎么处理？", a: "请检查是否误把字母 O 和数字 0 输混，建议直接点订单页的一键复制；若仍异常请保留完整网页报错截图与订单号联系在线客服核查。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用账号地区", `${c} (${code}) — 国际服 Roblox 账号（币种 ${cur}）`],
      ["可选规格 / 面额", denom],
      ["交付格式", "Roblox 官方数字礼品卡 PIN 码，付款后 7×24h 自动发码"],
      ["适用消费", "Roblox Credit 余额 / Robux 游戏币 / Roblox Premium 会员"],
      ["售后保障", "官方正规一手白卡；一次性数字卡密发出后不支持无理由退换"],
    ],
  },

  valorant: {
    key: "valorant",
    brandName: "Valorant / Riot 拳头点卡",
    shortName: "Valorant 拳头点卡",
    englishBadge: "Riot Games Official PIN",
    tagline: "拳头官方直供预付卡 · 秒充无畏契约 VP 点券 & 英雄联盟 RP",
    introSummary: (r, c, cur) =>
      `适用于 ${c}区 (${cur}) Riot Games 国际服账号客户端自助充值。免绑外币信用卡、零黑卡回退封号风险，在无畏契约（Valorant）商店输入预付卡密即可秒到账 VP 点券，轻松入手夜市折扣与限定套装皮肤！`,
    theme: {
      heroGradient: "from-[#4C0519] via-[#BE123C] to-[#0F172A]",
      heroGlowA: "bg-rose-500/30",
      heroGlowB: "bg-red-400/20",
      badgeClass: "border-rose-300/35 bg-rose-500/20 text-rose-100",
      accentText: "text-[#E11D48]",
      accentBgSoft: "bg-rose-50/50",
      accentBorder: "border-rose-200/85",
      accentIconBg: "bg-rose-100 text-[#E11D48]",
      buttonBg: "bg-[#FF4655] hover:bg-[#E11D48]",
      codeText: "text-[#BE123C]",
      guaranteeBorder: "border-rose-200/90",
      guaranteeBg: "from-rose-50 via-red-50/35 to-white",
      guaranteeTitle: "text-rose-950",
    },
    codeFormat: {
      title: "Valorant / Riot 官方预付卡 PIN 格式",
      subtitle: "支付成功后系统全自动派发拳头官方预付卡兑换码（在游戏客户端内直接输入兑换）：",
      sampleCode: "RA-XXXX-XXXX-XXXX-XXXX",
      sampleComment: "// Riot Games Official Prepaid PIN（示例格式，以实际交付为准）",
      anatomy: ["① 拳头官方正版 PIN 码", "② 严格匹配 Riot 服务器区", "③ 客户端内直接输入秒到账", "④ 零黑卡不收回皮肤"],
      promises: ["官方正规一手库存零封号", "免交 Riot 账号密码", "夜市/新套装上线随时秒充"],
    },
    officialRedeemUrl: "https://playvalorant.com/",
    officialRedeemLabel: "前往 Valorant 官网了解充值",
    guarantees: [
      { title: "官方正版白卡零回退", desc: "全部卡密来自国际持牌正规分销渠道，彻底杜绝黑卡代充导致的负 VP 封号与皮肤收回。" },
      { title: "客户端自助输入秒到账", desc: "全程无需向任何人交出 Riot 账号密码与邮箱验证码，在游戏客户端亲自输入 10 秒到账。" },
      { title: "异常码核查售后兜底", desc: "若首次核销遇到错误提示，请保留游戏客户端完整报错截图与账号地区信息联系在线客服。" },
    ],
    highlights: (r, c) => [
      { title: "秒抢夜市与限定套装", tag: "不再错过好皮", desc: "每日商店刷出心仪主战枪皮或夜市神折？7×24h 秒级发码，30 秒入账立即拿下。" },
      { title: "拳头全家桶跨游戏通用", tag: "VP / RP / 金币", desc: "按 Riot 预付卡官方规则，部分区域卡密同样支持在英雄联盟 (LoL) / 云顶之弈 (TFT) 客户端核销。" },
      { title: "免绑海外信用卡", tag: "告别支付失败", desc: `无需申请${c}当地银行卡或 PayPal，直接人民币/余额购入对应区官方预付卡。` },
      { title: "免交账号隐私安全", tag: "零盗号隐患", desc: "独立 PIN 码发货，无需托管代充，保护您的拳头主号与高价值皮肤库。" },
      { title: "多档面额精准凑单", tag: "按需充值", desc: "差几百 VP 买通行证或大套？按需选购单张或多张叠加，精准控制预算。" },
      { title: "官方实时直发不卡单", tag: "极速履约", desc: "全自动直连官方正版库存，新赛季通行证首发高峰期也能稳定出码。" },
    ],
    useCases: [
      {
        title: "Valorant 无畏契约 VP 点券",
        badge: "核心高频用途",
        items: [
          { name: "冠军套 / 紫金 / 掠夺 / 盖亚等限定皮肤", desc: "每日商店刷新或新套装上架时即刻用 VP 直接购买" },
          { name: "赛季战斗通行证（Battle Pass）", desc: "1000 VP 解锁整季通行证与大量 R 点升级炫彩特效" },
        ],
      },
      {
        title: "夜市折扣冲刺",
        badge: "限时必囤",
        items: [
          { name: "低折神皮秒补差额", desc: "夜市翻出高折扣皮肤时快速补齐 VP 余额，不错过限时窗口" },
          { name: "多张卡密连续累加", desc: "支持在客户端多次输入预付卡密累加 VP 总额" },
        ],
      },
      {
        title: "Riot 国际服生态通用",
        badge: "拳头预付卡",
        items: [
          { name: "英雄联盟国际服 (LoL) / 云顶之弈", desc: "支持在对应大区 Riot 游戏的「预付卡与兑换码」入口充值点券" },
          { name: "官方白卡长期稳号", desc: "正规渠道充值记录，彻底避免代充封号与负点券冻结" },
        ],
      },
      {
        title: "开黑好友数字赠礼",
        badge: "电竞好礼",
        items: [
          { name: "送队友皮肤/通行证预算", desc: "直接把独立 PIN 码转发给同区开黑好友，让对方自助兑换" },
          { name: "零跨区手滑风险", desc: "下单页清晰标注国家/大区，核对服务器后再买最放心" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "Valorant 客户端兑换（推荐）",
      secondaryLabel: "核对 Riot 账号大区",
      primarySteps: (r, c, cur) => [
        { step: "01", title: "登录国际服 Valorant 客户端", desc: `确认您的 Riot 账号归属大区与本卡【${c} (${cur})】一致（不支持国服无畏契约）。` },
        { step: "02", title: "点击右上角 VP 图标进入商店", desc: "在游戏主界面右上角点击 Valorant Points (VP) 图标打开充值方式列表。" },
        { step: "03", title: "选择「Prepaid Cards & Codes」", desc: "在支付方式中选择「预付卡和兑换码（Prepaid Cards & Codes）」。" },
        { step: "04", title: "粘贴 PIN 码点击提交秒到账", desc: "复制本站「我的订单」发放的卡密（无需空格）点击 Submit，VP 立即到账！" },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: "查看账号 Shard / 归属地区", desc: "登录 account.riotgames.com 查看您的「Country / Region（国家/地区）」设置。" },
        { step: "02", title: `核对是否属于【${c} (${cur})】可兑范围`, desc: `Riot 预付卡按大区/币种锁定，例如美区卡限 NA（北美）账号，欧区限 EU，亚太各区按对应币种核销。` },
        { step: "03", title: "确认客户端商店内可见预付卡入口", desc: "不同国家商店可用支付渠道以客户端内实际显示为准，确认有 Prepaid Cards 选项再核销。" },
        { step: "04", title: "切勿将卡密发给陌生人", desc: "预付卡密为一次性核销凭证，请仅在官方游戏客户端内本人输入。" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 严格锁区！仅限对应国际服 Riot 账号（不支持国服）", desc: `本卡密为【${c} (${cur})】拳头国际服预付卡，严禁用于腾讯国服无畏契约/国服英雄联盟；且不同海外大区（如 NA 美服、EU 欧服、AP 亚太服）互不通用，请务必核对 account.riotgames.com 中的国家/地区！` },
      { title: "2. 兑换实际到账 VP 数量以拳头官方当期汇率为准", desc: "预付卡按面额折算入账对应数量 VP，具体到账点数由 Riot 官方客户端实时结算决定。" },
      { title: "3. 一次性数字卡密发出不退换", desc: "预付卡 PIN 发出后无法回收，请在付款前再次核对账号大区。" },
    ],
    faqs: (r, c, cur) => [
      { q: "国服《无畏契约》能用这张 Valorant 预付卡吗？", a: "绝对不可以！本商品仅限国际服 Riot Games 账号使用，不支持腾讯国服。" },
      { q: `我的国际服账号不在 ${c} 区，能跨区用这张 ${cur} 卡吗？`, a: `不可以。Riot 预付卡严格按账号注册国家/大区与结算币种锁定，跨区输入会提示「此代码在您的地区无效」，请按账号实际国家选购。` },
      { q: "Valorant 卡密能充进英雄联盟国际服 (LoL) 吗？", a: "大多数地区的 Riot 预付卡在同区 Valorant 与 LoL 客户端的「Prepaid Cards & Codes」入口通用，具体以官方客户端实时支持为准。" },
      { q: "输入卡密提示无效或地区不符怎么办？", a: "请先确认输入时不含多余空格，并在 account.riotgames.com 核对账号国家；若同区首次兑换仍异常，请截取完整客户端报错与账号地区截图联系客服核查。" },
      { q: "付款后多久发码？", a: "7×24h 全自动实时直发，付款后通常 3–15 秒即可在「我的订单」查看并一键复制。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用服务器/地区", `${c} (${code}) — 仅限对应 ${cur} 区域 Riot 国际服账号`],
      ["可选规格 / 面额", denom],
      ["交付格式", "Riot Games 官方数字预付卡 PIN 码，付款后自动秒发"],
      ["适用消费", "Valorant 无畏契约 VP 点券 / 战斗通行证 / Riot 同区游戏点券"],
      ["售后保障", "官方一手白卡零封号；一次性卡密发出后不支持无理由退换"],
    ],
  },

  uber: {
    key: "uber",
    brandName: "Uber / Uber Eats 优步",
    shortName: "Uber 礼品卡",
    englishBadge: "Uber & Uber Eats Official PIN",
    tagline: "Uber 打车与 Uber Eats 外卖双用 · 充入 Uber Cash 余额永久有效",
    introSummary: (r, c, cur) =>
      `适用于 ${c}区 (${cur}) Uber 与 Uber Eats 官方 App 账户充值。输入卡密即可充入 Uber Cash 钱包余额，同时支持海外打车出行与 Uber Eats 外卖点餐，免绑当地信用卡，海外留学与差旅出行必备！`,
    theme: {
      heroGradient: "from-[#18181B] via-[#27272A] to-[#09090B]",
      heroGlowA: "bg-emerald-400/20",
      heroGlowB: "bg-zinc-400/20",
      badgeClass: "border-zinc-400/35 bg-zinc-500/20 text-zinc-100",
      accentText: "text-zinc-900",
      accentBgSoft: "bg-zinc-50/80",
      accentBorder: "border-zinc-200/90",
      accentIconBg: "bg-zinc-200 text-zinc-900",
      buttonBg: "bg-zinc-900 hover:bg-zinc-800",
      codeText: "text-zinc-900",
      guaranteeBorder: "border-zinc-200/90",
      guaranteeBg: "from-zinc-50 via-slate-50/40 to-white",
      guaranteeTitle: "text-zinc-900",
    },
    codeFormat: {
      title: "Uber / Uber Eats 官方礼品卡 PIN 格式",
      subtitle: "支付成功后系统全自动直供并派发 Uber 官方数字卡密（在 Uber / Uber Eats App 钱包内直接核销）：",
      sampleCode: "UBER-XXXX-XXXX-XXXX",
      sampleComment: "// Uber & Uber Eats Official Gift Card PIN（示例格式）",
      anatomy: ["① 官方正版数字卡密", "② 打车 + 外卖余额通用", "③ 充入 Uber Cash 钱包", "④ 按官方规则永久有效"],
      promises: ["正规持牌一手卡密防风控", "免当地银行卡轻松打车点餐", "7×24h 支付后全自动秒发"],
    },
    officialRedeemUrl: "https://www.uber.com/gift-cards/",
    officialRedeemLabel: "前往 Uber 官方礼品卡页",
    guarantees: [
      { title: "打车与外卖余额一卡通用", desc: "充入同一账号的 Uber Cash 钱包后，在 Uber 叫车与 Uber Eats 点外卖均可直接勾选抵扣。" },
      { title: "免绑外币卡省心可控", desc: "跳过海外信用卡盗刷担忧与跨境拒付问题，留学生与海外出差人士即买即用。" },
      { title: "官方一手库存售后核验", desc: "正规渠道实时出码，如首次兑换遇到系统异常请保留完整 App 报错截图联系客服核查。" },
    ],
    highlights: (r, c) => [
      { title: "打车 + 外卖双场景通用", tag: "一卡两用", desc: "无论机场接送、日常打车还是深夜点 Uber Eats 美食与生鲜杂货，统一扣减 Uber Cash。" },
      { title: "余额永久有效不过期", tag: "长期安心存", desc: "按 Uber 官方礼品卡规则，兑换入 Uber Cash 后的本金余额不会自动过期清零。" },
      { title: "适配海外留学与差旅", tag: "落地就能用", desc: `初到${c}还没办好当地借记卡？提前用人民币/余额备好 Uber 礼品卡，下飞机直接叫车。` },
      { title: "支持多张累加充入钱包", tag: "自由叠面额", desc: "可按需连续兑换多张同国家币种礼品卡，自动汇总至 Uber Cash 钱包。" },
      { title: "7×24h 全自动秒级发码", tag: "随时补余额", desc: "半夜赶早班机或聚餐点外卖临时缺余额？下单几秒自动发码即刻入账。" },
      { title: "官方正规来源零封号", tag: "安全稳妥", desc: "正规一手礼品卡直供，告别黑卡代叫导致的 Uber 账号永久停封。" },
    ],
    useCases: [
      {
        title: "Uber 海外打车出行",
        badge: "差旅留学刚需",
        items: [
          { name: "机场往返与城市通勤", desc: "UberX / Comfort / Black 等多种车型车费直接使用 Uber Cash 结算" },
          { name: "免当地卡防支付风控", desc: "解决国内双币信用卡在海外叫车偶尔验证失败的尴尬" },
        ],
      },
      {
        title: "Uber Eats 美食与商超外卖",
        badge: "宅家点餐神器",
        items: [
          { name: "热门餐厅与中餐外卖", desc: "直接用 Uber Cash 余额支付餐费、配送费与小费" },
          { name: "超市生鲜与日用急送", desc: "支持合作商超与便利店即时配送，留学生活更省心" },
        ],
      },
      {
        title: "亲友海外关怀与送礼",
        badge: "远程投喂",
        items: [
          { name: "给在海外留学的家人发餐补", desc: "国内买好官方卡密直接发给孩子，随时打车点餐更安心" },
          { name: "企业差旅福利发放", desc: "独立卡密便于分发，预算透明可控" },
        ],
      },
      {
        title: "搭配 Uber One 会员更省",
        badge: "叠加优惠",
        items: [
          { name: "叠加满减与免配送费活动", desc: "Uber Cash 余额可与 App 内常规满减优惠码叠加结算" },
          { name: "订单账单清晰可查", desc: "官方钱包实时记录每一笔消费明细" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "Uber App 兑换",
      secondaryLabel: "Uber Eats App 兑换",
      primarySteps: (r, c, cur) => [
        { step: "01", title: "打开最新版 Uber App", desc: `登录您的 Uber 账号，确认您位于或即将前往【${c} (${cur})】地区使用。` },
        { step: "02", title: "进入「Account → Wallet」", desc: "点击底部「Account（账号）」→「Wallet（钱包）」→「Add funds / Gift card（添加礼品卡）」。" },
        { step: "03", title: "输入官方卡密 PIN（无空格）", desc: "粘贴本站「我的订单」发放的礼品卡兑换码并点击「Add」。" },
        { step: "04", title: `${cur} Uber Cash 秒入账`, desc: "余额立刻显示在钱包中，打车或点外卖时开启 Uber Cash 开关即可优先抵扣。" },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: "打开 Uber Eats 官方 App", desc: `使用您的 Uber 账号登录（仅限【${c} (${cur})】站点使用）。` },
        { step: "02", title: "点击「Account → Wallet → Add payment」", desc: "在钱包页面点击「+ Gift card（礼品卡）」选项。" },
        { step: "03", title: "粘贴礼品卡兑换码并确认", desc: "复制订单页卡密提交核销，无需填写信用卡信息。" },
        { step: "04", title: "结账勾选 Uber Cash 抵扣", desc: `点餐结算时默认自动优先扣减 ${cur} Uber Cash 余额（部分账号需保留任一备用支付方式）。` },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 严格按国家与币种锁区（不可跨国消费！）", desc: `Uber 礼品卡只能在发行国家【${c}】内以【${cur}】货币消费！例如美国 USD 礼品卡无法在英国、加拿大或澳洲打车/点餐，下单前请务必核对目的地国家！` },
      { title: "2. 仅限纯 PIN 卡密自助兑换（不发外链）", desc: "本站仅上线并交付官方纯 PIN 兑换码；部分账号首次使用 Uber Cash 时，App 可能按当地风控要求保留任意有效支付方式作为备用。" },
      { title: "3. 一次性数字卡密发出不退换", desc: "礼品卡一经兑换至 Uber 账号无法转出或退款，请确认所在国家与币种后再付款。" },
    ],
    faqs: (r, c, cur) => [
      { q: "Uber 礼品卡和 Uber Eats 礼品卡可以通用吗？", a: "在同国家/同币种下完全通用！兑换后会统一进入您的 Uber Cash 余额，既能用于 Uber 打车也能用于 Uber Eats 外卖点餐。" },
      { q: `我在其他国家旅游能用这张 ${c} (${cur}) Uber 礼品卡吗？`, a: `不可以。Uber 礼品卡严格限定在发行国家【${c}】以【${cur}】结算使用，跨国叫车或点餐无法抵扣。` },
      { q: "充进去的 Uber Cash 余额会过期吗？", a: "按 Uber 官方规则，正规礼品卡充入的 Uber Cash 余额永久有效，不会过期。" },
      { q: "为什么付款时 Uber 还是提示我添加一张备用银行卡？", a: "为了应对打车额外等候费或外卖加单差额，Uber 风控有时会要求账户中留存一张备用支付方式，但实际扣款会优先从您的 Uber Cash 礼品卡余额中扣除。" },
      { q: "遇到提示代码无效怎么售后？", a: "请截取 App 钱包页报错提示与订单号联系在线客服，我们会第一时间核查官方发码记录。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用国家 / 币种", `${c} (${code}) — 仅限 ${c} 境内 ${cur} 消费使用`],
      ["可选规格 / 面额", denom],
      ["交付格式", "Uber 官方数字礼品卡 PIN 码，付款后 7×24h 自动秒发"],
      ["适用场景", "Uber 叫车出行 / Uber Eats 餐饮与商超外卖（Uber Cash 通用）"],
      ["售后保障", "官方一手正版白卡；一次性卡密发出后不支持无理由退换"],
    ],
  },

  doordash: {
    key: "doordash",
    brandName: "DoorDash 外卖礼品卡",
    shortName: "DoorDash 礼品卡",
    englishBadge: "DoorDash Official Gift PIN",
    tagline: "北美头部外卖与商超配送平台 · 充入 DoorDash 余额畅享美食生鲜",
    introSummary: (r, c, cur) =>
      `适用于 ${c}区 (${cur}) DoorDash 官方账号外卖与商超配送消费。免绑海外信用卡，输入官方 PIN 码即可充入 DoorDash Credit 余额，覆盖数十万家餐厅、奶茶、中超及便利店即时送达。`,
    theme: {
      heroGradient: "from-[#7F1D1D] via-[#DC2626] to-[#1C1917]",
      heroGlowA: "bg-red-500/30",
      heroGlowB: "bg-orange-400/20",
      badgeClass: "border-red-300/35 bg-red-500/20 text-red-100",
      accentText: "text-[#DC2626]",
      accentBgSoft: "bg-red-50/50",
      accentBorder: "border-red-200/85",
      accentIconBg: "bg-red-100 text-[#DC2626]",
      buttonBg: "bg-[#FF3008] hover:bg-[#DC2626]",
      codeText: "text-[#B91C1C]",
      guaranteeBorder: "border-red-200/90",
      guaranteeBg: "from-red-50 via-orange-50/35 to-white",
      guaranteeTitle: "text-red-950",
    },
    codeFormat: {
      title: "DoorDash 官方礼品卡 PIN 交付格式",
      subtitle: "支付成功后系统自动提取官方库存并派发 DoorDash 兑换码（网页端与 App 均支持自助充值）：",
      sampleCode: "DD-XXXX-XXXX-XXXX",
      sampleComment: "// DoorDash Official Gift Card PIN（示例格式）",
      anatomy: ["① DoorDash 官方 PIN 码", "② 对应国家币种锁区", "③ 充入账户 Credit 余额", "④ 餐费/超市/DashPass 适用"],
      promises: ["官方一手白卡防风控砍单", "免海外卡国内可帮亲友充值", "7×24h 支付后全自动秒发"],
    },
    officialRedeemUrl: "https://www.doordash.com/gift-cards/",
    officialRedeemLabel: "前往 DoorDash 官方兑换页",
    guarantees: [
      { title: "官方正版白卡稳不砍单", desc: "正规一手礼品卡库存直供，避免黑卡充值导致的外卖封号与订单拦截。" },
      { title: "餐饮 + 商超 + 会员全覆盖", desc: "余额到账后可用于餐厅外卖、超市生鲜配送，并支持配合 DashPass 会员免配送费。" },
      { title: "7×24h 自动发码售后兜底", desc: "随时下单秒级出码，如首次核销遇异常请保留完整截图联系在线客服核查。" },
    ],
    highlights: (r, c) => [
      { title: "北美留学生点餐必备", tag: "海量中餐奶茶", desc: `覆盖${c}数十万家本地餐厅、中餐馆、奶茶甜品与快餐连锁，一键送到家门口。` },
      { title: "支持生鲜超市急送", tag: "菜肉日用全送", desc: "除了餐饮外卖，还可在合作超市、药房与便利店选购生鲜日用品当日送达。" },
      { title: "余额永久有效不过期", tag: "随吃随扣", desc: "兑换入账户后的 DoorDash Credit 不会过期，一单吃不完下顿继续扣。" },
      { title: "免绑外币卡防盗刷", tag: "安全省心", desc: "无需绑定国内双币信用卡，远程也能轻松给海外留学子女或朋友发餐补。" },
      { title: "支持多张卡密叠加", tag: "大额聚餐适用", desc: "团队聚餐或囤月度伙食费时可连续兑换多张礼品卡自动累加余额。" },
      { title: "秒级发码极速充账", tag: "饿了立刻充", desc: "饭点饿了随时下单，3–15 秒自动发码，粘贴进 App 立即下单点餐。" },
    ],
    useCases: [
      {
        title: "日常美食与深夜外卖",
        badge: "高频刚需",
        items: [
          { name: "本地餐厅 / 中餐 / 奶茶咖啡", desc: "余额直接支付餐品费用、服务费、配送费与骑手小费" },
          { name: "免排队自取（Pickup）", desc: "同样支持 App 提前下单到店自取，省配送费更划算" },
        ],
      },
      {
        title: "商超生鲜与便利店配送",
        badge: "宅家补给",
        items: [
          { name: "超市果蔬零食日用", desc: "合作连锁商超与便利店即时配送，不用开车出门也能补货" },
          { name: "药房与应急生活用品", desc: "生病或忙碌加班时一键下单极速送到门" },
        ],
      },
      {
        title: "家长远程投喂留学生",
        badge: "国内可购",
        items: [
          { name: "支付宝/微信购买发码给子女", desc: "父母在国内付款拿 PIN 码发给在海外留学的孩子，省去跨境汇款麻烦" },
          { name: "固定面额清晰可控", desc: "按周/按月发放外卖预算，安全无透支" },
        ],
      },
      {
        title: "朋友生日与节日暖心礼",
        badge: "实用不会错",
        items: [
          { name: "人人用得上的美食礼卡", desc: "比实体礼物更灵活，收到 PIN 码想吃什么自己点" },
          { name: "叠加平台优惠券更省钱", desc: "礼品卡余额可与常规促销满减券同时使用" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "DoorDash App 兑换",
      secondaryLabel: "网页端兑换",
      primarySteps: (r, c, cur) => [
        { step: "01", title: "打开 DoorDash 官方 App", desc: `登录您的【${c} (${cur})】DoorDash 账号。` },
        { step: "02", title: "进入「Account → Gift Card」", desc: "点击「Account（账号）」→「Gift Card（礼品卡）」→「Redeem Gift Card」。" },
        { step: "03", title: "粘贴官方卡密 PIN 码", desc: "完整复制本站「我的订单」发放的兑换码点击确认提交。" },
        { step: "04", title: `${cur} 余额到账即可点餐`, desc: "结账时系统将自动优先抵扣您的 DoorDash Credit 余额！" },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: "访问 doordash.com/gift-cards/", desc: `在浏览器登录您的【${c}】DoorDash 账号并进入 Redeem Gift Card 页面。` },
        { step: "02", title: "输入订单交付的 PIN 码", desc: "仔细核对无前后空格后点击「Redeem Gift Card」。" },
        { step: "03", title: "刷新账户确认余额入账", desc: `${cur} 余额即刻同步至网页端与手机 App。` },
        { step: "04", title: "选餐结账自动扣款", desc: "余额不足整单差额时可叠加其他支付方式补齐。" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 严格限发行国家与币种使用", desc: `本卡密为【${c} (${cur})】DoorDash 官方礼品卡，仅适用于【${c}】地区账号与消费（例如美区 USD 卡与加区 CAD、澳区 AUD 互不通用）。` },
      { title: "2. 请勿在异常网络环境下频繁重试兑换", desc: "建议在常规当地网络下操作兑换，避免触发 DoorDash 账户风控审核。" },
      { title: "3. 一次性数字卡密发出不退换", desc: "兑换码一旦发出无法撤回，请务必核对国家与币种后再下单。" },
    ],
    faqs: (r, c, cur) => [
      { q: `我的账号在别的国家，能用这张 ${c} (${cur}) DoorDash 礼品卡吗？`, a: `不可以。DoorDash 礼品卡按国家与货币隔离，本卡仅限【${c} (${cur})】使用，无法跨国兑换或消费。` },
      { q: "礼品卡余额可以付骑手小费和配送费吗？", a: "可以！DoorDash Credit 余额可用于抵扣餐费、税费、配送费与骑手小费。" },
      { q: "余额一顿没花完会清零吗？", a: "不会，剩余余额会一直保留在您的 DoorDash 账号中供下次点餐继续使用。" },
      { q: "兑换时提示代码无效怎么办？", a: "请核对账号国家与本卡一致且输入无多余空格；如仍异常请截图完整错误提示并附订单号联系在线客服核查。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用国家 / 币种", `${c} (${code}) — 仅限 ${c} 区 ${cur} DoorDash 账号`],
      ["可选规格 / 面额", denom],
      ["交付格式", "DoorDash 官方数字礼品卡 PIN 码，付款后 7×24h 自动发码"],
      ["适用消费", "DoorDash 餐厅外卖 / 超市生鲜配送 / 便利店即时送达"],
      ["售后保障", "官方正规一手白卡；一次性数字卡密发出后不支持无理由退换"],
    ],
  },

  walmart: {
    key: "walmart",
    brandName: "Walmart 沃尔玛礼品卡",
    shortName: "Walmart 礼品卡",
    englishBadge: "Walmart Official eGift PIN",
    tagline: "沃尔玛官网 & 线下门店通用 · 含卡号与 PIN 安全码 · 海淘日用神卡",
    introSummary: (r, c, cur) =>
      `适用于 ${c}区 (${cur}) Walmart 沃尔玛官网（Walmart.com / 对应站点）及官方 App 购物结算。官方一手直发纯卡号与 PIN 安全码，免绑美/当地信用卡，轻松采购电子数码、日用百货、零食生鲜与海淘好物。`,
    theme: {
      heroGradient: "from-[#003366] via-[#0071CE] to-[#0F172A]",
      heroGlowA: "bg-sky-400/30",
      heroGlowB: "bg-amber-300/25",
      badgeClass: "border-sky-300/35 bg-sky-400/15 text-sky-100",
      accentText: "text-[#0071CE]",
      accentBgSoft: "bg-sky-50/50",
      accentBorder: "border-sky-200/85",
      accentIconBg: "bg-sky-100 text-[#0071CE]",
      buttonBg: "bg-[#0071CE] hover:bg-[#005AA3]",
      codeText: "text-[#004C91]",
      guaranteeBorder: "border-sky-200/90",
      guaranteeBg: "from-sky-50 via-blue-50/35 to-white",
      guaranteeTitle: "text-sky-950",
    },
    codeFormat: {
      title: "Walmart 官方电子礼品卡（卡号 + PIN）交付格式",
      subtitle: "支付成功后系统全自动直发沃尔玛官方卡号与 4 位 PIN 安全码（可在「我的订单」一键复制）：",
      sampleCode: "6084-XXXX-XXXX-XXXX | PIN: 1234",
      sampleComment: "// Walmart Official eGift Card Number + PIN（示例格式）",
      anatomy: ["① 16 位官方卡号", "② 4 位专属 PIN 安全码", "③ 官网 / App 钱包绑定", "④ 余额永久有效不过期"],
      promises: ["官方一手白卡防海淘砍单", "免绑海外银行卡/账单地址", "支持绑定钱包多卡合并结算"],
    },
    officialRedeemUrl: "https://www.walmart.com/account/giftcards",
    officialRedeemLabel: "前往 Walmart 官网管理礼品卡",
    guarantees: [
      { title: "官方一手白卡防砍单", desc: "正规持牌渠道官方卡号与 PIN，有效降低海淘使用非本土信用卡触发的支付砍单风险。" },
      { title: "纯卡号 + PIN 安全交付", desc: "完整提供卡号与 PIN 码，不含任何第三方跳转链接，直接在沃尔玛官网钱包添加。" },
      { title: "余额永久有效售后兜底", desc: "官方礼品卡余额永不过期；若首次绑定核验报错请保留完整截图联系客服核查。" },
    ],
    highlights: (r, c) => [
      { title: "线上官网 + 线下门店", tag: "全渠道通用", desc: `支持在${c}沃尔玛官网、Walmart App 及当地实体门店/Sam's Club（依当地官方规则）结账使用。` },
      { title: "全品类百货数码海淘", tag: "海量自营好货", desc: "覆盖苹果数码、游戏主机、家居家电、个护母婴、生鲜食品等数百万种商品。" },
      { title: "支持钱包多张合并支付", tag: "大件凑单无压力", desc: "单笔订单支持在 Walmart Wallet 中组合多张礼品卡同时结账抵扣。" },
      { title: "免绑当地信用卡", tag: "零外卡门槛", desc: "海淘或海外留学生无需当地借记卡，用人民币/余额即可秒买官方卡密。" },
      { title: "余额永不过期无年费", tag: "长期保值", desc: "未花完的礼品卡余额长期保存在卡内或沃尔玛钱包中，随时可继续消费。" },
      { title: "7×24h 全自动秒发", tag: "大促随时抢", desc: "黑五、网一、清仓秒杀不用等人工代买，付款几秒自动出卡号与 PIN。" },
    ],
    useCases: [
      {
        title: "海外留学与居家商超采购",
        badge: "日常省钱必备",
        items: [
          { name: "生鲜食材 / 日用百货 / 家居小家电", desc: "配合 Walmart Delivery 或门店自提，日常采购一键搞定" },
          { name: "数码配件与游戏实体盘", desc: "主机手柄、耳机、SSD、Switch 实体卡带等经常有好价" },
        ],
      },
      {
        title: "跨境海淘转运购物",
        badge: "海淘党利器",
        items: [
          { name: "规避国内信用卡砍单", desc: "配合合规收货地址与正常账号环境，礼品卡结算通过率更友好" },
          { name: "黑五与节日大促抢购", desc: "提前充入钱包，大促开启一键极速下单" },
        ],
      },
      {
        title: "钱包多卡叠加管理",
        badge: "灵活拼单",
        items: [
          { name: "绑定至 Walmart Wallet 随时查余", desc: "免去每次手动输入 16 位卡号与 PIN 码，结账直接勾选" },
          { name: "退货款项原路退回礼品卡余额", desc: "官方规范退换货流程清晰可追踪" },
        ],
      },
      {
        title: "亲友家庭实用馈赠",
        badge: "覆盖全年龄",
        items: [
          { name: "给在海外生活的家人采购补给", desc: "日用衣食住行全覆盖，怎么花都划算" },
          { name: "支持单买小额或多张囤货", desc: "按需选档，灵活控制开支" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "绑定到 Walmart 钱包（推荐）",
      secondaryLabel: "结账页直接输入使用",
      primarySteps: (r, c, cur) => [
        { step: "01", title: `登录【${c}】沃尔玛官网或 App`, desc: `访问对应站点（如美区 walmart.com）登录您的个人账号。` },
        { step: "02", title: "进入「Account → Wallet」", desc: "在账户钱包页面点击「Add new payment method」→ 选择「Gift card」。" },
        { step: "03", title: "输入 16 位卡号与 4 位 PIN", desc: "从本站「我的订单」分别复制卡号与 PIN 码填入并保存。" },
        { step: "04", title: `确认 ${cur} 余额并随时结账`, desc: "保存后页面立即展示卡片可用余额，购物结账时直接勾选即可抵扣！" },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: "挑选商品进入结账页", desc: `确认所选商品位于【${c} (${cur})】站点并进入 Payment 支付步骤。` },
        { step: "02", title: "点击「Add a gift card」", desc: "在支付方式栏展开礼品卡输入框。" },
        { step: "03", title: "填入卡号与 PIN 码应用", desc: "点击 Apply 后系统实时扣减对应金额。" },
        { step: "04", title: "妥善保管剩余余额卡密", desc: "若单笔消费未用完余额，建议绑定至账户钱包防止遗失。" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 严格按站点国家/币种锁区", desc: `本卡为【${c} (${cur})】Walmart 官方礼品卡，仅支持对应国家沃尔玛站点消费（美区与加区/墨区互不通用）。` },
      { title: "2. 务必保管好卡号与 PIN 码，切勿在非官方页查询余额", desc: "Walmart 礼品卡凭卡号 + PIN 即可核销消费，发码后请第一时间绑定到本人官网 Wallet，严禁截图泄露给陌生人或第三方余额查询网站。" },
      { title: "3. 一次性数字卡密发出不退换", desc: "卡号与 PIN 经系统自动发出后不支持无理由退换；海淘下单请遵守沃尔玛自身风控与地址规则。" },
    ],
    faqs: (r, c, cur, countryCode) => [
      { q: "Walmart 礼品卡既有卡号又有 PIN，分别填在哪里？", a: "系统交付格式中竖线前为 16 位卡号（Card Number），PIN 后为 4 位安全码（PIN），在沃尔玛官网 Wallet 或结账页对应填入两栏即可。" },
      countryCode === "US"
        ? { q: "美区沃尔玛海淘填免税州转运地址可以免消费税吗？", a: "如果收货地址填写美国免税州（如俄勒冈 OR、特拉华 DE、蒙大拿 MT、新罕布什尔 NH）的合规地址，沃尔玛结账时通常免收州消费税，但请以沃尔玛风控对具体收货地址的审核为准。" }
        : { q: `其他国家的沃尔玛站点能用这张 ${c} (${cur}) 卡吗？`, a: `不可以。Walmart 各国站点账务体系相互独立，本卡仅限【${c} (${cur})】对应站点使用。` },
      { q: "一张订单可以同时用多张沃尔玛礼品卡吗？", a: "可以！Walmart 官网通常允许单笔订单叠加多张礼品卡（上限以沃尔玛官方结账页规则为准，一般可达 5 张）。" },
      { q: "卡密提示余额为 0 或无法绑定怎么处理？", a: "请先核对卡号与 PIN 码无前后空格且所选国家站点一致；如首次使用即异常，请截取官网完整提示与订单号联系在线客服核查官方发码凭证。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用站点地区", `${c} (${code}) — 仅限 ${c} 沃尔玛 (${cur}) 官网/App/门店`],
      ["可选规格 / 面额", denom],
      ["交付格式", "Walmart 官方 16 位卡号 + 4 位 PIN 安全码，付款后自动秒发"],
      ["适用消费", "沃尔玛自营与平台商品百货、数码、生鲜日用购物结账"],
      ["售后保障", "官方一手正版白卡；发码后请第一时间绑定钱包，不支持无理由退换"],
    ],
  },

  shopee: {
    key: "shopee",
    brandName: "Shopee 虾皮礼品卡",
    shortName: "Shopee 礼品卡",
    englishBadge: "Shopee Official Voucher PIN",
    tagline: "东南亚/海外主流电商平台 · 官方充值码轻松抵扣购物消费",
    introSummary: (r, c, cur) =>
      `适用于 ${c}区 (${cur}) Shopee 虾皮官方站点消费抵扣。官方正版一手 PIN 码直供，免绑当地银行卡，下单秒发，轻松畅购数码、服饰美妆、日用百货及当地生活好物。`,
    theme: {
      heroGradient: "from-[#7C2D12] via-[#EA580C] to-[#1C1917]",
      heroGlowA: "bg-orange-400/30",
      heroGlowB: "bg-red-400/20",
      badgeClass: "border-orange-300/35 bg-orange-400/20 text-orange-100",
      accentText: "text-[#EE4D2D]",
      accentBgSoft: "bg-orange-50/50",
      accentBorder: "border-orange-200/85",
      accentIconBg: "bg-orange-100 text-[#EE4D2D]",
      buttonBg: "bg-[#EE4D2D] hover:bg-[#D73211]",
      codeText: "text-[#C2410C]",
      guaranteeBorder: "border-orange-200/90",
      guaranteeBg: "from-orange-50 via-amber-50/35 to-white",
      guaranteeTitle: "text-orange-950",
    },
    codeFormat: {
      title: "Shopee 官方礼品卡 / 代金券 PIN 格式",
      subtitle: "支付成功后系统全自动派发 Shopee 对应站点官方纯兑换码（在 Shopee App / 官网直接输入使用）：",
      sampleCode: "SHP-XXXX-XXXX-XXXX",
      sampleComment: "// Shopee Official Voucher / Gift Card Code（示例格式）",
      anatomy: ["① 官方正版数字卡密", "② 严格匹配国家站点", "③ 免绑当地银行卡结算", "④ 7×24h 支付后自动秒发"],
      promises: ["官方正规一手库存直供", "支持对应国家站点自助核销", "无需提供 Shopee 账号密码"],
    },
    officialRedeemUrl: "https://shopee.com/",
    officialRedeemLabel: "前往 Shopee 官网对应站点",
    guarantees: [
      { title: "官方正版渠道一手直供", desc: "正规国际分销渠道官方卡密，安全可靠，不涉及任何黑卡盗刷风险。" },
      { title: "免当地银行卡跨境购物", desc: "在东南亚旅居、留学或为海外亲友网购时，直接用人民币/余额快速获取当地站点消费码。" },
      { title: "7×24h 秒发与售后核验", desc: "下单几秒自动发码，若首次核销遇到错误提示请保留完整截图联系在线客服核查。" },
    ],
    highlights: (r, c) => [
      { title: "精准覆盖东南亚主力站", tag: `${c}专享`, desc: `专为【${c} (${r})】Shopee 站点打造，解决无当地银行卡或本地电子钱包的支付痛点。` },
      { title: "全站海量好物随心购", tag: "衣食住行全包", desc: "适用对应站点支持礼品卡/代金券结算的日用百货、服饰、数码及生鲜商品。" },
      { title: "免交账号密码自主用", tag: "安全私密", desc: "发码后由您自己在 Shopee App 结账页或优惠券/礼品卡入口核销，保护账号安全。" },
      { title: "大促闪购秒级补弹", tag: "双11/月促必备", desc: "7×24h 自动发码，大促满减限时开抢时随时随买随用。" },
      { title: "亲友跨境送礼好选择", tag: "即发即用", desc: "发给在海外生活工作的家人朋友，直接抵扣日常网购开支。" },
      { title: "透明定价无隐性扣费", tag: "即付即得", desc: "按面额透明结算，杜绝代拍加价与沟通等待。" },
    ],
    useCases: [
      {
        title: "海外日常网购与日用补给",
        badge: "旅居留学刚需",
        items: [
          { name: "生活日用 / 小家电 / 美妆服饰", desc: "在对应国家 Shopee 站点一键选购，本地物流极速送达" },
          { name: "免本地银行卡结账", desc: "初到东南亚尚未开立当地银行账户也能照常网购" },
        ],
      },
      {
        title: "东南亚亲友礼品馈赠",
        badge: "实用接地气",
        items: [
          { name: "节日红包与日常关怀", desc: "独立兑换码转发给当地亲友或同事，直接选购心仪好物" },
          { name: "预算透明面额可选", desc: "多档本地币种面额灵活搭配" },
        ],
      },
      {
        title: "月度大促与闪购捡漏",
        badge: "省钱利器",
        items: [
          { name: "双月日大促（9.9 / 11.11 / 12.12）", desc: "提前备好官方兑换码，大促开启一键抵扣" },
          { name: "7×24h 随时补买", desc: "深夜刷到好价立刻买码秒发不等待" },
        ],
      },
      {
        title: "电商运营与合规样本采购",
        badge: "高效便捷",
        items: [
          { name: "本地账号自助下单测试", desc: "使用官方礼品码减少外币卡支付验证阻力" },
          { name: "独立凭证清晰留档", desc: "每笔订单均可下载正式英文白标收据留存" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "Shopee App 结账/券包兑换",
      secondaryLabel: "使用前必查站点核对",
      primarySteps: (r, c, cur) => [
        { step: "01", title: `登录【${c}】Shopee 官方 App`, desc: `确认您打开的是【${c} (${cur})】对应国家版本的 Shopee App 与账号。` },
        { step: "02", title: "进入「My Vouchers」或结账页优惠码栏", desc: "在「Me（我的）」→「My Vouchers（我的优惠券）」或结算页「Shopee Voucher」输入口点击添加。" },
        { step: "03", title: "粘贴官方兑换码提交", desc: "完整复制本站「我的订单」交付的兑换码粘贴并点击「Apply / Save」。" },
        { step: "04", title: "下单勾选抵扣完成支付", desc: `在有效期内选购合资格商品结账时勾选该 ${cur} 礼券/礼品码即可立减。` },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: `严格确认国家站点为【${c}】`, desc: "Shopee 印尼、马来西亚、新加坡、菲律宾、泰国、越南、巴西等各国站点完全独立。" },
        { step: "02", title: "留意代金券与充值卡的核销规则", desc: "部分区域 Shopee 礼码为一次性抵扣券（不找零），建议挑选总额略高于面额的订单一次用完。" },
        { step: "03", title: "留意适用商品范围", desc: "虚拟话费、部分特殊类目商品按 Shopee 官方规则可能不可用代金券抵扣，请以结账页为准。" },
        { step: "04", title: "收码后尽快在 App 绑定保存", desc: "建议在收到卡密 24 小时内登录本人账号绑定或核销，确保权益稳妥。" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 严格区分 Shopee 各国独立站点（绝不可跨站！）", desc: `本商品仅适用于【${c} (${cur})】Shopee 站点！例如新加坡站、马来西亚站、菲律宾站、印尼站、泰国站、台湾站完全不互通，买错站点无法使用。` },
      { title: "2. 留意一次性抵扣规则与适用类目", desc: "部分地区 Shopee 礼码需在单笔合资格实物商品订单中一次核销，不支持提现、转赠或购买虚拟充值商品，请以该国 Shopee 官方条款为准。" },
      { title: "3. 一次性数字卡密发出不退换", desc: "官方兑换码一经发出无法回收，请核对好国家站点后再付款。" },
    ],
    faqs: (r, c, cur) => [
      { q: `我的 Shopee 账号是其他国家的，可以用这张 ${c} (${cur}) 礼品卡吗？`, a: `不可以。Shopee 各国 App 与站点彼此独立，本码仅限【${c} (${cur})】站点使用。` },
      { q: "礼品码可以拆分多笔订单使用吗？", a: "不同国家 Shopee 礼品码规则略有差异，多数站点属于一次性核销代金券（不足面额不找零），建议单笔选购金额不低于面额的商品一次性抵扣最划算。" },
      { q: "可以和 Shopee 免运券一起用吗？", a: "通常在 Shopee 结账页中，平台免运券（Free Shipping Voucher）与礼品码/店铺券可按官方规则组合使用，具体以结账页实时显示为准。" },
      { q: "输入码提示无效或不可用怎么办？", a: "请先确认站点国家正确且购物车不含受限虚拟类目；若仍报错请截取完整页面提示与订单号联系在线客服核查。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用站点地区", `${c} (${code}) — 仅限 ${c} Shopee (${cur}) 官方站点`],
      ["可选规格 / 面额", denom],
      ["交付格式", "Shopee 官方数字礼品卡/代金券 PIN 码，付款后 7×24h 自动发码"],
      ["适用消费", "对应国家 Shopee 站点合资格商品结账抵扣"],
      ["售后保障", "官方正规一手卡密；一次性数字码发出后不支持无理由退换"],
    ],
  },

  nordvpn: {
    key: "nordvpn",
    brandName: "NordVPN 官方订阅激活码",
    shortName: "NordVPN 激活码",
    englishBadge: "NordVPN Official Subscription PIN",
    tagline: "全球知名加密隐私网络服务 · 官方正版激活码 · 最多 10 台设备同时守护",
    introSummary: (r, c, cur) =>
      `适用于 NordVPN 官方个人账号激活与续期（${c} / ${cur} 版本）。无需绑定海外信用卡自动续费，输入官方激活码即可开通对应档位与时长订阅，支持 Windows / macOS / iOS / Android / 路由器多端使用，隐私安全更省心。`,
    theme: {
      heroGradient: "from-[#1E3A8A] via-[#2563EB] to-[#0F172A]",
      heroGlowA: "bg-blue-400/30",
      heroGlowB: "bg-indigo-400/20",
      badgeClass: "border-blue-300/35 bg-blue-400/20 text-blue-100",
      accentText: "text-[#2563EB]",
      accentBgSoft: "bg-blue-50/50",
      accentBorder: "border-blue-200/85",
      accentIconBg: "bg-blue-100 text-[#2563EB]",
      buttonBg: "bg-[#4687FF] hover:bg-[#2563EB]",
      codeText: "text-[#1D4ED8]",
      guaranteeBorder: "border-blue-200/90",
      guaranteeBg: "from-blue-50 via-indigo-50/35 to-white",
      guaranteeTitle: "text-blue-950",
    },
    codeFormat: {
      title: "NordVPN 官方订阅激活码交付格式",
      subtitle: "支付成功后系统全自动派发 NordVPN 官方正版激活码（支持新账号开通与老账号叠加续期）：",
      sampleCode: "XXXX-XXXX-XXXX-XXXX",
      sampleComment: "// NordVPN Official Activation Code（示例格式，以实际交付为准）",
      anatomy: ["① 官方正版订阅激活码", "② 支持新开 & 老号叠加", "③ 免绑信用卡无自动扣款", "④ 单号支持多设备同时用"],
      promises: ["官方一手正版授权非共享号", "到期自动结束绝不偷偷续扣", "7×24h 支付后全自动秒发"],
    },
    officialRedeemUrl: "https://my.nordaccount.com/activate/",
    officialRedeemLabel: "前往 Nord Account 官方激活页",
    guarantees: [
      { title: "官方正版独享非拼车", desc: "激活码直接绑定至您自己的 Nord Account 邮箱，绝非低价共享黑号，永不被顶号改密。" },
      { title: "零自动续费扣款烦恼", desc: "相比官网直购强制绑定信用卡自动高价续费，使用激活码按需续期、到期不扣一分钱。" },
      { title: "7×24h 秒发售后兜底", desc: "付款几秒即可提取激活码，如首次激活遇官方报错请保留完整截图联系客服核查。" },
    ],
    highlights: (r, c) => [
      { title: "告别官网高价自动续费", tag: "买断式更省心", desc: "无需在官网绑定信用卡，再也不用担心一年后被按原价自动扣款。" },
      { title: "最多 10 台设备共用", tag: "全家多端覆盖", desc: "一个个人账号同时保护电脑、手机、平板与智能电视，海外差旅公共 Wi-Fi 更安全。" },
      { title: "独立邮箱完全自主掌控", tag: "独享非共享", desc: "直接登录您的 Nord Account 邮箱激活，老用户激活同档位码还可顺延现有订阅时长。" },
      { title: "覆盖全球海量海外节点", tag: "跨境隐私保护", desc: "适用于海外差旅加密、跨国流媒体区域内容访问与公共热点隐私防护（请遵守当地法规）。" },
      { title: "多档套餐灵活选择", tag: "Basic / Plus / Complete", desc: "支持按右侧所选官方套餐档位与时长灵活采购，按需搭配最划算。" },
      { title: "7×24h 全自动秒级交付", tag: "即买即激活", desc: "全自动直连官方正版库存，支付完成后 3–15 秒自动发码至订单页。" },
    ],
    useCases: [
      {
        title: "海外差旅与公共 Wi-Fi 安全加密",
        badge: "隐私防护",
        items: [
          { name: "酒店/机场/咖啡馆防窃听", desc: "出差海外连接公共 Wi-Fi 时加密流量，保护网银与工作账号安全" },
          { name: "威胁防护与广告追踪拦截", desc: "高阶套餐附带恶意网址拦截与数据防泄露监测等实用工具" },
        ],
      },
      {
        title: "海外办公与跨境多端协作",
        badge: "全平台客户端",
        items: [
          { name: "Windows / macOS / iOS / Android / Linux", desc: "官方原生客户端体验流畅，一键切换目标国家地区网络" },
          { name: "多设备同时在线不互斥", desc: "单账号同时覆盖办公电脑、随身手机与平板" },
        ],
      },
      {
        title: "已有 NordVPN 老号续期",
        badge: "无缝顺延",
        items: [
          { name: "低成本延续现有会员期限", desc: "直接在 my.nordaccount.com/activate 输入新码，免绑外卡轻松续费" },
          { name: "避免忘关自动续费被扣全价", desc: "买断时长到期自动停止，消费完全透明" },
        ],
      },
      {
        title: "按需选档不花冤枉钱",
        badge: "灵活选择",
        items: [
          { name: "Basic / Standard / Plus / Complete", desc: "下单前核对右侧 SKU 标注的套餐等级与时长，精准匹配自身需求" },
          { name: "独立正版激活码可转赠", desc: "适合为海外同事或亲友采购正规软件订阅" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "官方网页一键激活（推荐）",
      secondaryLabel: "套餐档位与地区提醒",
      primarySteps: (r, c, cur) => [
        { step: "01", title: "打开 my.nordaccount.com/activate", desc: "在浏览器访问 Nord Account 官方激活入口并登录或注册您的个人邮箱账号。" },
        { step: "02", title: "粘贴官方订阅激活码", desc: "复制本站「我的订单」发放的激活码粘贴入框并点击「Continue」。" },
        { step: "03", title: "完成邮箱安全验证码确认", desc: "按页面提示输入 Nord 发往您邮箱的一次性验证码以确认绑定。" },
        { step: "04", title: "下载官方客户端登录使用", desc: `激活成功后账户立即显示对应 ${c} / ${cur} 套餐时长，下载官方 App 登录即可。` },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: "先核对右侧 SKU 套餐等级与时长", desc: "下单前看清所选规格（如 Basic / Plus / 1 Year / 2 Years），不同等级包含的附加功能不同。" },
        { step: "02", title: "注意本商品面向海外合规使用场景", desc: "NordVPN 为常规海外隐私加密 VPN 服务，并不专门针对中国大陆复杂网络环境优化，国内直连可用性不做承诺。" },
        { step: "03", title: "老号叠加需注意套餐一致性", desc: "已有活跃订阅时，叠加同等级激活码通常会顺延时间；不同等级换算以 Nord 官方规则为准。" },
        { step: "04", title: "收码后请及时激活绑定本人账号", desc: "一次性官方激活码发出后请尽快绑定至自己的 Nord Account。" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 重要使用环境提示（请务必阅读！）", desc: "NordVPN 是面向全球海外用户的商业隐私 VPN（适合海外留学、出差、公共 Wi-Fi 加密及海外业务），并非中国大陆专用翻墙工具，中国大陆境内直连不保证可用！因网络环境原因无法连接不支持以此申请退款。" },
      { title: "2. 核对套餐档位与适用区域", desc: `请看清右侧所选 SKU 的时长与版本（如 Basic / Plus / Complete）及地区说明（${c} / ${cur}），老账号跨版本叠加规则以 Nord 官方页面为准。` },
      { title: "3. 一次性官方激活码发出不退换", desc: "激活码一经系统派发无法收回，请确认符合您的使用环境后再下单。" },
    ],
    faqs: (r, c, cur) => [
      { q: "在中国大陆能直接连上 NordVPN 吗？", a: "不建议中国大陆境内用户将其作为翻墙梯子购买！NordVPN 是标准商业隐私加密服务，主要适合身处海外的用户保护公共 Wi-Fi 安全、流媒体跨区与日常隐私防护；中国大陆直连极易受限且不支持因此退款。" },
      { q: "激活码会要求我绑定信用卡自动续费吗？", a: "不会！在 my.nordaccount.com/activate 激活时可直接跳过绑定支付方式，到期不会自动扣费。" },
      { q: "我已经有 NordVPN 账号了，可以用激活码延长会员时间吗？", a: "可以！登录原有 Nord Account 邮箱后在官方激活页输入同档位激活码，订阅时长会自动顺延叠加。" },
      { q: "激活时提示代码无效怎么办？", a: "请检查激活码是否有多余空格以及所在地区是否匹配，若首次激活仍报错请截取完整官方页面提示联系在线客服核查。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用版本 / 地区", `${c} (${code}) — 官方 Nord Account 个人订阅（${cur}）`],
      ["可选规格 / 套餐", denom],
      ["交付格式", "NordVPN 官方正版订阅激活码（PIN），付款后 7×24h 自动发码"],
      ["支持平台", "Windows / macOS / iOS / Android / Linux / 浏览器扩展"],
      ["售后保障", "官方一手正版授权；一次性激活码发出后不支持无理由退换"],
    ],
  },

  flightgift: {
    key: "flightgift",
    brandName: "Flightgift 全球机票礼品卡",
    shortName: "Flightgift 机票卡",
    englishBadge: "Flightgift Official Travel PIN",
    tagline: "全球 400+ 航空公司机票通用 · 2 年超长有效期 · 商旅出行与送礼臻选",
    introSummary: (r, c, cur) =>
      `适用于 Flightgift 官方网站预订全球 400+ 航司直飞及中转机票（${c} / ${cur} 面额）。免绑海外信用卡，输入官方礼品卡代码即可全额或部分抵扣机票款项，支持超过 980 个全球目的地，有效期长达 2 年！`,
    theme: {
      heroGradient: "from-[#0C4A6E] via-[#0284C7] to-[#0F172A]",
      heroGlowA: "bg-sky-400/30",
      heroGlowB: "bg-cyan-300/20",
      badgeClass: "border-sky-300/35 bg-sky-400/20 text-sky-100",
      accentText: "text-[#0284C7]",
      accentBgSoft: "bg-sky-50/50",
      accentBorder: "border-sky-200/85",
      accentIconBg: "bg-sky-100 text-[#0284C7]",
      buttonBg: "bg-[#0284C7] hover:bg-[#0369A1]",
      codeText: "text-[#0369A1]",
      guaranteeBorder: "border-sky-200/90",
      guaranteeBg: "from-sky-50 via-cyan-50/35 to-white",
      guaranteeTitle: "text-sky-950",
    },
    codeFormat: {
      title: "Flightgift 官方机票礼品卡 PIN 交付格式",
      subtitle: "支付成功后系统全自动派发 Flightgift 官方礼品卡代码（在官网订票结账页直接抵扣）：",
      sampleCode: "FG-XXXX-XXXX-XXXX",
      sampleComment: "// Flightgift Official Voucher Code（示例格式，以实际交付为准）",
      anatomy: ["① 官方正版机票兑换码", "② 覆盖 400+ 国际航司", "③ 官方 2 年超长有效期", "④ 结账直接抵扣票价"],
      promises: ["官方一手正版授权直供", "自由选日期航司无固定航班限制", "7×24h 支付后全自动秒发"],
    },
    officialRedeemUrl: "https://www.flightgift.com/en/redeem/",
    officialRedeemLabel: "前往 Flightgift 官网订票兑换",
    guarantees: [
      { title: "全球 400+ 主流航司直订", desc: "支持阿联酋航空、达美、英航、汉莎、新航、全日空等全球 400 余家主流航空公司航班。" },
      { title: "不限航班日期灵活出行", desc: "不像传统机票锁定乘客和日期，收到礼品卡后 2 年内随时自由规划行程与出行人。" },
      { title: "官方正版渠道售后核验", desc: "持牌正规渠道一手直发，若官网核验提示代码异常请保留完整截图联系客服核查。" },
    ],
    highlights: (r, c) => [
      { title: "覆盖 980+ 全球热门目的地", tag: "全球飞", desc: "无论欧美留学往返、亚洲短途度假还是跨洲商务差旅，一站式查询比价直订。" },
      { title: "2 年超长兑换有效期", tag: "行程无焦虑", desc: "按 Flightgift 官方规则通常享有长达 2 年的有效期，不必急于当天定死航班。" },
      { title: "支持补差价或留存余款", tag: "灵活结算", desc: "票价高于面额可直接补齐差价；票价低于面额时余款保留在同码内供下次继续抵扣。" },
      { title: "高端体面的旅行好礼", tag: "送礼首选", desc: "送给爱旅行的伴侣、海外留学生或企业员工奖励，实用度与仪式感拉满。" },
      { title: "免海外卡轻松付机票", tag: "支付无忧", desc: `支持支付宝 / 微信 / USDT / 余额购入对应${c}发行面额，减少外币卡航司拒付。` },
      { title: "7×24h 全自动秒发", tag: "随时定行程", desc: "刷到特价国际航班立刻买码秒发，直接前往 Flightgift 官网锁票。" },
    ],
    useCases: [
      {
        title: "留学往返与跨国探亲机票",
        badge: "高频刚需",
        items: [
          { name: "英美加澳欧亚航线直订", desc: "自由对比 400+ 航司航班时段与中转方案，用礼品卡抵扣票款" },
          { name: "免国内双币卡验证烦恼", desc: "轻松用站内便捷方式购入外币机票礼券" },
        ],
      },
      {
        title: "情侣纪念日 / 毕业 / 商务赠礼",
        badge: "高颜值心意",
        items: [
          { name: "让收礼人自由决定去哪玩", desc: "不用提前猜对方假期时间与护照信息，收码后对方自主选航班" },
          { name: "2 年充裕规划周期", desc: "随时等待淡季特价机票再下手" },
        ],
      },
      {
        title: "企业差旅与团队激励",
        badge: "灵活报销",
        items: [
          { name: "按固定预算发放出行补贴", desc: "单张固定面额透明可控，并可下载本站白标英文收据" },
          { name: "余额未用完可留作下次飞行", desc: "不浪费每一分钱机票预算" },
        ],
      },
      {
        title: "搭配 Airbnb 住宿一站搞定",
        badge: "自由行绝配",
        items: [
          { name: "机票 + 民宿双礼卡组合", desc: "搭配本站 Airbnb 礼品卡，一站配齐海外自由行核心大头开支" },
          { name: "官方电子客票即时出票", desc: "兑换预订完成后由 Flightgift 官方发送电子行程单至乘机人邮箱" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "Flightgift 官网订票兑换",
      secondaryLabel: "使用与退改注意事项",
      primarySteps: (r, c, cur) => [
        { step: "01", title: "访问 flightgift.com/en/redeem/", desc: "在浏览器打开 Flightgift 官方兑换订票页面，输入出发地、目的地与出行日期。" },
        { step: "02", title: "选择心仪航司与航班", desc: "从 400+ 航空公司中挑选合适航班并准确填写与护照一致的乘机人信息。" },
        { step: "03", title: "在结账页输入官方礼品卡代码", desc: `复制本站「我的订单」发放的 ${cur} Flightgift 代码填入 Gift Card / Voucher 栏点击应用。` },
        { step: "04", title: "完成锁票查收电子行程单", desc: "如票价超出面额补齐差价即可出票，官方将把电子机票发送至您的邮箱。" },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: "确认单笔订单可用码数量规则", desc: "Flightgift 官网通常限制单笔订单仅能使用 1 张（或少量）礼品卡代码，大额订票前请先在官网确认叠加政策。" },
        { step: "02", title: `留意面额币种为 ${cur}`, desc: `本卡结算面额为 ${cur}，如预订其他币种标价航班，官网将按实时官方汇率自动折算抵扣。` },
        { step: "03", title: "乘机人姓名须与护照完全一致", desc: "国际机票出票后改名/退改规则严格遵循对应航司与 Flightgift 官方条款。" },
        { step: "04", title: "在 2 年有效期内完成预订", desc: "请在礼品卡有效期内使用，过期未用余额按官方条款不予退还。" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 单笔机票订单叠加数量以 Flightgift 官网规则为准", desc: "Flightgift 官方通常限制单笔订票仅支持输入 1 张礼品卡代码（多张需先联系官网客服合卡或分单使用），如需购买大额机票建议直接选购高面额单卡。" },
      { title: "2. 机票退改签及行李额严格遵循所选航司条款", desc: `本商品为【${c} (${cur})】Flightgift 官方机票礼品卡，实际订票出票与退改服务均由 Flightgift 及承运航司提供。` },
      { title: "3. 一次性数字卡密发出不退换", desc: "兑换码发出后无法回收，请核对面额与需求后再付款。" },
    ],
    crossSell: {
      title: "出国旅行还需要订海外民宿？",
      subtitle: "搭配本站 Airbnb 爱彼迎官方礼品卡，机票与住宿一次配齐，畅游全球。",
      href: "/products/gift-cards?category=airbnb-gift-card",
      buttonLabel: "去选购 Airbnb 礼品卡",
    },
    faqs: (r, c, cur) => [
      { q: "Flightgift 礼品卡可以买国内出发飞海外的国际机票吗？", a: "可以！只要 Flightgift 官网搜索列表中可查到的 400+ 合作航司航班（覆盖全球 980+ 目的地），均可使用该礼品卡抵扣票款。" },
      { q: "如果机票价格比礼品卡面额贵怎么办？", a: "完全没问题！在结账页输入礼品卡代码全额抵扣后，超出部分直接用其他支付方式补齐差价即可。" },
      { q: "如果机票比礼品卡便宜，剩下的钱会浪费吗？", a: "不会！未用完的余额会继续保留在同一个 Flightgift 代码中，在有效期内下次订票可继续输入使用。" },
      { q: "一次买票可以同时输入好几张 Flightgift 礼品卡吗？", a: "Flightgift 结账页通常默认支持单码抵扣，如有多张卡需要合并使用，建议下单前先选合适单张面额，或通过 Flightgift 官网支持咨询合卡规则。" },
      { q: "如果官网提示代码无效怎么办？", a: "请核对代码无前后空格后重试；若首次核销即报错，请截取完整官网错误提示与订单号联系在线客服核查。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["发行币种 / 区域", `${c} (${code}) — 票面币种 ${cur}，支持全球 400+ 航司订票抵扣`],
      ["可选规格 / 面额", denom],
      ["交付格式", "Flightgift 官方数字礼品卡代码（PIN），付款后 7×24h 自动发码"],
      ["官方有效期", "以 Flightgift 官方条款为准（常规长达 2 年）"],
      ["售后保障", "官方一手正版授权；一次性卡密发出后不支持无理由退换"],
    ],
  },

  discord: {
    key: "discord",
    brandName: "Discord Nitro 官方礼品卡",
    shortName: "Discord Nitro 礼品卡",
    englishBadge: "Discord Nitro Official PIN",
    tagline: "Discord 官方 Nitro 会员卡密 · 解锁高清推流、大文件上传与服务器助力",
    introSummary: (r, c, cur) =>
      `适用于 ${c}区 (${cur}) Discord 个人账号自助开通/续费 Nitro 会员。免绑海外信用卡、零黑卡封号与撤销会员风险，输入官方纯兑换码即可解锁 4K 60fps 屏幕共享、自定义全局表情与服务器 Boost 助力！`,
    theme: {
      heroGradient: "from-[#312E81] via-[#5865F2] to-[#1E1B4B]",
      heroGlowA: "bg-indigo-400/30",
      heroGlowB: "bg-violet-400/20",
      badgeClass: "border-indigo-300/35 bg-indigo-400/20 text-indigo-100",
      accentText: "text-[#5865F2]",
      accentBgSoft: "bg-indigo-50/50",
      accentBorder: "border-indigo-200/85",
      accentIconBg: "bg-indigo-100 text-[#5865F2]",
      buttonBg: "bg-[#5865F2] hover:bg-[#4752C4]",
      codeText: "text-[#4338CA]",
      guaranteeBorder: "border-indigo-200/90",
      guaranteeBg: "from-indigo-50 via-violet-50/35 to-white",
      guaranteeTitle: "text-indigo-950",
    },
    codeFormat: {
      title: "Discord Nitro 官方纯兑换码交付格式",
      subtitle: "支付成功后系统全自动直发 Discord 官方 Nitro 兑换码（在 Discord 客户端 Gift Inventory 内直接输入）：",
      sampleCode: "XXXX-XXXX-XXXX-XXXX",
      sampleComment: "// Discord Nitro Official Code（示例格式，以实际交付为准）",
      anatomy: ["① 官方正版 Nitro 兑换码", "② 支持 PC/Web 客户端兑换", "③ 免交 Discord 账号密码", "④ 零黑卡撤销封号风险"],
      promises: ["官方正规一手库存直供", "全程本人客户端自主激活", "7×24h 支付后全自动秒发"],
    },
    officialRedeemUrl: "https://discord.com/app",
    officialRedeemLabel: "前往 Discord 客户端兑换",
    guarantees: [
      { title: "官方一手白卡绝不掉会员", desc: "正规渠道官方 Nitro 码，杜绝廉价盗刷黑卡导致的 Nitro 被收回或 Discord 账号停封。" },
      { title: "无需交出账号密码", desc: "全程无需托管代充，发码后直接在您本人的 Discord 设置 → 礼物库存内自助核销。" },
      { title: "异常码优先核查兜底", desc: "若首次兑换遇到异常提示，请保留完整报错截图与订单号联系在线客服核查发码凭证。" },
    ],
    highlights: (r, c) => [
      { title: "4K 60fps 高清直播推流", tag: "开黑共享利器", desc: "与好友连麦玩游戏或协作演示屏幕时，解锁 1080p/4K 60帧超清流畅画质。" },
      { title: "超大文件上传与长消息", tag: "最高 500MB", desc: "告别 10MB 上传限制，直接发送高清视频、设计源文件与 4000 字长消息。" },
      { title: "全局自定义动态表情", tag: "跨服随便发", desc: "在任意 Discord 频道自由发送您收藏的所有服务器自定义静态与 GIF 动态表情。" },
      { title: "附赠服务器 Boost 助力", tag: "Nitro 完整版专属", desc: "Nitro 完整版通常附带 2 次免费服务器助力，帮社区解锁更高质量语音与自定义横幅。" },
      { title: "个性化档案装扮", tag: "动态头像横幅", desc: "解锁动态头像、个人主页横幅、专属配色主题与不同服务器独立名片。" },
      { title: "免海外信用卡秒级发码", tag: "即买即开", desc: `无需绑定${c}当地银行卡，杜绝自动续费扣款烦恼，按月按年灵活续订。` },
    ],
    useCases: [
      {
        title: "游戏开黑与高清屏幕共享",
        badge: "玩家高频刚需",
        items: [
          { name: "高清低延迟语音频道共享", desc: "Valorant / LoL / 3A 单机直播给队友看，清晰度拉满" },
          { name: "全局动态表情包与音效板", desc: "开黑互动整活气氛直接拉满" },
        ],
      },
      {
        title: "AI 社区 / Web3 / 开发者重度用户",
        badge: "效率升级",
        items: [
          { name: "加入高达 200 个服务器上限", desc: "Midjourney、各类 AI 工具与开源社区不再受 100 服上限困扰" },
          { name: "500MB 大文件与长文本传输", desc: "直接分享高清出图、日志包与完整代码片段" },
        ],
      },
      {
        title: "社区服主与核心成员助力",
        badge: "服务器升级",
        items: [
          { name: "解锁服务器等级特权", desc: "使用 Nitro 附带的服务器助力提升社区音质与表情槽位" },
          { name: "高辨识度 Nitro 徽章", desc: "个人资料展示官方 Nitro 徽章与动态装扮" },
        ],
      },
      {
        title: "安全送礼与免代充自用",
        badge: "零风险",
        items: [
          { name: "远离黑卡代充封号雷区", desc: "用官方正版卡密保护长期使用的主号与服务器资产" },
          { name: "支持与站内 Discord 账号搭配", desc: "如尚未注册海外 Discord 账号，可在本站数字账号专区一站选购" },
        ],
      },
    ],
    deviceTabs: {
      primaryLabel: "PC / 网页端兑换（推荐）",
      secondaryLabel: "套餐区分与注意事项",
      primarySteps: (r, c, cur) => [
        { step: "01", title: "打开 Discord 桌面端或网页版", desc: `登录您的 Discord 个人账号（确保所在区与本卡【${c} (${cur})】匹配）。` },
        { step: "02", title: "进入「用户设置 → 礼物库存」", desc: "点击左下角齿轮图标进入「User Settings」→ 左侧选择「Gift Inventory（礼物库存）」。" },
        { step: "03", title: "输入官方兑换码点击兑换", desc: "粘贴本站「我的订单」发放的 Nitro 兑换码并点击「Redeem」。" },
        { step: "04", title: "确认生效即刻享受特权", desc: "Nitro 会员即刻激活（若账号已有未到期 Nitro，将自动记入订阅额度顺延生效）。" },
      ],
      secondarySteps: (r, c, cur) => [
        { step: "01", title: "看清 Basic 与 Nitro 完整版区别", desc: "下单前核对右侧 SKU 规格：Nitro Basic 侧重 50MB 上传与全局表情；Nitro 完整版包含 500MB、HD 推流与 2 次 Boost。" },
        { step: "02", title: "优先在 PC / 网页端核销", desc: "iOS 移动端受应用商店政策限制可能不显示兑换码输入框，请使用 PC 客户端或桌面浏览器。" },
        { step: "03", title: "区分官方礼品卡与 Discord 成品号", desc: "本商品仅发放 Nitro 会员兑换码，不包含 Discord 登录账号。" },
        { step: "04", title: "切勿泄露兑换码", desc: "任何获取代码的人均可立即核销，发码后请尽快在本人账号使用。" },
      ],
    },
    warnings: (r, c, cur) => [
      { title: "1. 区分 Nitro Basic 与 Nitro 完整版（以所选 SKU 为准）", desc: "请务必在下单前核对右侧所选套餐档位与时长；不同版本特权差异较大，发码后无法调换。" },
      { title: "2. 请核对账号区域与第三方订阅冲突", desc: `本卡为【${c} (${cur})】官方 Nitro 兑换码；若您的账号正通过 Apple App Store / Google Play 订阅中，可能需要先取消移动端内购周期后再使用礼品码。` },
      { title: "3. 一次性数字兑换码发出不退换", desc: "卡密一经派发无法回收，请核对需求后再付款。" },
    ],
    crossSell: {
      title: "还没有现成的海外 Discord 账号？",
      subtitle: "本站「数字 / 社媒账号 → Discord」专区提供纯净稳定账号，搭配 Nitro 卡密即刻开玩。",
      href: "/products/digital-accounts?category=discord",
      buttonLabel: "去选购 Discord 账号",
    },
    faqs: (r, c, cur) => [
      { q: "我的 Discord 账号目前已经是 Nitro 会员，买这个码会覆盖浪费吗？", a: "不会！Discord 官方会把新兑换的同等级 Nitro 时长存入您账户的 Subscription Credit（订阅额度），待当前周期结束后自动无缝顺延抵扣。" },
      { q: "Nitro Basic 和 Nitro（完整版）有什么区别？", a: "Nitro Basic 提供 50MB 文件上传、全局自定义表情与基础徽章；Nitro 完整版额外解锁 500MB 上传、最高 4K 60fps 屏幕推流、200 服务器上限、自定义个人档案横幅以及 2 次服务器 Boost 助力。" },
      { q: "为什么我在 iPhone Discord App 里找不到兑换码输入框？", a: "由于苹果 App Store 规则限制，iOS 客户端隐藏了兑换码入口。请使用电脑端 Discord 或手机浏览器切换桌面版访问 discord.com/app 进入 Gift Inventory 兑换。" },
      { q: "兑换时提示代码无效或已失效怎么办？", a: "请检查是否漏复制字符或含空格，如首次兑换仍异常请完整截取 Discord 报错提示与订单号联系在线客服核查。" },
    ],
    specs: (name, r, c, code, cur, denom) => [
      ["商品名称", name],
      ["适用账号地区", `${c} (${code}) — Discord 个人账号（${cur}）`],
      ["可选规格 / 套餐", denom],
      ["交付格式", "Discord 官方 Nitro 数字兑换码（PIN），付款后 7×24h 自动发码"],
      ["支持平台", "Discord Windows / macOS / Linux / Web / 移动端全同步"],
      ["售后保障", "官方一手正版白卡；一次性兑换码发出后不支持无理由退换"],
    ],
  },
};
