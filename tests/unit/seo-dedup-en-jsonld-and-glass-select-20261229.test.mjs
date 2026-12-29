import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("[HOME-MARQUEE-DEDUP] SSR renders only 1 copy of infinite marquee tracks and marks client clones aria-hidden + data-nosnippet", () => {
  const src = read("components/home/FlagshipHomeExperience.tsx");

  assert.match(src, /hasMounted \? \[\.\.\.API_CAPABILITY_REEL, \.\.\.API_CAPABILITY_REEL\] : API_CAPABILITY_REEL/);
  assert.match(src, /hasMounted \? \[\.\.\.marqueeProducts, \.\.\.marqueeProducts\] : marqueeProducts/);
  assert.match(src, /hasMounted \? \[\.\.\.ATELIER_BRAND_STREAM, \.\.\.ATELIER_BRAND_STREAM\] : ATELIER_BRAND_STREAM/);
  assert.match(src, /hasMounted \? \[\.\.\.CLOSING_BRAND_ROW_1, \.\.\.CLOSING_BRAND_ROW_1\] : CLOSING_BRAND_ROW_1/);
  assert.match(src, /hasMounted \? \[\.\.\.CLOSING_BRAND_ROW_2, \.\.\.CLOSING_BRAND_ROW_2\] : CLOSING_BRAND_ROW_2/);
  assert.match(src, /hasMounted \? \[\.\.\.CLOSING_BRAND_ROW_3, \.\.\.CLOSING_BRAND_ROW_3\] : CLOSING_BRAND_ROW_3/);
  assert.match(src, /hasMounted \? \[\.\.\.items, \.\.\.items, \.\.\.items\] : items/);
  assert.match(src, /data-nosnippet=\{isClone \? "true" : undefined\}/);
  assert.match(src, /aria-hidden=\{isClone \|\| undefined\}/);
});

test("[EN-ZERO-CHINESE-LEAK] translates sim-topup blurb and guards /en/products SSR/meta/JSON-LD against residual Chinese text", () => {
  const topup = read("components/products/details/SimTopupServiceProductDetails.tsx");
  const topupDict = read("lib/i18n/dictionaries/sim-topup-details.ts");
  const homeDict = read("lib/i18n/dictionaries/flagship-home.ts");
  const seoI18n = read("lib/seo-i18n.ts");
  const seoShell = read("components/products/ProductSeoShell.tsx");

  assert.match(topup, /<span>本站同步现货供应英国 Giffgaff、新西兰 One NZ、美国\/日本\/香港\/欧洲原生保号卡。<\/span>/);
  assert.match(topupDict, /"本站同步现货供应英国 Giffgaff、新西兰 One NZ、美国\/日本\/香港\/欧洲原生保号卡。":/);
  assert.match(topupDict, /"选购国际通讯卡":\s*"Shop Global SIM & eSIM"/);
  assert.match(homeDict, /"选购国际通讯卡":\s*"Shop Global SIM & eSIM"/);

  assert.match(seoI18n, /export function hasSignificantCjkText/);
  assert.match(seoI18n, /export function buildCleanEnglishProductSummary/);
  assert.match(seoI18n, /!hasSignificantCjkText\(translatedDesc\)/);
  assert.match(seoShell, /buildCleanEnglishProductSummary/);
  assert.match(seoShell, /hasSignificantCjkText\(rawDisplayDesc\)/);
});

test("[JSONLD-RICH-SCHEMA] enriches Organization, WebSite SearchAction, home ItemList/FAQPage, and multi-SKU AggregateOffer", () => {
  const seo = read("lib/seo.ts");
  const zhHome = read("app/page.tsx");
  const enHome = read("app/en/page.tsx");

  assert.match(seo, /"@type":\s*"ContactPoint"/);
  assert.match(seo, /email:\s*"Xilu@jianlian\.shop"/);
  assert.match(seo, /sameAs:\s*\["https:\/\/t\.me\/XiluHub",\s*"https:\/\/t\.me\/XiluHubTZ"\]/);
  assert.match(seo, /"@type":\s*"SearchAction"/);
  assert.match(seo, /"@type":\s*"AggregateOffer"/);
  assert.match(seo, /export function homeItemListJsonLd/);
  assert.match(seo, /export function homeFaqJsonLd/);

  assert.match(zhHome, /homeItemListJsonLd\("zh-CN"\)/);
  assert.match(zhHome, /homeFaqJsonLd\("zh-CN"\)/);
  assert.match(enHome, /homeItemListJsonLd\("en"\)/);
  assert.match(enHome, /homeFaqJsonLd\("en"\)/);
  assert.doesNotMatch(enHome, /organizationJsonLd\("en"\)/);
});

test("[ADMIN-GLASS-SELECT] upgrades orders, payments/recharges, and refunds dropdowns to Radix liquid-glass select with empty-value guard", () => {
  const selectComp = read("components/admin/v2/AdminGlassSelect.tsx");
  const orders = read("app/admin/orders/page.tsx");
  const payments = read("components/admin/payments/AdminPaymentRecordsPage.tsx");
  const refunds = read("app/admin/refunds/page.tsx");

  assert.match(selectComp, /EMPTY_VALUE_SENTINEL/);
  assert.match(selectComp, /glass\.liquidPopover/);
  assert.match(selectComp, /z-\[70\]/);

  assert.match(orders, /<AdminGlassSelect/);
  assert.doesNotMatch(orders, /<select\b/);
  assert.match(payments, /<AdminGlassSelect/);
  assert.doesNotMatch(payments, /<select\b/);
  assert.match(refunds, /<AdminGlassSelect/);
  assert.doesNotMatch(refunds, /<select\b/);
});
