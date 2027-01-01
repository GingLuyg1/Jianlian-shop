/**
 * Lightweight, zero-JSX product detail matchers extracted from heavy
 * `*ProductDetails.tsx` components so `next/dynamic` code splitting on
 * `/checkout` and `/products/[id]` is never bypassed by static named imports.
 */

export const APPLE_GIFT_CARD_CATEGORY_ID = "e5224c52-2d94-4b34-9284-7451156a4ba7";
export const SIM_SERVICE_CATEGORY_ID = "94319387-0291-4e58-b9fd-e25fbdfbfaf1";

export interface AppleGiftCardDetailProduct {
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

export type SimTopupDetailProduct = {
  id: string;
  slug?: string | null;
  name: string;
  category_id?: string | null;
  categoryLabel?: string | null;
  short_description?: string | null;
  description?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type SimTopupCarrierKey =
  | "giffgaff-uk"
  | "vodafone-uk"
  | "ee-uk"
  | "three-uk"
  | "o2-uk"
  | "lebara-uk"
  | "lyca-uk"
  | "tmobile-us"
  | "att-us"
  | "verizon-us"
  | "lyca-us"
  | "simple-mobile-us"
  | "red-pocket-us"
  | "vodafone-de"
  | "telekom-de"
  | "o2-de"
  | "lebara-de"
  | "vodafone-au"
  | "lyca-au"
  | "amaysim-au"
  | "lebara-au"
  | "vodafone-nl"
  | "kena-it"
  | "generic";

export function isMuseInviteBoostProduct(
  product: { name?: string | null; slug?: string | null; detail?: string | null; description?: string | null } | null | undefined
): boolean {
  if (!product) return false;
  const text = `${product.name ?? ""} ${product.slug ?? ""}`.toLowerCase();
  return text.includes("muse") && (text.includes("邀请码") || text.includes("助力") || text.includes("invite") || text.includes("boost"));
}

export function isTigeraccOrAutoAccountProduct(
  product: { slug?: string | null; id?: string | null; metadata?: Record<string, unknown> | null } | null | undefined
): boolean {
  if (!product) return false;
  const slug = String(product.metadata?.slug ?? product.slug ?? "").trim().toLowerCase();
  const id = String(product.id ?? "").trim().toLowerCase();
  const supplier = String(product.metadata?.supplier ?? product.metadata?.supplier_code ?? "").trim().toLowerCase();
  return (
    slug.startsWith("acct-") ||
    id.startsWith("acct-") ||
    slug === "price-diff-makeup" ||
    id === "price-diff-makeup" ||
    supplier === "tigeracc"
  );
}

export function isAppleIdProduct(product: AppleGiftCardDetailProduct | null | undefined): boolean {
  if (!product) return false;
  if (isAppleGiftCardProduct(product)) return false;
  const id = String(product.id ?? "").toLowerCase();
  const slug = String(product.slug ?? "").toLowerCase();
  const name = String(product.name ?? "");
  const nameLower = name.toLowerCase();
  const catSlug = String(product.metadata?.categorySlug ?? product.metadata?.category_slug ?? "").toLowerCase();
  const catPath = String(product.metadata?.category_path ?? "").toLowerCase();
  const catLabel = String((product as { categoryLabel?: string | null }).categoryLabel ?? product.category ?? "").toLowerCase();

  // For TigerAcc auto-delivery items, only use the Apple ID detail template when actually placed in apple-id.
  if (isTigeraccOrAutoAccountProduct(product)) {
    return (
      catSlug === "apple-id" ||
      catPath.includes("apple-id") ||
      /apple\s*id|苹果\s*id/i.test(catLabel)
    );
  }

  if (id.startsWith("dig-apple-id-") || slug.startsWith("dig-apple-id-") || slug.includes("apple-id")) return true;
  if (catSlug === "apple-id" || /apple\s*id|苹果\s*id/i.test(catLabel)) return true;
  if (/apple\s*id|苹果\s*id/i.test(name) && !/礼品卡|gift\s*card|充值卡/i.test(nameLower)) return true;
  return false;
}

export function isAppleGiftCardProduct(product: AppleGiftCardDetailProduct | null | undefined): boolean {
  if (!product) return false;
  if (isTigeraccOrAutoAccountProduct(product)) return false;
  const catPath = String(product.metadata?.category_path ?? "").trim().toLowerCase();
  if (
    product.category === "other-services" ||
    product.category === "digital-accounts" ||
    product.category === "ai-membership" ||
    catPath.startsWith("other-services") ||
    catPath.startsWith("digital-accounts") ||
    catPath.startsWith("ai-membership") ||
    /数字\s*\/?\s*社媒|其他\s*\/?\s*服务|ai\s*会员/i.test(catPath)
  ) {
    return false;
  }
  const id = String(product.id ?? "").toLowerCase();
  const slug = String(product.slug ?? "").toLowerCase();
  const spid = String(product.metadata?.supplier_product_id ?? "").toLowerCase();
  const name = String(product.name ?? "");
  const nameLower = name.toLowerCase();
  const catId = String(product.category_id ?? product.metadata?.categoryId ?? "");
  const catSlug = String(product.metadata?.categorySlug ?? product.metadata?.category_slug ?? "").toLowerCase();

  if (id.startsWith("gift-apple-") || slug.startsWith("gift-apple-")) return true;
  if (catId === APPLE_GIFT_CARD_CATEGORY_ID || catSlug === "apple-gift-card") return true;
  if (
    /^(?:bitrefill-)?(?:itunes|app-store)(?:-|$)/i.test(slug) ||
    /^(?:bitrefill-)?(?:itunes|app-store)(?:-|$)/i.test(id) ||
    (/^bitrefill-apple/i.test(slug) && !/apple-id/i.test(slug)) ||
    (/^bitrefill-apple/i.test(id) && !/apple-id/i.test(id)) ||
    (!/apple-id/i.test(slug) &&
      !/apple\s*id|苹果\s*id|账号/i.test(name) &&
      /^apple-(?:gift|card|store|us|usa|jp|japan|hk|hong-kong|uk|gb|united-kingdom|tr|turkey|in|india|ca|canada|au|australia|de|germany|fr|france|es|spain|it|italy|nl|netherlands|br|brazil|mx|mexico|sg|singapore|tw|taiwan|kr|korea|indonesia|my|malaysia|th|thailand|vn|vietnam|pl|poland|ch|switzerland|at|be|ie|pt|dk|no|se|fi|cz|hu|ro|za|ae|sa|nz)(?:-|$)/i.test(slug))
  ) return true;
  if (/^(?:itunes|apple|app-store)/i.test(spid)) return true;
  if (
    /礼品卡|gift\s*card/i.test(name) &&
    (nameLower.includes("apple") || nameLower.includes("itunes") || nameLower.includes("app store") || name.includes("苹果")) &&
    !/apple\s*id|苹果id|账号/i.test(name)
  ) {
    return true;
  }
  return false;
}

export function isTravelEsimDetailProduct(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!product) return false;
  const deliveryKind = String(product.metadata?.bitrefill_delivery_kind ?? "").trim().toLowerCase();
  if (deliveryKind === "esim_new") return true;
  const esimZone = String(product.metadata?.esim_zone ?? "").trim().toLowerCase();
  if (esimZone === "cn_roaming" || esimZone === "travel_auto") return true;

  const { id, slug, name, nameLower, categorySlug, categoryPath } = normalizeDetailTargetFields(product);

  // Keep SIM卡之家 manual eSIM plans (sch-*-esim) on their dedicated structured detail template
  // even if mounted under an esim/sim-esim category, so they are never mislabeled as instant auto-delivery.
  if (/^sch-\d+-esim$/i.test(slug) || /^sch-\d+-esim$/i.test(id)) return false;

  if (categorySlug === "sim-esim" || categorySlug === "esim" || categorySlug === "travel-esim") return true;
  if (categoryPath.includes("/esim") || categoryPath.includes("sim-esim")) return true;

  // Physical SIM cards that merely mention "支持转 eSIM" or "实体卡" must NEVER be misclassified as travel eSIMs
  const mentionsPhysicalSim = /实体卡|三合一|包邮|到付|顺丰|邮寄|寄出|转\s*e-?sim|支持\s*e-?sim|可转\s*e-?sim/i.test(name);
  if (mentionsPhysicalSim) return false;

  const joined = `${id} ${slug}`;
  if (/(?:^|[\s_-])(?:bitrefill-)?(?:travel-)?e-?sim(?:-|[\s_]|$)/i.test(joined)) {
    return true;
  }
  if (/(?:旅行|旅游|国际|流量|数据|纯流量)\s*e-?sim|e-?sim\s*(?:流量|数据|套餐|旅行|旅游|卡)/i.test(nameLower)) {
    return true;
  }
  return false;
}

export function resolveSimTopupCarrier(product: SimTopupDetailProduct): SimTopupCarrierKey | null {
  if (isTravelEsimDetailProduct(product)) return null;
  const categoryId = String(product.category_id ?? product.metadata?.categoryId ?? "").trim();
  const categorySlug = String(product.metadata?.categorySlug ?? "").trim().toLowerCase();
  const slug = String(product.slug ?? "").trim().toLowerCase();
  const name = String(product.name ?? "").trim().toLowerCase();
  const label = String(product.categoryLabel ?? "").trim().toLowerCase();
  const combined = `${slug} ${name} ${label}`;

  const isSimTopup =
    categoryId === SIM_SERVICE_CATEGORY_ID ||
    categorySlug === "balance" ||
    /sim\s*卡服务|话费充值卡|pin\s*卡密|topup-pin|-pin-(united-kingdom|uk|gb|usa|us|germany|de|australia|au|netherlands|nl|italy|it)(?:$|[^a-z])/.test(combined) ||
    (name.includes("充值") && /(giffgaff|vodafone|telekom|\bo2\b|ee|three|lebara|lyca|amaysim|kena|t-mobile|at&t|atandt|verizon|simple mobile|red pocket)/i.test(combined));

  if (!isSimTopup) return null;

  const isDe = /(germany|德国|(?<![a-z])de(?![a-z]))/.test(combined);
  const isAu = /(australia|澳洲|澳大利亚|(?<![a-z])au(?![a-z]))/.test(combined);
  const isNl = /(netherlands|holland|荷兰|(?<![a-z])nl(?![a-z]))/.test(combined);
  const isUs = /(usa|美国|\bus\b)/.test(combined);

  if (/giff\s*-?\s*gaff/.test(combined)) return "giffgaff-uk";
  if (/vodafone/.test(combined)) {
    if (isDe) return "vodafone-de";
    if (isAu) return "vodafone-au";
    if (isNl) return "vodafone-nl";
    return "vodafone-uk";
  }
  if (/telekom/.test(combined) || (/t-?mobile/.test(combined) && isDe)) return "telekom-de";
  if (/(bitrefill-o2-|(?:^|[\s-])o2(?:$|[\s-])|\bo2\s*(?:英国|德国|uk|de))/.test(combined)) {
    return isDe ? "o2-de" : "o2-uk";
  }
  if (/(bitrefill-ee-|(?:^|\s)ee-|\bee\b|\bee\s*英国)/.test(combined)) return "ee-uk";
  if (/(bitrefill-3-pin|(?:^|\s)3-pin|\bthree\b|three\s*\(3\))/.test(combined)) return "three-uk";
  if (/lebara/.test(combined)) {
    if (isDe) return "lebara-de";
    if (isAu) return "lebara-au";
    return "lebara-uk";
  }
  if (/lyca/.test(combined)) {
    if (isUs) return "lyca-us";
    if (isAu) return "lyca-au";
    return "lyca-uk";
  }
  if (/amaysim/.test(combined)) return "amaysim-au";
  if (/kena/.test(combined)) return "kena-it";
  if (/t-?mobile/.test(combined)) return "tmobile-us";
  if (/(at&t|atandt|\batt\b)/.test(combined)) return "att-us";
  if (/verizon/.test(combined)) return "verizon-us";
  if (/simple\s*-?\s*mobile/.test(combined)) return "simple-mobile-us";
  if (/red\s*-?\s*pocket/.test(combined)) return "red-pocket-us";
  return "generic";
}

export function isSimTopupServiceProduct(product: SimTopupDetailProduct): boolean {
  return resolveSimTopupCarrier(product) !== null;
}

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

const GIFT_CARD_BRAND_KEYS = new Set<GiftCardBrandKey>([
  "playstation",
  "xbox",
  "nintendo",
  "amazon",
  "airbnb",
  "minecraft",
  "blizzard",
  "twitch",
  "google_play",
  "steam",
  "netflix",
  "openai",
  "roblox",
  "valorant",
  "uber",
  "doordash",
  "walmart",
  "shopee",
  "nordvpn",
  "flightgift",
  "discord",
]);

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
  if (isTigeraccOrAutoAccountProduct(product)) return null;
  const catPathGuard = String(product.metadata?.category_path ?? "").trim().toLowerCase();
  if (
    product.category === "other-services" ||
    product.category === "digital-accounts" ||
    product.category === "ai-membership" ||
    catPathGuard.startsWith("other-services") ||
    catPathGuard.startsWith("digital-accounts") ||
    catPathGuard.startsWith("ai-membership") ||
    /数字\s*\/?\s*社媒|其他\s*\/?\s*服务|ai\s*会员/i.test(catPathGuard)
  ) {
    return null;
  }
  const catId = String(product.category_id ?? product.metadata?.categoryId ?? "").trim();
  if (catId && CATEGORY_ID_TO_BRAND[catId]) return CATEGORY_ID_TO_BRAND[catId];

