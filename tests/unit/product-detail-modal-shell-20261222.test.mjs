import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { resolveProductDetailCloseHref } from "../../lib/products/product-detail-close-href.mjs";

const REPO_ROOT = process.cwd();
const readRepoFile = (relPath) => fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");

test("[Modal-SEO 1] resolveProductDetailCloseHref maps root category slugs, infers fallbacks, and preserves /en prefix", () => {
  // Explicit root category slug mapping (zh-CN & en)
  assert.equal(resolveProductDetailCloseHref({ rootCategorySlug: "sim-cards" }), "/products/sim-cards");
  assert.equal(resolveProductDetailCloseHref({ rootCategorySlug: "gift-cards" }), "/products/gift-cards");
  assert.equal(resolveProductDetailCloseHref({ rootCategorySlug: "digital-accounts" }), "/products/digital-accounts");
  assert.equal(resolveProductDetailCloseHref({ rootCategorySlug: "ai-membership" }), "/products/ai-membership");
  assert.equal(resolveProductDetailCloseHref({ rootCategorySlug: "account-recharge" }), "/products/account-recharge");
  assert.equal(resolveProductDetailCloseHref({ rootCategorySlug: "sms-code" }), "/products/all");

  assert.equal(
    resolveProductDetailCloseHref({ rootCategorySlug: "sim-cards", locale: "en" }),
    "/en/products/sim-cards"
  );
  assert.equal(
    resolveProductDetailCloseHref({ rootCategorySlug: "gift-cards", locale: "en" }),
    "/en/products/gift-cards"
  );
  assert.equal(
    resolveProductDetailCloseHref({ rootCategorySlug: "ai-membership", locale: "en" }),
    "/en/products/ai-membership"
  );

  // Fallback inference when category tree is unavailable
  assert.equal(
    resolveProductDetailCloseHref({
      product: { slug: "sim-haha", name: "香港 Haha SIM 保号电话卡" },
    }),
    "/products/sim-cards"
  );
  assert.equal(
    resolveProductDetailCloseHref({
      product: { slug: "giffgaff-sim-blank", name: "英国 Giffgaff 实体空白卡" },
    }),
    "/products/sim-cards"
  );
  assert.equal(
    resolveProductDetailCloseHref({
      product: { slug: "ee-pin-united-kingdom", name: "EE 英国话费充值卡" },
    }),
    "/products/gift-cards"
  );
  assert.equal(
    resolveProductDetailCloseHref({
      product: { slug: "google-play-japan", name: "日本 Google Play 礼品卡" },
    }),
    "/products/gift-cards"
  );
  assert.equal(
    resolveProductDetailCloseHref({
      product: { slug: "ai-gpt-cdk-tr-plus-1m", name: "ChatGPT Plus 会员充值" },
    }),
    "/products/ai-membership"
  );
  assert.equal(
    resolveProductDetailCloseHref({
      product: { slug: "dig-gmail-std", name: "Google Gmail 邮箱成品号" },
    }),
    "/products/digital-accounts"
  );

  // Unknown product safely falls back to /products/all (or /en/products/all)
  assert.equal(
    resolveProductDetailCloseHref({
      product: { slug: "mystery-sku-999", name: "Special Service" },
    }),
    "/products/all"
  );
  assert.equal(
    resolveProductDetailCloseHref({
      product: { slug: "mystery-sku-999", name: "Special Service" },
      locale: "en",
    }),
    "/en/products/all"
  );
});

