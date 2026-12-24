import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { computeCustomerTrustProfile } from "../../lib/risk/customer-trust-policy.mjs";
import { sanitizeCustomerDeliveryText } from "../../lib/orders/sanitize-customer-delivery.ts";

const ROOT = process.cwd();

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("new account elevated customSingleLimitCny lifts 24h ¥600 wall only for normal unblocked accounts", () => {
  const normalElevated = computeCustomerTrustProfile(
    {
      userId: "u-new-1",
      isGuest: false,
      accountAgeHours: 1,
      riskStatus: "normal",
    },
    {
      customSingleLimitCny: 2000,
    }
  );
  assert.equal(normalElevated.singleLimitCny, 2000);
  assert.equal(normalElevated.newAccount24hLimitCny, null);
  assert.equal(normalElevated.newAccountRestricted, false);

  const watchAccount = computeCustomerTrustProfile(
    {
      userId: "u-watch-1",
      isGuest: false,
      accountAgeHours: 1,
      riskStatus: "watch",
    },
    {
      customSingleLimitCny: 2000,
    }
  );
  assert.equal(watchAccount.newAccount24hLimitCny, 600);
  assert.equal(watchAccount.newAccountRestricted, true);

  const guestAccount = computeCustomerTrustProfile(
    {
      userId: "u-guest-1",
      isGuest: true,
      accountAgeHours: 1,
      riskStatus: "normal",
    },
    {
      customSingleLimitCny: 2000,
    }
  );
  assert.equal(guestAccount.newAccount24hLimitCny, 600);
  assert.equal(guestAccount.newAccountRestricted, true);
});