  const catSlug = String(product.metadata?.categorySlug ?? product.metadata?.category_slug ?? "").toLowerCase();
  if (catSlug && CATEGORY_SLUG_TO_BRAND[catSlug]) return CATEGORY_SLUG_TO_BRAND[catSlug];

  const metaBrand = String(product.metadata?.brand_family ?? "").toLowerCase() as GiftCardBrandKey;
  if (metaBrand && GIFT_CARD_BRAND_KEYS.has(metaBrand)) return metaBrand;

  const id = String(product.id ?? "").toLowerCase();
  const slug = String(product.slug ?? "").toLowerCase();
  const spid = String(product.metadata?.supplier_product_id ?? "").toLowerCase();
  const name = String(product.name ?? "");
  const nameLower = name.toLowerCase();
  const joined = `${id} ${slug} ${spid}`;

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

export interface ProductDetailMatchTarget {
  id?: string | null;
  slug?: string | null;
  name?: string | null;
  category?: string | null;
  category_id?: string | null;
  categoryLabel?: string | null;
  description?: string | null;
  detail?: string | null;
  metadata?: Record<string, unknown> | null;
}

const SIM_CATEGORY_SLUGS = new Set(["sim-cards", "sim", "phone-cards"]);

const GIFFGAFF_SIM_IDS = new Set([
  "3b973a67-20ad-4f91-a538-4f9a83b3d560",
  "5ed6a9c7-d9e2-4cb1-8161-fd5f8a4b192d",
  "8c4776d9-17e3-40af-a1e0-0101f55516dc",
]);

const GIFFGAFF_SIM_SLUGS = new Set([
  "sim-001",
  "sim-002",
  "sim-003",
  "giffgaff-sim-blank",
  "giffgaff-sim-5gbp",
  "giffgaff-sim-active-15gbp",
]);

const ENC_MOBILE_EXACT_SLUGS = new Set(["sim-enc-mobile", "sch-183-sim", "183-sim"]);

const NON_PHYSICAL_SIM_CONTENT_RE =
  /outlook|hotmail|gmail|facebook|instagram|twitter|tiktok|telegram|apple\s*id|chatgpt|openai|claude|gemini|grok|muse|xbox|playstation|\bpsn\b|nintendo|eshop|steam|amazon|airbnb|minecraft|blizzard|battle\.?net|twitch|netflix|google\s*play|itunes|app\s*store|roblox|valorant|\briot\b|\buber\b|doordash|walmart|shopee|nord\s*vpn|flight\s*gift|discord|邮箱|微软|社媒|账号|成品号|会员|礼品卡|充值卡|点卡|游戏/i;

function normalizeDetailTargetFields(product: ProductDetailMatchTarget | null | undefined) {
  const id = String(product?.id ?? "").trim().toLowerCase();
  const slug = String(product?.slug ?? "").trim().toLowerCase();
  const name = String(product?.name ?? "").trim();
  const nameLower = name.toLowerCase();
  const category = String(product?.category ?? "").trim().toLowerCase();
  const categorySlug = String(
    product?.metadata?.categorySlug ?? product?.metadata?.category_slug ?? ""
  )
    .trim()
    .toLowerCase();
  const categoryId = String(product?.category_id ?? product?.metadata?.categoryId ?? "").trim();
  const categoryPath = String(product?.metadata?.category_path ?? "").trim().toLowerCase();
  return { id, slug, name, nameLower, category, categorySlug, categoryId, categoryPath };
}

function hasSlugToken(slug: string, token: string): boolean {
  if (!slug || !token) return false;
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i").test(slug);
}

export function isTopupOrPinCardDetailProduct(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!product) return false;
  if (isTravelEsimDetailProduct(product)) return false;
  const { id, slug, name, category, categorySlug, categoryId } = normalizeDetailTargetFields(product);
  return (
    category === "gift-cards" ||
    categoryId === SIM_SERVICE_CATEGORY_ID ||
    categorySlug === "balance" ||
    slug.startsWith("bitrefill-") ||
    id.startsWith("bitrefill-") ||
    slug.includes("topup") ||
    slug.includes("-pin-") ||
    slug.endsWith("-pin") ||
    id.includes("topup") ||
    id === "gift-giffgaff-topup" ||
    id === "e00553bf-a2da-48c7-9bdc-9b897b18b2fd" ||
    id === "5e4025b0-9a14-4827-87a2-f7f3e0e79734" ||
    id === "b2878f67-344a-40e4-af59-b32b6db21d29" ||
    /话费充值|充值卡|pin\s*卡密|礼品卡|sim\s*卡服务/i.test(name)
  );
}

