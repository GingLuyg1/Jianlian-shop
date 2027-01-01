import type { ProductCategory } from "@/lib/types";

const categories: ProductCategory[] = ["sim-cards", "gift-cards", "digital-accounts", "ai-membership", "sms-code", "account-recharge"];

export function safeProductReturnTo(value: string | null | undefined): string | null {
  if (!value || !/^\/(?:en\/)?products\/[a-z0-9-]+(?:[/?#]|$)/i.test(value) || /[\\\u0000-\u001f]/.test(value)) return null;
  try {
    const url = new URL(value, "https://jianlian.shop");
    return url.origin === "https://jianlian.shop" && /^\/(?:en\/)?products\/[a-z0-9-]+(?:\/|$)/i.test(url.pathname) ? value : null;
  } catch { return null; }
}

export function checkoutHref(idOrSlug: string, source?: string): string {
  if (typeof window !== "undefined" && source) {
    const returnTo = safeProductReturnTo(source);
    if (returnTo) {
      try {
        sessionStorage.setItem("checkout_return_to", returnTo);
      } catch {}
    }
  }
  const query = new URLSearchParams({ p: idOrSlug });
  return `/checkout?${query}`;
}

type Evidence = { id?: string; slug?: string | null; name: string; category?: string; metadata?: Record<string, unknown> | null };

export function resolveRechargeProductFamily(product: Evidence): "chatgpt" | "claude" | "gemini" | "grok" | "muse" | "other" {
  const slugLower = String(product.slug ?? product.id ?? "").toLowerCase();
  const nameLower = String(product.name ?? "").toLowerCase();
  const metadata = product.metadata ?? {};
  const catPathLower = String(metadata.category_path ?? "").trim().toLowerCase();
  const catSlugLower = String(metadata.category_slug ?? metadata.categorySlug ?? "").trim().toLowerCase();
  const supplierLower = String(metadata.supplier ?? metadata.supplier_code ?? "").trim().toLowerCase();

  // Never let auto-delivery account listings (TigerAcc acct-*, price-diff-makeup) or non-AI categories
  // get hijacked into AI manual-recharge templates based on brand keywords in titles.
  if (
    slugLower.startsWith("acct-") ||
    slugLower === "price-diff-makeup" ||
    supplierLower === "tigeracc" ||
    slugLower.startsWith("bitrefill-") ||
    slugLower.startsWith("gift-") ||
    slugLower.includes("gift-card") ||
    /礼品卡|gift\s*card/i.test(nameLower)
  ) {
    return "other";
  }

  if (product.category && product.category !== "ai-membership") return "other";
  if (
    catPathLower &&
    (catPathLower.startsWith("digital-accounts") ||
      catPathLower.startsWith("other-services") ||
      catPathLower.startsWith("gift-cards") ||
      catPathLower.startsWith("sim-cards") ||
      /数字\s*\/?\s*社媒|其他\s*\/?\s*服务|礼品卡|国际通讯卡/.test(catPathLower))
  ) {
    return "other";
  }
  if (
    catSlugLower &&
    ["other-account-tools", "cloud-trial", "windows-office", "other-memberships", "spotify", "capcut", "apple-id", "gmail", "outlook", "telegram", "tiktok", "instagram", "facebook", "x", "threads", "youtube", "steam", "github", "linkedin", "discord", "whatsapp", "reddit", "quora", "pinterest", "snapchat", "twitch", "trustpilot", "bluesky", "overseas-email", "google"].includes(catSlugLower)
  ) {
    return "other";
  }

  const evidence = [metadata.category_path, metadata.category_slug, metadata.subcategory_slug, product.slug, metadata.slug, product.id, product.name];
  for (const value of evidence) {
    if (typeof value !== "string") continue;
    const normalized = value.toLowerCase().replace(/[\s_-]+/g, "");
    if (/chatgpt|aigpt/.test(normalized)) return "chatgpt";
    if (/claude/.test(normalized)) return "claude";
    if (/gemini/.test(normalized)) return "gemini";
    if (/grok/.test(normalized)) return "grok";
    if (/muse/.test(normalized)) return "muse";
  }
  return "other";
}

export function resolveCheckoutCategory(product: Evidence, source?: string | null): ProductCategory {
  const metadata = product.metadata ?? {};
  for (const value of [metadata.category_slug, metadata.category, product.category]) {
    if (categories.includes(value as ProductCategory)) return value as ProductCategory;
  }
  const safeSource = safeProductReturnTo(source);
  const sourceParts = safeSource?.split(/[/?#]/) ?? [];
  const fromRoute = sourceParts[1] === "en" ? sourceParts[3] : sourceParts[2];
  if (categories.includes(fromRoute as ProductCategory)) return fromRoute as ProductCategory;
  if (resolveRechargeProductFamily(product) !== "other") return "ai-membership";
  const slug = (product.slug ?? product.id ?? "").toLowerCase();
  const isTravelEsim =
    String(metadata.bitrefill_delivery_kind ?? "").trim().toLowerCase() === "esim_new" ||
    /(?:^|[\s_-])(?:bitrefill-)?(?:travel-)?e-?sim(?:-|[\s_]|$)/i.test(slug) ||
    (/(?:旅行|旅游|国际|流量|数据|纯流量)\s*e-?sim|e-?sim\s*(?:流量|数据|套餐|旅行|旅游|卡)/i.test(product.name) &&
      !/实体卡|三合一|转\s*e-?sim|支持\s*e-?sim/i.test(product.name));
  if (isTravelEsim) return "sim-cards";
  const isAccountSlugOrName =
    slug.startsWith("dig-") ||
    slug.includes("apple-id") ||
    /apple\s*id|苹果\s*id|成品号|白号|老号/i.test(product.name);
  const isWhiteLabelGiftCardSlug =
    !isAccountSlugOrName &&
    /^(?:gift-|bitrefill-|google-play(?:-|$)|itunes(?:-|$)|app-store(?:-|$)|apple-(?:gift|card|store|us|usa|jp|japan|uk|gb|united-kingdom|ca|canada|au|australia|de|germany|fr|france|kr|korea|hk|hong-kong|tw|taiwan|sg|singapore|tr|turkey|in|india|nl|netherlands|es|spain|it|italy|br|brazil|mx|mexico|pl|poland|ch|switzerland|nz|new-zealand|indonesia|my|malaysia|th|thailand|vn|vietnam)(?:-|$)|xbox(?:-|$)|playstation(?:-|$)|psn(?:-|$)|nintendo(?:-|$)|amazon(?:-|$)|airbnb(?:-|$)|minecraft(?:-|$)|blizzard(?:-|$)|netflix(?:-|$)|steam-|twitch-|openai-(?:gift|card|us|usa|pin)(?:-|$)|roblox(?:-|$)|valorant(?:-|$)|riot-(?:games|points|pin|gift)(?:-|$)|uber(?:-|$)|doordash(?:-|$)|walmart(?:-|$)|shopee(?:-|$)|nordvpn(?:-|$)|nord-vpn(?:-|$)|flightgift(?:-|$)|flight-gift(?:-|$)|discord-(?:nitro|gift|card|us|usa|eu|uk)(?:-|$))/i.test(
      slug
    );
  if (isWhiteLabelGiftCardSlug || /礼品卡|充值卡|gift\s*card/i.test(product.name)) {
    if (!/giffgaff|话费|sim\s*卡/i.test(`${slug} ${product.name}`)) return "gift-cards";
  }
  if (slug.startsWith("sms-")) return "sms-code";
  if (slug.startsWith("sim-") || /giffgaff|电话卡/i.test(product.name)) return "sim-cards";
  return "digital-accounts";
}
