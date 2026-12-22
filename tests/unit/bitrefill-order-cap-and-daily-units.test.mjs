import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  BITREFILL_MAX_ORDER_QUANTITY,
  evaluateBitrefillDailyUnitCap,
  getBeijingDayStartIso,
  isBitrefillMetadata,
  parseBitrefillDailyLimitUnits,
} from "../../lib/providers/bitrefill/daily-spend-cap.mjs";
import { formatBitrefillSyncTelegramHtml } from "../../lib/providers/bitrefill/telegram-report-formatter.mjs";

const repoRoot = process.cwd();

test("BITREFILL_MAX_ORDER_QUANTITY is 10 and metadata detector covers all Bitrefill shapes", () => {
  assert.equal(BITREFILL_MAX_ORDER_QUANTITY, 10);
  assert.equal(isBitrefillMetadata({ supplier: "bitrefill" }), true);
  assert.equal(isBitrefillMetadata({ provider_key: "bitrefill" }), true);
  assert.equal(isBitrefillMetadata({ supplier_binding: { supplier: "bitrefill" } }), true);
  assert.equal(isBitrefillMetadata(null, "bitrefill-google-play-co"), true);
  assert.equal(isBitrefillMetadata({ supplier: "muse" }, "muse-invite-boost"), false);
  assert.equal(isBitrefillMetadata(null, "apple-id-us"), false);
});

test("parseBitrefillDailyLimitUnits parses valid integers and rejects invalid values", () => {
  assert.equal(parseBitrefillDailyLimitUnits({}), null);
  assert.equal(parseBitrefillDailyLimitUnits({ BITREFILL_DAILY_PURCHASE_LIMIT_UNITS: "0" }), null);
  assert.equal(parseBitrefillDailyLimitUnits({ BITREFILL_DAILY_PURCHASE_LIMIT_UNITS: "120" }), 120);
  assert.throws(
    () => parseBitrefillDailyLimitUnits({ BITREFILL_DAILY_PURCHASE_LIMIT_UNITS: "12.5" }),
    /BITREFILL_DAILY_UNITS_LIMIT_INVALID/
  );
  assert.throws(
    () => parseBitrefillDailyLimitUnits({ BITREFILL_DAILY_PURCHASE_LIMIT_UNITS: "-5" }),
    /BITREFILL_DAILY_UNITS_LIMIT_INVALID/
  );
});

test("evaluateBitrefillDailyUnitCap enforces daily unit ceiling and tracks remaining units", () => {
  const unrestricted = evaluateBitrefillDailyUnitCap({
    dailyLimitUnits: null,
    purchasedUnitsToday: 18,
    orderUnits: 5,
  });
  assert.equal(unrestricted.allowed, true);
  assert.equal(unrestricted.enforced, false);
  assert.equal(unrestricted.purchasedUnitsToday, 18);
  assert.equal(unrestricted.projectedUnits, 23);
  assert.equal(unrestricted.remainingUnits, null);

  const exactAllowed = evaluateBitrefillDailyUnitCap({
    dailyLimitUnits: 50,
    purchasedUnitsToday: 35,
    orderUnits: 15,
  });
  assert.equal(exactAllowed.allowed, true);
  assert.equal(exactAllowed.enforced, true);
  assert.equal(exactAllowed.remainingUnits, 15);

  const blocked = evaluateBitrefillDailyUnitCap({
    dailyLimitUnits: 50,
    purchasedUnitsToday: 40,
    orderUnits: 15,
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.projectedUnits, 55);
  assert.equal(blocked.remainingUnits, 10);
});

test("Beijing 00:00 daily boundary rolls over cleanly for daily unit count reset", () => {
  const beforeMidnightCst = Date.parse("2026-12-07T15:59:59.000Z"); // 23:59:59 CST
  const atMidnightCst = Date.parse("2026-12-07T16:00:00.000Z"); // 00:00:00 CST next day
  assert.equal(getBeijingDayStartIso(beforeMidnightCst), "2026-12-06T16:00:00.000Z");
  assert.equal(getBeijingDayStartIso(atMidnightCst), "2026-12-07T16:00:00.000Z");
});

test("Telegram daily sync report includes purchased units today and Beijing 00:00 reset", () => {
  const html = formatBitrefillSyncTelegramHtml({
    mode: "apply",
    usdCnyRate: 6.8,
    scannedSkus: 100,
    dailySpendCap: {
      dailyLimitUsd: 500,
      spentTodayUsd: 42.5,
      limitReached: false,
      dailyLimitUnits: 100,
      purchasedUnitsToday: 9,
      unitLimitReached: false,
    },
    checkedAt: "2026-12-07T16:02:00.000Z",
  });
  assert.match(html, /\$42\.50 \/ \$500\.00/);
  assert.match(html, /9 \/ 100 张/);
  assert.match(html, /北京时间 00:00 重置/);
});

test("checkout hook, purchase panel, bulk support dialog, catalog detail API, and orders API enforce 10-card Bitrefill cap", () => {
  const checkoutHook = fs.readFileSync(path.join(repoRoot, "hooks/checkout/useCheckoutState.ts"), "utf8");
  assert.match(checkoutHook, /BITREFILL_MAX_ORDER_QUANTITY/);
  assert.match(checkoutHook, /isBitrefillOrder/);
  assert.match(checkoutHook, /setBitrefillBulkDialogOpen\(true\)/);

  const panel = fs.readFileSync(path.join(repoRoot, "components/checkout/CheckoutPurchasePanel.tsx"), "utf8");
  assert.match(panel, /单笔限购 10 张/);

  const dialogs = fs.readFileSync(path.join(repoRoot, "components/checkout/CheckoutDialogs.tsx"), "utf8");
  assert.match(dialogs, /giftcard-bulk-order-dialog/);
  assert.doesNotMatch(dialogs, /bitrefill-bulk-order-dialog/);
  assert.match(dialogs, /单笔超过 10 张需人工处理/);
  assert.match(dialogs, /openPublicSupport\(\)/);

  const ordersRoute = fs.readFileSync(path.join(repoRoot, "app/api/orders/route.ts"), "utf8");
  assert.match(ordersRoute, /BITREFILL_QUANTITY_EXCEEDED/);

  const detailRoute = fs.readFileSync(path.join(repoRoot, "app/api/catalog/products/[identifier]/route.ts"), "utf8");
  assert.match(detailRoute, /max_order_quantity/);
});
