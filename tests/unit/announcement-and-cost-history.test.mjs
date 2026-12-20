import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  applyVersionedCostToMetadata,
  COST_HISTORY_EPOCH_ISO,
  extractMetadataCostCnyAtTime,
  normalizeCostHistory,
} from "../../lib/admin/metadata-cost.mjs";
import { computeFinanceCostSummary } from "../../lib/admin/finance-cost.ts";

const ROOT = process.cwd();
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

test("Versioned product cost preserves historical order costs when cost changes for future orders", () => {
  // 1. Initial unconfigured cost -> first fill ¥26 with default 'auto' resolves to retroactive
  const afterInitial = applyVersionedCostToMetadata({}, 26, {
    effectiveMode: "auto",
    effectiveFrom: "2026-12-20T06:00:00.000Z",
    updatedBy: "admin@example.com",
  });
  assert.equal(afterInitial.cost_price, 26);
  assert.equal(afterInitial.cost_price_cny, 26);
  const hist1 = normalizeCostHistory(afterInitial.cost_history);
  assert.equal(hist1.length, 1);
  assert.equal(hist1[0].effective_from, COST_HISTORY_EPOCH_ISO);
  assert.equal(hist1[0].cost_cny, 26);

  // Order placed before initial backfill immediately gets ¥26
  assert.equal(
    extractMetadataCostCnyAtTime(afterInitial, "2026-12-20T03:21:58.000Z")?.costCny,
    26
  );

  // 2. Price hike from ¥26 -> ¥30 with 'auto' (or 'future_only') freezes historical orders at ¥26
  const afterHike = applyVersionedCostToMetadata(afterInitial, 30, {
    effectiveMode: "auto",
    effectiveFrom: "2026-12-25T10:00:00.000Z",
    updatedBy: "admin@example.com",
  });
  assert.equal(afterHike.cost_price, 30);

  // Earlier order keeps old ¥26; new order gets ¥30
  assert.equal(
    extractMetadataCostCnyAtTime(afterHike, "2026-12-20T03:21:58.000Z")?.costCny,
    26
  );
  assert.equal(
    extractMetadataCostCnyAtTime(afterHike, "2026-12-25T09:59:59.000Z")?.costCny,
    26
  );
  assert.equal(
    extractMetadataCostCnyAtTime(afterHike, "2026-12-25T10:00:00.000Z")?.costCny,
    30
  );
  assert.equal(
    extractMetadataCostCnyAtTime(afterHike, "2026-12-28T12:00:00.000Z")?.costCny,
    30
  );

  // 3. Second adjustment from ¥30 -> ¥24 keeps all three slices distinct
  const afterDrop = applyVersionedCostToMetadata(afterHike, 24, {
    effectiveMode: "future_only",
    effectiveFrom: "2026-12-30T00:00:00.000Z",
  });
  assert.equal(
    extractMetadataCostCnyAtTime(afterDrop, "2026-12-20T03:21:58.000Z")?.costCny,
    26
  );
  assert.equal(
    extractMetadataCostCnyAtTime(afterDrop, "2026-12-26T00:00:00.000Z")?.costCny,
    30
  );
  assert.equal(
    extractMetadataCostCnyAtTime(afterDrop, "2026-12-30T00:00:01.000Z")?.costCny,
    24
  );

  // 4. Finance summary across a date range spanning the cost change sums exact per-order costs
  const summary = computeFinanceCostSummary({
    gmv: 204,
    recharge: 0,
    paidOrders: [
      { id: "ord-1", total_amount: 68, payment_method: "balance", created_at: "2026-12-20T03:21:58.000Z" },
      { id: "ord-2", total_amount: 68, payment_method: "balance", created_at: "2026-12-26T08:00:00.000Z" },
      { id: "ord-3", total_amount: 68, payment_method: "balance", created_at: "2026-12-31T08:00:00.000Z" },
    ],
    orderItems: [
      {
        id: "item-1",
        order_id: "ord-1",
        product_id: "prod-gg",
        sku_id: "sku-gg",
        product_name: "Giffgaff 白卡 · 包邮",
        quantity: 1,
        unit_price: 68,
        line_total: 68,
        created_at: "2026-12-20T03:21:58.000Z",
      },
      {
        id: "item-2",
        order_id: "ord-2",
        product_id: "prod-gg",
        sku_id: "sku-gg",
        product_name: "Giffgaff 白卡 · 包邮",
        quantity: 1,
        unit_price: 68,
        line_total: 68,
        created_at: "2026-12-26T08:00:00.000Z",
      },
      {
        id: "item-3",
        order_id: "ord-3",
        product_id: "prod-gg",
        sku_id: "sku-gg",
        product_name: "Giffgaff 白卡 · 包邮",
        quantity: 1,
        unit_price: 68,
        line_total: 68,
        created_at: "2026-12-31T08:00:00.000Z",
      },
    ],
    products: [{ id: "prod-gg", name: "Giffgaff 白卡 · 包邮", price: 68 }],
    costData: {
      fulfillmentCostByItemId: {},
      skuCostBySkuId: { "sku-gg": { costCny: 24, source: "metadata_cost" } },
      productCostByProductId: { "prod-gg": { costCny: 24, source: "metadata_cost" } },
      skuCostHistoryBySkuId: { "sku-gg": normalizeCostHistory(afterDrop.cost_history) },
      productCostHistoryByProductId: { "prod-gg": normalizeCostHistory(afterDrop.cost_history) },
      orderPaymentMethodById: { "ord-1": "balance", "ord-2": "balance", "ord-3": "balance" },
      orderItems: [],
    },
  });

  // Exact total cost = 26 + 30 + 24 = 80 (NOT 24 * 3 = 72)
  assert.equal(summary.totalCost, 80);
  assert.equal(summary.grossProfit, 124);
  assert.equal(summary.productCostRows[0].totalCost, 80);
  assert.equal(Number(summary.productCostRows[0].cost?.toFixed(2)), 26.67);
});

