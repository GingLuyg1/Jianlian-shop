import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  getEffectiveOrderNetAmount,
  isEffectivePaidOrder,
  summarizeSucceededRefundsByOrder,
} from "../../lib/reports/order-revenue-metrics.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

test("finance overview page clarifies balance deposit delta, refunded GMV, and unconfigured cost filter", () => {
  const src = readFileSync(path.join(REPO_ROOT, "app/admin/finance/page.tsx"), "utf8");

  assert.match(src, /const balanceDepositDelta = Number\(\(summaryData\.rangeRechargeAmount - summaryData\.balancePaidAmount\)\.toFixed\(2\)\);/);
  assert.match(src, /含未消费余额沉淀/);
  assert.match(src, /预存款，不计利润/);
  assert.match(src, /消耗往期余额/);
  assert.match(src, /有效订单 GMV/);
  assert.match(src, /（已扣退款）/);
  assert.match(src, /仅看未填成本 \(/);
  assert.match(src, /点此筛出补填/);
  assert.match(src, /const \[onlyUnconfiguredCost, setOnlyUnconfiguredCost\] = useState\(false\);/);
  assert.match(src, /const \[activeDetailTab, setActiveDetailTab\] = useState<"products" \| "channels" \| "recharge">\("products"\);/);
  assert.match(src, /metrics\.displayedProductList\.map/);
  assert.match(src, /所有已售商品均已填写成本/);
});

test("order revenue metrics accurately deduct full and partial gateway refunds", () => {
  const fullRefunded = {
    id: "ord-full",
    status: "refunded",
    payment_status: "refunded",
    total_amount: 96,
    refunded_amount: 96,
    addon_amount: 0,
  };
  assert.equal(isEffectivePaidOrder(fullRefunded), false);
  assert.equal(getEffectiveOrderNetAmount(fullRefunded), 0);

  const partialRefunded = {
    id: "ord-part",
    status: "completed",
    payment_status: "partially_refunded",
    total_amount: 100,
    refunded_amount: 0,
    addon_amount: 0,
  };
  const refundMap = summarizeSucceededRefundsByOrder([
    { order_id: "ord-part", status: "succeeded", approved_amount: 96 },
  ]);
  assert.equal(isEffectivePaidOrder(partialRefunded, refundMap.get("ord-part")), true);
  assert.equal(getEffectiveOrderNetAmount(partialRefunded, refundMap.get("ord-part")), 4);
});
