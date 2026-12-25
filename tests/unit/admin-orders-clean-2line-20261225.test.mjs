import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (relPath) => fs.readFileSync(path.join(root, relPath), "utf8");

test("admin orders page renders at most 2 lines in amount column and removes redundant controls", () => {
  const src = read("app/admin/orders/page.tsx");

  // 1. Header drops duplicate 查单工作台 button (already in sidebar & top bar)
  assert.doesNotMatch(src, /href="\/admin\/lookup"/);
  assert.match(src, /重新加载/);

  // 2. Filter bar removes redundant wrapped 重置 button (top bar keeps 清空筛选)
  assert.doesNotMatch(src, /onClick=\{resetFilters\}>重置</);
  assert.match(src, /清空筛选/);

  // 3. Product summary widened to remove dead whitespace gap
  assert.match(src, /max-w-\[320px\] px-3 py-2\.5 align-middle text-slate-700/);
  assert.match(src, /max-w-\[200px\] truncate/);

  // 4. Amount column is strictly <= 2 rows:
  //    - Partial refund shows crossed-out total_amount + netAmount on row 1
  //    - No standalone 3rd-row 实收净额 text element (only kept inside title tooltip)
  //    - Coupon pill and refund pill share a single horizontal flex row
  assert.match(src, /refundSummary\.refundState === "partial"/);
  assert.match(src, /formatMoney\(refundSummary\.netAmount, order\.currency\)/);
  assert.doesNotMatch(src, /<span className="text-\[11px\] font-medium text-emerald-700">\s*实收净额/);
  assert.match(src, /title=\{`\$\{refundSummary\.listRefundTag\} · 实收净额 \$\{formatMoney\(refundSummary\.netAmount, order\.currency\)\}`\}/);
  assert.match(src, /用券 -\{formatMoney\(discountAmount, order\.currency\)\}/);
  assert.match(src, /已退 \{formatMoney\(refundSummary\.refundedAmount, order\.currency\)\}/);
  assert.match(src, /\/admin\/coupons\?search=\$\{encodeURIComponent\(couponCode\)\}/);

  // 5. Status column stays a single clean badge with no stacked sub-label
  assert.doesNotMatch(src, /原单\{getOrderStatusLabel\(orderStatus\)\}/);
  assert.doesNotMatch(src, /<span className="text-\[10px\] text-rose-600">全额退款<\/span>/);
  assert.doesNotMatch(src, /getOrderStatusLabel/);
});