test("Explicit future_only on previously unconfigured cost does not retroactively charge earlier orders", () => {
  const futureOnlyFromUnconfigured = applyVersionedCostToMetadata({}, 28, {
    effectiveMode: "future_only",
    effectiveFrom: "2026-12-25T00:00:00.000Z",
  });
  assert.equal(
    extractMetadataCostCnyAtTime(futureOnlyFromUnconfigured, "2026-12-20T00:00:00.000Z"),
    null
  );
  assert.equal(
    extractMetadataCostCnyAtTime(futureOnlyFromUnconfigured, "2026-12-25T00:00:00.000Z")?.costCny,
    28
  );

  // Retroactive override corrects typos across all history
  const corrected = applyVersionedCostToMetadata(futureOnlyFromUnconfigured, 25, {
    effectiveMode: "retroactive",
  });
  assert.equal(extractMetadataCostCnyAtTime(corrected, "2026-12-20T00:00:00.000Z")?.costCny, 25);
  assert.equal(extractMetadataCostCnyAtTime(corrected, "2026-12-28T00:00:00.000Z")?.costCny, 25);
});

test("Announcement modal uses Liquid Glass style with Xilu Hub three-site cards and Muse uses 成品 / 代充", () => {
  const modalSrc = read("components/layout/StorefrontAnnouncementModal.tsx");
  assert.match(modalSrc, /HOME_PARTNER_PROMO_SLOTS/);
  assert.match(modalSrc, /announcement-xilu-hub-strip/);
  assert.match(modalSrc, /Xilu Hub · 三站互通/);
  assert.match(modalSrc, /Jianlian × Weave Tok × 奶芙云/);
  assert.match(modalSrc, /announcementGlassSurface/);
  assert.match(modalSrc, /announcementEcoCard/);

  const homeSrc = read("components/home/FlagshipHomeExperience.tsx");
  assert.match(homeSrc, /name:\s*"Muse 成品 \/ 代充"/);
  assert.doesNotMatch(homeSrc, /Muse \/ AI 效率套件/);
});
