function numberOrZero(value) {
  const next = Number(value);
  return Number.isFinite(next) ? next : 0;
}

function isPreorderSku(sku, product) {
  const deliveryType = String(sku?.delivery_type ?? product?.delivery_type ?? "").trim().toLowerCase();
  if (deliveryType === "preorder" || deliveryType === "preorder_address" || deliveryType === "preorder_email") {
    return true;
  }
  const skuMeta = sku?.metadata && typeof sku.metadata === "object" ? sku.metadata : null;
  const prodMeta = product?.metadata && typeof product.metadata === "object" ? product.metadata : null;
  const mode = String(skuMeta?.delivery_mode ?? skuMeta?.fulfillment_mode ?? prodMeta?.delivery_mode ?? prodMeta?.fulfillment_mode ?? "").trim().toLowerCase();
  return (
    mode === "preorder" ||
    mode === "preorder_address" ||
    mode === "preorder_email" ||
    skuMeta?.preorder === true ||
    skuMeta?.is_preorder === true ||
    prodMeta?.preorder === true ||
    prodMeta?.is_preorder === true
  );
}

export function derivePublicCatalogSkuSummary(product, skuOptions) {
  const visibleSkus = (Array.isArray(skuOptions) ? skuOptions : [])
    .filter((sku) => sku?.status === "active" || sku?.status === "sold_out");
  const productHasSkus = product?.has_skus === true || visibleSkus.length > 0;
  const inStockActiveSkus = visibleSkus.filter(
    (sku) => sku?.status === "active" && (Math.trunc(numberOrZero(sku?.stock)) > 0 || isPreorderSku(sku, product))
  );
  const priceSourceSkus = inStockActiveSkus.length > 0 ? inStockActiveSkus : visibleSkus;
  const skuPrices = priceSourceSkus
    .map((sku) => numberOrZero(sku?.price))
    .filter((price) => Number.isFinite(price));
  const parentPrice = numberOrZero(product?.price);
  const minPrice = skuPrices.length > 0 ? Math.min(...skuPrices) : parentPrice;
  const maxPrice = skuPrices.length > 0 ? Math.max(...skuPrices) : parentPrice;
  const effectiveStock = productHasSkus
    ? visibleSkus
        .filter((sku) => sku.status === "active")
        .reduce((sum, sku) => sum + Math.max(0, Math.trunc(numberOrZero(sku.stock))), 0)
    : product?.status === "sold_out"
      ? 0
      : Math.max(0, Math.trunc(numberOrZero(product?.stock)));

  return { productHasSkus, minPrice, maxPrice, effectiveStock };
}

export function resolveMatchedSlugSkuPrice(product, skuOptions) {
  const normalizedSlug = String(product?.slug ?? "").trim().toLowerCase();
  if (!normalizedSlug) return null;
  const visibleSkus = (Array.isArray(skuOptions) ? skuOptions : [])
    .filter((sku) => sku?.status === "active" || sku?.status === "sold_out");
  if (visibleSkus.length === 0) return null;

  const exactActive = visibleSkus.find(
    (sku) =>
      sku?.status === "active" &&
      String(sku?.sku_code ?? "").trim().toLowerCase() === normalizedSlug,
  );
  const matched =
    exactActive ??
    visibleSkus.find(
      (sku) => String(sku?.sku_code ?? "").trim().toLowerCase() === normalizedSlug,
    );
  if (!matched) return null;

  const price = Number(matched.price);
  return Number.isFinite(price) && price > 0 ? price : null;
}
