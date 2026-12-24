import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  getDbProductSlugCandidates,
  isLegacyUpstreamProductSlug,
  pickPreferredProductRowBySlugCandidates,
  resolveLegacyProductPathRedirect,
  sanitizePublicSkuCode,
  toPublicMerchantSku,
  toPublicProductSlug,
} from "../../lib/products/public-slug.mjs";
import {
  buildWhiteLabelReceipt,
  escapeReceiptHtml,
  formatUtcTimestamp,
  formatWhiteLabelReceiptPlainText,
  isOrderEligibleForWhiteLabelReceipt,
  normalizeReceiptItemNameToEnglish,
  RECEIPT_MERCHANT,
} from "../../lib/orders/white-label-receipt.mjs";
import { resolveProductDetailHref } from "../../lib/orders/order-success-guide.mjs";
import { loadPureTypeScript } from "../helpers/load-pure-typescript.mjs";

const REPO_ROOT = process.cwd();
const UPSTREAM_LEAK_RE = /\b(?:bitrefill|5sim|fivesim|xingxuan|kuajingzy|didipifa)\b/i;

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

function buildSynthetic261BitrefillSlugs() {
  const brands = [
    "google-play",
    "apple",
    "itunes",
    "steam",
    "playstation",
    "xbox",
    "nintendo",
    "amazon",
    "netflix",
    "airbnb",
    "minecraft",
    "blizzard",
    "twitch",
  ];
  const regions = [
    "usa",
    "japan",
    "hong-kong",
    "taiwan",
    "united-kingdom",
    "turkey",
    "singapore",
    "korea",
    "germany",
    "france",
    "canada",
    "australia",
    "new-zealand",
    "brazil",
    "mexico",
    "india",
    "indonesia",
    "malaysia",
    "thailand",
    "spain",
    "italy",
  ];
  const slugs = [];
  for (const brand of brands) {
    for (const region of regions) {
      slugs.push(`bitrefill-${brand}-${region}`);
      if (slugs.length === 261) return slugs;
    }
  }
  return slugs;
}

test("toPublicProductSlug strips 261 bitrefill-* slugs, remaps 5sim, strips other upstream prefixes, and stays 0-collision & idempotent", () => {
  const bitrefill261 = buildSynthetic261BitrefillSlugs();
  assert.equal(bitrefill261.length, 261);

  const seenPublicSlugs = new Set();
  const seenMerchantSkus = new Set();

  for (const raw of bitrefill261) {
    assert.equal(isLegacyUpstreamProductSlug(raw), true, `${raw} should be detected as legacy upstream slug`);
    const pub = toPublicProductSlug(raw);
    assert.equal(pub, raw.replace(/^bitrefill-/, ""));
    assert.equal(UPSTREAM_LEAK_RE.test(pub), false, `public slug must not leak upstream: ${pub}`);
    assert.equal(toPublicProductSlug(pub), pub, `toPublicProductSlug must be idempotent for ${pub}`);
    assert.equal(isLegacyUpstreamProductSlug(pub), false, `public slug ${pub} must not flag as legacy`);
    assert.equal(seenPublicSlugs.has(pub), false, `collision detected on ${pub}`);
    seenPublicSlugs.add(pub);

    const sku = toPublicMerchantSku(raw, "fallback-id");
    assert.ok(sku.startsWith("JL-"), `merchant SKU must start with JL-: ${sku}`);
    assert.ok(sku.length <= 50, `merchant SKU must stay <= 50 chars: ${sku}`);
    assert.equal(UPSTREAM_LEAK_RE.test(sku), false, `merchant SKU must not leak upstream: ${sku}`);
    seenMerchantSkus.add(sku);
  }
  assert.equal(seenPublicSlugs.size, 261);
  assert.equal(seenMerchantSkus.size, 261);

  // Case-insensitive bitrefill prefix & exact 5sim remap & other upstream prefixes
  assert.equal(toPublicProductSlug("BITREFILL-Google-Play-Japan"), "Google-Play-Japan");
  assert.equal(toPublicProductSlug("temp-phone-5sim-service"), "global-sms-verification");
  assert.equal(toPublicProductSlug("TEMP-PHONE-5SIM-SERVICE"), "global-sms-verification");
  assert.equal(isLegacyUpstreamProductSlug("temp-phone-5sim-service"), true);
  assert.equal(isLegacyUpstreamProductSlug("global-sms-verification"), false);
  assert.equal(toPublicProductSlug("kuajingzy-tg-premium"), "tg-premium");
  assert.equal(toPublicProductSlug("didipifa-apple-id-us"), "apple-id-us");
  assert.equal(toPublicProductSlug("xingxuan-claude-pro"), "claude-pro");
  assert.equal(toPublicProductSlug("fivesim-uk-sms"), "uk-sms");
  assert.equal(toPublicProductSlug("5sim-us-sms"), "us-sms");

  // Idempotent on already white-label slugs
  assert.equal(toPublicProductSlug("google-play-japan"), "google-play-japan");
  assert.equal(toPublicProductSlug("giffgaff-sim-5gbp"), "giffgaff-sim-5gbp");
  assert.equal(toPublicProductSlug(""), "");
});

