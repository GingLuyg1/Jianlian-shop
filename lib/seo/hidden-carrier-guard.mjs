import { toPublicProductSlug } from "../products/public-slug.mjs";

const HIDDEN_CATALOG_CARRIER_SLUGS = new Set([
  "api-otp-gmail-service",
  "api-otp-service",
  "temp-phone-5sim-service",
  "global-sms-verification",
  "account-recharge",
  "balance-recharge",
]);

function normalizeCandidateSlug(slug) {
  let raw = String(slug ?? "").trim();
  if (!raw) return "";
  try {
    raw = decodeURIComponent(raw).trim();
  } catch {
    // Keep original trimmed value if malformed percent-encoding
  }
  return raw.toLowerCase();
}

export function isHiddenCatalogCarrierSlug(slug) {
  const normalized = normalizeCandidateSlug(slug);
  if (!normalized) return false;
  if (HIDDEN_CATALOG_CARRIER_SLUGS.has(normalized) || normalized.startsWith("internal-")) {
    return true;
  }
  const publicNormalized = normalizeCandidateSlug(toPublicProductSlug(normalized));
  if (
    publicNormalized &&
    publicNormalized !== normalized &&
    (HIDDEN_CATALOG_CARRIER_SLUGS.has(publicNormalized) || publicNormalized.startsWith("internal-"))
  ) {
    return true;
  }
  return false;
}

export function isHiddenCatalogCarrierProduct(row) {
  if (!row || typeof row !== "object") return false;
  if (isHiddenCatalogCarrierSlug(row.slug)) return true;
  const meta = row.metadata;
  if (!meta || typeof meta !== "object") return false;
  return Boolean(
    meta.hidden_from_standard_catalog === true ||
      meta.temp_phone_catalog === true ||
      meta.api_otp_catalog === true
  );
}
