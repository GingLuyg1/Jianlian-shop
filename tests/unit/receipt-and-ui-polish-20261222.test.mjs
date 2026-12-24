import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  buildWhiteLabelReceipt,
  detectEquivalentSplitFulfillment,
  formatWhiteLabelReceiptPlainText,
  parseSplitFulfillmentCandidatesFromNote,
} from "../../lib/orders/white-label-receipt.mjs";

const REPO_ROOT = process.cwd();
const readRepoFile = (relPath) => fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");

const FORBIDDEN_RECEIPT_LEAK_RE =
  /\b(?:bitrefill|5sim|fivesim|supplier|upstream|out of stock)\b|上游|缺货|星选|[滴嘀]{2}批发|跨境资源/i;

function makeRealOrderJL202612130629073823(deliveryNoteOverride) {
  return {
    id: "ord-jl202612130629073823",
    order_no: "JL202612130629073823",
    status: "completed",
    payment_status: "paid",
    payment_method: "alipay",
    subtotal: 49.82,
    discount_amount: 0,
    refunded_amount: 0,
    total_amount: 49.82,
    currency: "CNY",
    customer_email: "buyer.jp@example.com",
    created_at: "2026-12-13T06:29:07.000Z",
    paid_at: "2026-12-13T06:29:41.000Z",
    completed_at: "2026-12-13T06:35:12.000Z",
    order_items: [
      {
        id: "item-gp-jp-1000",
        product_id: "prod-gp-jp",
        product_name: "Google Play 礼品卡（日本区）",
        product_slug: "bitrefill-google-play-japan",
        sku_title: "1000 JPY",
        sku_code: "BFR-GOOGLE-PLAY-JP-1000",
        quantity: 1,
        unit_price: 49.82,
        line_total: 49.82,
        delivery_status: "delivered",
      },
    ],
    order_deliveries: [
      {
        id: "del-1",
        delivery_status: "delivered",
        delivery_content: "SECRET-CODE-1\nSECRET-CODE-2",
        delivery_note:
          deliveryNoteOverride ??
          "因 1000 JPY 面值上游临时缺货，已为您等值升级配发 2 张 500 JPY 日本区 Google Play 官方礼品卡（合计 1000 JPY），依次兑换即可全额叠加到账。",
        delivered_at: "2026-12-13T06:35:12.000Z",
      },
    ],
  };
}

// ============================================================================
// 需求 3：等值拆单自动解析、边界拒绝、不可整除分摊、后台微调守恒与零泄露
// ============================================================================
test("[Req 3-1] Real order JL202612130629073823 delivery_note auto-splits 1000 JPY x1 into 500 JPY x2 with exact pricing and zero upstream leak", () => {
  const order = makeRealOrderJL202612130629073823();
  const receipt = buildWhiteLabelReceipt(order, { now: new Date("2026-12-22T06:00:00.000Z") });

  assert.equal(receipt.orderNo, "JL202612130629073823");
  assert.equal(receipt.lineItems.length, 1);
  assert.equal(receipt.lineItems[0].itemName, "Google Play Gift Card - Japan (JP) - 500 JPY");
  assert.equal(receipt.lineItems[0].quantity, 2);
  assert.equal(receipt.lineItems[0].unitPrice, "24.91");
  assert.equal(receipt.lineItems[0].unitPriceAllocated, false);
  assert.equal(receipt.lineItems[0].lineTotal, "49.82");
  assert.equal(receipt.subtotal, "49.82");
  assert.equal(receipt.totalPaid, "49.82");
  assert.equal(
    receipt.fulfillmentDetail,
    "Fulfilled as 2 × 500 JPY digital gift cards (Equivalent Total Face Value: 1,000 JPY)."
  );
  assert.deepEqual(receipt.splitFulfillment, {
    quantity: 2,
    unitDenomination: "500 JPY",
    totalDenomination: "1,000 JPY",
    source: "auto",
  });

  const plainText = formatWhiteLabelReceiptPlainText(receipt);
  assert.match(plainText, /Google Play Gift Card - Japan \(JP\) - 500 JPY/);
  assert.match(plainText, /Qty:\s*2\s*\|\s*Unit:\s*24\.91 CNY\s*\|\s*Total:\s*49\.82 CNY/);
  assert.match(
    plainText,
    /Fulfillment Detail:\s*Fulfilled as 2 × 500 JPY digital gift cards \(Equivalent Total Face Value: 1,000 JPY\)\./
  );

  const fullOutput = `${JSON.stringify(receipt)}\n${plainText}`;
  assert.equal(
    FORBIDDEN_RECEIPT_LEAK_RE.test(fullOutput),
    false,
    `Receipt output leaked forbidden upstream/out-of-stock wording: ${fullOutput}`
  );
  assert.doesNotMatch(fullOutput, /SECRET-CODE-1/);
  assert.doesNotMatch(fullOutput, /SECRET-CODE-2/);
});

