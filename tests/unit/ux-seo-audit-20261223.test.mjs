import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  isHiddenCatalogCarrierProduct,
  isHiddenCatalogCarrierSlug,
} from "../../lib/seo/hidden-carrier-guard.mjs";

const root = process.cwd();
const read = (relPath) => fs.readFileSync(path.join(root, relPath), "utf8");

test("[Audit-1 & 7 & 8] Catalog toolbar wraps cleanly without right overflow, gift-card labels wrap cleanly, and placeholders/tutorials tabs avoid clipping", () => {
  const mall = read("components/products/SupabaseMallContent.tsx");
  const allProducts = read("components/products/AllProductsContent.tsx");
  const tutorialsPage = read("app/tutorials/page.tsx");
  const requiredTutorial = read("components/account/RequiredReadingTutorial.tsx");

  // 1. Toolbar never uses xl:flex-nowrap that clipped sort dropdown at 1280px, and sort menu anchors right-0 so mobile never clips
  assert.doesNotMatch(mall, /flex-wrap items-center gap-2 xl:flex-nowrap/);
  assert.match(mall, /flex w-full min-w-0 flex-wrap items-center gap-2/);
  assert.match(mall, /absolute right-0 top-\[calc\(100%\+8px\)\] w-52 max-w-\[calc\(100vw-32px\)\] origin-top-right/);

  // 7. Desktop secondary category labels render naturally without single-line HoverMarqueeText clipping
  assert.match(mall, /whitespace-normal break-words text-left text-xs font-semibold/);

  // 8. Shortened search placeholders + non-clipping tutorials filter tablist
  assert.match(mall, /placeholder="搜索商品或规格"/);
  assert.match(allProducts, /"搜索商品、国家或平台"/);
  assert.match(tutorialsPage, /placeholder="搜索教程关键词"/);
  assert.match(requiredTutorial, /className="flex flex-wrap items-center justify-between gap-3"/);
  assert.match(requiredTutorial, /pr-1\.5/);
});

test("[Audit-2] Floating live-chat bubble stays strictly inside viewport safe area and reserves mobile bottom checkout clearance", () => {
  const widget = read("components/support/LiveChatBubbleWidget.tsx");
  assert.match(widget, /const DOCK_HIDDEN_OFFSET = 0;/);
  assert.match(widget, /const DOCK_REVEAL_INSET = 18;/);
  assert.match(widget, /viewportWidth < 768 \? 116 : 44/);
  assert.match(widget, /right: `\$\{DOCK_REVEAL_INSET\}px`/);
  assert.match(widget, /href="\/tickets"/);
});