test("getDbProductSlugCandidates prioritizes exact match before bitrefill-* and 5sim exact remap", () => {
  const gpCandidates = getDbProductSlugCandidates("google-play-japan");
  assert.equal(gpCandidates[0], "google-play-japan");
  assert.equal(gpCandidates[1], "bitrefill-google-play-japan");

  const smsCandidates = getDbProductSlugCandidates("global-sms-verification");
  assert.equal(smsCandidates[0], "global-sms-verification");
  assert.equal(smsCandidates[1], "temp-phone-5sim-service");

  // Exact match strictly wins over bitrefill-* row if both ever exist
  const exactRow = { id: "row-exact", slug: "google-play-japan" };
  const legacyRow = { id: "row-legacy", slug: "bitrefill-google-play-japan" };
  assert.equal(
    pickPreferredProductRowBySlugCandidates([legacyRow, exactRow], gpCandidates)?.id,
    "row-exact"
  );
  // Falls back cleanly to DB bitrefill-* row when only legacy slug exists in DB
  assert.equal(
    pickPreferredProductRowBySlugCandidates([legacyRow], gpCandidates)?.id,
    "row-legacy"
  );
  assert.equal(
    pickPreferredProductRowBySlugCandidates([{ id: "row-5sim", slug: "temp-phone-5sim-service" }], smsCandidates)?.id,
    "row-5sim"
  );
});

test("toPublicMerchantSku and sanitizePublicSkuCode eliminate all upstream prefixes and respect 50-char Merchant cap", () => {
  assert.equal(toPublicMerchantSku("bitrefill-google-play-japan", "uuid-1"), "JL-GOOGLE-PLAY-JAPAN");
  assert.equal(toPublicMerchantSku("temp-phone-5sim-service", "uuid-2"), "JL-GLOBAL-SMS-VERIFICATION");
  assert.equal(toPublicMerchantSku("xingxuan-claude-pro", "uuid-3"), "JL-CLAUDE-PRO");

  const veryLongSlug = "bitrefill-super-long-international-gift-card-denomination-bundle-edition-2026-japan";
  const longSku = toPublicMerchantSku(veryLongSlug, "uuid-long");
  assert.ok(longSku.length <= 50);
  assert.equal(longSku, toPublicMerchantSku(veryLongSlug, "uuid-long"), "deterministic hash truncation");
  assert.equal(UPSTREAM_LEAK_RE.test(longSku), false);

  assert.equal(sanitizePublicSkuCode("BFR-GOOGLE-PLAY-JP-1000"), "JL-GC-GOOGLE-PLAY-JP-1000");
  assert.equal(sanitizePublicSkuCode("bitrefill-apple-us-50"), "JL-apple-us-50");
  assert.equal(sanitizePublicSkuCode("GP-JP-1000"), "GP-JP-1000");
  assert.equal(sanitizePublicSkuCode(null), null);
});

