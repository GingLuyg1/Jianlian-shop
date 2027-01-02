// Pure B2B Open API catalog & order output sanitizer.
// Guarantees zero leakage of upstream supplier names, prefixes, domains, or internal cost metadata.
import {
  DEFAULT_OG_IMAGE_ZH,
  isSvgOrDataSvgImageUrl,
  resolveCategoryFallbackRasterImage,
  resolveSeoRasterImageForSvg,
} from "../seo-product-image.mjs";
import { resolveManualOrderFormSpec, serializeB2bOrderForm } from "./manual-order-form.mjs";

const DEFAULT_SITE_ORIGIN = "https://www.jianlian.shop";

const HIDDEN_B2B_SLUGS = new Set([
  "account-recharge",
  "balance-recharge",
  "temp-phone-5sim-service",
  "api-otp-service",
  "api-otp-gmail-service",
]);

const UPSTREAM_HOST_RE =
  /(?:(?:[a-z0-9-]+\.)*(?:bitrefill\.com|5sim\.net|hanfolk\.xyz|kuajing\.one|5mail\.io|mailsapi\.com|didipifa\.net|xingxuan\.si|xingxuanai\.shop|xiamuid\.com|simcardhome\.com|tigeracc\.com|5ee\.ee|esimaccess\.com|redteamobile\.com|tgxaccount\.com|famesweb\.com|itestfight\.com|wesub\.cc)|fivemail|kuajingzy|didipifa|xingxuan|xiamuid|tigeracc|esimaccess|redtea|tgxaccount|famesweb|daju|hanfolk|5mail|simcardhome|snpay|liuhaoyi)/i;

const UPSTREAM_URL_RE =
  /https?:\/\/(?:[a-z0-9-]+\.)*(?:bitrefill\.com|5sim\.net|hanfolk\.xyz|kuajing\.one|5mail\.io|mailsapi\.com|didipifa\.net|xingxuan\.si|xingxuanai\.shop|xiamuid\.com|simcardhome\.com|tigeracc\.com|5ee\.ee|esimaccess\.com|redteamobile\.com|tgxaccount\.com|famesweb\.com|itestfight\.com|wesub\.cc|fivemail\.[a-z0-9.-]+|kuajingzy\.[a-z0-9.-]+|tigeracc\.[a-z0-9.-]+)\S*/gi;

const UPSTREAM_BARE_DOMAIN_RE =
  /\b(?:[a-z0-9-]+\.)*(?:bitrefill\.com|5sim\.net|hanfolk\.xyz|kuajing\.one|5mail\.io|mailsapi\.com|didipifa\.net|xingxuan\.si|xingxuanai\.shop|xiamuid\.com|simcardhome\.com|tigeracc\.com|5ee\.ee|esimaccess\.com|redteamobile\.com|tgxaccount\.com|famesweb\.com|itestfight\.com|wesub\.cc)(?:\/\S*)?/gi;

const UPSTREAM_WORD_RE =
  /(?<![a-z0-9])(?:bitrefill|fivesim|5sim|fivemail|5mail|hanfolk|kuajingzy|didipifa|xingxuan|xiamuid|tigeracc|esimaccess|redteamobile|redtea|tgxaccount|famesweb|itestfight|wesub|daju|simcardhome|bfr|snpay|liuhaoyi)(?![a-z0-9])|(?<![a-z0-9])(?:sch|fvm|tgr)[-_:]|星选(?:\s*AI)?|下木(?:供应链)?|[滴嘀]{2}批发|老虎网|泰格|红茶(?:移动|eSIM)?|涨粉大师|跨境之源|跨境资源|大橘|SIM\s*卡之家|德云付|六号易/gi;

const UPSTREAM_SLUG_SEGMENT_RE =
  /(?:^|[-_:])(?:bitrefill|5sim|fivesim|fivemail|5mail|hanfolk|daju|kuajingzy|kjz|kj|didipifa|didi|xingxuan|xiamuid|tigeracc|tgr|esimaccess|redtea|tgxaccount|tgx|famesweb|simcardhome|sch|fvm)(?=[-_:]|$)/i;

