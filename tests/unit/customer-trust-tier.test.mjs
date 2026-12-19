import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  computeCustomerTrustProfile,
  normalizeUserPaymentRiskOverride,
  toPublicPaymentLimitProfile,
  TRUST_ADMIN_CUSTOM_MAX_CNY,
  TRUST_L0_NEW_OR_GUEST_LIMIT_CNY,
  TRUST_L0_REGISTERED_LIMIT_CNY,
  TRUST_L1_LIMIT_CNY,
  TRUST_L2_LIMIT_CNY,
} from "../../lib/risk/customer-trust-policy.mjs";
import {
  formatOnlinePaymentLimitMessage,
  isOnlineCnyOverLimit,
  maxApiPayableForChannel,
} from "../../lib/payments/online-payment-policy.mjs";

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");

test("composite trust tier ladder enforces 0->300->500, 3+¥200->800, 5+¥600->1000", () => {
  // 1. Guest visitor: ¥300
  const guest = computeCustomerTrustProfile({ isGuest: true });
  assert.equal(guest.tierCode, "guest");
  assert.equal(guest.singleLimitCny, TRUST_L0_NEW_OR_GUEST_LIMIT_CNY);
  assert.equal(guest.singleLimitCny, 300);
  assert.equal(guest.newAccountRestricted, true);

  // 2. Registered < 24h (even with 5 orders & ¥800 spend): stays in new-account ¥300 protection
  const newAcc = computeCustomerTrustProfile({
    userId: "00000000-0000-4000-8000-000000000001",
    isGuest: false,
    accountAgeHours: 12,
    qualifyingOrderCount: 5,
    cumulativePaidCny: 800,
  });
  assert.equal(newAcc.tierCode, "new_account");
  assert.equal(newAcc.singleLimitCny, 300);
  assert.equal(newAcc.newAccountRestricted, true);

  // 3. Registered >= 24h, 0-2 orders -> L0 Base ¥500
  const l0 = computeCustomerTrustProfile({
    userId: "00000000-0000-4000-8000-000000000002",
    isGuest: false,
    accountAgeHours: 24,
    qualifyingOrderCount: 2,
    cumulativePaidCny: 300,
  });
  assert.equal(l0.tierCode, "l0_base");
  assert.equal(l0.singleLimitCny, TRUST_L0_REGISTERED_LIMIT_CNY);
  assert.equal(l0.singleLimitCny, 500);
  assert.equal(l0.newAccountRestricted, false);

  // 4. Composite gate: 3 orders but spend < ¥200 -> remains ¥500
  const l0LowSpend = computeCustomerTrustProfile({
    userId: "00000000-0000-4000-8000-000000000003",
    isGuest: false,
    accountAgeHours: 48,
    qualifyingOrderCount: 3,
    cumulativePaidCny: 150,
  });
  assert.equal(l0LowSpend.tierCode, "l0_base");
  assert.equal(l0LowSpend.singleLimitCny, 500);

  // 5. L1 Trusted: >= 24h + >= 3 orders + >= ¥200 -> ¥800
  const l1 = computeCustomerTrustProfile({
    userId: "00000000-0000-4000-8000-000000000004",
    isGuest: false,
    accountAgeHours: 36,
    qualifyingOrderCount: 3,
    cumulativePaidCny: 200,
  });
  assert.equal(l1.tierCode, "l1_trusted");
  assert.equal(l1.singleLimitCny, TRUST_L1_LIMIT_CNY);
  assert.equal(l1.singleLimitCny, 800);
  assert.equal(l1.hourlyLimitCny, 1600);
  assert.equal(l1.weeklyLimitCny, 3500);

  // 6. Composite gate: 5 orders but spend < ¥600 -> stays L1 ¥800
  const l1MidSpend = computeCustomerTrustProfile({
    userId: "00000000-0000-4000-8000-000000000005",
    isGuest: false,
    accountAgeHours: 72,
    qualifyingOrderCount: 5,
    cumulativePaidCny: 550,
  });
  assert.equal(l1MidSpend.tierCode, "l1_trusted");
  assert.equal(l1MidSpend.singleLimitCny, 800);

  // 7. L2 VIP: >= 24h + >= 5 orders + >= ¥600 -> ¥1000
  const l2 = computeCustomerTrustProfile({
    userId: "00000000-0000-4000-8000-000000000006",
    isGuest: false,
    accountAgeHours: 100,
    qualifyingOrderCount: 5,
    cumulativePaidCny: 600,
  });
  assert.equal(l2.tierCode, "l2_vip");
  assert.equal(l2.singleLimitCny, TRUST_L2_LIMIT_CNY);
  assert.equal(l2.singleLimitCny, 1000);
  assert.equal(l2.hourlyLimitCny, 2200);
  assert.equal(l2.weeklyLimitCny, 5000);
});

