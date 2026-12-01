import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const file = (path) => readFileSync(join(process.cwd(), path), "utf8");

test("promotion center is exposed in storefront navigation, excludes trend chart, supports 4 QR posters and balance-only transfer", () => {
  const sidebar = file("components/layout/PublicSidebar.tsx");
  const mobileMenu = file("components/layout/MobileMenu.tsx");
  const promotionPage = file("app/promotion/page.tsx");
  const promotionLib = file("lib/promotion.ts");
  const posterCarousel = file("components/promotion/PromotionPosterCarousel.tsx");
  const transferRoute = file("app/api/referrals/transfer-to-balance/route.ts");

  assert.match(sidebar, /label:\s*"推广中心",\s*href:\s*"\/promotion"/);
  assert.match(mobileMenu, /label:\s*"推广中心",\s*href:\s*"\/promotion"/);

  assert.match(promotionLib, /export const PROMOTION_COMMISSION_RATE = 0\.03/);
  assert.match(promotionLib, /EXCLUDED_COMMISSION_SIM_SERVICE_CATEGORY_ID = "94319387-0291-4e58-b9fd-e25fbdfbfaf1"/);
  assert.match(promotionLib, /PROMOTION_ELIGIBLE_PRIMARY_SLUGS = new Set\(\["digital-accounts", "sim-cards"\]\)/);
  assert.match(promotionLib, /export function isCommissionEligibleCategory/);

  for (const poster of ["poster-blue.jpg", "poster-bauhaus.jpg", "poster-desk.jpg", "poster-green.jpg"]) {
    const abs = join(process.cwd(), "public", "assets", "promotion", poster);
    assert.equal(existsSync(abs), true, `Missing promotion poster asset: ${poster}`);
    assert.match(promotionLib, new RegExp(`/assets/promotion/${poster.replace(".", "\\.")}`));
  }

  assert.match(posterCarousel, /QRCodeCanvas/);
  assert.match(posterCarousel, /PROMOTION_POSTERS/);
  assert.match(posterCarousel, /toDataURL\("image\/png"\)/);
  assert.match(posterCarousel, /data-testid="promotion-poster-image"/);
  assert.match(posterCarousel, /data-composited="true"/);
  assert.match(posterCarousel, /data-autoplay-paused=/);
  assert.match(posterCarousel, /AUTOPLAY_INTERVAL_MS/);
  assert.match(posterCarousel, /onContextMenu/);
  assert.match(posterCarousel, /ClipboardItem/);
  assert.match(posterCarousel, /data-testid="promotion-poster-lightbox-image"/);
  assert.match(posterCarousel, /poster-enter-next/);
  assert.match(posterCarousel, /poster-leave-next/);
  assert.match(posterCarousel, /poster-enter-prev/);
  assert.match(posterCarousel, /poster-leave-prev/);
  assert.match(posterCarousel, /Math\.floor\(Math\.random\(\) \* PROMOTION_POSTERS\.length\)/);
  assert.match(promotionPage, /usePublicAuthProfile/);
  assert.match(promotionPage, /<PromotionPageContent \/>/);
  assert.match(promotionPage, /function PromotionPageContent\(\)/);
  assert.match(promotionPage, /profile\?\.invite_code/);
  assert.match(promotionPage, /正在同步您的专属推广短链/);
  assert.match(promotionPage, /data-testid="promotion-status-header-filter"/);
  assert.match(promotionPage, /data-testid="promotion-record-search-input"/);
  assert.match(promotionPage, /pl-9 pr-8/);
  assert.doesNotMatch(promotionPage, /pl-8\.5/);
  assert.match(file("app/globals.css"), /@keyframes poster-enter-next/);
  assert.match(file("app/globals.css"), /@keyframes poster-leave-next/);
  assert.doesNotMatch(posterCarousel, /promotion-poster-qr-slot/);
  assert.doesNotMatch(posterCarousel, /promotion-poster-thumb-/);
  assert.doesNotMatch(posterCarousel, /768×1024 原图实时合成二维码/);
  assert.doesNotMatch(posterCarousel, /draggable=\{false\}/);

  assert.match(promotionPage, /推广中心/);
  assert.match(promotionPage, /PromotionPosterCarousel/);
  assert.match(promotionPage, /data-testid="promotion-integrated-workbench"/);
  assert.match(promotionPage, /data-testid="promotion-merged-progress-strip"/);
  assert.match(promotionPage, /data-testid="promotion-short-invite-url"/);
  assert.match(promotionPage, /data-testid="promotion-commissions-table-box"/);
  assert.match(promotionPage, /data-testid="promotion-transfers-table-box"/);
  assert.match(promotionPage, /min-h-\[468px\]/);
  assert.match(promotionPage, /充值提佣已开放/);
  assert.doesNotMatch(promotionPage, /充值提佣 暂未开放/);
  assert.match(promotionPage, /buildPromotionShortUrl/);
  assert.match(promotionLib, /export function buildPromotionShortUrl/);
  assert.match(promotionLib, /\/r\/\$\{encodeURIComponent\(code\)\}/);
  assert.match(file("lib/payments/complete-payment-service.ts"), /syncRechargeReferralCommissionSafe/);
  assert.match(file("app/api/auth/record-ip/route.ts"), /recordUserNetworkAndEvaluateReferralSafe/);
  assert.match(file("app/auth/callback/route.ts"), /recordUserNetworkAndEvaluateReferralSafe/);
  assert.match(file("components/auth/AuthScreen.tsx"), /\/api\/auth\/record-ip/);

  const phase2Migration = file("supabase/migrations/20261128223000_promotion_recharge_commission_and_ip_risk.sql");
  assert.match(phase2Migration, /set local lock_timeout = '5s'/i);
  assert.match(phase2Migration, /record_user_network_and_evaluate_referral/i);
  assert.match(phase2Migration, /same_ip_affiliate/i);
  assert.match(phase2Migration, /sync_referral_commission_for_recharge/i);
  assert.match(phase2Migration, /payment_method.*<> 'balance'/i);
  assert.match(promotionPage, /data-testid="promotion-record-tab-indicator"/);
  assert.match(promotionPage, /\/api\/referrals\/transfer-to-balance/);
  assert.match(promotionPage, /转入本站账户余额/);
  assert.match(promotionPage, /数字\s*\/\s*社媒账号/);
  assert.match(promotionPage, /SIM 卡服务/);
  assert.doesNotMatch(promotionPage, /推广趋势/);
  assert.doesNotMatch(promotionPage, /支付宝提现|微信提现|USDT 提现/);

  assert.match(transferRoute, /transfer_promotion_commission_to_balance/);
  assert.match(transferRoute, /checkRateLimit/);
  assert.match(transferRoute, /requestId/);
});

