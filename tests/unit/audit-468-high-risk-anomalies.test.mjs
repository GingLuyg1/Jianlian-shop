import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

import {
  buildEffectiveCategoryVisibility,
  filterEffectivelyVisibleProducts,
  isProductEffectivelyVisible,
} from "../../lib/catalog/effective-category-visibility.mjs";

const ROOT = process.cwd();

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function loadTsModule(relPath) {
  const fullPath = path.join(ROOT, relPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const mod = { exports: {} };
  vm.runInNewContext(outputText, {
    exports: mod.exports,
    module: mod,
    require: () => {
      throw new Error(`Unexpected runtime require in pure unit module: ${relPath}`);
    },
  });
  return mod.exports;
}

// ============================================================================
// 1. [P0] Cross-category detail component hijack (bitrefill-xbox-currency-united-kingdom)
// ============================================================================
test("[P0] bitrefill-xbox-currency-united-kingdom never matches EncMobileProductDetails, while real Enc Mobile SIMs still match", () => {
  const matchers = loadTsModule("lib/products/detail-matchers.ts");

  const ukXboxCard = {
    id: "xbox-uk-1",
    slug: "bitrefill-xbox-currency-united-kingdom",
    name: "Xbox 微软礼品卡（英区）",
    category: "gift-cards",
    category_id: "1f4a27c2-40fa-4090-8b4d-b5a9ec1d2ccf",
    metadata: { categorySlug: "xbox-gift-card" },
  };

  assert.equal(matchers.isEncMobileDetailProduct(ukXboxCard), false);
  assert.equal(matchers.resolveProductPageDetailComponentKey(ukXboxCard), "brand-gift-card");

  // Even without category metadata, slug substring curr[enc]y must never match Enc Mobile
  const ukXboxBare = {
    id: "xbox-uk-bare",
    slug: "bitrefill-xbox-currency-united-kingdom",
    name: "Xbox Currency United Kingdom",
  };
  assert.equal(matchers.isEncMobileDetailProduct(ukXboxBare), false);
  assert.equal(matchers.resolveProductPageDetailComponentKey(ukXboxBare), "brand-gift-card");

  // Random non-Enc words containing "enc" inside another word must never match
  for (const falsePositive of [
    { slug: "sim-french-travel", name: "French Travel SIM", category: "sim-cards" },
    { slug: "sim-currency-pack", name: "Currency Experience Card", category: "sim-cards" },
    { slug: "sim-reference-kit", name: "Reference Defence Pack", category: "sim-cards" },
    { slug: "air-mobile", name: "Air Mobile 美国原生卡", category: "sim-cards" },
  ]) {
    assert.equal(
      matchers.isEncMobileDetailProduct(falsePositive),
      false,
      `${falsePositive.slug} must not match Enc Mobile`
    );
  }

  // Real Enc Mobile physical SIM products must continue to match EncMobileProductDetails
  const realEncDirect = {
    id: "sim-enc-1",
    slug: "sim-enc-mobile",
    name: "ENC Mobile · 包邮",
    category: "sim-cards",
  };
  const realEncSch = {
    id: "sim-enc-2",
    slug: "sch-183-sim",
    name: "ENC Mobile 无限语音短信预付卡（支持Wi-Fi通话） · 到付",
    category: "sim-cards",
  };
  assert.equal(matchers.isEncMobileDetailProduct(realEncDirect), true);
  assert.equal(matchers.resolveProductPageDetailComponentKey(realEncDirect), "enc-mobile");
  assert.equal(matchers.isEncMobileDetailProduct(realEncSch), true);
  assert.equal(matchers.resolveProductPageDetailComponentKey(realEncSch), "enc-mobile");
});

test("[P0] Other detail route matchers avoid cross-category substring hijacks (e.g. Gemini Ultra vs Ultra Mobile, PIN topups vs physical SIMs)", () => {
  const matchers = loadTsModule("lib/products/detail-matchers.ts");

  const geminiUltra = {
    id: "ai-gemini-ultra-5x",
    slug: "gemini-ultra-x5-ios-official",
    name: "Gemini Ultra x5 正价渠道人工代充",
    category: "ai-membership",
  };
  assert.equal(matchers.isUltraMobileDetailProduct(geminiUltra), false);
  assert.equal(matchers.resolveProductPageDetailComponentKey(geminiUltra), "generic");

  const realUltraSim = {
    id: "sim-ultra-1",
    slug: "sim-ultra-mobile",
    name: "Ultra Mobile PayGo 美国实体卡",
    category: "sim-cards",
  };
  assert.equal(matchers.isUltraMobileDetailProduct(realUltraSim), true);
  assert.equal(matchers.resolveProductPageDetailComponentKey(realUltraSim), "ultra-mobile");

  const giffgaffPin = {
    id: "pin-gg-uk",
    slug: "bitrefill-giffgaff-pin-united-kingdom",
    name: "Giffgaff 英国话费充值卡 PIN",
    category: "sim-cards",
    category_id: "94319387-0291-4e58-b9fd-e25fbdfbfaf1",
  };
  assert.equal(matchers.isGiffgaffSimDetailProduct(giffgaffPin), false);
  assert.equal(matchers.resolveProductPageDetailComponentKey(giffgaffPin), "sim-topup");

  // Source contract: neither product detail page nor checkout helpers keep raw .includes("enc")
  const detailPageSrc = readRepoFile("app/products/[id]/page.tsx");
  const checkoutHelpersSrc = readRepoFile("components/checkout/checkout-helpers.ts");
  assert.doesNotMatch(detailPageSrc, /\.includes\(["']enc["']\)/);
  assert.doesNotMatch(checkoutHelpersSrc, /\.includes\(["']enc["']\)/);
  assert.match(detailPageSrc, /resolveProductPageDetailComponentKey/);
});

// ============================================================================
// 2. [P0] Inactive category products excluded across sitemap, SEO, catalog API & public-catalog
// ============================================================================
test("[P0] Products under inactive category x (didi-x-593-60d-2fa, kj-ab915d80) are filtered out consistently and fail closed", () => {
  const categories = [
    { id: "cat-root-digital", parent_id: null, level: 1, slug: "digital-accounts", is_active: true },
    { id: "cat-x", parent_id: "cat-root-digital", level: 2, slug: "x", is_active: false },
    { id: "cat-gmail", parent_id: "cat-root-digital", level: 2, slug: "gmail", is_active: true },
    { id: "cat-root-disabled", parent_id: null, level: 1, slug: "legacy-root", is_active: false },
    { id: "cat-child-of-disabled", parent_id: "cat-root-disabled", level: 2, slug: "orphan-child", is_active: true },
  ];

  const products = [
    { id: "p-didi-x", slug: "didi-x-593-60d-2fa", status: "active", stock: 168, category_id: "cat-x" },
    { id: "p-kj-x", slug: "kj-ab915d80", status: "sold_out", stock: 0, category_id: "cat-x" },
    { id: "p-disabled-parent", slug: "orphan-item", status: "active", stock: 50, category_id: "cat-child-of-disabled" },
    { id: "p-no-cat", slug: "uncategorized-item", status: "active", stock: 10, category_id: null },
    { id: "p-active-gmail", slug: "dig-gmail-std", status: "active", stock: 99, category_id: "cat-gmail" },
    { id: "p-soldout-gmail", slug: "dig-gmail-soldout", status: "sold_out", stock: 0, category_id: "cat-gmail" },
  ];

  const visibility = buildEffectiveCategoryVisibility(categories);
  assert.equal(visibility.get("cat-x"), false);
  assert.equal(visibility.get("cat-child-of-disabled"), false);
  assert.equal(visibility.get("cat-gmail"), true);

  assert.equal(isProductEffectivelyVisible(products[0], visibility), false);
  assert.equal(isProductEffectivelyVisible(products[1], visibility), false);
  assert.equal(isProductEffectivelyVisible(products[4], visibility), true);

  // Sitemap / active-only visibility
  const sitemapVisible = filterEffectivelyVisibleProducts(products, categories, ["active"]);
  assert.deepEqual(
    sitemapVisible.map((p) => p.slug),
    ["dig-gmail-std"]
  );

  // Storefront listing (active + sold_out)
  const storefrontVisible = filterEffectivelyVisibleProducts(products, categories, ["active", "sold_out"]);
  assert.deepEqual(
    storefrontVisible.map((p) => p.slug),
    ["dig-gmail-std", "dig-gmail-soldout"]
  );

  // Fail-closed: if categories failed to load (empty), never leak inactive-category products
  assert.deepEqual(filterEffectivelyVisibleProducts(products, [], ["active"]), []);
  assert.deepEqual(filterEffectivelyVisibleProducts(products, [], ["active", "sold_out"]), []);
});

test("[P0] Sitemap, SEO loaders, public-catalog, and catalog API all share effective-category-visibility guards", () => {
  const sitemapSrc = readRepoFile("app/sitemap.ts");
  const seoSrc = readRepoFile("lib/seo.ts");
  const publicCatalogSrc = readRepoFile("lib/supabase/public-catalog.ts");
  const catalogListApiSrc = readRepoFile("app/api/catalog/products/route.ts");
  const catalogDetailApiSrc = readRepoFile("app/api/catalog/products/[identifier]/route.ts");

  assert.match(sitemapSrc, /filterEffectivelyVisibleProducts/);
  assert.doesNotMatch(sitemapSrc, /activeCategoryIds\.size > 0 &&/);

  assert.match(seoSrc, /buildEffectiveCategoryVisibility/);
  assert.match(seoSrc, /filterEffectivelyVisibleProducts/);
  assert.match(seoSrc, /isProductEffectivelyVisible/);
  assert.match(seoSrc, /filterEffectivelyVisibleCategories/);

  assert.match(publicCatalogSrc, /!options\.includeInactiveCategory/);
  assert.match(publicCatalogSrc, /isProductEffectivelyVisible/);

  assert.match(catalogListApiSrc, /buildEffectiveCategoryVisibility/);
  assert.match(catalogListApiSrc, /isRetiredStorefrontProduct/);
  assert.match(catalogDetailApiSrc, /buildEffectiveCategoryVisibility/);
  assert.match(catalogDetailApiSrc, /slug:\s*row\.slug/);
});

// ============================================================================
// 3. [P1] 29 non-US gift cards tax-free state template bleed
// ============================================================================
test("[P1] Turkey Apple gift card removes '免税州' while US Apple gift card keeps US tax-free state tip", () => {
  const appleSrc = readRepoFile("components/products/details/AppleGiftCardProductDetails.tsx");
  const trBlockMatch = appleSrc.match(/TR:\s*\{[\s\S]*?regionalTip:\s*"([^"]+)"/);
  const usBlockMatch = appleSrc.match(/US:\s*\{[\s\S]*?regionalTip:\s*"([^"]+)"/);

  assert.ok(trBlockMatch, "TR region profile must exist");
  assert.ok(usBlockMatch, "US region profile must exist");

  assert.doesNotMatch(trBlockMatch[1], /免税州/, "Turkey Apple tip must not mention US-style 免税州");
  assert.match(trBlockMatch[1], /土耳其本地/, "Turkey Apple tip should reference valid local Turkish billing address");
  assert.match(usBlockMatch[1], /免税州/, "US Apple tip should retain US tax-free state guidance");

  const dictSrc = readRepoFile("lib/i18n/dictionaries/giftcard-sim-extra.ts");
  assert.doesNotMatch(dictSrc, /土耳其免税州/);
});

test("[P1] Nintendo gift card FAQs show US tax-free ZIP guidance ONLY for US, never for non-US regions", () => {
  const catalog = loadTsModule("components/products/details/gift-card-brand-catalog.ts");
  const nintendo = catalog.BRAND_PROFILES.nintendo;
  assert.ok(nintendo, "Nintendo brand profile must exist");

  // US region retains US tax-free ZIP FAQ
  const usFaqs = nintendo.faqs("美区", "美国", "USD", "US");
  const usAllText = usFaqs.map((f) => `${f.q} ${f.a}`).join("\n");
  assert.match(usAllText, /美国免税州邮编/);
  assert.match(usAllText, /97201/);

  // Non-US regions (covering audited countries) must NEVER mention US tax-free state/ZIP
  const nonUsSamples = [
    ["墨西哥区", "墨西哥", "MXN", "MX"],
    ["英区", "英国", "GBP", "GB"],
    ["德国区", "德国", "EUR", "DE"],
    ["法国区", "法国", "EUR", "FR"],
    ["葡萄牙区", "葡萄牙", "EUR", "PT"],
    ["波兰区", "波兰", "PLN", "PL"],
    ["日区", "日本", "JPY", "JP"],
    ["港区", "中国香港", "HKD", "HK"],
    ["爱尔兰区", "爱尔兰", "EUR", "IE"],
    ["瑞士区", "瑞士", "CHF", "CH"],
    ["加拿大区", "加拿大", "CAD", "CA"],
    ["巴西区", "巴西", "BRL", "BR"],
  ];

  for (const [regionLabel, countryName, currencyCode, countryCode] of nonUsSamples) {
    const faqs = nintendo.faqs(regionLabel, countryName, currencyCode, countryCode);
    const allText = faqs.map((f) => `${f.q} ${f.a}`).join("\n");
    assert.doesNotMatch(allText, /免税州/, `${countryCode} Nintendo FAQ must not mention 免税州`);
    assert.doesNotMatch(allText, /97201|19801|03101/, `${countryCode} Nintendo FAQ must not include US ZIP codes`);
    assert.match(allText, new RegExp(countryName), `${countryCode} Nintendo FAQ should guide matching ${countryName} account region`);
    assert.match(allText, new RegExp(currencyCode), `${countryCode} Nintendo FAQ should include ${currencyCode}`);
  }

  // BrandGiftCardProductDetails must pass region.code to brand.faqs
  const brandDetailsSrc = readRepoFile("components/products/details/BrandGiftCardProductDetails.tsx");
  assert.match(brandDetailsSrc, /brand\.faqs\(region\.regionLabel,\s*region\.countryName,\s*region\.currencyCode,\s*region\.code\)/);
});

// ============================================================================
// 4. [P1] Delivery copy derivation across shipping / manual / hybrid / auto
// ============================================================================
test("[P1] resolvePublicDeliveryCopy cleanly separates shipping, manual, hybrid, and auto delivery copy without auto-delivery bleed", () => {
  const deliveryMod = loadTsModule("lib/products/delivery-and-stock.ts");
  const { resolvePublicDeliveryCopy } = deliveryMod;

  const forbiddenAutoRe = /自动发货|秒级发货|Instant Auto-Delivery|Instant automated/i;

  // 1) shipping (physical SIM)
  for (const input of [
    { deliveryType: "shipping" },
    { deliveryMethod: "physical" },
    { deliveryType: "shipping", metadata: { delivery_mode: "preorder_address" } },
  ]) {
    const copy = resolvePublicDeliveryCopy(input);
    assert.equal(copy.kind, "shipping");
    for (const [field, value] of Object.entries(copy)) {
      if (typeof value === "string") {
        assert.doesNotMatch(value, forbiddenAutoRe, `shipping.${field} must not contain auto-delivery copy: ${value}`);
      }
    }
    assert.match(copy.metaSuffixZh, /实体物流/);
    assert.match(copy.ssrSummarySentenceZh, /实体物流/);
    assert.match(copy.purchaseCardNoteZh, /实体物流/);
    assert.match(copy.addonStandardLineZh, /实体物流/);
  }
  assert.match(resolvePublicDeliveryCopy({ deliveryType: "shipping" }).metaSuffixZh, /48\s*小时/);

  // 2) manual & hybrid
  for (const input of [
    { deliveryType: "manual" },
    { deliveryType: "hybrid" },
    { deliveryMethod: "hybrid" },
    { deliveryType: "manual", metadata: { delivery_mode: "preorder_email" } },
    {}, // fail-closed default
  ]) {
    const copy = resolvePublicDeliveryCopy(input);
    assert.equal(copy.kind, "manual");
    for (const [field, value] of Object.entries(copy)) {
      if (typeof value === "string") {
        assert.doesNotMatch(value, forbiddenAutoRe, `manual/hybrid.${field} must not contain auto-delivery copy: ${value}`);
      }
    }
    assert.match(copy.metaSuffixZh, /人工履约/);
    assert.match(copy.ssrSummarySentenceZh, /人工履约/);
    assert.match(copy.purchaseCardNoteZh, /人工履约/);
    assert.match(copy.addonStandardLineZh, /人工履约/);
  }

  // 3) auto / automatic / automatic_digital_inventory / digital
  for (const input of [
    { deliveryType: "auto" },
    { deliveryType: "automatic" },
    { deliveryType: "automatic_digital_inventory" },
    { deliveryMethod: "digital" },
  ]) {
    const copy = resolvePublicDeliveryCopy(input);
    assert.equal(copy.kind, "auto");
    assert.match(copy.metaSuffixZh, /支付确认后自动发货/);
    assert.match(copy.ssrSummarySentenceZh, /支付确认后自动发货/);
    assert.match(copy.purchaseCardNoteZh, /支付确认后自动发货/);
    assert.match(copy.addonStandardLineZh, /自动发货/);
  }
});

test("[P1] ProductSeoShell, product detail page, CheckoutAddonsCard, and inline detail components remove hardcoded auto-delivery copy", () => {
  const seoShellSrc = readRepoFile("components/products/ProductSeoShell.tsx");
  const detailPageSrc = readRepoFile("app/products/[id]/page.tsx");
  const addonsCardSrc = readRepoFile("components/checkout/CheckoutAddonsCard.tsx");
  const purchasePanelSrc = readRepoFile("components/checkout/CheckoutPurchasePanel.tsx");
  const inlineDetailsSrc = readRepoFile("components/checkout/CheckoutInlineProductDetails.tsx");

  assert.match(seoShellSrc, /resolvePublicDeliveryCopy/);
  assert.doesNotMatch(seoShellSrc, /· 支持支付宝\/微信\/USDT 自动发货`/);
  assert.doesNotMatch(seoShellSrc, /USDT（BEP20 \/ TRC20）自动发货与自助查单/);
  assert.doesNotMatch(seoShellSrc, /Instant automated fulfillment on Jianlian Shop\./);

  assert.match(detailPageSrc, /resolvePublicDeliveryCopy/);
  assert.doesNotMatch(detailPageSrc, /"支持支付宝 \/ 微信 \/ USDT（BEP20 \/ TRC20）自动发货"/);
  assert.doesNotMatch(detailPageSrc, /"Supports USDT \(BEP20 \/ TRC20\), Alipay & WeChat Pay with instant automated fulfillment\."/);

  assert.match(addonsCardSrc, /resolvePublicDeliveryCopy/);
  assert.doesNotMatch(addonsCardSrc, /<li>标准自动发货 \/ 卡密交付，按商品基础价结算<\/li>/);
  assert.match(purchasePanelSrc, /deliveryType=\{checkout\.rawEffectiveDeliveryType\}/);

  assert.match(inlineDetailsSrc, /resolvePublicDeliveryCopy/);
  assert.doesNotMatch(inlineDetailsSrc, /title:\s*"自动秒级发货"/);
});
