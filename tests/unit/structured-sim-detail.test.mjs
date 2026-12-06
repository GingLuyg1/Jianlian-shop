import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import vm from "node:vm";

function loadTsModule(relPath) {
  const fullPath = path.resolve(relPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  vm.runInNewContext(outputText, { exports: mod.exports, module: mod });
  return mod.exports;
}

test("parseStructuredSimDetail parses Jianlian structured SIM template cleanly", () => {
  const { hasStructuredSimDetail, parseStructuredSimDetail } = loadTsModule(
    "lib/products/structured-sim-detail-parser.ts"
  );

  assert.equal(hasStructuredSimDetail("普通纯文本介绍"), false);

  const sample = [
    "【卡种定位】英国 +44 · Vodafone 网络 · 免实名预付卡",
    "【核心摘要】英国 Lebara 原生预付卡，免实名插卡即用，国内免费接收短信验证码。",
    "【核心参数】",
    "月租套餐：0月租无合约｜按需充值不绑卡",
    "大陆收短信：免费接收｜支持各类平台验证码",
    "实名登记：免实名｜无需身份证明",
    "保号规则：90天1次消费｜最低充值£5延期",
    "【核心亮点】",
    "1. 免费欧盟漫游｜支持最高 30GB 欧盟/印度漫游流量",
    "2. 支持 VoLTE 与 Wi-Fi Calling｜国内信号与接码更稳定",
    "3. 多渠道自助充值｜官网、App、USSD 均支持",
    "【资费与套餐明细】",
    "· 中国漫游 8 天包：£5 含 1GB 中国高速流量",
    "· 超出短信费用：发短信 49p/条，收短信免费",
    "【适用场景】",
    "· 长期注册与绑定 ChatGPT、Telegram、PayPal 等平台",
    "【购前须知与避坑】",
    "· 连续 90 天无付费活动余额可能失效，请定期小额保号",
    "【发货与售后】",
    "· 实体 SIM 卡人工发货，默认顺丰到付（不包邮）",
  ].join("\n");

  assert.equal(hasStructuredSimDetail(sample), true);
  const parsed = parseStructuredSimDetail(sample);
  assert.ok(parsed);
  assert.equal(parsed.badge, "英国 +44 · Vodafone 网络 · 免实名预付卡");
  assert.equal(parsed.metrics.length, 4);
  assert.equal(parsed.metrics[0].tone, "emerald");
  assert.equal(parsed.metrics[1].tone, "emerald");
  assert.equal(parsed.highlights.length, 3);
  assert.equal(parsed.highlights[0].title, "免费欧盟漫游");
  assert.equal(parsed.tariffs.length, 2);
  assert.equal(parsed.useCases.length, 1);
  assert.equal(parsed.cautions.length, 1);
  assert.equal(parsed.shipping.length, 1);
});

test("CheckoutProductDetailCard prioritizes StructuredSimProductDetails and removes giffgaff fallback image", () => {
  const detailCardSrc = fs.readFileSync("components/checkout/CheckoutProductDetailCard.tsx", "utf8");
  const structuredIdx = detailCardSrc.indexOf("hasStructuredSimDetail(");
  const rakutenIdx = detailCardSrc.indexOf("isRakutenMobileProduct(");
  assert.ok(structuredIdx > 0 && rakutenIdx > structuredIdx, "StructuredSimProductDetails must run before legacy brand matchers");

  const helpersSrc = fs.readFileSync("components/checkout/checkout-helpers.ts", "utf8");
  assert.doesNotMatch(
    helpersSrc,
    /if\s*\(\s*product\.category\s*===\s*"sim-cards"\s*\)\s*return\s*"\/assets\/giffgaff-icon\.svg"/,
    "Generic sim-cards must not fall back to giffgaff-icon.svg"
  );
});