test("[Req 3-2] Equivalent split parser supports Chinese & English split formats and precomputed server metadata", () => {
  const variants = [
    "已为您配发 2张500日元 官方卡密",
    "Fulfilled as 2 × 500 JPY gift cards",
    "Sent 2x 500 JPY digital codes",
    "Issued 500 JPY × 2 cards",
  ];

  for (const note of variants) {
    const order = makeRealOrderJL202612130629073823(note);
    const receipt = buildWhiteLabelReceipt(order);
    assert.equal(receipt.lineItems[0].quantity, 2, `failed for note: ${note}`);
    assert.equal(receipt.lineItems[0].unitPrice, "24.91", `failed for note: ${note}`);
    assert.equal(receipt.lineItems[0].lineTotal, "49.82", `failed for note: ${note}`);
    assert.equal(receipt.lineItems[0].itemName, "Google Play Gift Card - Japan (JP) - 500 JPY");
  }

  // Server-precomputed structured split (used on buyer endpoints without exposing raw delivery_note)
  const buyerOrderWithoutRawNote = {
    ...makeRealOrderJL202612130629073823(""),
    order_deliveries: [{ id: "del-1", delivery_status: "delivered", delivered_at: "2026-12-13T06:35:12.000Z" }],
    receipt_split_fulfillment: {
      quantity: 2,
      unitValue: 500,
      currency: "JPY",
      unitDenomination: "500 JPY",
      totalValue: 1000,
      totalDenomination: "1,000 JPY",
      source: "auto",
    },
  };
  const buyerReceipt = buildWhiteLabelReceipt(buyerOrderWithoutRawNote);
  assert.equal(buyerReceipt.lineItems[0].quantity, 2);
  assert.equal(buyerReceipt.lineItems[0].unitPrice, "24.91");
  assert.equal(buyerReceipt.lineItems[0].lineTotal, "49.82");
  assert.equal(
    buyerReceipt.fulfillmentDetail,
    "Fulfilled as 2 × 500 JPY digital gift cards (Equivalent Total Face Value: 1,000 JPY)."
  );
});

test("[Req 3-3] Non-divisible split marks allocated unit price while conserving exact Line Total and Total Paid", () => {
  const order = {
    order_no: "JL20261222NON_DIV",
    status: "completed",
    payment_status: "paid",
    payment_method: "wechat_pay",
    subtotal: 50.0,
    total_amount: 50.0,
    currency: "CNY",
    customer_email: "buyer@example.com",
    created_at: "2026-12-22T01:00:00Z",
    paid_at: "2026-12-22T01:01:00Z",
    order_items: [
      {
        product_name: "Google Play 礼品卡（日本区）",
        product_slug: "google-play-japan",
        sku_title: "1500 JPY",
        quantity: 1,
        unit_price: 50.0,
        line_total: 50.0,
      },
    ],
    order_deliveries: [
      {
        delivery_status: "delivered",
        delivery_note: "已配发 3 张 500 JPY 官方礼品卡",
        delivered_at: "2026-12-22T01:02:00Z",
      },
    ],
  };

  const receipt = buildWhiteLabelReceipt(order);
  assert.equal(receipt.lineItems[0].quantity, 3);
  assert.equal(receipt.lineItems[0].unitPrice, "16.67");
  assert.equal(receipt.lineItems[0].unitPriceAllocated, true);
  assert.equal(receipt.lineItems[0].lineTotal, "50.00");
  assert.equal(receipt.subtotal, "50.00");
  assert.equal(receipt.totalPaid, "50.00");
  assert.equal(
    receipt.fulfillmentDetail,
    "Fulfilled as 3 × 500 JPY digital gift cards (Equivalent Total Face Value: 1,500 JPY)."
  );

  const plainText = formatWhiteLabelReceiptPlainText(receipt);
  assert.match(plainText, /~16\.67 \(avg\.\) CNY \| Total: 50\.00 CNY/);
});

