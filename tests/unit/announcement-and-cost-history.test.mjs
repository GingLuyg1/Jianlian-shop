import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  applyVersionedCostToMetadata,
  COST_HISTORY_EPOCH_ISO,
  extractMetadataCostCnyAtTime,
  normalizeCostHistory,
} from "../../lib/admin/metadata-cost.mjs";
import { computeFinanceCostSummary } from "../../lib/admin/finance-cost.ts";
import {
  formatStorefrontProductName,
  resolveProductBrandImageUrl,
  resolveSimCarrierBrandIcon,
} from "../../lib/products/sim-brand-presentation.ts";

const ROOT = process.cwd();
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

test("Versioned product cost preserves historical order costs when cost changes for future orders", () => {
  // 1. Initial unconfigured cost -> first fill ¥26 with default 'auto' resolves to retroactive
  const afterInitial = applyVersionedCostToMetadata({}, 26, {
    effectiveMode: "auto",
    effectiveFrom: "2026-12-20T06:00:00.000Z",
    updatedBy: "admin@example.com",
  });
  assert.equal(afterInitial.cost_price, 26);
  assert.equal(afterInitial.cost_price_cny, 26);
  const hist1 = normalizeCostHistory(afterInitial.cost_history);
  assert.equal(hist1.length, 1);
  assert.equal(hist1[0].effective_from, COST_HISTORY_EPOCH_ISO);
  assert.equal(hist1[0].cost_cny, 26);

  // Order placed before initial backfill immediately gets ¥26
  assert.equal(
    extractMetadataCostCnyAtTime(afterInitial, "2026-12-20T03:21:58.000Z")?.costCny,
    26
  );

  // 2. Price hike from ¥26 -> ¥30 with 'auto' (or 'future_only') freezes historical orders at ¥26
  const afterHike = applyVersionedCostToMetadata(afterInitial, 30, {
    effectiveMode: "auto",
    effectiveFrom: "2026-12-25T10:00:00.000Z",
    updatedBy: "admin@example.com",
  });
  assert.equal(afterHike.cost_price, 30);

  // Earlier order keeps old ¥26; new order gets ¥30
  assert.equal(
    extractMetadataCostCnyAtTime(afterHike, "2026-12-20T03:21:58.000Z")?.costCny,
    26
  );
  assert.equal(
    extractMetadataCostCnyAtTime(afterHike, "2026-12-25T09:59:59.000Z")?.costCny,
    26
  );
  assert.equal(
    extractMetadataCostCnyAtTime(afterHike, "2026-12-25T10:00:00.000Z")?.costCny,
    30
  );
  assert.equal(
    extractMetadataCostCnyAtTime(afterHike, "2026-12-28T12:00:00.000Z")?.costCny,
    30
  );

  // 3. Second adjustment from ¥30 -> ¥24 keeps all three slices distinct
  const afterDrop = applyVersionedCostToMetadata(afterHike, 24, {
    effectiveMode: "future_only",
    effectiveFrom: "2026-12-30T00:00:00.000Z",
  });
  assert.equal(
    extractMetadataCostCnyAtTime(afterDrop, "2026-12-20T03:21:58.000Z")?.costCny,
    26
  );
  assert.equal(
    extractMetadataCostCnyAtTime(afterDrop, "2026-12-26T00:00:00.000Z")?.costCny,
    30
  );
  assert.equal(
    extractMetadataCostCnyAtTime(afterDrop, "2026-12-30T00:00:01.000Z")?.costCny,
    24
  );

  // 4. Finance summary across a date range spanning the cost change sums exact per-order costs
  const summary = computeFinanceCostSummary({
    gmv: 204,
    recharge: 0,
    paidOrders: [
      { id: "ord-1", total_amount: 68, payment_method: "balance", created_at: "2026-12-20T03:21:58.000Z" },
      { id: "ord-2", total_amount: 68, payment_method: "balance", created_at: "2026-12-26T08:00:00.000Z" },
      { id: "ord-3", total_amount: 68, payment_method: "balance", created_at: "2026-12-31T08:00:00.000Z" },
    ],
    orderItems: [
      {
        id: "item-1",
        order_id: "ord-1",
        product_id: "prod-gg",
        sku_id: "sku-gg",
        product_name: "Giffgaff 白卡 · 包邮",
        quantity: 1,
        unit_price: 68,
        line_total: 68,
        created_at: "2026-12-20T03:21:58.000Z",
      },
      {
        id: "item-2",
        order_id: "ord-2",
        product_id: "prod-gg",
        sku_id: "sku-gg",
        product_name: "Giffgaff 白卡 · 包邮",
        quantity: 1,
        unit_price: 68,
        line_total: 68,
        created_at: "2026-12-26T08:00:00.000Z",
      },
      {
        id: "item-3",
        order_id: "ord-3",
        product_id: "prod-gg",
        sku_id: "sku-gg",
        product_name: "Giffgaff 白卡 · 包邮",
        quantity: 1,
        unit_price: 68,
        line_total: 68,
        created_at: "2026-12-31T08:00:00.000Z",
      },
    ],
    products: [{ id: "prod-gg", name: "Giffgaff 白卡 · 包邮", price: 68 }],
    costData: {
      fulfillmentCostByItemId: {},
      skuCostBySkuId: { "sku-gg": { costCny: 24, source: "metadata_cost" } },
      productCostByProductId: { "prod-gg": { costCny: 24, source: "metadata_cost" } },
      skuCostHistoryBySkuId: { "sku-gg": normalizeCostHistory(afterDrop.cost_history) },
      productCostHistoryByProductId: { "prod-gg": normalizeCostHistory(afterDrop.cost_history) },
      orderPaymentMethodById: { "ord-1": "balance", "ord-2": "balance", "ord-3": "balance" },
      orderItems: [],
    },
  });

  // Exact total cost = 26 + 30 + 24 = 80 (NOT 24 * 3 = 72)
  assert.equal(summary.totalCost, 80);
  assert.equal(summary.grossProfit, 124);
  assert.equal(summary.productCostRows[0].totalCost, 80);
  assert.equal(Number(summary.productCostRows[0].cost?.toFixed(2)), 26.67);
});

