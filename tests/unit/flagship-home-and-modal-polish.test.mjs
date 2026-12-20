import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("Apple ID detail template preserves blue hero banner while dynamically distinguishing no-security vs with-security copy", () => {
  const src = read("components/checkout/CheckoutInlineProductDetails.tsx");
  assert.match(src, /function formatDetailBannerHeading\(/);
  assert.match(src, /function parseAppleIdProfile\(/);
  assert.match(src, /bg-gradient-to-br from-sky-500 via-blue-600 to-blue-900/);
  assert.match(src, /isNoSecurity/);
  assert.match(src, /无密保支持自行改密/);
  assert.match(src, /带完整密保与生日/);
});

test("Checkout modal isolates Cloudflare Turnstile iframe and clears sticky will-change layers", () => {
  const turnstile = read("components/security/TurnstileWidget.tsx");
  const modalCss = read("components/checkout/LiquidGlassCheckoutModal.module.css");

  assert.match(turnstile, /size:\s*"flexible"/);
  assert.match(turnstile, /overflow-hidden/);
  assert.match(modalCss, /isolation:\s*isolate/);
  assert.doesNotMatch(modalCss, /will-change:\s*transform/);
});

test("Catalog desktop rows stack stock badge and sales below price to free title width", () => {
  const mall = read("components/products/SupabaseMallContent.tsx");
  const all = read("components/products/AllProductsContent.tsx");

  assert.match(mall, /flex shrink-0 flex-col items-end justify-center gap-1/);
  assert.match(all, /flex shrink-0 flex-col items-end justify-center gap-1 text-right/);
  assert.match(all, /data-testid="mobile-all-product-card"/);
  assert.match(all, /data-testid="mobile-all-product-meta-grid"/);
  assert.match(all, /isMobile && "!grid-cols-1 !overflow-visible !pr-0"/);
});

test("Homepage defaults sidebar to animated drawer mode, reveals sidebar on catalog routes, and applies 90/8/2 restraint", () => {
  const layout = read("components/layout/PublicLayout.tsx");
  const sidebar = read("components/layout/PublicSidebar.tsx");
  const sidebarCss = read("components/layout/PublicSidebarGlass.module.css");
  const topbar = read("components/layout/PublicTopInfoBar.tsx");
  const showcase = read("lib/home-showcase-projects.ts");
  const flagship = read("components/home/FlagshipHomeExperience.tsx");

  assert.match(layout, /immersiveHome/);
  assert.doesNotMatch(layout, /data-testid="home-sidebar-open"/);
  assert.doesNotMatch(layout, /<span>导航菜单<\/span>/);
  assert.match(layout, /sidebarPushed=/);
  assert.doesNotMatch(sidebar, /data-testid="home-sidebar-close"/);
  assert.match(sidebar, /data-testid="home-sidebar-edge-toggle"/);
  assert.match(sidebar, /border-\[#241B15\]\/14/);
  assert.match(sidebarCss, /\.panelHidden/);
  assert.match(sidebarCss, /\.panelReveal/);
  assert.match(sidebarCss, /\.edgeHandle/);
  assert.match(sidebarCss, /\.edgeHandleExpanded/);
  assert.match(topbar, /bg-\[#241B15\]/);
  assert.match(showcase, /HOME_SHOWCASE_PROJECTS/);
  assert.match(flagship, /flagship-home-desktop/);
  assert.match(flagship, /<FlagshipMobileHome/);
  const mobileHome = read("components/home/FlagshipMobileHome.tsx");
  assert.match(mobileHome, /flagship-home-mobile/);
  assert.match(mobileHome, /data-testid="mobile-hero-search-form"/);
  assert.match(mobileHome, /data-testid="mobile-featured-swipe-gallery"/);
  assert.match(mobileHome, /data-testid="mobile-otp-workspace"/);
  assert.match(mobileHome, /\/assets\/usdt-icon\.svg/);
  assert.match(flagship, /flagship-section-rail/);
});

test("Fiat payment pages embed the anti-dispute safety notice modal for both order and recharge flows", () => {
  const modal = read("components/payment/FiatPaymentSafetyNoticeModal.tsx");
  const orderPay = read("components/payment/OrderPaymentPage.tsx");
  const qrWidgets = read("components/payment/PaymentQrWidgets.tsx");
  const preview = read("app/preview/page.tsx");

  assert.match(modal, /对订单有疑问/);
  assert.match(modal, /openPublicSupport/);
  assert.match(modal, /data-testid="fiat-payment-safety-confirm"/);
  assert.match(orderPay, /<FiatPaymentSafetyNoticeModal/);
  assert.match(qrWidgets, /<FiatPaymentSafetyNoticeModal/);
  assert.match(preview, /<FiatPaymentSafetyNoticeModal/);
});

test("Storefront background restores 5 sculpted ceramic relief pieces without rectangular paint clipping", () => {
  const tsx = read("components/layout/StorefrontCeramicReliefBg.tsx");
  const css = read("components/layout/StorefrontCeramicReliefBg.module.css");

  assert.match(tsx, /styles\.pieceLarge/);
  assert.match(tsx, /styles\.pieceMedium/);
  assert.match(tsx, /styles\.pieceDish/);
  assert.match(tsx, /styles\.pieceLens/);
  assert.match(tsx, /styles\.piecePebble/);
  assert.match(tsx, /styles\.plinthOuter/);
  assert.match(tsx, /styles\.plinthInlay/);
  assert.match(tsx, /styles\.carvedDish/);
  assert.match(tsx, /styles\.glassLens/);
  assert.doesNotMatch(css, /\.node\s*\{[^}]*contain:\s*layout style paint/s);
});

test("Standalone WeChat/Alipay payment preview route and dynamic real-content flagship homepage are wired", () => {
  const showcaseDir = path.join(root, "public", "assets", "showcase");
  for (const filename of ["project-01.webp", "project-02.webp", "project-03.webp"]) {
    const filePath = path.join(showcaseDir, filename);
    assert.ok(fs.existsSync(filePath), `Expected showcase image ${filename} to exist`);
    assert.ok(fs.statSync(filePath).size > 5_000, `Expected showcase image ${filename} to be non-empty`);
  }
  assert.ok(
    !fs.existsSync(path.join(showcaseDir, "hero-flagship.jpg")),
    "Retired unused hero-flagship.jpg must stay removed"
  );

  const layout = read("components/layout/PublicLayout.tsx");
  const demoRoute = read("app/payment/demo/page.tsx");
  const demoPage = read("components/payment/DemoFiatPaymentPage.tsx");
  const showcaseConfig = read("lib/home-showcase-projects.ts");
  const flagship = read("components/home/FlagshipHomeExperience.tsx");
  const flagshipCss = read("components/home/FlagshipHomeExperience.module.css");

  assert.match(layout, /href="\/payment\/demo\?channel=wechat"/);
  assert.match(layout, /href="\/payment\/demo\?channel=alipay"/);
  assert.match(layout, /immersiveHome && "!hidden md:!hidden"/);
  assert.match(demoRoute, /process\.env\.NODE_ENV === "production"/);
  assert.match(demoRoute, /notFound\(\)/);
  assert.match(demoPage, /data-testid="standalone-fiat-payment-page"/);
  assert.match(demoPage, /data-testid="standalone-simulate-paid"/);
  assert.match(demoPage, /data-testid="standalone-demo-delivered-view"/);
  assert.match(demoPage, /<LocalPaymentQr/);
  assert.match(demoPage, /<FiatPaymentSafetyNoticeModal/);

  assert.doesNotMatch(flagship, /HOME_HERO_FEATURE_IMAGE/);
  assert.match(flagship, /data-testid="flagship-ticker"/);
  assert.match(flagship, /data-testid="flagship-theater-tabs"/);
  assert.match(flagship, /data-testid="flagship-showcase-02"/);
  assert.match(flagship, /data-testid="flagship-showcase-03"/);
  assert.match(flagship, /data-testid="flagship-showcase-04"/);
  assert.match(flagshipCss, /\.spotlightCard/);
  assert.match(flagshipCss, /\.parallaxImageWrap/);
  assert.match(flagshipCss, /\.slidingPill/);
  assert.match(flagshipCss, /\.tiltSurface/);
  assert.doesNotMatch(showcaseConfig, /预留旗舰宽幕首推引流展位|可替换联名项目海报/);
});

test("Bidirectional home <-> inner page transitions and sidebar sync animations are wired", () => {
  const transition = read("lib/motion/storefront-page-transition.ts");
  const globals = read("app/globals.css");
  const sidebarCss = read("components/layout/PublicSidebarGlass.module.css");
  const layout = read("components/layout/PublicLayout.tsx");
  const lockup = read("components/brand/JianlianBrandLockup.tsx");
  const flagship = read("components/home/FlagshipHomeExperience.tsx");

  assert.match(transition, /"\/products"/);
  assert.match(transition, /"\/payment"/);
  assert.match(transition, /data-returning-home/);
  assert.match(transition, /data-sidebar-leaving/);
  assert.match(transition, /getLastStorefrontTransitionContext/);
  assert.match(globals, /@keyframes storefront-page-enter-from-home/);
  assert.match(globals, /\[data-returning-home="true"\]/);
  assert.match(sidebarCss, /\[data-sidebar-leaving="true"\]/);
  assert.match(layout, /storefront-page-enter-from-home/);
  assert.match(lockup, /startStorefrontPageExit/);
  assert.match(flagship, /data-testid="flagship-scroll-progress"/);
  assert.match(flagship, /data-testid="theater-sliding-pill"/);
});

test("Dev-only public storefront mirror is strictly read-only, allowlisted, and disabled in production", () => {
  const mirror = read("lib/dev/public-storefront-mirror.ts");
  const categoriesRoute = read("app/api/dev/public-categories/route.ts");
  const publicCatalog = read("lib/supabase/public-catalog.ts");
  const productsRoute = read("app/api/catalog/products/route.ts");
  const countsRoute = read("app/api/catalog/product-counts/route.ts");
  const detailRoute = read("app/api/catalog/products/[identifier]/route.ts");
  const channelsRoute = read("app/api/recharges/channels/route.ts");

  assert.match(mirror, /process\.env\.NODE_ENV === "development" && !hasSupabaseServerConfig\(\)/);
  assert.match(mirror, /method:\s*"GET"/);
  assert.match(mirror, /ALLOWED_EXACT_MIRROR_PATHS/);
  assert.doesNotMatch(mirror, /authorization|cookie|SUPABASE_SERVICE_ROLE_KEY/i);
  assert.match(categoriesRoute, /if \(!isDevPublicMirrorEnabled\(\)\)[\s\S]*status:\s*404/);
  assert.match(publicCatalog, /process\.env\.NODE_ENV === "development" && !hasSupabaseConfig\(\)/);
  assert.match(publicCatalog, /fetch\("\/api\/dev\/public-categories"/);
  assert.match(productsRoute, /isDevPublicMirrorEnabled\(\)/);
  assert.match(countsRoute, /isDevPublicMirrorEnabled\(\)/);
  assert.match(detailRoute, /isDevPublicMirrorEnabled\(\)/);
  assert.match(channelsRoute, /isDevPublicMirrorEnabled\(\)/);
});

test("Flagship v8 removes stray Screen 05 timeline line and wires high-contrast porcelain/obsidian motion craft", () => {
  const flagship = read("components/home/FlagshipHomeExperience.tsx");
  const flagshipCss = read("components/home/FlagshipHomeExperience.module.css");

  assert.doesNotMatch(flagship, /timelineRail|timelineSweep/);
  assert.doesNotMatch(flagshipCss, /\.timelineRail|\.timelineSweep/);
  assert.match(flagshipCss, /\.porcelainCard/);
  assert.match(flagshipCss, /\.obsidianArchitectCard/);
  assert.match(flagshipCss, /\.darkConsoleSurface/);
  assert.match(flagshipCss, /\.scrollReveal/);
  assert.match(flagship, /md:grid-cols-3/);
  assert.match(flagship, /handleCopyDemoCode/);
});

test("Flagship v9+ wires floating Liquid Glass topbar with global real-time search, dual-track marquee, and continuous scroll depth", () => {
  const topBar = read("components/layout/PublicTopInfoBar.tsx");
  const topBarCss = read("components/layout/LiquidGlassTopBar.module.css");
  const globalSearch = read("components/layout/LiquidGlobalSearchBar.tsx");
  const allProducts = read("components/products/AllProductsContent.tsx");
  const flagship = read("components/home/FlagshipHomeExperience.tsx");
  const flagshipCss = read("components/home/FlagshipHomeExperience.module.css");

  assert.match(topBar, /liquid-glass-topbar/);
  assert.match(topBar, /<LiquidGlobalSearchBar/);
  assert.match(globalSearch, /data-testid="liquid-global-search"/);
  assert.match(globalSearch, /data-testid="liquid-search-dropdown"/);
  assert.match(globalSearch, /\/api\/catalog\/products\?/);
  assert.match(allProducts, /params\.get\("keyword"\)/);
  assert.match(topBarCss, /\.liquidIsland/);
  assert.match(topBarCss, /\.liquidSearchShell/);
  assert.match(topBarCss, /backdrop-filter:\s*blur\(/);
  assert.match(flagship, /data-testid="flagship-living-marquee"/);
  assert.match(flagship, /useAnimatedCount/);
  assert.match(flagship, /data-scroll-depth="true"/);
  assert.match(flagshipCss, /\.marqueeTrackLeft/);
  assert.match(flagshipCss, /\.marqueeTrackRight/);
  assert.match(flagshipCss, /\.scrollDepthHeroCard/);
  assert.match(flagshipCss, /\.ctaAmbientSheen/);
  assert.match(flagshipCss, /\.scrollDropLine/);
  assert.doesNotMatch(flagship, /key=\{activeTheaterTab\.id\}\s+data-reveal="true"/);
  assert.doesNotMatch(flagship, /王牌货架|王牌展台|实时货架|严选多地区|游客免登录极速下单|杜绝黑卡|DIGITAL MAISON|EXPLORE COLLECTION/);
  assert.doesNotMatch(topBar, /王牌展台/);
});

test("Flagship v12+ wires site-wide high-fps scroll-morphing topbar, unified megaphone modal, dynamic ceramic backdrop, and v13 monolith stage", () => {
  const topBar = read("components/layout/PublicTopInfoBar.tsx");
  const topBarCss = read("components/layout/LiquidGlassTopBar.module.css");
  const announcementModal = read("components/layout/StorefrontAnnouncementModal.tsx");
  const localeToggle = read("components/i18n/StorefrontLocaleToggle.tsx");
  const layout = read("components/layout/PublicLayout.tsx");
  const reliefBg = read("components/layout/StorefrontCeramicReliefBg.tsx");
  const flagship = read("components/home/FlagshipHomeExperience.tsx");
  const flagshipCss = read("components/home/FlagshipHomeExperience.module.css");
  const showcaseConfig = read("lib/home-showcase-projects.ts");

  // 1. 全站高帧率纯 GPU 滚动变形顶栏 + 统一双喇叭图标 + 双栏站内公告弹窗
  assert.match(topBar, /data-testid="liquid-center-morph"/);
  assert.match(topBar, /data-testid="liquid-topbar-announcement-pane"/);
  assert.match(topBar, /data-testid="liquid-topbar-search-pane"/);
  assert.match(topBar, /data-testid="liquid-glass-tools-island"/);
  assert.match(topBar, /data-testid="topbar-announcement-toggle"/);
  assert.match(topBar, /<StorefrontAnnouncementModal/);
  assert.match(topBar, /offsetForDockedSidebar/);
  assert.doesNotMatch(topBar, /\bBell\b/);
  assert.ok(
    topBar.indexOf('data-testid="topbar-announcement-toggle"') < topBar.indexOf("<StorefrontLocaleToggle"),
    "Announcement megaphone button must be placed directly to the left of the locale toggle"
  );
  assert.match(announcementModal, /data-testid="topbar-announcement-modal"/);
  assert.match(announcementModal, /data-testid="announcement-modal-list"/);
  assert.match(announcementModal, /data-testid="announcement-modal-detail"/);
  assert.match(announcementModal, /data-testid="announcement-modal-published-at"/);
  assert.match(announcementModal, /max-w-\[1080px\]/);
  assert.match(announcementModal, /h-\[min\(86dvh,648px\)\]/);
  assert.match(announcementModal, /2026-05-15/);
  assert.match(announcementModal, /我已知晓/);
  assert.match(localeToggle, /compact\?:\s*boolean/);
  assert.match(topBarCss, /\.morphStage/);
  assert.match(topBarCss, /\.morphPaneAnnouncement/);
  assert.match(topBarCss, /\.morphPaneSearch/);
  assert.match(topBarCss, /grid-template-columns:\s*0fr/);
  assert.doesNotMatch(topBarCss, /(?<!backdrop-)filter:\s*blur\(/);
  assert.match(layout, /offsetForDockedSidebar=\{!sidebarDrawerMode && !isMobile\}/);
  assert.match(layout, /announcements=\{settings\.announcements\}/);

  // 2. 背景 5 件陶瓷雕塑支持随路由/章节丝滑变位且保持确定性
  assert.match(reliefBg, /COMPOSITION_PRESETS/);
  assert.match(reliefBg, /jianlian:home-section-change/);

  // 3. 严格清除用户要求删除的全部冗余文案、角标与眉标
  assert.doesNotMatch(
    flagship,
    /月推广|余额结账自动免除支付通道费|个人复购享余额|实时结算入账|0 手续费|精选专区 · 02|全球通信 · 03|账户与生态 · 04/
  );
  assert.doesNotMatch(
    showcaseConfig,
    /个人复购享余额 0 手续费|实时结算入账|0 手续费|精选专区 · 02|全球通信 · 03|账户与生态 · 04/
  );
  assert.match(flagship, /支持支付宝、微信与 USDT 充值入账。/);

  // 4. v17 多层景深首屏主控制台 + 6 分类无序号垂直居中 Sticky 剧场 + 真实 SIM 品牌 Logo + 精简关联广告位 + 倒数第二页生态三联 + 全新收官页
  assert.match(layout, /overflow-x-clip/);
  assert.match(flagship, /data-testid="flagship-hero-showcase-grid"/);
  assert.match(flagship, /data-testid="flagship-sticky-theater"/);
  assert.match(flagship, /data-testid="sticky-stage-wrapper"/);
  assert.match(flagship, /data-testid="sticky-scene-0"/);
  assert.match(flagship, /data-testid="sticky-scene-1"/);
  assert.match(flagship, /data-testid="sticky-scene-2"/);
  assert.match(flagship, /data-testid="sticky-scene-3"/);
  assert.match(flagship, /data-testid="sticky-scene-4"/);
  assert.match(flagship, /data-testid="sticky-scene-5"/);
  assert.match(flagship, /data-testid="flagship-partner-ad-slots"/);
  assert.match(flagship, /data-testid="flagship-closing-stage"/);
  assert.match(flagship, /lg:sticky lg:top-\[max\(92px,calc\(50dvh-236px\)\)\]/);
  assert.match(flagship, /Giffgaff 英国/);
  assert.doesNotMatch(flagship, /Giffgaff 英国卡/);
  assert.match(flagship, /\/assets\/giffgaff-icon\.svg/);
  assert.match(flagship, /\/assets\/ultra-mobile-icon\.svg/);
  assert.match(flagship, /\/assets\/one-nz-card\.png/);
  assert.ok(fs.existsSync(path.join(root, "public", "assets", "usdt-icon.svg")), "Expected official Tether USDT SVG icon");
  assert.match(flagship, /\/assets\/usdt-icon\.svg/);
  assert.doesNotMatch(flagship, /\/assets\/usdt-bep20-icon\.jpg/);
  assert.doesNotMatch(flagship, /自 2026-05-15 起持续稳定服务/);
  assert.doesNotMatch(flagship, /精选自研关联服务，一站畅享海外 AI 接口与高速跨境网络体验/);
  assert.match(flagship, /function SyncedProductConveyorStage/);
  assert.match(flagship, /testIdPrefix="sim"/);
  assert.match(flagship, /testIdPrefix="digital"/);
  assert.match(flagship, /testIdPrefix="ai"/);
  assert.match(flagship, /testIdPrefix="gift"/);
  assert.match(flagship, /data-testid="api-sms-light-panel"/);
  assert.match(flagship, /data-testid="api-sms-light-panel"[\s\S]*?styles\.champagneInboxSurface/);
  assert.doesNotMatch(flagship, /styles\.frostApiSurface/);
  assert.match(flagship, /styles\.champagneInboxSurface/);
  assert.match(flagship, /conveyorContinuousTrack/);
  assert.match(flagship, /chapterLockRef/);
  assert.match(flagship, /data-testid="flagship-comms-mirror-stage"/);
  assert.match(flagship, /data-comms-layout="left-stage-right-copy"/);
  assert.match(flagship, /function SyncedGlobalSmsStage/);
  assert.match(flagship, /data-testid="sticky-sms-reel"/);
  assert.match(flagship, /sticky-sms-detail/);
  assert.match(flagship, /styles\.syncDetailLeave/);
  assert.match(flagship, /styles\.closingBrandTileLarge/);
  assert.match(flagship, /data-hero-variant="E"/);
  assert.match(flagship, /<FlagshipHeroVariants/);
  const heroVariants = read("components/home/FlagshipHeroVariants.tsx");
  assert.doesNotMatch(heroVariants, /HeroTemplateVariant/);
  assert.doesNotMatch(heroVariants, /data-testid="hero-c-service-strip"/);
  assert.doesNotMatch(heroVariants, /data-testid="hero-c-category-gallery"/);
  assert.doesNotMatch(heroVariants, /即买即用|付款秒发|毫秒响应|实时库存同步/);
  assert.match(heroVariants, /data-testid="hero-e-coverflow"/);
  assert.doesNotMatch(heroVariants, /data-testid="hero-f-atelier-split"/);
  assert.doesNotMatch(heroVariants, /data-testid="hero-g-accordion"/);
  assert.match(heroVariants, /coverflow-specs-/);
  assert.match(heroVariants, /ResizeObserver/);
  assert.match(heroVariants, /data-coverflow-scale/);
  assert.match(flagshipCss, /\.coverflowStage/);
  assert.doesNotMatch(flagshipCss, /\.accordionPane/);
  const apiOtpMobile = read("components/api-otp/ApiOtpWorkspaceClient.tsx");
  assert.match(apiOtpMobile, /data-testid="api-otp-mobile-dock"/);
  assert.match(apiOtpMobile, /data-testid="api-otp-mobile-checkout-sheet"/);
  assert.match(apiOtpMobile, /data-testid="api-otp-mobile-workbench"/);
  const tempPhoneMobile = read("components/temp-phone/TempPhoneWorkspaceClient.tsx");
  assert.match(tempPhoneMobile, /data-testid="temp-phone-mobile-dock"/);
  assert.match(tempPhoneMobile, /data-testid="temp-phone-mobile-app-sheet"/);
  assert.match(tempPhoneMobile, /data-testid="temp-phone-mobile-checkout-sheet"/);
  assert.match(tempPhoneMobile, /data-testid="temp-phone-mobile-workbench"/);
  assert.match(topBarCss, /rgb\(255 255 255 \/ 45%\)/);
  assert.match(topBarCss, /border-radius:\s*20px/);
  assert.match(layout, /useState<SidebarHandleVariant>\("caramel"\)/);
  assert.match(flagshipCss, /\.syncDetailLeave/);
  assert.match(flagshipCss, /padding-block:\s*18px/);
  assert.match(flagship, /data-testid="closing-brand-marquee-wall"/);
  assert.match(flagship, /data-testid="closing-marquee-row-1"/);
  assert.match(flagship, /data-testid="closing-marquee-row-2"/);
  assert.match(flagship, /data-testid="closing-marquee-row-3"/);
  assert.match(flagship, /jianlian:home-auto-sidebar/);
  assert.match(layout, /jianlian:home-auto-sidebar/);
  assert.match(flagshipCss, /\.stageReelViewport/);
  assert.match(flagshipCss, /\.conveyorContinuousTrack/);
  assert.match(flagshipCss, /\.conveyorContinuousViewport/);
  assert.match(flagshipCss, /\.syncDetailEnter/);
  assert.match(flagshipCss, /\.champagneInboxSurface/);
  assert.match(flagshipCss, /\.closingBrandTileLarge/);
  assert.match(flagshipCss, /\.walletDeckCard/);
  assert.match(flagshipCss, /\.closingRowLTR/);
  assert.match(flagshipCss, /\.closingRowRTL/);
  assert.match(flagshipCss, /\.closingRowLTRSlow/);
  const sidebarCss = read("components/layout/PublicSidebarGlass.module.css");
  assert.match(sidebarCss, /\.edgeHandleBrassPull/);
  assert.match(sidebarCss, /\.edgeHandleRibbon/);
  assert.match(sidebarCss, /\.edgeHandleDial/);
  assert.match(sidebarCss, /\.edgeHandleCompass/);
  assert.match(sidebarCss, /\.edgeHandleCaramel/);
  assert.match(sidebarCss, /\.edgeHandleObsidian/);
  assert.match(flagshipCss, /\.heroConsolePrimary/);
  assert.match(flagshipCss, /\.heroFloatingPillLight/);
  assert.match(flagshipCss, /\.heroFloatingPillDark/);
  assert.match(flagshipCss, /\.closingBrandTile/);
  assert.match(flagshipCss, /\.ivoryStageShell/);
  assert.match(flagshipCss, /\.graphiteCleanSurface/);
  assert.match(flagshipCss, /\.stickyStageLayer/);
  assert.match(showcaseConfig, /HOME_PARTNER_PROMO_SLOTS/);
  assert.match(showcaseConfig, /API Token 中转站/);
  assert.match(showcaseConfig, /Weave Tok/);
  assert.match(showcaseConfig, /https:\/\/weavetok\.com\//);
  assert.match(showcaseConfig, /奶芙云/);
  assert.match(showcaseConfig, /https:\/\/naifuair\.com\//);
  assert.match(showcaseConfig, /global-network-node/);
  assert.doesNotMatch(showcaseConfig, /即将开放|预留引流入口/);
  for (const banner of ["partner-weavetok-banner.webp", "partner-naifucloud-banner.webp"]) {
    const bannerPath = path.join(root, "public", "assets", "showcase", banner);
    assert.ok(fs.existsSync(bannerPath), `Expected partner banner ${banner} to exist`);
    assert.ok(fs.statSync(bannerPath).size > 5_000, `Expected partner banner ${banner} to be non-empty`);
  }
  const flagshipI18n = read("lib/i18n/dictionaries/flagship-home.ts");
  assert.match(flagshipI18n, /"前往奶芙云":\s*"Visit Naifu Cloud"/);
  assert.match(flagshipI18n, /"访问 Weave Tok":\s*"Visit Weave Tok"/);
  assert.match(flagship, /Xilu Hub/);
  assert.doesNotMatch(flagship, />\s*关联生态项目\s*</);
  const mobileHome = read("components/home/FlagshipMobileHome.tsx");
  assert.match(mobileHome, />Xilu Hub</);
  assert.doesNotMatch(mobileHome, />关联生态项目</);
  assert.match(showcaseConfig, /icons:\s*\["\/assets\/ai-chatgpt-icon\.jpg"\]/);
  const idx02 = flagship.indexOf('data-testid="flagship-showcase-02"');
  const idx04 = flagship.indexOf('data-testid="flagship-showcase-04"');
  const idxAds = flagship.indexOf('data-testid="flagship-partner-ad-slots"');
  const idxAssurance = flagship.indexOf('id="screen-assurance"');
  assert.ok(
    idx02 > 0 && idx02 < idxAds && idxAds < idx04 && idx04 < idxAssurance,
    "Partner ad slots (03) must sit before ecosystem showcase (04) and final assurance"
  );
});
