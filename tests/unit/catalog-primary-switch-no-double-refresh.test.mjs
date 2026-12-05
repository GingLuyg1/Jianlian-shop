import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

import { loadPureTypeScript } from "../helpers/load-pure-typescript.mjs";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

function compileTs(rel) {
  return ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

test("count cache bridge accepts unified 6-element keys with pageSize=500 while preserving legacy 5-element keys", async () => {
  const calls = [];
  let now = 10_000;
  const mod = { exports: {} };
  new Function("module", "exports", "fetch", "document", "navigator", "Date", compileTs("lib/catalog/public-product-count-cache.ts"))(
    mod,
    mod.exports,
    () => new Promise((resolve) => calls.push(resolve)),
    { visibilityState: "visible" },
    { connection: { saveData: false } },
    { now: () => now }
  );
  const api = mod.exports;

  const preload = api.prefetchPublicProductCounts();
  assert.equal(calls.length, 1);
  calls[0](Response.json({
    complete: true,
    counts: [{ primaryCategoryId: "p1", secondaryCategoryId: "s1", total: 42 }],
  }));
  assert.equal(await preload, true);

  const key6 = api.buildPublicProductCountKey("digital-accounts", "s1", "", "", 1, 500);
  const key6Sub = api.buildPublicProductCountKey("digital-accounts", "s1", "TikTok", "", 1, 500);
  const key6Search = api.buildPublicProductCountKey("digital-accounts", "s1", "", "gmail", 1, 500);
  const key5 = JSON.stringify(["digital-accounts", "s1", "", 1, 20]);

  assert.equal(api.getPublicProductCount(key6), 42);
  assert.equal(api.getPublicProductCount(key6Sub), undefined);
  assert.equal(api.getPublicProductCount(key6Search), undefined);
  assert.equal(api.getPublicProductCount(key5), 20);
});

test("catalog route exit tracks handoff for target mount and avoids 1200ms premature hard reload", () => {
  const exitMod = loadPureTypeScript(new URL("../../lib/motion/catalog-route-exit.ts", import.meta.url));
  const src = read("lib/motion/catalog-route-exit.ts");

  assert.match(src, /const HARD_NAVIGATION_FALLBACK_MS = 5000;/);
  assert.doesNotMatch(src, /window\.location\.assign\(targetPath\);\s*\}\s*\},\s*1200\)/);

  const timers = [];
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const origDocument = globalThis.document;
  globalThis.document = { querySelector: () => null };
  globalThis.setTimeout = (fn, delay) => {
    const token = { fn, delay, cleared: false };
    timers.push(token);
    return token;
  };
  globalThis.clearTimeout = (token) => {
    if (token) token.cleared = true;
  };

  try {
    let prevented = false;
    let navigated = false;
    const handled = exitMod.startCatalogRouteExit(
      {
        button: 0,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        preventDefault: () => {
          prevented = true;
        },
      },
      "/products/sim-cards",
      "/products/digital-accounts",
      () => {
        navigated = true;
      }
    );

    assert.equal(handled, true);
    assert.equal(prevented, true);
    assert.equal(navigated, true);
    assert.equal(timers.length, 1);
    assert.ok(timers[0].delay >= 4000, `expected safe stall timeout >= 4000ms, got ${timers[0].delay}`);
    assert.equal(exitMod.isRecentCatalogRouteHandoff("/products/digital-accounts"), true);
    assert.equal(exitMod.isRecentCatalogRouteHandoff("/products/sim-cards"), false);
    assert.equal(exitMod.isRecentCatalogRouteHandoff("/products/gift-cards"), false);

    exitMod.clearCatalogRoutePending();
    assert.equal(timers[0].cleared, true);
    // Still valid briefly during target page commit so React Strict Mode / mount skips duplicate animation
    assert.equal(exitMod.isRecentCatalogRouteHandoff("/products/digital-accounts"), true);
    // Expires after handoff window
    assert.equal(exitMod.isRecentCatalogRouteHandoff("/products/digital-accounts", Date.now() + 5000), false);
  } finally {
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
    globalThis.document = origDocument;
  }
});

test("catalog query prefetch, SupabaseMallContent, AllProductsContent, and /products layout enforce single-refresh contract", () => {
  const queryCache = read("lib/catalog/public-product-query-cache.ts");
  const mall = read("components/products/SupabaseMallContent.tsx");
  const allProducts = read("components/products/AllProductsContent.tsx");
  const productsLayout = read("app/products/layout.tsx");
  const settingsProvider = read("components/settings/SettingsProvider.tsx");
  const authProvider = read("components/auth/AuthProfileProvider.tsx");

  assert.match(queryCache, /buildPublicProductCountKey\(/);
  assert.doesNotMatch(queryCache, /JSON\.stringify\(\[productCategory, selected\.id, "", 1, 500\]\)/);

  assert.match(mall, /buildPublicProductCountKey\(/);
  assert.match(mall, /isRecentCatalogRouteHandoff\(pathname\)/);
  assert.match(mall, /skipMountEnterAnimation=\{handedOffFromCatalog\}/);
  assert.match(mall, /isMobile \|\| skipEnterAnimation \? undefined : "catalog-enter-item"/);
  assert.match(mall, /lastCommittedQueryRef\.current\?\.result === result/);

  assert.match(allProducts, /lastCommittedRef\.current\?\.result === result/);
  assert.match(allProducts, /peekPublicProductPage\(initialQuery\)/);

  assert.match(productsLayout, /ProductsPersistentProviders/);
  assert.match(settingsProvider, /SettingsProviderMountedContext/);
  assert.match(authProvider, /AuthProfileProviderMountedContext/);
});
