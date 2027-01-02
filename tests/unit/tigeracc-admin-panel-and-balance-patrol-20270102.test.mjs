import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("TigerAcc admin API and bindings enforce super-admin auth, rate limit, audit log, low-balance alert, and safe unbind", () => {
  const api = read("app/api/admin/suppliers/tigeracc/route.ts");
  assert.match(api, /getServerSuperAdminContext/);
  assert.match(api, /Cache-Control.*no-store/);
  assert.match(api, /TIGERACC_LOW_BALANCE_THRESHOLD_CNY/);
  assert.match(api, /notifySupplierInsufficientBalance/);
  assert.match(api, /isTigeraccAutoPurchaseEnabled/);
  assert.match(api, /parseTigeraccMaxOrderCostCny/);

  const bindApi = read("app/api/admin/suppliers/tigeracc/bindings/[productId]/route.ts");
  assert.match(bindApi, /getServerSuperAdminContext/);
  assert.match(bindApi, /checkRateLimit\("admin_write"/);
  assert.match(bindApi, /writeAdminAuditLog/);
  assert.match(bindApi, /bind_tigeracc_supplier/);
  assert.match(bindApi, /unbind_tigeracc_supplier/);
  assert.match(bindApi, /supplier !== "tigeracc"/);
  assert.match(bindApi, /supplier_sku:\s*supplierSkuId \|\| null/);
  assert.match(bindApi, /supplier_sku_id:\s*supplierSkuId \|\| null/);
});

test("Admin suppliers UI registers TigerAcc across registry, workspace error hint, binding sheet, and fields component", () => {
  const registry = read("components/admin/suppliers/supplier-ui-registry.ts");
  assert.match(registry, /code:\s*"tigeracc"/);
  assert.match(registry, /adminEndpoint:\s*"\/api\/admin\/suppliers\/tigeracc"/);

  const workspace = read("components/admin/suppliers/AdminSuppliersWorkspace.tsx");
  assert.match(workspace, /error\.code\?\.includes\("TIGERACC"\)/);
  assert.match(workspace, /TIGERACC_API_KEY/);

  const sheet = read("components/admin/suppliers/AdminSupplierBindingSheet.tsx");
  assert.match(sheet, /import TigeraccSkuBindingFields/);
  assert.match(sheet, /code === "tigeracc"/);
  assert.match(sheet, /value:\s*"tigeracc"/);
  assert.match(sheet, /<TigeraccSkuBindingFields/);

  const fields = read("components/admin/suppliers/TigeraccSkuBindingFields.tsx");
  assert.match(fields, /\/api\/admin\/suppliers\/tigeracc\?resource=products/);
  assert.match(fields, /\/api\/admin\/suppliers\/tigeracc\/bindings\//);
  assert.match(fields, /supplier_auto_purchase_enabled/);
});

test("Telegram scheduled balance patrol accepts x-internal-job-secret and checks all 8 active suppliers", () => {
  const route = read("app/api/internal/telegram/scheduled/route.ts");
  assert.match(route, /request\.headers\.get\("x-internal-secret"\)/);
  assert.match(route, /request\.headers\.get\("x-internal-job-secret"\)/);
  assert.match(route, /verifyInternalSecret/);

  const ops = read("lib/notifications/telegram-bot-ops.ts");
  for (const label of [
    "滴滴批发网",
    "星选AI",
    "下木供应链",
    "Bitrefill",
    "5SIM 全球接码",
    "5mail API 接码",
    "老虎网",
    "eSIM Access（红茶）",
  ]) {
    assert.match(ops, new RegExp(label));
  }
  assert.match(ops, /TIGERACC_LOW_BALANCE_THRESHOLD_CNY/);
  assert.match(ops, /parseEsimaccessLowBalanceThresholdUsd/);

  const monitor = read("lib/notifications/telegram-ops-monitor.ts");
  assert.match(monitor, /\$\{suppliers\.length\} 家上游供应商余额/);
  assert.doesNotMatch(monitor, /5 家上游供应商余额/);
});

test("release_order_inventory stock sync migration is transactional, idempotent, preserves security attributes, and guards ACLs", () => {
  const sql = read("supabase/migrations/20270102202000_release_order_inventory_stock_sync.sql");
  assert.match(sql, /^begin;/m);
  assert.match(sql, /^commit;/m);
  assert.match(sql, /set local lock_timeout = '5s';/);
  assert.match(sql, /set local statement_timeout = '60s';/);
  assert.match(sql, /STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1/);
  assert.match(sql, /sync_product_available_stock/);
  assert.match(sql, /proacl is not distinct from v_acl/);
  assert.match(sql, /prosecdef = v_secdef/);
  assert.match(sql, /proconfig is not distinct from v_config/);
  assert.match(sql, /has_function_privilege\('anon'/);
  assert.match(sql, /has_function_privilege\('authenticated'/);
  assert.match(sql, /has_function_privilege\('service_role'/);
});