test("auto-delivery circuit breaker exempts whitelisted VIPs without poisoning global surge window", () => {
  const src = read("lib/security/auto-delivery-circuit-breaker.ts");
  assert.match(src, /export function isUserExemptFromAutoDeliverySurge/);
  assert.match(src, /if \(currentUserExempt && !config\.emergencyPaused\)/);
  assert.match(src, /if \(typeof row\.user_id === "string" && exemptUserIds\.has\(row\.user_id\)\) \{\s*continue;/);
  assert.match(src, /riskStatus && riskStatus !== "normal"/);
  assert.match(src, /accountStatus && accountStatus !== "active"/);
});

test("risk-service includes recharge in admin whitelist and selects expires_at for active recharge reservations", () => {
  const riskSrc = read("lib/risk/risk-service.ts");
  assert.match(riskSrc, /ORDER_RISK_WHITELIST_BUSINESS_TYPES = new Set<RiskBusinessType>\(\["order", "payment", "recharge"\]\)/);
  assert.match(riskSrc, /\.select\("id,user_id,amount,payable_amount,status,channel_code,expires_at,created_at"\)/);

  const rechargeRouteSrc = read("app/api/recharges/route.ts");
  assert.match(rechargeRouteSrc, /isOnlineFiatChannel\(channelCode\)\s*\|\|\s*currency === "CNY"/);
});

test("payment fee display unified on OrderPaymentPage, channels.ts, and TempPhone requires explicit agreement", () => {
  const channelsSrc = read("lib/payments/channels.ts");
  assert.doesNotMatch(channelsSrc, /（8% 手续费）/);
  assert.match(channelsSrc, /8\.15%/);

  const payPageSrc = read("components/payment/OrderPaymentPage.tsx");
  assert.match(payPageSrc, /estimateExternalBuyerFee/);
  assert.match(payPageSrc, /order-payment-fee-breakdown/);
  assert.match(payPageSrc, /收银台预计实付/);

  const tempPhoneSrc = read("components/temp-phone/TempPhoneWorkspaceClient.tsx");
  assert.match(tempPhoneSrc, /temp-phone-agreement-checkbox/);
  assert.match(tempPhoneSrc, /if \(!agreementAccepted\)/);

  const apiOtpSrc = read("components/api-otp/ApiOtpWorkspaceClient.tsx");
  assert.doesNotMatch(apiOtpSrc, /游客请选择支付宝 \/ 微信支付 \/ USDT 下单/);
});

test("delivery emails queue through email_delivery_jobs and logistics fixes false emailSent=true", () => {
  const jobsSrc = read("lib/email/jobs.ts");
  assert.match(jobsSrc, /export async function queueAndDispatchPreRenderedEmail/);
  assert.match(jobsSrc, /ref\.startsWith\("order:"\)/);

  const deliveryEmailSrc = read("lib/email/order-delivery-email.ts");
  assert.match(deliveryEmailSrc, /queueAndDispatchPreRenderedEmail/);

  const adminOrderRouteSrc = read("app/api/admin/orders/[orderId]/route.ts");
  assert.match(adminOrderRouteSrc, /queueAndDispatchPreRenderedEmail/);
  assert.match(adminOrderRouteSrc, /emailSent = dispatch\.sent;/);
  assert.match(adminOrderRouteSrc, /emailQueued/);
});

test("sanitizeCustomerDeliveryText preserves own /api/otp/<token> links and strips external/upstream names", () => {
  const raw = [
    "取码链接: https://www.jianlian.shop/api/otp/abc123_XYZ-9",
    "兑换链接: https://evil.example.com/redeem?k=1",
    "来源: bitrefill 5mail fivesim xingxuan didipifa kuajingzy hanfolk daju",
    "LPA:1$smdp.example.com$ACT-CODE-123",
  ].join("\n");
  const cleaned = sanitizeCustomerDeliveryText(raw);
  assert.ok(cleaned);
  assert.match(cleaned, /https:\/\/www\.jianlian\.shop\/api\/otp\/abc123_XYZ-9/);
  assert.doesNotMatch(cleaned, /evil\.example\.com/);
  assert.doesNotMatch(cleaned, /bitrefill|5mail|fivesim|xingxuan|didipifa|kuajingzy|hanfolk|\bdaju\b/i);
  assert.match(cleaned, /LPA:1\$smdp\.example\.com\$ACT-CODE-123/);
});

test("refund closure releases reserved inventory and cancels addons with real service_status column; addon cap respects hasAnyDelivered", () => {
  const closureSrc = read("lib/orders/refund-closure.ts");
  assert.match(closureSrc, /release_order_inventory/);
  assert.match(closureSrc, /service_status:\s*"cancelled"/);
  assert.match(closureSrc, /\.eq\("service_status",\s*"active"\)/);

  const addonSrc = read("lib/addons/value-added-service.ts");
  assert.match(addonSrc, /hasAnyDelivered\?: boolean/);
  assert.match(addonSrc, /options\?\.hasAnyDelivered !== false/);

  const refundRouteSrc = read("app/api/admin/orders/[orderId]/refund/route.ts");
  assert.match(refundRouteSrc, /finalize_order_refund_atomic/);
  assert.match(refundRouteSrc, /hasOrderDeliveredAnyItem/);
  assert.match(refundRouteSrc, /is\("user_id", null\)/);
});

test("expire-stale-records sweeps overdue processing recharges and payment_sessions without paid_at", () => {
  const src = read("lib/payments/expire-stale-records.ts");
  assert.match(src, /in\("status",\s*\["pending",\s*"waiting_payment",\s*"created",\s*"processing"\]\)/);
  assert.match(src, /in\("status",\s*\["pending",\s*"processing"\]\)/);
});

test("finance retains addon revenue on refunded orders and receipt exposes netPaid", () => {
  const revSrc = read("lib/reports/order-revenue-metrics.mjs");
  assert.match(revSrc, /if \(status === "refunded"\)/);
  assert.match(revSrc, /roundMoney\(gross - refunded\) > 0/);

  const receiptSrc = read("lib/orders/white-label-receipt.mjs");
  assert.match(receiptSrc, /netPaid:/);
  assert.match(receiptSrc, /Net Paid \(After Refund\)/);

  const modalSrc = read("components/orders/WhiteLabelReceiptModal.tsx");
  assert.match(modalSrc, /Net Paid \(After Refund\)/);
});

test("batch2 SQL migration satisfies transaction, timeout, preflight, security definer and least-privilege ACLs", () => {
  const sql = read("supabase/migrations/20261224140000_batch2_trade_core_hardening.sql");
  assert.match(sql, /\bbegin;/i);
  assert.match(sql, /set local lock_timeout\s*=\s*'5s'/i);
  assert.match(sql, /set local statement_timeout\s*=\s*'30s'/i);
  assert.match(sql, /BATCH2_PREFLIGHT_TABLES_MISSING/);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path\s*=\s*public,\s*pg_temp/i);
  assert.match(sql, /REFUND_EXCEEDS_ORDER_TOTAL/);
  assert.match(sql, /service_status = ''cancelled''/);
  assert.match(sql, /alter column user_id drop not null/i);
  assert.match(sql, /refund_requests_guest_order_req_uniq/);
  assert.match(sql, /revoke all on function public\.finalize_order_refund_atomic.*from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.finalize_order_refund_atomic.*to service_role/i);
  assert.match(sql, /partially_refunded/);
  assert.match(sql, /\bcommit;/i);
});
