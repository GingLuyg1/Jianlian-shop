import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const repoRoot = process.cwd();
const sharedPath = path.join(repoRoot, "app/api/admin/catalog/_shared.ts");
const categoryRoutePath = path.join(repoRoot, "app/api/admin/catalog/categories/[categoryId]/route.ts");
const adminCatalogPath = path.join(repoRoot, "lib/supabase/admin-catalog.ts");
const categoriesPagePath = path.join(repoRoot, "app/admin/categories/page.tsx");

const sharedSource = fs.readFileSync(sharedPath, "utf8");
const categoryRouteSource = fs.readFileSync(categoryRoutePath, "utf8");
const adminCatalogSource = fs.readFileSync(adminCatalogPath, "utf8");
const categoriesPageSource = fs.readFileSync(categoriesPagePath, "utf8");

test("category PATCH merges existing parent_id with resolveCategoryParentForPatch before assertCategoryParent", () => {
  assert.match(sharedSource, /export function resolveCategoryParentForPatch\(/);
  assert.match(sharedSource, /"parent_id" in payload/);
  assert.match(sharedSource, /before\.parent_id \?\? null/);

  assert.match(categoryRouteSource, /resolveCategoryParentForPatch\(beforeRecord,\s*payload\)/);
  assert.match(
    categoryRouteSource,
    /assertCategoryParent\(\s*admin\.supabase,\s*\{\s*\.\.\.payload,\s*level:\s*resolvedHierarchy\.level,\s*parent_id:\s*resolvedHierarchy\.parent_id\s*\},\s*params\.categoryId\s*\)/s
  );
});

test("category PATCH blocks demoting a root category that still has children", () => {
  assert.match(
    categoryRouteSource,
    /\(beforeRecord\.level \?\? 1\) === 1 && resolvedHierarchy\.level === 2/
  );
  assert.match(categoryRouteSource, /该一级分类下还有子分类，不能改为二级分类/);
});

test("category PATCH revalidates both old and new parent cache tags when parent_id changes", () => {
  assert.match(categoryRouteSource, /beforeParentId && nextParentId && beforeParentId !== nextParentId/);
});

test("category status update always sends canonical is_active and backend accepts legacy status fallback", () => {
  assert.match(
    adminCatalogSource,
    /export async function setCategoryStatus\([\s\S]*?body:\s*JSON\.stringify\(\{\s*is_active:\s*enabled\s*\}\)/
  );
  assert.match(
    sharedSource,
    /else if \("status" in body && \(body\.status === "active" \|\| body\.status === "inactive"\)\)/
  );
});

test("admin categories page invalidates storefront category snapshot on toggle and delete and checks parent active state", () => {
  const toggleSection = categoriesPageSource.slice(
    categoriesPageSource.indexOf("async function toggleCategory("),
    categoriesPageSource.indexOf("function openCreateProduct(")
  );
  assert.match(toggleSection, /invalidatePublicCategories\(\)/);

  const removeSection = categoriesPageSource.slice(
    categoriesPageSource.indexOf("async function removeCategory("),
    categoriesPageSource.indexOf("async function toggleCategory(")
  );
  assert.match(removeSection, /invalidatePublicCategories\(\)/);

  assert.match(categoriesPageSource, /不能在已停用分类下发布商品（草稿除外）/);
  assert.match(categoriesPageSource, /parentCategory && !isCategoryEnabled\(parentCategory\)/);
  assert.match(categoriesPageSource, /当前一级分类下的二级分类均已停用/);
});

test("home page hides disabled secondary categories and public snapshot propagates invalidation across tabs", () => {
  const homeSource = `${fs.readFileSync(path.join(repoRoot, "app/page.tsx"), "utf8")}\n${fs.readFileSync(path.join(repoRoot, "components/home/HomePageClient.tsx"), "utf8")}`;
  const snapshotSource = fs.readFileSync(path.join(repoRoot, "lib/catalog/public-category-snapshot.ts"), "utf8");

  assert.match(homeSource, /const activeChildren = getChildCategories\(categoryRows, primary\.id\)/);
  assert.match(homeSource, /tags:\s*activeNames/);
  assert.match(snapshotSource, /INVALIDATED_AT_STORAGE_KEY/);
  assert.match(snapshotSource, /window\.addEventListener\("storage", onStorage\)/);
  assert.match(snapshotSource, /window\.localStorage\.setItem\(INVALIDATED_AT_STORAGE_KEY/);
});
