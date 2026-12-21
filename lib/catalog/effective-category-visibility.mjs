export const RETIRED_CATEGORY_SLUGS = Object.freeze(["sms-code", "sms-codes"]);

export function isRetiredStorefrontCategory(category) {
  const slug = String(category?.slug ?? "").trim().toLowerCase();
  return slug === "sms-code" || slug === "sms-codes";
}

export function isRetiredStorefrontProduct(product) {
  const slug = String(product?.slug ?? "").trim().toLowerCase();
  const metadata = product?.metadata && typeof product.metadata === "object" ? product.metadata : null;
  const metaCategory = String(metadata?.category ?? metadata?.category_slug ?? "").trim().toLowerCase();
  return (
    slug === "sms-code" ||
    slug.startsWith("sms-code-") ||
    metaCategory === "sms-code" ||
    metaCategory === "sms-codes"
  );
}

export function isCategoryIndividuallyEnabled(category) {
  if (isRetiredStorefrontCategory(category)) return false;
  if (typeof category.is_active === "boolean") return category.is_active;
  return category.status !== "inactive";
}

export function buildEffectiveCategoryVisibility(categories) {
  const categoryMap = new Map(categories.map((category) => [category.id, category]));
  const visibility = new Map();
  const visiting = new Set();

  const resolve = (category) => {
    if (visibility.has(category.id)) return visibility.get(category.id);
    if (!isCategoryIndividuallyEnabled(category) || visiting.has(category.id)) {
      visibility.set(category.id, false);
      return false;
    }
    visiting.add(category.id);
    const parent = category.parent_id ? categoryMap.get(category.parent_id) : null;
    const visible = category.parent_id ? Boolean(parent && resolve(parent)) : true;
    visiting.delete(category.id);
    visibility.set(category.id, visible);
    return visible;
  };

  categories.forEach(resolve);
  return visibility;
}

export function filterEffectivelyVisibleCategories(categories) {
  const visibility = buildEffectiveCategoryVisibility(categories);
  return categories.filter((category) => visibility.get(category.id) === true);
}

export function isProductEffectivelyVisible(product, categoryVisibility, visibleProductStatuses = ["active", "sold_out"]) {
  return Boolean(
    product &&
      !isRetiredStorefrontProduct(product) &&
      product.category_id &&
      visibleProductStatuses.includes(String(product.status ?? "")) &&
      categoryVisibility.get(product.category_id) === true
  );
}

/**
 * Filter public products against effective category visibility (fail-closed when
 * categories are empty or a product's category / any ancestor category is inactive).
 */
export function filterEffectivelyVisibleProducts(
  products,
  categories,
  visibleProductStatuses = ["active", "sold_out"]
) {
  if (!Array.isArray(products) || products.length === 0) return [];
  if (!Array.isArray(categories) || categories.length === 0) return [];
  const categoryVisibility = buildEffectiveCategoryVisibility(categories);
  return products.filter((product) =>
    isProductEffectivelyVisible(product, categoryVisibility, visibleProductStatuses)
  );
}
