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

test("buildStructuredSimFaqs covers all 5 variants without hardcoded COD fees or ownership promises", () => {
  const { parseStructuredSimDetail } = loadTsModule("lib/products/structured-sim-detail-parser.ts");
  const {
    buildStructuredSimFaqs,
    resolvePhysicalShippingBadge,
    resolvePhysicalShippingMode,
  } = loadTsModule("lib/products/structured-sim-faq.ts");

  assert.equal(resolvePhysicalShippingMode("西班牙 Lyca · 包邮", []), "free");
  assert.equal(resolvePhysicalShippingBadge("西班牙 Lyca · 包邮", [], "人工发货"), "人工发货 · 包邮");
  assert.equal(resolvePhysicalShippingMode("菲律宾 Globe 预付卡 · 到付", ["实体卡快递到付（不包邮）"]), "cod");
  assert.equal(
    resolvePhysicalShippingBadge("菲律宾 Globe 预付卡 · 到付", ["实体卡快递到付（不包邮）"], "实体卡"),
    "实体卡 · 快递到付"
  );
  assert.equal(resolvePhysicalShippingMode("德国原生预付卡", ["24-48 小时人工发货"]), "standard");
  assert.equal(resolvePhysicalShippingBadge("德国原生预付卡", [], "实体流量卡"), "实体流量卡 · 实体物流");
  assert.equal(resolvePhysicalShippingMode("某测试卡 · 包邮", ["快递到付（不包邮）"]), "cod");
  assert.equal(resolvePhysicalShippingMode("某测试卡 · 不包邮", []), "standard");

  const globeRaw = [
    "【卡种定位】菲律宾 +63 · Globe Telecom · 超低成本长期保号预付卡",
    "【核心摘要】菲律宾 Globe 预付实体卡，无月租国内免费收短信。",
    "【核心参数】",
    "保号规则：建议每年充一次｜无月租，最低充值20比索起",
    "实名政策：收短信暂免实名｜完整功能需凭护照在 App 登记",
    "【核心亮点】",
    "1. 低门槛保号｜最低 20 比索",
    "【发货与售后】",
    "· 快递到付（不包邮）",
  ].join("\n");
  const globeParsed = parseStructuredSimDetail(globeRaw);
  assert.ok(globeParsed);

  const scenarios = [
    { variant: "prepaid_obsidian", isEsim: false, isCloud: false },
    { variant: "data_ocean", isEsim: false, isCloud: false },
    { variant: "esim_aurora", isEsim: true, isCloud: false },
    { variant: "global_iot_carbon", isEsim: false, isCloud: false },
    { variant: "global_iot_carbon", isEsim: true, isCloud: true },
    { variant: "registration_ledger", isEsim: false, isCloud: false },
  ];

  for (const s of scenarios) {
    const faqs = buildStructuredSimFaqs({
      productName: "菲律宾 Globe 预付卡 · 到付",
      variant: s.variant,
      isEsim: s.isEsim,
      isCloud: s.isCloud,
      parsed: globeParsed,
    });
    assert.equal(faqs.length, 4, `Expected 4 FAQ items for ${s.variant} (cloud=${s.isCloud})`);
    const allText = faqs.map((item) => `${item.q} ${item.a}`).join("\n");
    assert.doesNotMatch(allText, /10\s*[–-]\s*15\s*元|18\s*[–-]\s*23\s*元/, "Must not hardcode courier fee estimates");
    assert.doesNotMatch(
      allText,
      /全新未实名原装卡|不在他人名下|支持过户|不支持过户/,
      "Must not make unauthorized ownership/transfer promises"
    );
  }

  const globeFaqs = buildStructuredSimFaqs({
    productName: "菲律宾 Globe 预付卡 · 到付",
    variant: "prepaid_obsidian",
    isEsim: false,
    isCloud: false,
    parsed: globeParsed,
  });
  const globeText = globeFaqs.map((item) => `${item.q} ${item.a}`).join("\n");
  assert.match(globeText, /建议每年充一次/);
  assert.match(globeText, /收短信暂免实名/);
  assert.match(globeText, /游客档/);
});

test("StructuredSimProductDetails renders FAQ section across all 8 variants and removes hardcoded COD badges", () => {
  const src = fs.readFileSync("components/products/details/StructuredSimProductDetails.tsx", "utf8");
  const faqMatches = src.match(/<StructuredSimFaqSection\s+faqs=\{faqs\}\s*\/>/g) ?? [];
  assert.equal(faqMatches.length, 8, `Expected StructuredSimFaqSection in all 8 variants, got ${faqMatches.length}`);
  assert.match(src, /data-testid="structured-sim-faq"/);
  assert.match(src, /常见问题解答/);
  assert.match(src, /resolvePhysicalShippingBadge/);
  assert.match(src, /variant === "gba_emerald"/);
  assert.match(src, /variant === "euro_royal"/);
  assert.match(src, /variant === "north_america_crimson"/);
  assert.doesNotMatch(src, /<span>人工发货 · 快递到付<\/span>/);
  assert.doesNotMatch(src, /<span>实体流量卡 · 快递到付<\/span>/);
  assert.doesNotMatch(src, />\s*实体卡 · 快递到付\s*</);
});

test("TravelEsimProductDetails defines 3 distinct regional themes and passes white-label guards", () => {
  const esimSrc = fs.readFileSync("components/products/details/TravelEsimProductDetails.tsx", "utf8");
  assert.match(esimSrc, /resolveTravelEsimRegionTheme/);
  assert.match(esimSrc, /apac_emerald/);
  assert.match(esimSrc, /eu_na_cobalt/);
  assert.match(esimSrc, /global_amber/);
  assert.match(esimSrc, /data-esim-theme=\{theme\.key\}/);
  assert.match(esimSrc, /出发前在国内提前扫码安装/);
  assert.match(esimSrc, /双卡手机怎么设置/);
  assert.doesNotMatch(esimSrc, /免税州|48小时内寄出|bitrefill|esimaccess/i);
});

test("SeoTutorialLandingPage stays stacked above fixed ceramic backdrop", () => {
  const tutorialSrc = fs.readFileSync("components/tutorials/SeoTutorialLandingPage.tsx", "utf8");
  assert.match(tutorialSrc, /className="relative z-10 min-h-screen/);
});
