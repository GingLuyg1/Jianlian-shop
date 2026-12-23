import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function readRepoFile(relPath) {
  return readFileSync(path.join(ROOT, relPath), "utf8");
}

test("Product detail layout SSR-hydrates initial product, redirects UUID & hidden carriers, and marks sold_out noindex to prevent Soft 404s", () => {
  assert.match(readRepoFile("app/products/[id]/layout.tsx"), /ProductSeoLayoutShell/);
  const layout = readRepoFile("components/products/ProductSeoShell.tsx");
  const page = readRepoFile("app/products/[id]/page.tsx");
  const seo = readRepoFile("lib/seo.ts");

  assert.match(layout, /InitialProductProvider/);
  assert.match(layout, /permanentRedirect\(`\$\{prefix\}\/products\/\$\{encodeURIComponent\(canonicalPublicSlug\)\}`\)/);
  assert.match(layout, /const zhPath =\s*`\/products\/\$\{encodeURIComponent\(canonicalSlug\)\}`/);
  assert.match(layout, /resolveHiddenCatalogProductRedirect/);
  assert.match(layout, /const noIndex = isSoldOut;/);
  assert.doesNotMatch(layout, /supplier_binding/);

  assert.match(seo, /isHiddenCatalogCarrierProduct/);
  assert.match(page, /useInitialSeoProduct\(\)/);
  assert.match(page, /ProductDetailSsrFallback/);
  assert.match(page, /initialSeo\.product \? "ready" : "loading"/);
});

test("/tools and /products/all have dedicated SEO metadata and are included in sitemap.ts", () => {
  const toolsLayout = readRepoFile("app/tools/layout.tsx");
  const allProducts = readRepoFile("app/products/all/page.tsx");
  const catalogSeoContent = readRepoFile("lib/seo/catalog-seo-content.ts");
  const sitemap = readRepoFile("app/sitemap.ts");

  assert.match(toolsLayout, /path:\s*"\/tools"/);
  assert.match(allProducts, /buildAllProductsPageMetadata/);
  assert.match(catalogSeoContent, /path:\s*"\/products\/all"/);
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

test("SEO OG covers use v2 bilingual PNG assets and fall back from SVG images", () => {
  const seo = readRepoFile("lib/seo.ts");
  assert.match(seo, /DEFAULT_OG_IMAGE\s*=\s*"\/assets\/og-cover-v2\.png"/);
  assert.match(seo, /DEFAULT_OG_IMAGE_EN\s*=\s*"\/assets\/og-cover-en-v2\.png"/);
  assert.match(seo, /isSvgImageUrl/);

  for (const rel of [
    "public/assets/og-cover-v2.png",
    "public/assets/og-cover-en-v2.png",
  ]) {
    const abs = path.join(ROOT, rel);
    assert.equal(existsSync(abs), true, `${rel} should exist`);
    const buf = readFileSync(abs);
    // PNG magic header + IHDR 1200x630 dimensions
    assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", `${rel} must be a valid PNG`);
    assert.equal(buf.readUInt32BE(16), 1200, `${rel} width must be 1200`);
    assert.equal(buf.readUInt32BE(20), 630, `${rel} height must be 630`);
  }
});
