import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  resolveCheckoutFeeSummary,
  resolveCheckoutPurchaseAvailability,
} from "../../lib/checkout/stock-button-state.mjs";
import {
  derivePublicCatalogSkuSummary,
  resolveMatchedSlugSkuPrice,
} from "../../lib/products/public-catalog-sku-summary.mjs";

const root = process.cwd();
const read = (relPath) => fs.readFileSync(path.join(root, relPath), "utf8");

test("[P0-1] giffgaff-sim-blank with active SKUs is purchasable and loading state never mislabels as 暂无库存", () => {
  const giffgaffProduct = { id: "giffgaff-sim-blank", slug: "giffgaff-sim-blank", stock: 55 };
  const giffgaffRow = { status: "active", has_skus: true };
  const blankSku = { id: "sku-blank", status: "active", stock: 7 };

  // Loading before SKUs arrive must NOT say 暂无库存
  const loadingPending = resolveCheckoutPurchaseAvailability({
    productLoading: true,
    product: giffgaffProduct,
    productRow: giffgaffRow,
    hasSku: false,
    skuCount: 0,
    selectedSku: null,
    isPreorderItem: false,
    effectiveStock: 53,
  });
  assert.equal(loadingPending.state, "loading");
  assert.equal(loadingPending.buttonDisabled, true);
  assert.notEqual(loadingPending.buttonLabel, "暂无库存");

  // Hydrated with initial SKUs (giffgaff-sim-blank stock=7, active) -> purchasable & enabled
  const ready = resolveCheckoutPurchaseAvailability({
    productLoading: false,
    product: giffgaffProduct,
    productRow: giffgaffRow,
    hasSku: true,
    skuCount: 3,
    selectedSku: blankSku,
    isPreorderItem: false,
    effectiveStock: 7,
  });
  assert.equal(ready.state, "purchasable");
  assert.equal(ready.isPurchasable, true);
  assert.equal(ready.buttonDisabled, false);
  assert.equal(ready.buttonLabel, "提交订单");

  // Truly sold out -> 暂无库存 & disabled
  const soldOut = resolveCheckoutPurchaseAvailability({
    productLoading: false,
    product: giffgaffProduct,
    productRow: giffgaffRow,
    hasSku: true,
    skuCount: 3,
    selectedSku: { id: "sku-blank", status: "active", stock: 0 },
    isPreorderItem: false,
    effectiveStock: 0,
  });
  assert.equal(soldOut.state, "out_of_stock");
  assert.equal(soldOut.isPurchasable, false);
  assert.equal(soldOut.buttonDisabled, true);
  assert.equal(soldOut.buttonLabel, "暂无库存");

  // Product with has_skus=true whose SKU read failed -> sku_unavailable, never misleading 暂无库存
  const skuFailed = resolveCheckoutPurchaseAvailability({
    productLoading: false,
    product: giffgaffProduct,
    productRow: giffgaffRow,
    hasSku: false,
    skuCount: 0,
    selectedSku: null,
    isPreorderItem: false,
    effectiveStock: 53,
    skuError: "SKU query failed",
  });
  assert.equal(skuFailed.state, "sku_unavailable");
  assert.equal(skuFailed.buttonDisabled, true);
  assert.notEqual(skuFailed.buttonLabel, "暂无库存");
});

test("[P0-2] resolveMatchedSlugSkuPrice resolves each Giffgaff product's own SKU price without breaking derivePublicCatalogSkuSummary", () => {
  const sharedGiffgaffSkus = [
    { sku_code: "giffgaff-sim-blank", price: 68, stock: 7, status: "active" },
    { sku_code: "giffgaff-sim-5gbp", price: 98, stock: 21, status: "active" },
    { sku_code: "giffgaff-sim-active-15gbp", price: 239, stock: 25, status: "active" },
  ];

  assert.equal(
    resolveMatchedSlugSkuPrice({ slug: "giffgaff-sim-blank" }, sharedGiffgaffSkus),
    68
  );
  assert.equal(
    resolveMatchedSlugSkuPrice({ slug: "giffgaff-sim-5gbp" }, sharedGiffgaffSkus),
    98
  );
  assert.equal(
    resolveMatchedSlugSkuPrice({ slug: "giffgaff-sim-active-15gbp" }, sharedGiffgaffSkus),
    239
  );
  assert.equal(
    resolveMatchedSlugSkuPrice({ slug: "bitrefill-giff-gaff-pin-united-kingdom" }, [
      { sku_code: "BFR-GIFF-GAFF-PIN-UNITED-KINGDOM-10", price: 98.02, stock: 97, status: "active" },
      { sku_code: "BFR-GIFF-GAFF-PIN-UNITED-KINGDOM-20", price: 194.06, stock: 99, status: "active" },
    ]),
    null
  );

  // derivePublicCatalogSkuSummary contract stays strictly unchanged
  const summary = derivePublicCatalogSkuSummary(
    { slug: "giffgaff-sim-5gbp", has_skus: true, price: 68, stock: 53, status: "active" },
    sharedGiffgaffSkus
  );
  assert.deepEqual(summary, {
    productHasSkus: true,
    minPrice: 68,
    maxPrice: 239,
    effectiveStock: 53,
  });
});

