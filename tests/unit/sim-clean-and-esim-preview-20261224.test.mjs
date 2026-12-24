import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";

import esbuild from "esbuild";

const root = process.cwd();
const require = createRequire(import.meta.url);
const read = (relPath) => fs.readFileSync(path.join(root, relPath), "utf8");

function loadTsModule(relPath) {
  const absPath = path.join(root, relPath);
  const built = esbuild.buildSync({
    entryPoints: [absPath],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    target: "node20",
    alias: { "@": root },
    external: ["server-only"],
  });
  const code = built.outputFiles[0].text;
  const mod = { exports: {} };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", code);
  fn(
    mod.exports,
    (id) => (id === "server-only" ? {} : require(id)),
    mod,
    absPath,
    path.dirname(absPath)
  );
  return mod.exports;
}

test("[Task 1] /products/sim-cards (ZH & EN) uses concise consistent H1 and removes bottom guide/FAQ & FAQPage JSON-LD while preserving white-hat SEO", () => {
  assert.equal(fs.existsSync(path.join(root, "components/products/SimCardsSeoFooterSection.tsx")), false);

  const simContent = loadTsModule("lib/seo/sim-cards-content.ts");
  const catalogSeo = loadTsModule("lib/seo/catalog-seo-content.ts");

  assert.equal(simContent.SIM_CARDS_SEO_H1, "SIM 卡服务");
  assert.equal(catalogSeo.CORE_CATEGORY_SEO_COPY["sim-cards"].h1Zh, "SIM 卡服务");
  assert.equal(catalogSeo.CORE_CATEGORY_SEO_COPY["sim-cards"].h1En, "SIM Card Services");

  // Title & description SEO preserved
  assert.match(simContent.SIM_CARDS_SEO_TITLE, /国际 SIM 卡/);
  assert.match(simContent.SIM_CARDS_SEO_DESCRIPTION, /Giffgaff/);

  // ZH JSON-LD emits only BreadcrumbList + CollectionPage (zero FAQPage)
  const zhJsonLd = simContent.buildSimCardsJsonLd({
    siteUrl: "https://www.jianlian.shop",
    siteName: "Jianlian Shop",
    canonicalPath: "/products/sim-cards",
    products: [{ slug: "giffgaff-uk-pin", name: "UK Giffgaff Top-Up", price: 100, inStock: true }],
  });
  assert.equal(zhJsonLd.length, 2);
  assert.deepEqual(
    zhJsonLd.map((node) => node["@type"]),
    ["BreadcrumbList", "CollectionPage"]
  );
  assert.equal(zhJsonLd[1].mainEntity["@type"], "ItemList");

  const zhPage = read("app/products/sim-cards/page.tsx");
  const enPage = read("app/en/products/sim-cards/page.tsx");
  assert.doesNotMatch(zhPage, /SimCardsSeoFooterSection|bottomSeoNode=/);
  assert.doesNotMatch(enPage, /SimCardsSeoFooterSection|bottomSeoNode=|FAQPage|buildSimCardsFaqPageJsonLd/);
});