test("resolveLegacyProductPathRedirect returns safe relative 301 targets and blocks open redirect / traversal / static assets", () => {
  assert.deepEqual(
    resolveLegacyProductPathRedirect("/products/bitrefill-google-play-japan", "?sku=abc&qty=2"),
    {
      destinationPath: "/products/google-play-japan?sku=abc&qty=2",
      status: 301,
      publicSlug: "google-play-japan",
    }
  );
  assert.deepEqual(
    resolveLegacyProductPathRedirect("/en/products/bitrefill-apple-usa", "?sku=us50"),
    {
      destinationPath: "/en/products/apple-usa?sku=us50",
      status: 301,
      publicSlug: "apple-usa",
    }
  );
  assert.deepEqual(resolveLegacyProductPathRedirect("/products/temp-phone-5sim-service"), {
    destinationPath: "/products/global-sms-verification",
    status: 301,
    publicSlug: "global-sms-verification",
  });

  // Already white-label -> no redirect loop
  assert.equal(resolveLegacyProductPathRedirect("/products/google-play-japan"), null);
  assert.equal(resolveLegacyProductPathRedirect("/en/products/google-play-japan"), null);
  assert.equal(resolveLegacyProductPathRedirect("/products/global-sms-verification"), null);

  // Open-redirect, traversal, static asset, and non-product routes must all fail closed
  assert.equal(resolveLegacyProductPathRedirect("//evil.com/products/bitrefill-google-play"), null);
  assert.equal(resolveLegacyProductPathRedirect("/products/bitrefill-..%2F..%2Fadmin"), null);
  assert.equal(resolveLegacyProductPathRedirect("/products/bitrefill-evil%2Fpath"), null);
  assert.equal(resolveLegacyProductPathRedirect("/products/bitrefill-evil\\path"), null);
  assert.equal(resolveLegacyProductPathRedirect("/products/bitrefill-logo.png"), null);
  assert.equal(resolveLegacyProductPathRedirect("/products/bitrefill-bundle.js"), null);
  assert.equal(resolveLegacyProductPathRedirect("/products/category/bitrefill-gift-cards"), null);
  assert.equal(resolveLegacyProductPathRedirect("/admin/products/bitrefill-google-play"), null);
  assert.equal(resolveLegacyProductPathRedirect("/products/bitrefill-x\r\nSet-Cookie:a=1"), null);

  // Middleware placement contract: strictly AFTER host isolation and static asset checks, status 301
  const mw = readRepoFile("middleware.ts");
  const hostIdx = mw.indexOf("evaluateAdminHostDecision");
  const staticIdx = mw.indexOf("isStaticAssetPath");
  const redirectIdx = mw.indexOf("resolveLegacyProductPathRedirect");
  assert.ok(hostIdx > 0 && staticIdx > hostIdx && redirectIdx > staticIdx);
  assert.match(mw, /NextResponse\.redirect\(targetUrl,\s*301\)/);
});

test("SEO, sitemap, JSON-LD, order guide, and CheckoutDialogs maintain zero upstream brand leakage", () => {
  const seoTs = readRepoFile("lib/seo.ts");
  assert.match(seoTs, /toPublicMerchantSku/);
  assert.match(seoTs, /toPublicProductSlug/);
  assert.match(seoTs, /getDbProductSlugCandidates/);
  assert.match(seoTs, /pickPreferredProductRowBySlugCandidates/);

  const sitemapTs = readRepoFile("app/sitemap.ts");
  assert.match(sitemapTs, /toPublicProductSlug\(product\.slug\)/);

  const shellTsx = readRepoFile("components/products/ProductSeoShell.tsx");
  assert.match(shellTsx, /toPublicProductSlug\(product\.slug\)/);
  assert.match(shellTsx, /toPublicMerchantSku\(product\.slug,\s*product\.id\)/);

  const productPageTsx = readRepoFile("app/products/[id]/page.tsx");
  assert.match(productPageTsx, /toPublicMerchantSku\(product\.slug,\s*product\.id\)/);

  const dialogsTsx = readRepoFile("components/checkout/CheckoutDialogs.tsx");
  assert.match(dialogsTsx, /data-testid="giftcard-bulk-order-dialog"/);
  assert.doesNotMatch(dialogsTsx, /bitrefill-bulk-order-dialog/);

  const orderQueriesTs = readRepoFile("lib/orders/order-queries.ts");
  assert.match(orderQueriesTs, /toPublicProductSlug\(item\.product_slug\)/);
  assert.match(orderQueriesTs, /sanitizePublicSkuCode\(item\.sku_code\)/);

  assert.equal(resolveProductDetailHref("bitrefill-google-play-japan"), "/products/google-play-japan");
  assert.equal(resolveProductDetailHref("temp-phone-5sim-service"), "/products/global-sms-verification");
});