test("[Req 3-4] Non-equivalent splits, currency mismatches, qty<=1, and multi-item orders reject split and fall back cleanly", () => {
  // 1. Wrong math: 2 × 600 JPY !== 1000 JPY
  const mismatchMath = buildWhiteLabelReceipt(
    makeRealOrderJL202612130629073823("配发 2 张 600 JPY")
  );
  assert.equal(mismatchMath.lineItems[0].quantity, 1);
  assert.equal(mismatchMath.lineItems[0].unitPrice, "49.82");
  assert.equal(mismatchMath.lineItems[0].itemName, "Google Play Gift Card - Japan (JP) - 1000 JPY");
  assert.equal(mismatchMath.fulfillmentDetail, null);

  // 2. Wrong currency: 2 × 500 USD !== 1000 JPY
  const mismatchCurrency = buildWhiteLabelReceipt(
    makeRealOrderJL202612130629073823("配发 2 张 500 USD")
  );
  assert.equal(mismatchCurrency.lineItems[0].quantity, 1);
  assert.equal(mismatchCurrency.fulfillmentDetail, null);

  // 3. splitQty === 1 -> ignored
  assert.deepEqual(parseSplitFulfillmentCandidatesFromNote("配发 1 张 1000 JPY", "Japan (JP)", "JPY"), []);
  const singleQty = buildWhiteLabelReceipt(makeRealOrderJL202612130629073823("配发 1 张 1000 JPY"));
  assert.equal(singleQty.lineItems[0].quantity, 1);
  assert.equal(singleQty.fulfillmentDetail, null);

  // 4. Original item quantity > 1 -> rejected
  const multiQtyOrder = makeRealOrderJL202612130629073823("配发 2 张 500 JPY");
  multiQtyOrder.order_items[0].quantity = 2;
  multiQtyOrder.order_items[0].line_total = 99.64;
  multiQtyOrder.subtotal = 99.64;
  multiQtyOrder.total_amount = 99.64;
  assert.equal(detectEquivalentSplitFulfillment(multiQtyOrder), null);
  const multiQtyReceipt = buildWhiteLabelReceipt(multiQtyOrder);
  assert.equal(multiQtyReceipt.lineItems[0].quantity, 2);
  assert.equal(multiQtyReceipt.fulfillmentDetail, null);

  // 5. Multi-line order -> rejected
  const multiLineOrder = makeRealOrderJL202612130629073823("配发 2 张 500 JPY");
  multiLineOrder.order_items.push({ ...multiLineOrder.order_items[0], id: "item-2" });
  assert.equal(detectEquivalentSplitFulfillment(multiLineOrder), null);
});

test("[Req 3-5] Admin manual split override locks Line Total & Total Paid strictly and is mounted ONLY on /admin/orders", () => {
  const baseOrder = makeRealOrderJL202612130629073823("");
  const overridden = buildWhiteLabelReceipt(baseOrder, {
    splitOverride: { quantity: 4, unitDenomination: "250 JPY" },
  });

  assert.equal(overridden.lineItems[0].quantity, 4);
  assert.equal(overridden.lineItems[0].itemName, "Google Play Gift Card - Japan (JP) - 250 JPY");
  // 49.82 / 4 = 12.455 -> allocated 12.46, but Line Total & Total Paid remain strictly 49.82!
  assert.equal(overridden.lineItems[0].unitPriceAllocated, true);
  assert.equal(overridden.lineItems[0].lineTotal, "49.82");
  assert.equal(overridden.subtotal, "49.82");
  assert.equal(overridden.totalPaid, "49.82");
  assert.equal(overridden.splitFulfillment?.source, "manual");
  assert.equal(
    overridden.fulfillmentDetail,
    "Fulfilled as 4 × 250 JPY digital gift cards (Equivalent Total Face Value: 1,000 JPY)."
  );

  // Security isolation: allowAdminSplitOverride is ONLY passed on admin orders surface, NEVER on storefront/buyer pages
  const adminOrders = [
    readRepoFile("app/admin/orders/page.tsx"),
    readRepoFile("components/admin/orders/AdminOrderDetailDrawer.tsx"),
  ].join("\n");
  assert.match(adminOrders, /allowAdminSplitOverride/);

  for (const buyerFile of [
    "app/account/orders/page.tsx",
    "app/account/orders/[orderNo]/page.tsx",
    "app/order-success/page.tsx",
  ]) {
    assert.doesNotMatch(
      readRepoFile(buyerFile),
      /allowAdminSplitOverride/,
      `${buyerFile} must NEVER enable admin manual split override`
    );
  }

  // Server endpoints wire structured split parsing without leaking raw delivery_note
  const orderQuerySvc = readRepoFile("lib/orders/order-query-service.ts");
  assert.match(orderQuerySvc, /detectEquivalentSplitFulfillment/);
  assert.match(orderQuerySvc, /receiptSplitFulfillment/);
  assert.match(readRepoFile("app/api/orders/route.ts"), /loadAuthorizedOrderReceiptSplits/);
  assert.match(readRepoFile("app/api/orders/[orderNo]/route.ts"), /loadAuthorizedOrderReceiptSplits/);
});

