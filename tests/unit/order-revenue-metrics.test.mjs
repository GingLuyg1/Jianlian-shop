import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  CLOSED_ORDER_STATUSES,
  EFFECTIVE_PAID_PAYMENT_STATUSES,
  POSTGREST_CLOSED_ORDER_STATUS_LIST,
  getEffectiveOrderNetAmount,
  getEffectiveOrderRefundedAmount,
  isClosedOrderStatus,
  isEffectivePaidOrder,
  summarizeSucceededRefundsByOrder,
} from "../../lib/reports/order-revenue-metrics.mjs";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("order-revenue-metrics: paid & partially_refunded net revenue calculation and closed status classification", () => {
  assert.deepEqual([...EFFECTIVE_PAID_PAYMENT_STATUSES], ["paid", "partially_refunded"]);
  assert.deepEqual([...CLOSED_ORDER_STATUSES], ["cancelled", "expired", "failed", "refunded"]);
  assert.equal(POSTGREST_CLOSED_ORDER_STATUS_LIST, "(cancelled,expired,failed,refunded)");

  // 关闭状态判定（明确包含 expired）
  assert.equal(isClosedOrderStatus("cancelled"), true);
  assert.equal(isClosedOrderStatus("expired"), true);
  assert.equal(isClosedOrderStatus("failed"), true);
  assert.equal(isClosedOrderStatus("refunded"), true);
  assert.equal(isClosedOrderStatus("paid"), false);
  assert.equal(isClosedOrderStatus("delivered"), false);
  assert.equal(isClosedOrderStatus("completed"), false);

  // 普通已支付订单
  const paidOrder = { status: "delivered", payment_status: "paid", total_amount: 100, refunded_amount: 0 };
  assert.equal(isEffectivePaidOrder(paidOrder), true);
  assert.equal(getEffectiveOrderNetAmount(paidOrder), 100);

  // 部分退款订单：扣除已批准退款额后的实收净额
  const partialOrder = { status: "delivered", payment_status: "partially_refunded", total_amount: 100, refunded_amount: 35.5 };
  assert.equal(isEffectivePaidOrder(partialOrder), true);
  assert.equal(getEffectiveOrderRefundedAmount(partialOrder), 35.5);
  assert.equal(getEffectiveOrderNetAmount(partialOrder), 64.5);

  // 部分退款但以 succeededRefundAmount 兜底（当 orders.refunded_amount 尚未回写时取较大值）
  const fallbackPartial = { status: "completed", payment_status: "partially_refunded", total_amount: 100, refunded_amount: 0 };
  assert.equal(getEffectiveOrderNetAmount(fallbackPartial, 40), 60);
  assert.equal(isEffectivePaidOrder(fallbackPartial, 40), true);

  // 部分退款累计退满（净额为 0）不再计入有效成交
  const exhaustedPartial = { status: "delivered", payment_status: "partially_refunded", total_amount: 100, refunded_amount: 100 };
  assert.equal(getEffectiveOrderNetAmount(exhaustedPartial), 0);
  assert.equal(isEffectivePaidOrder(exhaustedPartial), false);

  // 全额退款 / 已过期 / 已取消 / 失败订单不计入有效实收
  assert.equal(isEffectivePaidOrder({ status: "refunded", payment_status: "refunded", total_amount: 100, refunded_amount: 100 }), false);
  assert.equal(isEffectivePaidOrder({ status: "expired", payment_status: "unpaid", total_amount: 100 }), false);
  assert.equal(isEffectivePaidOrder({ status: "cancelled", payment_status: "paid", total_amount: 100 }), false);
  assert.equal(getEffectiveOrderNetAmount({ status: "refunded", payment_status: "paid", total_amount: 100 }), 0);

  // 汇总已成功退款记录
  const map = summarizeSucceededRefundsByOrder([
    { order_id: "o1", status: "succeeded", approved_amount: 20, requested_amount: 30 },
    { order_id: "o1", status: "succeeded", approved_amount: null, requested_amount: 15.25 },
    { order_id: "o1", status: "pending", approved_amount: 50, requested_amount: 50 },
    { order_id: "o2", status: "succeeded", approved_amount: 10 },
  ]);
  assert.equal(map.get("o1"), 35.25);
  assert.equal(map.get("o2"), 10);
});

test("order-revenue-metrics: all admin summary, finance, reports, dashboard, and agents routes converge on the single bridge", () => {
  const consumers = [
    "app/api/admin/dashboard/summary/route.ts",
    "app/api/admin/finance/summary/route.ts",
    "lib/reports/business-reports.ts",
    "app/api/admin/agents/route.ts",
    "components/admin/dashboard/admin-dashboard-types.ts",
    "components/admin/dashboard/admin-dashboard-loader.ts",
    "hooks/admin/useAdminDashboard.ts",
    "lib/admin/finance-cost.ts",
  ];

  for (const rel of consumers) {
    const src = read(rel);
    assert.ok(
      src.includes("@/lib/reports/order-revenue-metrics") || src.includes("getEffectiveOrderNetAmount"),
      `${rel} must consume the unified order-revenue-metrics bridge`
    );
  }

  // 确保旧平行状态口径已被清理
  const reports = read("lib/reports/business-reports.ts");
  assert.match(reports, /isClosedOrderStatus/);
  assert.match(reports, /isEffectivePaidOrder/);
  assert.match(reports, /getEffectiveOrderNetAmount/);
  assert.doesNotMatch(reports, /const CLOSED_ORDER_STATUSES = new Set\(\["cancelled", "failed", "refunded"\]\)/);

  const dashboardSeries = read("app/api/admin/dashboard/series/route.ts");
  assert.match(dashboardSeries, /refunded_amount/);
});
