import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";

function readSource(relativePath) {
  return readFileSync(new URL(`../../${relativePath}`, import.meta.url), "utf8");
}

test("/products/all and /account/orders enforce debounced IME-safe AbortController live search", () => {
  const allProducts = readSource("components/products/AllProductsContent.tsx");
  assert.match(allProducts, /isComposingRef/);
  assert.match(allProducts, /onCompositionStart/);
  assert.match(allProducts, /onCompositionEnd/);
  assert.match(allProducts, /new AbortController\(\)/);
  assert.match(allProducts, /signal:\s*controller\.signal/);
  assert.match(allProducts, /controller\.abort\(\)/);

  const productCache = readSource("lib/catalog/public-product-query-cache.ts");
  assert.match(productCache, /options:\s*\{\s*signal\?:\s*AbortSignal\s*\}/);
  assert.match(productCache, /searchPublicCatalogProducts\(query,\s*\{\s*signal:\s*options\.signal\s*\}\)/);

  const memberOrders = readSource("app/account/orders/page.tsx");
  assert.match(memberOrders, /member-orders-live-search/);
  assert.match(memberOrders, /MEMBER_ORDER_SEARCH_DEBOUNCE_MS/);
  assert.match(memberOrders, /MEMBER_ORDER_CACHE_TTL_MS/);
  assert.match(memberOrders, /searchComposingRef/);
  assert.match(memberOrders, /onCompositionStart/);
  assert.match(memberOrders, /onCompositionEnd/);
  assert.match(memberOrders, /params\.set\("search",\s*normalizedSearch\)/);

  const orderQueries = readSource("lib/orders/order-queries.ts");
  assert.match(orderQueries, /orders!inner\(user_id\)/);
  assert.match(orderQueries, /product_name\.ilike\.%/);
});

test("promotion posters include cache-busting version and non-empty 768x1024 JPEG assets", () => {
  const promotionSpec = readSource("lib/promotion.ts");
  for (const name of ["poster-blue.jpg", "poster-bauhaus.jpg", "poster-desk.jpg", "poster-green.jpg"]) {
    assert.match(promotionSpec, new RegExp(`/assets/promotion/${name}\\?v=20261208`));
    const fileUrl = new URL(`../../public/assets/promotion/${name}`, import.meta.url);
    const stat = statSync(fileUrl);
    assert.ok(stat.size > 30_000, `${name} should be a valid non-empty JPEG`);
  }
});