const UPSTREAM_LINK_LINE_RE =
  /^\s*(?:兑换链接|取码链接|提取链接|查码链接|官方链接|教程链接|redeem\s*url)\s*[:：]\s*https?:\/\/(?:[a-z0-9-]+\.)*(?:bitrefill\.com|5sim\.net|hanfolk\.xyz|kuajing\.one|5mail\.io|mailsapi\.com|didipifa\.net|xingxuan\.si|xingxuanai\.shop|xiamuid\.com|simcardhome\.com|tigeracc\.com|5ee\.ee|esimaccess\.com|redteamobile\.com|tgxaccount\.com|famesweb\.com|itestfight\.com|wesub\.cc|fivemail\.[a-z0-9.-]+|kuajingzy\.[a-z0-9.-]+|tigeracc\.[a-z0-9.-]+)\S*\s*$/i;

export function hasUpstreamSlugPrefix(rawIdentifier) {
  const value = String(rawIdentifier ?? "").trim().toLowerCase();
  if (!value) return false;
  return UPSTREAM_SLUG_SEGMENT_RE.test(value);
}

export function isB2bHiddenCatalogProduct(product) {
  if (
    product?.metadata &&
    typeof product.metadata === "object" &&
    !Array.isArray(product.metadata) &&
    product.metadata.hidden_from_standard_catalog === true
  ) {
    return true;
  }
  const slug = String(product?.slug ?? "").trim().toLowerCase();
  if (!slug) return false;
  if (HIDDEN_B2B_SLUGS.has(slug)) return true;
  if (slug.startsWith("internal-")) return true;
  return false;
}

export function normalizeB2bDeliveryType(raw) {
  const value = String(raw ?? "").trim().toLowerCase();
  if (["automatic", "auto", "auto_delivery", "card", "account", "supplier_delivery", "digital"].includes(value)) {
    return "automatic";
  }
  if (["shipping", "logistics", "physical"].includes(value)) {
    return "shipping";
  }
  return "manual";
}

export function sanitizeB2bSlug(rawSlug) {
  const original = String(rawSlug ?? "").trim();
  if (!original) return "";
  let cleaned = original
    .replace(/^bitrefill-/i, "")
    .replace(/(^|[-_:])bitrefill(?=[-_:]|$)/gi, "$1")
    .replace(/(^|[-_:])(?:5sim|fivesim)(?=[-_:]|$)/gi, "$1global")
    .replace(/(^|[-_:])(?:fivemail|5mail)(?=[-_:]|$)/gi, "$1mail")
    .replace(
      /(^|[-_:])(?:daju|kuajingzy|kjz|kj|didipifa|didi|xingxuan|xiamuid|tigeracc|tgr|esimaccess|redtea|tgxaccount|tgx|famesweb|hanfolk|simcardhome|sch|fvm)(?=[-_:]|$)/gi,
      "$1"
    )
    .replace(/[:_]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!cleaned) cleaned = "item";
  return cleaned;
}

export function sanitizeB2bSkuCode(rawCode) {
  const original = String(rawCode ?? "").trim();
  if (!original) return null;
  const cleaned = original
    .replace(/^BFR[-_:]/i, "JL-GC-")
    .replace(
      /^(?:KJZ|KJ|DAJU|DDPF|DIDI|XX|XM|TIGERACC|TIGER|TGR|ESIMACCESS|REDTEA|TGX|FM|FVM|F5S|HF|SCH|SIMCARDHOME|FIVEMAIL|5MAIL)[-_:]*/i,
      (m) => (/[-_:]$/.test(m) ? "JL-" : m)
    )
    .replace(UPSTREAM_BARE_DOMAIN_RE, "JL")
    .replace(UPSTREAM_WORD_RE, "JL")
    .replace(/[-_:]*:[-_:]*/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-_:]+|[-_:]+$/g, "");
  return cleaned || null;
}

