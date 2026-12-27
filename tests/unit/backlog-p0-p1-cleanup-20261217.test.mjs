import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { sortTempPhoneCatalogOffers } from "../../lib/providers/fivesim/pricing.mjs";
import {
  isRedirectStatus,
  MAX_FIVEMAIL_RESPONSE_BYTES,
  readBoundedResponseText,
} from "../../lib/providers/fivemail/http-guard.mjs";
import {
  CATALOG_DYNAMIC_PATTERNS,
  CATALOG_PHRASE_PAIRS,
} from "../../lib/i18n/dictionaries/catalog-products.ts";
import { DYNAMIC_EN_PATTERNS } from "../../lib/i18n/dynamic-patterns.ts";
import { CHECKOUT_PAYMENT_EN_MAP } from "../../lib/i18n/dictionaries/checkout-payment.ts";
import { ACCOUNT_PROMO_EN_MAP } from "../../lib/i18n/dictionaries/account-promo.ts";
import { FLAGSHIP_HOME_EN_MAP } from "../../lib/i18n/dictionaries/flagship-home.ts";
import { TOOLS_TUTORIALS_EN_MAP } from "../../lib/i18n/dictionaries/tools-tutorials.ts";
import { API_OTP_AND_DOCS_EN_MAP } from "../../lib/i18n/dictionaries/api-otp-docs.ts";
import { sanitizePostgrestFilterTerm } from "../../lib/security/postgrest-sanitize.ts";

