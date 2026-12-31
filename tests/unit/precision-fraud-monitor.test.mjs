import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  extractBuyerFingerprint,
  evaluateBuyerOpenIdAnomaly,
  evaluateSameIpRegistrationBurst,
  shouldAlertWatchedAccountFiatActivity,
} from "../../lib/risk/precision-fraud-monitor.mjs";

const ROOT = process.cwd();

test("extractBuyerFingerprint hashes and masks without exposing raw OpenID", () => {
  const rawOpenId = "oGX41vnAiBRKcBeL_u08mqJfRF4Y";
  const fromForm = extractBuyerFingerprint(`pid=1041&buyer=${rawOpenId}&money=260.27`);
  assert.ok(fromForm);
  assert.equal(fromForm.buyerMask, "...fRF4Y".replace("fRF4Y", "JfRF4Y"));
  assert.ok(!fromForm.buyerMask.includes(rawOpenId));
  assert.match(fromForm.buyerHash, /^[0-9a-f]{64}$/);

  const fromObj = extractBuyerFingerprint({ nested: { payer_openid: rawOpenId } });
  assert.deepEqual(fromObj, fromForm);

  const fromParams = extractBuyerFingerprint(new URLSearchParams({ buyer_id: rawOpenId }));
  assert.deepEqual(fromParams, fromForm);

  const shortBuyer = extractBuyerFingerprint({ openid: "abc1" });
  assert.ok(shortBuyer);
  assert.equal(shortBuyer.buyerMask, "**c1");

  assert.equal(extractBuyerFingerprint({ money: "100.00" }), null);
  assert.equal(extractBuyerFingerprint(""), null);
  assert.equal(extractBuyerFingerprint(null), null);
});

test("evaluateBuyerOpenIdAnomaly enforces >= ¥100 threshold for multi-buyer proxy-pay alert", () => {
  const fp1 = extractBuyerFingerprint({ buyer: "oGX41vnAiBRKcBeL_u08mqJhDlQkg" });
  const fp2 = extractBuyerFingerprint({ buyer: "oGX41vnAiBRKcBeL_u08mqJx4cXFk" });

  // Loyal customer small payment (< ¥100) with a second WeChat account -> NO alert (0 false positive)
  const smallPay = evaluateBuyerOpenIdAnomaly({
    currentUserId: "u-loyal",
    currentUserEmail: "loyal@example.com",
    currentAmountCny: 28.7,
    currentBuyerHash: fp2.buyerHash,
    currentBuyerMask: fp2.buyerMask,
    historyRecords: [{ userId: "u-loyal", buyerHash: fp1.buyerHash, buyerMask: fp1.buyerMask }],
  });
  assert.equal(smallPay.alerts.length, 0);

  // High-value payment (>= ¥100) with >= 2 distinct buyer OpenIDs -> PROXY_PAY_MULTI_BUYER
  const bigPay = evaluateBuyerOpenIdAnomaly({
    currentUserId: "u-risky",
    currentUserEmail: "risky@example.com",
    currentAmountCny: 256.42,
    currentBuyerHash: fp2.buyerHash,
    currentBuyerMask: fp2.buyerMask,
    historyRecords: [{ userId: "u-risky", buyerHash: fp1.buyerHash, buyerMask: fp1.buyerMask }],
  });
  assert.equal(bigPay.alerts.length, 1);
  assert.equal(bigPay.alerts[0].type, "PROXY_PAY_MULTI_BUYER");
  assert.equal(bigPay.alerts[0].distinctBuyerCount, 2);
});

