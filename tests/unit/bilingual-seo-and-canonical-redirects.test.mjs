import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  normalizeProductTitleForMatch,
  pickCanonicalActiveReplacement,
  resolveLegacyProductSlugFallbackPath,
  stripTrailingRandomSlugSuffix,
} from "../../lib/seo-redirects.mjs";

function readSource(relPath) {
  return readFileSync(join(process.cwd(), relPath), "utf8");
}

test("stripTrailingRandomSlugSuffix removes 4-8 hex disambiguators while preserving semantic slugs", () => {
  assert.equal(stripTrailingRandomSlugSuffix("tg-p216-365d-ready-5982"), "tg-p216-365d-ready");
  assert.equal(stripTrailingRandomSlugSuffix("threads-th-2fa-jp-44bf"), "threads-th-2fa-jp");
  assert.equal(stripTrailingRandomSlugSuffix("appleid-old-tr"), "appleid-old-tr");
  assert.equal(stripTrailingRandomSlugSuffix("gemini-jp-pro-1m-account"), "gemini-jp-pro-1m-account");
});

test("pickCanonicalActiveReplacement resolves GSC duplicate canonical conflicts (exact title & base slug)", () => {
  // Real GSC Example A: inactive `tg-p216-365d-ready` -> active `tg-p216-365d-ready-5982`
  const replacementA = pickCanonicalActiveReplacement(
    { id: "old-id", slug: "tg-p216-365d-ready", name: "[成品号]突尼斯+216 API链接 365天+" },
    [
      {
        id: "old-id",
        slug: "tg-p216-365d-ready",
        name: "[成品号]突尼斯+216 API链接 365天+",
        status: "inactive",
        stock: 0,
      },
      {
        id: "new-id",
        slug: "tg-p216-365d-ready-5982",
        name: "[成品号]突尼斯+216 API链接 365天+",
        status: "active",
        stock: 8,
      },
    ]
  );
  assert.deepEqual(replacementA, { id: "new-id", slug: "tg-p216-365d-ready-5982" });

  // Real GSC Example B: inactive `kj-35b251de` -> active `threads-th-2fa-jp-44bf` via exact title match
  const replacementB = pickCanonicalActiveReplacement(
    { id: "kj-old", slug: "kj-35b251de", name: "Threads 日本 带2FA" },
    [
      {
        id: "active-threads",
        slug: "threads-th-2fa-jp-44bf",
        name: "Threads 日本 带2FA",
        status: "active",
        stock: 113,
      },
    ]
  );
  assert.deepEqual(replacementB, { id: "active-threads", slug: "threads-th-2fa-jp-44bf" });

  // Prefers in-stock active replacement over zero-stock duplicate
  const replacementPref = pickCanonicalActiveReplacement(
    { id: "retired", slug: "tg-p49-365d-ready", name: "Germany TG" },
    [
      { id: "a", slug: "tg-p49-365d-ready-1111", name: "Germany TG", status: "active", stock: 0 },
      { id: "b", slug: "tg-p49-365d-ready-2222", name: "Germany TG", status: "active", stock: 25 },
    ]
  );
  assert.deepEqual(replacementPref, { id: "b", slug: "tg-p49-365d-ready-2222" });
  assert.equal(normalizeProductTitleForMatch("  Threads\uFE0F  日本  "), "threads 日本");
});

test("resolveLegacyProductSlugFallbackPath recovers GSC 404 link equity without masking random invalid paths", () => {
  assert.equal(resolveLegacyProductSlugFallbackPath("apple-id"), "/products/digital-accounts");
  assert.equal(resolveLegacyProductSlugFallbackPath("dig-apple-id-us"), "/products/digital-accounts");
  assert.equal(resolveLegacyProductSlugFallbackPath("dig-apple-id-tr", "en"), "/en/products/digital-accounts");
  assert.equal(resolveLegacyProductSlugFallbackPath("ai-claude-cdk-ng-pro-1m"), "/products/ai-membership");
  assert.equal(resolveLegacyProductSlugFallbackPath("giffgaff-uk-gbp-10-topup-pin", "en"), "/en/products/sim-cards");
  assert.equal(resolveLegacyProductSlugFallbackPath("dig-steam-in"), "/products/gift-cards");
  assert.equal(resolveLegacyProductSlugFallbackPath("tg-p93-5y"), "/products/digital-accounts");
  assert.equal(resolveLegacyProductSlugFallbackPath("kj-c8188e7d", "en"), null);
  assert.equal(resolveLegacyProductSlugFallbackPath("totally-unknown-random-slug-xyz"), null);
});

test("Bilingual SEO architecture contracts: hreflang, SSR summary, /en routes, and isolated checkout", () => {
  const shell = readSource("components/products/ProductSeoShell.tsx");
  assert.match(shell, /findCanonicalActiveReplacementProduct/);
  assert.match(shell, /resolveLegacyProductSlugFallbackPath/);
  assert.match(shell, /permanentRedirect/);
  assert.match(shell, /<article className="sr-only" lang=\{locale\}/);
  assert.match(shell, /alternatePaths:\s*\{\s*zhPath,\s*enPath\s*\}/);

  const sitemap = readSource("app/sitemap.ts");
  assert.match(sitemap, /SEO_TUTORIAL_GUIDES/);
  assert.match(sitemap, /"zh-CN": zhUrl/);
  assert.match(sitemap, /en: enUrl/);
  assert.match(sitemap, /\/en\/products\//);

  const localeSync = readSource("components/i18n/StorefrontLocaleSync.tsx");
  assert.match(localeSync, /pathname === "\/en" \|\| pathname\?\.startsWith\("\/en\/"\)/);
  assert.match(localeSync, /applyStorefrontLocale\("en"\)/);

  const tutorialLanding = readSource("components/tutorials/SeoTutorialLandingPage.tsx");
  assert.match(tutorialLanding, /"@type": "FAQPage"/);
  assert.match(tutorialLanding, /"@type": "Article"/);
  assert.match(tutorialLanding, /"@type": "BreadcrumbList"/);
});

test("English /en/products/[id] SSR renders visible English content and avoids duplicate H1 tags", () => {
  const shell = readSource("components/products/ProductSeoShell.tsx");
  assert.match(shell, /shortDescription:\s*displayShortDesc/);
  assert.match(shell, /<article className="sr-only" lang=\{locale\} aria-label=\{displayName\}>\s*<h2>\{displayName\}<\/h2>/);
  assert.doesNotMatch(shell, /<article className="sr-only"[\s\S]*?<h1>/);

  const detailPage = readSource("app/products/[id]/page.tsx");
  assert.match(detailPage, /const isEnSsr = localizedSummary\?\.locale === "en";/);
  assert.match(detailPage, /checkoutPath:\s*productIdentifier\s*\?\s*`\$\{isEnSsr \? "\/en" : ""\}\/products\/\$\{encodeURIComponent\(productIdentifier\)\}`/);
  assert.match(detailPage, /\{displayTitle\}/);
  assert.match(detailPage, /\{displayShortDescription\}/);
  assert.match(detailPage, /\{displayDescription\}/);
  assert.match(detailPage, /\{displayPriceText\}/);
  assert.match(detailPage, /\{isEnSsr \? "Product Details" : "商品说明"\}/);
  assert.match(detailPage, /\{isEnSsr \? "Purchase Notes" : "购买须知"\}/);

  const seoI18n = readSource("lib/seo-i18n.ts");
  assert.match(seoI18n, /function replacePhraseWithSafeSpacing/);
  assert.match(seoI18n, /\.replace\(\/\(\\d\{4\}\)年\/g, "\$1"\)/);
});
