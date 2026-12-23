import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const read = (rel) => readFileSync(join(process.cwd(), rel), "utf8");

test("Checkout payment method select merges USDT into one card for 2x2 grid defaulting to BEP20", () => {
  const src = read("components/checkout/CheckoutPaymentMethodSelect.tsx");
  assert.match(src, /shortLabel:\s*"USDT"/);
  assert.match(src, /isUsdtGroup:\s*true/);
  assert.doesNotMatch(src, /shortLabel:\s*"USDT · TRC"/);
  assert.doesNotMatch(src, /fullRow:\s*true/);
  assert.match(src, /isMethodAvailable\("usdt_bep20"\)\s*\?\s*"usdt_bep20"/);
});

test("Recharge USDT chain switch preserves original expires_at atomically and never blanks UI on client", () => {
  const routeSrc = read("app/api/recharges/[rechargeNo]/switch-usdt-chain/route.ts");
  assert.match(routeSrc, /p_expires_at:\s*originalExpiresAt/);
  assert.match(routeSrc, /expiresAt:\s*originalExpiresAt/);
  assert.match(routeSrc, /createdAt:\s*originalCreatedAt/);
  assert.match(routeSrc, /recharge:\s*newRow\s*\?\s*normalizeRechargeRow/);

  const hookSrc = read("hooks/payment/useRechargePayment.ts");
  assert.match(hookSrc, /switchedRechargeNo/);
  assert.doesNotMatch(hookSrc, /oldRechargeClosed\s*=\s*true[\s\S]*?setRecharge\(null\)/);
});

test("Sidebar uses frameless transparent brand header (-5% scale) and warm ceramic nav card border", () => {
  const css = read("components/layout/PublicSidebarGlass.module.css");
  assert.match(css, /\.brandCard\s*\{[^}]*border:\s*none;[^}]*background:\s*transparent;/);
  assert.match(css, /\.navCard\s*\{[^}]*border:\s*1px solid #ead8c8/);

  const sidebar = read("components/layout/PublicSidebar.tsx");
  assert.match(sidebar, /JianlianBrandLockup\s+iconSize=\{39\}\s+fontSize=\{27\}/);
});

test("Homepage balance card sweeps every 6s and resets timer on hover; affiliate card has upgraded chart panel", () => {
  const home = read("components/home/FlagshipHomeExperience.tsx");
  const css = read("components/home/FlagshipHomeExperience.module.css");
  assert.match(home, /6000/);
  assert.match(home, /handleBalanceCardPointerEnter/);
  assert.match(home, /handleBalanceCardPointerLeave/);
  assert.match(home, /metalBalanceCardAutoSweep/);
  assert.match(css, /@keyframes metal-balance-card-sheen/);
  assert.match(home, /佣金成长曲线/);
  assert.match(home, /专属链接自动锁客/);
});