test("evaluateBuyerOpenIdAnomaly catches cross-account same buyer while isolating guests", () => {
  const fp = extractBuyerFingerprint({ buyer: "oGX41vnAiBRKcBeL_u08mqJqaT8b8" });

  // Same buyer across 2 real non-guest accounts -> CROSS_ACCOUNT_SAME_BUYER
  const crossReal = evaluateBuyerOpenIdAnomaly({
    currentUserId: "u-2",
    currentUserEmail: "second@example.com",
    currentAmountCny: 50,
    currentBuyerHash: fp.buyerHash,
    currentBuyerMask: fp.buyerMask,
    historyRecords: [
      { userId: "u-1", userEmail: "first@example.com", buyerHash: fp.buyerHash, buyerMask: fp.buyerMask },
    ],
  });
  assert.equal(crossReal.alerts.length, 1);
  assert.equal(crossReal.alerts[0].type, "CROSS_ACCOUNT_SAME_BUYER");
  assert.equal(crossReal.alerts[0].distinctUserCount, 2);

  // Guest orders should NOT trigger cross-account same-buyer alert
  const withGuest = evaluateBuyerOpenIdAnomaly({
    currentUserId: "u-2",
    currentUserEmail: "second@example.com",
    currentAmountCny: 50,
    currentBuyerHash: fp.buyerHash,
    currentBuyerMask: fp.buyerMask,
    historyRecords: [
      {
        userId: "u-guest",
        userEmail: "guest_abc@guest.jianlian.shop",
        buyerHash: fp.buyerHash,
        buyerMask: fp.buyerMask,
      },
    ],
  });
  assert.equal(withGuest.alerts.length, 0);
});

test("evaluateSameIpRegistrationBurst triggers at >= 3 non-guest non-admin accounts", () => {
  const twoUsers = evaluateSameIpRegistrationBurst({
    clientIp: "198.51.100.1",
    accountsLast24h: [
      { id: "1", email: "a@example.com", role: "user" },
      { id: "2", email: "b@example.com", role: "user" },
      { id: "3", email: "guest_1@guest.jianlian.shop", role: "user" },
      { id: "4", email: "admin@example.com", role: "admin" },
    ],
  });
  assert.equal(twoUsers.triggered, false);
  assert.equal(twoUsers.count, 2);

  const threeUsers = evaluateSameIpRegistrationBurst({
    clientIp: "198.51.100.1",
    accountsLast24h: [
      { id: "1", email: "a@example.com", role: "user" },
      { id: "2", email: "b@example.com", role: "user" },
      { id: "3", email: "c@example.com", role: "user" },
      { id: "3", email: "c@example.com", role: "user" }, // duplicate id ignored
    ],
  });
  assert.equal(threeUsers.triggered, true);
  assert.equal(threeUsers.count, 3);
});

test("shouldAlertWatchedAccountFiatActivity respects risk status and directional blocks", () => {
  assert.equal(shouldAlertWatchedAccountFiatActivity({ riskStatus: "normal", actionType: "order" }), false);
  assert.equal(shouldAlertWatchedAccountFiatActivity({ riskStatus: "watch", actionType: "order" }), true);
  assert.equal(shouldAlertWatchedAccountFiatActivity({ riskStatus: "high_risk", actionType: "recharge" }), true);
  assert.equal(
    shouldAlertWatchedAccountFiatActivity({ riskStatus: "normal", blockFiatOrder: true, actionType: "order" }),
    true
  );
  assert.equal(
    shouldAlertWatchedAccountFiatActivity({ riskStatus: "normal", blockFiatOrder: true, actionType: "recharge" }),
    false
  );
  assert.equal(
    shouldAlertWatchedAccountFiatActivity({ riskStatus: "normal", blockFiatRecharge: true, actionType: "recharge" }),
    true
  );
});

test("payment callback service hooks buyer fingerprint non-blockingly and never logs raw OpenID", () => {
  const cbSrc = fs.readFileSync(path.join(ROOT, "lib/payments/payment-callback-service.ts"), "utf8");
  assert.match(cbSrc, /extractBuyerFingerprint\(payload \?\? providerRawInput\)/);
  assert.match(cbSrc, /buyerMask:\s*buyerFingerprint\.buyerMask/);
  assert.match(cbSrc, /void persistBuyerFingerprintAndCheckAnomalyBestEffort\(/);
  assert.match(cbSrc, /if \(!completion\.idempotent && \(channelCode === "wechat" \|\| channelCode === "alipay"\)\)/);
  assert.doesNotMatch(cbSrc, /await persistBuyerFingerprintAndCheckAnomalyBestEffort/);
});
