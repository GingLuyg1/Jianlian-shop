import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Batch 6: order drawer supports undelivered addon full refund, guest snpay/external refund, logistics mail warning, and non-closing manual delivery", () => {
  const drawer = read("components/admin/orders/AdminOrderDetailDrawer.tsx");
  assert.match(drawer, /hasAnyDelivered/);
  assert.match(drawer, /canRefundToBalance/);
  assert.match(drawer, /disabled=\{refundSubmitting \|\| !canRefundToBalance\}/);
  assert.match(drawer, /但买家通知邮件发送未完成/);
  assert.match(drawer, /await Promise\.all\(\[onRefresh\(\), loadRelations\(\)\]\);/);
  assert.match(drawer, /刷新状态/);

  const fulfillment = read("components/admin/orders/OrderFulfillmentPanel.tsx");
  assert.match(fulfillment, /result\?\.orderCompleted \? "（订单已全部完成）" : "（仍有其他待交付项）"/);
  assert.match(fulfillment, /timeZone:\s*"Asia\/Shanghai"/);
});

test("Batch 6: referrals & agents guard high-risk actions, dashboard removes fake placeholder card, pagination/cleanup fixes", () => {
  const referrals = read("app/admin/referrals/page.tsx");
  assert.match(referrals, /确定立即执行到期成熟任务吗/);
  assert.match(referrals, /确定封禁该推广关系并取消其所有未提现佣金吗/);
  assert.match(referrals, /确定对返佣记录执行/);
  assert.match(referrals, /timeZone:\s*"Asia\/Shanghai"/);

  const agents = read("app/admin/agents/page.tsx");
  assert.match(agents, /确定要拒绝商户/);
  assert.match(agents, /确定要从白名单中移除 IP/);

  const dashboard = read("components/admin/dashboard/AdminDashboardSections.tsx");
  assert.doesNotMatch(dashboard, /分销预留位/);
  assert.match(dashboard, /distributionStats/);
  assert.match(dashboard, /href="\/admin\/agents"/);

  const dashboardHook = read("hooks/admin/useAdminDashboard.ts");
  assert.doesNotMatch(dashboardHook, /distributionOrders:\s*0,/);
  assert.doesNotMatch(dashboardHook, /distributionAmount:\s*0,/);

  const productsPage = read("app/admin/products/page.tsx");
  assert.doesNotMatch(productsPage, /products\.length < productPageSize/);
  assert.doesNotMatch(productsPage, /onSupplierStockSync/);

  const productTable = read("components/admin/products/AdminProductTable.tsx");
  assert.doesNotMatch(productTable, /onSupplierStockSync/);

  const refundsPage = read("app/admin/refunds/page.tsx");
  assert.match(refundsPage, /Math\.min\(Math\.max\(1,\s*pagination\.totalPages\),\s*value \+ 1\)/);
  assert.doesNotMatch(refundsPage, /const QUICK_STATUS_PILLS/);

  const consistency = read("components/admin/system/DataConsistencyClient.tsx");
  assert.match(consistency, /setSelected\(item\);\s*setNote\(""\)/);
  assert.match(consistency, /已复制业务编号/);

  const dbStatus = read("components/admin/system/DatabaseStatusClient.tsx");
  assert.match(dbStatus, /timeZone:\s*"Asia\/Shanghai"/);

  const inventory = read("app/admin/inventory/page.tsx");
  assert.match(inventory, /商品列表加载失败，请刷新重试/);
});
