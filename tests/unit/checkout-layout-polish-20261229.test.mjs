import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();
const readRel = (relPath) => fs.readFileSync(path.join(ROOT, relPath), "utf8");

test("CheckoutPurchasePanel lets multi-SKU area borrow free space when payment dropdown is closed and yields space when open", () => {
  const src = readRel("components/checkout/CheckoutPurchasePanel.tsx");
  assert.match(src, /data-testid="checkout-sku-scroll"/);
  assert.match(src, /data-sku-expanded=\{!paymentDropdownOpen \? "true" : "false"\}/);
  assert.match(src, /paymentDropdownOpen[\s\S]*?"shrink-0 lg:max-h-\[112px\]"[\s\S]*?"flex-\[0_1_auto\] lg:max-h-\[340px\]"/);
  assert.doesNotMatch(src, /lg:max-h-\[168px\]/);
  assert.match(src, /transition-\[max-height\] duration-300 ease-apple/);
});

test("CheckoutProductDetailCard adds breathing room between top white summary card and first detail section", () => {
  const src = readRel("components/checkout/CheckoutProductDetailCard.tsx");
  assert.match(src, /<div data-testid="checkout-detail-section" className="mt-5 sm:mt-6">/);
});
