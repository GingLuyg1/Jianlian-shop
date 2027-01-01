import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();

test("BrandGiftCardProductDetails surfaces Korea Google Play extraction tutorial without banned disclaimer", () => {
  const src = fs.readFileSync(
    path.join(ROOT, "components/products/details/BrandGiftCardProductDetails.tsx"),
    "utf8"
  );
  assert.match(src, /data-testid="gift-card-korea-notice"/);
  assert.match(src, /https:\/\/b2b\.giftting\.co\.kr\/exchange\/google\/view/);
  assert.match(src, /11 位数字卡号 \+ 6 位 PIN 码/);
  assert.match(src, /请勿直接输入 Google Play 商店/);
  assert.match(src, /需韩国手机号接码/);
  // Explicitly excluded by owner instruction
  assert.doesNotMatch(src, /不支持接码平台/);
  assert.doesNotMatch(src, /否则无法提码且不退/);
});

test("BrandGiftCardProductDetails includes direct Google Play region-lock tip and resident-restricted tip", () => {
  const src = fs.readFileSync(
    path.join(ROOT, "components/products/details/BrandGiftCardProductDetails.tsx"),
    "utf8"
  );
  assert.match(src, /Google 官方锁区风控提醒/);
  assert.match(src, /data-testid="gift-card-resident-notice"/);
  assert.match(src, /无需第三方网站或当地手机号/);
});

test("gift-card-brand-catalog exports isKoreaGooglePlayProduct and isResidentRestrictedGiftCard", () => {
  const catalogSrc = fs.readFileSync(
    path.join(ROOT, "components/products/details/gift-card-brand-catalog.ts"),
    "utf8"
  );
  assert.match(catalogSrc, /export function isKoreaGooglePlayProduct\(/);
  assert.match(catalogSrc, /slug === "google-play-korea"/);
  assert.match(catalogSrc, /bitrefill-google-play-korea/);
  assert.match(catalogSrc, /resolveGiftCardRegion\(product\)\.code === "KR"/);
  assert.match(catalogSrc, /export function isResidentRestrictedGiftCard\(/);
  assert.match(catalogSrc, /slug === "airbnb-brazil"/);
  assert.match(catalogSrc, /resolveGiftCardRegion\(product\)\.code === "BR"/);
});