export function isPhysicalSimDetailCandidate(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!product) return false;
  if (isTigeraccOrAutoAccountProduct(product)) return false;
  if (isTravelEsimDetailProduct(product)) return false;
  if (isTopupOrPinCardDetailProduct(product)) return false;

  const giftCandidate: GiftCardDetailProduct = {
    id: product.id ?? undefined,
    slug: product.slug,
    name: product.name ?? "",
    category: product.category,
    category_id: product.category_id,
    metadata: product.metadata,
  };
  if (isAppleGiftCardProduct(giftCandidate) || isAppleIdProduct(giftCandidate) || resolveGiftCardBrand(giftCandidate)) {
    return false;
  }
  if (
    isSimTopupServiceProduct({
      id: String(product.id ?? ""),
      slug: product.slug,
      name: product.name ?? "",
      category_id: product.category_id,
      categoryLabel: product.categoryLabel,
      metadata: product.metadata,
    })
  ) {
    return false;
  }

  const { slug, name, nameLower, category, categoryPath } = normalizeDetailTargetFields(product);
  if (category && !SIM_CATEGORY_SLUGS.has(category)) return false;
  if (
    categoryPath &&
    (categoryPath.startsWith("gift-cards") ||
      categoryPath.startsWith("ai-membership") ||
      categoryPath.startsWith("digital-accounts") ||
      categoryPath.startsWith("other-services") ||
      /数字\s*\/?\s*社媒|其他\s*\/?\s*服务|礼品卡|ai\s*会员/i.test(categoryPath))
  ) {
    return false;
  }
  if (NON_PHYSICAL_SIM_CONTENT_RE.test(`${name} ${slug}`)) return false;
  if (nameLower.includes("充值") && !/可充值|支持充值/.test(name)) return false;
  return true;
}

