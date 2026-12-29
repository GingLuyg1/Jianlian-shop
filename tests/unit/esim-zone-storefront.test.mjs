import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  classifyEsimCatalogProduct,
  ESIM_HOT_COUNTRIES,
  ESIM_SCENE_OPTIONS,
  isEsimZoneProduct,
  matchesEsimCountryFilter,
  sanitizePublicEsimMeta,
} from "../../lib/products/esim-catalog.mjs";
import { detectChinaRoamingIpHint } from "../../lib/providers/esimaccess/protocol.mjs";

const ROOT = process.cwd();

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("isEsimZoneProduct includes Redtea, legacy Bitrefill, and SIM卡之家 eSIMs while excluding carriers and physical SIMs", () => {
  assert.equal(
    isEsimZoneProduct({
      id: "1",
      slug: "esim-pyej62j8f",
      name: "China 10GB 30Days",
      metadata: { esim_zone: "cn_roaming", esim_data_label: "10 GB" },
    }),
    true
  );

  assert.equal(
    isEsimZoneProduct({
      id: "2",
      slug: "sch-224-esim",
      name: "CTExcel 英国预付卡 eSIM（月卡/季卡/半年/年卡可选）",
      metadata: { subcategory: "Esim卡" },
    }),
    true
  );

  assert.equal(
    isEsimZoneProduct({
      id: "3",
      slug: "travel-esim-usa",
      name: "美国旅行高速流量 eSIM",
      metadata: { bitrefill_delivery_kind: "esim_new" },
    }),
    true
  );

  // Exclude internal hidden carriers
  assert.equal(
    isEsimZoneProduct({
      id: "4",
      slug: "temp-phone-5sim-service",
      name: "全球接码服务",
      metadata: { supplier: "fivesim" },
    }),
    false
  );

  // Exclude physical SIM cards that only mention supporting eSIM conversion
  assert.equal(
    isEsimZoneProduct({
      id: "5",
      slug: "giffgaff-sim-blank",
      name: "英国 Giffgaff 实体卡三合一（支持转 eSIM，包邮）",
      metadata: {},
    }),
    false
  );
});

test("sanitizePublicEsimMeta strips all upstream supplier and cost fields", () => {
  const safe = sanitizePublicEsimMeta({
    supplier: "esimaccess",
    supplier_cost: "6.7800",
    supplier_max_unit_cost: "7.1190",
    supplier_product_id: "PYEJ62J8F",
    esim_zone: "cn_roaming",
    esim_ip_export: "sg",
    esim_supports_claude: true,
    esim_country_codes: ["cn", "hk", "MO", "invalid123"],
    esim_ip_exit_risk: "low",
    esim_ip_exit_hint: "上游标注出口 IP 为 SG（非香港出口）",
    esim_data_label: "20 GB",
    esim_duration_days: 30,
  });

  assert.equal("supplier" in safe, false);
  assert.equal("supplier_cost" in safe, false);
  assert.equal("supplier_max_unit_cost" in safe, false);
  assert.equal("supplier_product_id" in safe, false);
  assert.equal(safe.esim_zone, "cn_roaming");
  assert.equal(safe.esim_ip_export, "SG");
  assert.equal(safe.esim_supports_claude, true);
  assert.deepEqual(safe.esim_country_codes, ["CN", "HK", "MO"]);
  assert.equal(safe.esim_data_label, "20 GB");
  assert.equal(safe.esim_duration_days, 30);

  // Upstream brand names in hint must be dropped
  const tainted = sanitizePublicEsimMeta({
    esim_ip_exit_hint: "Provided by esimaccess https://redtea.example",
  });
  assert.equal("esim_ip_exit_hint" in tainted, false);
});

