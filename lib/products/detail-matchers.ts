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
  | "lebara-uk"
  | "lyca-uk"
  | "tmobile-us"
  | "att-us"
  | "verizon-us"
  | "lyca-us"
  | "simple-mobile-us"
  | "red-pocket-us"
  | "generic";

export function isMuseInviteBoostProduct(
  product: { name?: string | null; slug?: string | null; detail?: string | null; description?: string | null } | null | undefined
): boolean {
  if (!product) return false;
  const text = `${product.name ?? ""} ${product.slug ?? ""}`.toLowerCase();
  return text.includes("muse") && (text.includes("邀请码") || text.includes("助力") || text.includes("invite") || text.includes("boost"));
}

export function isAppleIdProduct(product: AppleGiftCardDetailProduct | null | undefined): boolean {
  if (!product) return false;
  if (isAppleGiftCardProduct(product)) return false;
  const id = String(product.id ?? "").toLowerCase();
  const slug = String(product.slug ?? "").toLowerCase();
  const name = String(product.name ?? "");
  const nameLower = name.toLowerCase();
  const catSlug = String(product.metadata?.categorySlug ?? product.metadata?.category_slug ?? "").toLowerCase();
  const catLabel = String((product as { categoryLabel?: string | null }).categoryLabel ?? product.category ?? "").toLowerCase();

  if (id.startsWith("dig-apple-id-") || slug.startsWith("dig-apple-id-") || slug.includes("apple-id")) return true;
  if (catSlug === "apple-id" || /apple\s*id|苹果\s*id/i.test(catLabel)) return true;
  if (/apple\s*id|苹果\s*id/i.test(name) && !/礼品卡|gift\s*card|充值卡/i.test(nameLower)) return true;
  return false;
}

export function isAppleGiftCardProduct(product: AppleGiftCardDetailProduct | null | undefined): boolean {
  if (!product) return false;
  const id = String(product.id ?? "").toLowerCase();
  const slug = String(product.slug ?? "").toLowerCase();
  const spid = String(product.metadata?.supplier_product_id ?? "").toLowerCase();
  const name = String(product.name ?? "");
  const nameLower = name.toLowerCase();
  const catId = String(product.category_id ?? product.metadata?.categoryId ?? "");
  const catSlug = String(product.metadata?.categorySlug ?? product.metadata?.category_slug ?? "").toLowerCase();

  if (id.startsWith("gift-apple-") || slug.startsWith("gift-apple-")) return true;
  if (catId === APPLE_GIFT_CARD_CATEGORY_ID || catSlug === "apple-gift-card") return true;
  if (/^bitrefill-(?:itunes|apple|app-store)/i.test(slug) || /^bitrefill-(?:itunes|apple|app-store)/i.test(id)) return true;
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

export function resolveSimTopupCarrier(product: SimTopupDetailProduct): SimTopupCarrierKey | null {
  const categoryId = String(product.category_id ?? product.metadata?.categoryId ?? "").trim();
  const categorySlug = String(product.metadata?.categorySlug ?? "").trim().toLowerCase();
  const slug = String(product.slug ?? "").trim().toLowerCase();
  const name = String(product.name ?? "").trim().toLowerCase();
  const label = String(product.categoryLabel ?? "").trim().toLowerCase();
  const combined = `${slug} ${name} ${label}`;

  const isSimTopup =
    categoryId === SIM_SERVICE_CATEGORY_ID ||
    categorySlug === "balance" ||
    /sim\s*卡服务|话费充值卡|pin\s*卡密|topup-pin|-pin-(united-kingdom|usa)/.test(combined) ||
    (name.includes("充值") && /(giffgaff|vodafone|ee|three|lebara|lyca|t-mobile|at&t|atandt|verizon|simple mobile|red pocket)/i.test(combined));

  if (!isSimTopup) return null;

  if (/giff\s*-?\s*gaff/.test(combined)) return "giffgaff-uk";
  if (/vodafone/.test(combined)) return "vodafone-uk";
  if (/(bitrefill-ee-|\bee\b|ee\s*英国)/.test(combined)) return "ee-uk";
  if (/(bitrefill-3-pin|\bthree\b|three\s*\(3\))/.test(combined)) return "three-uk";
  if (/lebara/.test(combined)) return "lebara-uk";
  if (/lyca/.test(combined)) {
    return /(usa|美国|\bus\b)/.test(combined) ? "lyca-us" : "lyca-uk";
  }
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
  | "netflix";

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
};

export function resolveGiftCardBrand(
  product: GiftCardDetailProduct | null | undefined,
): GiftCardBrandKey | null {
  if (!product) return null;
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
  const looksLikeGiftCard =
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

  return null;
}