test("Explicit future_only on previously unconfigured cost does not retroactively charge earlier orders", () => {
  const futureOnlyFromUnconfigured = applyVersionedCostToMetadata({}, 28, {
    effectiveMode: "future_only",
    effectiveFrom: "2026-12-25T00:00:00.000Z",
  });
  assert.equal(
    extractMetadataCostCnyAtTime(futureOnlyFromUnconfigured, "2026-12-20T00:00:00.000Z"),
    null
  );
  assert.equal(
    extractMetadataCostCnyAtTime(futureOnlyFromUnconfigured, "2026-12-25T00:00:00.000Z")?.costCny,
    28
  );

  // Retroactive override corrects typos across all history
  const corrected = applyVersionedCostToMetadata(futureOnlyFromUnconfigured, 25, {
    effectiveMode: "retroactive",
  });
  assert.equal(extractMetadataCostCnyAtTime(corrected, "2026-12-20T00:00:00.000Z")?.costCny, 25);
  assert.equal(extractMetadataCostCnyAtTime(corrected, "2026-12-28T00:00:00.000Z")?.costCny, 25);
});

test("Announcement modal uses 2-column Liquid Glass layout, embeds Xilu Hub in official-domain entry, and Muse uses 成品 / 代充", () => {
  const modalSrc = read("components/layout/StorefrontAnnouncementModal.tsx");
  assert.match(modalSrc, /HOME_PARTNER_PROMO_SLOTS/);
  assert.match(modalSrc, /announcement-xilu-hub-strip/);
  assert.match(modalSrc, /isOfficialDomainAnnouncement/);
  assert.match(modalSrc, /announcement-list-slider/);
  assert.match(modalSrc, /announcementDetailSwapDown/);
  assert.match(modalSrc, /announcementDetailSwapUp/);
  assert.match(modalSrc, /Xilu Hub · 三站互通/);
  assert.match(modalSrc, /Jianlian × Weave Tok × 奶芙云/);
  assert.match(modalSrc, /announcementGlassSurface/);
  assert.match(modalSrc, /announcementEcoCard/);
  assert.match(modalSrc, /md:grid-cols-\[310px_minmax\(0,1fr\)\]/);

  const homeSrc = read("components/home/FlagshipHomeExperience.tsx");
  assert.match(homeSrc, /name:\s*"Muse 成品 \/ 代充"/);
  assert.doesNotMatch(homeSrc, /Muse \/ AI 效率套件/);
});

