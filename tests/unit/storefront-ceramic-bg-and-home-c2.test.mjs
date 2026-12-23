import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  HOME_PAGE_EXIT_DURATION_MS,
  HOME_PAGE_EXIT_LITE_DURATION_MS,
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
  assert.equal(HOME_PAGE_EXIT_DURATION_MS, 135);
  assert.equal(HOME_PAGE_EXIT_LITE_DURATION_MS, 95);
  assert.equal(STOREFRONT_PAGE_EXIT_DURATION_MS, 70);
  assert.equal(isHomeStorefrontPath("/"), true);
  assert.equal(isHomeStorefrontPath("/?from=nav"), true);
  assert.equal(isHomeStorefrontPath("/products/all"), false);
  assert.equal(isAnimatedStorefrontPagePath("/tutorials"), true);
  assert.equal(isAnimatedStorefrontPagePath("/temp-phone"), true);
  assert.equal(isAnimatedStorefrontPagePath("/"), false);

  const globals = read("app/globals.css");
  const layout = read("components/layout/PublicLayout.tsx");
  const homePage = `${read("app/page.tsx")}\n${read("components/home/HomePageClient.tsx")}`;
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
  const productUi = read("components/products/product-ui.ts");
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
  assert.match(productUi, /lg:mx-auto[\s\S]*?lg:w-\[calc\(100%-130px\)\]/);
  assert.match(mallContent, /hasStock && \(showStock \|\| !hideSales\)/);
  assert.match(allProducts, /hasStock && \(settings\.show_stock \|\| !hideSalesBadge\)/);
  assert.doesNotMatch(mallContent, /products-scroll-fade-top/);
  assert.doesNotMatch(mallContent, /products-scroll-fade-bottom/);
  assert.match(topBar, /mobile-header-inline-announcement[\s\S]*?bg-white\/\[0\.45\]/);
  assert.match(topBar, /animate-marquee-track/);
  assert.match(topBar, /rounded-full border border-orange-100\/90 bg-white\/\[0\.45\] px-3 shadow-sm/);
  assert.doesNotMatch(topBar, /bg-white\/(?:45|65)\b/);
  assert.doesNotMatch(topBar, /bg-\[#fffaf4\]/);
  assert.doesNotMatch(wheelHook, /addEventListener\("scroll"/);
});

test("International SIM secondary categories render 3:2 rectangular local SVG flags for all live regions", async () => {
  const visuals = await import("../../lib/catalog/storefront-category-visuals.ts");
  const liveSamples = [
    ["uk", "英国", "/assets/flags/gb.svg"],
    ["us", "美国", "/assets/flags/us.svg"],
    ["sim-hk", "中国香港", "/assets/flags/hk.svg"],
    ["sim-nz", "新西兰", "/assets/flags/nz.svg"],
    ["sim-es", "西班牙", "/assets/flags/es.svg"],
    ["jp", "日本", "/assets/flags/jp.svg"],
    ["sim-cards-mo", "中国澳门", "/assets/flags/mo.svg"],
    ["sim-cards-sg", "新加坡", "/assets/flags/sg.svg"],
    ["sim-cards-my", "马来西亚", "/assets/flags/my.svg"],
    ["sim-cards-ph", "菲律宾", "/assets/flags/ph.svg"],
    ["sim-cards-th", "泰国", "/assets/flags/th.svg"],
    ["sim-cards-id", "印度尼西亚", "/assets/flags/id.svg"],
    ["sim-cards-vn", "越南", "/assets/flags/vn.svg"],
    ["sim-cards-in", "印度", "/assets/flags/in.svg"],
    ["sim-cards-de", "德国", "/assets/flags/de.svg"],
    ["sim-cards-fr", "法国", "/assets/flags/fr.svg"],
    ["sim-cards-it", "意大利", "/assets/flags/it.svg"],
    ["sim-cards-nl", "荷兰", "/assets/flags/nl.svg"],
    ["sim-cards-pl", "波兰", "/assets/flags/pl.svg"],
    ["sim-cards-cz", "捷克", "/assets/flags/cz.svg"],
    ["sim-cards-se", "瑞典", "/assets/flags/se.svg"],
    ["sim-cards-pt", "葡萄牙", "/assets/flags/pt.svg"],
    ["sim-cards-ee", "爱沙尼亚", "/assets/flags/ee.svg"],
    ["sim-cards-ca", "加拿大", "/assets/flags/ca.svg"],
    ["sim-cards-mx", "墨西哥", "/assets/flags/mx.svg"],
    ["sim-cards-au", "澳大利亚", "/assets/flags/au.svg"],
    ["sim-cards-ar", "阿根廷", "/assets/flags/ar.svg"],
    ["sim-cards-cl", "智利", "/assets/flags/cl.svg"],
    ["sim-cards-ma", "摩洛哥", "/assets/flags/ma.svg"],
    ["sim-cards-za", "南非", "/assets/flags/za.svg"],
    ["sim-cards-gl", "全球流量卡", "/assets/flags/gl.svg"],
  ];

  for (const [slug, name, expectedSrc] of liveSamples) {
    const code = visuals.simRegionCode(slug, name);
    assert.ok(code, `Expected simRegionCode for ${slug} (${name})`);
    const src = visuals.simRegionFlagSrc(code);
    assert.equal(src, expectedSrc, `Unexpected flag path for ${slug}`);
    assert.ok(
      fs.existsSync(path.join(root, "public", src.replace(/^\/+/, ""))),
      `Missing local SVG flag asset: public${src}`
    );
  }

  const flagBadge = read("components/ui/RegionFlagBadge.tsx");
  const mallContent = read("components/products/SupabaseMallContent.tsx");
  const mobileMenu = read("components/layout/MobileMenu.tsx");
  const mobileHome = read("components/home/FlagshipMobileHome.tsx");

  assert.match(flagBadge, /h-\[24px\] w-\[36px\][\s\S]*lg:h-\[29px\] lg:w-\[44px\]/);
  assert.match(mallContent, /<RegionFlagBadge/);
  assert.match(mobileMenu, /<RegionFlagBadge/);
  assert.match(mobileHome, /<RegionFlagBadge/);
});
