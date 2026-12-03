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