test("sidebar keeps all 12 items unclipped with overflow-hidden indicator frame, and all 4 account section pages share the exact 1540px recharge width", () => {
  const sidebar = file("components/layout/PublicSidebar.tsx");
  const sidebarGlass = file("components/layout/PublicSidebarGlass.module.css");
  const slidingCss = file("components/layout/SidebarSlidingList.module.css");
  const recharge = file("components/account/AccountRechargeContent.tsx");
  const promotion = file("app/promotion/page.tsx");
  const accountShell = file("components/account/AccountShell.tsx");

  assert.match(sidebar, /h-\[46px\]/);
  assert.match(sidebar, /text-\[15px\]/);
  assert.match(sidebarGlass, /height:74px/);
  assert.match(slidingCss, /overflow:\s*hidden;/);
  assert.match(file("components/layout/PublicLayout.tsx"), /const SUPPORT_TELEGRAM_URL = "https:\/\/t\.me\/Efiliil"/);
  assert.match(file("lib/settings/types.ts"), /export const DEFAULT_SUPPORT_TELEGRAM = "https:\/\/t\.me\/Efiliil"/);
  assert.doesNotMatch(file("components/layout/PublicLayout.tsx"), /Ezeasl/);
  assert.doesNotMatch(file("lib/settings/types.ts"), /Ezeasl/);

  for (const [name, src] of [
    ["AccountRechargeContent", recharge],
    ["PromotionPage", promotion],
    ["AccountShell", accountShell],
  ]) {
    assert.match(src, /max-w-none px-4 py-3 md:px-6/, `${name} must use max-w-none padded stage`);
    assert.match(src, /max-w-\[1540px\]/, `${name} must use canonical 1540px max content width`);
    assert.doesNotMatch(src, /max-w-\[1640px\]/, `${name} must not drift to 1640px`);
  }

  const faqPage = file("app/faq/page.tsx");
  const tutorialsPage = file("app/tutorials/page.tsx");
  const tutorialsCss = file("components/account/TutorialsGlass.module.css");
  assert.match(faqPage, /max-w-\[1600px\]/);
  assert.match(faqPage, /HoverMarqueeText/);
  assert.match(tutorialsCss, /max-width:1600px/);
  assert.match(tutorialsPage, /HoverMarqueeText/);
});