test("detail-matchers preserves exact gift-card and SIM topup templates after bitrefill- prefix is stripped", () => {
  const matchers = loadPureTypeScript(new URL("../../lib/products/detail-matchers.ts", import.meta.url));
  assert.equal(
    matchers.resolveProductPageDetailComponentKey({
      id: "uuid-gp-jp",
      slug: "google-play-japan",
      name: "日本 Google Play 礼品卡",
      category: "gift-cards",
    }),
    "brand-gift-card"
  );
  assert.equal(
    matchers.resolveProductPageDetailComponentKey({
      id: "uuid-apple-us",
      slug: "apple-usa",
      name: "美区 Apple 礼品卡",
      category: "gift-cards",
    }),
    "apple-gift-card"
  );
  assert.equal(
    matchers.resolveProductPageDetailComponentKey({
      id: "uuid-itunes-jp",
      slug: "itunes-japan",
      name: "日区 iTunes 礼品卡",
      category: "gift-cards",
    }),
    "apple-gift-card"
  );
  assert.equal(
    matchers.resolveProductPageDetailComponentKey({
      id: "uuid-steam-tr",
      slug: "steam-turkey",
      name: "Steam 土耳其区充值卡",
      category: "gift-cards",
    }),
    "brand-gift-card"
  );
  assert.equal(
    matchers.resolveProductPageDetailComponentKey({
      id: "uuid-ee-uk",
      slug: "ee-pin-united-kingdom",
      name: "EE 英国话费充值卡 PIN 卡密",
      category: "sim-cards",
    }),
    "sim-topup"
  );
  assert.equal(
    matchers.resolveSimTopupCarrier({
      id: "uuid-ee-uk",
      slug: "ee-pin-united-kingdom",
      name: "EE 英国话费充值卡 PIN 卡密",
    }),
    "ee-uk"
  );
  assert.equal(
    matchers.resolveSimTopupCarrier({
      id: "uuid-3-uk",
      slug: "3-pin-united-kingdom",
      name: "Three 英国话费充值卡 PIN 卡密",
    }),
    "three-uk"
  );
  // Ensure Apple ID account product is never misclassified as Apple Gift Card
  assert.equal(
    matchers.resolveProductPageDetailComponentKey({
      id: "uuid-apple-id-us",
      slug: "apple-id-us",
      name: "美区 Apple ID 成品账号",
      category: "digital-accounts",
    }),
    "apple-id"
  );
});

test("white-label English receipt eligibility enforces paid-only orders", () => {
  assert.equal(isOrderEligibleForWhiteLabelReceipt({ payment_status: "paid", status: "completed" }), true);
  assert.equal(isOrderEligibleForWhiteLabelReceipt({ payment_status: "partially_refunded", status: "delivered" }), true);
  assert.equal(isOrderEligibleForWhiteLabelReceipt({ payment_status: "refunded", status: "refunded" }), true);
  assert.equal(isOrderEligibleForWhiteLabelReceipt({ paymentStatus: "paid", status: "delivered" }), true);

  assert.equal(isOrderEligibleForWhiteLabelReceipt({ payment_status: "unpaid", status: "pending_payment" }), false);
  assert.equal(isOrderEligibleForWhiteLabelReceipt({ payment_status: "unpaid", status: "cancelled" }), false);
  assert.equal(isOrderEligibleForWhiteLabelReceipt({ payment_status: "failed", status: "expired" }), false);
  assert.equal(isOrderEligibleForWhiteLabelReceipt(null), false);

  assert.throws(
    () => buildWhiteLabelReceipt({ order_no: "JL-UNPAID", payment_status: "unpaid", status: "pending_payment" }),
    /RECEIPT_ONLY_AVAILABLE_FOR_PAID_ORDERS/
  );
});

