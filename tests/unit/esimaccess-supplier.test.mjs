import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  buildEsimaccessAuthHeaders,
  buildEsimaccessRequestId,
  buildEsimaccessSignatureString,
  calculateSuggestedCnyPrice,
  compareBitrefillAndEsimaccessCatalog,
  computeEsimaccessSignature,
  detectChinaRoamingIpHint,
  esimaccessRawAmountToUsdString,
  evaluateEsimaccessDailySpendCap,
  evaluateEsimaccessProfitGuard,
  extractEsimaccessWhiteLabelDelivery,
  formatEsimaccessDeliveryBlocks,
  getBeijingDayStartIso,
  isEsimaccessProfileCancelable,
  isValidEsimaccessPackageCode,
  normalizeEsimaccessPackage,
  parseEsimaccessDailyLimitUsd,
  parseEsimaccessFxRate,
  parseEsimaccessMaxOrderQuantity,
  usdToEsimaccessRawAmount,
  verifyEsimaccessWebhookSignature,
} from "../../lib/providers/esimaccess/protocol.mjs";
import {
  canSupplierAutoPurchase,
  discoverSupplierProvider,
  resolveSupplierHandlers,
} from "../../lib/providers/core/supplier-router-core.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

test("HMAC-SHA256 signature follows exact timestamp+requestId+accessCode+rawBody order", async () => {
  const input = {
    timestamp: "1735392000000",
    requestId: "req-abc-123",
    accessCode: "acc_test_001",
    secretKey: "sec_test_xyz",
    rawBody: '{"packageCode":"CN_20_30"}',
  };
  assert.equal(
    buildEsimaccessSignatureString(input),
    '1735392000000req-abc-123acc_test_001{"packageCode":"CN_20_30"}',
  );
  const sig = computeEsimaccessSignature(input);
  assert.match(sig, /^[a-f0-9]{64}$/);
  assert.equal(sig, computeEsimaccessSignature(input));

  const headers = buildEsimaccessAuthHeaders(input);
  assert.equal(headers["RT-AccessCode"], input.accessCode);
  assert.equal(headers["RT-AuthType"], "KEY_PAIR");
  assert.equal(headers["RT-Timestamp"], input.timestamp);
  assert.equal(headers["RT-RequestID"], input.requestId);
  assert.equal(headers["RT-Signature"], sig);

  assert.equal(
    verifyEsimaccessWebhookSignature({
      providedSignature: sig,
      ...input,
    }),
    true,
  );
  assert.equal(
    verifyEsimaccessWebhookSignature({
      providedSignature: "0".repeat(64),
      ...input,
    }),
    false,
  );
  // Must NOT fall back to body-only HMAC when KEY_PAIR headers are present
  const bodyOnlySig = (await import("node:crypto"))
    .createHmac("sha256", input.secretKey)
    .update(input.rawBody, "utf8")
    .digest("hex");
  assert.equal(
    verifyEsimaccessWebhookSignature({
      providedSignature: bodyOnlySig,
      timestamp: "9999999999999",
      requestId: input.requestId,
      accessCode: input.accessCode,
      secretKey: input.secretKey,
      rawBody: input.rawBody,
    }),
    false,
  );
});

test("raw 1/10000 USD amounts convert accurately and +30% markup rounds up to cents", () => {
  assert.equal(esimaccessRawAmountToUsdString(15000), "1.5000");
  assert.equal(esimaccessRawAmountToUsdString("1005000"), "100.5000");
  assert.equal(esimaccessRawAmountToUsdString(0), "0.0000");
  assert.equal(esimaccessRawAmountToUsdString(253700), "25.3700");
  assert.equal(esimaccessRawAmountToUsdString(""), null);
  assert.equal(esimaccessRawAmountToUsdString("   "), null);
  assert.equal(esimaccessRawAmountToUsdString(null), null);
  assert.equal(esimaccessRawAmountToUsdString(undefined), null);
  assert.equal(usdToEsimaccessRawAmount(12.3456), 123456);
  assert.equal(usdToEsimaccessRawAmount(""), null);
  assert.equal(usdToEsimaccessRawAmount(null), null);

  const reqA = buildEsimaccessRequestId("11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222");
  const reqB = buildEsimaccessRequestId("11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222223");
  assert.notEqual(reqA, reqB);
  assert.ok(reqA.length <= 64);

  const calc = calculateSuggestedCnyPrice({ costUsd: 10, fxRate: 7.25, markupMultiplier: 1.3 });
  assert.ok(calc);
  assert.equal(calc.costCny, "72.50");
  assert.equal(calc.suggestedRetailCny, "94.25");

  assert.equal(calculateSuggestedCnyPrice({ costUsd: 0, fxRate: 7.25 }), null);
  assert.equal(calculateSuggestedCnyPrice({ costUsd: 10, fxRate: 7.25, markupMultiplier: 0.9 }), null);
});

