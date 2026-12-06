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
  assert.match(costSyncSource, /status:\s*"sold_out"/);
  assert.match(costSyncSource, /stockNeedsRestock/);
  assert.match(costSyncSource, /dailySpendCap/);
  assert.match(costSyncSource, /Asia\/Shanghai \(UTC\+8 00:00\)/);
});