test("white-label English receipt builds complete official fields with zero upstream/cost/plaintext-secret leakage", () => {
  const sampleOrder = {
    order_no: "JL202612220001",
    status: "completed",
    payment_status: "paid",
    payment_method: "alipay",
    subtotal: 268.0,
    discount_amount: 10.0,
    refunded_amount: 0,
    total_amount: 258.0,
    currency: "CNY",
    customer_email: "buyer@example.com",
    created_at: "2026-12-22T01:15:30.000Z",
    paid_at: "2026-12-22T01:16:05.000Z",
    completed_at: "2026-12-22T01:16:12.000Z",
    admin_note: "bitrefill internal order BFR-998877 cost 192.45",
    supplier_order_id: "BFR-SUPPLIER-ORD-777",
    cost_price: 192.45,
    order_items: [
      {
        id: "item-1",
        product_id: "prod-1",
        product_name: "日本 Google Play 礼品卡 5000日元",
        product_slug: "bitrefill-google-play-japan",
        sku_title: "5000 JPY 面值",
        sku_code: "BFR-GOOGLE-PLAY-JP-5000",
        quantity: 1,
        unit_price: 268.0,
        line_total: 268.0,
        delivery_status: "delivered",
      },
    ],
    order_deliveries: [
      {
        id: "del-1",
        delivery_status: "delivered",
        delivery_content: "TOP-SECRET-REDEEM-PIN-ABCD-EFGH-1234",
        delivered_at: "2026-12-22T01:16:12.000Z",
      },
    ],
  };

  const receipt = buildWhiteLabelReceipt(sampleOrder, { now: new Date("2026-12-22T02:00:00.000Z") });
  assert.deepEqual(receipt.merchant, RECEIPT_MERCHANT);
  assert.equal(receipt.merchant.name, "Jianlian Digital");
  assert.equal(receipt.merchant.website, "https://www.jianlian.shop");
  assert.equal(receipt.merchant.supportEmail, "Xilu@jianlian.shop");
  assert.equal(receipt.orderNo, "JL202612220001");
  assert.equal(receipt.orderDateUtc, "2026-12-22 01:15:30 UTC");
  assert.equal(receipt.paymentDateUtc, "2026-12-22 01:16:05 UTC");
  assert.equal(receipt.paymentStatus, "Paid");
  assert.equal(receipt.paymentMethod, "Alipay");
  assert.equal(receipt.customerEmail, "buyer@example.com");
  assert.equal(receipt.lineItems.length, 1);
  assert.equal(receipt.lineItems[0].itemName, "Google Play Gift Card - Japan (JP) - 5000 JPY");
  assert.equal(receipt.lineItems[0].productCode, "JL-GOOGLE-PLAY-JAPAN");
  assert.equal(receipt.subtotal, "268.00");
  assert.equal(receipt.discount, "10.00");
  assert.equal(receipt.totalPaid, "258.00");
  assert.equal(receipt.deliveryStatus, "Delivered");
  assert.equal(receipt.deliveredAtUtc, "2026-12-22 01:16:12 UTC");

  const plainText = formatWhiteLabelReceiptPlainText(receipt);
  const serialized = `${JSON.stringify(receipt)}\n${plainText}`;

  assert.match(plainText, /OFFICIAL DIGITAL RECEIPT/);
  assert.match(plainText, /Jianlian Digital/);
  assert.match(plainText, /https:\/\/www\.jianlian\.shop/);
  assert.match(plainText, /Xilu@jianlian\.shop/);
  assert.match(plainText, /JL202612220001/);
  assert.match(plainText, /JL-GOOGLE-PLAY-JAPAN/);
  assert.match(plainText, /2026-12-22 01:16:05 UTC/);
  assert.match(plainText, /258\.00 CNY/);

  // Strict zero-leak assertions: zero upstream name, zero supplier order no, zero cost, zero plaintext PIN
  assert.equal(UPSTREAM_LEAK_RE.test(serialized), false, "receipt must never contain upstream names");
  assert.doesNotMatch(serialized, /BFR-SUPPLIER-ORD-777/);
  assert.doesNotMatch(serialized, /BFR-998877/);
  assert.doesNotMatch(serialized, /192\.45/);
  assert.doesNotMatch(serialized, /TOP-SECRET-REDEEM-PIN-ABCD-EFGH-1234/);
});

