import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { serializeJsonLd } from "../../lib/seo-json-ld.mjs";

const root = process.cwd();
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

test("public product cards and UUID detail aliases converge on the canonical slug", () => {
  const card = read("components/products/ProductCard.tsx");
  const layout = read("app/products/[id]/layout.tsx");
  assert.doesNotMatch(card, /href=\{`\/products\/\$\{product\.id\}`\}/);
  assert.match(card, /href=\{`\/products\/\$\{product\.slug \|\| product\.id\}`\}/);
  assert.match(layout, /permanentRedirect\(`\/products\/\$\{encodeURIComponent\(product\.slug\)\}`\)/);
  assert.match(layout, /path: `\/products\/\$\{product\.slug \|\| product\.id\}`/);
});

test("sitemap includes public catalog and tools landing pages without private routes", () => {
  const sitemap = read("app/sitemap.ts");
  const seo = read("lib/seo.ts");
  assert.match(sitemap, /path: "\/products\/all"/);
  assert.match(sitemap, /path: "\/tools"/);
  assert.doesNotMatch(sitemap, /path: "\/(?:admin|account|login|checkout|payment)"/);
  assert.match(seo, /\.eq\("status", "active"\)/);
});

test("newly indexed public routes declare their own canonical metadata", () => {
  const allProducts = read("app/products/all/page.tsx");
  const toolsLayout = read("app/tools/layout.tsx");
  assert.match(allProducts, /path: "\/products\/all"/);
  assert.match(toolsLayout, /path: "\/tools"/);
});

test("JSON-LD serialization cannot close the script element or inject HTML", () => {
  const payload = serializeJsonLd({
    name: "</script><img src=x onerror=alert(1)>",
    description: "A&B\u2028C\u2029D",
  });
  assert.doesNotMatch(payload, /<|>|&|\u2028|\u2029/u);
  assert.match(payload, /\\u003c\/script\\u003e/);

  const rootLayout = read("app/layout.tsx");
  const productLayout = read("app/products/[id]/layout.tsx");
  assert.match(rootLayout, /serializeJsonLd/);
  assert.match(productLayout, /serializeJsonLd/);
  assert.doesNotMatch(productLayout, /__html: JSON\.stringify/);
});
