import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { readOperationsList } from "../lib/admin/operations-readonly.mjs";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("refund detail route selects completed_at/failed_at instead of non-existent refunded_at", () => {
  const src = read("app/api/admin/refunds/[refundId]/route.ts");
  assert.ok(!src.includes("refunded_at"), "refund detail must not query non-existent refunded_at column");
  assert.ok(src.includes("completed_at,failed_at"), "refund detail must select completed_at,failed_at");
});

test("system-errors route validates UUID for orderId/paymentId and resolves order_no safely", () => {
  const src = read("app/api/admin/system-errors/route.ts");
  assert.ok(src.includes("UUID_PATTERN"), "system-errors route must validate UUID before .eq on UUID columns");
  assert.ok(src.includes('.ilike("order_no"'), "system-errors route should support order_no lookup");
});

test("trace-service ignores missing optional event tables instead of surfacing 3 false alerts", () => {
  const src = read("lib/monitoring/trace-service.ts");
  assert.ok(src.includes("isOptionalTableMissing"), "trace-service must guard optional missing tables");
  assert.ok(src.includes("{ optional: true }"), "optional tables must be queried with optional: true");
});

test("recharge review button checks raw_status so pending-review recharges render 去审核", () => {
  const typesSrc = read("lib/payments/admin-payment-types.ts");
  const queriesSrc = read("lib/payments/admin-payment-queries.ts");
  const pageSrc = read("components/admin/payments/AdminPaymentRecordsPage.tsx");
  assert.ok(typesSrc.includes("raw_status?: string | null"), "AdminPaymentRecord must include raw_status");
  assert.ok(queriesSrc.includes("transaction_reference,"), "adminRechargeSelect must select transaction_reference");
  assert.ok(queriesSrc.includes("raw_status: stringOrNull(row.status)"), "normalizers must preserve raw_status");
  assert.ok(
    pageSrc.includes('["submitted", "reviewing", "approved", "failed"].includes(payment.raw_status ?? payment.status)'),
    "AdminPaymentRecordsPage must check raw_status for 去审核 button"
  );
});

test("order delivery projections include failure_reason and delivery_note", () => {
  const queriesSrc = read("lib/orders/order-queries.ts");
  const routeSrc = read("app/api/admin/orders/[orderId]/route.ts");
  assert.ok(queriesSrc.includes("failure_reason,delivery_note"), "orderSelect must include failure_reason,delivery_note");
  assert.ok(routeSrc.includes("failure_reason,delivery_note"), "admin order refresh select must include failure_reason,delivery_note");
});

test("synthetic @guest.jianlian.shop emails are filtered or resolved across global-search, risk, privacy, refunds, and reports", () => {
  assert.ok(read("lib/admin/global-search.ts").includes("isSyntheticGuestEmail"), "global-search must filter synthetic guest emails");
  assert.ok(read("app/api/admin/risk/route.ts").includes("resolveGuestContactEmailsByUserIds"), "risk list must resolve guest contact emails");
  assert.ok(read("app/api/admin/risk/[id]/route.ts").includes("resolveGuestContactEmailsByUserIds"), "risk detail must resolve guest contact emails");
  assert.ok(read("lib/privacy/privacy-service.ts").includes("sanitizeAdminEmail"), "privacy service must sanitize synthetic guest emails");
  assert.ok(read("app/api/admin/refunds/route.ts").includes("pickPreferredEmail"), "refunds API must prefer customer_email over synthetic guest email");
  assert.ok(read("lib/reports/business-reports.ts").includes('@guest.jianlian.shop'), "business reports must exclude synthetic guest profiles");
});

test("operations-readonly ledger matches transaction UUID / business_id and masks synthetic guest email", async () => {
  const txId = "11111111-2222-4333-8444-555555555555";
  const guestUserId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  let capturedOr = "";

  const mockClient = {
    from(table) {
      if (table === "profiles") {
        return {
          select() {
            return {
              or() {
                return { limit: async () => ({ data: [], error: null }) };
              },
              in: async () => ({
                data: [{ id: guestUserId, email: "guest_0123456789abcdef@guest.jianlian.shop" }],
                error: null,
              }),
            };
          },
        };
      }
      if (table === "balance_transactions") {
        const chain = {
          select() { return chain; },
          or(expr) { capturedOr = expr; return chain; },
          eq() { return chain; },
          gte() { return chain; },
          lte() { return chain; },
          order() { return chain; },
          range: async () => ({
            data: [{
              id: txId,
              user_id: guestUserId,
              transaction_no: "BT202612030001",
              business_type: "order_payment",
              business_id: txId,
              direction: "debit",
              amount: 10,
              balance_before: 20,
              balance_after: 10,
              currency: "CNY",
              status: "completed",
              created_at: "2026-12-03T06:00:00Z",
            }],
            count: 1,
            error: null,
          }),
        };
        return chain;
      }
      if (table === "orders") {
        const chain = {
          select() { return chain; },
          in() { return chain; },
          not() { return chain; },
          order() { return chain; },
          limit: async () => ({
            data: [{ user_id: guestUserId, customer_email: "realbuyer@example.com", created_at: "2026-12-03T06:00:00Z" }],
            error: null,
          }),
        };
        return chain;
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  };

  const res = await readOperationsList(mockClient, "ledger", new URLSearchParams({ q: txId }));
  assert.ok(capturedOr.includes(`id.eq.${txId}`), "ledger UUID search must match balance_transactions.id");
  assert.ok(capturedOr.includes(`business_id.ilike.%${txId}%`), "ledger search must match business_id");
  assert.equal(res.rows[0].user_email, "realbuyer@example.com", "ledger must resolve guest contact email from orders");
});

test("display-labels covers missing audit actions, callback statuses, suppliers, and email templates", () => {
  const src = read("lib/admin/display-labels.ts");
  for (const key of [
    "didipifa",
    "xingxuan",
    "signature_failed",
    "amount_mismatch",
    "partial_failed",
    "complete_payment",
    "email_verification",
    "refund_requested",
    "reply_support_ticket",
    "resolve_payment_reconciliation",
    "ship_logistics_order",
    "digital_inventory",
    "user_balance",
  ]) {
    assert.ok(src.includes(`${key}:`), `display-labels.ts must define label for ${key}`);
  }
});

test("remaining UI regressions stay fixed (inventory status reload, data consistency pagination, bitrefill country, categories single toast)", () => {
  assert.ok(read("app/admin/inventory/page.tsx").includes("openBatchItems(selectedBatch, nextStatus)"), "inventory drawer must reload items on status change");
  assert.ok(read("components/admin/system/DataConsistencyClient.tsx").includes("AdminListPagination"), "data consistency page must paginate issues");
  assert.ok(read("components/admin/suppliers/AdminSuppliersWorkspace.tsx").includes("countryParam"), "suppliers loadMoreProducts must preserve country filter");
  assert.ok(read("app/admin/system/compensations/page.tsx").includes("补偿动作"), "compensations table must not duplicate 操作 header");
  assert.ok(!read("app/admin/categories/page.tsx").includes('setNotice(productForm.id ? "商品已保存" : "商品已新增");\r\n      toast.success'), "categories must not emit duplicate toast on product save");
  assert.ok(read("app/admin/tickets/page.tsx").includes('accept="image/png,image/jpeg,image/webp,image/gif,.pdf,.txt"'), "tickets file accept must match server whitelist");
  assert.ok(read("components/admin/email/AdminEmailTemplatesWorkspace.tsx").includes("当前正在生效的发布版本无法直接归档"), "email template workspace must block archiving active current version");
});
