// Unified brand icon & country-prefix presentation rules for storefront international SIM cards.
// Pure, read-only display helpers: never mutates database order/product authority records.

export type SimBrandTarget = {
  id?: string | null;
  slug?: string | null;
  name?: string | null;
  imageUrl?: string | null;
  image?: string | null;
  image_url?: string | null;
  category?: string | null;
  categoryLabel?: string | null;
  categoryPath?: string | null;
  category_path?: string | null;
  categorySlug?: string | null;
  metadata?: Record<string, unknown> | null;
};

const LOCAL_CARRIER_FILES = new Set([
  "1mobile.webp",
  "3hk.webp",
  "airtel.webp",
  "amaysim.svg",
  "att.svg",
  "boom-mobile.webp",
  "canada-sim.webp",
  "celcomdigi.webp",
  "chatr.webp",
  "china-mobile.webp",
  "china-telecom.webp",
  "china-unicom.webp",
  "claro.webp",
  "cmlink.webp",
  "cmhk.webp",
  "comviq.webp",
  "csl.webp",
  "ctexcel.webp",
  "ctm.webp",
  "dazhong.webp",
  "duck-sim.webp",
  "ee.svg",
  "emobile-it.webp",
  "entel.webp",
  "feiyue.webp",
  "fm-station.webp",
  "global-sim.webp",
  "globe.webp",
  "kaktus.webp",
  "kena-mobile.webp",
  "lebara.svg",
  "lebara.webp",
  "llamaya.webp",
  "luckysim.webp",
  "lycamobile.svg",
  "lycamobile.webp",
  "masmovil.webp",
  "mint-mobile.webp",
  "nck.webp",
  "o2.svg",
  "optima.webp",
  "ortel-mobile.webp",
  "philippines-sim.webp",
  "quetal-movil.webp",
  "red-pocket.svg",
  "red-pocket.webp",
  "simple-mobile.svg",
  "singapore-sim.webp",
  "smart-ph.webp",
  "smartone.webp",
  "t-mobile-white.webp",
  "telcel.webp",
  "telekom.svg",
  "telkomsel.webp",
  "tesco-mobile.webp",
  "three.svg",
  "tiscali.webp",
  "tm-ph.webp",
  "top-connect.webp",
  "topsim.webp",
  "truemove-h.webp",
  "ultra-mobile-orange.webp",
  "usa-red-white.webp",
  "usa-sim.webp",
  "valuegb.webp",
  "variatel.webp",
  "verizon.svg",
  "verizon.webp",
  "vietnamobile.webp",
  "vodacom.webp",
  "windtre.webp",
  "zhonggangtong.webp",
  "zm-mobile.webp",
]);

const LOCAL_PRODUCT_FILES = new Set([
  "061dcbd2-e31f-4b7b-9cc0-a98a99a4eeee.png",
  "113db24d-9382-4c13-b15d-eee1effda797.jpg",
  "358129b4-9dd6-4f52-b6d6-6b858010ec1e.jpg",
  "3663b7a6-6b8b-49db-9f87-2a7372a25be6.png",
  "6de9137e-5e79-4f3a-a601-29d7efd8631e.jpg",
  "79b6e1e5-e3f5-4a96-87aa-362dadcb41ff.jpg",
  "b344b160-3920-4f71-80d1-97743e790764.jpg",
  "b924edb1-48f3-4c5a-9c37-11ed43108ed3.png",
  "bd6ecafb-355a-4c9a-9c08-127d1efec902.png",
  "c824507e-0e24-4a39-bc64-defbc4b69bee.png",
  "f0076e29-8000-4cc8-b00c-82487c57813f.png",
]);

const BRAND_LOGO_FALLBACK_RE = /\/assets\/jianlian-brand-logo/i;
const SUPABASE_CARRIER_URL_RE = /\/storage\/v1\/object\/public\/public-assets\/carriers\/([a-z0-9._-]+)$/i;
const SUPABASE_PRODUCT_URL_RE = /\/storage\/v1\/object\/public\/product-images\/products\/[^/]+\/[^/]+\/[^/]+\/([a-z0-9._-]+)$/i;

