import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  inferSubcategoryRenames,
  rewriteShortDescriptionSubcategoryPrefix,
  sanitizeSubcategoryRenames,
} from "../../lib/catalog/subcategory-order.mjs";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("[SUBCAT-RENAME-1] inferSubcategoryRenames detects true renames while ignoring reordering and add/remove", () => {
  // Single rename
  assert.deepEqual(
    inferSubcategoryRenames(
      ["TG飞机成品号 ｢0–30天｣", "TG 会员成品号"],
      ["成品号「0–30天」", "TG 会员成品号"]
    ),
    [{ from: "TG飞机成品号 ｢0–30天｣", to: "成品号「0–30天」" }]
  );

  // Batch rename across multiple slots
  assert.deepEqual(
    inferSubcategoryRenames(
      ["旧A", "旧B", "保持不变"],
      ["新A", "新B", "保持不变"]
    ),
    [
      { from: "旧A", to: "新A" },
      { from: "旧B", to: "新B" },
    ]
  );

  // Pure swap / reorder MUST NOT be treated as rename
  assert.deepEqual(inferSubcategoryRenames(["Sim卡", "Esim卡"], ["Esim卡", "Sim卡"]), []);

  // Add or remove MUST NOT infer positional renames
  assert.deepEqual(inferSubcategoryRenames(["A", "B"], ["A", "B", "C"]), []);
  assert.deepEqual(inferSubcategoryRenames(["A", "B", "C"], ["A", "C"]), []);
});

test("[SUBCAT-RENAME-2] sanitizeSubcategoryRenames filters duplicates, no-ops, and invalid characters", () => {
  assert.deepEqual(
    sanitizeSubcategoryRenames([
      { from: "A", to: "A" },
      { from: "旧|非法", to: "新" },
      { from: "旧1", to: "新1" },
      { from: "旧1", to: "新2" },
      { from: "旧2", to: "新1" },
      { from: "旧3", to: "新3" },
      // Chain conflict: 新3 already appears in seenTo, so 新3 -> 新4 must be rejected
      { from: "新3", to: "新4" },
    ]),
    [
      { from: "旧1", to: "新1" },
      { from: "旧3", to: "新3" },
    ]
  );
});

test("[SUBCAT-RENAME-3] rewriteShortDescriptionSubcategoryPrefix updates matching prefix only and handles quote variants", () => {
  assert.equal(
    rewriteShortDescriptionSubcategoryPrefix(
      "【TG飞机成品号 ｢0–30天｣】自动发货 · 独享账号",
      "TG飞机成品号 「0–30天」",
      "成品号「0–30天」"
    ),
    "【成品号「0–30天」】自动发货 · 独享账号"
  );
  assert.equal(
    rewriteShortDescriptionSubcategoryPrefix(
      "【其他目录】自动发货",
      "TG飞机成品号 ｢0–30天｣",
      "成品号「0–30天」"
    ),
    "【其他目录】自动发货"
  );
  assert.equal(
    rewriteShortDescriptionSubcategoryPrefix("没有前缀的简介", "A", "B"),
    "没有前缀的简介"
  );
});

test("[SUBCAT-RENAME-4] PATCH category API scopes updates to category_id, preserves metadata, logs audit, and surfaces failures", () => {
  const api = read("app/api/admin/catalog/categories/[categoryId]/route.ts");
  assert.match(api, /\.eq\("category_id",\s*params\.categoryId\)/);
  assert.match(api, /const nextMeta: Record<string, unknown> = \{ \.\.\.\(meta \?\? \{\}\), subcategory: rule\.to \}/);
  assert.match(api, /rewriteShortDescriptionSubcategoryPrefix/);
  assert.match(api, /revalidateProductCache/);
  assert.match(api, /synced_products_count/);
  assert.match(api, /failedProductsCount > 0/);
  assert.match(api, /applied_renames:\s*appliedRenames/);
});

test("[SUBCAT-RENAME-5] SubcategoryOrderEditor exposes rename button and passes rename pairs", () => {
  const editor = read("components/admin/categories/SubcategoryOrderEditor.tsx");
  assert.match(editor, /aria-label=\{`重命名 \$\{name\}`\}/);
  assert.match(editor, /inferSubcategoryRenames\(cleanItems, names\)/);
  assert.match(editor, /commitList\(next, renames\)/);

  const page = read("app/admin/categories/page.tsx");
  assert.match(page, /updateCategoryWithSync/);
  assert.match(page, /已同步更新 \$\{syncedProductsCount\} 个商品的归属目录/);
});