// ============================================================================
// 需求 1 & 2：弹窗标准弹性滚动布局 + 矢量 SVG 品牌 Logo + PDF 高对比打印样式
// ============================================================================
test("[Req 1 & 2] WhiteLabelReceiptModal enforces flex scroll layout, inline SVG brand logo, print-color-adjust, and zero-bg-graphics print fallback", () => {
  const modalSrc = readRepoFile("components/orders/WhiteLabelReceiptModal.tsx");
  const globalsCss = readRepoFile("app/globals.css");

  // Req 1: Flex scroll container contract (no fragile calc(90vh-142px))
  assert.doesNotMatch(modalSrc, /max-h-\[calc\(90vh-142px\)\]/);
  assert.match(modalSrc, /p-3 sm:p-5/);
  assert.match(modalSrc, /flex max-h-\[90vh\] w-full max-w-2xl flex-col overflow-hidden/);
  assert.match(modalSrc, /min-h-0 flex-1 overflow-y-auto/);
  assert.match(modalSrc, /shrink-0 flex flex-wrap items-center justify-between gap-2 border-t/);
  assert.match(modalSrc, /data-testid="admin-receipt-split-toolbar"[\s\S]{0,160}print:hidden/);

  // Req 2: Inline SVG brand logo from JianlianBrandLockup geometry (zero external logo <img>)
  assert.match(modalSrc, /data-testid="white-label-receipt-brand-svg"/);
  assert.match(modalSrc, /viewBox="0 0 100 100"/);
  assert.match(modalSrc, /M 58 16 H 34 A 18 18 0 0 0 16 34 V 66/);
  assert.doesNotMatch(modalSrc, /<img\b/);

  // Req 2: Print exact color adjust + high-contrast white-bg invoice fallback when Chrome Background graphics is unchecked
  assert.match(globalsCss, /print-color-adjust:\s*exact\s*!important/);
  assert.match(globalsCss, /-webkit-print-color-adjust:\s*exact\s*!important/);
  assert.match(globalsCss, /\.receipt-header-banner\s*\{[\s\S]*background:\s*#ffffff\s*!important;[\s\S]*border-top:\s*4px solid #0f172a\s*!important/);
  assert.match(globalsCss, /\.receipt-logo-primary\s*\{\s*stroke:\s*#0f172a\s*!important;\s*\}/);
  assert.match(globalsCss, /\.receipt-status-stamp\s*\{[\s\S]*border-width:\s*2px\s*!important/);

  // P1-2: Print mode unlocks Radix body[data-scroll-locked] and prevents .receipt-document-sheet clipping
  assert.match(globalsCss, /html\[data-jianlian-receipt-printing="true"\]\s+body\[data-scroll-locked\]\s*\{[\s\S]*overflow:\s*visible\s*!important/);
  assert.match(globalsCss, /html\[data-jianlian-receipt-printing="true"\]\s+\.receipt-document-sheet,[\s\S]*overflow:\s*visible\s*!important/);

  // P2-4: Ctrl+P / Cmd+P keyboard print hooks beforeprint while modal is open
  assert.match(modalSrc, /window\.addEventListener\("beforeprint",\s*setPrintFlag\)/);
  assert.match(modalSrc, /window\.removeEventListener\("beforeprint",\s*setPrintFlag\)/);
});

test("[P1-1 & P2-3] Failed/pending delivery notes never pollute split detection, server filters delivered/completed, and fallback brand replaces old denomination cleanly", () => {
  // P1-1: Failed delivery contains split note (2 x 500 JPY), successful delivered record has original 1000 JPY note -> must NOT split
  const retryOrder = makeRealOrderJL202612130629073823("");
  retryOrder.order_deliveries = [
    {
      id: "del-failed",
      delivery_status: "failed",
      delivery_note: "尝试配发 2 张 500 JPY 失败",
      delivered_at: null,
    },
    {
      id: "del-pending",
      delivery_status: "pending",
      delivery_note: "计划配发 2 张 500 JPY",
      delivered_at: null,
    },
    {
      id: "del-ok",
      delivery_status: "delivered",
      delivery_note: "已原面值配发 1 张 1000 JPY 官方卡密",
      delivered_at: "2026-12-13T06:35:12.000Z",
    },
  ];
  const retryReceipt = buildWhiteLabelReceipt(retryOrder);
  assert.equal(retryReceipt.lineItems[0].quantity, 1);
  assert.equal(retryReceipt.lineItems[0].unitPrice, "49.82");
  assert.equal(retryReceipt.lineItems[0].itemName, "Google Play Gift Card - Japan (JP) - 1000 JPY");
  assert.equal(retryReceipt.fulfillmentDetail, null);

  // Server loaders strictly filter delivered/completed & check receipt eligibility
  const splitServerSrc = readRepoFile("lib/orders/receipt-split-server.ts");
  assert.match(splitServerSrc, /\.in\("delivery_status",\s*\["delivered",\s*"completed"\]\)/);
  assert.match(splitServerSrc, /\.order\("delivered_at",\s*\{\s*ascending:\s*false\s*\}\)/);

  const querySvcSrc = readRepoFile("lib/orders/order-query-service.ts");
  assert.match(querySvcSrc, /isOrderEligibleForWhiteLabelReceipt\(/);
  assert.match(querySvcSrc, /st === "delivered" \|\| st === "completed"/);

  // P2-3: Fallback product outside BRAND_RULES strips old denomination when split replaces it (no dual denomination)
  const fallbackOrder = {
    order_no: "JL20261222ROBLOX",
    status: "completed",
    payment_status: "paid",
    payment_method: "alipay",
    subtotal: 50.0,
    total_amount: 50.0,
    currency: "CNY",
    customer_email: "buyer@example.com",
    created_at: "2026-12-22T01:00:00Z",
    paid_at: "2026-12-22T01:01:00Z",
    order_items: [
      {
        product_name: "Roblox 1000 JPY 礼品卡",
        product_slug: "roblox-japan",
        sku_title: "1000 JPY",
        quantity: 1,
        unit_price: 50.0,
        line_total: 50.0,
      },
    ],
    order_deliveries: [
      {
        delivery_status: "delivered",
        delivery_note: "已为您等值配发 2 张 500 JPY 官方礼品卡",
        delivered_at: "2026-12-22T01:02:00Z",
      },
    ],
  };
  const fallbackReceipt = buildWhiteLabelReceipt(fallbackOrder);
  assert.equal(fallbackReceipt.lineItems[0].quantity, 2);
  assert.equal(fallbackReceipt.lineItems[0].unitPrice, "25.00");
  assert.equal(fallbackReceipt.lineItems[0].lineTotal, "50.00");
  assert.match(fallbackReceipt.lineItems[0].itemName, /500 JPY/);
  assert.doesNotMatch(fallbackReceipt.lineItems[0].itemName, /1000\s*JPY/i);
});

// ============================================================================
// 需求 4：/products/[id] 统一为图 4 极简风格且 100% 保留 SEO 与单一 H1
// ============================================================================
test("[Req 4] /products/[id] unifies top summary to modal 3-column white card while preserving single H1, SSR, and JSON-LD", () => {
  const detailPage = readRepoFile("app/products/[id]/page.tsx");
  const seoShell = readRepoFile("components/products/ProductSeoShell.tsx");

  // Unified modal-style artwork + 3-col white metrics bar + share action
  assert.match(detailPage, /import \{ DetailMetric, ProductArtwork \} from "@\/components\/checkout\/CheckoutProductWidgets"/);
  assert.match(detailPage, /<ProductArtwork product=\{artworkProduct\}/);
  assert.match(detailPage, /data-testid="product-detail-metrics-bar"/);
  assert.match(detailPage, /label=\{isEnSsr \? "Unit Price" : "商品单价"\}/);
  assert.match(detailPage, /label=\{isEnSsr \? "Stock" : "商品库存"\}/);
  assert.match(detailPage, /label=\{isEnSsr \? "Delivery" : "商品发货方式"\}/);
  assert.match(detailPage, /data-testid="product-detail-share-button"/);
  assert.match(detailPage, /分享商品/);

  // P2-1 & P2-2: Right aside shrink-0 / min-h-0 flex-1 wrapper + EN SSR shortDescription parity
  assert.match(detailPage, /<div className="hidden w-full shrink-0 lg:flex">\{detailActionRow\}<\/div>/);
  assert.match(detailPage, /<div className="flex min-h-0 flex-1 flex-col">\{purchasePanelNode\}<\/div>/);
  assert.match(detailPage, /const displayShortDesc = isEn \? summary\?\.shortDescription \|\| "" : product\.short_description \|\| "";/);

  // Removed cluttered top colored pills & redundant visible breadcrumb text
  assert.doesNotMatch(detailPage, /getStatusLabel\(/);
  assert.doesNotMatch(detailPage, /displayStockBadgeText/);
  assert.doesNotMatch(detailPage, /from "@\/components\/ui\/badge"/);

  // Single <h1> per mutually exclusive render path (ProductDetailContent, ProductDetailSsrFallback, StateCard)
  const contentSection = detailPage.slice(
    detailPage.indexOf("function ProductDetailContent("),
    detailPage.indexOf("function ProductDetailSsrFallback(")
  );
  const ssrFallbackSection = detailPage.slice(
    detailPage.indexOf("function ProductDetailSsrFallback("),
    detailPage.indexOf("export default function ProductDetailPage(")
  );
  assert.equal((contentSection.match(/<h1\b/g) ?? []).length, 1, "Live ProductDetailContent must render exactly one <h1>");
  assert.equal((ssrFallbackSection.match(/<h1\b/g) ?? []).length, 1, "ProductDetailSsrFallback must render exactly one <h1>");
  assert.doesNotMatch(seoShell, /<h1\b/);
  assert.match(seoShell, /productJsonLd\(/);
  assert.match(seoShell, /productBreadcrumbJsonLd\(/);
});

// ============================================================================
// 需求 5：/products/sim-cards 移除顶部两行灰字与底部选型/FAQ区块，保留 H1 / CollectionPage+BreadcrumbList JSON-LD / meta description
// ============================================================================
test("[Req 5] /products/sim-cards omits above-the-fold heroIntro and bottom guide/FAQ while keeping concise H1, meta description, and BreadcrumbList + CollectionPage JSON-LD", () => {
  const simPage = readRepoFile("app/products/sim-cards/page.tsx");
  const simContent = readRepoFile("lib/seo/sim-cards-content.ts");

  assert.doesNotMatch(simPage, /heroIntro=/);
  assert.doesNotMatch(simPage, /SIM_CARDS_SEO_INTRO/);
  assert.doesNotMatch(simPage, /bottomSeoNode=|SimCardsSeoFooterSection/);
  assert.doesNotMatch(simContent, /"@type": "FAQPage"/);

  // SEO assets remain intact
  assert.match(simPage, /heroH1=\{SIM_CARDS_SEO_H1\}/);
  assert.match(simContent, /export const SIM_CARDS_SEO_H1 = "SIM 卡服务";/);
  assert.match(simPage, /description:\s*SIM_CARDS_SEO_DESCRIPTION/);
  assert.match(simPage, /buildSimCardsJsonLd/);
  assert.match(simContent, /"@type": "CollectionPage"/);
  assert.match(simContent, /"@type": "BreadcrumbList"/);
});