export function normalizeCarrierStorageUrl(url: string): string {
  const carrierMatch = url.match(SUPABASE_CARRIER_URL_RE);
  if (carrierMatch && LOCAL_CARRIER_FILES.has(carrierMatch[1].toLowerCase())) {
    return `/assets/carriers/${carrierMatch[1].toLowerCase()}`;
  }
  const prodMatch = url.match(SUPABASE_PRODUCT_URL_RE);
  if (prodMatch && LOCAL_PRODUCT_FILES.has(prodMatch[1].toLowerCase())) {
    return `/assets/products/${prodMatch[1].toLowerCase()}`;
  }
  return url;
}

function isSimCardProduct(target: SimBrandTarget): boolean {
  if (target.category === "sim-cards") return true;
  const pathText = `${target.categoryLabel ?? ""} ${target.categoryPath ?? ""} ${target.category_path ?? ""} ${target.categorySlug ?? ""}`.toLowerCase();
  const slug = String(target.slug ?? target.metadata?.slug ?? target.id ?? "").toLowerCase();
  if (/国际\s*sim|sim-cards?|电话卡|流量卡/.test(pathText)) return true;
  if (/^(?:sch-)?\d+-(e?sim)$/.test(slug) || slug.startsWith("sim-") || slug.startsWith("giffgaff-")) return true;
  return false;
}

/**
 * Matches a SIM card product (by name & slug) to its official carrier / brand icon.
 * Returns null if the product is not a SIM card or has no carrier match.
 */
