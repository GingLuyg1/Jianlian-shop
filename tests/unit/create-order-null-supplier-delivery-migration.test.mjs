import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const migration = read("supabase/migrations/20261214093000_fix_create_order_null_supplier_delivery_guard.sql");
const dajuOrigin = read("supabase/migrations/20260810120000_daju_supplier_fulfillment_v1.sql");

test("NULL supplier_delivery migration anchors match the exact Daju SKU predicate", () => {
  assert.match(migration, /^begin;/m);
  assert.match(migration, /^commit;\s*$/m);
  assert.match(migration, /_create_order_with_item_core/);
  assert.match(migration, /create_order_with_item/);

  // Verify exact legacy predicate exists in 20260810120000_daju_supplier_fulfillment_v1.sql
  assert.ok(
    dajuOrigin.includes("coalesce(v_sku.metadata->>''fulfillment_source'', v_product.metadata->>''fulfillment_source'') = ''supplier''")
  );
  assert.ok(
    dajuOrigin.includes("coalesce(v_sku.metadata->>''supplier'', v_product.metadata->>''supplier'') = ''daju''")
  );

  // Verify migration replaces both with empty-string fallback inside coalesce(...)
  assert.ok(
    migration.includes("coalesce(v_sku.metadata->>''fulfillment_source'', v_product.metadata->>''fulfillment_source'', '''') = ''supplier''")
  );
  assert.ok(
    migration.includes("coalesce(v_sku.metadata->>''supplier'', v_product.metadata->>''supplier'', '''') = ''daju''")
  );
});
