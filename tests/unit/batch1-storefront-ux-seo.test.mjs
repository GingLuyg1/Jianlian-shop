import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { derivePublicCatalogSkuSummary } from "../../lib/products/public-catalog-sku-summary.mjs";

const ROOT = process.cwd();

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("nested TermsDialog ESC does not destroy underlying LiquidGlassCheckoutModal and hides Hash", () => {
  const modalSrc = read("components/checkout/LiquidGlassCheckoutModal.tsx");
  assert.match(modalSrc, /handleKeyDownCapture/);
  assert.match(modalSrc, /nestedDialogOpenRef\.current/);
  assert.match(modalSrc, /event\.defaultPrevented\s*\|\|\s*backdropLocked/);

  const dialogsSrc = read("components/checkout/CheckoutDialogs.tsx");
  assert.doesNotMatch(dialogsSrc, /Hash:\s*\{doc\.content_hash/);
  assert.match(dialogsSrc, /onEscapeKeyDown=\{\(event\)\s*=>\s*\{\s*event\.stopPropagation\(\);/);
  assert.match(dialogsSrc, /data-no-currency-convert="true"/);
});

test("catalog sorting only applies pinned weight in recommended mode", () => {
  const apiSrc = read("app/api/catalog/products/route.ts");
  assert.match(apiSrc, /if\s*\(!searchScores\s*&&\s*sortMode\s*===\s*"recommended"\)/);

  const mallSrc = read("components/products/SupabaseMallContent.tsx");
  assert.doesNotMatch(mallSrc, /按后台配置顺序优先推荐/);
  assert.match(mallSrc, /综合热销与常用推荐/);

  const allSrc = read("components/products/AllProductsContent.tsx");
  assert.doesNotMatch(allSrc, /按后台配置顺序优先推荐/);
  assert.match(allSrc, /综合热销与常用推荐/);
});

test("derivePublicCatalogSkuSummary ignores sold-out SKU when in-stock active SKUs exist", () => {
  const summary = derivePublicCatalogSkuSummary(
    { price: 19.9, stock: 0, has_skus: true, status: "active" },
    [
      { status: "active", price: 0.8, stock: 0 },
      { status: "sold_out", price: 1.0, stock: 0 },
      { status: "active", price: 9.9, stock: 5 },
      { status: "active", price: 19.9, stock: 3 },
    ]
  );
  assert.equal(summary.minPrice, 9.9);
  assert.equal(summary.maxPrice, 19.9);
  assert.equal(summary.effectiveStock, 8);

  const allSoldOut = derivePublicCatalogSkuSummary(
    { price: 19.9, stock: 0, has_skus: true, status: "active" },
    [
      { status: "active", price: 0.8, stock: 0 },
      { status: "sold_out", price: 9.9, stock: 0 },
    ]
  );
  assert.equal(allSoldOut.minPrice, 0.8);
  assert.equal(allSoldOut.effectiveStock, 0);
});

test("checkout fieldErrors highlight, Muse focus selector, mergeSkuMetadata and fee notice", () => {
  const hookSrc = read("hooks/checkout/useCheckoutState.ts");
  assert.match(hookSrc, /function mergeSkuMetadata/);
  assert.match(hookSrc, /export type CheckoutFieldErrors/);
  assert.match(hookSrc, /data-testid="muse-invite-code-field"/);
  assert.match(hookSrc, /!isExplicitNonShippingDelivery &&/);

  const panelSrc = read("components/checkout/CheckoutPurchasePanel.tsx");
  assert.match(panelSrc, /data-testid="checkout-error-email"/);
  assert.match(panelSrc, /data-testid="checkout-error-muse-code"/);
  assert.match(panelSrc, /data-testid="checkout-error-agreement"/);
  assert.match(panelSrc, /data-no-currency-convert="true"/);
  assert.doesNotMatch(panelSrc, /data-testid="checkout-fee-breakdown"/);
  assert.match(panelSrc, /checkoutFeeSummary/);
  assert.match(panelSrc, /登录正式账号后可按消费记录逐步提升额度/);
});

test("legal and tickets pages share unified A1 policy without restoring /faq", () => {
  const termsSrc = read("app/terms/page.tsx");
  assert.doesNotMatch(termsSrc, /用户服务协议与退款政策/);
  assert.match(termsSrc, /12:00 - 24:00（GMT\+8）/);
  assert.match(termsSrc, /24 小时内回复/);
  assert.match(termsSrc, /Telegram 在线客服/);
  assert.match(termsSrc, /默认退回账户余额/);

  const refundSrc = read("app/refund/page.tsx");
  assert.match(refundSrc, /12:00 - 24:00（GMT\+8）/);
  assert.match(refundSrc, /24 小时内回复/);
  assert.match(refundSrc, /Telegram 在线客服/);
  assert.match(refundSrc, /默认退回至您的本站账户余额/);

  const privacySrc = read("app/privacy/page.tsx");
  assert.doesNotMatch(privacySrc, /\bRLS\b|\bCSRF\b|\bSession\b/);
  const privacyMatches = privacySrc.match(/个人中心 → 隐私设置/g) ?? [];
  assert.equal(privacyMatches.length, 1);

  const ticketsSrc = read("components/support/TicketsCenterClient.tsx");
  assert.doesNotMatch(ticketsSrc, /12 小时内/);
  assert.match(ticketsSrc, /24 小时内回复/);
  assert.match(ticketsSrc, /游客账号暂不支持直接提交工单/);
  assert.match(ticketsSrc, /lg:hidden/);
  assert.match(ticketsSrc, /支持截图粘贴 \/ PNG \/ JPG \/ WebP \/ PDF ≤5MB/);
  assert.doesNotMatch(ticketsSrc, /上传图片\/Excel\/TXT\/PDF/);
});

test("tutorials remove comment marker and disable lagging sliding indicators", () => {
  const gptGuideSrc = read("components/account/ChatGptAccountGuideTutorial.tsx");
  assert.doesNotMatch(gptGuideSrc, /\{"\/\/"\}\s*标准交付格式示例/);

  const cssSrc = read("components/account/TutorialsGlass.module.css");
  assert.match(cssSrc, /\.topicIndicator\s*\{\s*display:none;/);
  assert.match(cssSrc, /\.subtopicIndicator\s*\{\s*display:none;/);
});

test("standalone product page supports all 13 added detail templates and cleans legacy leaks", () => {
  const pageSrc = read("app/products/[id]/page.tsx");
  for (const key of [
    "gemini-ios-official",
    "gemini-pro-3m-wesub",
    "gemini-gmail-fix-guide",
    "gpt-premade",
    "gpt-recharge",
    "grok-recharge",
    "claude-manual",
    "gemini-recharge",
    "muse",
    "apple-id-custom",
    "structured-sim",
    "european-sim",
    "gmail-account",
  ]) {
    assert.ok(pageSrc.includes(`detailComponentKey === "${key}"`), `Missing template branch: ${key}`);
  }

  const inlineSrc = read("components/checkout/CheckoutInlineProductDetails.tsx");
  assert.doesNotMatch(inlineSrc, /cdk-card\.dajuai\.us/);

  const otpDictSrc = read("lib/i18n/dictionaries/api-otp-docs.ts");
  assert.doesNotMatch(otpDictSrc, /Custom 5mail OTP reception channel/);

  const simTopupSrc = read("components/products/details/SimTopupServiceProductDetails.tsx");
  assert.match(simTopupSrc, /deliveryKind === "esim_new"/);
});

test("sitemap includes /temp-phone, filters disabled built-in categories, and seo reuses isPreorderDeliveryMode", () => {
  const seoSrc = read("lib/seo.ts");
  assert.match(seoSrc, /return isPreorderDeliveryMode\(null, metadata\);/);

  const sitemapSrc = read("app/sitemap.ts");
  assert.match(sitemapSrc, /path:\s*"\/temp-phone"/);
  assert.match(sitemapSrc, /disabledBuiltInPaths/);

  const shellSrc = read("components/products/ProductSeoShell.tsx");
  assert.doesNotMatch(shellSrc, /usdDisplay\s*\|\|\s*`\$\$\{Number\(product\.price/);
  assert.match(shellSrc, /CNY/);
});