export function isGiffgaffSimDetailProduct(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!isPhysicalSimDetailCandidate(product)) return false;
  const { id, slug, name, nameLower } = normalizeDetailTargetFields(product);
  if ((name.includes("充值") && !/可充值|支持充值/.test(name)) || slug.includes("topup")) return false;
  return (
    GIFFGAFF_SIM_IDS.has(id) ||
    GIFFGAFF_SIM_SLUGS.has(slug) ||
    /\bgiffgaff\b/i.test(nameLower) ||
    hasSlugToken(slug, "giffgaff")
  );
}

export function isOneNzDetailProduct(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!isPhysicalSimDetailCandidate(product)) return false;
  const { id, slug, nameLower } = normalizeDetailTargetFields(product);
  return (
    id === "sim-nz-001" ||
    slug === "sim-one-nz" ||
    slug === "sim-nz-001" ||
    /\bone[\s-]?nz\b/i.test(nameLower) ||
    hasSlugToken(slug, "one-nz")
  );
}

export function isHahaSimDetailProduct(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!isPhysicalSimDetailCandidate(product)) return false;
  const { slug, nameLower } = normalizeDetailTargetFields(product);
  return slug === "sim-haha" || /\bhaha\b/i.test(nameLower) || hasSlugToken(slug, "haha");
}