test("penalties revoke elevated tier and admin overrides lift or restrict cleanly", () => {
  const userId = "00000000-0000-4000-8000-000000000010";

  // Recent 30d refund downgrades L2 back to ¥500
  const refunded = computeCustomerTrustProfile({
    userId,
    isGuest: false,
    accountAgeHours: 200,
    qualifyingOrderCount: 8,
    cumulativePaidCny: 1200,
    recentRefundCount30d: 1,
  });
  assert.equal(refunded.tierCode, "risk_downgraded");
  assert.equal(refunded.singleLimitCny, 500);
  assert.ok(refunded.downgradedReason?.includes("退款"));

  // High-risk profile downgrades to ¥300
  const highRisk = computeCustomerTrustProfile({
    userId,
    isGuest: false,
    accountAgeHours: 200,
    qualifyingOrderCount: 8,
    cumulativePaidCny: 1200,
    riskStatus: "high_risk",
  });
  assert.equal(highRisk.tierCode, "risk_downgraded");
  assert.equal(highRisk.singleLimitCny, 300);

  // Admin bypassNewAccountRisk lifts <24h restriction to at least ¥500
  const liftedNew = computeCustomerTrustProfile(
    {
      userId,
      isGuest: false,
      accountAgeHours: 1,
      qualifyingOrderCount: 0,
      cumulativePaidCny: 0,
    },
    { bypassNewAccountRisk: true, note: "客服人工核验放行" }
  );
  assert.equal(liftedNew.newAccountRestricted, false);
  assert.equal(liftedNew.bypassNewAccountRisk, true);
  assert.equal(liftedNew.singleLimitCny, 500);

  // Admin custom single limit up to ¥2000 scales hourly/weekly caps proportionally
  const vipOverride = computeCustomerTrustProfile(
    {
      userId,
      isGuest: false,
      accountAgeHours: 2,
      qualifyingOrderCount: 0,
      cumulativePaidCny: 0,
    },
    { bypassNewAccountRisk: true, customSingleLimitCny: TRUST_ADMIN_CUSTOM_MAX_CNY }
  );
  assert.equal(vipOverride.tierCode, "admin_override");
  assert.equal(vipOverride.singleLimitCny, 2000);
  assert.ok(vipOverride.hourlyLimitCny >= 4400);
  assert.ok(vipOverride.weeklyLimitCny >= 10000);

  // Admin blockFiatRecharge / blockFiatOrder flags propagate cleanly
  const blocked = computeCustomerTrustProfile(
    { userId, isGuest: false, accountAgeHours: 100, qualifyingOrderCount: 6, cumulativePaidCny: 900 },
    { blockFiatRecharge: true, blockFiatOrder: true, customSingleLimitCny: 200 }
  );
  assert.equal(blocked.blockFiatRecharge, true);
  assert.equal(blocked.blockFiatOrder, true);
  assert.equal(blocked.singleLimitCny, 200);
  assert.equal(blocked.hourlyLimitCny, 400);

  // Out-of-range custom limits are rejected by normalizer
  assert.equal(normalizeUserPaymentRiskOverride({ customSingleLimitCny: 5 }), null);
  assert.equal(normalizeUserPaymentRiskOverride({ customSingleLimitCny: 9999 }), null);

  // Public profile never leaks internal downgrade reason or admin notes
  const pub = toPublicPaymentLimitProfile(refunded);
  assert.equal("downgradedReason" in pub, false);
  assert.equal("override" in pub, false);
});

