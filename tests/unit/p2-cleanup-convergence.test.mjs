import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("P2-6: /preview enforces both production block and server-side admin guard", () => {
  const layout = read("app/preview/layout.tsx");
  assert.match(layout, /export const dynamic = "force-dynamic"/);
  assert.match(layout, /NODE_ENV === "production"/);
  assert.match(layout, /getServerAdminContext\(\)/);
  assert.match(layout, /if \(!admin\.ok\)[\s\S]*?notFound\(\)/);
});

test("P2-6: duplicate /admin/system/consistency route redirects to canonical /admin/system/data-consistency", () => {
  const aliasPage = read("app/admin/system/consistency/page.tsx");
  const canonicalPage = read("app/admin/system/data-consistency/page.tsx");
  const nav = read("components/admin/admin-navigation.ts");

  assert.match(aliasPage, /redirect\("\/admin\/system\/data-consistency"\)/);
  assert.match(canonicalPage, /DataConsistencyClient/);
  assert.match(nav, /href:\s*"\/admin\/system\/data-consistency"/);
  assert.doesNotMatch(nav, /href:\s*"\/admin\/system\/consistency"/);
});

test("P2-6: deprecated binance_pay filtering converges on single bridge while keeping historical read-only labels", () => {
  const methods = read("lib/payments/payment-methods.ts");
  const checkoutHelpers = read("components/checkout/checkout-helpers.ts");
  const adminChannels = read("app/api/admin/payment-channels/route.ts");
  const reportsUi = read("components/admin/reports/AdminReportsWorkspace.tsx");
  const rechargeUtils = read("lib/payments/recharge-utils.ts");

  // 唯一废弃渠道桥梁
  assert.match(methods, /DEPRECATED_PAYMENT_METHOD_CODES = \["binance_pay"\]/);
  assert.match(methods, /export function isDeprecatedPaymentMethod/);
  assert.match(methods, /export function filterActivePaymentChannels/);
  assert.match(methods, /export const ACTIVE_PAYMENT_METHOD_OPTIONS/);

  // 消费端消除散落硬编码过滤
  assert.match(checkoutHelpers, /ACTIVE_PAYMENT_METHOD_OPTIONS/);
  assert.doesNotMatch(checkoutHelpers, /option\.code !== "binance_pay"/);
  assert.match(adminChannels, /filterActivePaymentChannels/);
  assert.doesNotMatch(adminChannels, /row\.channel === "binance_pay" && row\.code === "binance_pay"/);

  // 保留历史订单/流水中文只读展示
  assert.match(reportsUi, /binance_pay:\s*"币安转账"/);
  assert.match(rechargeUtils, /binance_pay:\s*"币安转账"/);
});

test("P2-6: unused humkt readonly probe artifacts are cleanly removed", () => {
  assert.equal(fs.existsSync(path.join(ROOT, "lib/providers/humkt/readonly-client.mjs")), false);
  assert.equal(fs.existsSync(path.join(ROOT, "scripts/probe-humkt-readonly.mjs")), false);
  assert.equal(fs.existsSync(path.join(ROOT, "tests/unit/humkt-readonly-client.test.mjs")), false);
});