export function resolveSimCarrierBrandIcon(target: SimBrandTarget): string | null {
  if (!isSimCardProduct(target)) return null;

  const rawName = String(target.name ?? "");
  const name = rawName.toLowerCase();
  const slug = String(target.slug ?? target.metadata?.slug ?? target.id ?? "").toLowerCase();
  const token = `${name} ${slug}`;

  // UK & US & Core International Carriers
  if (token.includes("giffgaff")) return "/assets/giffgaff-icon.svg";
  if (token.includes("ultra") && (rawName.includes("橙卡") || slug.includes("129") || slug.includes("202"))) {
    return "/assets/carriers/ultra-mobile-orange.webp";
  }
  if (token.includes("ultra mobile") || token.includes("ultra-mobile")) return "/assets/ultra-mobile-icon.svg";
  if (token.includes("cmlink")) return "/assets/carriers/cmlink.webp";
  if (token.includes("tesco")) return "/assets/carriers/tesco-mobile.webp";
  if (token.includes("ctexcel")) return "/assets/carriers/ctexcel.webp";
  if (token.includes("lebara")) return "/assets/carriers/lebara.webp";
  if (token.includes("lyca")) return "/assets/carriers/lycamobile.webp";
  if (token.includes("vodacom")) return "/assets/carriers/vodacom.webp";
  if (token.includes("vodafone")) return "/assets/products/113db24d-9382-4c13-b15d-eee1effda797.jpg";
  if (token.includes("orange")) return "/assets/products/79b6e1e5-e3f5-4a96-87aa-362dadcb41ff.jpg";
  if (token.includes("movistar")) return "/assets/products/6de9137e-5e79-4f3a-a601-29d7efd8631e.jpg";
  if (token.includes("rakuten")) return "/assets/products/f0076e29-8000-4cc8-b00c-82487c57813f.png";
  if (token.includes("one nz") || token.includes("one-nz") || token.includes("onenz")) return "/assets/one-nz-card.png";
  if (token.includes("enc mobile") || token.includes("enc-mobile")) return "/assets/products/bd6ecafb-355a-4c9a-9c08-127d1efec902.png";
  if (token.includes("air mobile") || token.includes("air-mobile")) return "/assets/products/358129b4-9dd6-4f52-b6d6-6b858010ec1e.jpg";
  if (rawName.includes("白T") || rawName.includes("白t") || slug === "sch-181-sim" || slug === "181-sim") return "/assets/carriers/t-mobile-white.webp";
  if (token.includes("t-mobile") || token.includes("tmobile")) return "/assets/products/3663b7a6-6b8b-49db-9f87-2a7372a25be6.png";
  if (token.includes("verizon")) return "/assets/carriers/verizon.webp";
  if (token.includes("telekom")) return "/assets/carriers/telekom.svg";
  if (/(?:^|[\s_-])o2(?:$|[\s_-])/.test(token)) return "/assets/carriers/o2.svg";
  if (token.includes("amaysim")) return "/assets/carriers/amaysim.svg";
  if (token.includes("at&t") || token.includes("atandt")) return "/assets/carriers/att.svg";
  if (token.includes("simple mobile") || token.includes("simple-mobile")) return "/assets/carriers/simple-mobile.svg";
  if (token.includes("redpocket") || token.includes("red pocket") || token.includes("red-pocket") || rawName.includes("红包卡")) {
    return "/assets/carriers/red-pocket.webp";
  }
  if (token.includes("mint mobile") || token.includes("mint-mobile")) return "/assets/carriers/mint-mobile.webp";
  if (token.includes("boom mobile") || token.includes("boom-mobile")) return "/assets/carriers/boom-mobile.webp";
  if (token.includes("quetal")) return "/assets/carriers/quetal-movil.webp";
  if (token.includes("z&m")) return "/assets/carriers/zm-mobile.webp";
  if (token.includes("top-x") || token.includes("topsim")) return "/assets/carriers/topsim.webp";
  if (/\bnck\b/.test(token)) return "/assets/carriers/nck.webp";
  if (rawName.includes("红白")) return "/assets/carriers/usa-red-white.webp";
  if (rawName.includes("原生住宅IP") || rawName.includes("原生住宅ip")) return "/assets/carriers/usa-sim.webp";

  // Hong Kong & Macau Carriers
  if (token.includes("3hk") || rawName.includes("香港和记") || rawName.includes("和记")) return "/assets/carriers/3hk.webp";
  if (/\bcsl\b/.test(token)) return "/assets/carriers/csl.webp";
  if (token.includes("smartone") || rawName.includes("数码通")) return "/assets/carriers/smartone.webp";
  if (token.includes("valuegb")) return "/assets/carriers/valuegb.webp";
  if (token.includes("lucky2")) return "/assets/products/c824507e-0e24-4a39-bc64-defbc4b69bee.png";
  if (token.includes("luckysim") || token.includes("lucky sim")) return "/assets/carriers/luckysim.webp";
  if (rawName.includes("鸭聊佳")) return "/assets/carriers/duck-sim.webp";
  if (rawName.includes("大众电讯")) return "/assets/carriers/dazhong.webp";
  if (token.includes("fm station") || rawName.includes("全港通")) return "/assets/carriers/fm-station.webp";
  if (rawName.includes("中港通")) return "/assets/carriers/zhonggangtong.webp";
  if (rawName.includes("飞越动力")) return "/assets/carriers/feiyue.webp";
  if (token.includes("ctm")) return "/assets/carriers/ctm.webp";
  if (rawName.includes("中国移动香港") || token.includes("cmhk") || token.includes("mysim")) return "/assets/carriers/cmhk.webp";
  if (rawName.includes("中国电信") || rawName.includes("澳门电信") || rawName.includes("吱鹿电信")) return "/assets/carriers/china-telecom.webp";
  if (rawName.includes("中国联通") || rawName.includes("吱鹿联通")) return "/assets/carriers/china-unicom.webp";
  if (rawName.includes("吱鹿移动") || rawName.includes("中国移动")) return "/assets/carriers/china-mobile.webp";
  if (token.includes("haha")) return "/assets/products/b924edb1-48f3-4c5a-9c37-11ed43108ed3.png";

  // Spain / Europe Carriers
  if (token.includes("llamaya")) return "/assets/carriers/llamaya.webp";
  if (token.includes("másmóvil") || token.includes("masmovil")) return "/assets/carriers/masmovil.webp";
  if (token.includes("variatel")) return "/assets/carriers/variatel.webp";
  if (token.includes("ortel")) return "/assets/carriers/ortel-mobile.webp";
  if (token.includes("1mobile")) return "/assets/carriers/1mobile.webp";
  if (token.includes("tiscali")) return "/assets/carriers/tiscali.webp";
  if (rawName.includes("E·MOBILE") || token.includes("e-mobile") || slug === "sch-121-sim" || slug === "121-sim") return "/assets/carriers/emobile-it.webp";
  if (token.includes("kena")) return "/assets/carriers/kena-mobile.webp";
  if (token.includes("windtre") || token.includes("wind tre")) return "/assets/carriers/windtre.webp";
  if (token.includes("optima")) return "/assets/carriers/optima.webp";
  if (token.includes("kaktus")) return "/assets/carriers/kaktus.webp";
  if (token.includes("comviq")) return "/assets/carriers/comviq.webp";
  if (token.includes("top connect") || token.includes("top-connect")) return "/assets/carriers/top-connect.webp";

  // Southeast Asia & South Asia Carriers
  if (token.includes("celcomdigi") || /\bdigi\b/.test(token)) return "/assets/carriers/celcomdigi.webp";
  if (token.includes("globe")) return "/assets/carriers/globe.webp";
  if (/\bsmart\b/.test(token)) return "/assets/carriers/smart-ph.webp";
  if (/\btm\b/.test(token) && (rawName.includes("菲律宾") || String(target.categoryLabel ?? target.category_path ?? "").includes("菲律宾") || slug === "sch-113-sim" || slug === "113-sim")) {
    return "/assets/carriers/tm-ph.webp";
  }
  if (token.includes("truemove") || token.includes("true move")) return "/assets/carriers/truemove-h.webp";
  if (token.includes("vietnamobile")) return "/assets/carriers/vietnamobile.webp";
  if (token.includes("telkomsel")) return "/assets/carriers/telkomsel.webp";
  if (token.includes("airtel")) return "/assets/carriers/airtel.webp";

  // Americas Carriers
  if (token.includes("chatr")) return "/assets/carriers/chatr.webp";
  if (token.includes("telcel")) return "/assets/carriers/telcel.webp";
  if (token.includes("claro")) return "/assets/carriers/claro.webp";
  if (token.includes("entel")) return "/assets/carriers/entel.webp";

  // Generic Regional SIM Cards (no single branded operator)
  if (rawName.includes("全球多国") || slug === "sch-89-sim" || slug === "sch-89-esim" || slug === "89-sim" || slug === "89-esim") {
    return "/assets/carriers/global-sim.webp";
  }
  if (rawName.includes("新加坡") || String(target.categoryLabel ?? target.category_path ?? "").includes("新加坡")) {
    return "/assets/carriers/singapore-sim.webp";
  }
  if (rawName.includes("加拿大") || String(target.categoryLabel ?? target.category_path ?? "").includes("加拿大")) {
    return "/assets/carriers/canada-sim.webp";
  }
  if (rawName.includes("菲律宾") || String(target.categoryLabel ?? target.category_path ?? "").includes("菲律宾")) {
    return "/assets/carriers/philippines-sim.webp";
  }

  return null;
}

