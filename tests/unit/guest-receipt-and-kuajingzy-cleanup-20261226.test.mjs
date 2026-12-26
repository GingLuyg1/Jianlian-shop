import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  buildWhiteLabelReceipt,
  isOrderEligibleForWhiteLabelReceipt,
} from "../../lib/orders/white-label-receipt.mjs";

const root = process.cwd();
const readRepoFile = (relPath) => fs.readFileSync(path.join(root, relPath), "utf8");

test("isOrderEligibleForWhiteLabelReceipt keeps allowRefunded=true default for backward compatibility", () => {
  assert.equal(
    isOrderEligibleForWhiteLabelReceipt({
      payment_status: "refunded",
      status: "refunded",
      total_amount: 100,
      refunded_amount: 100,
    }),
    true
  );
  assert.equal(
    isOrderEligibleForWhiteLabelReceipt({
      paymentStatus: "refunded",
      status: "delivered",
      totalAmount: 100,
      refundedAmount: 100,
    }),
    true
  );
});

test("isOrderEligibleForWhiteLabelReceipt with allowRefunded=false blocks all full-refund forms while allowing paid, partial-refund, and zero-amount paid orders", () => {
  // Allowed
  assert.equal(
    isOrderEligibleForWhiteLabelReceipt(
      { payment_status: "paid", status: "delivered", total_amount: 100, refunded_amount: 0 },
      { allowRefunded: false }
    ),
    true
  );
  assert.equal(
    isOrderEligibleForWhiteLabelReceipt(
      { paymentStatus: "partially_refunded", status: "delivered", totalAmount: 100, refundedAmount: 25 },
      { allowRefunded: false }
    ),
    true
  );
  assert.equal(
    isOrderEligibleForWhiteLabelReceipt(
      { payment_status: "paid", status: "delivered", total_amount: 0, refunded_amount: 0 },
      { allowRefunded: false }
    ),
    true
  );

  // Blocked
  assert.equal(
    isOrderEligibleForWhiteLabelReceipt(
      { payment_status: "refunded", status: "refunded", total_amount: 100, refunded_amount: 100 },
      { allowRefunded: false }
    ),
    false
  );
  assert.equal(
    isOrderEligibleForWhiteLabelReceipt(
      { paymentStatus: "refunded", status: "delivered", totalAmount: 88, refundedAmount: 0 },
      { allowRefunded: false }
    ),
    false
  );
  assert.equal(
    isOrderEligibleForWhiteLabelReceipt(
      { payment_status: "paid", status: "refunded", total_amount: 50, refunded_amount: 0 },
      { allowRefunded: false }
    ),
    false
  );
  assert.equal(
    isOrderEligibleForWhiteLabelReceipt(
      { paymentStatus: "partially_refunded", status: "delivered", totalAmount: 99.9, refundedAmount: 99.9 },
      { allowRefunded: false }
    ),
    false
  );
  assert.equal(
    isOrderEligibleForWhiteLabelReceipt(
      { payment_status: "paid", status: "delivered", total_amount: 60, refunded_amount: 65 },
      { allowRefunded: false }
    ),
    false
  );
  assert.equal(
    isOrderEligibleForWhiteLabelReceipt(
      { payment_status: "unpaid", status: "pending_payment", total_amount: 50 },
      { allowRefunded: false }
    ),
    false
  );
  assert.equal(
    isOrderEligibleForWhiteLabelReceipt(
      { paymentStatus: "unpaid", status: "cancelled", totalAmount: 50 },
      { allowRefunded: false }
    ),
    false
  );
  assert.equal(
    isOrderEligibleForWhiteLabelReceipt(
      { paymentStatus: "failed", status: "expired", totalAmount: 50 },
      { allowRefunded: false }
    ),
    false
  );
});

test("buildWhiteLabelReceipt throws when allowRefunded=false on a full-refund order", () => {
  assert.throws(
    () =>
      buildWhiteLabelReceipt(
        {
          orderNo: "JL-REFUND-FULL",
          paymentStatus: "paid",
          status: "delivered",
          totalAmount: 120,
          refundedAmount: 120,
          currency: "CNY",
          items: [{ productName: "Google Play 礼品卡", quantity: 1, unitPrice: 120, lineTotal: 120 }],
        },
        { allowRefunded: false }
      ),
    /RECEIPT_ONLY_AVAILABLE_FOR_PAID_ORDERS/
  );
});

test("guest order query backend and UI enforce allowRefunded=false and avoid nested modal close", () => {
  const querySvc = readRepoFile("lib/orders/order-query-service.ts");
  assert.match(querySvc, /total_amount:\s*row\.total_amount/);
  assert.match(querySvc, /refunded_amount:\s*row\.refunded_amount/);
  assert.match(querySvc, /\{\s*allowRefunded:\s*false\s*\}/);

  const modalSrc = readRepoFile("components/orders/WhiteLabelReceiptModal.tsx");
  assert.match(modalSrc, /allowRefunded\s*=\s*true/);
  assert.match(modalSrc, /isOrderEligibleForWhiteLabelReceipt\(order,\s*\{\s*allowRefunded\s*\}\)/);
  assert.match(modalSrc, /buildWhiteLabelReceipt\(order,\s*\{[\s\S]*?allowRefunded/);

  const ordersPage = readRepoFile("app/account/orders/page.tsx");
  assert.match(ordersPage, /const \[selectedGuestReceiptOrder,\s*setSelectedGuestReceiptOrder\]/);
  assert.match(ordersPage, /detailModalOpen=\{Boolean\(selectedOrder \|\| selectedGuestOrder \|\| selectedGuestReceiptOrder\)\}/);
  assert.match(ordersPage, /data-testid="guest-list-white-label-receipt-btn"/);
  assert.match(ordersPage, /isOrderEligibleForWhiteLabelReceipt\(orderWithEmail,\s*\{\s*allowRefunded:\s*false/);
  const allowRefundedFalseMatches = ordersPage.match(/allowRefunded=\{false\}/g) ?? [];
  assert.ok(allowRefundedFalseMatches.length >= 3, "token card, guest detail modal, and controlled list modal must all pass allowRefunded={false}");
});

test("retired KuajingZY orphan binding component is deleted and SKU manager labels it offline", () => {
  assert.equal(fs.existsSync(path.join(root, "components/admin/suppliers/KuajingZySkuBindingFields.tsx")), false);
  const skuManager = readRepoFile("components/admin/products/AdminProductSkuManager.tsx");
  assert.match(skuManager, /已绑定 · 跨境资源（已下线）/);
  assert.match(skuManager, /跨境资源网（已下线）/);
});
