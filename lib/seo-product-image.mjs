import { SEO_RASTER_IMAGE_MAP } from "./seo-raster-manifest.mjs";

export const DEFAULT_OG_IMAGE_ZH = "/assets/og-cover-v2.png";
export const DEFAULT_OG_IMAGE_EN = "/assets/og-cover-en-v2.png";

const RASTER_BY_LOWER_SVG_PATH = new Map(
  Object.entries(SEO_RASTER_IMAGE_MAP).map(([svgPath, pngPath]) => [svgPath.toLowerCase(), pngPath])
);

/**
 * Returns true if the URL/path points to an SVG file or an inline SVG data URI
 * (including query/hash suffixes and case variations).
 */
export function isSvgOrDataSvgImageUrl(value) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return false;
  if (/^data:\s*image\/svg\+xml\b/i.test(trimmed)) return true;
  const clean = trimmed.split(/[?#]/, 1)[0] ?? "";
  return /\.svg$/i.test(clean);
}

/**
 * Normalizes a local or same-origin Jianlian asset path and returns its deterministic
 * L2 PNG path under /assets/seo-raster/... if registered in the manifest.
 */
export function resolveSeoRasterImageForSvg(imageUrl) {
  const trimmed = String(imageUrl ?? "").trim();
  if (!trimmed || /^data:/i.test(trimmed)) return null;

  let pathname = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();
      if (host !== "www.jianlian.shop" && host !== "jianlian.shop") {
        return null;
      }
      pathname = parsed.pathname;
    } catch {
      return null;
    }
  } else {
    pathname = trimmed.split(/[?#]/, 1)[0] ?? "";
    if (!pathname.startsWith("/")) {
      pathname = `/${pathname}`;
    }
  }

  return RASTER_BY_LOWER_SVG_PATH.get(pathname.toLowerCase()) ?? null;
}

/**
 * L3 deterministic category-level raster PNG/JPG fallback when a product has no usable
 * non-SVG original image and no exact L2 SVG raster entry.
 */
export function resolveCategoryFallbackRasterImage(product = null, categoryPath = "") {
  const token = [
    categoryPath ?? "",
    product?.categoryPath ?? "",
    product?.slug ?? "",
    product?.name ?? "",
  ]
    .join(" ")
    .toLowerCase();

  if (!token.trim()) return null;

  // SIM cards & carrier top-ups
  if (
    /giffgaff|sim-cards|sim 卡|sim卡|esim|实体卡|电话卡|手机卡|话费充值|保号|vodafone|telekom|\bo2\b|lebara|lyca|amaysim|kena|ultra[\s-]?mobile|t-mobile|verizon|red[\s-]?pocket|simple[\s-]?mobile|\bee\b|\bthree\b|\batt\b|at&t|哈哈/i.test(
      token
    )
  ) {
    if (/(?:^|[\s_-])(?:bitrefill-)?(?:travel-)?e-?sim(?:-|[\s_]|$)|(?:旅行|旅游|国际|流量|数据|纯流量)\s*e-?sim/i.test(token) && !/实体卡|三合一|转\s*e-?sim|支持\s*e-?sim/i.test(token)) {
      return "/assets/seo-raster/travel-esim-card.png";
    }
    if (/telekom/i.test(token)) return "/assets/seo-raster/carriers/telekom.png";
    if (/\bo2\b/i.test(token)) return "/assets/seo-raster/carriers/o2.png";
    if (/amaysim/i.test(token)) return "/assets/seo-raster/carriers/amaysim.png";
    if (/kena/i.test(token)) return "/assets/carriers/kena-mobile.webp";
    if (/giffgaff|英国|\buk\b|\bgb\b|vodafone|lebara|lyca|\bee\b|\bthree\b/i.test(token)) {
      return "/assets/sim-uk-icon.png";
    }
    if (/美国|\bus\b|\busa\b|ultra[\s-]?mobile|t-mobile|verizon|red[\s-]?pocket|simple[\s-]?mobile|at&t|\batt\b/i.test(token)) {
      return "/assets/sim-us-icon.png";
    }
    if (/新西兰|\bnz\b|one[\s-]?nz/i.test(token)) {
      return "/assets/one-nz-card.png";
    }
    return "/assets/sim-uk-icon.png";
  }

  // Gift cards (evaluated BEFORE AI memberships for explicit gift-card products like openai-gift-card)
  const isExplicitGiftCardToken =
    /gift-cards|giftcard|礼品卡|充值卡|google[\s-]?play|netflix|steam|playstation|\bpsn\b|xbox|nintendo|amazon|airbnb|blizzard|minecraft|apple[\s-]?gift|itunes|openai[\s-]*(?:gift|card)|roblox|罗布乐思|valorant|无畏契约|瓦罗兰特|riot[\s-]*(?:pin|points|gift)|\buber\b|uber[\s-]?eats|doordash|walmart|沃尔玛|shopee|虾皮|nord[\s-]?vpn|flight[\s-]?gift|discord[\s-]*(?:nitro|gift)/i.test(
      token
    );
  const isAiMembershipToken =
    /ai-membership|ai 会员|ai会员|代充|成品号|独享号/i.test(token);

  if (isExplicitGiftCardToken && !isAiMembershipToken) {
    if (/google[\s-]?play/i.test(token)) return "/assets/giftcard-google-play-v2.png";
    if (/netflix/i.test(token)) return "/assets/giftcard-netflix-v2.png";
    if (/steam/i.test(token)) return "/assets/digital-steam.png";
    if (/playstation|\bpsn\b/i.test(token)) return "/assets/seo-raster/giftcard-playstation.png";
    if (/xbox/i.test(token)) return "/assets/seo-raster/giftcard-xbox.png";
    if (/nintendo/i.test(token)) return "/assets/seo-raster/giftcard-nintendo.png";
    if (/amazon/i.test(token)) return "/assets/seo-raster/giftcard-amazon.png";
    if (/airbnb/i.test(token)) return "/assets/seo-raster/giftcard-airbnb.png";
    if (/blizzard/i.test(token)) return "/assets/seo-raster/giftcard-blizzard.png";
    if (/minecraft/i.test(token)) return "/assets/seo-raster/giftcard-minecraft.png";
    if (/twitch/i.test(token)) return "/assets/seo-raster/digital-twitch.png";
    if (/openai|chatgpt/i.test(token)) return "/assets/seo-raster/giftcard-openai.png";
    if (/roblox|罗布乐思/i.test(token)) return "/assets/seo-raster/giftcard-roblox.png";
    if (/valorant|无畏契约|瓦罗兰特|riot/i.test(token)) return "/assets/seo-raster/giftcard-valorant.png";
    if (/\buber\b|uber[\s-]?eats|优步/i.test(token)) return "/assets/seo-raster/giftcard-uber.png";
    if (/doordash|多达/i.test(token)) return "/assets/seo-raster/giftcard-doordash.png";
    if (/walmart|沃尔玛/i.test(token)) return "/assets/seo-raster/giftcard-walmart.png";
    if (/shopee|虾皮/i.test(token)) return "/assets/seo-raster/giftcard-shopee.png";
    if (/nord[\s-]?vpn/i.test(token)) return "/assets/seo-raster/giftcard-nordvpn.png";
    if (/flight[\s-]?gift/i.test(token)) return "/assets/seo-raster/giftcard-flightgift.png";
    if (/discord/i.test(token)) return "/assets/digital-discord.png";
    if (/apple|itunes|app[\s-]?store|苹果/i.test(token)) return "/assets/apple-gift-card-icon.jpg";
    return "/assets/jianlian-brand-logo-v2.png";
  }

  // AI memberships
  if (/ai-membership|ai 会员|ai会员|chatgpt|openai|claude|gemini|grok|deepseek|cursor|muse/i.test(token)) {
    if (/claude/i.test(token)) return "/assets/ai-claude-icon.jpg";
    if (/gemini/i.test(token)) return "/assets/ai-gemini-icon.jpg";
    if (/grok/i.test(token)) return "/assets/ai-grok-icon.jpg";
    if (/deepseek/i.test(token)) return "/assets/seo-raster/ai-deepseek-icon.png";
    if (/muse/i.test(token)) return "/assets/ai-muse-icon.png";
    return "/assets/ai-chatgpt-icon.jpg";
  }

  // Digital accounts
  if (
    /digital-accounts|数字账号|社媒账号|成品号|apple[\s-]?id|gmail|outlook|telegram|\btg-|\btg\b|twitter|instagram|facebook|tiktok|whatsapp|discord|github|linkedin|threads|youtube|twitch/i.test(
      token
    )
  ) {
    if (/discord/i.test(token)) return "/assets/digital-discord.png";
    if (/github/i.test(token)) return "/assets/digital-github.png";
    if (/linkedin/i.test(token)) return "/assets/digital-linkedin.png";
    if (/threads/i.test(token)) return "/assets/digital-threads.png";
    if (/telegram|\btg-|\btg\b/i.test(token)) return "/assets/seo-raster/digital-telegram.png";
    if (/gmail/i.test(token)) return "/assets/seo-raster/digital-gmail.png";
    if (/outlook/i.test(token)) return "/assets/seo-raster/digital-outlook.png";
    if (/instagram/i.test(token)) return "/assets/seo-raster/digital-instagram.png";
    if (/facebook/i.test(token)) return "/assets/seo-raster/digital-facebook.png";
    if (/tiktok/i.test(token)) return "/assets/seo-raster/digital-tiktok.png";
    if (/whatsapp/i.test(token)) return "/assets/seo-raster/digital-whatsapp.png";
    if (/youtube/i.test(token)) return "/assets/seo-raster/digital-youtube.png";
    if (/twitch/i.test(token)) return "/assets/seo-raster/digital-twitch.png";
    if (/twitter/i.test(token)) return "/assets/seo-raster/digital-x.png";
    return "/assets/apple-id-icon.jpg";
  }

  // Account recharge / USDT
  if (/account-recharge|账户充值|usdt/i.test(token)) {
    return "/assets/seo-raster/usdt-icon.png";
  }

  return null;
}

/**
 * 4-tier deterministic raster image resolver for Schema.org Product.image & OG metadata:
 *   L1: Original non-SVG raster URL (PNG/JPG/WebP/etc.)
 *   L2: Dedicated 800x800 PNG under /assets/seo-raster/... for any public/assets SVG
 *   L3: Top-level category raster PNG/JPG fallback
 *   L4: Default bilingual OG cover PNG
 *
 * Guarantees output NEVER ends in .svg and NEVER starts with data:image/svg+xml.
 */
export function resolveStructuredDataProductImagePath(
  imageUrl,
  product = null,
  locale = "zh-CN",
  categoryPath = ""
) {
  const defaultOg = locale === "en" ? DEFAULT_OG_IMAGE_EN : DEFAULT_OG_IMAGE_ZH;
  const trimmed = String(imageUrl ?? "").trim();

  // L1: Original non-SVG raster image
  if (trimmed && !isSvgOrDataSvgImageUrl(trimmed) && !/^data:/i.test(trimmed)) {
    return trimmed;
  }

  // L2: Dedicated pre-rasterized 800x800 PNG for local SVG asset
  if (trimmed) {
    const rasterMatch = resolveSeoRasterImageForSvg(trimmed);
    if (rasterMatch && !isSvgOrDataSvgImageUrl(rasterMatch)) {
      return rasterMatch;
    }
  }

  // L3: Category-level raster PNG/JPG fallback
  const categoryFallback = resolveCategoryFallbackRasterImage(product, categoryPath);
  if (categoryFallback && !isSvgOrDataSvgImageUrl(categoryFallback)) {
    return categoryFallback;
  }

  // L4: Bilingual default OG PNG
  return defaultOg;
}