test("Storefront ceramic relief background uses continuous damped Catmull-Rom scroll gliding on home without React re-renders or CSS transition fighting", () => {
  const bgTsx = read("components/layout/StorefrontCeramicReliefBg.tsx");
  const bgCss = read("components/layout/StorefrontCeramicReliefBg.module.css");

  assert.match(bgTsx, /sampleCatmullRom/);
  assert.match(bgTsx, /interpolatePoseSet/);
  assert.match(bgTsx, /data-scroll-mode=\{isHome \? "continuous" : "route"\}/);
  assert.match(bgTsx, /window\.requestAnimationFrame\(tick\)/);
  assert.match(bgTsx, /Math\.exp\(-dt \* smoothing\)/);
  assert.doesNotMatch(bgTsx, /setHomeSectionIndex/);
  assert.match(bgCss, /\.backdrop\[data-scroll-mode="continuous"\]\s+\.node\s*\{\s*transition:\s*none;/);
  assert.match(bgCss, /\.node\s*\{[^}]*will-change:\s*transform;/s);
});


test("Lightweight scale-free horizontal glide home <-> inner page & crisp deck transitions and animated brand lockup are wired", () => {
  const globals = read("app/globals.css");
  assert.match(globals, /@keyframes storefront-page-enter-from-home[\s\S]*?translate3d\(18px, 0, 0\)/);
  assert.match(globals, /\[data-returning-home="true"\][\s\S]*?translate3d\(14px, 0, 0\)/);
  assert.match(globals, /@keyframes storefront-home-enter[\s\S]*?translate3d\(-16px, 0, 0\)/);
  assert.match(globals, /\[data-home-exiting="true"\][\s\S]*?opacity:\s*0;/);
  assert.match(globals, /\[data-home-exited="true"\][\s\S]*?visibility:\s*hidden !important;/);
  assert.match(globals, /@keyframes storefront-page-enter-down[\s\S]*?translate3d\(12px, 0, 0\)/);
  assert.match(globals, /\[data-page-exiting="true"\][\s\S]*?opacity:\s*0\.42/);

  const sidebar = read("components/layout/PublicSidebar.tsx");
  const layout = read("components/layout/PublicLayout.tsx");
  assert.match(sidebar, /JianlianBrandLockup\s+iconSize=\{39\}\s+fontSize=\{27\}\s+animated/);
  assert.match(layout, /JianlianBrandLockup\s+iconSize=\{26\}\s+fontSize=\{19\}\s+animated/);
});

test("SKU selector adds edge-masked auto-scrolling labels, sold-out badge, and payment-style hover preselect motion", () => {
  const widgets = read("components/checkout/CheckoutProductWidgets.tsx");
  const marquee = read("components/ui/HoverMarqueeText.tsx");

  assert.match(marquee, /alwaysFadeEdges\?: boolean/);
  assert.match(marquee, /transparent 0%, #000 10px, #000 calc\(100% - 10px\), transparent 100%/);
  assert.match(widgets, /hoveredSkuId/);
  assert.match(widgets, /data-preselected=\{preselected \? "true" : undefined\}/);
  assert.match(widgets, /data-testid="sku-sold-out-badge"/);
  assert.match(widgets, /已售罄/);
  assert.match(widgets, /<HoverMarqueeText[\s\S]*?alwaysFadeEdges/);
});

test("Homepage hero coverflow side cards are clickable via flat hit-testing and home navigation avoids heavy layer stalls", () => {
  const heroCss = read("components/home/FlagshipHomeExperience.module.css");
  const heroTsx = read("components/home/FlagshipHeroVariants.tsx");
  const transition = read("lib/motion/storefront-page-transition.ts");
  const homePage = `${read("app/page.tsx")}\n${read("components/home/HomePageClient.tsx")}`;
  const globals = read("app/globals.css");

  assert.match(heroCss, /\.coverflowStage\s*\{[^}]*transform-style:\s*flat;/s);
  assert.doesNotMatch(heroCss, /\.coverflowStage\s*\{[^}]*transform-style:\s*preserve-3d;/s);
  assert.match(heroTsx, /const selectSideCard = \(\) =>/);
  assert.match(heroTsx, /role=\{diff !== 0 && visible \? "button" : undefined\}/);
  assert.match(transition, /document\.documentElement\.dataset\.storefrontNavigating = "true"/);
  assert.match(homePage, /router\.prefetch\(route\)/);
  assert.doesNotMatch(globals, /\.storefront-home-enter\s*\{[^}]*will-change:/s);
});

test("Catalog recommended sort strictly follows admin sort_order before CTR tiebreaker", () => {
  const route = read("app/api/catalog/products/route.ts");
  const productOrderIdx = route.indexOf("const productOrder = (a.sort_order ?? 0) - (b.sort_order ?? 0);");
  const ctrDiffIdx = route.indexOf("const ctrDiff = resolveProductCtrScore(b, ctrByToken) - resolveProductCtrScore(a, ctrByToken);");
  assert.ok(productOrderIdx > 0, "productOrder check should exist");
  assert.ok(ctrDiffIdx > 0, "ctrDiff tiebreaker should exist");
  assert.ok(productOrderIdx < ctrDiffIdx, "Admin sort_order must take precedence over CTR score");
});

test("Inner storefront page widths align with Account Center (1540px) and Catalog (calc(100%-130px)) baselines", () => {
  const tickets = read("components/support/TicketsCenterClient.tsx");
  const faqCenter = read("components/support/FaqCenterClient.tsx");
  const tools = read("app/tools/page.tsx");
  const recharge = read("components/account/AccountRechargeContent.tsx");
  const promotion = read("app/promotion/page.tsx");
  const allProducts = read("components/products/AllProductsContent.tsx");
  const tutorialsCss = read("components/account/TutorialsGlass.module.css");

  assert.match(tickets, /max-w-\[1540px\]/);
  assert.doesNotMatch(tickets, /max-w-\[1490px\]/);
  assert.match(faqCenter, /max-w-\[1540px\]/);
  assert.doesNotMatch(faqCenter, /max-w-\[1490px\]/);
  assert.match(tools, /max-w-\[1540px\]/);
  assert.doesNotMatch(tools, /max-w-\[1490px\]/);
  assert.match(recharge, /max-w-\[1540px\]/);
  assert.doesNotMatch(recharge, /max-w-\[1510px\]/);
  assert.match(promotion, /max-w-\[1540px\]/);
  assert.doesNotMatch(promotion, /max-w-\[1490px\]/);

  assert.match(allProducts, /lg:mx-auto lg:h-\[calc\(100dvh-84px\)\] lg:w-\[calc\(100%-130px\)\]/);
  assert.match(tutorialsCss, /width:calc\(100% - 130px\)/);
});
