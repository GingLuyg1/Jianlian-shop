import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const file = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("AdminReconciliationPanel renders account column and updated colSpans", () => {
  const ui = file("components/admin/payments/AdminReconciliationPanel.tsx");
  assert.match(ui, /<Th>业务单号（订单 \/ 充值）<\/Th><Th>账号<\/Th><Th>支付渠道<\/Th>/);
  assert.match(ui, /row\.user_email \|\| "—"/);
  assert.match(ui, /placeholder="业务单号（订单号\/充值号） \/ 账号邮箱 \/ 渠道"/);
  assert.match(ui, /\["用户账号", item\.user_email \?\? "—"\]/);
  assert.doesNotMatch(ui, /colSpan=\{8\}/);
  assert.equal((ui.match(/colSpan=\{9\}/g) ?? []).length, 2);
});

test("reconciliation list and detail APIs enrich user_email and support email search", () => {
  const listApi = file("app/api/admin/payments/reconciliations/route.ts");
  const detailApi = file("app/api/admin/payments/reconciliations/[reconciliationId]/route.ts");
  const helper = file("lib/payments/reconciliation-account-enrichment.ts");

  assert.match(listApi, /enrichReconciliationRows\(reader, normalized\)/);
  assert.match(listApi, /enrichReconciliationRows\(reader, hydratedPageRows\)/);
  assert.match(listApi, /resolveSearchBusinessIds\(reader, search\)/);
  assert.match(listApi, /customer_email\.ilike\.%/);
  assert.match(listApi, /user_email\.ilike\.%/);

  assert.match(detailApi, /enrichReconciliationRows\(reader, normalized\)/);

  assert.match(helper, /pickPreferredEmail/);
  assert.match(helper, /resolveGuestContactEmailsByUserIds/);
  assert.match(helper, /sanitizeAdminEmail/);
});

test("production-release.sh keeps ops/current-release symlink synchronized on switch and rollback", () => {
  const script = file("scripts/production-release.sh");
  assert.match(script, /sync_ops_current_release_symlink\(\)/);
  assert.match(script, /ln -sfn -- "\$target" "\$REPO\/ops\/current-release"/);
  assert.match(script, /switch_release\(\)[\s\S]*sync_ops_current_release_symlink "\$target"/);
  assert.match(script, /rollback_release\(\)[\s\S]*sync_ops_current_release_symlink "\$target"/);
  assert.match(script, /restore_previous_release\(\)[\s\S]*sync_ops_current_release_symlink "\$previous"/);
});
