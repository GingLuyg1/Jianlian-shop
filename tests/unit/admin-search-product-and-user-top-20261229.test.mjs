import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel) {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

test("[ADMIN-ORDER-SEARCH-PRODUCT] listAdminOrders resolves orders by order_items and products with descending order, UUID filter, and bounded IDs", () => {
  const src = read("lib/orders/order-queries.ts");
  const ordersPage = read("app/admin/orders/page.tsx");

  assert.match(src, /from\("order_items"\)/);
  assert.match(src, /product_name\.ilike\.\$\{likeTerm\},product_slug\.ilike\.\$\{likeTerm\},sku_title\.ilike\.\$\{likeTerm\},sku_code\.ilike\.\$\{likeTerm\}/);
  assert.match(src, /from\("products"\)/);
  assert.match(src, /name\.ilike\.\$\{likeTerm\},slug\.ilike\.\$\{likeTerm\}/);
  assert.match(src, /\.order\("created_at", \{ ascending: false \}\)/);
  assert.match(src, /\/\\^\[0-9a-f-\]\{36\}\$\/i|uuidRegex/);
  assert.match(src, /\.slice\(0,\s*120\)/);
  assert.match(ordersPage, /商品名称/);
});

test("[ADMIN-GLOBAL-SEARCH-PRODUCT-AND-USER-TOP] resolves linked orders via products/order_items, deduplicates, and pins users group first", () => {
  const src = read("lib/admin/global-search.ts");

  assert.match(src, /from\("order_items"\)/);
  assert.match(src, /orderItemTitleMap/);
  assert.match(src, /商品：\$\{orderItemTitleMap\.get\(String\(row\.id\)\)\}/);
  assert.match(src, /mergedOrderRowMap/);
  assert.match(src, /findIndex\(\(group\) => group\.group === "users" && group\.results\.length > 0\)/);
  assert.match(src, /userGroupIndex > 0/);
});

test("[ADMIN-GLOBAL-SEARCH-UI] supports 5-item group folding, Ctrl+K shortcut, pinned user badge, and liquid glass popover", () => {
  const src = read("components/admin/AdminGlobalSearch.tsx");

  assert.match(src, /DEFAULT_GROUP_VISIBLE_COUNT = 5/);
  assert.match(src, /展开剩余 \{hiddenCount\} 条/);
  assert.match(src, /收起/);
  assert.match(src, /event\.metaKey \|\| event\.ctrlKey/);
  assert.match(src, /event\.key\.toLowerCase\(\) === "k"/);
  assert.match(src, /Ctrl K/);
  assert.match(src, /账户直达/);
  assert.match(src, /glass\.searchPopover/);
  assert.match(src, /glass\.userPinBadge/);
  assert.match(src, /aria-label="清空搜索"/);
});

test("[ADMIN-NAV-LOOKUP-HIDDEN] removes lookup buttons and hint banners across all admin pages while preserving /admin/lookup route and API", () => {
  const nav = read("components/admin/admin-navigation.ts");
  const topBar = read("components/admin/AdminTopBar.tsx");
  const payments = read("components/admin/payments/AdminPaymentRecordsPage.tsx");
  const refunds = read("app/admin/refunds/page.tsx");
  const coupons = read("app/admin/coupons/page.tsx");
  const inventory = read("app/admin/inventory/page.tsx");
  const glassIndex = read("components/admin/glass/index.ts");
  const lookupPage = read("app/admin/lookup/page.tsx");
  const lookupApi = read("app/api/admin/lookup/route.ts");

  assert.doesNotMatch(nav, /label: "查单工作台"/);
  assert.match(nav, /routePrefixes:\s*\[[\s\S]*"\/admin\/lookup"/);
  assert.doesNotMatch(topBar, /href="\/admin\/lookup"/);
  assert.doesNotMatch(glassIndex, /GlassOpsHintBanner/);
  for (const src of [payments, refunds, coupons, inventory]) {
    assert.doesNotMatch(src, /GlassOpsHintBanner/);
    assert.doesNotMatch(src, /href="\/admin\/lookup"/);
    assert.doesNotMatch(src, /lookupHref="\/admin\/lookup"/);
    assert.doesNotMatch(src, /查单工作台/);
  }
  assert.ok(lookupPage.length > 0);
  assert.ok(lookupApi.length > 0);
});

test("[ADMIN-MOTION-AND-GLASS] applies smooth collapse, page reveal, popover animation, and reduced-motion/transparency fallbacks", () => {
  const premiumCss = read("components/admin/v2/AdminPremiumGlass.module.css");
  const liquidCss = read("components/admin/glass/AdminLiquidGlass.module.css");
  const sidebar = read("components/admin/AdminSidebar.tsx");
  const topBar = read("components/admin/AdminTopBar.tsx");
  const bell = read("components/admin/AdminAttentionBell.tsx");
  const v2Css = read("components/admin/v2/AdminV2.module.css");

  assert.match(premiumCss, /@keyframes adminPageReveal/);
  assert.match(premiumCss, /@keyframes adminPopoverEnter/);
  assert.match(premiumCss, /\.navGroupCollapse/);
  assert.match(premiumCss, /grid-template-rows:\s*0fr/);
  assert.match(premiumCss, /grid-template-rows:\s*1fr/);
  assert.match(premiumCss, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.navGroupCollapse[\s\S]*animation:\s*none !important;/);
  assert.match(premiumCss, /@media \(prefers-reduced-transparency: reduce\)[\s\S]*\.searchPopover/);

  assert.match(liquidCss, /cubic-bezier\(0\.22, 1, 0\.36, 1\)/);
  assert.match(liquidCss, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.glassCardInteractive:hover[\s\S]*transform:\s*none !important;/);

  assert.match(sidebar, /glass\.navGroupCollapse/);
  assert.match(sidebar, /data-open=\{open \? "true" : "false"\}/);
  assert.match(sidebar, /tabIndex=\{open \? undefined : -1\}/);
  assert.match(sidebar, /glass\.brandMark/);
  assert.match(sidebar, /event\.propertyName === "grid-template-rows"/);

  assert.match(topBar, /glass\.navGroupCollapse/);
  assert.match(topBar, /glass\.adminProfileChip/);
  assert.match(bell, /glass\.detailDrawer/);

  assert.match(v2Css, /\.control \{[\s\S]*transform:\s*none !important;/);
  assert.doesNotMatch(sidebar + topBar + read("components/admin/AdminGlobalSearch.tsx"), /(?:hover|active):scale-|shadow-sm/);
});

test("[ADMIN-PRODUCT-MODAL-PORTAL] avoids containing-block transform on workspace and keeps edit modal full-screen with sticky footer", () => {
  const premiumCss = read("components/admin/v2/AdminPremiumGlass.module.css");
  const dialogs = read("components/admin/products/AdminProductDialogs.tsx");

  const revealMatch = premiumCss.match(/@keyframes adminPageReveal\s*\{[\s\S]*?\n\}/);
  assert.ok(revealMatch, "adminPageReveal keyframes must exist");
  assert.doesNotMatch(revealMatch[0], /transform:/);
  assert.match(premiumCss, /@keyframes adminBackdropFade/);
  assert.match(premiumCss, /@keyframes adminModalEnter/);
  assert.match(premiumCss, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.modalBackdrop[\s\S]*\.modalPanel/);

  assert.match(dialogs, /createPortal\(/);
  assert.match(dialogs, /document\.body/);
  assert.match(dialogs, /z-\[45\]/);
  assert.match(dialogs, /flex min-h-0 flex-1 flex-col overflow-hidden/);
  assert.match(dialogs, /flex shrink-0 justify-end gap-2 border-t/);
  assert.doesNotMatch(dialogs, /max-h-\[calc\(100dvh-84px\)\]/);
  assert.doesNotMatch(dialogs, /max-h-\[calc\(100vh-48px\)\]/);
  assert.doesNotMatch(dialogs, /bg-white\/98/);
  assert.match(dialogs, /bg-white\/95/);
});
