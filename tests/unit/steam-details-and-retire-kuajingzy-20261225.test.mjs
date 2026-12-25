import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { UNIFIED_SUPPLIER_ORDER } from "../../scripts/ops/run-unified-supplier-stock-audit.mjs";

const root = process.cwd();
const read = (relPath) => fs.readFileSync(path.join(root, relPath), "utf8");

test("SteamAccountProductDetails is white-label, Tailwind v3 safe, and keeps exactly one openPublicSupport()", () => {
  const src = read("components/products/details/SteamAccountProductDetails.tsx");
  assert.match(src, /data-testid="steam-account-rich-details"/);
  assert.equal((src.match(/openPublicSupport\(\)/g) ?? []).length, 1);
  assert.doesNotMatch(src, /kuajingzy|kuajing\.one|didipifa|xingxuan|bitrefill|ttzzaaww/i);
  assert.doesNotMatch(src, /\b(?:h-4\.5|py-22|shadow-2xs|shadow-xs)\b/);
  assert.match(src, /土耳其区（TR）/);
  assert.match(src, /阿根廷区（AR）/);
  assert.match(src, /防红信/);
  assert.match(src, /先完成「测试邮箱收件」再改密/);
});

test("Steam detail component is wired into detail-matchers, registry, checkout card, and product page", () => {
  const matchers = read("lib/products/detail-matchers.ts");
  assert.match(matchers, /\| "steam-account"/);
  assert.match(matchers, /const isSteamGiftCardOrKey =/);
  assert.match(matchers, /!isCustom &&\s*!isSteamGiftCardOrKey &&/);
  assert.match(matchers, /return "steam-account";/);

  const registry = read("components/checkout/checkout-detail-registry.tsx");
  assert.match(registry, /export const SteamAccountProductDetails = wrapPreloadableDetail/);
  assert.match(registry, /const isSteamGiftCardOrKey =/);

  const card = read("components/checkout/CheckoutProductDetailCard.tsx");
  assert.match(card, /const isSteamGiftCardOrKey =/);
  assert.match(card, /!isCustom && !isSteamGiftCardOrKey &&/);
  assert.match(card, /<SteamAccountProductDetails product=\{product\} \/>/);

  const page = read("app/products/[id]/page.tsx");
  assert.match(page, /detailComponentKey === "steam-account"/);
  assert.match(page, /<SteamAccountProductDetails/);
});

test("KuajingZY is fully retired from supplier UI, binding sheet, unified audit timer, and admin APIs return 410", () => {
  const uiRegistry = read("components/admin/suppliers/supplier-ui-registry.ts");
  assert.doesNotMatch(uiRegistry, /code:\s*"kuajingzy"/);

  const sheet = read("components/admin/suppliers/AdminSupplierBindingSheet.tsx");
  assert.doesNotMatch(sheet, /KuajingZySkuBindingFields/);
  assert.doesNotMatch(sheet, /value:\s*"kuajingzy"/);
  assert.match(sheet, /跨境资源网（已下线）/);

  assert.equal(UNIFIED_SUPPLIER_ORDER.some((s) => s.key === "kuajingzy"), false);

  for (const apiPath of [
    "app/api/admin/suppliers/kuajingzy/route.ts",
    "app/api/admin/suppliers/kuajingzy/bindings/[productId]/route.ts",
    "app/api/admin/suppliers/kuajingzy/stock/[productId]/route.ts",
  ]) {
    const src = read(apiPath);
    assert.match(src, /getServerSuperAdminContext/);
    assert.match(src, /Cache-Control.*no-store/);
    assert.match(src, /status:\s*410/);
    assert.match(src, /KUAJINGZY_RETIRED/);
    assert.doesNotMatch(src, /getKuajingZyReadonlyRuntime|syncKuajingZyAvailabilitySnapshot|kuajing\.one/);
  }
});

test("SupabaseMallContent hides empty subcategories and only expands when >= 2 populated subcategories exist", () => {
  const mall = read("components/products/SupabaseMallContent.tsx");
  assert.match(mall, /const isUnfilteredCategoryView = Boolean\(/);
  assert.match(mall, /const populatedLower = new Set<string>\(\);/);
  assert.match(mall, /if \(populatedLower\.has\(normalizeSubcategoryMatch\(item\.name\)\)\)/);
  assert.match(mall, /const subItems = isSelected && !isLoadingProducts\s*\?\s*activeCategorySubcategories/);
  assert.match(mall, /const hasSubcategories = subItems\.length >= 2;/);
});
