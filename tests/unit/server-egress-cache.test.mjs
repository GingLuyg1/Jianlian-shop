import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("[EGRESS] catalog, SEO, fivemail, dashboard series, and CTR score use bounded server-side TTL caches with invalidation", () => {
  const cacheTags = read("lib/cache/cache-tags.ts");
  assert.match(cacheTags, /invalidateServerCache\(\["catalog", "seo", "fivemail"\]\)/);
  assert.match(cacheTags, /invalidateServerCache\(\["catalog", "seo"\]\)/);

  const catalogRoute = read("app/api/catalog/products/route.ts");
  assert.match(catalogRoute, /publicCatalogSnapshotCache\s*=\s*createSingletonTtlCache/);
  assert.match(catalogRoute, /verifiedOrderSalesCache\s*=\s*createSingletonTtlCache/);
  assert.match(catalogRoute, /s-maxage=60,\s*stale-while-revalidate=120/);

  const seoLib = read("lib/seo.ts");
  assert.match(seoLib, /seoProductMemoryCache\s*=\s*createKeyedTtlCache/);
  assert.match(seoLib, /seoCategoriesMemoryCache\s*=\s*createSingletonTtlCache/);
  assert.match(seoLib, /seoSitemapProductsMemoryCache\s*=\s*createSingletonTtlCache/);

  const ctrLib = read("lib/catalog/product-click-score.ts");
  assert.match(ctrLib, /CTR_CACHE_TTL_MS\s*=\s*6 \* 60 \* 60 \* 1000/);

  const otpCatalog = read("app/api/api-otp/catalog/route.ts");
  assert.match(otpCatalog, /fivemailCatalogDbCache\s*=\s*createSingletonTtlCache/);

  const dashboardSeries = read("app/api/admin/dashboard/series/route.ts");
  assert.match(dashboardSeries, /dashboardSeriesCache\s*=\s*createKeyedTtlCache/);
});