/**
 * Resolves the best product image src:
 * - Preserves explicit custom non-fallback image URLs (normalizing known carrier Storage URLs to local WebP);
 * - Automatically supplies the official carrier/brand icon for international SIM cards missing an image.
 */
export function resolveProductBrandImageUrl(
  rawUrl: string | null | undefined,
  target?: SimBrandTarget | null
): string | null {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (trimmed && !BRAND_LOGO_FALLBACK_RE.test(trimmed)) {
    return normalizeCarrierStorageUrl(trimmed);
  }
  if (target) {
    const carrierIcon = resolveSimCarrierBrandIcon(target);
    if (carrierIcon) return carrierIcon;
  }
  return trimmed || null;
}

// Country/region aliases for international SIM card categories.
const SIM_COUNTRY_ALIASES: Array<{ match: RegExp; prefixes: string[] }> = [
  { match: /英国|\buk\b/i, prefixes: ["英国"] },
  { match: /美国|\bus\b|\busa\b/i, prefixes: ["美国"] },
  { match: /中国香港|香港|sim-hk|\bhk\b/i, prefixes: ["中国香港", "香港"] },
  { match: /中国澳门|澳门|sim-cards-mo|\bmo\b/i, prefixes: ["中国澳门", "澳门"] },
  { match: /新西兰|sim-nz|\bnz\b/i, prefixes: ["新西兰"] },
  { match: /西班牙|sim-es|\bes\b/i, prefixes: ["西班牙"] },
  { match: /日本|\bjp\b/i, prefixes: ["日本"] },
  { match: /新加坡|sim-cards-sg/i, prefixes: ["新加坡"] },
  { match: /马来西亚|sim-cards-my/i, prefixes: ["马来西亚", "大马"] },
  { match: /菲律宾|sim-cards-ph/i, prefixes: ["菲律宾"] },
  { match: /泰国|sim-cards-th/i, prefixes: ["泰国"] },
  { match: /印度尼西亚|印尼|sim-cards-id/i, prefixes: ["印度尼西亚", "印尼"] },
  { match: /越南|sim-cards-vn/i, prefixes: ["越南"] },
  { match: /印度(?!尼西亚)|sim-cards-in/i, prefixes: ["印度"] },
  { match: /德国|sim-cards-de/i, prefixes: ["德国"] },
  { match: /法国|sim-cards-fr/i, prefixes: ["法国"] },
  { match: /意大利|sim-cards-it/i, prefixes: ["意大利"] },
  { match: /荷兰|sim-cards-nl/i, prefixes: ["荷兰"] },
  { match: /波兰|sim-cards-pl/i, prefixes: ["波兰"] },
  { match: /捷克|sim-cards-cz/i, prefixes: ["捷克"] },
  { match: /瑞典|sim-cards-se/i, prefixes: ["瑞典"] },
  { match: /葡萄牙|sim-cards-pt/i, prefixes: ["葡萄牙"] },
  { match: /爱沙尼亚|sim-cards-ee/i, prefixes: ["爱沙尼亚"] },
  { match: /加拿大|sim-cards-ca/i, prefixes: ["加拿大"] },
  { match: /墨西哥|sim-cards-mx/i, prefixes: ["墨西哥"] },
  { match: /澳大利亚|澳洲|sim-cards-au/i, prefixes: ["澳大利亚", "澳洲"] },
  { match: /阿根廷|sim-cards-ar/i, prefixes: ["阿根廷"] },
  { match: /智利|sim-cards-cl/i, prefixes: ["智利"] },
  { match: /摩洛哥|sim-cards-ma/i, prefixes: ["摩洛哥"] },
  { match: /南非|sim-cards-za/i, prefixes: ["南非"] },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function resolveSimCountryPrefixes(target: SimBrandTarget): string[] | null {
  const categoryText = `${target.categoryLabel ?? ""} ${target.categoryPath ?? ""} ${target.category_path ?? ""} ${target.categorySlug ?? ""}`.trim();
  const slug = String(target.slug ?? target.metadata?.slug ?? target.id ?? "").toLowerCase();
  const rawName = String(target.name ?? "");

  // Never strip country names from "SIM 卡服务" top-up PIN cards (mixed UK/US/DE/AU/NL/IT carriers under one tab)
  if (
    /sim\s*卡服务|\bbalance\b|话费充值|pin\s*卡密|-pin-(united-kingdom|uk|gb|usa|us|germany|de|australia|au|netherlands|nl|italy|it)(?:$|[^a-z])/i.test(`${categoryText} ${rawName} ${slug}`) ||
    slug.startsWith("bitrefill-")
  ) {
    return null;
  }

  // Only apply to international SIM card country categories
  if (!isSimCardProduct(target)) return null;

  // Match against the leaf segment of categoryPath first to avoid false matches
  const segments = categoryText
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);
  const leaf = segments[segments.length - 1] ?? categoryText;

  for (const entry of SIM_COUNTRY_ALIASES) {
    if (entry.match.test(leaf) || entry.match.test(String(target.categorySlug ?? ""))) {
      return entry.prefixes;
    }
  }
  return null;
}