export function sanitizeB2bText(rawText) {
  if (typeof rawText !== "string") return null;
  const cleaned = rawText
    .replace(UPSTREAM_URL_RE, "")
    .replace(UPSTREAM_BARE_DOMAIN_RE, "")
    .replace(UPSTREAM_WORD_RE, "")
    .replace(/(^|\s)_+(?=\S)/g, "$1")
    .replace(/(?<=\S)_+(?=\s|$)/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned || null;
}

export function sanitizeB2bDeliveryContent(rawContent) {
  if (typeof rawContent !== "string") return null;
  const rawLines = rawContent.split(/\r?\n/);
  const cleanedLines = [];

  for (const rawLine of rawLines) {
    if (UPSTREAM_LINK_LINE_RE.test(rawLine)) {
      continue;
    }
    const cleaned = rawLine
      .replace(UPSTREAM_URL_RE, "")
      .replace(UPSTREAM_BARE_DOMAIN_RE, "")
      .replace(UPSTREAM_WORD_RE, "")
      .replace(/(^|\s)_+(?=\S)/g, "$1")
      .replace(/(?<=\S)_+(?=\s|$)/g, "")
      .trimEnd();

    if (cleaned.trim().length === 0) {
      if (cleanedLines.length > 0 && cleanedLines[cleanedLines.length - 1] !== "") {
        cleanedLines.push("");
      }
      continue;
    }
    cleanedLines.push(cleaned);
  }

  while (cleanedLines.length > 0 && cleanedLines[cleanedLines.length - 1] === "") {
    cleanedLines.pop();
  }
  return cleanedLines.length > 0 ? cleanedLines.join("\n") : null;
}

function toAbsoluteOriginUrl(rawPath, siteOrigin) {
  const origin = String(siteOrigin || DEFAULT_SITE_ORIGIN).replace(/\/+$/, "");
  const normalizedPath = String(rawPath || "").startsWith("/") ? String(rawPath) : `/${String(rawPath || "")}`;
  return `${origin}${normalizedPath}`;
}

function resolveB2bFallbackPngUrl(siteOrigin, fallbackContext) {
  if (!fallbackContext) return null;
  const candidate = resolveCategoryFallbackRasterImage(
    fallbackContext,
    fallbackContext.categoryPath ?? ""
  );
  if (candidate && !isSvgOrDataSvgImageUrl(candidate)) {
    return toAbsoluteOriginUrl(candidate, siteOrigin);
  }
  return toAbsoluteOriginUrl(DEFAULT_OG_IMAGE_ZH, siteOrigin);
}

export function sanitizeB2bImageUrl(rawUrl, siteOrigin = DEFAULT_SITE_ORIGIN, fallbackContext = null) {
  const raw = String(rawUrl ?? "").trim();
  if (!raw) return resolveB2bFallbackPngUrl(siteOrigin, fallbackContext);
  // Reject protocol-relative URLs (e.g. //cdn.upstream.example/img.png)
  if (raw.startsWith("//")) return resolveB2bFallbackPngUrl(siteOrigin, fallbackContext);
  if (UPSTREAM_HOST_RE.test(raw)) return resolveB2bFallbackPngUrl(siteOrigin, fallbackContext);

  let normalized = null;
  if (raw.startsWith("/")) {
    normalized = toAbsoluteOriginUrl(raw, siteOrigin);
  } else if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      if (UPSTREAM_HOST_RE.test(parsed.hostname)) {
        return resolveB2bFallbackPngUrl(siteOrigin, fallbackContext);
      }
      normalized = raw;
    } catch {
      return resolveB2bFallbackPngUrl(siteOrigin, fallbackContext);
    }
  } else {
    return resolveB2bFallbackPngUrl(siteOrigin, fallbackContext);
  }

  // Always rasterize SVG / data:image/svg+xml covers to deterministic PNGs for downstream faka platforms.
  if (isSvgOrDataSvgImageUrl(normalized)) {
    const mappedPng = resolveSeoRasterImageForSvg(normalized);
    if (mappedPng && !isSvgOrDataSvgImageUrl(mappedPng)) {
      return toAbsoluteOriginUrl(mappedPng, siteOrigin);
    }
    return resolveB2bFallbackPngUrl(siteOrigin, fallbackContext);
  }

  return normalized;
}

function toMoneyNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : null;
}

function toSafeStock(value) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.trunc(n);
}

export function serializeB2bSku(row) {
  const status = String(row.status ?? "active");
  const isActive = status.toLowerCase() === "active";
  return {
    id: String(row.id ?? ""),
    sku_code: sanitizeB2bSkuCode(row.sku_code),
    sku_title: sanitizeB2bText(String(row.sku_title ?? "")) ?? "标准规格",
    price: toMoneyNumber(row.price) ?? 0,
    stock: isActive ? toSafeStock(row.stock) : 0,
    status,
    sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0,
  };
}

