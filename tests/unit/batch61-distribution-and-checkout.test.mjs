import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Batch 6.1: checkout fee breakdown box removed while preserving fee title tooltip and dropdown hint", () => {
  const panel = read("components/checkout/CheckoutPurchasePanel.tsx");
  assert.doesNotMatch(panel, /data-testid="checkout-fee-breakdown"/);
  assert.match(panel, /checkoutFeeSummary/);
  assert.match(panel, /title=\{/);
  assert.match(panel, /submitAmountLabel/);
});

test("Batch 6.1: agent-distribution-metrics aggregates safely without exposing sensitive fields", () => {
  const svc = read("lib/admin/agent-distribution-metrics.ts");
  assert.match(svc, /export function aggregateDistributionMetrics/);
  assert.match(svc, /export async function loadDashboardDistributionSummary/);
  assert.match(svc, /agent_applications/);
  assert.match(svc, /isEffectivePaidOrder/);
  assert.match(svc, /getEffectiveOrderNetAmount/);
  assert.match(svc, /summarizeSucceededRefundsByOrder/);
  assert.match(svc, /extractMetadataCostCny/);
  assert.match(svc, /supplier_fulfillment_requests/);
  assert.match(svc, /product_skus/);
  // Returned order points must stay sanitized (no email/IP/secret/supplier name).
  assert.doesNotMatch(svc, /merchantEmail|appSecret|app_secret|supplierName/);
  // Should never fabricate percentage cost fallback like * 0.72.
  assert.doesNotMatch(svc, /\*\s*0\.72/);
});

test("Batch 6.1: dashboard series route attaches distribution on both agg and fallback paths", () => {
  const route = read("app/api/admin/dashboard/series/route.ts");
  assert.match(route, /loadDashboardDistributionSummary/);
  const returnMatches = route.match(/\bdistribution,/g) ?? [];
  assert.ok(returnMatches.length >= 2, `Expected distribution field in both agg and fallback responses, got ${returnMatches.length}`);
  assert.match(route, /distributionPromise/);
});

test("Batch 6.1: dashboard loader, hook, and sections connect live distributionStats and trend series", () => {
  const types = read("components/admin/dashboard/admin-dashboard-types.ts");
  assert.match(types, /DashboardDistributionSummary/);
  assert.match(types, /distribution\?: DashboardDistributionSummary \| null;/);

  const loader = read("components/admin/dashboard/admin-dashboard-loader.ts");
  const passthroughMatches = loader.match(/distribution:\s*series\?\.distribution \?\? null/g) ?? [];
  assert.equal(passthroughMatches.length, 2, "Both agg and fallback branches must pass through distribution");

  const hook = read("hooks/admin/useAdminDashboard.ts");
  assert.match(hook, /const distributionStats = useMemo/);
  assert.match(hook, /distributionOrders:\s*distByHour\[hour\]\.orders/);
  assert.match(hook, /distributionOrders:\s*dStat\?\.orders \?\? 0/);
  assert.doesNotMatch(hook, /lib\/admin\/agent-distribution-metrics/); // Keep server-only deps out of client bundle.

  const sections = read("components/admin/dashboard/AdminDashboardSections.tsx");
  assert.match(sections, /`\$\{periodLabel\}分销利润`/);
  assert.match(sections, /已开通 API 代理 \$\{distributionStats\.approvedAgentsCount\} 家/);
  assert.match(sections, /distributionStats\.unconfiguredCostOrders > 0 \? "\/admin\/finance" : "\/admin\/agents"/);
  assert.doesNotMatch(sections, /分销预留位|暂未接通/);
});