/**
 * Strips redundant country prefixes from international SIM card display names when the
 * country is already shown by the left country sidebar or the category badge in All Products.
 * Preserves standalone services ("香港地址代收"), carrier brand names ("澳门电信"),
 * and meaningful selling points ("带香港号", "内地香港").
 */
export function normalizeStorefrontTitleTypography(rawName: string): string {
  return rawName
    .replace(/\bChatGpt\b/gi, "ChatGPT")
    .replace(/\$\s+(\d)/g, "$$$1")
    .replace(/\s*\|\s*/g, " | ")
    .replace(/首充送\s*5\s*镑/g, "赠5英镑")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function formatStorefrontProductName(
  rawName: string | null | undefined,
  target?: SimBrandTarget | null
): string {
  const original = normalizeStorefrontTitleTypography(String(rawName ?? "").trim());
  if (!original || !target) return original;

  // Preserve service names where the region is essential to the service itself
  if (/地址代收/.test(original)) return original;

  const prefixes = resolveSimCountryPrefixes({ ...target, name: original });
  if (!prefixes || prefixes.length === 0) return original;

  let formatted = original;

  for (const country of prefixes) {
    const escaped = escapeRegExp(country);

    // 1. Strip leading country prefix unless it forms an inseparable brand name like "澳门电信"
    const leadingRe = new RegExp(`^${escaped}(?:\\s+|(?![电移联]))`);
    if (leadingRe.test(formatted)) {
      // Do not strip "澳门电信" (brand name); "澳门 CTM ..." or "意大利 OPTIMA ..." strips cleanly.
      const candidate = formatted.replace(leadingRe, "").trim();
      if (candidate.length >= 2) {
        formatted = candidate;
      }
    }

    // 2. Strip trailing region attached to carrier name like "中国电信香港 ..." / "中国移动香港 ..."
    const carrierRegionRe = new RegExp(`^(中国电信|中国移动|中国联通)${escaped}\\s+`);
    if (carrierRegionRe.test(formatted)) {
      formatted = formatted.replace(carrierRegionRe, "$1 ");
    }

    // 3. Strip redundant country word directly after a brand name + space
    //    e.g. "Lebara 西班牙预付卡" -> "Lebara 预付卡"
    //    e.g. "CMLink 英国一次性流量卡" -> "CMLink 一次性流量卡"
    //    e.g. "ValueGB 香港365天数据年卡" -> "ValueGB 365天数据年卡"
    //    Avoids touching "带香港号" or "内地香港数据卡" because those do not have a leading space before the country word.
    const midPrefixRe = new RegExp(`(\\s)${escaped}(?!号|地址|本地号)`);
    if (midPrefixRe.test(formatted)) {
      formatted = formatted.replace(midPrefixRe, "$1");
    }
  }

  // Normalize repeated whitespace
  formatted = formatted.replace(/\s{2,}/g, " ").trim();
  return formatted || original;
}

const FALLBACK_PRODUCT_DESCRIPTIONS: ReadonlyArray<{
  match: (target: { slug?: string | null; name?: string | null; id?: string | null }) => boolean;
  description: string;
}> = [
  {
    match: (target) => {
      const slug = String(target.slug ?? target.id ?? "").trim().toLowerCase();
      const name = String(target.name ?? "").trim().toLowerCase();
      return slug === "sim-lucky2" || (name.includes("lucky2") && name.includes("包邮"));
    },
    description: "香港 CSL 原生实体 SIM 卡，0 月租，国内免费收短信，自带 2~3 年超长保号有效期，三合一免剪卡包邮寄出",
  },
];

export function resolveProductCardDescription(product: {
  id?: string | null;
  slug?: string | null;
  name?: string | null;
  description?: string | null;
  short_description?: string | null;
  metadata?: Record<string, unknown> | null;
}): string {
  const existing = String(product.description ?? product.short_description ?? "").trim();
  if (existing) return existing;
  const slug =
    (typeof product.slug === "string" && product.slug.trim()) ||
    (typeof product.metadata?.slug === "string" && product.metadata.slug.trim()) ||
    product.id ||
    "";
  const found = FALLBACK_PRODUCT_DESCRIPTIONS.find((entry) =>
    entry.match({ slug, name: product.name, id: product.id })
  );
  return found?.description ?? "";
}