export function serializeB2bProduct(row, options = {}) {
  const siteOrigin = options.siteOrigin || DEFAULT_SITE_ORIGIN;
  const hasProvidedSkus = Array.isArray(options.skus);
  const serializedSkus = hasProvidedSkus ? options.skus.map(serializeB2bSku) : undefined;
  const hasSkus = Boolean(row.has_skus) || (Array.isArray(serializedSkus) && serializedSkus.length > 0);
  const deliveryType = normalizeB2bDeliveryType(row.delivery_type);
  const status = String(row.status ?? "active");
  const isProductActive = status.toLowerCase() === "active";

  let effectiveStock = 0;
  if (isProductActive) {
    if (hasProvidedSkus && hasSkus) {
      // Strictly aggregate active SKU stock; never fall back to parent row.stock even when skus is [].
      effectiveStock = serializedSkus.reduce(
        (sum, s) => sum + (s.status.toLowerCase() === "active" ? s.stock : 0),
        0
      );
    } else {
      effectiveStock = toSafeStock(row.stock);
    }
  }

  let effectivePrice = toMoneyNumber(row.price) ?? 0;
  if (options.aggregatePriceFromActiveSkus && Array.isArray(serializedSkus) && serializedSkus.length > 0) {
    const activePrices = serializedSkus
      .filter((s) => s.status.toLowerCase() === "active" && Number.isFinite(s.price) && s.price > 0)
      .map((s) => s.price);
    if (activePrices.length > 0) {
      effectivePrice = Math.min(...activePrices);
    }
  }

  const base = {
    id: String(row.id ?? ""),
    name: sanitizeB2bText(String(row.name ?? "")) ?? "标准商品",
    slug: sanitizeB2bSlug(row.slug),
    price: effectivePrice,
    original_price: toMoneyNumber(row.original_price),
    currency: "CNY",
    stock: effectiveStock,
    status,
    delivery_type: deliveryType,
    has_skus: hasSkus,
    image_url: sanitizeB2bImageUrl(row.image_url, siteOrigin, {
      name: row.name,
      slug: row.slug,
      categoryPath: options.categoryPath ?? "",
    }),
    description: sanitizeB2bText(row.description),
    order_form:
      deliveryType === "automatic"
        ? null
        : serializeB2bOrderForm(resolveManualOrderFormSpec(row)),
  };

  const includeSkus = options.includeSkus ?? hasProvidedSkus;
  if (includeSkus && serializedSkus !== undefined) {
    return { ...base, skus: serializedSkus };
  }
  return base;
}

export function matchesB2bProductIdentifier(row, rawIdentifier) {
  const id = String(rawIdentifier ?? "").trim();
  if (!id) return false;
  if (String(row?.id ?? "").toLowerCase() === id.toLowerCase()) return true;
  // Block probing upstream prefixes (e.g. bitrefill-*, daju-*)
  if (hasUpstreamSlugPrefix(id)) return false;
  if (sanitizeB2bSlug(row?.slug).toLowerCase() === id.toLowerCase()) return true;
  if (!hasUpstreamSlugPrefix(row?.slug) && String(row?.slug ?? "").toLowerCase() === id.toLowerCase()) {
    return true;
  }
  return false;
}

export function sanitizeB2bLogistics(shippingAddress) {
  if (!shippingAddress || typeof shippingAddress !== "object" || Array.isArray(shippingAddress)) {
    return null;
  }
  const carrier =
    typeof shippingAddress.carrier === "string" ? sanitizeB2bText(shippingAddress.carrier) ?? "" : "";
  const trackingNo =
    typeof shippingAddress.tracking_no === "string" ? shippingAddress.tracking_no.trim() : "";
  const shippedAt =
    typeof shippingAddress.shipped_at === "string" ? shippingAddress.shipped_at.trim() : null;
  const shippingNote =
    typeof shippingAddress.shipping_note === "string" ? sanitizeB2bText(shippingAddress.shipping_note) : null;

  if (!carrier && !trackingNo && !shippedAt) return null;
  return {
    carrier: carrier || null,
    tracking_no: trackingNo || null,
    shipped_at: shippedAt || null,
    shipping_note: shippingNote,
  };
}