test("[Task 2] Admin eSIM preview API enforces server admin auth, performs zero DB writes, uses canonical 5-line LPA + buildOrderDeliveryEmailContent, and has zero upstream leaks", () => {
  const apiSrc = read("app/api/admin/orders/esim-preview/route.ts");

  // Strict server-side admin auth & no-store cache
  assert.match(apiSrc, /const admin = await getServerAdminContext\(\);/);
  assert.match(apiSrc, /if \(!admin\.ok\)\s*\{\s*return adminAuthErrorResponse\(admin\);/);
  assert.match(apiSrc, /"Cache-Control":\s*"no-store"/);

  // Zero DB client imports / writes / real email dispatch
  assert.doesNotMatch(apiSrc, /getSupabaseServiceRoleClient|sendEmail|sendOrderDeliveryEmail|\.insert\(|\.update\(|\.upsert\(/);

  // Uses real canonical delivery email builder & sanitized demo data
  assert.match(apiSrc, /buildOrderDeliveryEmailContent\(/);
  assert.match(apiSrc, /JL-PREVIEW-ESIM-001/);
  assert.match(apiSrc, /rsp-3104\.idemia\.io/);
  assert.match(apiSrc, /DEMO-ACT-CODE-2026-PREVIEW/);
  assert.match(apiSrc, /8900000000000000001/);
  assert.match(apiSrc, /2027-06-22/);
  assert.match(apiSrc, /isPreview:\s*true/);
  assert.match(apiSrc, /Xilu@jianlian\.shop/);
  assert.doesNotMatch(apiSrc, /bitrefill/i);

  // Runtime check on canonical 5-line format + real email renderer
  const { hasEsimLpaDelivery, parseEsimDeliveryBlocks } = loadTsModule("lib/orders/esim-delivery.ts");
  const { buildOrderDeliveryEmailContent, maskDeliverySnippet } = loadTsModule("lib/email/order-delivery-email.ts");

  const sampleContent = [
    "LPA:1$rsp-3104.idemia.io$DEMO-ACT-CODE-2026-PREVIEW",
    "SM-DP+ 地址: rsp-3104.idemia.io",
    "激活码: DEMO-ACT-CODE-2026-PREVIEW",
    "ICCID: 8900000000000000001",
    "有效期至: 2027-06-22",
  ].join("\n");

  assert.equal(hasEsimLpaDelivery(sampleContent), true);
  const parsed = parseEsimDeliveryBlocks([{ id: "p1", product_name: "美国旅行高速流量 eSIM", content: sampleContent }]);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].smdpAddress, "rsp-3104.idemia.io");
  assert.equal(parsed[0].activationCode, "DEMO-ACT-CODE-2026-PREVIEW");
  assert.equal(parsed[0].iccid, "8900000000000000001");
  assert.equal(parsed[0].expirationDate, "2027-06-22");

  const renderedEmail = buildOrderDeliveryEmailContent({
    orderNo: "JL-PREVIEW-ESIM-001",
    totalAmount: 29.9,
    currency: "CNY",
    deliveredAtText: "2026/12/24 12:00:00 (北京时间)",
    items: [{ productName: "美国旅行高速流量 eSIM", skuTitle: "1GB · 7 天", quantity: 1, lineTotal: 29.9 }],
    deliveryPreviews: [
      {
        productName: "美国旅行高速流量 eSIM",
        maskedContent: maskDeliverySnippet(sampleContent),
        fullContent: sampleContent,
        isEsim: true,
      },
    ],
    queryUrl: "https://www.jianlian.shop/order-query?orderNo=JL-PREVIEW-ESIM-001&token=PREVIEW",
    queryToken: "PREVIEW",
    isPreviewSample: true,
    includeFullContent: false,
  });

  assert.match(renderedEmail.subject, /eSIM/);
  assert.match(renderedEmail.html, /eSIM 扫码 \/ 手动安装指引/);
  assert.match(renderedEmail.text, /eSIM 安装指引/);
  assert.doesNotMatch(renderedEmail.html, /bitrefill|api\.qrserver\.com|chart\.googleapis\.com/i);
});

test("[Task 2] Admin preview page, /admin/orders button, and OrderFulfillmentPanel wire EsimDeliveryView & sandboxed iframe safely", () => {
  const previewPage = read("app/admin/orders/esim-preview/page.tsx");
  const ordersPage = read("app/admin/orders/page.tsx");
  const fulfillmentPanel = read("components/admin/orders/OrderFulfillmentPanel.tsx");
  const drawer = read("components/admin/orders/AdminOrderDetailDrawer.tsx");
  const relations = read("lib/admin/order-relations.ts");

  // Preview page contracts
  assert.match(previewPage, /\/api\/admin\/orders\/esim-preview/);
  assert.match(previewPage, /只读演示预览/);
  assert.match(previewPage, /href="\/admin\/orders"/);
  assert.match(previewPage, /<EsimDeliveryView\b/);
  assert.match(previewPage, /<iframe[\s\S]*?srcDoc=\{activeEmail\.html\}[\s\S]*?sandbox=""/);
  assert.match(previewPage, /切换查看纯文本邮件/);

  // /admin/orders entry button
  assert.match(ordersPage, /href="\/admin\/orders\/esim-preview"/);
  assert.match(ordersPage, /eSIM 发货\/邮件预览/);

  // Order drawer + fulfillment panel integration (only LPA eSIM secrets exposed on audited detail relations)
  assert.match(relations, /if \(!safeContent \|\| !hasEsimLpaDelivery\(safeContent\)\) continue;/);
  assert.match(drawer, /esimDeliveries=\{relations\?\.esimDeliveries\}/);
  assert.match(fulfillmentPanel, /hasEsimLpaDelivery/);
  assert.match(fulfillmentPanel, /parseEsimDeliveryBlocks/);
  assert.match(fulfillmentPanel, /<EsimDeliveryView\b/);
});