export function isLucky2DetailProduct(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!isPhysicalSimDetailCandidate(product)) return false;
  const { slug, nameLower } = normalizeDetailTargetFields(product);
  return /\blucky\s*2?\b/i.test(nameLower) || hasSlugToken(slug, "lucky") || hasSlugToken(slug, "lucky2");
}

export function isTMobileDetailProduct(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!isPhysicalSimDetailCandidate(product)) return false;
  const { slug, nameLower } = normalizeDetailTargetFields(product);
  if (/\bultra\b/i.test(nameLower) || hasSlugToken(slug, "ultra")) return false;
  return (
    /\bt-?mobile\b/i.test(nameLower) ||
    hasSlugToken(slug, "t-mobile") ||
    hasSlugToken(slug, "tmobile")
  );
}

export function isUltraMobileDetailProduct(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!isPhysicalSimDetailCandidate(product)) return false;
  const { slug, nameLower } = normalizeDetailTargetFields(product);
  return (
    /\bultra(?:\s*mobile)?\b/i.test(nameLower) ||
    hasSlugToken(slug, "ultra") ||
    hasSlugToken(slug, "ultra-mobile")
  );
}

export function isAirMobileDetailProduct(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!isPhysicalSimDetailCandidate(product)) return false;
  const { slug, nameLower } = normalizeDetailTargetFields(product);
  return /\bair[\s-]?mobile\b/i.test(nameLower) || hasSlugToken(slug, "air-mobile");
}