const ROOT = path.resolve(new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

test("P0-1: sortTempPhoneCatalogOffers orders in-stock first, high rate first (>=5% gap), then lowest price first", () => {
  const sorted = sortTempPhoneCatalogOffers([
    { country: "usa", operator: "op1", stock: 20, rate: 80, sellPriceCny: 9.5 },
    { country: "uk", operator: "op2", stock: 10, rate: 82, sellPriceCny: 3.2 },
    { country: "de", operator: "op3", stock: 50, rate: 81, sellPriceCny: 5.0 },
    { country: "fr", operator: "op4", stock: 0, rate: 99, sellPriceCny: 1.0 },
    { country: "nl", operator: "op5", stock: 15, rate: 95, sellPriceCny: 12.0 },
  ]);

  assert.deepEqual(
    sorted.map((o) => o.country),
    ["nl", "uk", "de", "usa", "fr"]
  );
  const routeSrc = read("app/api/temp-phone/catalog/route.ts");
  assert.doesNotMatch(routeSrc, /a\.sellPriceCny\s*-\s*a\.sellPriceCny/);
  assert.match(routeSrc, /sortTempPhoneCatalogOffers/);
});

test("P0-2: gift-card-preview route is retired and next.config.js covers :path* noindex/no-store", () => {
  assert.equal(existsSync(path.join(ROOT, "app/order-success/gift-card-preview/page.tsx")), false);

  const nextCfg = read("next.config.js");
  for (const route of ["/checkout/:path*", "/payment/:path*", "/order-success/:path*"]) {
    assert.ok(nextCfg.includes(`"${route}"`), `Expected next.config.js headers to include ${route}`);
  }
  assert.equal(nextCfg.includes('"/preview"'), false, "Expected retired /preview header rule to be removed");
  assert.equal(nextCfg.includes('"/preview/:path*"'), false, "Expected retired /preview/:path* header rule to be removed");
});

test("P0-3: Steam fallback icon points to existing digital-steam.svg", () => {
  const helperSrc = read("components/checkout/checkout-helpers.ts");
  assert.doesNotMatch(helperSrc, /\/assets\/digital-steam\.jpg/);
  assert.match(helperSrc, /\/assets\/digital-steam\.svg/);
  assert.equal(existsSync(path.join(ROOT, "public/assets/digital-steam.svg")), true);
});

test("P0-4: high-conflict short CJK phrase pairs are removed and half-translated gibberish is prevented", () => {
  const forbiddenShortPairs = new Set(["单邮箱", "开头", "验证", "有效", "登录", "注册"]);
  for (const [zh] of CATALOG_PHRASE_PAIRS) {
    assert.equal(forbiddenShortPairs.has(zh), false, `High-conflict short pair "${zh}" must not be in CATALOG_PHRASE_PAIRS`);
  }

  // Dynamic UID prefix rule still works cleanly
  const uidRule = CATALOG_DYNAMIC_PATTERNS.find((r) => r.pattern.test("UID以1000开头"));
  assert.ok(uidRule, "Expected explicit UID prefix dynamic pattern");
  const m = "UID以1000开头".match(uidRule.pattern);
  assert.equal(uidRule.replace(m, (s) => s), "UID 1000x");

  // Translator rejects partial phrase replacements that still leave CJK characters
  const translatorSrc = read("lib/i18n/storefront-translator.ts");
  assert.match(translatorSrc, /if \(!replaced \|\| CJK_REGEX\.test\(result\)\)\s*\{\s*return original;\s*\}/);
});

test("P0-5 & P0-6: privacy deletion supports both 确认注销 and DELETE; global-error is bilingual", () => {
  const privacyPage = read("app/account/privacy/page.tsx");
  const privacyApi = read("app/api/account/privacy/route.ts");
  assert.match(privacyPage, /DELETE/);
  assert.match(privacyPage, /确认注销/);
  assert.match(privacyApi, /DELETE/);
  assert.match(privacyApi, /确认注销/);

  const globalError = read("app/global-error.tsx");
  assert.match(globalError, /jianlian_storefront_locale/);
  assert.match(globalError, /Something went wrong/);
  assert.match(globalError, /页面加载失败/);
});

test("P0-7: admin refunds search sanitizes PostgREST .or() filter term", () => {
  const routeSrc = read("app/api/admin/refunds/route.ts");
  assert.match(routeSrc, /sanitizePostgrestFilterTerm/);
  assert.match(routeSrc, /provider_order_no\.ilike\.\$\{orPattern\}/);
  assert.doesNotMatch(routeSrc, /provider_order_no\.ilike\.\$\{pattern\}/);

  assert.equal(sanitizePostgrestFilterTerm("abc,id.eq.1()"), "abc id.eq.1");
  assert.equal(sanitizePostgrestFilterTerm(",()\\*%_"), "");
});

test("P1-1, P1-2, P1-3, P1-4, P1-5, P1-7: performance, cache, responsive, visual & lint contracts", () => {
  const chat = read("components/support/LiveChatBubbleWidget.tsx");
  assert.match(chat, /hasLoadedOnceRef/);
  assert.match(chat, /requestAnimationFrame\(evaluateProximity\)/);
  assert.match(chat, /cancelAnimationFrame\(rafId\)/);
  assert.doesNotMatch(chat, /\}, \[user, fetchTickets, hasLoadedOnce\]\)/);
  assert.doesNotMatch(chat, /\}, \[user, open, fetchTickets, hasLoadedOnce\]\)/);

  const flagship = read("components/home/FlagshipHomeExperience.tsx");
  assert.match(flagship, /function HeroVariantsWithLiveSms/);
  assert.match(flagship, /function MetalBalanceCardPreview/);
  assert.match(flagship, /function MobileHomeWithLiveState/);
  assert.match(flagship, /weavetok-logo\.webp/);
  assert.match(flagship, /naifu-cloud-logo\.webp/);

  const countsRoute = read("app/api/catalog/product-counts/route.ts");
  assert.match(countsRoute, /createSingletonTtlCache/);
  assert.match(countsRoute, /namespaces:\s*"catalog"/);
  assert.match(countsRoute, /public, max-age=15/);

  const dialog = read("components/ui/dialog.tsx");
  assert.match(dialog, /max-h-\[90dvh\][\s\S]*overflow-y-auto/);

  const hero = read("components/home/FlagshipHeroVariants.tsx");
  assert.match(hero, /w-full max-w-\[320px\]/);
  assert.match(hero, /w-full max-w-\[360px\]/);

  const refundsPage = read("app/account/refunds/page.tsx");
  assert.match(refundsPage, /AccountGlass\.module\.css/);
  assert.match(refundsPage, /backdrop-blur-xl/);

  const orderPayment = read("components/payment/OrderPaymentPage.tsx");
  assert.doesNotMatch(orderPayment, /rounded-3xl border border-\[#f0e4d8\] bg-white\/95/);

  const productUi = read("components/products/product-ui.ts");
  assert.match(productUi, /lg:max-w-\[1680px\]/);

  const middleware = read("middleware.ts");
  assert.doesNotMatch(middleware, /otf\|map\)\$/);
});

test("P1-6: storefront missing EN dictionaries & PublicSidebar single-node vertical label", () => {
  assert.equal(CHECKOUT_PAYMENT_EN_MAP["支付处理中"], "Processing Payment");
  assert.equal(CHECKOUT_PAYMENT_EN_MAP["等待区块确认"], "Awaiting Block Confirmations");
  assert.equal(ACCOUNT_PROMO_EN_MAP["订单售后"], "Order Support");
  assert.equal(ACCOUNT_PROMO_EN_MAP["待审核"], "Pending Review");
  assert.equal(ACCOUNT_PROMO_EN_MAP["余额退款"], "Balance Refund");
  assert.equal(FLAGSHIP_HOME_EN_MAP["全部分类"], "All Categories");
  assert.equal(FLAGSHIP_HOME_EN_MAP["热选单品速览"], "Popular Picks");
  assert.equal(TOOLS_TUTORIALS_EN_MAP["复制结果"], "Copy Result");
  assert.equal(API_OTP_AND_DOCS_EN_MAP["我的全球接码箱"], "My Global SMS Inbox");
  assert.equal(API_OTP_AND_DOCS_EN_MAP["取消秒退余额"], "Cancel & Refund");

  const dynamicHit = DYNAMIC_EN_PATTERNS.find((r) => r.pattern.test("等码 (3)"));
  assert.ok(dynamicHit);
  assert.equal(dynamicHit.replace("等码 (3)".match(dynamicHit.pattern), (s) => s), "Waiting (3)");

  const sidebar = read("components/layout/PublicSidebar.tsx");
  assert.doesNotMatch(sidebar, /<span>全<\/span><span>部<\/span>/);
  assert.match(sidebar, /drawerOpen \? "收起" : "全部分类"/);
});

