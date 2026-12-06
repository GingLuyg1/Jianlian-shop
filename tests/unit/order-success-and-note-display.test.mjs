import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { formatCustomerVisibleOrderNote } from "../../lib/orders/order-note-display.mjs";

const REPO_ROOT = process.cwd();

function readSource(relativePath) {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");
}

test("formatCustomerVisibleOrderNote hides auto-injected SKU lines while preserving invite codes and user notes", () => {
  assert.equal(formatCustomerVisibleOrderNote(null), "");
  assert.equal(formatCustomerVisibleOrderNote(""), "");
  assert.equal(formatCustomerVisibleOrderNote("SKU：IMAP_GRAPH 双令牌通用"), "");
  assert.equal(formatCustomerVisibleOrderNote("SKU: 10 TRY"), "");
  assert.equal(
    formatCustomerVisibleOrderNote("SKU：自动助力 10亿 Token\nMuse 邀请码：111111"),
    "Muse 邀请码：111111"
  );
  assert.equal(
    formatCustomerVisibleOrderNote("SKU：标准版\nMuse 邀请码：ABCDEF\n请尽快处理"),
    "Muse 邀请码：ABCDEF\n请尽快处理"
  );
});

test("single-SKU checkout does not inject SKU line into customer_note", () => {
  const checkoutHook = readSource("hooks/checkout/useCheckoutState.ts");
  assert.match(checkoutHook, /skuOptions\.length > 1 && selectedSku \? `SKU：\$\{selectedSku\.label\}` : ""/);
});

test("order-success page uses silent reload onDelivered to prevent unmount/remount polling loops", () => {
  const orderSuccessPage = readSource("app/order-success/page.tsx");
  assert.match(orderSuccessPage, /const loadOrder = useCallback\(async \(options\?: \{ silent\?: boolean \}\)/);
  assert.match(orderSuccessPage, /onDelivered=\{handleDelivered\}/);
  assert.match(orderSuccessPage, /void loadOrder\(\{ silent: true \}\)/);
  assert.match(orderSuccessPage, /formatCustomerVisibleOrderNote\(order\?\.customer_note\)/);
  assert.doesNotMatch(orderSuccessPage, /onDelivered=\{loadOrder\}/);

  const deliveryPanel = readSource("components/account/orders/SecureOrderDelivery.tsx");
  assert.match(deliveryPanel, /onDeliveredRef\.current\?\.\(\)/);
});

test("recharge payment summary does not expose internal site service fee split", () => {
  const rechargePaymentPage = readSource("components/payment/RechargePaymentPage.tsx");
  assert.doesNotMatch(rechargePaymentPage, /本站服务费/);
});
