const VALID_ROOT_CATEGORY_PATHS = {
  "sim-cards": "/products/sim-cards",
  esim: "/products/esim",
  "gift-cards": "/products/gift-cards",
  "digital-accounts": "/products/digital-accounts",
  "ai-membership": "/products/ai-membership",
  "account-recharge": "/products/account-recharge",
  "sms-code": "/products/all",
};

function normalizeCategorySlug(value) {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase();
}

function inferCategorySlugFromProduct(product) {
  if (!product || typeof product !== "object") return null;

  const metadata =
    product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata)
      ? product.metadata
      : {};

  for (const candidate of [metadata.category_slug, metadata.categorySlug, metadata.category, product.category]) {
    const normalized = normalizeCategorySlug(candidate);
    if (normalized && Object.prototype.hasOwnProperty.call(VALID_ROOT_CATEGORY_PATHS, normalized)) {
      return normalized;
    }
  }

  const slug = String(product.slug ?? product.id ?? "").trim().toLowerCase();
  const name = String(product.name ?? "").trim();
  const combined = `${slug} ${name}`;

  if (/account-recharge|账户充值|余额充值/i.test(combined)) {
    return "account-recharge";
  }

  const isExplicitGiftCard =
    slug.startsWith("gift-") ||
    slug.startsWith("bitrefill-") ||
    slug.includes("gift-card") ||
    /礼品卡|gift\s*card/i.test(name);

  const normalizedAi = `${metadata.category_path ?? ""} ${metadata.subcategory_slug ?? ""} ${slug} ${name}`
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
  if (!isExplicitGiftCard && /chatgpt|aigpt|claude|gemini|grok|muse/.test(normalizedAi)) {
    return "ai-membership";
  }

  if (slug.startsWith("sms-")) {
    return "sms-code";
  }

  const isTravelEsim =
    String(metadata.bitrefill_delivery_kind ?? "").trim().toLowerCase() === "esim_new" ||
    /(?:^|[\s_-])(?:bitrefill-)?(?:travel-)?e-?sim(?:-|[\s_]|$)/i.test(slug) ||
    (/(?:旅行|旅游|国际|流量|数据|纯流量)\s*e-?sim|e-?sim\s*(?:流量|数据|套餐|旅行|旅游|卡)/i.test(name) &&
      !/实体卡|三合一|转\s*e-?sim|支持\s*e-?sim/i.test(name));
  if (isTravelEsim) {
    return "sim-cards";
  }

  const isTopupOrPinCard =
    slug.startsWith("gift-") ||
    slug.startsWith("bitrefill-") ||
    slug.includes("topup") ||
    slug.includes("-pin-") ||
    slug.endsWith("-pin") ||
    /话费充值|充值卡|pin\s*卡密|礼品卡|sim\s*卡服务/i.test(name);

  const isAccountProduct =
    slug.startsWith("dig-") ||
    slug.includes("apple-id") ||
    /apple\s*id|苹果\s*id|成品号|白号|老号/i.test(name);

  if (isTopupOrPinCard && !isAccountProduct) {
    return "gift-cards";
  }

  const isWhiteLabelGiftCardSlug =
    !isAccountProduct &&
    /^(?:google-play(?:-|$)|itunes(?:-|$)|app-store(?:-|$)|apple-(?:gift|card|store|us|usa|jp|japan|uk|gb|united-kingdom|ca|canada|au|australia|de|germany|fr|france|kr|korea|hk|hong-kong|tw|taiwan|sg|singapore|tr|turkey|in|india|nl|netherlands|es|spain|it|italy|br|brazil|mx|mexico|pl|poland|ch|switzerland|nz|new-zealand|indonesia|my|malaysia|th|thailand|vn|vietnam)(?:-|$)|xbox(?:-|$)|playstation(?:-|$)|psn(?:-|$)|nintendo(?:-|$)|amazon(?:-|$)|airbnb(?:-|$)|minecraft(?:-|$)|blizzard(?:-|$)|netflix(?:-|$)|steam-|twitch-|openai-(?:gift|card|us|usa|pin)(?:-|$)|roblox(?:-|$)|valorant(?:-|$)|riot-(?:games|points|pin|gift)(?:-|$)|uber(?:-|$)|doordash(?:-|$)|walmart(?:-|$)|shopee(?:-|$)|nordvpn(?:-|$)|nord-vpn(?:-|$)|flightgift(?:-|$)|flight-gift(?:-|$)|discord-(?:nitro|gift|card|us|usa|eu|uk)(?:-|$))/i.test(
      slug
    );
  if (isWhiteLabelGiftCardSlug || (!isAccountProduct && /gift\s*card|礼品卡|点卡/i.test(name))) {
    return "gift-cards";
  }

  if (
    slug.startsWith("sim-") ||
    slug.includes("giffgaff-sim") ||
    slug === "giffgaff-sim-blank" ||
    /电话卡|实体\s*sim|保号卡|sim\s*卡/i.test(name)
  ) {
    return "sim-cards";
  }

  if (isAccountProduct || /gmail|outlook|telegram|whatsapp|instagram|tiktok|facebook|youtube|账号/i.test(combined)) {
    return "digital-accounts";
  }

  return null;
}

/**
 * Resolve the smart category listing href for the standalone product detail page's
 * circular close (`×`) button, preserving bilingual `/en` prefix and falling back
 * safely to `/products/all`.
 */
export function resolveProductDetailCloseHref({
  rootCategorySlug = null,
  product = null,
  locale = "zh-CN",
} = {}) {
  const prefix = locale === "en" ? "/en" : "";
  const normalizedRoot = normalizeCategorySlug(rootCategorySlug);
  if (normalizedRoot && Object.prototype.hasOwnProperty.call(VALID_ROOT_CATEGORY_PATHS, normalizedRoot)) {
    return `${prefix}${VALID_ROOT_CATEGORY_PATHS[normalizedRoot]}`;
  }

  const inferred = inferCategorySlugFromProduct(product);
  if (inferred && Object.prototype.hasOwnProperty.call(VALID_ROOT_CATEGORY_PATHS, inferred)) {
    return `${prefix}${VALID_ROOT_CATEGORY_PATHS[inferred]}`;
  }

  return `${prefix}/products/all`;
}
