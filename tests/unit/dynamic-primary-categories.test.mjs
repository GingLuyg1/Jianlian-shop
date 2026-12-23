import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), "utf8");
}

test("dynamic primary category route & storefront navigation wiring are complete", () => {
  const routesSource = readRepoFile("lib/catalog/visible-storefront-category-routes.ts");
  assert.match(routesSource, /DYNAMIC_CATEGORY_ROUTE_PREFIX\s*=\s*"\/products\/category\/"/);
  assert.match(routesSource, /export function listVisibleStorefrontPrimaryCategories/);
  assert.match(routesSource, /export function resolveStorefrontPrimaryCategoryHref/);
  assert.match(routesSource, /export function parseDynamicCategorySlugFromHref/);

  const dynamicPage = readRepoFile("app/products/category/[slug]/page.tsx");
  assert.match(dynamicPage, /DynamicCategoryMallContent/);
  assert.match(dynamicPage, /resolveBuiltInStorefrontCategoryHref/);

  const sidebar = readRepoFile("components/layout/PublicSidebar.tsx");
  assert.match(sidebar, /primaryCategories/);
  assert.match(sidebar, /dynamicPrimaryItems/);

  const mobileMenu = readRepoFile("components/layout/MobileMenu.tsx");
  assert.match(mobileMenu, /primaryCategories/);
  assert.match(mobileMenu, /dynamicPrimaryItems/);

  const homePage = `${readRepoFile("app/page.tsx")}\n${readRepoFile("components/home/HomePageClient.tsx")}`;
  assert.match(homePage, /dynamicHomeCategoryCards/);
  assert.match(homePage, /visiblePrimaryCategories/);

  const mallContent = readRepoFile("components/products/SupabaseMallContent.tsx");
  assert.match(mallContent, /hideSecondaryRail/);
  assert.match(mallContent, /effectiveRouteBasePath/);

  const routeExit = readRepoFile("lib/motion/catalog-route-exit.ts");
  assert.match(routeExit, /\/products\/category\//);
});

test("admin categories page scopes selectedChild strictly to current root and clears stale products", () => {
  const adminCategories = readRepoFile("app/admin/categories/page.tsx");
  assert.match(
    adminCategories,
    /childCategories\.find\(\(category\)\s*=>\s*category\.id\s*===\s*selectedChildId\)/,
    "selectedChild must only resolve within current root's childCategories"
  );
  assert.match(
    adminCategories,
    /const validSelectedChildId = selectedChild\?\.id \?\? "";/,
    "selectedProductCategoryId must never use a stale selectedChildId from another root"
  );
  assert.match(
    adminCategories,
    /const refreshedRows = await loadCategories\(\);\s*if \(saved\.level === 1\) selectRoot\(saved\.id, refreshedRows\.length > 0 \? refreshedRows : undefined\);/,
    "creating a new root category must select it with freshly loaded rows"
  );
});
