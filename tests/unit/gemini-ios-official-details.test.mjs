import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildOrderSuccessGuide } from "../../lib/orders/order-success-guide.mjs";

const detailCardSrc = readFileSync("components/checkout/CheckoutProductDetailCard.tsx", "utf8");
const inlineDetailsSrc = readFileSync("components/checkout/CheckoutInlineProductDetails.tsx", "utf8");
const catalogDictSrc = readFileSync("lib/i18n/dictionaries/catalog-products.ts", "utf8");

test("CheckoutProductDetailCard routes all 4 Gemini official slugs to GeminiIosOfficialDetails", () => {
  assert.match(
    detailCardSrc,
    /\^gemini-\(plus\|pro\|ultra-x5\|ultra-x20\)-ios-official\$/
  );
  assert.match(detailCardSrc, /product\.metadata\?\.slug \?\? product\.slug/);
  assert.match(detailCardSrc, /<GeminiIosOfficialDetails product=\{product\} \/>/);
});

test("GeminiIosOfficialDetails has native bilingual ZH/EN copy, 0-yuan & non-overwrite checks, and 4-tier links", () => {
  const start = inlineDetailsSrc.indexOf("export function GeminiIosOfficialDetails");
  const end = inlineDetailsSrc.indexOf("export function GeminiPro3mWesubDetails");
  assert.ok(start >= 0 && end > start, "GeminiIosOfficialDetails block must exist");
  const block = inlineDetailsSrc.slice(start, end);

  assert.match(block, /useStorefrontLocale\(\)/);
  assert.match(block, /未充过 0 元购/);
  assert.match(block, /不可覆盖充值/);
  assert.match(block, /no prior \$0 promo/i);
  assert.match(block, /cannot overwrite/i);
  assert.match(block, /gemini-plus-ios-official/);
  assert.match(block, /gemini-pro-ios-official/);
  assert.match(block, /gemini-ultra-x5-ios-official/);
  assert.match(block, /gemini-ultra-x20-ios-official/);
  assert.match(block, /30 天质保/);
  assert.match(block, /48 小时内/);
  assert.match(block, /Frequently Asked Questions/);
  assert.match(block, /常见问题 FAQ/);
});

test("catalog-products.ts provides EN translations for all 4 updated Gemini descriptions", () => {
  for (const tier of ["Gemini Plus", "Gemini Pro", "Gemini Ultra X5", "Gemini Ultra X20"]) {
    assert.ok(
      catalogDictSrc.includes(`${tier} 订阅`) || catalogDictSrc.includes(`${tier} 旗舰高配订阅`) || catalogDictSrc.includes(`${tier} 顶配超大额度订阅`),
      `Missing EN dictionary description entry for ${tier}`
    );
  }
});

test("order-success-guide returns tailored manual fulfillment guidance for Gemini official plans", () => {
  const guide = buildOrderSuccessGuide({
    orderNo: "JL202612190001",
    deliveryType: "manual",
    productSlug: "gemini-ultra-x20-ios-official",
    productName: "Gemini Ultra X20 订阅卡密充值 IOS 正价渠道(30天质保·48小时内人工发货)",
  });
  assert.equal(guide.mode, "manual");
  assert.match(guide.subtitle, /48 小时内/);
  assert.match(guide.warningText, /0 元购/);
  assert.match(guide.warningText, /不可覆盖充值/);
});
