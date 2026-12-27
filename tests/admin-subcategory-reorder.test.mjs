import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildCategoryDescriptionWithSubcategories,
  mergeSubcategoriesWithDiscovered,
  reorderSubcategories,
  sanitizeSubcategoryList,
  stripSubcategoriesTag,
  validateSubcategoryName,
} from "../lib/catalog/subcategory-order.mjs";

describe("subcategory-order", () => {
  it("validates names and rejects |, [, ] and empty/oversized values", () => {
    assert.equal(validateSubcategoryName("TG飞机成品号 ｢0–30天｣").ok, true);
    assert.equal(validateSubcategoryName("   ").ok, false);
    assert.equal(validateSubcategoryName("A|B").ok, false);
    assert.equal(validateSubcategoryName("A[B").ok, false);
    assert.equal(validateSubcategoryName("A]B").ok, false);
    assert.equal(validateSubcategoryName("a".repeat(81)).ok, false);
  });

  it("reorders immutably and ignores out-of-bounds moves", () => {
    const src = ["A", "B", "C", "D"];
    assert.deepEqual(reorderSubcategories(src, 0, 2), ["B", "C", "A", "D"]);
    assert.deepEqual(reorderSubcategories(src, 3, 0), ["D", "A", "B", "C"]);
    assert.deepEqual(reorderSubcategories(src, 1, 1), ["A", "B", "C", "D"]);
    assert.deepEqual(reorderSubcategories(src, -1, 2), ["A", "B", "C", "D"]);
    assert.deepEqual(reorderSubcategories(src, 1, 99), ["A", "B", "C", "D"]);
    // Original unchanged
    assert.deepEqual(src, ["A", "B", "C", "D"]);
  });

  it("sanitizes strings and objects, preserving order and deduplicating bracket/case variants", () => {
    const res = sanitizeSubcategoryList([
      "  TG飞机成品号 ｢0–30天｣  ",
      { name: "TG飞机成品号 「0–30天」" },
      "",
      { name: "TG飞机成品号 ｢30天+｣" },
      "tg飞机成品号 ｢30天+｣",
    ]);
    assert.deepEqual(res.errors, []);
    assert.deepEqual(res.names, ["TG飞机成品号 ｢0–30天｣", "TG飞机成品号 ｢30天+｣"]);

    const bad = sanitizeSubcategoryList(["Valid", "Bad|Name"]);
    assert.equal(bad.errors.length, 1);
  });

  it("merges discovered subcategories after configured ones without duplicates", () => {
    const { merged, added } = mergeSubcategoriesWithDiscovered(
      ["TG飞机成品号 ｢30天+｣", "TG 飞机电报API ｢180天+｣"],
      ["TG飞机成品号 「30天+」", "TG飞机成品号 ｢0–30天｣", "TG 飞机电报API ｢365天+｣"]
    );
    assert.deepEqual(merged, [
      "TG飞机成品号 ｢30天+｣",
      "TG 飞机电报API ｢180天+｣",
      "TG飞机成品号 ｢0–30天｣",
      "TG 飞机电报API ｢365天+｣",
    ]);
    assert.deepEqual(added, ["TG飞机成品号 ｢0–30天｣", "TG 飞机电报API ｢365天+｣"]);
  });

  it("preserves base description prose when updating [SUBCATEGORIES:...] tag", () => {
    const before = "Telegram 账号 [SUBCATEGORIES:TG飞机成品号 ｢30天+｣|TG 飞机电报API ｢180天+｣]";
    assert.equal(stripSubcategoriesTag(before), "Telegram 账号");

    const updated = buildCategoryDescriptionWithSubcategories(before, [
      "TG飞机成品号 ｢0–30天｣",
      "TG飞机成品号 ｢30天+｣",
    ]);
    assert.equal(
      updated,
      "Telegram 账号 [SUBCATEGORIES:TG飞机成品号 ｢0–30天｣|TG飞机成品号 ｢30天+｣]"
    );

    // Clearing all subcategories still preserves base prose
    assert.equal(buildCategoryDescriptionWithSubcategories(before, []), "Telegram 账号");
    // Empty base prose with empty list returns null
    assert.equal(buildCategoryDescriptionWithSubcategories("", []), null);
  });
});
