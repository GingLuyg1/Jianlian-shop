import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  buildAiExcludedCategoryIdSet,
  computeAgentOrderPricing,
  computeAgentUnitPrice,
  formatDiscountRateLabel,
  normalizeAgentPricingConfig,
  resolveCategorySlugChain,
  resolveEffectiveDiscountRate,
  validateAgentPricingInput,
} from "../lib/v1/agent-pricing.mjs";
import {
  hasUpstreamSlugPrefix,
  sanitizeB2bDeliveryContent,
  sanitizeB2bImageUrl,
  sanitizeB2bSkuCode,
  sanitizeB2bSlug,
  sanitizeB2bText,
} from "../lib/v1/b2b-catalog-sanitizer.mjs";

const ROOT = process.cwd();

test("agent-pricing: applies site-wide and per-category discount priority correctly", () => {
  const config = normalizeAgentPricingConfig({
    discountRate: 0.92,
    categoryDiscounts: {
      "digital-accounts": 0.9,
      telegram: 0.85,
    },
  });

  // Child category overrides parent category and site-wide rate
  assert.equal(resolveEffectiveDiscountRate(config, ["telegram", "digital-accounts"]), 0.85);
  // Parent category overrides site-wide rate when child has no override
  assert.equal(resolveEffectiveDiscountRate(config, ["apple-id", "digital-accounts"]), 0.9);
  // Falls back to site-wide rate
  assert.equal(resolveEffectiveDiscountRate(config, ["sim-hk", "sim-cards"]), 0.92);
});

test("agent-pricing: enforces mandatory 10% cost-floor protection and fail-closed on missing cost", () => {
  const cfg85 = { discountRate: 0.85, categoryDiscounts: {} };
  const cfg70 = { discountRate: 0.7, categoryDiscounts: {} };

  // High-margin TG API (retail 3.18, cost 1.59, floor 1.75): 85% = 2.70 > 1.75 -> applies full discount
  const tg = computeAgentUnitPrice({
    retailPrice: 3.18,
    unitCostCny: 1.59,
    pricingConfig: cfg85,
  });
  assert.equal(tg.finalPrice, 2.7);
  assert.equal(tg.discountAmount, 0.48);
  assert.equal(tg.floorApplied, false);
  assert.equal(tg.costMissing, false);

  // Thin-margin Apple ID (retail 6.80, cost 4.75, floor ceil(4.75*1.10)=5.23): 70% = 4.76 < 5.23 -> clamped to 5.23
  const appleThin = computeAgentUnitPrice({
    retailPrice: 6.8,
    unitCostCny: 4.75,
    pricingConfig: cfg70,
  });
  assert.equal(appleThin.finalPrice, 5.23);
  assert.equal(appleThin.discountAmount, 1.57);
  assert.equal(appleThin.floorApplied, true);

  // Already below 10% markup (retail 5.00, cost 4.80 -> floor 5.28 > retail): never exceeds retail price
  const ultraThin = computeAgentUnitPrice({
    retailPrice: 5.0,
    unitCostCny: 4.8,
    pricingConfig: cfg85,
  });
  assert.equal(ultraThin.finalPrice, 5.0);
  assert.equal(ultraThin.discountAmount, 0);
  assert.equal(ultraThin.floorApplied, true);

  // Missing cost -> fail-closed: keep retail price
  const noCost = computeAgentUnitPrice({
    retailPrice: 12.9,
    unitCostCny: null,
    pricingConfig: cfg85,
  });
  assert.equal(noCost.finalPrice, 12.9);
  assert.equal(noCost.discountAmount, 0);
  assert.equal(noCost.costMissing, true);
});

test("agent-pricing: computes order subtotal, discountAmount, and totalAmount accurately", () => {
  const order = computeAgentOrderPricing({
    retailUnitPrice: 9.8,
    quantity: 3,
    unitCostCny: 4.75,
    pricingConfig: { discountRate: 0.9, categoryDiscounts: {} },
  });
  // 9.80 * 0.90 = 8.82; floor = 5.23 -> finalUnit = 8.82
  assert.equal(order.finalPrice, 8.82);
  assert.equal(order.subtotal, 29.4);
  assert.equal(order.totalAmount, 26.46);
  assert.equal(order.discountAmount, 2.94);
  assert.equal(Number((order.subtotal - order.discountAmount).toFixed(2)), order.totalAmount);
  assert.equal(formatDiscountRateLabel(0.92), "9.2折");
  assert.equal(formatDiscountRateLabel(1), "原价");
});

test("agent-pricing: admin validator rejects out-of-range rates and AI category overrides", () => {
  assert.equal(validateAgentPricingInput({ discountRate: 0.69 }).ok, false);
  assert.equal(validateAgentPricingInput({ discountRate: 1.05 }).ok, false);
  assert.equal(validateAgentPricingInput({ discountRate: "abc" }).ok, false);
  assert.equal(
    validateAgentPricingInput({ discountRate: 0.95, categoryDiscounts: { "ai-membership": 0.9 } }).ok,
    false
  );
  assert.equal(
    validateAgentPricingInput({ discountRate: 0.95, categoryDiscounts: { "bad slug!": 0.9 } }).ok,
    false
  );
  const valid = validateAgentPricingInput({
    discountRate: 0.92,
    categoryDiscounts: { "apple-id": 0.95, telegram: 0.88 },
  });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.config, {
    discountRate: 0.92,
    categoryDiscounts: { "apple-id": 0.95, telegram: 0.88 },
  });
});

