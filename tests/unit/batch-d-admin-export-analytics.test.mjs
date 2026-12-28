import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  buildCsvDocument,
  CSV_FILTERED_EXPORT_MAX_ROWS,
  formatOrderItemsSummaryForCsv,
  maskExportEmail,
  sanitizeCsvCell,
} from "../../lib/reports/csv-export.mjs";

const ROOT = process.cwd();
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

test("[Batch D CSV] sanitizeCsvCell & buildCsvDocument neutralize formula injection and enforce BOM + CRLF", () => {
  assert.equal(CSV_FILTERED_EXPORT_MAX_ROWS, 5000);
  // Formula injection payloads
  for (const dangerous of [
    "=CMD|' /C calc'!A0",
    "+1+1",
    "-2*3",
    "@SUM(1+1)",
    "  =1+1",
    "\t=HYPERLINK(\"http://evil\")",
    "\r=1+1",
  ]) {
    const out = sanitizeCsvCell(dangerous);
    assert.ok(out.startsWith("\"'"), `Expected formula neutralized for ${JSON.stringify(dangerous)}, got ${out}`);
    assert.ok(out.endsWith("\""));
  }
  assert.equal(sanitizeCsvCell('a"b'), '"a""b"');
  assert.equal(sanitizeCsvCell(null), '""');
  assert.equal(sanitizeCsvCell(undefined), '""');

  const csv = buildCsvDocument(["单号", "备注"], [["JL001", "=1+1"]]);
  assert.ok(csv.startsWith("\uFEFF"), "CSV must start with UTF-8 BOM");
  assert.ok(csv.includes("\r\n"), "CSV must use CRLF line endings");
  assert.equal(csv, '\uFEFF"单号","备注"\r\n"JL001","\'=1+1"');
});

test("[Batch D CSV] maskExportEmail & formatOrderItemsSummaryForCsv protect PII and omit secrets", () => {
  assert.equal(maskExportEmail("alice@example.com"), "al***@example.com");
  assert.equal(maskExportEmail("ab@example.com"), "a***@example.com");
  assert.equal(maskExportEmail("x@qq.com"), "x***@qq.com");
  assert.equal(maskExportEmail(""), "");
  assert.equal(maskExportEmail(null), "");
  assert.equal(maskExportEmail("not-an-email"), "no***");

  const summary = formatOrderItemsSummaryForCsv([
    { product_name: "Gift Card", sku_title: "500 JPY", quantity: 2, secret: "SHOULD_NOT_APPEAR" },
    { product_name: "SIM", quantity: 1 },
  ]);
  assert.equal(summary, "Gift Card (500 JPY) × 2 | SIM × 1");
  assert.doesNotMatch(summary, /SHOULD_NOT_APPEAR/);
  assert.equal(formatOrderItemsSummaryForCsv([]), "");
});

test("[Batch D Security] orders/refunds/reports CSV exports enforce auth, rate limit, row cap, masking, and audit logs", () => {
  const ordersExport = read("app/api/admin/orders/export/route.ts");
  assert.match(ordersExport, /getServerAdminContext\(\)/);
  assert.match(ordersExport, /checkAdminModulePermission\(admin\.adminAuthorization,\s*"reports\.export"\)/);
  assert.match(ordersExport, /checkRateLimit\("admin_write"/);
  assert.match(ordersExport, /includeRestrictedDeliveryColumns:\s*false/);
  assert.match(ordersExport, /CSV_FILTERED_EXPORT_MAX_ROWS/);
  assert.match(ordersExport, /maskExportEmail\(order\.customer_email\)/);
  assert.match(ordersExport, /writeAdminAuditLog\(/);
  assert.match(ordersExport, /"cache-control":\s*"no-store"/);
  assert.doesNotMatch(ordersExport, /delivery_content|encrypted_content|shipping_address|customer_phone/);

  const refundsExport = read("app/api/admin/refunds/export/route.ts");
  assert.match(refundsExport, /requireApiSuperAdmin\(\)/);
  assert.match(refundsExport, /checkRateLimit\("admin_write"/);
  assert.match(refundsExport, /CSV_FILTERED_EXPORT_MAX_ROWS/);
  assert.match(refundsExport, /maskExportEmail\(item\.userEmail\)/);
  assert.match(refundsExport, /writeAdminAuditLog\(/);
  assert.doesNotMatch(refundsExport, /item\.contactInfo|item\.reviewNote|item\.userVisibleNote|deliverySnapshot/);

  const reportsExport = read("app/api/admin/reports/export/route.ts");
  assert.match(reportsExport, /exportBusinessReportCsvByType\(reader,\s*type,\s*range\)/);
  assert.match(reportsExport, /SUPER_ADMIN_ONLY_EXPORTS/);
  assert.match(reportsExport, /"reports\.export"/);

  const couponsPage = read("app/admin/coupons/page.tsx");
  assert.match(couponsPage, /buildCsvDocument\(headers,\s*csvRows\)/);
});

test("[Batch D Analytics] business-reports upgrades PV/UV, connects behavior_events, masks emails, and drops redundant first-purchase query", () => {
  const reports = read("lib/reports/business-reports.ts");
  assert.doesNotMatch(reports, /尚未接入访问统计时显示未接入/);
  assert.match(reports, /count:\s*"exact",\s*head:\s*true/);
  assert.match(reports, /from\("behavior_events"\)/);
  assert.match(reports, /export async function exportBusinessReportCsvByType/);
  assert.match(reports, /maskExportEmail\(row\.customer_email\)/);
  assert.match(reports, /maskExportEmail\(row\.user_email\)/);
  assert.match(reports, /maskExportEmail\(row\.email\)/);
  assert.doesNotMatch(reports, /returningUserIds/);

  const workspace = read("components/admin/reports/AdminReportsWorkspace.tsx");
  assert.match(workspace, /前台行为漏斗摘要/);
  assert.match(workspace, /href="\/admin\/behavior"/);
  assert.doesNotMatch(workspace, /暂未接入统计/);

  const ordersPage = read("app/admin/orders/page.tsx");
  assert.match(ordersPage, /\/api\/admin\/orders\/export/);
  assert.match(ordersPage, /导出筛选 CSV/);

  const refundsPage = read("app/admin/refunds/page.tsx");
  assert.match(refundsPage, /\/api\/admin\/refunds\/export/);
  assert.match(refundsPage, /导出筛选 CSV/);
});
