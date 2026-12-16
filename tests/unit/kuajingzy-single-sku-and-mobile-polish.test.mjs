import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();

function read(relPath) {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

test("Orders route never blocks storefront checkout with KuajingZY live preflight", () => {
  const ordersRoute = read("app/api/orders/route.ts");
  assert.doesNotMatch(
    ordersRoute,
    /authorizeKuajingZyStorefrontOrder\(/,
    "POST /api/orders must not block checkout on KuajingZY upstream preflight"
  );
  assert.match(ordersRoute, /let resolvedSkuId = skuId;/, "Single-SKU resolvedSkuId fallback must remain intact");
});

test("API OTP catalog peek does not touch sessionStorage during initial render (prevents React #418 hydration error)", () => {
  const cacheSrc = read("lib/catalog/api-otp-catalog-cache.ts");
  const peekBlock = cacheSrc.slice(
    cacheSrc.indexOf("export function peekApiOtpCatalog"),
    cacheSrc.indexOf("export async function prefetchApiOtpCatalog")
  );
  assert.ok(peekBlock.length > 0, "Expected peekApiOtpCatalog function");
  assert.doesNotMatch(peekBlock, /readStorageSnapshot|sessionStorage/);

  const prefetchBlock = cacheSrc.slice(cacheSrc.indexOf("export async function prefetchApiOtpCatalog"));
  assert.match(prefetchBlock, /readStorageSnapshot\(\)/);
});

test("Mobile /api-otp and /temp-phone reserve bottom footer inset above fixed mobile dock", () => {
  const layout = read("components/layout/PublicLayout.tsx");
  const apiOtpPage = read("app/api-otp/page.tsx");
  const tempPhonePage = read("app/temp-phone/page.tsx");

  assert.match(layout, /mobileFooterBottomInset\?:\s*boolean/);
  assert.match(layout, /isMobile && mobileFooterBottomInset && "pb-24"/);
  assert.match(apiOtpPage, /mobileFooterBottomInset/);
  assert.match(tempPhonePage, /mobileFooterBottomInset/);
});

test("Mobile /account/orders guest query tabs enforce single-line whitespace-nowrap alignment", () => {
  const ordersPage = read("app/account/orders/page.tsx");
  const tabBlock = ordersPage.slice(
    ordersPage.indexOf('data-testid="order-query-tab-email"'),
    ordersPage.indexOf("订单号+凭证查单") + 40
  );
  const matches = tabBlock.match(/whitespace-nowrap/g) ?? [];
  assert.equal(matches.length, 2, "Both guest order query tab buttons must keep whitespace-nowrap");
});