test("[P0-3] resolveCheckoutFeeSummary computes exact WeChat 4.55% compound / Alipay 3% / invoice 8.15% / zero-fee channels without floating errors", () => {
  const wechat68 = resolveCheckoutFeeSummary({ paymentMethod: "wechat_pay", principal: 68 });
  assert.equal(wechat68.principal, "68.00");
  assert.equal(wechat68.effectiveFeeRate, 0.04545);
  assert.equal(wechat68.effectiveFeePercentLabel, "4.55%");
  assert.equal(wechat68.totalFeePercent, 4.55);
  assert.equal(wechat68.totalFeeEstimate, "3.09");
  assert.equal(wechat68.cashierTotalEstimate, "71.09");

  const wechat70 = resolveCheckoutFeeSummary({ paymentMethod: "wechat_pay", principal: 70 });
  assert.equal(wechat70.principal, "70.00");
  assert.equal(wechat70.effectiveFeeRate, 0.04545);
  assert.equal(wechat70.effectiveFeePercentLabel, "4.55%");
  assert.equal(wechat70.totalFeePercent, 4.55);
  assert.equal(wechat70.totalFeeEstimate, "3.18");
  assert.equal(wechat70.cashierTotalEstimate, "73.18");

  const alipay = resolveCheckoutFeeSummary({ paymentMethod: "alipay", principal: 100 });
  assert.equal(alipay.principal, "100.00");
  assert.equal(alipay.effectiveFeeRate, 0.03);
  assert.equal(alipay.effectiveFeePercentLabel, "3%");
  assert.equal(alipay.totalFeePercent, 3);
  assert.equal(alipay.totalFeeEstimate, "3.00");
  assert.equal(alipay.cashierTotalEstimate, "103.00");

  const invoice = resolveCheckoutFeeSummary({ paymentMethod: "alipay_invoice", principal: 100 });
  assert.equal(invoice.principal, "100.00");
  assert.equal(invoice.effectiveFeeRate, 0.0815);
  assert.equal(invoice.effectiveFeePercentLabel, "8.15%");
  assert.equal(invoice.totalFeePercent, 8.15);
  assert.equal(invoice.totalFeeEstimate, "8.15");
  assert.equal(invoice.cashierTotalEstimate, "108.15");

  assert.equal(resolveCheckoutFeeSummary({ paymentMethod: "balance", principal: 68 }), null);
  assert.equal(resolveCheckoutFeeSummary({ paymentMethod: "usdt_bep20", principal: 68 }), null);
});

test("[P0-1/2/3] source contracts: SSR initialSkus, default unchecked agreement, fee breakdown, non-truncated limit, Turnstile scaling, and /refund footer link", () => {
  const seo = read("lib/seo.ts");
  const seoShell = read("components/products/ProductSeoShell.tsx");
  const detailPage = read("app/products/[id]/page.tsx");
  const checkoutHook = read("hooks/checkout/useCheckoutState.ts");
  const purchasePanel = read("components/checkout/CheckoutPurchasePanel.tsx");
  const turnstile = read("components/security/TurnstileWidget.tsx");
  const publicLayout = read("components/layout/PublicLayout.tsx");
  const home = read("components/home/FlagshipHomeExperience.tsx");

  // P0-1: SSR passes initialSkus all the way into useCheckoutState
  assert.match(seo, /initial_skus/);
  assert.match(seoShell, /skus=\{initialSkus\}/);
  assert.match(detailPage, /initialSkus:\s*initialSeo\.skus/);
  assert.match(checkoutHook, /resolveCheckoutPurchaseAvailability/);
  assert.match(purchasePanel, /disabled=\{submitButtonDisabled\}/);

  // P0-2: marquee & catalog read matched_sku_price
  assert.match(home, /matched_sku_price/);

  // P0-3: agreement default unchecked (false)
  assert.match(checkoutHook, /const \[confirmed,\s*setConfirmed\] = useState\(false\);/);
  assert.doesNotMatch(checkoutHook, /const \[confirmed,\s*setConfirmed\] = useState\(true\);/);

  // P0-3: verbose fee breakdown banner removed per owner request; submit button still displays submitAmountLabel and fee title
  assert.doesNotMatch(purchasePanel, /data-testid="checkout-fee-breakdown"/);
  assert.match(purchasePanel, /checkoutFeeSummary/);
  assert.match(purchasePanel, /\{submitAmountLabel\}/);

  // P0-3: guest limit banner wraps instead of truncating
  assert.match(purchasePanel, /data-testid="checkout-payment-limit-banner"/);
  const limitBannerIdx = purchasePanel.indexOf('data-testid="checkout-payment-limit-banner"');
  const limitBannerSnippet = purchasePanel.slice(limitBannerIdx, limitBannerIdx + 420);
  assert.doesNotMatch(limitBannerSnippet, /className="truncate"/);
  assert.match(limitBannerSnippet, /break-words/);

  // P0-3: Turnstile supports responsive scaling for narrow checkout columns
  assert.match(turnstile, /ResizeObserver/);
  assert.match(turnstile, /MIN_TURNSTILE_WIDTH = 300/);
  assert.match(turnstile, /transform:\s*`scale\(\$\{widgetScale\}\)`/);

  // P0-3: standalone /refund page exists and footer includes 退款政策 link
  assert.equal(fs.existsSync(path.join(root, "app/refund/page.tsx")), true);
  assert.match(publicLayout, /href="\/refund"[\s\S]{0,80}退款政策/);
  assert.match(home, /href="\/refund"[\s\S]{0,120}退款政策/);
});
