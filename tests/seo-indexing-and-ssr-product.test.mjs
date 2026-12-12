import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function readRepoFile(relPath) {
  return readFileSync(path.join(ROOT, relPath), "utf8");
}

test("Product detail layout SSR-hydrates initial product, redirects UUID to canonical slug, and keeps sold_out indexable", () => {
  assert.match(readRepoFile("app/products/[id]/layout.tsx"), /ProductSeoLayoutShell/);
  const layout = readRepoFile("components/products/ProductSeoShell.tsx");
  const page = readRepoFile("app/products/[id]/page.tsx");

  assert.match(layout, /InitialProductProvider/);
  assert.match(layout, /permanentRedirect\(`\$\{prefix\}\/products\/\$\{encodeURIComponent\(product\.slug\)\}`\)/);
  assert.match(layout, /const zhPath =\s*`\/products\/\$\{encodeURIComponent\(canonicalSlug\)\}`/);
  assert.match(layout, /noIndex:\s*false/);
  assert.doesNotMatch(layout, /supplier_binding/);

  assert.match(page, /useInitialSeoProduct\(\)/);
  assert.match(page, /initialSeo\.product \? "ready" : "loading"/);
});

test("/tools and /products/all have dedicated SEO metadata and are included in sitemap.ts", () => {
  const toolsLayout = readRepoFile("app/tools/layout.tsx");
  const allProducts = readRepoFile("app/products/all/page.tsx");
  const sitemap = readRepoFile("app/sitemap.ts");

  assert.match(toolsLayout, /path:\s*"\/tools"/);
  assert.match(allProducts, /path:\s*"\/products\/all"/);
  assert.match(sitemap, /path:\s*"\/tools"/);
  assert.match(sitemap, /path:\s*"\/products\/all"/);
});

test("next.config.js removes /_next/static noindex header and redirects legacy /products/sms-code", () => {
  const nextConfig = readRepoFile("next.config.js");
  assert.doesNotMatch(nextConfig, /\/_next\/static\/:path\*/);
  assert.match(nextConfig, /source:\s*"\/products\/sms-code"/);
  assert.match(nextConfig, /destination:\s*"\/products\/digital-accounts"/);
});

test("middleware.ts no longer sends stale Clear-Site-Data cache purge header to bots and visitors", () => {
  const mw = readRepoFile("middleware.ts");
  assert.doesNotMatch(mw, /Clear-Site-Data/);
  assert.doesNotMatch(mw, /jl_cache_purge_20261126/);
});
