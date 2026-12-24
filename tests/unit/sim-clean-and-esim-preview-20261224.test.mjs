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

test("[Task 2] Temporary eSIM preview route & button are cleanly removed while real admin order drawer eSIM view remains intact", () => {
  // Temporary preview page and API route are physically removed
  assert.equal(fs.existsSync(path.join(root, "app/admin/orders/esim-preview/page.tsx")), false);
  assert.equal(fs.existsSync(path.join(root, "app/api/admin/orders/esim-preview/route.ts")), false);

  const ordersPage = read("app/admin/orders/page.tsx");
  const fulfillmentPanel = read("components/admin/orders/OrderFulfillmentPanel.tsx");
  const drawer = read("components/admin/orders/AdminOrderDetailDrawer.tsx");
  const relations = read("lib/admin/order-relations.ts");

  // /admin/orders no longer exposes temporary preview button or unused QrCode icon
  assert.doesNotMatch(ordersPage, /\/admin\/orders\/esim-preview/);
  assert.doesNotMatch(ordersPage, /eSIM 发货\/邮件预览/);
  assert.doesNotMatch(ordersPage, /\bQrCode\b/);

  // Real order drawer + fulfillment panel integration remains fully intact (only LPA eSIM secrets exposed on audited detail relations)
  assert.match(relations, /if \(!safeContent \|\| !hasEsimLpaDelivery\(safeContent\)\) continue;/);
  assert.match(drawer, /esimDeliveries=\{relations\?\.esimDeliveries\}/);
  assert.match(fulfillmentPanel, /hasEsimLpaDelivery/);
  assert.match(fulfillmentPanel, /parseEsimDeliveryBlocks/);
  assert.match(fulfillmentPanel, /<EsimDeliveryView\b/);
});