test("agent-pricing: recursively excludes AI root category and all descendants", () => {
  const categories = [
    { id: "cat-ai", slug: "ai-membership", parent_id: null },
    { id: "cat-claude", slug: "claude", parent_id: "cat-ai" },
    { id: "cat-claude-pro", slug: "claude-pro", parent_id: "cat-claude" },
    { id: "cat-social", slug: "digital-accounts", parent_id: null },
    { id: "cat-tg", slug: "telegram", parent_id: "cat-social" },
    { id: "cat-sim", slug: "sim-cards", parent_id: null },
    { id: "cat-sim-hk", slug: "sim-hk", parent_id: "cat-sim" },
  ];
  const excluded = buildAiExcludedCategoryIdSet(categories);
  assert.equal(excluded.has("cat-ai"), true);
  assert.equal(excluded.has("cat-claude"), true);
  assert.equal(excluded.has("cat-claude-pro"), true);
  assert.equal(excluded.has("cat-social"), false);
  assert.equal(excluded.has("cat-tg"), false);
  assert.equal(excluded.has("cat-sim-hk"), false);

  const byId = new Map(
    categories.map((c) => [c.id, { slug: c.slug, parentId: c.parent_id }])
  );
  assert.deepEqual(resolveCategorySlugChain("cat-tg", byId), ["telegram", "digital-accounts"]);
});

test("b2b-catalog-sanitizer: strips TigerAcc, Redtea, Didi, itestfight, and 5ee.ee upstream leaks", () => {
  assert.equal(sanitizeB2bText("老虎网直供 https://tigeracc.com/item/123 稳定号")?.includes("tigeracc"), false);
  assert.equal(sanitizeB2bText("老虎网直供 泰格账号 5ee.ee")?.includes("老虎网"), false);
  assert.equal(sanitizeB2bText("老虎网直供 泰格账号 5ee.ee")?.includes("泰格"), false);
  assert.equal(sanitizeB2bText("老虎网直供 泰格账号 5ee.ee")?.includes("5ee.ee"), false);
  assert.equal(
    sanitizeB2bText("使用教程 https://docs.itestfight.com/apple-id/help 即可登录")?.includes("itestfight"),
    false
  );
  assert.equal(sanitizeB2bText("红茶eSIM esimaccess.com redteamobile.com"), null);
  const redteaMixed = sanitizeB2bText("红茶eSIM esimaccess.com 国际流量卡") ?? "";
  assert.equal(redteaMixed.toLowerCase().includes("esimaccess"), false);
  assert.equal(redteaMixed.includes("红茶"), false);
  assert.equal(redteaMixed.includes("国际流量卡"), true);
  assert.equal(
    sanitizeB2bDeliveryContent("教程链接：https://docs.itestfight.com/apple-id\n账号：test@example.com"),
    "账号：test@example.com"
  );

  // SKU code & slug upstream prefix scrubbing
  assert.equal(sanitizeB2bSkuCode("DIDI-428"), "JL-428");
  assert.equal(sanitizeB2bSkuCode("KJ-1001"), "JL-1001");
  assert.equal(sanitizeB2bSkuCode("TIGER-888"), "JL-888");
  assert.equal(sanitizeB2bSkuCode("TGR-999"), "JL-999");
  assert.equal(sanitizeB2bSlug("didi-apple-us"), "apple-us");
  assert.equal(sanitizeB2bSlug("tigeracc-ins-old"), "ins-old");
  assert.equal(hasUpstreamSlugPrefix("didi-428"), true);
  assert.equal(hasUpstreamSlugPrefix("tigeracc-123"), true);

  // Upstream image host fallback
  const img = sanitizeB2bImageUrl("https://cdn.tigeracc.com/pic.png", "https://www.jianlian.shop", {
    name: "Instagram 账号",
    categoryPath: "Instagram",
  });
  assert.equal(img?.includes("tigeracc"), false);
  assert.equal(img?.startsWith("https://www.jianlian.shop/"), true);
});

test("source-contract: distribution catalog opens tigeracc, removes 500 cap, excludes AI, and fixes shipping inventoryState", () => {
  const catalogSrc = fs.readFileSync(
    path.join(ROOT, "lib/shared-protocol/acg-faka-catalog.ts"),
    "utf8"
  );
  assert.match(catalogSrc, /ALLOWED_AUTO_SUPPLIERS\s*=\s*new Set\(\[[^\]]*"tigeracc"/);
  assert.match(catalogSrc, /MAX_CATALOG_PRODUCTS\s*=\s*10_000/);
  assert.match(catalogSrc, /buildAiExcludedCategoryIdSet/);
  assert.match(catalogSrc, /applyAgentPricingToProduct/);

  const invStateSrc = fs.readFileSync(
    path.join(ROOT, "app/shared/commodity/inventoryState/route.ts"),
    "utf8"
  );
  assert.match(invStateSrc, /selected\.normalizedDeliveryType\s*!==\s*"automatic"/);

  const tradeSrc = fs.readFileSync(
    path.join(ROOT, "lib/shared-protocol/acg-faka-trade.ts"),
    "utf8"
  );
  assert.match(tradeSrc, /subtotal:\s*subtotalAmount/);
  assert.match(tradeSrc, /discount_amount:\s*discountAmount/);
  assert.match(tradeSrc, /total_amount:\s*totalAmount/);
  assert.match(tradeSrc, /autoRefundOrderToBalance[\s\S]*amount:\s*totalAmount/);
});
