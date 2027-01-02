import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { loadTs } from "../helpers/payment-session-guard-harness.mjs";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("Xingxuan binding route explicitly clears both supplier_sku and supplier_sku_id when unbound", () => {
  const src = read("app/api/admin/suppliers/xingxuan/bindings/[productId]/route.ts");
  assert.match(
    src,
    /\.\.\.\(supplierSkuId[\s\S]*?\?\s*\{\s*supplier_sku:\s*supplierSkuId,\s*supplier_sku_id:\s*supplierSkuId\s*\}[\s\S]*?:\s*\{\s*supplier_sku:\s*null,\s*supplier_sku_id:\s*null\s*\}\)/
  );
});

test("payment-session-service triggers upstream degraded alert on SNPay failures without swallowing original error", () => {
  const src = read("lib/payments/payment-session-service.ts");
  assert.match(src, /recordUpstreamPaymentFailureAndAlert/);
  assert.match(src, /channel\.provider === "snpay"/);
  assert.match(src, /SNPAY_API_REJECTED/);
  assert.match(src, /SNPAY_RESPONSE_SIGNATURE_INVALID/);
  assert.match(src, /SESSION_FAILED_REQUIRES_REVIEW/);
  assert.match(src, /throw error;/);
});

test("recordUpstreamPaymentFailureAndAlert alerts on 3rd failure in 10m, enforces 15m cooldown, resets after window, and keeps payload sanitized", async () => {
  const sentAlerts = [];
  const mod = loadTs("lib/security/payment-security-alert.ts", {
    "@/lib/notifications/telegram": {
      notifyTelegramAdminAlert: async (payload) => {
        sentAlerts.push(payload);
      },
    },
  });

  mod.resetUpstreamPaymentFailureTrackerForTest();
  const t0 = Date.UTC(2027, 0, 2, 10, 0, 0);

  // 1st and 2nd failure in window: no alert yet
  const r1 = await mod.recordUpstreamPaymentFailureAndAlert({
    provider: "snpay",
    channelCode: "wechat",
    errorCode: "SNPAY_API_REJECTED",
    businessType: "recharge",
    businessNo: "RC001",
    providerMessageSafe: "返回数据验签失败",
    nowMs: t0,
  });
  const r2 = await mod.recordUpstreamPaymentFailureAndAlert({
    provider: "snpay",
    channelCode: "wechat",
    errorCode: "SNPAY_API_REJECTED",
    businessType: "recharge",
    businessNo: "RC002",
    providerMessageSafe: "返回数据验签失败",
    nowMs: t0 + 30_000,
  });
  assert.equal(r1, false);
  assert.equal(r2, false);
  assert.equal(sentAlerts.length, 0);

  // 3rd failure within 10 minutes: triggers 1 sanitized warning alert
  const r3 = await mod.recordUpstreamPaymentFailureAndAlert({
    provider: "snpay",
    channelCode: "wechat",
    errorCode: "SNPAY_API_REJECTED",
    businessType: "recharge",
    businessNo: "RC003",
    providerMessageSafe: "返回数据验签失败",
    nowMs: t0 + 60_000,
  });
  assert.equal(r3, true);
  assert.equal(sentAlerts.length, 1);
  assert.equal(sentAlerts[0].severity, "warning");
  assert.match(sentAlerts[0].title, /德云付 微信支付 通道连续异常/);
  const detailText = JSON.stringify(sentAlerts[0].details);
  assert.match(detailText, /RC003/);
  assert.match(detailText, /返回数据验签失败/);
  assert.doesNotMatch(detailText, /@|secret|token|key/i);

  // 4th and 5th failure during 15m cooldown: suppressed
  const r4 = await mod.recordUpstreamPaymentFailureAndAlert({
    provider: "snpay",
    channelCode: "wechat",
    errorCode: "SNPAY_API_REJECTED",
    businessType: "recharge",
    businessNo: "RC004",
    nowMs: t0 + 120_000,
  });
  const r5 = await mod.recordUpstreamPaymentFailureAndAlert({
    provider: "snpay",
    channelCode: "wechat",
    errorCode: "SNPAY_API_REJECTED",
    businessType: "recharge",
    businessNo: "RC005",
    nowMs: t0 + 180_000,
  });
  assert.equal(r4, false);
  assert.equal(r5, false);
  assert.equal(sentAlerts.length, 1);

  // Separate channel (alipay) tracks independently
  const a1 = await mod.recordUpstreamPaymentFailureAndAlert({
    provider: "snpay",
    channelCode: "alipay",
    errorCode: "SNPAY_TIMEOUT",
    businessType: "order",
    businessNo: "JL001",
    nowMs: t0 + 180_000,
  });
  assert.equal(a1, false);
  assert.equal(sentAlerts.length, 1);

  // After 16 minutes (window & cooldown both expired): counter resets cleanly
  const tLater = t0 + 20 * 60 * 1000;
  assert.equal(
    await mod.recordUpstreamPaymentFailureAndAlert({
      provider: "snpay",
      channelCode: "wechat",
      errorCode: "SNPAY_API_REJECTED",
      businessType: "recharge",
      businessNo: "RC010",
      nowMs: tLater,
    }),
    false
  );
  assert.equal(
    await mod.recordUpstreamPaymentFailureAndAlert({
      provider: "snpay",
      channelCode: "wechat",
      errorCode: "SNPAY_API_REJECTED",
      businessType: "recharge",
      businessNo: "RC011",
      nowMs: tLater + 1000,
    }),
    false
  );
  assert.equal(
    await mod.recordUpstreamPaymentFailureAndAlert({
      provider: "snpay",
      channelCode: "wechat",
      errorCode: "SNPAY_API_REJECTED",
      businessType: "recharge",
      businessNo: "RC012",
      nowMs: tLater + 2000,
    }),
    true
  );
  assert.equal(sentAlerts.length, 2);
});