export function isEncMobileDetailProduct(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!isPhysicalSimDetailCandidate(product)) return false;
  const { slug, nameLower } = normalizeDetailTargetFields(product);
  if (/\bair[\s-]?mobile\b/i.test(nameLower) || hasSlugToken(slug, "air-mobile")) return false;
  return (
    ENC_MOBILE_EXACT_SLUGS.has(slug) ||
    /\benc[\s-]?mobile\b/i.test(nameLower) ||
    hasSlugToken(slug, "enc-mobile")
  );
}

export function isOrangeSimDetailProduct(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!isPhysicalSimDetailCandidate(product)) return false;
  const { slug, nameLower } = normalizeDetailTargetFields(product);
  return /\borange\b/i.test(nameLower) || hasSlugToken(slug, "orange");
}

export function isVodafoneSimDetailProduct(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!isPhysicalSimDetailCandidate(product)) return false;
  const { slug, nameLower } = normalizeDetailTargetFields(product);
  return /\bvodafone\b/i.test(nameLower) || hasSlugToken(slug, "vodafone");
}

export function isMovistarSimDetailProduct(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!isPhysicalSimDetailCandidate(product)) return false;
  const { slug, nameLower } = normalizeDetailTargetFields(product);
  return /\bmovistar\b/i.test(nameLower) || hasSlugToken(slug, "movistar");
}

export function isEuropeanSimDetailProduct(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!isPhysicalSimDetailCandidate(product)) return false;
  const { slug, name, nameLower } = normalizeDetailTargetFields(product);
  return (
    isOrangeSimDetailProduct(product) ||
    isVodafoneSimDetailProduct(product) ||
    isMovistarSimDetailProduct(product) ||
    name.includes("欧洲") ||
    hasSlugToken(slug, "european") ||
    hasSlugToken(slug, "eu-sim") ||
    /\beuropean\b/i.test(nameLower)
  );
}

