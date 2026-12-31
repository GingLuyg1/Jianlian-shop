import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const ROOT = process.cwd();

const cache = new Map();
function loadTs(relPath) {
  const full = path.resolve(ROOT, relPath.endsWith(".ts") ? relPath : `${relPath}.ts`);
  if (cache.has(full)) return cache.get(full).exports;
  const code = fs.readFileSync(full, "utf8");
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: full,
  });
  const mod = { exports: {} };
  cache.set(full, mod);
  const localRequire = (spec) => {
    if (spec.startsWith(".")) return loadTs(path.relative(ROOT, path.resolve(path.dirname(full), spec)));
    if (spec.startsWith("@/")) return loadTs(spec.slice(2));
    return require(spec);
  };
  new Function("require", "module", "exports", outputText)(localRequire, mod, mod.exports);
  return mod.exports;
}

test("ShippingAndSupportFooter uses single MessageSquare icon and centered layout", () => {
  const src = fs.readFileSync(
    path.join(ROOT, "components/products/details/StructuredSimProductDetails.tsx"),
    "utf8"
  );
  const footerStart = src.indexOf("function ShippingAndSupportFooter");
  assert.ok(footerStart >= 0);
  const footerSrc = src.slice(footerStart, footerStart + 3200);
  assert.match(footerSrc, /sm:items-center/);
  assert.match(footerSrc, /<MessageSquare className="h-4 w-4" \/>/);
  assert.doesNotMatch(footerSrc, /<HelpCircle/);
  assert.match(footerSrc, /售前核对 · 12:00–24:00/);
});

test("sanitizePublicProductCopy replaces upstream exit IP wording safely", () => {
  const { sanitizePublicProductCopy } = loadTs("lib/products/public-copy-sanitizer.ts");
  assert.equal(
    sanitizePublicProductCopy("覆盖泰国 · 上游标注出口 IP 为 SG，多档可选"),
    "覆盖泰国 · 出口 IP 地区：SG，多档可选"
  );
  assert.equal(
    sanitizePublicProductCopy("上游标注：支持热点共享"),
    "说明：支持热点共享"
  );
  assert.equal(sanitizePublicProductCopy(null), "");
});

test("translateTextToEnglishSync avoids half-translated CJK/EN gibberish and translates new UI labels cleanly", () => {
  const { translateTextToEnglishSync } = loadTs("lib/i18n/en-ssr-translator.ts");

  assert.equal(translateTextToEnglishSync("分享商品"), "Share");
  assert.equal(translateTextToEnglishSync("购前咨询在线客服"), "Ask Live Support");
  assert.equal(translateTextToEnglishSync("售前核对 · 12:00–24:00"), "Pre-sale help · 12:00–24:00");
  assert.equal(translateTextToEnglishSync("实体卡 · 快递到付"), "Physical SIM · Freight Collect");
  assert.equal(translateTextToEnglishSync("出口 IP 地区：SG"), "Exit IP Region: SG");

  const longUnmapped = "按随卡指引使用合规证件线上提交登记激活。";
  const longOut = translateTextToEnglishSync(longUnmapped);
  assert.equal(longOut, longUnmapped);
  assert.doesNotMatch(longOut, /Apply合规证件/);

  const guestLimit = translateTextToEnglishSync("游客法币上限 ¥300（不含手续费，登录可提额）");
  assert.match(guestLimit, /Guest fiat limit ¥300/);

  assert.equal(
    translateTextToEnglishSync("超 ¥300 限额：登录 / 换余额·USDT 或拆单"),
    "Over ¥300 limit: Sign in / Balance·USDT / Split"
  );
  assert.equal(
    translateTextToEnglishSync("超 ¥300 限额：换余额·USDT 或拆单"),
    "Over ¥300 limit: Balance·USDT or Split"
  );
  assert.equal(
    translateTextToEnglishSync("单笔限 ¥300 · 登录可提额"),
    "Limit ¥300/tx · Sign in for higher"
  );
  assert.equal(
    translateTextToEnglishSync("新号单笔限 ¥300"),
    "New account limit ¥300/tx"
  );
  assert.equal(
    translateTextToEnglishSync("单笔限 ¥300"),
    "Limit ¥300/tx"
  );
  assert.equal(translateTextToEnglishSync("客服"), "Support");
  assert.equal(translateTextToEnglishSync("解除"), "Lift");
});

test("CheckoutPurchasePanel keeps compact mutually exclusive single-line limit banners", () => {
  const src = fs.readFileSync(
    path.join(ROOT, "components/checkout/CheckoutPurchasePanel.tsx"),
    "utf8"
  );
  const overIdx = src.indexOf('data-testid="checkout-payment-over-limit-warning"');
  const normalIdx = src.indexOf('data-testid="checkout-payment-limit-banner"');
  assert.ok(overIdx >= 0 && normalIdx > overIdx);
  const overBlock = src.slice(overIdx, normalIdx);
  const normalBlock = src.slice(normalIdx, normalIdx + 2200);
  assert.match(overBlock, /超 ¥\{effectiveFiatSingleLimitCny\} 限额：/);
  assert.doesNotMatch(overBlock, /<span>[^<]*不含手续费/);
  assert.match(normalBlock, /单笔限 ¥\$\{effectiveFiatSingleLimitCny\}/);
  assert.match(normalBlock, /新号单笔限 ¥\$\{effectiveFiatSingleLimitCny\}/);
  assert.match(normalBlock, /不含手续费/); // preserved inside dialog message
});