test("dynamic online CNY limit helpers and source contracts stay aligned", () => {
  assert.equal(isOnlineCnyOverLimit("300.00", 300), false);
  assert.equal(isOnlineCnyOverLimit("300.01", 300), true);
  assert.equal(isOnlineCnyOverLimit("800.00", 800), false);
  assert.equal(isOnlineCnyOverLimit("800.01", 800), true);
  assert.equal(maxApiPayableForChannel("alipay_invoice", 2000), 2100);
  assert.equal(maxApiPayableForChannel("wechat", 800), 812);
  assert.match(formatOnlinePaymentLimitMessage(300, { isNewAccountRestricted: true }), /新号保护期/);

  // Regression guard: SNPay provider capability must NOT remain stuck at 550
  const providersSrc = read("lib/payments/providers.ts");
  assert.doesNotMatch(providersSrc, /maximumAmount:\s*550/);
  assert.match(providersSrc, /maximumAmount:\s*2100/);

  // Admin payment-risk write API must require super_admin, rate limit, and audit log
  const paymentRiskApi = read("app/api/admin/users/[userId]/payment-risk/route.ts");
  assert.match(paymentRiskApi, /requireApiSuperAdmin/);
  assert.match(paymentRiskApi, /checkRateLimit/);
  assert.match(paymentRiskApi, /writeAdminAuditLog/);

  // Product detail / checkout dialog supports staying on page + contacting support to lift new-account risk
  const dialogsSrc = read("components/checkout/CheckoutDialogs.tsx");
  assert.match(dialogsSrc, /联系客服解除新账号风控/);
  assert.match(dialogsSrc, /openPublicSupport/);

  // Admin user detail page exposes recharge & payment risk management controls
  const userDetailSrc = read("app/admin/users/[userId]/page.tsx");
  assert.match(userDetailSrc, /账户支付与充值风控管理/);
  assert.match(userDetailSrc, /解除新账号风控/);
  assert.match(userDetailSrc, /禁止在线法币充值/);
});

test("¥500 principal limit excludes fees across single-tx, cumulative risk, and gateway-timeout retries", () => {
  // Single ¥500 cap excludes fees: ¥500 principal allowed (total = ¥500 + fees), ¥500.01 blocked.
  assert.equal(isOnlineCnyOverLimit("500.00", 500), false);
  assert.equal(isOnlineCnyOverLimit("500.01", 500), true);
  assert.equal(maxApiPayableForChannel("alipay", 500), 500);
  assert.equal(maxApiPayableForChannel("wechat", 500), 507.5);
  assert.equal(maxApiPayableForChannel("alipay_invoice", 500), 525);

  // Neither /api/recharges nor /api/orders may feed fee-inclusive cashierTotalEstimate into risk limits.
  const rechargeApiSrc = read("app/api/recharges/route.ts");
  assert.doesNotMatch(rechargeApiSrc, /cashierTotalEstimate/);
  assert.match(rechargeApiSrc, /orderAmount:\s*riskPrincipalAmount/);

  const orderApiSrc = read("app/api/orders/route.ts");
  assert.doesNotMatch(orderApiSrc, /cashierTotalEstimate/);
  assert.match(orderApiSrc, /riskOrderAmount\s*=\s*Number\(principalAmount\)/);

  // Risk service sums recharge principal (row.amount) and ignores unpaid records whose gateway session failed without checkout artifact.
  const riskServiceSrc = read("lib/risk/risk-service.ts");
  assert.match(riskServiceSrc, /finiteNumber\(row\.amount\s*\?\?\s*row\.payable_amount\)/);
  assert.match(riskServiceSrc, /isGatewayFailedWithoutCheckout/);
  assert.match(riskServiceSrc, /gatewayFailedRechargeIds\.has\(rowId\)/);

  // Recharge UI clearly marks principal-only cap and resets clientRequestIdRef after 503 gateway timeout so retry works cleanly.
  const rechargeUiSrc = read("components/account/AccountRechargeContent.tsx");
  assert.match(rechargeUiSrc, /单笔上限 ¥\$\{effectiveSingleLimitCny\}（不含手续费）/);
  assert.match(rechargeUiSrc, /RECHARGE_SERVICE_UNAVAILABLE[\s\S]*clientRequestIdRef\.current\s*=\s*null/);
});
