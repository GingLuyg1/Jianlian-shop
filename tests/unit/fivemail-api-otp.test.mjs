import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  buildJianlianOtpProxyUrl,
  computeFivemailRetailPrice,
  extractFivemailSeparatorFromNote,
  formatFivemailDeliveryLine,
  getFivemailMarkupUsd,
  isInstagramFivemailService,
  normalizeFivemailSeparator,
} from "../../lib/providers/fivemail/pricing.mjs";
import {
  extractOtpCodeFromInboxMailList,
  isFivemailInboxViewerUrl,
} from "../../lib/providers/fivemail/inbox-otp-extractor.mjs";
import {
  buildOrderSuccessGuide,
  resolveTutorialForOrderProduct,
} from "../../lib/orders/order-success-guide.mjs";
import { discoverSupplierProvider } from "../../lib/providers/core/supplier-router-core.mjs";

function readSource(relativePath) {
  return readFileSync(new URL(`../../${relativePath}`, import.meta.url), "utf8");
}

test("5mail pricing keeps Instagram at base price (+0 U) and applies +0.01 U for all other services without float drift", () => {
  assert.equal(isInstagramFivemailService("instagram"), true);
  assert.equal(isInstagramFivemailService("g_api_instagram"), true);
  assert.equal(isInstagramFivemailService("GMAIL_INS"), true);
  assert.equal(isInstagramFivemailService("ins"), true);
  assert.equal(isInstagramFivemailService("g_api_chatgpt", "ChatGPT / OpenAI"), false);

  assert.equal(getFivemailMarkupUsd("g_api_instagram"), 0);
  assert.equal(getFivemailMarkupUsd("g_api_chatgpt"), 0.01);
  assert.equal(getFivemailMarkupUsd("g_api_claude"), 0.01);

  // Ins: 0.05 + 0 = 0.05 U * 6.7 = 0.335 -> ceil to cent = 0.34 CNY
  const insAt67 = computeFivemailRetailPrice({
    upstreamPriceUsd: 0.05,
    serviceCode: "instagram",
    serviceName: "Instagram (Ins)",
    usdtCnyRate: 6.7,
  });
  assert.equal(insAt67.markupUsd, 0);
  assert.equal(insAt67.sellPriceUsd, 0.05);
  assert.equal(insAt67.sellPriceCny, 0.34);
  assert.equal(insAt67.isInstagram, true);

  // Ins: 0.05 + 0 = 0.05 U * 6.8 = 0.34 CNY
  const insAt68 = computeFivemailRetailPrice({
    upstreamPriceUsd: 0.05,
    serviceCode: "instagram",
    serviceName: "Instagram (Ins)",
    usdtCnyRate: 6.8,
  });
  assert.equal(insAt68.sellPriceUsd, 0.05);
  assert.equal(insAt68.sellPriceCny, 0.34);

  // Other: 0.045 + 0.01 = 0.055 U * 6.8 = 0.374 -> ceil to cent = 0.38 CNY
  const claude = computeFivemailRetailPrice({
    upstreamPriceUsd: 0.045,
    serviceCode: "claude",
    serviceName: "Claude (Anthropic)",
    usdtCnyRate: 6.8,
  });
  assert.equal(claude.markupUsd, 0.01);
  assert.equal(claude.sellPriceUsd, 0.055);
  assert.equal(claude.sellPriceCny, 0.38);
  assert.equal(claude.isInstagram, false);

  // Other at 6.7: 0.055 * 6.7 = 0.3685 -> ceil to cent = 0.37 CNY
  const claudeAt67 = computeFivemailRetailPrice({
    upstreamPriceUsd: 0.045,
    serviceCode: "claude",
    serviceName: "Claude (Anthropic)",
    usdtCnyRate: 6.7,
  });
  assert.equal(claudeAt67.sellPriceCny, 0.37);
});