test("UI polish and 1:1 skeleton alignment contracts (contact glass, records parity, eco transfer, orders, checkout, catalog, api)", () => {
  // 1. Contact modal uses translucent warm porcelain glass
  const layoutSrc = read("components/layout/PublicLayout.tsx");
  assert.match(layoutSrc, /backdrop-blur-2xl/);
  assert.match(layoutSrc, /from-white\/76 via-\[#FDF7F0\]\/70 to-\[#F8EEE3\]\/74/);

  // 2. BalanceTransactionRecords aligns with RechargeRecordRow warm porcelain summary card
  const balanceRecordsSrc = read("components/account/BalanceTransactionRecords.tsx");
  assert.match(balanceRecordsSrc, /bg-\[#FAF6F0\]\/85/);
  assert.match(balanceRecordsSrc, /hover:border-\[#dfbe9e\]/);
  assert.match(balanceRecordsSrc, /eco_transfer_out/);

  // 3. RecordLoadingPlaceholder supports explicit count === 0 empty skeleton
  const recordSkeletonSrc = read("components/account/RecordLoadingPlaceholder.tsx");
  assert.match(recordSkeletonSrc, /data-loading-layout="empty"/);
  assert.match(recordSkeletonSrc, /if \(count === 0\)/);

  // 4. EcoTransferOutModal removed broken quick amount preset buttons
  const ecoModalSrc = read("components/eco-transfer/EcoTransferOutModal.tsx");
  assert.doesNotMatch(ecoModalSrc, /QUICK_YUAN_AMOUNTS/);
  assert.doesNotMatch(ecoModalSrc, /最大可转/);

  // 5. Orders page & AccountShell removed "正在加载订单" / "正在准备订单查询页面" text and match guest vs member skeletons
  const ordersPageSrc = read("app/account/orders/page.tsx");
  assert.doesNotMatch(ordersPageSrc, /正在加载订单/);
  assert.doesNotMatch(ordersPageSrc, /订单查询加载中\.\.\./);
  assert.match(ordersPageSrc, /data-orders-skeleton-variant/);
  const shellSrc = read("components/account/AccountShell.tsx");
  assert.doesNotMatch(shellSrc, /正在准备订单查询页面/);
  assert.match(shellSrc, /data-orders-shell-skeleton/);

  // 6. CheckoutModalSkeleton matches 2x2 vs 3x1 metrics and hides SKU grid for single-SKU products
  const checkoutSkeletonSrc = read("components/checkout/CheckoutModalSkeleton.tsx");
  assert.match(checkoutSkeletonSrc, /data-skeleton-metrics=\{resolvedHint\.hideProductSales \? "3x1" : "2x2"\}/);
  assert.match(checkoutSkeletonSrc, /showSkuGrid \? \(/);
  const checkoutPageSrc = read("app/checkout/page.tsx");
  assert.match(checkoutPageSrc, /rememberCheckoutLayoutHint/);

  // 7. AllProductsContent uses dynamic skeleton counts and mobile 2x2 skeleton cards; SupabaseMallContent respects exact knownProductCount
  const allProductsSrc = read("components/products/AllProductsContent.tsx");
  assert.match(allProductsSrc, /mobile-all-product-skeleton-card/);
  assert.match(allProductsSrc, /expectedSkeletonCount/);
  assert.doesNotMatch(allProductsSrc, /Array\.from\(\{ length: 20 \}\)/);
  const mallSrc = read("components/products/SupabaseMallContent.tsx");
  assert.doesNotMatch(mallSrc, /Math\.max\(knownProductCount \|\| 3, 3\)/);

  // 8. AccountApiPage differentiates approved dashboard skeleton vs unapplied/pending 1x1 card skeleton
  const apiPageSrc = read("app/account/api/page.tsx");
  assert.match(apiPageSrc, /data-api-skeleton-variant/);
  assert.match(apiPageSrc, /API_STATUS_LAYOUT_HINT_KEY/);
});

test("International SIM brand icons resolve to existing local carrier assets and strip redundant country prefixes cleanly", () => {
  const cases = [
    {
      name: "意大利 OPTIMA 年卡预付卡 · 到付",
      slug: "sch-218-sim",
      cat: "国际 SIM 卡 / 意大利",
      expectedName: "OPTIMA 年卡预付卡 · 到付",
      expectedIcon: "/assets/carriers/optima.webp",
    },
    {
      name: "意大利 WINDTRE 预付卡 · 到付",
      slug: "sch-203-sim",
      cat: "国际 SIM 卡 / 意大利",
      expectedName: "WINDTRE 预付卡 · 到付",
      expectedIcon: "/assets/carriers/windtre.webp",
    },
    {
      name: "意大利 Kena Mobile 预付卡 · 到付",
      slug: "sch-157-sim",
      cat: "国际 SIM 卡 / 意大利",
      expectedName: "Kena Mobile 预付卡 · 到付",
      expectedIcon: "/assets/carriers/kena-mobile.webp",
    },
    {
      name: "法国 Orange 预付卡 · 到付",
      slug: "sch-154-sim",
      cat: "国际 SIM 卡 / 法国",
      expectedName: "Orange 预付卡 · 到付",
      expectedIcon: "/assets/products/79b6e1e5-e3f5-4a96-87aa-362dadcb41ff.jpg",
    },
    {
      name: "德国 LycaMobile 预付卡 · 到付",
      slug: "sch-46-sim",
      cat: "国际 SIM 卡 / 德国",
      expectedName: "LycaMobile 预付卡 · 到付",
      expectedIcon: "/assets/carriers/lycamobile.webp",
    },
    {
      name: "德国 Variatel 预付卡 · 到付",
      slug: "sch-221-sim",
      cat: "国际 SIM 卡 / 德国",
      expectedName: "Variatel 预付卡 · 到付",
      expectedIcon: "/assets/carriers/variatel.webp",
    },
    {
      name: "德国 Ortel Mobile 选号注册卡 · 到付",
      slug: "sch-65-sim",
      cat: "国际 SIM 卡 / 德国",
      expectedName: "Ortel Mobile 选号注册卡 · 到付",
      expectedIcon: "/assets/carriers/ortel-mobile.webp",
    },
    {
      name: "澳大利亚 Vodafone 原生包年 eSIM",
      slug: "sch-182-esim",
      cat: "国际 SIM 卡 / 澳大利亚",
      expectedName: "Vodafone 原生包年 eSIM",
      expectedIcon: "/assets/products/113db24d-9382-4c13-b15d-eee1effda797.jpg",
    },
    {
      name: "英国 CMLink 英国一次性流量卡（48GB/60GB可选） · 到付",
      slug: "sch-158-sim",
      cat: "国际 SIM 卡 / 英国",
      expectedName: "CMLink 一次性流量卡（48GB/60GB可选） · 到付",
      expectedIcon: "/assets/carriers/cmlink.webp",
    },
    {
      name: "Lebara 西班牙预付卡（3个月有效·三合一卡） · 到付",
      slug: "sch-159-sim",
      cat: "国际 SIM 卡 / 西班牙",
      expectedName: "Lebara 预付卡（3个月有效·三合一卡） · 到付",
      expectedIcon: "/assets/carriers/lebara.webp",
    },
    {
      name: "澳门 CTM 5G Chill 快卡 · 到付",
      slug: "sch-16-sim",
      cat: "国际 SIM 卡 / 中国澳门",
      expectedName: "CTM 5G Chill 快卡 · 到付",
      expectedIcon: "/assets/carriers/ctm.webp",
    },
    {
      name: "加拿大 Chatr 预付卡 · 到付",
      slug: "sch-35-sim",
      cat: "国际 SIM 卡 / 加拿大",
      expectedName: "Chatr 预付卡 · 到付",
      expectedIcon: "/assets/carriers/chatr.webp",
    },
    {
      name: "南非 Vodacom 成品预付卡 · 到付",
      slug: "sch-142-sim",
      cat: "国际 SIM 卡 / 南非",
      expectedName: "Vodacom 成品预付卡 · 到付",
      expectedIcon: "/assets/carriers/vodacom.webp",
    },
    {
      name: "阿根廷 Claro 预付卡 · 到付",
      slug: "sch-76-sim",
      cat: "国际 SIM 卡 / 阿根廷",
      expectedName: "Claro 预付卡 · 到付",
      expectedIcon: "/assets/carriers/claro.webp",
    },
    {
      name: "印尼 Telkomsel Lite 预付卡 · 到付",
      slug: "sch-55-sim",
      cat: "国际 SIM 卡 / 印度尼西亚",
      expectedName: "Telkomsel Lite 预付卡 · 到付",
      expectedIcon: "/assets/carriers/telkomsel.webp",
    },
  ];

  for (const c of cases) {
    const target = { slug: c.slug, name: c.name, category: "sim-cards", categoryLabel: c.cat };
    assert.equal(formatStorefrontProductName(c.name, target), c.expectedName);
    const icon = resolveSimCarrierBrandIcon(target);
    assert.equal(icon, c.expectedIcon);
    assert.equal(existsSync(path.join(ROOT, "public", icon)), true, `Missing asset file on disk: ${icon}`);
  }

  // Preserves SIM 卡服务 top-up country qualifiers, standalone service names, carrier names, and non-SIM items
  assert.equal(
    formatStorefrontProductName("Lyca Mobile 英国话费充值卡（PIN 卡密）", {
      slug: "bitrefill-lycamobile-pin-united-kingdom",
      category: "sim-cards",
      categoryLabel: "国际 SIM 卡 / SIM 卡服务",
    }),
    "Lyca Mobile 英国话费充值卡（PIN 卡密）"
  );
  assert.equal(
    formatStorefrontProductName("香港地址代收", {
      slug: "sim-hk-address-receiving",
      category: "sim-cards",
      categoryLabel: "国际 SIM 卡 / 中国香港",
    }),
    "香港地址代收"
  );
  assert.equal(
    formatStorefrontProductName("澳门电信 大湾区预付卡（蓝卡） · 到付", {
      slug: "sch-15-sim",
      category: "sim-cards",
      categoryLabel: "国际 SIM 卡 / 中国澳门",
    }),
    "澳门电信 大湾区预付卡（蓝卡） · 到付"
  );
  assert.equal(
    formatStorefrontProductName("3HK 国际万能卡 20GB中港澳台395天带香港号 · 到付", {
      slug: "sch-32-sim",
      category: "sim-cards",
      categoryLabel: "国际 SIM 卡 / 中国香港",
    }),
    "3HK 国际万能卡 20GB中港澳台395天带香港号 · 到付"
  );
  assert.equal(
    formatStorefrontProductName("美国 Apple 礼品卡", {
      slug: "gift-apple-us",
      category: "gift-cards",
      categoryLabel: "礼品卡 / Apple",
    }),
    "美国 Apple 礼品卡"
  );

  // Supabase carrier URLs normalize to local static /assets/carriers/*.webp
  assert.equal(
    resolveProductBrandImageUrl(
      "https://qvbovrvybirscaurwuov.supabase.co/storage/v1/object/public/public-assets/carriers/lebara.webp",
      { slug: "sch-27-sim", name: "荷兰 Lebara 预付卡 · 到付", category: "sim-cards" }
    ),
    "/assets/carriers/lebara.webp"
  );

  // Storefront product list views wire both brand icon resolution and clean name formatting
  const mallSrc = read("components/products/SupabaseMallContent.tsx");
  assert.match(mallSrc, /formatStorefrontProductName/);
  const allProductsSrc = read("components/products/AllProductsContent.tsx");
  assert.match(allProductsSrc, /formatStorefrontProductName/);
  const searchBarSrc = read("components/layout/LiquidGlobalSearchBar.tsx");
  assert.match(searchBarSrc, /formatStorefrontProductName/);
  assert.match(searchBarSrc, /resolveProductBrandImageUrl/);
});

test("Round 2 UI polish: fixed announcement frame, seamless sidebar handle backing, icon prewarm, no demo orders, warm login stage, eco prefetch", () => {
  // 1. Fixed announcement modal dimensions
  const modalSrc = read("components/layout/StorefrontAnnouncementModal.tsx");
  assert.match(modalSrc, /data-testid="announcement-modal-frame"/);
  assert.match(modalSrc, /h-\[min\(86dvh,648px\)\]/);
  assert.match(modalSrc, /max-w-\[1080px\]/);

  // 2. Seamless sidebar handle backing (negative inset under drawer panel + synced 320ms curve)
  const sidebarCss = read("components/layout/PublicSidebarGlass.module.css");
  assert.match(sidebarCss, /left:\s*calc\(20px \+ var\(--storefront-sidebar-width, 232px\) - 14px\)/);
  assert.match(sidebarCss, /left:\s*-8px/);
  assert.match(sidebarCss, /left 320ms cubic-bezier\(0\.22, 1, 0\.36, 1\)/);

  // 3. Icon preloader wired across sidebar, SIM catalog, and All Products
  const preloaderSrc = read("lib/catalog/storefront-icon-preloader.ts");
  assert.match(preloaderSrc, /export function prewarmSimCarrierIcons/);
  assert.match(preloaderSrc, /export function prewarmStorefrontCategoryIcons/);
  assert.match(read("components/layout/PublicSidebar.tsx"), /prewarmSimCarrierIcons/);
  assert.match(read("components/products/SupabaseMallContent.tsx"), /prewarmSimCarrierIcons/);
  assert.match(read("components/products/AllProductsContent.tsx"), /prewarmSimCarrierIcons/);

  // 4. Orders page removes admin demo toggle button
  const ordersSrc = read("app/account/orders/page.tsx");
  assert.doesNotMatch(ordersSrc, /admin-demo-orders-toggle/);
  assert.doesNotMatch(ordersSrc, /演示案例 \(8\)/);

  // 5. Eco transfer prefetches on hover and uses 1:1 warm porcelain skeleton without grey flash
  const ecoSrc = read("components/eco-transfer/EcoTransferOutModal.tsx");
  assert.match(ecoSrc, /export function prefetchEcoTransferStatus/);
  assert.match(ecoSrc, /catalog-placeholder/);
  assert.doesNotMatch(ecoSrc, /正在读取跨站划转资格/);
  assert.match(read("app/account/page.tsx"), /prefetchEcoTransferStatus/);
  assert.match(read("app/promotion/page.tsx"), /prefetchEcoTransferStatus/);

  // 6. Login left stage card uses direct AnimatedCharacters import + min-h-[430px] + warm porcelain theme
  const authSrc = read("components/auth/AuthScreen.tsx");
  assert.match(authSrc, /import AnimatedCharacters from "@\/components\/auth\/AnimatedCharacters"/);
  assert.doesNotMatch(authSrc, /dynamic\(\(\) => import\("@\/components\/auth\/AnimatedCharacters"\)/);
  assert.match(authSrc, /data-testid="auth-warm-stage-card"/);
  assert.match(authSrc, /min-h-\[430px\]/);
});
