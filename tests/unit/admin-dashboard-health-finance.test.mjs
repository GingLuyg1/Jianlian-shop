import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { dashboardFixture, loadDashboardUi } from "../helpers/admin-dashboard-ui-harness.mjs";
import { buildDashboardStatuses, currentDashboardStatus, retainLastSuccess } from "../../lib/admin/dashboard-health.ts";

const checkedAt = "2026-10-10T08:00:00.000Z";
const ok = (payload) => ({ status: "fulfilled", value: { payload, receivedAt: checkedAt } });
const failed = { status: "rejected", reason: new Error("offline") };
const signals = {
  readiness: ok({
    status: "ready",
    codeChecks: { unifiedCallbackRoute: true, completePaymentService: true, reconciliationRecoveryUsesCompletePayment: true },
    tableChecks: { payment_callback_logs: { ok: true }, payment_reconciliations: { ok: true } },
    coreDatabase: { ok: true, checks: { completeOrderRpc: true, completePaymentSessionRpc: true, completeRechargeRpc: true } },
  }),
  version: ok({ checked_at: checkedAt, version: { short_commit_sha: "abc1234" }, database: { status: "ok", database_reachable: true } }),
  series: { checkedAt, auditReadable: true, auditCheckedAt: checkedAt },
  deliveryFailed: false,
  refreshFailed: false,
};
const byName = (rows, label) => rows.find((row) => row.label === label);

test("incomplete delivery results cannot prove health", () => {
  const rows = buildDashboardStatuses({ ...signals, series: { ...signals.series, deliveriesTruncated: true } });
  const status = byName(rows, "自动发货异常检查");
  assert.equal(status.value, "数据不完整");
  assert.equal(status.lastSuccessAt, null);
});

test("successful probes expire and failed checks retain only previous successes", () => {
  const first = buildDashboardStatuses(signals);
  assert.equal(first.length, 10);
  for (const row of first) {
    assert.equal(row.value, "正常");
    assert.equal(row.lastSuccessAt, checkedAt);
    assert.equal(currentDashboardStatus(row, Date.parse(checkedAt) + 180_000), "已过期");
  }
  const offline = buildDashboardStatuses({ readiness: failed, version: failed, series: null, refreshFailed: true, deliveryFailed: null });
  assert.ok(offline.every((row) => row.value === "异常" && row.lastSuccessAt === null));
  assert.ok(retainLastSuccess(offline, first).every((row) => row.value === "异常" && row.lastSuccessAt === checkedAt));
});

test("missing readiness fields, access limits, failed and incomplete reads do not turn green", () => {
  const rows = buildDashboardStatuses({
    readiness: ok({ status: "partial", tableChecks: { payment_callback_logs: { ok: false } } }),
    version: ok({ checked_at: checkedAt, database: { status: "blocked" }, version: { short_commit_sha: "unknown" } }),
    series: { checkedAt, auditReadable: null, truncated: true },
    deliveryFailed: true,
    refreshFailed: false,
  });
  assert.equal(byName(rows, "支付平台接入").value, "部分配置");
  assert.equal(byName(rows, "审计日志读取").value, "无权限");
  assert.equal(byName(rows, "看板数据刷新").value, "数据不完整");
  for (const name of ["当前部署版本", "订单支付事务", "充值入账事务"]) assert.equal(byName(rows, name).value, "未知");
  for (const name of ["支付回调就绪检查", "自动发货异常检查", "数据库连接"]) assert.equal(byName(rows, name).value, "异常");
  assert.ok(rows.every((row) => row.lastSuccessAt === null));
  const partial = buildDashboardStatuses({ ...signals, refreshFailed: true, series: { ...signals.series, auditReadable: false } });
  assert.equal(byName(partial, "看板数据刷新").value, "异常");
  assert.equal(byName(partial, "审计日志读取").value, "异常");
});

function render(orders, recharges = []) {
  const data = dashboardFixture();
  Object.assign(data.rawSeries, { orders, recharges });
  const date = new Date(checkedAt);
  const ui = loadDashboardUi([data, false, "", "7", { preset: "today", from: date, to: date }, null, null]);
  return renderToStaticMarkup(ui.default());
}

const order = { ...dashboardFixture().recentOrders[0], payment_method: "wechat" };
test("synthetic same-period data reproduces the wrong all-order average and verifies paid-only net revenue", () => {
  // Synthetic figures chosen to reproduce both rounded averages, not production counts.
  const orders = [
    ...Array.from({ length: 50 }, (_, i) => ({ ...order, id: "closed" + i, status: "cancelled" })),
    ...Array.from({ length: 35 }, (_, i) => ({ ...order, id: "paid" + i, total_amount: 96 })),
    { ...order, id: "balance", total_amount: 100, payment_method: "balance" },
    { ...order, id: "partial", total_amount: 3, payment_status: "partially_refunded", refunded_amount: 0.72 },
    { ...order, id: "previous", created_at: "2026-10-09T15:59:59Z" },
  ];
  assert.equal((3462.28 / 87).toFixed(2), "39.80");
  const html = render(orders, [{ ...dashboardFixture().recentRecharges[0], status: "paid", credited_amount: 60 }]);
  assert.match(html, /客单价 ¥93\.58 · 成交 37 笔/);
  assert.match(html, /去重实收现金流入[^]*?¥3422\.28[^]*?GMV ¥3462\.28 − 余额支付 ¥100\.00 \+ 成功充值 ¥60\.00/);
});

test("zero successful orders have no average and do not fabricate cash received", () => {
  const html = render([{ ...order, payment_status: "unpaid", status: "pending_payment" }]);
  assert.match(html, /客单价 — · 成交 0 笔/);
  assert.match(html, /去重实收现金流入[^]*?¥0\.00/);
});

test("series probe uses super-admin-only read without sending log content, and both finance views show the deduction", () => {
  const series = readFileSync("app/api/admin/dashboard/series/route.ts", "utf8");
  assert.match(series, /payment_status,payment_method/);
  assert.match(series, /adminAuthorization\?\.admin_level === "super_admin"[^]*?from\("admin_audit_logs"\)\.select\("id", \{ head: true \}\)/);
  const finance = readFileSync("app/admin/finance/page.tsx", "utf8");
  assert.match(finance, /GMV .*− 余额支付 \{formatMoney\(metrics.balancePaidAmount\)\} \+ 成功充值/);
});
