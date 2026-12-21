import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (relPath) => fs.readFileSync(path.join(root, relPath), "utf8");

test("[P1-1] /products/sim-cards defines exact Title, Description, single H1, SSR loader, and country thin-page noindex/canonical", () => {
  const content = read("lib/seo/sim-cards-content.ts");
  const page = read("app/products/sim-cards/page.tsx");
  const mall = read("components/products/SimCardsMallContent.tsx");

  assert.match(
    content,
    /国际 SIM 卡与海外话费充值卡（PIN 卡密）\| 英国美国保号充值 - 简联 Jianlian/
  );
  assert.match(
    content,
    /提供英国（Giffgaff、Vodafone、EE、Three、Lebara、Lyca Mobile）与美国（T-Mobile、AT&T、Verizon）等官方话费充值卡 PIN 卡密，以及香港、新西兰、西班牙、日本、新加坡等多国海外实体 SIM 卡服务，支持按国家筛选，支付后自动发放并附中文使用指引。/
  );
  assert.match(content, /SIM 卡服务：国际 SIM 卡与海外话费充值/);

  assert.match(page, /export const dynamic = "force-dynamic"/);
  assert.match(page, /loadSimCardsSsrData/);
  assert.match(page, /buildSimCardsJsonLd/);
  assert.match(page, /activeCount < 2/);
  assert.match(page, /index: false, follow: true/);
  assert.match(page, /path: "\/products\/sim-cards"/);
  assert.match(page, /<SimCardsSeoFooterSection \/>/);
  assert.match(mall, /defaultHeadingOverride=\{heroH1\}/);
});

test("[P1-2] /products/sim-cards and /products/all product cards use real <a href='/products/...'> anchors", () => {
  const supabaseMall = read("components/products/SupabaseMallContent.tsx");
  const allProducts = read("components/products/AllProductsContent.tsx");

  assert.match(supabaseMall, /const productDetailHref = `\/products\/\$\{encodeURIComponent\(/);
  assert.match(supabaseMall, /<a\s+href=\{productDetailHref\}[\s\S]{0,180}data-catalog-card/);
  assert.match(allProducts, /const productDetailHref = `\/products\/\$\{encodeURIComponent\(slugOrId\)\}`/);
  assert.match(allProducts, /<a\s+href=\{productDetailHref\}\s+data-testid="mobile-all-product-card"/);
  assert.match(allProducts, /<a\s+href=\{productDetailHref\}\s+onMouseEnter=/);
});

test("[P1-3] /products/sim-cards footer section exposes 3 selection guide points & 5 FAQs matching FAQPage JSON-LD", () => {
  const content = read("lib/seo/sim-cards-content.ts");
  const footer = read("components/products/SimCardsSeoFooterSection.tsx");

  assert.match(content, /SIM_CARDS_SELECTION_GUIDE/);
  assert.match(content, /SIM_CARDS_FAQ_ITEMS/);
  assert.match(content, /充值卡 PIN 付款后多久发货？/);
  assert.match(content, /英国各运营商充值卡能否通用？/);
  assert.match(content, /PIN 卡密与空白 SIM 卡有什么区别？/);
  assert.match(content, /充值卡充不进去怎么办？/);
  assert.match(content, /数字卡密是否支持无理由退换？/);
  assert.match(content, /"@type": "BreadcrumbList"/);
  assert.match(content, /"@type": "CollectionPage"/);
  assert.match(content, /"@type": "ItemList"/);
  assert.match(content, /"@type": "FAQPage"/);

  assert.match(footer, /data-testid="sim-cards-seo-guide-faq"/);
  assert.match(footer, /SIM_CARDS_SELECTION_GUIDE\.map/);
  assert.match(footer, /SIM_CARDS_FAQ_ITEMS\.map/);
});

test("[P1-4] physical SIM meta description uses 48h shipping, duplicate H1 removed, SVG JSON-LD image replaced by PNG, and /products/all SSR avoids error placeholder", () => {
  const seoShell = read("components/products/ProductSeoShell.tsx");
  const seo = read("lib/seo.ts");
  const haha = read("components/products/details/HahaSimProductDetails.tsx");
  const enc = read("components/products/details/EncMobileProductDetails.tsx");
  const eu = read("components/products/details/EuropeanSimProductDetails.tsx");
  const allPage = read("app/products/all/page.tsx");
  const allClient = read("components/products/AllProductsContent.tsx");

  // Physical shipping meta description uses unified resolvePublicDeliveryCopy (48h shipping copy instead of 自动发货)
  const deliveryHelper = read("lib/products/delivery-and-stock.ts");
  assert.match(seoShell, /resolvePublicDeliveryCopy\(/);
  assert.match(deliveryHelper, /实体物流 48 小时内安排寄出/);

  // Duplicate H1 removed from detail sub-components
  assert.doesNotMatch(haha, /<h1\b/);
  assert.doesNotMatch(enc, /<h1\b/);
  assert.doesNotMatch(eu, /<h1\b/);

  // Product.image in JSON-LD avoids SVG and maps giffgaff to PNG
  assert.match(seo, /resolveStructuredDataProductImage/);
  assert.match(seo, /\/assets\/sim-uk-icon\.png/);
  assert.match(seo, /image: \[resolveStructuredDataProductImage\(product\.image_url, product, locale\)\]/);

  // /products/all SSR preloads products & guards against transient client refresh error placeholders
  assert.match(allPage, /export const dynamic = "force-dynamic"/);
  assert.match(allPage, /loadAllProductsSsrData/);
  assert.match(allClient, /if \(hasCurrentSsrList\) \{\s*return;\s*\}/);
  assert.match(allClient, /data-nosnippet/);
});