test("white-label English receipt maps brands, payment methods, guest synthetic emails, and unknown Chinese items cleanly", () => {
  assert.equal(
    normalizeReceiptItemNameToEnglish("美区 Apple 礼品卡", "$50 USD", "bitrefill-apple-usa"),
    "Apple App Store & iTunes Gift Card - United States (US) - 50 USD"
  );
  assert.equal(
    normalizeReceiptItemNameToEnglish("Steam 土耳其区充值卡", "100 TRY", "bitrefill-steam-turkey"),
    "Steam Wallet Gift Card - Turkey (TR) - 100 TRY"
  );
  assert.match(
    normalizeReceiptItemNameToEnglish("专属定制数字工具包", "标准版", "custom-pack"),
    /专属定制数字工具包.*Digital Product/
  );
  assert.equal(formatUtcTimestamp("2026-07-05T09:04:03Z"), "2026-07-05 09:04:03 UTC");

  // Synthetic guest email must not leak internal @guest.jianlian.shop domain
  const guestReceipt = buildWhiteLabelReceipt({
    orderNo: "JL-GUEST-01",
    status: "delivered",
    paymentStatus: "partially_refunded",
    paymentMethod: "usdt_bep20",
    customer_email: "guest_12345@guest.jianlian.shop",
    totalAmount: 100,
    refundedAmount: 20,
    currency: "CNY",
    createdAt: "2026-12-22T00:00:00Z",
    updatedAt: "2026-12-22T00:05:00Z",
    items: [
      {
        productName: "Xbox 港区礼品卡",
        productSlug: "xbox-hong-kong",
        skuTitle: "200 HKD",
        skuCode: "JL-XBOX-HK-200",
        quantity: 2,
        unitPrice: 50,
        lineTotal: 100,
      },
    ],
  });
  assert.equal(guestReceipt.paymentStatus, "Partially Refunded");
  assert.equal(guestReceipt.paymentMethod, "USDT (BEP20)");
  assert.equal(guestReceipt.customerEmail, "Verified Guest Customer");
  assert.equal(guestReceipt.refunded, "20.00");
  assert.equal(guestReceipt.lineItems[0].itemName, "Xbox / Microsoft Gift Card - Hong Kong (HK) - 200 HKD");
});

test("escapeReceiptHtml escapes XSS payloads and WhiteLabelReceiptModal uses safe React rendering with zero innerHTML/document.write", () => {
  assert.equal(
    escapeReceiptHtml(`<script>alert("xss&'test")</script>`),
    "&lt;script&gt;alert(&quot;xss&amp;&#39;test&quot;)&lt;/script&gt;"
  );

  const modalSrc = readRepoFile("components/orders/WhiteLabelReceiptModal.tsx");
  assert.doesNotMatch(modalSrc, /innerHTML/);
  assert.doesNotMatch(modalSrc, /outerHTML/);
  assert.doesNotMatch(modalSrc, /document\.write/);
  assert.doesNotMatch(modalSrc, /dangerouslySetInnerHTML/);
  assert.match(modalSrc, /window\.print\(\)/);
  assert.match(modalSrc, /formatWhiteLabelReceiptPlainText/);

  // Verify mounted on all customer & admin order surfaces without adding unauthenticated lookup APIs
  assert.match(readRepoFile("app/order-success/page.tsx"), /WhiteLabelReceiptButton/);
  assert.match(readRepoFile("app/account/orders/[orderNo]/page.tsx"), /WhiteLabelReceiptButton/);
  assert.match(readRepoFile("app/account/orders/page.tsx"), /WhiteLabelReceiptButton/);
  assert.match(
    [readRepoFile("app/admin/orders/page.tsx"), readRepoFile("components/admin/orders/AdminOrderDetailDrawer.tsx")].join("\n"),
    /WhiteLabelReceiptButton/
  );
  assert.match(modalSrc, /10000/);
});

