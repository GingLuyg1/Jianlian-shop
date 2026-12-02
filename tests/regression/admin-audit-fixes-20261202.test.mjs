import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function file(path) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

test("admin delivery attention queues include legacy automatic types and inventory failures", () => {
  const queries = file("lib/orders/order-queries.ts");
  const dashboard = file("app/admin/page.tsx");

  assert.match(queries, /\.in\("attention_deliveries\.delivery_type", \["automatic", "auto_delivery"\]\)/);
  assert.match(queries, /failure_reason\.ilike\.%库存%/);
  assert.match(queries, /failure_reason\.ilike\.%inventory%/);
  assert.match(queries, /foreignTable: "attention_deliveries"/);

  assert.match(dashboard, /new Set\(\["automatic", "auto_delivery"\]\)/);
  assert.match(dashboard, /isAutomaticDeliveryType\(row\.delivery_type\)/);
  assert.match(dashboard, /isInventoryShortageFailure\(row\.failure_reason\)/);
});

test("admin orders expose expired status filtering", () => {
  const page = file("app/admin/orders/page.tsx");
  assert.match(page, /<option value="expired">已过期<\/option>/);
});

test("dashboard product metrics use full result counts instead of the loaded page length", () => {
  const dashboard = file("app/admin/page.tsx");
  assert.match(dashboard, /const productCount = productsResult\.status === "fulfilled" \? productsResult\.value\.count : null/);
  assert.match(dashboard, /const activeProductCount = activeProductsResult\.status === "fulfilled" \? activeProductsResult\.value\.count : null/);
  assert.match(dashboard, /value: productCount \?\? FAILED/);
  assert.match(dashboard, /value: lowStockCount \?\? FAILED/);
  assert.doesNotMatch(dashboard, /label: "商品总数"[\s\S]{0,160}value: products \? products\.length/);
});

test("legal writes require super admin and publishing is a single transaction RPC", () => {
  const route = file("app/api/admin/legal/route.ts");
  const migration = file("supabase/migrations/20261202160000_legal_document_atomic_publish.sql");
  const postBlock = route.slice(route.indexOf("export async function POST"));
  const publishBlock = postBlock.slice(postBlock.indexOf('if (action === "publish")'), postBlock.indexOf('if (action === "archive")'));

  assert.match(route, /export async function GET[\s\S]*getServerAdminContext\(\)/);
  assert.match(postBlock, /getServerSuperAdminContext\(\)/);
  assert.match(publishBlock, /\.rpc\("publish_legal_document_atomic"/);
  assert.doesNotMatch(publishBlock, /\.from\("legal_documents"\)[\s\S]*\.update\(/);

  assert.match(migration, /^-- DO NOT EXECUTE WITHOUT SEPARATE PRODUCTION AUTHORIZATION/m);
  assert.match(migration, /create or replace function public\.publish_legal_document_atomic/);
  assert.match(migration, /security definer/);
  assert.match(migration, /public\.is_super_admin\(p_admin_id\)/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /for update/);
  assert.match(migration, /set status = 'archived'[\s\S]*set status = 'published'/);
  assert.match(migration, /revoke all on function public\.publish_legal_document_atomic\(uuid, uuid, text\) from public, anon, authenticated/);
  assert.match(migration, /grant execute on function public\.publish_legal_document_atomic\(uuid, uuid, text\) to service_role/);
});