test("env guard parsers enforce safe defaults", () => {
  assert.equal(parseEsimaccessFxRate({}), 7.25);
  assert.equal(parseEsimaccessMaxOrderQuantity({}), 5);
  assert.equal(parseEsimaccessMaxOrderQuantity({ ESIMACCESS_MAX_ORDER_QUANTITY: "999" }), 5);
  assert.equal(parseEsimaccessMaxOrderQuantity({ ESIMACCESS_MAX_ORDER_QUANTITY: "3" }), 3);
  assert.equal(parseEsimaccessDailyLimitUsd({}), 100);
  assert.equal(parseEsimaccessDailyLimitUsd({ ESIMACCESS_DAILY_PURCHASE_LIMIT_USD: "-5" }), 100);
  assert.equal(isValidEsimaccessPackageCode("CN_20GB_30D"), true);
  assert.equal(isValidEsimaccessPackageCode("../evil"), false);
});

test("white-label LPA extraction strips qrCodeUrl and rejects tainted/missing LPA", () => {
  const clean = extractEsimaccessWhiteLabelDelivery({
    ac: "LPA:1$rsp.truphone.com$MATCHING-ID-12345",
    iccid: "89852240810733629810",
    expiredTime: "2027-06-30T23:59:59Z",
    qrCodeUrl: "https://p.qrsim.net/secret.png",
  });
  assert.equal(clean.ok, true);
  assert.equal(clean.lpa, "LPA:1$rsp.truphone.com$MATCHING-ID-12345");
  assert.ok(!clean.block.includes("qrsim"));
  assert.ok(!clean.block.includes("http"));
  assert.ok(clean.block.includes("ICCID: 89852240810733629810"));
  assert.ok(clean.block.includes("2027-06-30"));

  const tainted = extractEsimaccessWhiteLabelDelivery({
    ac: "LPA:1$smdp.esimaccess.com$CODE123",
  });
  assert.equal(tainted.ok, false);
  assert.equal(tainted.errorCode, "ESIM_SMDP_REJECTED");

  const missing = extractEsimaccessWhiteLabelDelivery({
    qrCodeUrl: "https://p.qrsim.net/only-url.png",
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.errorCode, "ESIM_LPA_MISSING");

  const pending = formatEsimaccessDeliveryBlocks([], 1);
  assert.equal(pending.ok, false);
  assert.equal(pending.status, "pending");

  const incomplete = formatEsimaccessDeliveryBlocks([{ ac: "LPA:1$rsp.truphone.com$ABC" }], 2);
  assert.equal(incomplete.ok, false);
  assert.equal(incomplete.status, "pending");
});

test("China roaming IP exit hint flags HK risk vs non-HK/SG AI-friendly plans", () => {
  const sgHint = detectChinaRoamingIpHint({
    locationCode: "CN",
    name: "China 20GB 30Days (Singapore IP, ChatGPT/Claude)",
    description: "",
  });
  assert.equal(sgHint.isChinaRoaming, true);
  assert.equal(sgHint.ipExitRisk, "low");

  const hkHint = detectChinaRoamingIpHint({
    locationCode: "CN",
    name: "China Mainland 50GB",
    description: "Exit node: Hong Kong",
  });
  assert.equal(hkHint.ipExitRisk, "high");

  const localHint = detectChinaRoamingIpHint({
    locationCode: "GB",
    name: "UK 20GB",
    description: "",
  });
  assert.equal(localHint.isChinaRoaming, false);
  assert.equal(localHint.ipExitRisk, "none");
});

test("profit guard and daily spend cap fail closed on losses or cap breaches", () => {
  assert.equal(
    evaluateEsimaccessProfitGuard({
      effectivePaidUnitCny: 100,
      liveCostUsd: 10,
      fxRate: 7.25,
      maxUnitCostUsd: 12,
    }).allowed,
    true,
  );
  assert.equal(
    evaluateEsimaccessProfitGuard({
      effectivePaidUnitCny: 70,
      liveCostUsd: 10,
      fxRate: 7.25,
      maxUnitCostUsd: 12,
    }).code,
    "ESIMACCESS_BELOW_COST_BLOCKED",
  );
  assert.equal(
    evaluateEsimaccessProfitGuard({
      effectivePaidUnitCny: 200,
      liveCostUsd: 13,
      fxRate: 7.25,
      maxUnitCostUsd: 12,
    }).code,
    "ESIMACCESS_UNIT_COST_EXCEEDED",
  );

  assert.equal(
    evaluateEsimaccessDailySpendCap({
      spentUsdToday: 80,
      proposedCostUsd: 15,
      dailyLimitUsd: 100,
    }).allowed,
    true,
  );
  assert.equal(
    evaluateEsimaccessDailySpendCap({
      spentUsdToday: 90,
      proposedCostUsd: 15,
      dailyLimitUsd: 100,
    }).code,
    "ESIMACCESS_DAILY_LIMIT_EXCEEDED",
  );
  assert.equal(
    evaluateEsimaccessDailySpendCap({
      spentUsdToday: 95,
      proposedCostUsd: 5.0001,
      dailyLimitUsd: 100,
    }).code,
    "ESIMACCESS_DAILY_LIMIT_EXCEEDED",
  );

  const dayStart = getBeijingDayStartIso(Date.parse("2026-12-28T01:00:00Z"));
  assert.equal(dayStart, "2026-12-27T16:00:00.000Z");
});

test("cancelability guard allows only uninstalled zero-usage profiles", () => {
  assert.equal(
    isEsimaccessProfileCancelable({ esimStatus: "GOT_RESOURCE", smdpStatus: "RELEASED", orderUsage: 0 }).cancelable,
    true,
  );
  assert.equal(
    isEsimaccessProfileCancelable({ esimStatus: "IN_USE", smdpStatus: "ENABLED", orderUsage: 0 }).cancelable,
    false,
  );
  assert.equal(
    isEsimaccessProfileCancelable({ esimStatus: "GOT_RESOURCE", smdpStatus: "RELEASED", orderUsage: 1024 }).cancelable,
    false,
  );
  assert.equal(
    isEsimaccessProfileCancelable({ esimStatus: "CANCEL", smdpStatus: "RELEASED", orderUsage: 0 }).cancelable,
    false,
  );
  assert.equal(
    isEsimaccessProfileCancelable({ esimStatus: "GOT_RESOURCE", smdpStatus: "RELEASED", orderUsage: Number.NaN }).cancelable,
    false,
  );
  assert.equal(
    isEsimaccessProfileCancelable({ esimStatus: "GOT_RESOURCE", smdpStatus: "RELEASED", orderUsage: "abc" }).cancelable,
    false,
  );
});

test("Bitrefill vs eSIM Access comparison matches country and volume", () => {
  const pkg = normalizeEsimaccessPackage(
    {
      packageCode: "CN_20_30",
      name: "China 20GB 30Days SG IP",
      price: 149900,
      volume: 20 * 1024 * 1024 * 1024,
      duration: 30,
      durationUnit: "DAY",
      locationCode: "CN",
      location: "China",
    },
    { fxRate: 7.25 },
  );
  const rows = compareBitrefillAndEsimaccessCatalog(
    [
      {
        productId: "p1",
        slug: "bitrefill-esim-china",
        productName: "China eSIM",
        skuTitle: "20GB 30 Days",
        costUsd: 25.37,
        retailCny: 239,
      },
    ],
    [pkg],
    { fxRate: 7.25 },
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].recommendation, "SWITCH_TO_ESIMACCESS");
  assert.equal(rows[0].esimaccessMatch?.packageCode, "CN_20_30");
  assert.equal(rows[0].savingUsd, 10.38);
});

