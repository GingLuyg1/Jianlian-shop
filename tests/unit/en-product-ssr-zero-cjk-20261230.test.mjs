import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

import { prioritizeSimEsimSubcategories } from "../../lib/catalog/subcategory-order.mjs";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const REPO = process.cwd();

const cache = new Map();
function loadTs(relPath) {
  const full = path.resolve(REPO, relPath.endsWith(".ts") ? relPath : `${relPath}.ts`);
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
    if (spec.startsWith(".")) return loadTs(path.relative(REPO, path.resolve(path.dirname(full), spec)));
    if (spec.startsWith("@/")) return loadTs(spec.slice(2));
    return require(spec);
  };
  new Function("require", "module", "exports", outputText)(localRequire, mod, mod.exports);
  return mod.exports;
}

const CJK_RE = /[\u3400-\u9FFF\uF900-\uFAFF]/;

test("[EN-SSR-1] prioritizeSimEsimSubcategories places Sim卡 first and Esim卡 second without reordering others", () => {
  assert.deepEqual(
    prioritizeSimEsimSubcategories(["Esim卡", "Sim卡"]),
    ["Sim卡", "Esim卡"]
  );
  assert.deepEqual(
    prioritizeSimEsimSubcategories(["年卡", "Esim卡", "流量包", "Sim卡"]),
    ["Sim卡", "Esim卡", "年卡", "流量包"]
  );
  assert.deepEqual(
    prioritizeSimEsimSubcategories(["年卡", "Esim卡"]),
    ["Esim卡", "年卡"]
  );
  assert.deepEqual(
    prioritizeSimEsimSubcategories(["年卡", "保号卡"]),
    ["年卡", "保号卡"]
  );
});

test("[EN-SSR-2] translateTextToEnglishSync produces zero CJK for key titles, dial codes, announcement, and brand names", () => {
  const { translateTextToEnglishSync } = loadTs("lib/i18n/en-ssr-translator.ts");

  const samples = [
    "请牢记域名www.jianlian.shop，本站不提供任何中国大陆业务。网站出售的商品以及社媒服务仅限个人或团体合法电商拓客使用。严禁任何人利用购买的商品进行任何违法犯罪活动！",
    "AT&T 美国话费充值卡（PIN 卡密）",
    "One NZ · 包邮",
    "Giffgaff 已激活余额15英镑 · 包邮",
    "(IOS) ChatGPT Plus (质保订阅)",
    "苹果 App Store & iTunes 礼品卡（瑞典区）",
    "快捷充值：德国本地手机拨号输入 *100*<16位CallNow码># 按拨出键即可 5 秒到账；国内漫游请登录 MeinVodafone App 核销！",
    "新建短信发送内容「mytype」至号码「521」，系统将在数秒内免费短信回复您的本机 +64 手机号。",
    "ChatGPT Plus 官方直充服务",
  ];

  for (const s of samples) {
    const out = translateTextToEnglishSync(s);
    assert.ok(!CJK_RE.test(out), `residual CJK found for "${s}" -> "${out}"`);
  }

  // Verify brand names, dial codes, numbers, and URLs are preserved verbatim
  assert.match(translateTextToEnglishSync("One NZ · 包邮"), /One NZ/);
  assert.match(translateTextToEnglishSync("Giffgaff 已激活余额15英镑 · 包邮"), /Giffgaff.*£15/);
  assert.match(translateTextToEnglishSync("新建短信发送内容「mytype」至号码「521」，系统将在数秒内免费短信回复您的本机 +64 手机号。"), /mytype.*521.*\+64/);
  assert.match(translateTextToEnglishSync("快捷充值：德国本地手机拨号输入 *100*<16位CallNow码># 按拨出键即可 5 秒到账；国内漫游请登录 MeinVodafone App 核销！"), /\*100\*.*MeinVodafone/);
  assert.match(translateTextToEnglishSync("请牢记域名www.jianlian.shop，本站不提供任何中国大陆业务。"), /www\.jianlian\.shop/);
});

test("[EN-SSR-3] app/layout.tsx & middleware.ts pass x-storefront-locale and render localized HTML lang + JSON-LD", () => {
  const mw = fs.readFileSync(path.join(REPO, "middleware.ts"), "utf8");
  assert.match(mw, /x-storefront-locale/);

  const layout = fs.readFileSync(path.join(REPO, "app/layout.tsx"), "utf8");
  assert.match(layout, /html lang=\{locale\}/);
  assert.match(layout, /organizationJsonLd\(locale\)/);
  assert.match(layout, /websiteJsonLd\(locale\)/);

  const seo = fs.readFileSync(path.join(REPO, "lib/seo.ts"), "utf8");
  assert.match(seo, /export function organizationJsonLd\(locale: SeoLocale = "zh-CN"\)/);
  assert.match(seo, /export function websiteJsonLd\(locale: SeoLocale = "zh-CN"\)/);
  assert.match(seo, /enOverrideName/);
});

test("[EN-SSR-4] ProductSeoShell preserves metadata.en overrides and exposes safe en metadata to client", () => {
  const shell = fs.readFileSync(path.join(REPO, "components/products/ProductSeoShell.tsx"), "utf8");
  assert.match(shell, /"en",/);
  assert.match(shell, /alternatePaths:\s*\{\s*zhPath,\s*enPath\s*\}/);

  const seoI18n = fs.readFileSync(path.join(REPO, "lib/seo-i18n.ts"), "utf8");
  assert.match(seoI18n, /function pickPublicEnOverride/);
});