test("[Audit-3] Modal product detail downgrades heading to <h2> while category & all-products routes wire ?p= product metadata with canonical /products/<slug>", () => {
  const detailCard = read("components/checkout/CheckoutProductDetailCard.tsx");
  const helpers = read("lib/seo/catalog-page-helpers.ts");

  assert.match(detailCard, /isModal \?\s*\(\s*<h2\b[\s\S]*?\)\s*:\s*\(\s*<h1\b/);
  assert.match(helpers, /export async function buildModalProductOverrideMetadata/);

  for (const rel of [
    "app/products/sim-cards/page.tsx",
    "app/en/products/sim-cards/page.tsx",
    "app/products/ai-membership/page.tsx",
    "app/en/products/ai-membership/page.tsx",
    "app/products/gift-cards/page.tsx",
    "app/en/products/gift-cards/page.tsx",
    "app/products/all/page.tsx",
    "app/en/products/all/page.tsx",
  ]) {
    const src = read(rel);
    assert.match(src, /params\?\.p/, `${rel} must forward ?p= to metadata generation`);
  }
});

test("[Audit-4] /products/sim-cards & /en/products/sim-cards mount collapsible guide & 5-item FAQ below list with matching FAQPage JSON-LD and zero heroIntro", () => {
  const zhSim = read("app/products/sim-cards/page.tsx");
  const enSim = read("app/en/products/sim-cards/page.tsx");
  const simContent = read("lib/seo/sim-cards-content.ts");
  const simFooter = read("components/products/SimCardsSeoFooterSection.tsx");

  assert.doesNotMatch(zhSim, /heroIntro=/);
  assert.doesNotMatch(enSim, /heroIntro=/);
  assert.match(zhSim, /bottomSeoNode=\{<SimCardsSeoFooterSection locale="zh-CN" \/>\}/);
  assert.match(enSim, /bottomSeoNode=\{<SimCardsSeoFooterSection locale="en" \/>\}/);
  assert.match(enSim, /buildSimCardsFaqPageJsonLd\("en"\)/);
  assert.match(simContent, /export function buildSimCardsFaqPageJsonLd/);
  assert.match(simFooter, /SIM_CARDS_FAQ_ITEMS/);
  assert.match(simFooter, /SIM_CARDS_FAQ_ITEMS_EN/);
  assert.match(simFooter, /<details\b/);
});

test("[Audit-5] /products/ai-membership bilingual metadata only advertises live in-stock brands (ChatGPT, Claude, Gemini, Muse) with zero Grok/Midjourney/Cursor", () => {
  const seoContent = read("lib/seo/catalog-seo-content.ts");
  const aiBlock = seoContent.slice(
    seoContent.indexOf('"ai-membership": {'),
    seoContent.indexOf('"digital-accounts": {')
  );
  assert.match(aiBlock, /ChatGPT/);
  assert.match(aiBlock, /Claude/);
  assert.match(aiBlock, /Gemini/);
  assert.match(aiBlock, /Muse/);
  assert.doesNotMatch(aiBlock, /Grok|Midjourney|Cursor/i);
});

test("[Audit-6] /tickets hosts Ticket Center, /faq renders true SSR FAQ + FAQPage JSON-LD with legacy query redirects, and nav/robots/sitemap are synchronized", () => {
  const faqPage = read("app/faq/page.tsx");
  const faqLayout = read("app/faq/layout.tsx");
  const faqClient = read("components/support/FaqCenterClient.tsx");
  const faqContent = read("lib/seo/faq-content.ts");
  const ticketsPage = read("app/tickets/page.tsx");
  const ticketsLayout = read("app/tickets/layout.tsx");
  const sidebar = read("components/layout/PublicSidebar.tsx");
  const mobileMenu = read("components/layout/MobileMenu.tsx");
  const robots = read("app/robots.ts");
  const sitemap = read("app/sitemap.ts");

  assert.match(faqPage, /redirect\(/);
  assert.match(faqPage, /\/tickets/);
  assert.match(faqPage, /buildFaqPageJsonLd/);
  assert.match(faqLayout, /noIndex:\s*false/);
  assert.match(faqClient, /<details\b/);
  assert.match(faqClient, /href="\/tickets"/);
  assert.match(faqContent, /"@type": "FAQPage"/);

  assert.match(ticketsPage, /TicketsCenterClient/);
  assert.match(ticketsLayout, /noIndex:\s*true/);
  assert.match(ticketsLayout, /path:\s*"\/tickets"/);

  assert.match(sidebar, /label:\s*"常见问题",\s*href:\s*"\/faq"/);
  assert.match(sidebar, /label:\s*"工单中心",\s*href:\s*"\/tickets"/);
  assert.match(mobileMenu, /label:\s*"常见问题",\s*href:\s*"\/faq"/);
  assert.match(mobileMenu, /label:\s*"工单中心",\s*href:\s*"\/tickets"/);

  assert.match(robots, /"\/faq"/);
  assert.match(robots, /disallow:[\s\S]*"\/tickets"/);
  assert.match(sitemap, /path:\s*"\/faq"/);
});

test("[Audit-9] Home external secondary CTAs carry aria-label and PublicLayout omits hidden duplicate footer on immersiveHome", () => {
  const desktopHome = read("components/home/FlagshipHomeExperience.tsx");
  const mobileHome = read("components/home/FlagshipMobileHome.tsx");
  const publicLayout = read("components/layout/PublicLayout.tsx");

  const desktopLabels = desktopHome.match(/aria-label=\{`\$\{slot\.ctaLabel\}（\$\{slot\.domainLabel \|\| slot\.badge\}）`\}/g) ?? [];
  const mobileLabels = mobileHome.match(/aria-label=\{`\$\{slot\.ctaLabel\}（\$\{slot\.domainLabel \|\| slot\.badge\}）`\}/g) ?? [];
  assert.equal(desktopLabels.length, 2, "Desktop home partner cards must have aria-label on both visual link and bottom CTA");
  assert.equal(mobileLabels.length, 2, "Mobile home partner cards must have aria-label on both visual link and bottom CTA");

  assert.match(publicLayout, /\{!immersiveHome \? \(/);
  assert.doesNotMatch(publicLayout, /immersiveHome && "!hidden md:!hidden"/);
});

test("[Audit-10] Full-site inspection fixes: api-docs mobile wrap, tickets anon safety, api-otp unchecked agreement, mobile menu aria-label, legacy logo fallback, auth single h1, recharge placeholder & cookie-free SEO reads", () => {
  const apiDocsCss = read("components/docs/ApiDocsGlass.module.css");
  const apiDocsClient = read("components/docs/ApiDocsClient.tsx");
  const ticketsClient = read("components/support/TicketsCenterClient.tsx");
  const apiOtpClient = read("components/api-otp/ApiOtpWorkspaceClient.tsx");
  const mobileMenu = read("components/layout/MobileMenu.tsx");
  const productUi = read("components/products/product-ui.ts");
  const authScreen = read("components/auth/AuthScreen.tsx");
  const recharge = read("components/account/AccountRechargeContent.tsx");
  const forgotPwd = read("app/forgot-password/page.tsx");
  const productDetailPage = read("app/products/[id]/page.tsx");
  const seo = read("lib/seo.ts");

  assert.match(apiDocsCss, /overflow-x:\s*clip/);
  assert.match(apiDocsClient, /min-w-0/);

  assert.match(ticketsClient, /hasSupabaseConfig\(\)/);

  assert.match(apiOtpClient, /const \[agreedToTerms, setAgreedToTerms\] = useState\(false\);/);

  assert.match(mobileMenu, /aria-label="打开导航菜单"/);

  assert.match(productUi, /jianlian-brand-logo\.png/);
  assert.match(productUi, /jianlian-brand-logo-v2\.png/);
  assert.match(productDetailPage, /resolveProductImageSrc\(/);

  assert.equal((authScreen.match(/<h1\b/g) ?? []).length, 1, "AuthScreen must render exactly one <h1> visible across all viewports");
  assert.match(authScreen, /aria-label="我已阅读并同意用户协议和隐私政策"/);
  assert.equal((forgotPwd.match(/<h1\b/g) ?? []).length, 1, "ForgotPasswordPage must expose a visible <h1>");

  assert.match(recharge, /placeholder="充值备注（选填）"/);

  assert.match(seo, /getSupabasePublicAnonClient/);
  assert.doesNotMatch(seo, /getSupabaseServerClient/);
  assert.match(seo, /isMetadataColumnOrPrivilegeError/);
});

test("[Audit-11] Review fixes: hidden carrier slug/product guard (incl. metadata=undefined), mobile sort ml-auto, /faq query allowlist & length cap, and legacy og:image v2 fallback", () => {
  // P1-1 Runtime behavior tests: slug blacklist & internal-* prefix
  for (const blockedSlug of [
    "temp-phone-5sim-service",
    "global-sms-verification",
    "api-otp-gmail-service",
    "api-otp-service",
    "account-recharge",
    "balance-recharge",
    "internal-test",
    "  INTERNAL-Billing-Probe  ",
    "Temp-Phone-5Sim-Service",
    encodeURIComponent("temp-phone-5sim-service"),
  ]) {
    assert.equal(
      isHiddenCatalogCarrierSlug(blockedSlug),
      true,
      `Expected carrier slug "${blockedSlug}" to be blocked`
    );
    assert.equal(
      isHiddenCatalogCarrierProduct({ slug: blockedSlug, metadata: undefined }),
      true,
      `Expected degraded product without metadata for "${blockedSlug}" to be blocked`
    );
  }

  // Metadata flags still block non-blacklisted slugs when metadata is present
  assert.equal(
    isHiddenCatalogCarrierProduct({ slug: "custom-carrier", metadata: { hidden_from_standard_catalog: true } }),
    true
  );
  assert.equal(
    isHiddenCatalogCarrierProduct({ slug: "custom-temp", metadata: { temp_phone_catalog: true } }),
    true
  );
  assert.equal(
    isHiddenCatalogCarrierProduct({ slug: "custom-otp", metadata: { api_otp_catalog: true } }),
    true
  );

  // Regular storefront products remain allowed even when metadata is undefined
  for (const regularSlug of ["giffgaff-sim-blank", "chatgpt-plus", "dig-apple-id-us", "sim-002"]) {
    assert.equal(isHiddenCatalogCarrierSlug(regularSlug), false);
    assert.equal(isHiddenCatalogCarrierProduct({ slug: regularSlug, metadata: undefined }), false);
  }

  // P1-1 Source contract wiring across lib/seo.ts, catalog-page-helpers.ts & ProductSeoShell.tsx
  const seo = read("lib/seo.ts");
  const helpers = read("lib/seo/catalog-page-helpers.ts");
  const seoShell = read("components/products/ProductSeoShell.tsx");
  assert.match(seo, /export \{ isHiddenCatalogCarrierProduct, isHiddenCatalogCarrierSlug \}/);
  assert.match(helpers, /isHiddenCatalogCarrierSlug\(rawIdentifier\)/);
  assert.match(helpers, /isHiddenCatalogCarrierSlug\(toPublicProductSlug\(rawIdentifier\)\)/);
  assert.match(helpers, /if \(isHiddenCatalogCarrierProduct\(product\)\)/);
  assert.match(seoShell, /isHiddenCatalogCarrierProduct/);

  // P1-2 Mobile sort wrapper keeps ml-auto so right-0 w-52 never clips left on 360px/390px narrow screens
  const mall = read("components/products/SupabaseMallContent.tsx");
  assert.match(mall, /className=\{cn\("relative z-30 shrink-0", isMobile && "ml-auto"\)\}/);

  // P2-1 /faq 307 redirect strictly filters LEGACY_TICKET_QUERY_KEYS allowlist and caps value length at 200
  const faqPage = read("app/faq/page.tsx");
  assert.match(faqPage, /const MAX_LEGACY_QUERY_VALUE_LENGTH = 200;/);
  assert.match(faqPage, /for \(const key of LEGACY_TICKET_QUERY_KEYS\)/);
  assert.match(faqPage, /\.slice\(0, MAX_LEGACY_QUERY_VALUE_LENGTH\)/);
  assert.doesNotMatch(faqPage, /Object\.entries\(params/);

  // P2-2 Legacy logo path mapped to v2 in og:image helpers
  assert.match(helpers, /product\.image_url\?\.trim\(\) === "\/assets\/jianlian-brand-logo\.png"/);
  assert.match(helpers, /"\/assets\/jianlian-brand-logo-v2\.png"/);
  assert.match(seo, /trimmedImage === "\/assets\/jianlian-brand-logo\.png"/);
});