test("[P1-1] useOrderPayment recognizes global-sms-verification for temp-phone workbench redirect and product links", () => {
  const hookSrc = readRepoFile("hooks/payment/useOrderPayment.ts");
  assert.match(hookSrc, /firstItem\?\.product_slug === "global-sms-verification"/);
  assert.match(hookSrc, /String\(snap\?\.slug \?\? ""\) === "global-sms-verification"/);
  assert.match(hookSrc, /global\[\\s-\]\?sms\[\\s-\]\?verification/);
  assert.match(hookSrc, /toPublicProductSlug\(slugOrId\)/);
});

test("[P1-2] resolveCheckoutCategory + resolveGiftCardBrand accurately handle white-label gift card slugs without misclassifying as digital-accounts", () => {
  const nav = loadPureTypeScript(new URL("../../lib/products/checkout-navigation.ts", import.meta.url));
  const matchers = loadPureTypeScript(new URL("../../lib/products/detail-matchers.ts", import.meta.url));

  const cases = [
    { slug: "google-play-japan", name: "Google Play Japan", expectedBrand: "google_play" },
    { slug: "xbox-currency-united-kingdom", name: "Xbox Currency UK", expectedBrand: "xbox" },
    { slug: "steam-turkey", name: "Steam Turkey", expectedBrand: "steam" },
    { slug: "twitch-usa", name: "Twitch USA", expectedBrand: "twitch" },
    { slug: "apple-korea", name: "Apple Korea", expectedBrand: null },
  ];

  for (const item of cases) {
    const category = nav.resolveCheckoutCategory({ slug: item.slug, name: item.name });
    assert.equal(category, "gift-cards", `expected gift-cards for ${item.slug}, got ${category}`);
    if (item.expectedBrand) {
      assert.equal(
        matchers.resolveGiftCardBrand({ slug: item.slug, name: item.name, category }),
        item.expectedBrand,
        `expected brand ${item.expectedBrand} for ${item.slug}`
      );
    }
  }

  // Account products remain digital-accounts
  assert.equal(
    nav.resolveCheckoutCategory({ slug: "apple-id-us", name: "Apple ID US" }),
    "digital-accounts"
  );
  assert.equal(
    nav.resolveCheckoutCategory({ slug: "dig-steam-acc", name: "Steam Account" }),
    "digital-accounts"
  );

  // AppleGiftCardProductDetails & detail-matchers stay aligned on korea
  const appleDetailsSrc = readRepoFile("components/products/details/AppleGiftCardProductDetails.tsx");
  assert.match(appleDetailsSrc, /kr\|korea\|indonesia/);
});

test("[P1-3] SIM topup matchers cover short region suffixes (-pin-uk / -pin-gb / -pin-us) for ee-pin-uk and 3-pin-uk", () => {
  const matchers = loadPureTypeScript(new URL("../../lib/products/detail-matchers.ts", import.meta.url));

  for (const sample of [
    { id: "sim-ee-uk", slug: "ee-pin-uk", name: "EE UK Top-Up", expectedCarrier: "ee-uk" },
    { id: "sim-3-uk", slug: "3-pin-uk", name: "Three UK Top-Up", expectedCarrier: "three-uk" },
    { id: "sim-ee-gb", slug: "ee-pin-gb", name: "EE GB Top-Up", expectedCarrier: "ee-uk" },
    { id: "sim-att-us", slug: "at-t-pin-us", name: "AT&T US Top-Up", expectedCarrier: "att-us" },
  ]) {
    assert.equal(
      matchers.resolveProductPageDetailComponentKey({
        id: sample.id,
        slug: sample.slug,
        name: sample.name,
        category: "sim-cards",
      }),
      "sim-topup",
      `${sample.slug} should resolve to sim-topup`
    );
    assert.equal(
      matchers.resolveSimTopupCarrier({ id: sample.id, slug: sample.slug, name: sample.name }),
      sample.expectedCarrier,
      `${sample.slug} should resolve carrier ${sample.expectedCarrier}`
    );
  }

  assert.match(
    readRepoFile("components/products/details/SimTopupServiceProductDetails.tsx"),
    /-pin-\(united-kingdom\|uk\|gb\|usa\|us(?:\|[^)]+)?\)/
  );
  assert.match(
    readRepoFile("lib/products/sim-brand-presentation.ts"),
    /-pin-\(united-kingdom\|uk\|gb\|usa\|us(?:\|[^)]+)?\)/
  );
});

