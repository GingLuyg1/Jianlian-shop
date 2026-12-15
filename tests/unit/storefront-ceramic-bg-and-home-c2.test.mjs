import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  HOME_PAGE_EXIT_DURATION_MS,
  STOREFRONT_PAGE_EXIT_DURATION_MS,
  isAnimatedStorefrontPagePath,
  isHomeStorefrontPath,
} from "../../lib/motion/storefront-page-transition.ts";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("B1 light ceramic relief background mounts persistently inside StorefrontGlobalProviders with static GPU layers and reduced-motion support", () => {
  const providers = read("components/layout/StorefrontGlobalProviders.tsx");
  const bgTsx = read("components/layout/StorefrontCeramicReliefBg.tsx");
  const bgCss = read("components/layout/StorefrontCeramicReliefBg.module.css");

  assert.match(providers, /import StorefrontCeramicReliefBg from "\.\/StorefrontCeramicReliefBg";/);
  assert.match(providers, /<StorefrontCeramicReliefBg \/>/);
  assert.match(bgTsx, /data-relief-preset="b1-light"/);
  assert.match(bgTsx, /STATIC_TRANSFORMS/);
  assert.doesNotMatch(bgTsx, /Math\.random\(\)/);
  assert.match(bgCss, /--relief-opacity:\s*0\.74/);
  assert.match(bgCss, /@media \(prefers-reduced-motion: reduce\)/);
});

test("Homepage smooth low-latency enter/exit choreography and crisp deck page transition timing are wired cleanly", () => {
  assert.equal(HOME_PAGE_EXIT_DURATION_MS, 95);
  assert.equal(STOREFRONT_PAGE_EXIT_DURATION_MS, 70);
  assert.equal(isHomeStorefrontPath("/"), true);
  assert.equal(isHomeStorefrontPath("/?from=nav"), true);
  assert.equal(isHomeStorefrontPath("/products/all"), false);
  assert.equal(isAnimatedStorefrontPagePath("/tutorials"), true);
  assert.equal(isAnimatedStorefrontPagePath("/temp-phone"), true);
  assert.equal(isAnimatedStorefrontPagePath("/"), false);

  const globals = read("app/globals.css");
  const layout = read("components/layout/PublicLayout.tsx");
  const homePage = read("app/page.tsx");
  const sidebar = read("components/layout/PublicSidebar.tsx");
  const mobileMenu = read("components/layout/MobileMenu.tsx");

  assert.match(globals, /@keyframes storefront-home-enter/);
  assert.match(globals, /@keyframes catalog-secondary-enter/);
  assert.match(globals, /@keyframes catalog-subitem-enter/);
  assert.match(globals, /\.storefront-home-enter\s*\{/);
  assert.match(globals, /\[data-home-exiting="true"\]/);
  assert.match(layout, /isHomeStorefrontPath\(pathname\)/);
  assert.match(layout, /storefront-home-enter/);
  assert.match(layout, /lastHomeSidebarWasOpen/);
  assert.match(homePage, /startStorefrontPageExit/);
  assert.match(homePage, /handleHomeLinkClick/);
  assert.match(sidebar, /title:\s*"资源中心"/);
  assert.match(sidebar, /title:\s*"短信验证"/);
  assert.match(mobileMenu, /title:\s*"资源中心"/);
  assert.match(mobileMenu, /title:\s*"短信验证"/);
});

test("Storefront outermost content containers use unified ~50% warm ceramic glass surfaces and non-home idle relief drift", () => {
  const accountGlass = read("components/account/AccountGlass.module.css");
  const accountCenter = read("components/account/AccountCenter.module.css");
  const rechargeCss = read("components/account/RechargeChannelGrid.module.css");
  const ordersCss = read("components/account/orders/OrdersGlass.module.css");
  const sidebarGlass = read("components/layout/PublicSidebarGlass.module.css");
  const reliefCss = read("components/layout/StorefrontCeramicReliefBg.module.css");
  const reliefTsx = read("components/layout/StorefrontCeramicReliefBg.tsx");
  const layout = read("components/layout/PublicLayout.tsx");
  const allProducts = read("components/products/AllProductsContent.tsx");
  const mallContent = read("components/products/SupabaseMallContent.tsx");
  const topBar = read("components/layout/PublicTopInfoBar.tsx");
  const wheelHook = read("hooks/use-progressive-wheel-motion.ts");

  assert.match(accountGlass, /rgb\(255 255 255 \/ 52%\),\s*rgb\(255 250 245 \/ 48%\)/);
  assert.doesNotMatch(accountGlass, /backdrop-filter:\s*blur/);
  assert.match(accountCenter, /rgb\(255 255 255 \/ 52%\),\s*rgb\(255 250 245 \/ 48%\)/);
  assert.match(rechargeCss, /rgb\(255 255 255 \/ 52%\),\s*rgb\(255 250 245 \/ 48%\)/);
  assert.match(ordersCss, /rgb\(255 255 255 \/ 52%\),\s*rgb\(255 250 245 \/ 48%\)/);
  assert.match(sidebarGlass, /rgb\(255 255 255 \/ 52%\),\s*rgb\(255 250 245 \/ 48%\)/);
  assert.doesNotMatch(sidebarGlass, /backdrop-filter:\s*blur/);
  assert.doesNotMatch(reliefCss, /backdrop-filter:/);
  assert.doesNotMatch(reliefCss, /feTurbulence/);
  assert.match(reliefCss, /ceramicRouteDriftSlow/);
  assert.match(reliefCss, /\.backdrop\[data-scroll-mode="route"\]\s+\.driftSlow/);
  assert.match(reliefTsx, /backdropRef\.current\.dataset\.scrolling\s*=\s*"false"/);
  assert.match(layout, /public-site-footer[\s\S]*?md:bg-transparent/);
  assert.doesNotMatch(layout, /md:bg-\[#fbf7f1\]/);
  assert.match(allProducts, /bg-transparent bg-\[linear-gradient\(155deg,rgba\(255,255,255,0\.52\),rgba\(255,250,245,0\.48\)\)\]/);
  assert.doesNotMatch(allProducts, /bg-white\/(?:45|65)\b/);
  assert.match(mallContent, /storefront-secondary-categories[\s\S]*?bg-transparent bg-\[linear-gradient\(155deg,rgba\(255,255,255,0\.52\),rgba\(255,250,245,0\.48\)\)\]/);
  assert.match(mallContent, /storefront-product-list[\s\S]*?bg-transparent bg-\[linear-gradient\(155deg,rgba\(255,255,255,0\.52\),rgba\(255,250,245,0\.48\)\)\]/);
  assert.doesNotMatch(mallContent, /products-scroll-fade-top/);
  assert.doesNotMatch(mallContent, /products-scroll-fade-bottom/);
  assert.match(topBar, /mobile-header-inline-announcement[\s\S]*?bg-white\/\[0\.45\]/);
  assert.match(topBar, /animate-marquee-track/);
  assert.match(topBar, /rounded-full border border-orange-100\/90 bg-white\/\[0\.45\] px-3 shadow-sm/);
  assert.doesNotMatch(topBar, /bg-white\/(?:45|65)\b/);
  assert.doesNotMatch(topBar, /bg-\[#fffaf4\]/);
  assert.doesNotMatch(wheelHook, /addEventListener\("scroll"/);
});
