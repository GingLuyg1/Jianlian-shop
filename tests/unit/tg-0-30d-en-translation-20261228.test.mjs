import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import esbuild from "esbuild";

const root = process.cwd();

async function loadTranslator() {
  const entry = path.join(root, "lib/i18n/dictionaries/catalog-products.ts");
  const result = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
  });
  const code = result.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code, "utf8").toString("base64")}`;
  return import(dataUrl);
}

test("0–30d Telegram subcategory, short description and all 7+2 product titles translate cleanly to English", async () => {
  const mod = await loadTranslator();
  const exact = mod.CATALOG_EXACT_EN_MAP;
  const rules = mod.CATALOG_DYNAMIC_PATTERNS;
  assert.equal(exact["TG飞机成品号 ｢0–30天｣"], "TG Ready Accounts (0–30d)");
  assert.equal(exact["TG飞机成品号 ｢0-30天｣"], "TG Ready Accounts (0–30d)");
  assert.equal(
    exact["【TG飞机成品号 ｢0–30天｣】自动发货 · 独享账号"],
    "[TG Ready Accounts (0–30d)] Instant Auto-Delivery · Dedicated Account"
  );

  // Verify dynamic rules cover all new 0–30d and 满7天+ titles
  const translateViaRules = (input) => {
    for (const rule of rules) {
      const m = input.match(rule.pattern);
      if (m) return rule.replace(m, (s) => exact[s] ?? s);
    }
    return input;
  };

  const samples = [
    ["[成品号]哥伦比亚+57 API链接 0-30天随机", "0–30d Random"],
    ["[成品号]菲律宾+63 API链接 0-30天随机", "0–30d Random"],
    ["[成品号]印尼+62 API链接 0-30天随机", "0–30d Random"],
    ["[成品号]智利+56 API链接 0-30天随机", "0–30d Random"],
    ["[成品号]日本+81 API链接 0-30天随机", "0–30d Random"],
    ["[成品号]泰国+66 API链接 0-30天随机", "0–30d Random"],
    ["[成品号]乌兹别克斯坦+998 API链接 0-30天随机", "0–30d Random"],
    ["[成品号]加拿大+1 API链接 满7天+", "7d+"],
    ["[成品号]🇺🇸美国+1 API链接 满7天+ 热卖促销🔥", "7d+ 🔥 Promo"],
  ];

  for (const [zh, expectedAge] of samples) {
    const en = translateViaRules(zh);
    assert.ok(en.includes("[Ready TG]"), `Expected [Ready TG] for "${zh}", got "${en}"`);
    assert.ok(en.includes(expectedAge), `Expected "${expectedAge}" for "${zh}", got "${en}"`);
    assert.doesNotMatch(en, /[\u4e00-\u9fff]/, `Unexpected Chinese chars left in "${en}"`);
  }

  // Also ensure source file contains no accidental regression
  const src = fs.readFileSync(path.join(root, "lib/i18n/dictionaries/catalog-products.ts"), "utf8");
  assert.match(src, /TG飞机成品号 ｢0–30天｣/);
});