test("P1-8: Bitrefill transitions fulfillment_requests out of PURCHASING on failure & 5mail enforces redirect/byte guards", async () => {
  const bitrefill = read("lib/providers/bitrefill/live-fulfillment.ts");
  assert.match(bitrefill, /async function recordBitrefillNonFulfilledOutcome/);
  assert.match(bitrefill, /if \(deliveryFailed\)/);
  assert.match(bitrefill, /if \(claimedRoot && !outcomeRecorded\)/);

  const fivemail = read("lib/providers/fivemail/client.ts");
  assert.equal((fivemail.match(/redirect:\s*"manual"/g) ?? []).length, 3);
  assert.equal((fivemail.match(/readBoundedResponseText/g) ?? []).length >= 3, true);

  assert.equal(isRedirectStatus(302), true);
  assert.equal(isRedirectStatus(307), true);
  assert.equal(isRedirectStatus(200), false);
  assert.equal(MAX_FIVEMAIL_RESPONSE_BYTES, 512 * 1024);

  const okRes = new Response(JSON.stringify({ code: 0, data: "ok" }), {
    status: 200,
    headers: { "content-length": "22" },
  });
  assert.equal(await readBoundedResponseText(okRes, 1024), '{"code":0,"data":"ok"}');

  const tooLargeByHeader = new Response("x".repeat(200), {
    status: 200,
    headers: { "content-length": "9999" },
  });
  await assert.rejects(
    () => readBoundedResponseText(tooLargeByHeader, 100),
    (err) => err?.code === "RESPONSE_TOO_LARGE"
  );

  const tooLargeByStream = new Response("a".repeat(256), { status: 200 });
  await assert.rejects(
    () => readBoundedResponseText(tooLargeByStream, 64),
    (err) => err?.code === "RESPONSE_TOO_LARGE"
  );
});

test("P2-1, P2-2, P2-3: retired daju runtime removed, dead files/deps cleaned, and code splitting enabled", () => {
  const router = read("lib/providers/core/supplier-router.ts");
  assert.doesNotMatch(router, /fulfillDajuOrderWithSupabase/);
  const routerCore = read("lib/providers/core/supplier-router-core.mjs");
  assert.doesNotMatch(routerCore, /\bdaju\s*:/);

  assert.equal(existsSync(path.join(ROOT, "lib/mock-data.ts")), false);
  assert.equal(existsSync(path.join(ROOT, "public/assets/og-cover.png")), false);

  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.dependencies["@netlify/plugin-nextjs"], undefined);
  assert.equal(pkg.dependencies["next-themes"], undefined);
  assert.equal(pkg.dependencies["typescript"], undefined);
  assert.equal(pkg.devDependencies["typescript"], "5.2.2");

  const detailCard = read("components/checkout/CheckoutProductDetailCard.tsx");
  assert.match(detailCard, /import dynamic from "next\/dynamic"/);
  assert.match(detailCard, /import\("@\/components\/checkout\/CheckoutInlineProductDetails"\)/);

  const translator = read("lib/i18n/storefront-translator.ts");
  assert.match(translator, /import\("\.\/dynamic-patterns"\)/);
  assert.match(translator, /hasTranslatedDomOnce/);
});

test("Dashboard finance overview delegates to authoritative /api/admin/finance/summary and cost-data excludes unpaid/closed orders", () => {
  const costData = read("app/api/admin/finance/cost-data/route.ts");
  assert.match(costData, /EFFECTIVE_PAID_PAYMENT_STATUSES/);
  assert.match(costData, /POSTGREST_CLOSED_ORDER_STATUS_LIST/);
  assert.match(costData, /isEffectivePaidOrder/);
  assert.match(costData, /\.in\("order_id",\s*ids\)/);

  const dashHook = read("hooks/admin/useAdminDashboard.ts");
  assert.match(dashHook, /\/api\/admin\/finance\/summary\?from=/);
  assert.match(dashHook, /authoritativeFinance/);
  assert.match(dashHook, /financeFeeConfig/);

  const widgets = read("components/admin/dashboard/AdminDashboardWidgets.tsx");
  assert.match(widgets, /feeConfig\?:\s*FinanceChannelFeeConfig\s*\|\s*null/);
  assert.match(widgets, /按单锁价/);
  assert.match(widgets, /feeConfig\?\.channels\?\.wechat\?\.buyerRate/);

  const adminPage = read("app/admin/page.tsx");
  assert.match(adminPage, /feeConfig=\{financeFeeConfig\}/);
});
