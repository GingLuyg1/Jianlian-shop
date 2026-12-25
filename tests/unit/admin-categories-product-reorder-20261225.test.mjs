import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (relPath) => fs.readFileSync(path.join(root, relPath), "utf8");

test("AdminCategoriesPage restores clean right-panel product reordering without duplicating product editors", () => {
  const src = read("app/admin/categories/page.tsx");

  // Uses existing admin-catalog helpers & API
  assert.match(src, /\blistProducts\b/);
  assert.match(src, /\breorderProducts\b/);
  assert.match(src, /sortBy:\s*"sort_order"/);
  assert.match(src, /pageSize:\s*100/);
  assert.match(src, /lite:\s*true/);

  // Drag & drop + up/down button reorder with optimistic update & rollback
  assert.match(src, /onDragStart=\{\(\) => setDraggedProductId\(product\.id\)\}/);
  assert.match(src, /moveProductByButton\(product\.id,\s*-1\)/);
  assert.match(src, /moveProductByButton\(product\.id,\s*1\)/);
  assert.match(src, /toast\.success\("商品排序已保存"\)/);
  assert.match(src, /setCategoryProducts\(previous\)/);
  assert.match(src, /商品排序保存失败，已恢复原顺序/);

  // Race-condition & boundary protections
  assert.match(src, /productLoadRequestIdRef/);
  assert.match(src, /const targetCategoryId = selectedCategory\.id;/);
  assert.match(src, /const requestId = productLoadRequestIdRef\.current;/);
  assert.match(src, /if \(productLoadRequestIdRef\.current === requestId\)/);
  assert.match(src, /categoryProductTotal <= 100/);
  assert.match(src, /categoryProductTotal === categoryProducts\.length/);
  assert.match(src, /当前分类下暂无直接归属商品，请点击左侧二级分类调整商品排序/);
  assert.match(src, /超过单次排序上限 100 个/);

  // Keeps single source of truth for product editing (no duplicate product/SKU modals)
  assert.doesNotMatch(src, /AdminProductSkuManager|createProduct|updateProduct|ProductDialog/);

  // Tailwind v3 safety: no v4-only classes
  assert.doesNotMatch(src, /\b(?:h-4\.5|py-22|shadow-2xs|shadow-xs)\b/);
});