test("[P1-4 & P2-6] Guest lookup receipt balances Subtotal + Protection Add-on = Total Paid, preserves deliveredAt & verified customerEmail, and strips 滴嘀批发", () => {
  const querySvcSrc = readRepoFile("lib/orders/order-query-service.ts");
  assert.match(querySvcSrc, /addon_amount/);
  assert.match(querySvcSrc, /isValueAddedServiceSchemaMissing/);
  assert.match(querySvcSrc, /addonAmount:\s*normalizeNumber\(row\.addon_amount\)/);
  assert.match(querySvcSrc, /deliveredAt/);
  assert.match(querySvcSrc, /verifiedEmail:\s*normalizedEmail/);

  const ordersPageSrc = readRepoFile("app/account/orders/page.tsx");
  assert.match(ordersPageSrc, /customerEmail:\s*item\.customerEmail \|\| normalized/);
  assert.match(ordersPageSrc, /queryEmail && !order\.customerEmail/);

  // Simulate PublicOrderLookupResult from email OTP lookup with addonAmount & deliveredAt
  const guestLookupWithAddon = {
    orderNo: "JL20261222ADDON",
    status: "delivered",
    paymentStatus: "paid",
    paymentMethod: "wechat_pay",
    deliveryStatus: "delivered",
    subtotal: 200.0,
    addonAmount: 19.9,
    discountAmount: 0,
    refundedAmount: 0,
    totalAmount: 219.9,
    currency: "CNY",
    customerEmail: "verified-guest@example.com",
    paidAt: "2026-12-22T03:00:00.000Z",
    deliveredAt: "2026-12-22T03:00:18.000Z",
    createdAt: "2026-12-22T02:59:10.000Z",
    updatedAt: "2026-12-22T03:05:00.000Z",
    items: [
      {
        productName: "滴嘀批发 Steam 美区充值卡",
        productSlug: "steam-usa",
        skuTitle: "30 USD",
        skuCode: "JL-GC-STEAM-US-30",
        quantity: 1,
        unitPrice: 200.0,
        lineTotal: 200.0,
      },
    ],
  };

  const receipt = buildWhiteLabelReceipt(guestLookupWithAddon, { now: new Date("2026-12-22T04:00:00.000Z") });
  assert.equal(receipt.customerEmail, "verified-guest@example.com");
  assert.equal(receipt.subtotal, "200.00");
  assert.equal(receipt.addonAmount, "19.90");
  assert.equal(receipt.totalPaid, "219.90");
  assert.equal(
    Number((Number(receipt.subtotal) + Number(receipt.addonAmount)).toFixed(2)),
    Number(receipt.totalPaid),
    "Subtotal + Protection Add-on must equal Total Paid"
  );
  // Uses exact deliveredAt instead of updatedAt
  assert.equal(receipt.deliveredAtUtc, "2026-12-22 03:00:18 UTC");
  assert.equal(receipt.paymentMethod, "WeChat Pay");

  const plainText = formatWhiteLabelReceiptPlainText(receipt);
  assert.match(plainText, /Protection Add-on:\s+19\.90 CNY/);
  assert.match(plainText, /2026-12-22 03:00:18 UTC/);
  assert.match(plainText, /verified-guest@example\.com/);
  assert.doesNotMatch(plainText, /[滴嘀]{2}批发/);
});