test("classifyEsimCatalogProduct classifies scenes, countries, delivery badges, IP exit, and adapter hint", () => {
  assert.equal(ESIM_SCENE_OPTIONS.length, 4);
  assert.ok(ESIM_HOT_COUNTRIES.some((c) => c.code === "PK"));

  const cnRoaming = classifyEsimCatalogProduct({
    slug: "esim-jc176",
    name: "中港澳三地 20GB / 30天",
    delivery_type: "automatic",
    metadata: {
      esim_zone: "cn_roaming",
      esim_ip_export: "SG",
      esim_supports_claude: true,
      esim_country_codes: ["CN", "HK", "MO"],
    },
  });
  assert.equal(cnRoaming.scene, "cn_roaming");
  assert.equal(cnRoaming.isAutoDelivery, true);
  assert.equal(cnRoaming.supportsClaude, true);
  assert.match(cnRoaming.ipExportLabelZh, /SG 出口.*Claude/);
  assert.match(cnRoaming.writeCardHintZh, /写卡贴/);
  assert.equal(matchesEsimCountryFilter(cnRoaming.countryCodes, "CN"), true);
  assert.equal(matchesEsimCountryFilter(cnRoaming.countryCodes, "PK"), false);

  const manualHk = classifyEsimCatalogProduct({
    slug: "sch-123-esim",
    name: "香港 3HK 国际万能卡 20GB 395天中港澳台 eSIM",
    delivery_type: "manual",
    category_path: "国际 SIM 卡 / 中国香港",
    metadata: { subcategory: "Esim卡" },
  });
  assert.equal(manualHk.scene, "long_term_number");
  assert.equal(manualHk.isAutoDelivery, false);
  assert.equal(manualHk.supportsClaude, false);
  assert.match(manualHk.ipExportLabelZh, /不建议直连 Claude/);
  assert.equal(matchesEsimCountryFilter(manualHk.countryCodes, "HK"), true);

  const auOther = classifyEsimCatalogProduct({
    slug: "sch-182-esim",
    name: "澳大利亚 Vodafone 原生包年 eSIM",
    delivery_type: "manual",
    category_path: "国际 SIM 卡 / 澳大利亚",
    metadata: { subcategory: "Esim卡" },
  });
  assert.equal(matchesEsimCountryFilter(auOther.countryCodes, "OTHER"), true);
});

test("detectChinaRoamingIpHint trusts explicit SG ipExport on JC176 (CN-3) even when title contains HK", () => {
  const hint = detectChinaRoamingIpHint({
    locationCode: "CN-3",
    name: "China (mainland HK Macao) 20GB 30Days",
    description: "",
    ipExport: "SG",
  });
  assert.equal(hint.isChinaRoaming, true);
  assert.equal(hint.ipExitRisk, "low");
  assert.match(hint.ipExitHint, /SG/);

  const hkOnly = detectChinaRoamingIpHint({
    locationCode: "CN",
    name: "China 10GB 30Days",
    description: "",
    ipExport: "HK",
  });
  assert.equal(hkOnly.isChinaRoaming, true);
  assert.equal(hkOnly.ipExitRisk, "high");
});

test("standalone /products/esim nav entry is removed and legacy routes redirect permanently to 国际通讯卡", () => {
  const sidebar = readRel("components/layout/PublicSidebar.tsx");
  assert.doesNotMatch(sidebar, /href:\s*"\/products\/esim"/);
  assert.doesNotMatch(sidebar, /label:\s*"全球流量 eSIM"/);
  assert.match(sidebar, /label:\s*"国际通讯卡"/);

  const mobileMenu = readRel("components/layout/MobileMenu.tsx");
  assert.doesNotMatch(mobileMenu, /href:\s*"\/products\/esim"/);
  assert.doesNotMatch(mobileMenu, /label:\s*"全球流量 eSIM"/);
  assert.match(mobileMenu, /label:\s*"国际通讯卡"/);

  const sitemap = readRel("app/sitemap.ts");
  assert.doesNotMatch(sitemap, /path:\s*"\/products\/esim"/);

  const zhPage = readRel("app/products/esim/page.tsx");
  const enPage = readRel("app/en/products/esim/page.tsx");
  assert.match(zhPage, /permanentRedirect\("\/products\/sim-cards"\)/);
  assert.match(enPage, /permanentRedirect\("\/en\/products\/sim-cards"\)/);

  // Verify all 8 new country flags exist and are wired in storefront-category-visuals.ts
  const visuals = readRel("lib/catalog/storefront-category-visuals.ts");
  for (const code of ["cn", "pk", "tr", "ch", "at", "gr", "sa", "br"]) {
    assert.equal(fs.existsSync(path.join(ROOT, `public/assets/flags/${code}.svg`)), true, `missing flag ${code}.svg`);
    assert.match(visuals, new RegExp(`\\b${code.toUpperCase()}:\\s*"${code}"`));
  }
});

test("manual-delivery travel eSIM never shows auto-instant copy in delivery helpers or detail banner", () => {
  const deliveryHelper = readRel("lib/products/delivery-and-stock.ts");
  assert.match(deliveryHelper, /人工发码 eSIM 二维码/);
  assert.match(deliveryHelper, /人工极速发码/);
  assert.match(deliveryHelper, /mode === "manual"/);

  const detailView = readRel("components/products/details/TravelEsimProductDetails.tsx");
  assert.match(detailView, /isManualDelivery/);
  assert.match(detailView, /人工极速发码 · 无需邮寄/);
  assert.match(detailView, /支付完成后由客服按单核验并人工极速发放/);
  assert.match(detailView, /人工极速发码获取二维码/);
  assert.match(detailView, /下单付款后由客服人工核验并极速发放电子 eSIM 二维码与 LPA 激活串/);
});
