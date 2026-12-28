import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("filtered category metadata canonicalizes to clean base URL with noindex,follow", () => {
  const helper = read("lib/seo/catalog-page-helpers.ts");
  assert.doesNotMatch(helper, /\$\{basePath\}\?\$\{queryParam\}=/);
  assert.doesNotMatch(helper, /\$\{copy\.path\}\?\$\{queryParam\}=/);
  assert.doesNotMatch(helper, /\$\{copy\.enPath\}\?\$\{queryParam\}=/);
  assert.match(helper, /noIndex:\s*true/);
  assert.match(helper, /robots:\s*\{\s*index:\s*false,\s*follow:\s*true\s*\}/);
  // Unfiltered base category pages remain indexable
  assert.match(helper, /isThinFilter \? \{ index: false, follow: true \} : \{ index: true, follow: true \}/);
});

test("zh /products/sim-cards canonicalizes ?country= views to base URL with noindex,follow", () => {
  const simPage = read("app/products/sim-cards/page.tsx");
  assert.doesNotMatch(simPage, /\/products\/sim-cards\?country=/);
  assert.doesNotMatch(simPage, /\/en\/products\/sim-cards\?country=/);
  assert.match(simPage, /const canonicalPath = "\/products\/sim-cards";/);
  assert.match(simPage, /robots:\s*\{\s*index:\s*false,\s*follow:\s*true\s*\}/);
  assert.match(simPage, /isThinCountryFilter[\s\S]{0,120}\{ index: true, follow: true \}/);
});

test("all 8 bilingual core category pages emit clean canonicalPath without query parameters", () => {
  const cases = [
    ["app/products/gift-cards/page.tsx", "/products/gift-cards"],
    ["app/products/ai-membership/page.tsx", "/products/ai-membership"],
    ["app/products/digital-accounts/page.tsx", "/products/digital-accounts"],
    ["app/products/sim-cards/page.tsx", "/products/sim-cards"],
    ["app/en/products/gift-cards/page.tsx", "/en/products/gift-cards"],
    ["app/en/products/ai-membership/page.tsx", "/en/products/ai-membership"],
    ["app/en/products/digital-accounts/page.tsx", "/en/products/digital-accounts"],
    ["app/en/products/sim-cards/page.tsx", "/en/products/sim-cards"],
  ];

  for (const [rel, expectedPath] of cases) {
    const src = read(rel);
    assert.ok(
      src.includes(`const canonicalPath = "${expectedPath}";`),
      `${rel} must set canonicalPath to "${expectedPath}"`
    );
    assert.doesNotMatch(src, /\?(?:category|country)=\$\{/);
  }
});