test("SIM card service category hides sales counts across storefront lists and checkout", () => {
  const mall = file("components/products/SupabaseMallContent.tsx");
  const allProducts = file("components/products/AllProductsContent.tsx");
  const checkout = file("app/checkout/page.tsx");

  assert.match(mall, /94319387-0291-4e58-b9fd-e25fbdfbfaf1/);
  assert.match(mall, /sim\\s\*卡服务/i);
  assert.match(allProducts, /94319387-0291-4e58-b9fd-e25fbdfbfaf1/);
  assert.match(allProducts, /sim\\s\*卡服务/i);
  assert.match(checkout, /hideProductSales/);
  assert.match(checkout, /94319387-0291-4e58-b9fd-e25fbdfbfaf1/);
});

test("customer order detail hides refund UI while admin order detail and API support super-admin direct refund to balance", () => {
  const customerOrderPage = file("app/account/orders/[orderNo]/page.tsx");
  const adminOrdersPage = file("app/admin/orders/page.tsx");
  const adminRefundApi = file("app/api/admin/orders/[orderId]/refund/route.ts");

  assert.doesNotMatch(customerOrderPage, /OrderRefundPanel/);

  assert.match(adminOrdersPage, /data-testid="admin-order-direct-refund-btn"/);
  assert.match(adminOrdersPage, /退款至客户余额/);
  assert.match(adminOrdersPage, /\/api\/admin\/orders\/\$\{order\.id\}\/refund/);
  assert.match(adminOrdersPage, /仅退还产品订单金额至客户本站账户余额/);

  assert.match(adminRefundApi, /requireApiSuperAdmin/);
  assert.match(adminRefundApi, /checkRateLimit\("admin_write"/);
  assert.match(adminRefundApi, /super_admin_direct_order_refund/);
  assert.match(adminRefundApi, /writeAdminAuditLog/);
});

test("both third-party completion and balance payment hook safe referral commission sync, and migration enforces security boundaries", () => {
  const completePayment = file("lib/payments/complete-payment-service.ts");
  const balancePayment = file("lib/orders/balance-payment-service.ts");
  const commissionService = file("lib/promotion/referral-commission-service.ts");
  const migration = file("supabase/migrations/20261127191500_promotion_center_and_admin_order_refund.sql");

  assert.match(completePayment, /syncOrderReferralCommissionSafe/);
  assert.match(balancePayment, /syncOrderReferralCommissionSafe/);
  assert.match(commissionService, /sync_referral_commission_for_order/);

  assert.match(migration, /set local lock_timeout = '5s'/i);
  assert.match(migration, /set local statement_timeout = '30s'/i);
  assert.match(migration, /create or replace function public\.sync_referral_commission_for_order/i);
  assert.match(migration, /create or replace function public\.transfer_promotion_commission_to_balance/i);
  assert.match(migration, /create or replace function public\.super_admin_direct_order_refund/i);
  assert.match(migration, /94319387-0291-4e58-b9fd-e25fbdfbfaf1/);
  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path = public/i);
  assert.match(migration, /revoke all on function public\.sync_referral_commission_for_order/i);
  assert.match(migration, /revoke all on function public\.transfer_promotion_commission_to_balance/i);
  assert.match(migration, /revoke all on function public\.super_admin_direct_order_refund/i);
  assert.match(migration, /business_type\s*=\s*'promotion'|'promotion'/i);
  assert.match(migration, /'refund'/i);
  assert.match(migration, /set status = 'cancelled'/i);
  assert.match(migration, /as \$fn\$/i);
  assert.doesNotMatch(migration, /E'\\n/);
});

test("checkout removes balance shortfall notice and hides gift card sales by product name/slug too", () => {
  const checkout = file("app/checkout/page.tsx");
  assert.doesNotMatch(checkout, /不足，已自动切换为其他可用支付方式/);
  assert.match(checkout, /gift-\?card\|recharge-\?card\|itunes/);
  assert.match(checkout, /\$\{product\.name \?\? ""\} \$\{product\.slug \?\? ""\}/);
});

test("account API page syncs with real server agent_applications, sidebar shows group & child pending badges, and dashboard adds exposure click rate left of conversion rate", () => {
  const accountApiPage = file("app/account/api/page.tsx");
  const accountApiRoute = file("app/api/account/agent-api/route.ts");
  const badgesRoute = file("app/api/admin/pending-badges/route.ts");
  const adminNav = file("components/admin/admin-navigation.ts");
  const adminSidebar = file("components/admin/AdminSidebar.tsx");
  const adminDashboard = file("app/admin/page.tsx");

  assert.match(accountApiPage, /\/api\/account\/agent-api/);
  assert.match(accountApiPage, /safeLocalStorageRemove\("jianlian_admin_api_applications"\)/);
  assert.match(accountApiRoute, /\.from\("agent_applications"\)/);
  assert.match(accountApiRoute, /\.from\("agent_ip_whitelists"\)/);

  assert.match(badgesRoute, /requireApiAdmin/);
  assert.match(badgesRoute, /agent_applications/);
  assert.match(badgesRoute, /privacy_requests/);
  assert.match(badgesRoute, /refund_requests/);

  assert.match(adminNav, /label: "隐私与导出", href: "\/admin\/privacy-requests"/);
  assert.match(adminSidebar, /\/api\/admin\/pending-badges/);
  assert.match(adminSidebar, /pendingBadges\.tickets \+ pendingBadges\.refunds/);
  assert.match(adminSidebar, /pendingBadges\.apiApplications \+ pendingBadges\.privacyRequests/);
  assert.match(adminSidebar, /href === "\/admin\/privacy-requests"/);
  assert.match(adminSidebar, /href === "\/admin\/refunds"/);

  assert.match(adminDashboard, /uniqueClickVisitorsByToken/);
  assert.match(adminDashboard, /allExposureVisitors/);
  assert.match(adminDashboard, /曝光点击率[\s\S]{0,900}点击转化率/);
  assert.match(adminDashboard, /<option value="exposureClickRate">按曝光点击率<\/option>/);
});

test("Apple ID verify-failed guide is wired into tutorials with 5 clean local assets and zero third-party branding", () => {
  const guide = file("components/account/AppleIdVerifyFailedTutorial.tsx");
  const tutorialsPage = file("app/tutorials/page.tsx");
  const css = file("components/account/TutorialsGlass.module.css");

  const expectedAssets = [
    "apple-verify-error-overview.png",
    "apple-2fa-step1-continue.png",
    "apple-2fa-step2-phone.png",
    "apple-2fa-step3-submit.png",
    "apple-2fa-step4-code.png",
  ];
  for (const name of expectedAssets) {
    assert.equal(existsSync(join(process.cwd(), "public", "assets", "tutorials", "apple-id", name)), true, `Missing asset: ${name}`);
    assert.match(guide, new RegExp(name.replace(".", "\\.")));
  }
  assert.doesNotMatch(guide, /小咔子|humkt|8gm\.co|bzncxfi3yup/i);
  assert.match(guide, /在「添加受信任电话号码」界面，先核对国家或地区区号（无需海外号）。/);
  assert.match(tutorialsPage, /AppleIdVerifyFailedTutorial/);
  assert.match(tutorialsPage, /登录验证失败解决/);
  assert.match(css, /data-guide=verify-failed/);
});

test("Apple ID giftcard subscription-failed guide is wired into tutorials with 11 watermark-free local assets and zero third-party branding", () => {
  const guide = file("components/account/AppleIdGiftCardSubFailedTutorial.tsx");
  const tutorialsPage = file("app/tutorials/page.tsx");
  const css = file("components/account/TutorialsGlass.module.css");

  const expectedAssets = [
    "apple-giftcard-01-error.png",
    "apple-giftcard-02-us-lang.png",
    "apple-giftcard-03-region-switch.png",
    "apple-giftcard-04-appstore.png",
    "apple-giftcard-05-subs-purchases.png",
    "apple-giftcard-06-unable-purchase.png",
    "apple-giftcard-07-get-more-help.png",
    "apple-giftcard-08-live-chat.png",
    "apple-giftcard-09-contact-form.png",
    "apple-giftcard-10-chat-1.png",
    "apple-giftcard-11-chat-2.png",
  ];
  for (const name of expectedAssets) {
    assert.equal(existsSync(join(process.cwd(), "public", "assets", "tutorials", "apple-id", name)), true, `Missing asset: ${name}`);
    assert.match(guide, new RegExp(name.replace(".", "\\.")));
  }
  assert.doesNotMatch(guide, /掘金|code_Bo|juejin|zhihu|PockytShop|b23\.tv/i);
  assert.match(guide, /https:\/\/getsupport\.apple\.com\/solutions/);
  assert.match(guide, /https:\/\/support\.apple\.com\//);
  assert.match(guide, /data-testid="copy-apple-support-template"/);
  assert.match(tutorialsPage, /AppleIdGiftCardSubFailedTutorial/);
  assert.match(tutorialsPage, /礼品卡订阅失败解决/);
  assert.match(css, /data-guide=giftcard-purchase-failed/);
});

test("help center and my-account storefront pages share smooth enter/exit route transition", () => {
  const transitionMod = file("lib/motion/storefront-page-transition.ts");
  const layout = file("components/layout/PublicLayout.tsx");
  const sidebar = file("components/layout/PublicSidebar.tsx");
  const mobileMenu = file("components/layout/MobileMenu.tsx");
  const globalsCss = file("app/globals.css");

  for (const path of ["/tutorials", "/faq", "/products/account-recharge", "/promotion", "/account/orders", "/account"]) {
    assert.ok(transitionMod.includes(`"${path}"`), `Missing transition path: ${path}`);
  }
  assert.match(transitionMod, /STOREFRONT_PAGE_EXIT_DURATION_MS = 400/);
  assert.match(transitionMod, /getStorefrontSidebarRank/);
  assert.match(layout, /data-storefront-page-stage="true"/);
  assert.match(layout, /storefront-page-enter-down/);
  assert.match(layout, /storefront-page-enter-up/);
  assert.match(sidebar, /startStorefrontPageExit/);
  assert.match(mobileMenu, /startStorefrontPageExit/);
  assert.match(globalsCss, /@keyframes storefront-page-enter-down/);
  assert.match(globalsCss, /@keyframes storefront-page-enter-up/);
  assert.match(globalsCss, /\[data-storefront-page-stage="true"\]\[data-page-exiting="true"\]\[data-page-direction="up"\]/);
});

test("dashboard trend rounds money to 2 decimals and secondary/sub categories use hover marquee for truncated text", () => {
  const trendChart = file("components/admin/dashboard/AdminTrendRechart.tsx");
  const dashboard = file("app/admin/page.tsx");
  const marquee = file("components/ui/HoverMarqueeText.tsx");
  const mall = file("components/products/SupabaseMallContent.tsx");

  assert.match(trendChart, /unit === "money"\) return `¥\$\{n\.toFixed\(2\)\}`/);
  assert.match(dashboard, /payAmount:\s*Number\(rest\.payAmount\.toFixed\(2\)\)/);
  assert.match(marquee, /export default function HoverMarqueeText/);
  assert.match(marquee, /maskImage:/);
  assert.match(mall, /HoverMarqueeText/);
  assert.match(mall, /const stockDisplay = hasStock \? rawStockDisplay : getPublicStockDisplay\(0/);
  assert.match(mall, /data-testid="products-scroll-fade-top"/);
  assert.match(mall, /data-testid="products-scroll-fade-bottom"/);
  assert.match(marquee, /autoScroll\?: boolean/);
});

test("checkout guards topup/PIN products from SIM detail mismatch, protects dark Hero contrast in modal, and upgrades ProductArtwork with 3D glow", () => {
  const checkout = file("app/checkout/page.tsx");
  const mall = file("components/products/SupabaseMallContent.tsx");
  const modalCss = file("components/checkout/LiquidGlassCheckoutModal.module.css");
  const globalsCss = file("app/globals.css");
  const tutorials = file("app/tutorials/page.tsx");

  assert.match(checkout, /function isTopupOrPinCardProduct/);
  assert.match(checkout, /function isTMobileProduct[\s\S]{0,160}if \(isTopupOrPinCardProduct\(product\)\) return false/);
  assert.match(checkout, /function isVodafoneSimProduct[\s\S]{0,160}if \(isTopupOrPinCardProduct\(product\)\) return false/);
  assert.match(checkout, /data-testid="product-artwork-stage"/);
  assert.match(checkout, /resolveArtworkGlowColor/);
  assert.match(checkout, /const ry = \(px - 0\.5\) \* 20/);
  assert.match(checkout, /const rx = \(0\.5 - py\) \* 20/);
  assert.match(checkout, /rounded-\[25%\]/);
  assert.match(checkout, /draggable=\{false\}/);
  assert.match(checkout, /scale-\[1\.03\]/);
  assert.match(checkout, /onPointerDown=\{handlePointerDown\}/);
  assert.match(checkout, /perspective\(580px\)/);
  assert.match(checkout, /data-testid="product-artwork-gloss-film"/);
  assert.match(checkout, /data-auto-intro=\{tilt\.autoIntro \? "true" : undefined\}/);
  assert.match(checkout, /lg:!pt-4 lg:!pb-3 lg:!pl-3\.5 lg:!pr-3/);
  assert.match(checkout, /CheckoutModalSkeleton/);
  assert.match(file("components/checkout/CheckoutModalSkeleton.tsx"), /data-testid="checkout-skeleton-right-actions"/);
  assert.match(file("components/checkout/CheckoutModalSkeleton.tsx"), /max-w-\[1040px\]/);
  assert.match(file("components/checkout/CheckoutModalSkeleton.tsx"), /lg:pt-4 lg:pb-3 lg:pl-3\.5 lg:pr-3/);
  assert.match(globalsCss, /product-artwork-pop 680ms[\s\S]*?backwards;/);
  assert.match(checkout, /--checkout-purchase-width:clamp\(320px,calc\(28%-20px\),372px\)/);
  assert.match(checkout, /catalog-placeholder/);
  assert.doesNotMatch(checkout, /RefinedLoadingOrb/);
  assert.doesNotMatch(checkout, /radial-gradient\(circle at/);
  assert.match(modalCss, /width:\s*min\(1520px,\s*calc\(100vw - 60px\)\)/);
  assert.match(file("components/products/AllProductsContent.tsx"), /catalog-placeholder/);
  assert.match(file("components/products/AllProductsContent.tsx"), /data-testid="all-products-refresh-skeleton"/);
  assert.doesNotMatch(file("components/products/AllProductsContent.tsx"), /RefinedLoadingOrb/);
  assert.match(file("components/layout/PublicTopInfoBar.tsx"), /sm:h-\[52px\]/);
  assert.match(file("components/layout/PublicTopInfoBar.tsx"), /sm:h-\[62px\]/);
  assert.match(file("components/layout/PublicTopInfoBar.tsx"), /lg:w-\[calc\(100%-50px\)\] lg:max-w-\[1490px\]/);
  assert.match(file("app/page.tsx"), /h-\[220px\] sm:h-\[288px\] xl:h-\[300px\] 2xl:h-\[324px\]/);
  assert.match(file("app/page.tsx"), /lg:-mx-\[15px\]/);
  assert.match(file("app/page.tsx"), /h-\[60px\] xl:h-\[66px\]/);
  assert.doesNotMatch(file("app/page.tsx"), /hero-mascots-back/);
  assert.match(file("app/admin/finance/page.tsx"), /写入成本/);
  assert.match(file("app/admin/finance/page.tsx"), /\/api\/admin\/finance\/product-cost/);
  assert.match(file("app/api/admin/finance/product-cost/route.ts"), /requireApiAdmin/);
  assert.match(file("app/api/admin/finance/product-cost/route.ts"), /writeAdminAuditLog/);
  assert.match(file("components/admin/suppliers/supplier-ui-registry.ts"), /code:\s*"didipifa"/);
  assert.match(file("app/api/admin/suppliers/didipifa/route.ts"), /getServerSuperAdminContext/);
  assert.match(file("lib/providers/didipifa/client.ts"), /DIDIPIFA_AUTO_PURCHASE_ENABLED/);
  assert.match(file("lib/providers/didipifa/client.ts"), /https:\/\/didipifa\.net\/api\/v1/);
  assert.match(file("app/page.tsx"), /viewportLocked=\{lockDesktopViewport\}/);
  assert.doesNotMatch(file("app/page.tsx"), /\{item\.tag\}/);
  assert.match(file("app/page.tsx"), /data-testid="home-lower-bento"/);
  assert.match(file("app/page.tsx"), /data-testid="home-categories-bento"/);
  assert.match(file("app/page.tsx"), /data-testid="home-hot-bento"/);
  assert.match(file("app/page.tsx"), /AccountGlass\.module\.css/);
  assert.match(file("app/page.tsx"), /精选商品分类/);
  assert.match(file("app/page.tsx"), /热门分类/);
  assert.doesNotMatch(file("app/page.tsx"), /7×24h 自动发/);
  assert.match(file("app/page.tsx"), /lg:w-\[calc\(100%-80px\)\]/);
  assert.doesNotMatch(file("app/page.tsx"), /lg:mb-\[70px\]/);
  assert.match(file("app/page.tsx"), /HOT_RANK_BADGE_CLASSES/);
  assert.match(file("app/page.tsx"), /Gmail 邮箱/);
  assert.match(file("app/page.tsx"), /Giffgaff 赠5英镑/);
  assert.match(file("app/page.tsx"), /ChatGPT\/Claude\/Grok\/Gemini等订阅/);
  assert.doesNotMatch(file("app/page.tsx"), /hotMinPrices/);
  assert.match(file("app/page.tsx"), /推广返 3%/);
  assert.match(file("app/page.tsx"), /normalizeHomeHeroCarouselConfig/);
  assert.match(file("app/page.tsx"), /resolveVariantImageForViewport/);
  assert.match(file("lib/home-hero-carousel.ts"), /href:\s*"https:\/\/naifuair\.com"/);
  assert.match(file("lib/home-hero-carousel.ts"), /id:\s*"jianlian-brand-showcase"/);
  assert.match(file("lib/settings/types.ts"), /home_hero_carousel_config/);
  assert.match(file("app/admin/settings/page.tsx"), /AdminHeroCarouselManager/);
  assert.match(file("components/admin/settings/AdminHeroCarouselManager.tsx"), /data-testid="admin-hero-live-preview"/);
  for (const bannerName of [
    "brand-hero-20261201-s1-wide-v2.webp",
    "brand-hero-20261201-s1-desktop-v2.webp",
    "brand-hero-20261201-s1-mobile-v2.webp",
    "brand-hero-20261201-s2-wide-v2.webp",
    "brand-hero-20261201-s2-desktop-v2.webp",
    "brand-hero-20261201-s2-mobile-v2.webp",
    "naifuair-hero-banner-v3-1.webp",
    "naifuair-hero-banner-v3-2.webp",
    "naifuair-hero-banner-v3-2-mobile.webp",
    "naifuair-hero-banner-v2-3.webp",
  ]) {
    assert.match(file("lib/home-hero-carousel.ts"), new RegExp(bannerName.replace(".", "\\.")));
    assert.equal(existsSync(join(process.cwd(), "public", "assets", "banners", bannerName)), true);
  }
  assert.equal(existsSync(join(process.cwd(), "public", "assets", "ai-muse-icon.png")), true);
  assert.match(file("app/checkout/page.tsx"), /MuseInviteCodeInput/);
  assert.match(file("app/checkout/page.tsx"), /MuseProductDetails/);
  assert.doesNotMatch(file("app/promotion/page.tsx"), /同 IP 自动风控校验/);
  assert.match(file("app/page.tsx"), /data-testid="hero-carousel-prev"/);
  assert.match(file("app/page.tsx"), /data-testid="hero-carousel-next"/);
  assert.match(file("app/page.tsx"), /\/mascots\/deepseek-sleep\.png/);
  assert.doesNotMatch(file("app/page.tsx"), /\/mascots\/gemini-/);
  assert.doesNotMatch(file("app/page.tsx"), /\/mascots\/chatgpt-/);
  assert.match(mall, /activeModalProductId=\{quickCheckoutProduct\}/);
  assert.match(mall, /if \(!activeModalProductId\)[\s\S]{0,60}setSelectedProductId\(""\)/);
  assert.match(modalCss, /section:not\(\[class\*="text-white"\]\):not\(\[class\*="bg-gradient-"\]\)/);
  assert.match(modalCss, /--scroll-fade-size:\s*22px/);
  assert.match(modalCss, /padding:\s*16px;/);
  assert.match(modalCss, /border-radius:\s*18px\s*!important/);
  assert.match(checkout, /data-testid="checkout-detail-scroll-fade-top"/);
  assert.match(checkout, /data-testid="checkout-detail-scroll-fade-bottom"/);
  assert.match(checkout, /data-preselected=/);
  assert.match(checkout, /detail-scroll-fade/);
  assert.match(globalsCss, /\.detail-scroll-fade/);
  assert.match(globalsCss, /@keyframes product-artwork-pop/);
  assert.match(tutorials, /scroll-fade-y/);
  assert.match(tutorials, /RequiredReadingTutorial/);
  assert.match(file("components/account/RequiredReadingTutorial.tsx"), /data-testid="tutorial-required-reading"/);
  assert.match(file("components/account/RequiredReadingTutorial.tsx"), /data-testid="required-guide-filter-indicator"/);

  const accountApi = file("app/account/api/page.tsx");
  const apiDocs = file("components/docs/ApiDocsClient.tsx");
  const accountSecurity = file("app/account/security/page.tsx");
  const modalSkeleton = file("components/checkout/CheckoutModalSkeleton.tsx");
  assert.match(checkout, /rx:\s*0,\s*\r?\n\s*ry:\s*-4\.8/);
  assert.match(modalSkeleton, /data-testid="checkout-skeleton-metrics-frame"/);
  assert.match(modalSkeleton, /data-testid="checkout-skeleton-detail-frame"/);
  assert.match(accountApi, /data-testid="account-api-apply-card"/);
  assert.match(accountApi, /data-testid="account-api-status-loading"/);
  assert.match(accountApi, /data-account-ready=\{!statusLoading\}/);
  assert.match(accountApi, /flex min-h-0 flex-1 flex-col items-center justify-center/);
  assert.match(accountApi, /placeholder="例如:个人开发者"/);
  assert.match(accountApi, /placeholder="例如:分销"/);
  assert.match(accountApi, /auth-panel-enter/);
  assert.match(accountApi, /auth-panel-leave/);
  assert.doesNotMatch(accountApi, /triggerWaterRippleTransition/);
  assert.match(apiDocs, /data-testid="api-docs-toc-indicator"/);
  assert.match(apiDocs, /data-testid="api-docs-mobile-toc-indicator"/);
  assert.match(apiDocs, /auth-panel-enter/);
  assert.match(apiDocs, /auth-panel-leave/);
  assert.doesNotMatch(apiDocs, /triggerWaterRippleTransition/);
  assert.match(accountSecurity, /data-testid="security-tab-indicator"/);
  assert.match(accountSecurity, /auth-panel-enter/);
  assert.match(accountSecurity, /auth-panel-leave/);
  assert.doesNotMatch(accountSecurity, /space-y-4 overflow-y-auto pr-1">\s*(?:\/\*[\s\S]*?\*\/\s*)?<input[\s\S]{0,220}className="sr-only"/);
});
