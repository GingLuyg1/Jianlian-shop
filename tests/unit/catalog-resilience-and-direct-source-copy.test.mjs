import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("same-origin /api/catalog/categories uses SWR memory cache, visibility filter, and safe field projection", () => {
  const route = read("app/api/catalog/categories/route.ts");
  const publicCatalog = read("lib/supabase/public-catalog.ts");

  assert.match(route, /createSingletonTtlCache/);
  assert.match(route, /staleWhileRevalidateMs/);
  assert.match(route, /filterEffectivelyVisibleCategories/);
  assert.match(route, /sanitizePublicCategoryRow/);
  assert.match(route, /Cache-Control/);
  assert.match(publicCatalog, /fetch\("\/api\/catalog\/categories"/);
});

test("SEO product and category loaders retry transient errors and never falsely 404 active products", () => {
  const seo = read("lib/seo.ts");
  const shell = read("components/products/ProductSeoShell.tsx");

  assert.match(seo, /if \(lastError\) throw lastError;/);
  assert.match(seo, /staleWhileRevalidateMs:\s*600_000/);
  assert.match(shell, /let productLookupFailed = false;/);
  assert.match(shell, /if \(productLookupFailed\)/);
});

test("customer-facing storefront files do not leak upstream/supplier wording", () => {
  const checkedFiles = [
    "app/api/api-otp/checkout/route.ts",
    "app/api/orders/[orderNo]/delivery/route.ts",
    "app/api/temp-phone/checkout/route.ts",
    "app/order-success/page.tsx",
    "app/order-success/gift-card-preview/page.tsx",
    "components/account/orders/SecureOrderDelivery.tsx",
    "components/account/RequiredReadingTutorial.tsx",
    "components/api-otp/ApiOtpWorkspaceClient.tsx",
    "components/payment/OrderPaymentPage.tsx",
    "components/products/details/AppleGiftCardProductDetails.tsx",
    "components/products/details/BrandGiftCardProductDetails.tsx",
    "components/products/details/gift-card-brand-catalog.ts",
    "components/products/details/SimTopupServiceProductDetails.tsx",
  ];

  const forbidden = [
    /5mail\s*上游/,
    /持牌[^"'\n]*上游/,
    /授权卡密上游/,
    /上游通道/,
    /上游暂时缺货/,
    /上游当前暂时缺货/,
    /上游额度/,
    /上游已取消/,
    /核[验查对]上游/,
    /对接上游/,
    /自动采购发放/,
    /实时采购/,
  ];

  for (const rel of checkedFiles) {
    const content = read(rel);
    for (const pattern of forbidden) {
      assert.doesNotMatch(content, pattern, `${rel} should not match ${pattern}`);
    }
  }
});