test("[Modal-SEO 2] /products/[id] and /en/products/[id] render centered rounded modal-style card with white left scroll column and warm-gray right purchase column", () => {
  const detailPage = readRepoFile("app/products/[id]/page.tsx");
  const enDetailPage = readRepoFile("app/en/products/[id]/page.tsx");
  const modalCss = readRepoFile("components/checkout/LiquidGlassCheckoutModal.module.css");

  // /en/products/[id] re-exports the exact same unified page
  assert.match(enDetailPage, /export \{ default \} from "@\/app\/products\/\[id\]\/page"/);

  // Centered white rounded floating card shell (matching modal specification, expanded to 1220px for P1-3)
  assert.match(detailPage, /data-testid="product-detail-modal-card"/);
  assert.match(detailPage, /max-w-\[1220px\]/);
  assert.match(detailPage, /lg:rounded-\[28px\]/);
  assert.match(detailPage, /bg-white/);
  assert.match(detailPage, /shadow-\[0_24px_80px_rgba\(15,23,42,0\.12\)\]/);
  assert.match(detailPage, /border-slate-200\/80/);

  // Desktop 2-column split: left white scrollable detail + fixed 372px warm-gray purchase pane
  assert.match(detailPage, /lg:grid-cols-\[minmax\(0,1fr\)_372px\]/);
  assert.match(detailPage, /data-testid="product-detail-left"/);
  assert.match(detailPage, /data-testid="product-detail-right-pane"/);
  assert.match(detailPage, /bg-\[#f8f6f3\]\/90/);

  // Right header actions: share pill on left + circular X close link to category on right
  assert.match(detailPage, /data-testid="product-detail-share-button"/);
  assert.match(detailPage, /className=\{modalStyles\.shareActionBtn\}/);
  assert.match(detailPage, /data-testid="product-detail-close-button"/);
  assert.match(detailPage, /href=\{closeCategoryHref\}/);
  assert.match(detailPage, /className=\{modalStyles\.closeCircle\}/);
  assert.match(detailPage, /resolveProductDetailCloseHref\(/);

  // Left detail surface strips redundant white wrapper borders while preserving dark hero & rose callouts
  assert.match(detailPage, /modalStyles\.standaloneDetailSurface/);
  assert.match(modalCss, /\.standaloneDetailSurface\s+:global\(/);

  // Mobile responsive single-column + bottom checkout drawer preserved
  assert.match(detailPage, /<CheckoutMobileDrawer/);
  assert.match(detailPage, /drawerSidebar/);
  assert.match(detailPage, /mobileNavigationUntilLg/);
  assert.match(detailPage, /viewportLocked=\{lockDesktopViewport\}/);
  assert.match(detailPage, /mobileFooterBottomInset/);

  // SSR fallback mirrors the centered modal card structure to eliminate layout shift
  const ssrFallbackSection = detailPage.slice(
    detailPage.indexOf("function ProductDetailSsrFallback("),
    detailPage.indexOf("export default function ProductDetailPage(")
  );
  assert.match(ssrFallbackSection, /data-testid="product-detail-modal-card"/);
  assert.match(ssrFallbackSection, /max-w-\[1220px\]/);
  assert.match(ssrFallbackSection, /lg:h-\[min\(calc\(100dvh-96px\),860px\)\]/);
  assert.match(ssrFallbackSection, /lg:rounded-\[28px\]/);
  assert.match(ssrFallbackSection, /lg:grid-cols-\[minmax\(0,1fr\)_372px\]/);
  assert.match(ssrFallbackSection, /href=\{closeCategoryHref\}/);
});

test("[Modal-SEO 3] PublicLayout drawerSidebar collapses docked sidebar while keeping top disclaimer marquee, Xilu Hub announcement, and footer /refund link", () => {
  const publicLayout = readRepoFile("components/layout/PublicLayout.tsx");
  const topInfoBar = readRepoFile("components/layout/PublicTopInfoBar.tsx");
  const announcementModal = readRepoFile("components/layout/StorefrontAnnouncementModal.tsx");

  // drawerSidebar only puts sidebar in drawer mode; it NEVER hides topbar or footer
  assert.match(publicLayout, /drawerSidebar\?: boolean;/);
  assert.match(publicLayout, /const sidebarDrawerMode = isHomeRoute \|\| immersiveHome \|\| drawerSidebar;/);
  assert.match(publicLayout, /<PublicTopInfoBar/);
  assert.match(publicLayout, /floatingOverlay=\{immersiveHome\}/);
  assert.match(publicLayout, /\{!immersiveHome \? \(/);
  assert.doesNotMatch(publicLayout, /drawerSidebar && "!hidden/);

  // Top disclaimer marquee & Xilu Hub brand attribution & footer /refund link intact
  assert.match(topInfoBar, /animate-marquee-track/);
  assert.match(topInfoBar, /严禁用于违法犯罪活动/);
  assert.match(announcementModal, /Xilu Hub/);
  assert.match(publicLayout, /data-testid="public-site-footer"/);
  assert.match(publicLayout, /href="\/refund"[\s\S]{0,80}退款政策/);
});

test("[Modal-SEO 4] Strict single <h1> across live page, SSR fallback, and special detail templates (sim-haha, giffgaff-sim-blank, EE topup, gift cards) plus JSON-LD and checkout invariants", () => {
  const detailPage = readRepoFile("app/products/[id]/page.tsx");
  const seoShell = readRepoFile("components/products/ProductSeoShell.tsx");
  const checkoutHook = readRepoFile("hooks/checkout/useCheckoutState.ts");
  const purchasePanel = readRepoFile("components/checkout/CheckoutPurchasePanel.tsx");

  const contentSection = detailPage.slice(
    detailPage.indexOf("function ProductDetailContent("),
    detailPage.indexOf("function ProductDetailSsrFallback(")
  );
  const ssrFallbackSection = detailPage.slice(
    detailPage.indexOf("function ProductDetailSsrFallback("),
    detailPage.indexOf("export default function ProductDetailPage(")
  );

  assert.equal((contentSection.match(/<h1\b/g) ?? []).length, 1);
  assert.equal((ssrFallbackSection.match(/<h1\b/g) ?? []).length, 1);
  assert.doesNotMatch(seoShell, /<h1\b/);

  // None of the embedded rich detail templates render a competing <h1>
  for (const templateRel of [
    "components/products/details/HahaSimProductDetails.tsx",
    "components/products/details/GiffgaffSimProductDetails.tsx",
    "components/products/details/SimTopupServiceProductDetails.tsx",
    "components/products/details/BrandGiftCardProductDetails.tsx",
    "components/products/details/AppleGiftCardProductDetails.tsx",
  ]) {
    assert.doesNotMatch(
      readRepoFile(templateRel),
      /<h1\b/,
      `${templateRel} must not render an extra <h1>`
    );
  }

  // SEO metadata & JSON-LD intact
  assert.match(seoShell, /productJsonLd\(/);
  assert.match(seoShell, /productBreadcrumbJsonLd\(/);
  assert.match(seoShell, /alternatePaths:\s*\{\s*zhPath,\s*enPath\s*\}/);

  // Core checkout & payment invariants untouched
  assert.match(detailPage, /initialSkus:\s*initialSeo\.skus/);
  assert.match(checkoutHook, /const \[confirmed,\s*setConfirmed\] = useState\(false\);/);
  assert.doesNotMatch(purchasePanel, /data-testid="checkout-fee-breakdown"/);
  assert.match(purchasePanel, /\{submitAmountLabel\}/);
  assert.match(purchasePanel, /TurnstileWidget/);
});

test("[Modal-SEO 5] Red-team P1 & P2 contracts: short-desktop scroll unlock, 768-1023px footer visibility, @container metrics fit, preorder SSR, /en fallback, and bulk dialog", () => {
  const detailPage = readRepoFile("app/products/[id]/page.tsx");
  const publicLayout = readRepoFile("components/layout/PublicLayout.tsx");
  const modalCss = readRepoFile("components/checkout/LiquidGlassCheckoutModal.module.css");
  const seoShell = readRepoFile("components/products/ProductSeoShell.tsx");

  // P1-1: Short desktop viewports (<=760px height, e.g. 1366x768) unlock viewport lock, tighten vertical inset to 96px,
  // allow natural page scroll with min-h-[600px], and keep right aside vertically scrollable as fallback
  assert.match(detailPage, /window\.matchMedia\("\(max-height: 760px\)"\)/);
  assert.match(detailPage, /const lockDesktopViewport = !isMobile && !isShortDesktopViewport;/);
  assert.match(detailPage, /lg:h-\[min\(calc\(100dvh-96px\),860px\)\]/);
  assert.match(detailPage, /lg:min-h-\[600px\]/);
  assert.match(detailPage, /lg:overflow-y-auto/);
  assert.match(modalCss, /@media \(min-width: 1024px\) and \(max-height: 760px\)/);

  // P1-2: 768px-1023px narrow desktop (mobileNavigationUntilLg) keeps footer in static flow with pb-24 clearance above sticky bar
  assert.match(
    publicLayout,
    /mobileNavigationUntilLg\s*\?\s*"lg:pointer-events-none lg:fixed lg:bottom-0 lg:left-\[var\(--storefront-main-offset\)\] lg:right-0 lg:z-20 lg:mt-0 lg:flex lg:(?:min-)?h-\[24px\]/
  );
  assert.match(publicLayout, /isMobile && mobileFooterBottomInset && "pb-24"/);

  // P1-3: Left column uses native CSS @container queries (<560px stacked, 560-659px 144px artwork, >=660px 176px artwork)
  // and 3-column metrics bar widens delivery column (1.25fr) with clean wrapping to avoid truncation
  assert.match(detailPage, /modalStyles\.standaloneLeftContainer/);
  assert.match(detailPage, /modalStyles\.standaloneSummaryHeader/);
  assert.match(detailPage, /modalStyles\.standaloneMetricsBar/);
  assert.match(detailPage, /grid-cols-\[minmax\(0,0\.9fr\)_minmax\(0,0\.85fr\)_minmax\(0,1\.25fr\)\]/);
  assert.match(modalCss, /container-type:\s*inline-size;/);
  assert.match(modalCss, /@container product-detail-left \(min-width: 560px\)/);
  assert.match(modalCss, /@container product-detail-left \(min-width: 660px\)/);
  assert.match(modalCss, /\.standaloneMetricsBar\s+:global\(span\.truncate\)/);

  // P2-1: ProductDetailSsrFallback excludes preorder products from sold-out status
  const ssrFallbackSection = detailPage.slice(
    detailPage.indexOf("function ProductDetailSsrFallback("),
    detailPage.indexOf("export default function ProductDetailPage(")
  );
  assert.match(ssrFallbackSection, /isPreorderDeliveryMode\(product\.delivery_type,\s*product\.metadata\)/);
  assert.match(ssrFallbackSection, /const soldOut = product\.status === "sold_out" \|\| \(!isPreorder && stock <= 0\);/);

  // P2-2: /en pathname fallback protects locale during transient DB lookup degradation
  assert.match(detailPage, /usePathname\(\)/);
  assert.match(detailPage, /pathname === "\/en" \|\| Boolean\(pathname\?\.startsWith\("\/en\/"\)\)/);
  assert.match(seoShell, /if \(productLookupFailed\)[\s\S]{0,360}localizedSummary=\{\{[\s\S]{0,120}locale,/);

  // P2-3: CheckoutDialogs receives bitrefillBulkDialogOpen / setBitrefillBulkDialogOpen
  assert.match(detailPage, /bitrefillBulkDialogOpen=\{bitrefillBulkDialogOpen\}/);
  assert.match(detailPage, /setBitrefillBulkDialogOpen=\{setBitrefillBulkDialogOpen\}/);
});
