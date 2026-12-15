import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  BITREFILL_DAILY_SPEND_COUNTED_STATUSES,
  evaluateBitrefillDailySpendCap,
  getBeijingDayStartIso,
  parseBitrefillDailyLimitUsd,
} from "../../lib/providers/bitrefill/daily-spend-cap.mjs";
import {
  formatBitrefillSingleAnomalyTelegramHtml,
  formatBitrefillSyncTelegramHtml,
} from "../../lib/providers/bitrefill/telegram-report-formatter.mjs";

const repoRoot = process.cwd();

test("getBeijingDayStartIso returns UTC+8 midnight boundary in UTC ISO format", () => {
  // 2026-12-06 00:30:00+08:00 === 2026-12-05T16:30:00.000Z -> Beijing day start is 2026-12-05T16:00:00.000Z
  assert.equal(getBeijingDayStartIso(Date.parse("2026-12-05T16:30:00.000Z")), "2026-12-05T16:00:00.000Z");
  // 2026-12-05 23:59:59+08:00 === 2026-12-05T15:59:59.000Z -> Beijing day start is 2026-12-04T16:00:00.000Z
  assert.equal(getBeijingDayStartIso(Date.parse("2026-12-05T15:59:59.000Z")), "2026-12-04T16:00:00.000Z");
});

test("parseBitrefillDailyLimitUsd disables when unset/0 and rejects invalid values", () => {
  assert.equal(parseBitrefillDailyLimitUsd({}), null);
  assert.equal(parseBitrefillDailyLimitUsd({ BITREFILL_DAILY_PURCHASE_LIMIT_USD: "" }), null);
  assert.equal(parseBitrefillDailyLimitUsd({ BITREFILL_DAILY_PURCHASE_LIMIT_USD: "0" }), null);
  assert.equal(parseBitrefillDailyLimitUsd({ BITREFILL_DAILY_PURCHASE_LIMIT_USD: "500" }), 500);
  assert.equal(parseBitrefillDailyLimitUsd({ BITREFILL_DAILY_PURCHASE_LIMIT_USD: "123.456" }), 123.46);
  assert.throws(() => parseBitrefillDailyLimitUsd({ BITREFILL_DAILY_PURCHASE_LIMIT_USD: "-10" }), /BITREFILL_DAILY_LIMIT_INVALID/);
  assert.throws(() => parseBitrefillDailyLimitUsd({ BITREFILL_DAILY_PURCHASE_LIMIT_USD: "abc" }), /BITREFILL_DAILY_LIMIT_INVALID/);
});

test("evaluateBitrefillDailySpendCap enforces exact cent boundary and fail-closed on invalid input", () => {
  assert.equal(
    evaluateBitrefillDailySpendCap({ dailyLimitUsd: null, spentTodayUsd: 999, orderUsdCost: 100 }).allowed,
    true
  );

  const exactHit = evaluateBitrefillDailySpendCap({
    dailyLimitUsd: 500,
    spentTodayUsd: 490.03,
    orderUsdCost: 9.97,
  });
  assert.equal(exactHit.allowed, true);
  assert.equal(exactHit.projectedUsd, 500);
  assert.equal(exactHit.remainingUsd, 9.97);

  const exceeded = evaluateBitrefillDailySpendCap({
    dailyLimitUsd: 500,
    spentTodayUsd: 490.04,
    orderUsdCost: 9.97,
  });
  assert.equal(exceeded.allowed, false);
  assert.equal(exceeded.projectedUsd, 500.01);
  assert.equal(exceeded.remainingUsd, 9.96);

  assert.equal(
    evaluateBitrefillDailySpendCap({ dailyLimitUsd: 500, spentTodayUsd: Number.NaN, orderUsdCost: 10 }).allowed,
    false
  );
  assert.ok(BITREFILL_DAILY_SPEND_COUNTED_STATUSES.includes("SUBMITTING"));
  assert.ok(BITREFILL_DAILY_SPEND_COUNTED_STATUSES.includes("SUCCEEDED"));
});

test("gift card and SIM topup detail cards render full denomination text without autoScroll marquee clipping", () => {
  const giftCardSource = fs.readFileSync(
    path.join(repoRoot, "components/products/details/BrandGiftCardProductDetails.tsx"),
    "utf8"
  );
  const simTopupSource = fs.readFileSync(
    path.join(repoRoot, "components/products/details/SimTopupServiceProductDetails.tsx"),
    "utf8"
  );
  assert.doesNotMatch(giftCardSource, /HoverMarqueeText/);
  assert.doesNotMatch(simTopupSource, /HoverMarqueeText/);
  assert.match(giftCardSource, /break-words text-xs font-bold leading-snug text-white/);
  assert.match(simTopupSource, /break-words text-xs font-bold leading-snug text-white/);
});