export function isRakutenMobileDetailProduct(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!isPhysicalSimDetailCandidate(product)) return false;
  const { slug, name, nameLower } = normalizeDetailTargetFields(product);
  return /\brakuten\b/i.test(nameLower) || hasSlugToken(slug, "rakuten") || name.includes("乐天");
}

export function isAntigravityVerifyPassProduct(product: ProductDetailMatchTarget | null | undefined): boolean {
  if (!product) return false;
  const { slug, name, nameLower } = normalizeDetailTargetFields(product);
  return (
    name.includes("反重力") ||
    /\bantigravity\b/i.test(nameLower) ||
    slug === "antigravity-24h-qr-pass" ||
    hasSlugToken(slug, "antigravity-24h-qr-pass")
  );
}

export type ProductPageDetailComponentKey =
  | "gemini-ios-official"
  | "gemini-pro-3m-wesub"
  | "antigravity"
  | "gemini-gmail-fix-guide"
  | "gpt-premade"
  | "gpt-recharge"
  | "grok-recharge"
  | "claude-manual"
  | "gemini-recharge"
  | "muse"
  | "travel-esim"
  | "sim-topup"
  | "apple-gift-card"
  | "brand-gift-card"
  | "apple-id-custom"
  | "apple-id"
  | "structured-sim"
  | "giffgaff-sim"
  | "one-nz"
  | "haha-sim"
  | "lucky2"
  | "t-mobile"
  | "ultra-mobile"
  | "air-mobile"
  | "enc-mobile"
  | "orange-sim"
  | "vodafone-sim"
  | "movistar-sim"
  | "european-sim"
  | "rakuten-mobile"
  | "gmail-account"
  | "steam-account"
  | "generic";