test("5mail delivery format uses Jianlian proxy URL and validates separators", () => {
  assert.equal(normalizeFivemailSeparator("----"), "----");
  assert.equal(normalizeFivemailSeparator("|"), "|");
  assert.equal(normalizeFivemailSeparator("DROP TABLE"), "----");
  assert.equal(extractFivemailSeparatorFromNote("分隔符: |"), "|");
  assert.equal(extractFivemailSeparatorFromNote(""), "----");

  const proxyUrl = buildJianlianOtpProxyUrl("abcdef0123456789abcdef0123456789");
  assert.equal(proxyUrl, "https://www.jianlian.shop/api/otp/abcdef0123456789abcdef0123456789");

  const line = formatFivemailDeliveryLine({
    email: "alice@gmail.com",
    publicToken: "abcdef0123456789abcdef0123456789",
    separator: "----",
  });
  assert.equal(line, "alice@gmail.com----https://www.jianlian.shop/api/otp/abcdef0123456789abcdef0123456789");
  assert.doesNotMatch(line, /mailsapi\.com|token=/i);
});

test("5mail supplier router, proxy gateway, migration, and UI contracts enforce security boundaries", () => {
  const cap = discoverSupplierProvider("fivemail");
  assert.equal(cap.supplier, "fivemail");
  assert.equal(cap.capabilities.purchase, true);

  const migration = readSource("supabase/migrations/20261207200000_fivemail_api_otp_system.sql");
  assert.match(migration, /create table if not exists public\.fivemail_services/);
  assert.match(migration, /create table if not exists public\.api_otp_mailboxes/);
  assert.match(migration, /revoke all on table public\.api_otp_mailboxes from public, anon, authenticated/i);

  const bindingMigration = readSource("supabase/migrations/20261207221500_fivemail_order_binding_freeze.sql");
  assert.match(bindingMigration, /create_order_with_item/);
  assert.match(bindingMigration, /''xingxuan'', ''didipifa'', ''fivemail''/);
  assert.match(bindingMigration, /release_order_inventory/);
  assert.match(bindingMigration, /ACL_OR_SECDEF_DRIFT/);

  const categoryMigration = readSource("supabase/migrations/20261207224500_fivemail_null_category_compatibility.sql");
  assert.match(categoryMigration, /Product category is unavailable/);
  assert.match(categoryMigration, /API 接码专区/);
  assert.match(categoryMigration, /FIVEMAIL_CAT_ACL_OR_SECDEF_DRIFT/);

  const fulfillment = readSource("lib/providers/fivemail/fulfillment.ts");
  assert.match(fulfillment, /rpc\("claim_supplier_fulfillment"/);
  assert.match(fulfillment, /rpc\("record_supplier_fulfillment_outcome"/);
  assert.doesNotMatch(fulfillment, /claim_supplier_fulfillment_request|complete_supplier_fulfillment_request/);

  const proxyRoute = readSource("app/api/otp/[token]/route.ts");
  assert.match(proxyRoute, /PUBLIC_TOKEN_PATTERN/);
  assert.match(proxyRoute, /UPSTREAM_MIN_POLL_INTERVAL_MS/);
  assert.doesNotMatch(proxyRoute, /upstream_uid\s*:/);

  const ordersRoute = readSource("app/api/api-otp/orders/route.ts");
  assert.match(ordersRoute, /\.eq\("user_id", user\.id\)/);
  const mailboxSelectMatch = ordersRoute.match(/from\("api_otp_mailboxes"\)\s*\.select\(([\s\S]*?)\)/);
  assert.ok(mailboxSelectMatch, "api_otp_mailboxes select should exist");
  assert.doesNotMatch(mailboxSelectMatch[1], /upstream_uid|upstream_url/);

  const syncRoute = readSource("app/api/internal/fivemail/sync/route.ts");
  assert.match(syncRoute, /sku_title:/);
  assert.match(syncRoute, /combination_key:\s*skuCode/);
  assert.doesNotMatch(syncRoute, /\btitle:\s*`\$\{item\.name\}/);

  const workspace = readSource("components/api-otp/ApiOtpWorkspaceClient.tsx");
  assert.match(workspace, /api-otp-tab-switcher/);
  assert.match(workspace, /api-otp-tab-indicator/);
  assert.match(workspace, /api-otp-unified-header/);
  assert.match(workspace, /useSlidingIndicator/);
  assert.match(workspace, /useDynamicScrollFade/);
  assert.match(workspace, /detail-scroll-fade/);
  assert.doesNotMatch(workspace, /scroll-fade-y/);
  assert.match(workspace, /PaymentMethodSelect/);
  assert.match(workspace, /REQUIRED_AGREEMENT_TYPES/);
  assert.match(workspace, /document_version_id:\s*doc\.id/);
  assert.match(workspace, /content_hash:\s*doc\.content_hash/);
  assert.match(workspace, /placeholder="搜索商品、平台或规格"/);
  assert.doesNotMatch(workspace, /134\+ 原生 Gmail 接码/);
  assert.doesNotMatch(workspace, /1\. 选购 API 邮箱/);
  assert.doesNotMatch(workspace, /2\. 批量接码工作台/);
  assert.match(workspace, /api-otp-available-projects-badge/);
  assert.match(workspace, /items-stretch/);

  const apiOtpPage = readSource("app/api-otp/page.tsx");
  assert.match(apiOtpPage, /publicMainPanelHeightClassName/);

  const apiDocs = readSource("components/docs/ApiDocsClient.tsx");
  assert.match(apiDocs, /JianlianBrandLockup/);
  assert.match(apiDocs, /id:\s*"api-otp-proxy"/);
  assert.match(apiDocs, /\/api\/otp\//);

  const seed = readSource("lib/providers/fivemail/catalog-seed.ts");
  assert.doesNotMatch(seed, /label:\s*"[^"]*万能通用/);
  assert.match(seed, /哈基米/);
  assert.match(seed, /哈吉米/);
  assert.match(seed, /"ins"/);
  assert.match(seed, /"fb"/);
  assert.match(seed, /code:\s*"g_api_claude"/);
  assert.match(seed, /code:\s*"g_api_chatgpt"/);
  assert.match(seed, /code:\s*"g_api_instagram"/);
  assert.match(seed, /code:\s*"g_api_mail"/);
  const allGapiCodes = Array.from(seed.matchAll(/(?:code:\s*"|\[\s*")(g_api_[a-z0-9_]+)"/g), (m) => m[1]);
  assert.equal(allGapiCodes.length, 134, `expected 134 real 5mail g_api_* codes, got ${allGapiCodes.length}`);
  assert.equal(new Set(allGapiCodes).size, 134, "all 134 g_api_* codes must be unique");

  const orderSuccessPage = readSource("app/order-success/page.tsx");
  assert.match(orderSuccessPage, /\/api-otp\?tab=workbench&order=/);
  const orderPaymentHook = readSource("hooks/payment/useOrderPayment.ts");
  assert.match(orderPaymentHook, /\/api-otp\?tab=workbench&order=/);
  assert.match(workspace, /api-otp-auto-import-banner/);
  assert.match(workspace, /\/api-otp\?tab=workbench&order=/);

  const dashboardSections = readSource("components/admin/dashboard/AdminDashboardSections.tsx");
  const dashboardCards = readSource("components/admin/dashboard/AdminDashboardMetricCards.tsx");
  assert.match(dashboardSections, /受邀请注册/);
  assert.match(dashboardSections, /buildPeriodDelta/);
  assert.match(dashboardCards, /linearGradient/);

  const sidebar = readSource("components/layout/PublicSidebar.tsx");
  const mobileMenu = readSource("components/layout/MobileMenu.tsx");
  const toolsPage = readSource("app/tools/page.tsx");
  assert.match(sidebar, /href:\s*"\/api-otp"/);
  assert.match(mobileMenu, /href:\s*"\/api-otp"/);
  assert.match(toolsPage, /id:\s*"api-otp"/);

  const guide = buildOrderSuccessGuide({
    orderNo: "JL2026120799",
    productName: "Instagram (Ins) · API 接码邮箱",
    productSlug: "api-otp-gmail-service",
    deliveryType: "automatic",
  });
  assert.equal(guide.tiles.length, 0);
  assert.match(orderSuccessPage, /接码工作台/);
  assert.match(orderSuccessPage, /formatOrderDisplayProductName/);

  const fivemailFulfillmentSrc = readSource("lib/providers/fivemail/fulfillment.ts");
  assert.match(fivemailFulfillmentSrc, /autoRefundOrderToBalance/);
  assert.match(fivemailFulfillmentSrc, /FIVEMAIL_PARTIAL_OUT_OF_STOCK_REFUNDED/);
});


test("5mail inbox viewer URL detection and OTP extraction handle AnyMail /api/get-mail payloads", () => {
  assert.equal(isFivemailInboxViewerUrl("https://gapi.mailsapi.com/inbox/list?uid=abc123"), true);
  assert.equal(isFivemailInboxViewerUrl("https://gapi.mailsapi.com/api/get-mail?uid=abc123"), true);
  assert.equal(isFivemailInboxViewerUrl("https://gapi.mailsapi.com/api/code/fetch?uid=abc123"), false);
  assert.equal(isFivemailInboxViewerUrl(null), false);

  assert.equal(extractOtpCodeFromInboxMailList([]), null);

  const extractedEn = extractOtpCodeFromInboxMailList([
    {
      from: "alerts@notify.jianlian.shop",
      subject: "Your verification code is 739481",
      text: "Hello, Your verification code is: 739481. Or click https://example.com/confirm?token=abc123",
      date: 1796691161000,
    },
  ]);
  assert.equal(extractedEn?.code, "739481");
  assert.equal(extractedEn?.from, "alerts@notify.jianlian.shop");
  assert.equal(extractedEn?.subject, "Your verification code is 739481");
  assert.match(extractedEn?.snippet ?? "", /739481/);
  assert.equal(extractedEn?.verifyUrl, "https://example.com/confirm?token=abc123");

  const extractedZh = extractOtpCodeFromInboxMailList([
    {
      from: "noreply@example.com",
      subject: "登录安全验证",
      text: "您好，2026年登录验证码为：582914，5分钟内有效。",
      date: 1796691162000,
    },
    {
      from: "old@example.com",
      subject: "Older code 111111",
      text: "Old code 111111",
      date: 1796691100000,
    },
  ]);
  assert.equal(extractedZh?.code, "582914");
  assert.match(extractedZh?.snippet ?? "", /582914/);
  assert.equal(extractedZh?.verifyUrl, null);

  const extractedLink = extractOtpCodeFromInboxMailList([
    {
      from: "auth@example.com",
      subject: "Confirm your sign in",
      html: '<p>Click <a href="https://example.com/auth/verify?token=xyz987">here</a> to sign in.</p>',
      date: 1796691163000,
    },
  ]);
  assert.equal(extractedLink?.code, "https://example.com/auth/verify?token=xyz987");
  assert.equal(extractedLink?.verifyUrl, "https://example.com/auth/verify?token=xyz987");

  const clientSrc = readSource("lib/providers/fivemail/client.ts");
  assert.match(clientSrc, /\/api\/get-mail/);
  assert.match(clientSrc, /isFivemailInboxViewerUrl/);
  assert.match(clientSrc, /fetchFivemailLatestMailSummary/);
  const proxySrc = readSource("app/api/otp/[token]/route.ts");
  assert.match(proxySrc, /upstream_url/);
  assert.match(proxySrc, /verify_url/);
  const pollSrc = readSource("app/api/api-otp/orders/[orderNo]/poll/route.ts");
  assert.match(pollSrc, /upstream_url/);
  assert.match(pollSrc, /mailSummaries/);
  const ordersSrc = readSource("app/api/api-otp/orders/route.ts");
  assert.match(ordersSrc, /latestMail/);
  const workspaceSrc = readSource("components/api-otp/ApiOtpWorkspaceClient.tsx");
  assert.match(workspaceSrc, /api-otp-mail-summary/);
  assert.match(workspaceSrc, /打开确认链接/);
});

test("API OTP products are decoupled from Google/region tutorials across order guides, delivery cards, and payment links", () => {
  assert.equal(resolveTutorialForOrderProduct("API 原生 Gmail 接码邮箱"), null);
  assert.equal(resolveTutorialForOrderProduct("api-otp-gmail-service"), null);
  assert.equal(resolveTutorialForOrderProduct("Google Gmail 成品老号")?.href, "/tutorials?topic=google-region");

  const deliverySrc = readSource("components/account/orders/SecureOrderDelivery.tsx");
  assert.match(deliverySrc, /api\[\\s-\]\?otp\|api\\s\*原生\|接码\|fivemail/);
  const paymentHookSrc = readSource("hooks/payment/useOrderPayment.ts");
  assert.match(paymentHookSrc, /if \(isApiOtpOrder \|\| \/api\[\\s-\]\?otp\|api\\s\*原生\|接码\|fivemail\/\.test\(haystack\)\)/);
});

test("API OTP cart UI, live stock badge, global topbar persistence, smart sidebar scroll, and unified scroll-fade animations are wired", () => {
  const workspaceSrc = readSource("components/api-otp/ApiOtpWorkspaceClient.tsx");
  assert.doesNotMatch(workspaceSrc, /项原生 Gmail 接码/);
  assert.doesNotMatch(workspaceSrc, /单价 \/ 个/);
  assert.doesNotMatch(workspaceSrc, /api-otp-workbench-metrics/);
  assert.match(workspaceSrc, /api-otp-available-projects-badge/);
  assert.match(workspaceSrc, /animate-ping/);
  assert.match(workspaceSrc, /api-otp-cart-button/);
  assert.match(workspaceSrc, /api-otp-cart-badge/);
  assert.match(workspaceSrc, /结算下单 · \{checkoutItemCount\}项 · \{checkoutTotalQty\}个 · ¥\{estimatedTotalCny\}/);
  assert.match(workspaceSrc, /grid-cols-\[7fr_3fr\]/);
  assert.match(workspaceSrc, /emailAutoFilledRef/);
  assert.match(workspaceSrc, /modal-scroll-fade/);
  assert.match(workspaceSrc, /aria-required="true"/);

  const apiOtpPageSrc = readSource("app/api-otp/page.tsx");
  assert.doesNotMatch(apiOtpPageSrc, /正在加载 API 邮箱接码专区/);
  assert.match(apiOtpPageSrc, /lg:max-w-\[1490px\]/);

  const rootLayoutSrc = readSource("app/layout.tsx");
  assert.match(rootLayoutSrc, /StorefrontGlobalProviders/);

  const publicLayoutSrc = readSource("components/layout/PublicLayout.tsx");
  assert.match(publicLayoutSrc, /一站式数字商品服务/);

  const mobileMenuSrc = readSource("components/layout/MobileMenu.tsx");
  assert.doesNotMatch(mobileMenuSrc, /StorefrontLocaleToggle/);

  const promoSrc = readSource("app/promotion/page.tsx");
  assert.match(promoSrc, /待结算 \(72h\)/);
  assert.doesNotMatch(promoSrc, /冻结待结算 \(72h\)/);

  const ticketServerSrc = readSource("lib/tickets/server.ts");
  assert.match(ticketServerSrc, /sanitizeTicketForCustomer/);
  assert.match(ticketServerSrc, /deletedByUser: true/);
  assert.match(ticketServerSrc, /originalContent:/);

  const sidebarSrc = readSource("components/layout/PublicSidebar.tsx");
  assert.match(sidebarSrc, /computeSmartSidebarScrollTop/);
  assert.match(sidebarSrc, /prefetchApiOtpCatalog/);

  const globalsCss = readSource("app/globals.css");
  assert.match(globalsCss, /@property --scroll-fade-top/);
  assert.match(globalsCss, /@property --scroll-fade-bottom/);
  assert.match(globalsCss, /\.modal-scroll-fade/);

  const checkoutSrc = readSource("app/api/api-otp/checkout/route.ts");
  assert.match(checkoutSrc, /getCachedFivemailBalance/);
  assert.match(checkoutSrc, /FIVEMAIL_UPSTREAM_BALANCE_LOW/);
});