test("Bitrefill cost-sync-service integrates stock sync (sold_out/restock) and dailySpendCap telemetry", () => {
  const costSyncSource = fs.readFileSync(
    path.join(repoRoot, "lib/providers/bitrefill/cost-sync-service.ts"),
    "utf8"
  );
  assert.match(costSyncSource, /\.in\("status",\s*\["active",\s*"sold_out"\]\)/);
  assert.match(costSyncSource, /OUT_OF_STOCK/);
  assert.match(costSyncSource, /PACKAGE_UNAVAILABLE/);
  assert.match(costSyncSource, /status:\s*"sold_out"/);
  assert.match(costSyncSource, /stockNeedsRestock/);
  assert.match(costSyncSource, /dailySpendCap/);
  assert.match(costSyncSource, /Asia\/Shanghai \(UTC\+8 00:00\)/);
  assert.match(costSyncSource, /const markupPercent = clampNumber\(options\.markupPercent,\s*13\.5,\s*0,\s*100\)/);
  assert.match(costSyncSource, /const simMarkupPercent = clampNumber\(options\.simMarkupPercent,\s*13\.5,\s*0,\s*100\)/);

  const roundSource = fs.readFileSync(
    path.join(repoRoot, "scripts/ops/supplier-stock-round.ts"),
    "utf8"
  );
  assert.match(roundSource, /markupPercent:\s*13\.5,\s*simMarkupPercent:\s*13\.5/);
});

test("Bitrefill Telegram HTML report formatter renders structured card with product names, top drift, stock changes, and grouped Chinese anomalies", () => {
  const html = formatBitrefillSyncTelegramHtml({
    mode: "apply",
    usdCnyRate: 6.6573,
    markupPercent: 13,
    simMarkupPercent: 12,
    maxPriceDriftPercent: 15,
    scannedSkus: 1607,
    priceAdjustments: [
      { productName: "Steam 充值卡（波兰区）", skuTitle: "20 PLN", previousRetailCny: 40.43, nextRetailCny: 38.44, liveUsdCost: 5.11, driftPercent: -4.9 },
      { productName: "Apple 礼品卡（新西兰区）", skuTitle: "100 NZD", previousRetailCny: 410.69, nextRetailCny: 404.64, liveUsdCost: 53.79, driftPercent: -1.5 },
    ],
    stockAdjustments: [
      { productName: "Google Play 礼品卡（哥伦比亚区）", skuTitle: "10000 COP", previousStatus: "active", nextStatus: "sold_out", previousStock: 69, nextStock: 0, reason: "上游已下架" },
    ],
    anomalies: [
      { kind: "OUT_OF_STOCK", productName: "Google Play 礼品卡（哥伦比亚区）", skuTitle: "10000 COP", currentMaxUnitCostUsd: 3.12, liveUsdCost: null, currentRetailCny: 22.35 },
      { kind: "UPSTREAM_FETCH_FAILED", productName: "Xbox 礼品卡（英国区）", skuTitle: "10 GBP", currentMaxUnitCostUsd: 13.5, liveUsdCost: null, currentRetailCny: 97.62 },
    ],
    dailySpendCap: { dailyLimitUsd: null, spentTodayUsd: 24.5, remainingUsd: null, limitReached: false },
    checkedAt: "2026-12-06T05:00:00.000Z",
  });

  assert.ok(html.length <= 3900);
  assert.match(html, /<blockquote>/);
  assert.match(html, /Steam 充值卡（波兰区）/);
  assert.match(html, /Google Play 礼品卡（哥伦比亚区）/);
  assert.match(html, /已标售罄 \(0\)/);
  assert.match(html, /上游缺货\/下架/);
  assert.match(html, /上游临时超时/);
  assert.ok(html.indexOf("20 PLN") < html.indexOf("100 NZD"), "top drift should appear first");

  const single = formatBitrefillSingleAnomalyTelegramHtml({
    reason: "自动采购触发单件成本上限拦截",
    usdCnyRate: 6.66,
    orderId: "JL202612060001",
    anomalies: [{ kind: "COST_CAP_EXCEEDED", productName: "Google Play（哥伦比亚区）", skuTitle: "30000 COP", currentMaxUnitCostUsd: 9.0, liveUsdCost: 9.45, currentRetailCny: 67.04 }],
  });
  assert.match(single, /成本超风控上限/);
  assert.match(single, /JL202612060001/);
});
