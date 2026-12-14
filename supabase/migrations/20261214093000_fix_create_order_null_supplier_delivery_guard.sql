-- ============================================================================
-- 2026-12-14 Fix SQL three-valued NULL trap in create_order_with_item /
-- _create_order_with_item_core when SKU & Product metadata omit
-- `fulfillment_source` / `supplier` (incident: JL202612140115025527).
--
-- Root cause:
--   In the `if p_sku_id is not null then` branch introduced by
--   20260810120000_daju_supplier_fulfillment_v1.sql:
--     v_supplier_delivery := v_auto_delivery
--       and coalesce(v_sku.metadata->>'fulfillment_source', v_product.metadata->>'fulfillment_source') = 'supplier'
--       and coalesce(v_sku.metadata->>'supplier', v_product.metadata->>'supplier') = 'daju';
--   When BOTH sku.metadata and product.metadata lack `fulfillment_source`
--   (e.g. local digital SKUs with `metadata = '{}'` such as
--   `antigravity-24h-qr-pass` and `gemini-gmail-fix-guide`), coalesce(...)
--   returns NULL, so `v_supplier_delivery` becomes NULL, and
--   `if v_auto_delivery and not v_supplier_delivery then` evaluates to NULL
--   (FALSE) — skipping digital_inventory reservation at order creation and
--   causing post-payment auto-delivery to fail with
--   `reserved SKU digital inventory is insufficient`.
--
-- Fix:
--   Add `''` fallback inside both `coalesce(...)` calls (matching the
--   non-SKU `else` branch) so `v_supplier_delivery` is always strictly
--   boolean (`true` or `false`), never NULL.
--
-- Safety:
--   Forward-only, transactional, idempotent, preserves signatures /
--   SECURITY DEFINER / search_path / ACLs, zero business data writes.
-- ============================================================================

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $fix_null_supplier_delivery$
declare
  v_rec record;
  v_def text;
  v_patched text;
  v_after_acl aclitem[];
  v_after_secdef boolean;
  v_after_config text[];
  v_old_fs text := 'coalesce(v_sku.metadata->>''fulfillment_source'', v_product.metadata->>''fulfillment_source'') = ''supplier''';
  v_new_fs text := 'coalesce(v_sku.metadata->>''fulfillment_source'', v_product.metadata->>''fulfillment_source'', '''') = ''supplier''';
  v_old_sup text := 'coalesce(v_sku.metadata->>''supplier'', v_product.metadata->>''supplier'') = ''daju''';
  v_new_sup text := 'coalesce(v_sku.metadata->>''supplier'', v_product.metadata->>''supplier'', '''') = ''daju''';
  v_patched_count integer := 0;
begin
  for v_rec in
    select p.oid, p.oid::regprocedure as sig, p.proacl, p.prosecdef, p.proconfig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('_create_order_with_item_core', 'create_order_with_item')
    order by p.proname, p.oid
  loop
    select replace(pg_get_functiondef(v_rec.oid), E'\r\n', E'\n') into v_def;

    -- Already patched
    if position(v_new_fs in v_def) > 0 and position(v_new_sup in v_def) > 0 then
      v_patched_count := v_patched_count + 1;
      continue;
    end if;

    -- Skip wrapper overloads that don't contain the Daju predicate
    if position(v_old_fs in v_def) = 0 and position(v_old_sup in v_def) = 0 then
      continue;
    end if;

    if position(v_old_fs in v_def) = 0 or position(v_old_sup in v_def) = 0 then
      raise exception 'NULL_SUPPLIER_DELIVERY_ANCHOR_PARTIAL: %', v_rec.sig;
    end if;

    v_patched := replace(replace(v_def, v_old_fs, v_new_fs), v_old_sup, v_new_sup);
    execute v_patched;

    select proacl, prosecdef, proconfig
      into v_after_acl, v_after_secdef, v_after_config
    from pg_proc where oid = v_rec.oid;

    if v_after_acl is distinct from v_rec.proacl
       or v_after_secdef is distinct from v_rec.prosecdef
       or v_after_config is distinct from v_rec.proconfig then
      raise exception 'NULL_SUPPLIER_DELIVERY_POSTCHECK_FAILED: %', v_rec.sig;
    end if;

    v_patched_count := v_patched_count + 1;
  end loop;

  if v_patched_count = 0 then
    raise exception 'NULL_SUPPLIER_DELIVERY_TARGET_NOT_FOUND';
  end if;
end
$fix_null_supplier_delivery$;

commit;