test("supplier router registers esimaccess and migration SQL enforces safety checks", () => {
  const provider = discoverSupplierProvider("esimaccess");
  assert.equal(provider.supplier, "esimaccess");
  assert.equal(provider.capabilities.webhook, true);
  assert.equal(provider.capabilities.reconciliation, true);
  assert.equal(canSupplierAutoPurchase("esimaccess"), true);
  const handlers = resolveSupplierHandlers(["esimaccess"], { esimaccess: () => ({}) });
  assert.equal(handlers.length, 1);

  const sql = readFileSync(
    path.join(REPO_ROOT, "supabase/migrations/20261228210000_esimaccess_order_binding_freeze.sql"),
    "utf8",
  );
  assert.match(sql, /set local lock_timeout = '5s'/);
  assert.match(sql, /set local statement_timeout = '60s'/);
  assert.match(sql, /ESIMACCESS_CREATE_ORDER_SECURITY_DRIFT/);
  assert.match(sql, /ESIMACCESS_RELEASE_INVENTORY_SECURITY_DRIFT/);
  assert.match(sql, /ESIMACCESS_RELEASE_INVENTORY_ANCHOR_MISSING/);
  assert.match(sql, /public\.release_order_inventory\(uuid,text\)/);
  assert.match(sql, /proconfig/);
});