export function resolveProductPageDetailComponentKey(
  product: ProductDetailMatchTarget | null | undefined
): ProductPageDetailComponentKey {
  if (!product) return "generic";

  const name = String(product.name ?? "");
  const nameLower = name.toLowerCase();
  const slugLower = String(product.metadata?.slug ?? product.slug ?? "").trim().toLowerCase();
  const idLower = String(product.id ?? "").trim().toLowerCase();
  const catSlug = String(product.metadata?.categorySlug ?? product.metadata?.category_slug ?? "").trim().toLowerCase();
  const catPath = String(product.metadata?.category_path ?? "").trim().toLowerCase();
  const catLabel = String(product.categoryLabel ?? "").trim();
  const detailText = `${(product as { detail?: string | null }).detail ?? ""}\n${(product as { description?: string | null }).description ?? ""}`;
  const isAutoAccount = isTigeraccOrAutoAccountProduct(product);
  const isAiCategory =
    !isAutoAccount &&
    (product.category === "ai-membership" ||
      catPath.startsWith("ai-membership") ||
      /ai\s*会员/i.test(catLabel));

  // 1. Specialized AI templates: strictly scoped to legacy AI membership products,
  // never hijacking TigerAcc acct-* auto-delivery listings or other categories.
  if (!isAutoAccount) {
    if (
      isAiCategory &&
      ((nameLower.includes("gemini") &&
        (name.includes("正价渠道") || name.includes("正规卡付") || name.includes("48小时内人工发货"))) ||
        /^gemini-(plus|pro|ultra-x5|ultra-x20)-ios-official$/.test(slugLower))
    ) {
      return "gemini-ios-official";
    }
    if (
      isAiCategory &&
      ((name.includes("3个月") && nameLower.includes("gemini")) || slugLower.includes("gemini-ai-pro-3m-wesub"))
    ) {
      return "gemini-pro-3m-wesub";
    }
    if (slugLower === "antigravity-24h-qr-pass" || (isAiCategory && isAntigravityVerifyPassProduct(product))) {
      return "antigravity";
    }
    if (slugLower === "gemini-gmail-fix-guide" || (isAiCategory && name.includes("无法使用Gemini"))) {
      return "gemini-gmail-fix-guide";
    }

    const aiCombined = `${idLower} ${slugLower} ${nameLower} ${catSlug}`;
    if (
      isAiCategory &&
      !nameLower.includes("礼品卡") &&
      !slugLower.includes("gift-card") &&
      /(chatgpt|\bgpt\b|openai)/i.test(aiCombined) &&
      !/(api[-_ ]?otp|接码)/i.test(aiCombined)
    ) {
      return name.includes("成品") || idLower === "946a345e-c0a1-4a6b-a172-f994c6af2194"
        ? "gpt-premade"
        : "gpt-recharge";
    }
    if (isAiCategory && /\bgrok\b|supergrok/i.test(aiCombined)) return "grok-recharge";
    if (isAiCategory && /\bclaude\b|anthropic/i.test(aiCombined)) return "claude-manual";
    if (isAiCategory && /\bgemini\b/i.test(aiCombined) && !/gmail.*fix|无法使用/i.test(aiCombined)) return "gemini-recharge";
    if (isAiCategory && (isMuseInviteBoostProduct(product) || /\bmuse\b/i.test(aiCombined))) return "muse";
  }

  if (!isAutoAccount && isTravelEsimDetailProduct(product)) return "travel-esim";

  const simTopupTarget: SimTopupDetailProduct = {
    id: String(product.id ?? ""),
    slug: product.slug,
    name: product.name ?? "",
    category_id: product.category_id,
    categoryLabel: product.categoryLabel,
    metadata: product.metadata,
  };
  if (!isAutoAccount && isSimTopupServiceProduct(simTopupTarget)) return "sim-topup";

  const giftTarget: GiftCardDetailProduct = {
    id: product.id ?? undefined,
    slug: product.slug,
    name: product.name ?? "",
    category: product.category,
    category_id: product.category_id,
    metadata: product.metadata,
  };
  if (isAppleGiftCardProduct(giftTarget)) return "apple-gift-card";
  if (resolveGiftCardBrand(giftTarget)) return "brand-gift-card";
  if (isAppleIdProduct(giftTarget)) {
    return name.includes("定制") || slugLower.includes("apple-id-custom")
      ? "apple-id-custom"
      : "apple-id";
  }

  if (
    isPhysicalSimDetailCandidate(product) &&
    /【[^】]{2,}】/.test(detailText) &&
    /(?:套餐|资费|流量|保号|漫游|激活|sim|esim)/i.test(`${nameLower} ${slugLower} ${detailText}`)
  ) {
    return "structured-sim";
  }

  if (isGiffgaffSimDetailProduct(product)) return "giffgaff-sim";
  if (isOneNzDetailProduct(product)) return "one-nz";
  if (isHahaSimDetailProduct(product)) return "haha-sim";
  if (isLucky2DetailProduct(product)) return "lucky2";
  if (isTMobileDetailProduct(product)) return "t-mobile";
  if (isUltraMobileDetailProduct(product)) return "ultra-mobile";
  if (isAirMobileDetailProduct(product)) return "air-mobile";
  if (isEncMobileDetailProduct(product)) return "enc-mobile";
  if (isOrangeSimDetailProduct(product)) return "orange-sim";
  if (isVodafoneSimDetailProduct(product)) return "vodafone-sim";
  if (isMovistarSimDetailProduct(product)) return "movistar-sim";
  if (isEuropeanSimDetailProduct(product)) return "european-sim";
  if (isRakutenMobileDetailProduct(product)) return "rakuten-mobile";

  const isCustom = nameLower.includes("定制") || slugLower.includes("custom");
  const isApiOtp = slugLower === "api-otp-gmail-service" || nameLower.includes("接码");
  if (
    !isAutoAccount &&
    !isCustom &&
    !isApiOtp &&
    (catSlug === "gmail" || catLabel.includes("Gmail 邮箱"))
  ) {
    return "gmail-account";
  }

  const isSteamGiftCardOrKey = /礼品卡|充值卡|gift\s*card|\bkey\b/i.test(`${nameLower} ${slugLower}`);
  if (
    !isAutoAccount &&
    !isCustom &&
    !isSteamGiftCardOrKey &&
    (catSlug === "steam" || slugLower.startsWith("steam-"))
  ) {
    return "steam-account";
  }

  return "generic";
}
