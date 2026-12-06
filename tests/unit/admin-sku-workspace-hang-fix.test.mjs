import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  isRetiredStorefrontCategory,
  isRetiredStorefrontProduct,
} from "../../lib/catalog/effective-category-visibility.mjs";

const file = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("SKU workspace route performs fast optimistic-lock preflight before RPC and revalidates cache", () => {
  const route = file("app/api/admin/products/[id]/skus/workspace/route.ts");
  assert.match(route, /normalizePgTimestampToMicros/);
  assert.match(route, /timestampsEqual/);
  const preflightPos = route.indexOf('code: "SKU_WORKSPACE_STALE"');
  const rpcPos = route.indexOf('service.rpc("admin_save_product_sku_workspace"');
  assert.ok(preflightPos > 0 && rpcPos > preflightPos, "stale preflight must execute before RPC");
  assert.match(route, /revalidateProductCache/);
  assert.match(route, /console\.error\("\[AdminSkuWorkspace\] RPC save failed"/);
});

test("SKU workspace client, manager, and products hook handle timeout, stale auto-reload, and error banner", () => {
  const client = file("lib/supabase/admin-catalog.ts");
  assert.match(client, /new AbortController\(\)/);
  assert.match(client, /SKU_WORKSPACE_TIMEOUT/);
  assert.match(client, /response\.status === 504 \|\| response\.status === 502/);

  const manager = file("components/admin/products/AdminProductSkuManager.tsx");
  assert.match(manager, /if \(error\.code === "SKU_WORKSPACE_STALE"\)[\s\S]*?void load\(\);/);

  const hook = file("hooks/admin/useAdminProducts.ts");
  assert.match(hook, /setProductSubmitError\(text\);\s*toast\.error\(text\);/);
});

test("forward-only migration replaces 40001 with P0001 and supports all 5 suppliers with strict ACL", () => {
  const sql = file("supabase/migrations/20261206163500_fix_sku_workspace_40001_and_suppliers.sql");
  const lower = sql.toLowerCase();
  assert.match(sql, /^-- Forward-only:/);
  assert.match(lower, /\bbegin;[\s\S]*\bcommit;/);
  assert.match(lower, /set local lock_timeout = '5s'/);
  assert.match(lower, /set local statement_timeout = '30s'/);
  for (const supplier of ["daju", "bitrefill", "didipifa", "kuajingzy", "xingxuan"]) {
    assert.match(lower, new RegExp(`'${supplier}'`));
  }
  assert.match(sql, /'errcode = ''40001'', message = ''SKU_WORKSPACE_STALE'''/);
  assert.match(sql, /'errcode = ''P0001'', message = ''SKU_WORKSPACE_STALE'''/);
  assert.match(lower, /revoke all on function public\.admin_evaluate_product_sku_activation[\s\S]*from public, anon, authenticated/);
  assert.match(lower, /grant execute on function public\.admin_evaluate_product_sku_activation[\s\S]*to service_role/);
  assert.match(lower, /grant execute on function public\.admin_save_product_sku_workspace\(uuid, jsonb\) to service_role/);
});

test("retired SMS filtering uses strict slug/metadata single source of truth and never hides titles mentioning 接码", () => {
  // Normal account products mentioning 接码 must remain visible
  assert.equal(
    isRetiredStorefrontProduct({
      slug: "gpt-new-mail",
      name: "Chatgpt 微软邮箱 / 2FA（Codex已接码）",
      metadata: { supplier: "didipifa" },
    }),
    false
  );
  assert.equal(
    isRetiredStorefrontCategory({ slug: "codex-accounts", name: "Codex已接码账号" }),
    false
  );

  // Retired sms-code service slugs and metadata categories stay hidden
  assert.equal(isRetiredStorefrontCategory({ slug: "sms-code", name: "短信接码" }), true);
  assert.equal(isRetiredStorefrontCategory({ slug: "sms-codes", name: "SMS" }), true);
  assert.equal(isRetiredStorefrontProduct({ slug: "sms-code", name: "SMS" }), true);
  assert.equal(isRetiredStorefrontProduct({ slug: "sms-code-us", name: "US SMS" }), true);
  assert.equal(
    isRetiredStorefrontProduct({ slug: "legacy-item", name: "Legacy", metadata: { category_slug: "sms-code" } }),
    true
  );

  // Source contracts: single source of truth, no fuzzy name.includes("接码"), server-side exclusion, no dead 404 link
  const visibility = file("lib/catalog/effective-category-visibility.mjs");
  const catalog = file("lib/supabase/admin-catalog.ts");
  const adminProductsApi = file("app/api/admin/catalog/products/route.ts");
  const checkoutHelpers = file("components/checkout/checkout-helpers.ts");

  assert.doesNotMatch(visibility, /includes\("接码"\)/);
  assert.doesNotMatch(catalog, /includes\("接码"\)/);
  assert.match(catalog, /isRetiredStorefrontCategory/);
  assert.match(catalog, /isRetiredStorefrontProduct/);
  assert.match(adminProductsApi, /\.neq\("slug", "sms-code"\)/);
  assert.match(adminProductsApi, /\.not\("slug", "ilike", "sms-code-%"\)/);
  assert.doesNotMatch(checkoutHelpers, /\/products\/sms-code\?country=/);
});
