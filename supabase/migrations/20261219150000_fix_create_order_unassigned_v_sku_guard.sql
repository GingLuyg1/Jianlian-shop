-- ============================================================================
-- 2026-12-19 Fix PL/pgSQL `record "v_sku" is not assigned yet` (SQLSTATE 55000)
-- in public.create_order_with_item when p_sku_id IS NULL (has_skus = false).
--
-- Root cause:
--   20261202150000_xingxuan_didipifa_order_binding_freeze.sql placed
--   `v_sku.metadata` inside a compound `if ... and p_sku_id is not null and ...`
--   expression. In PL/pgSQL, record-field references are resolved against the
--   record variable before SQL short-circuit evaluation; when p_sku_id is null
--   `v_sku` was never assigned by SELECT INTO, raising SQLSTATE 55000.
--
-- Fix:
--   Guard the Xingxuan/Didipifa check with an outer `if p_sku_id is not null then`
--   so `v_sku.*` is only ever referenced inside branches where `v_sku` is assigned.
--
-- Safety:
--   Forward-only, transactional, idempotent, preserves signatures / SECURITY
--   DEFINER / search_path / ACLs, zero business data writes.
-- ============================================================================

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $fix_unassigned_v_sku$
declare
  v_oid oid := to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text)');
  v_def text;
  v_patched text;
  v_before_acl aclitem[];
  v_before_secdef boolean;
  v_before_config text[];
  v_after_acl aclitem[];
  v_after_secdef boolean;
  v_after_config text[];
  v_old_block text := $old$  -- Xingxuan & Didipifa V1: server-side DB metadata binding freeze (never client-supplied)
  if v_kj_metadata->>'supplier' in ('xingxuan', 'didipifa')
     and coalesce((v_kj_metadata->>'supplier_auto_purchase_enabled')::boolean, false) = true
     and p_sku_id is not null
     and v_auto_delivery
     and coalesce(v_kj_metadata->>'fulfillment_source', '') = 'supplier'
     and nullif(btrim(coalesce(v_kj_metadata->>'supplier_product_id', '')), '') is not null
     and (
       v_kj_metadata->>'supplier' <> 'xingxuan'
       or nullif(btrim(coalesce(
            v_kj_metadata->>'supplier_sku',
            coalesce(v_sku.metadata->>'supplier_sku_id', v_product.metadata->>'supplier_sku_id', '')
          )), '') is not null
     ) then
    v_ext_supplier_binding := jsonb_build_object(
      'fulfillment_source', 'supplier',
      'supplier', v_kj_metadata->>'supplier',
      'website_product_id', v_product.id,
      'website_sku_id', v_sku.id,
      'supplier_product_id', btrim(v_kj_metadata->>'supplier_product_id'),
      'supplier_sku', nullif(btrim(coalesce(
        v_kj_metadata->>'supplier_sku',
        coalesce(v_sku.metadata->>'supplier_sku_id', v_product.metadata->>'supplier_sku_id', '')
      )), ''),
      'supplier_sku_id', coalesce(v_sku.metadata->'supplier_sku_id', v_product.metadata->'supplier_sku_id'),
      'supplier_currency', coalesce(nullif(btrim(coalesce(v_kj_metadata->>'supplier_currency', '')), ''), 'CNY'),
      'supplier_max_unit_cost', v_kj_metadata->'supplier_max_unit_cost',
      'supplier_inputs_mapping', coalesce(v_sku.metadata->'supplier_inputs_mapping', v_product.metadata->'supplier_inputs_mapping', '{}'::jsonb),
      'supplier_auto_purchase_enabled', true
    );
    v_supplier_delivery := true;
  end if;$old$;
  v_new_block text := $new$  -- Xingxuan & Didipifa V1: server-side DB metadata binding freeze (never client-supplied)
  if p_sku_id is not null then
    if v_kj_metadata->>'supplier' in ('xingxuan', 'didipifa')
       and coalesce((v_kj_metadata->>'supplier_auto_purchase_enabled')::boolean, false) = true
       and v_auto_delivery
       and coalesce(v_kj_metadata->>'fulfillment_source', '') = 'supplier'
       and nullif(btrim(coalesce(v_kj_metadata->>'supplier_product_id', '')), '') is not null
       and (
         v_kj_metadata->>'supplier' <> 'xingxuan'
         or nullif(btrim(coalesce(
              v_kj_metadata->>'supplier_sku',
              coalesce(v_sku.metadata->>'supplier_sku_id', v_product.metadata->>'supplier_sku_id', '')
            )), '') is not null
       ) then
      v_ext_supplier_binding := jsonb_build_object(
        'fulfillment_source', 'supplier',
        'supplier', v_kj_metadata->>'supplier',
        'website_product_id', v_product.id,
        'website_sku_id', v_sku.id,
        'supplier_product_id', btrim(v_kj_metadata->>'supplier_product_id'),
        'supplier_sku', nullif(btrim(coalesce(
          v_kj_metadata->>'supplier_sku',
          coalesce(v_sku.metadata->>'supplier_sku_id', v_product.metadata->>'supplier_sku_id', '')
        )), ''),
        'supplier_sku_id', coalesce(v_sku.metadata->'supplier_sku_id', v_product.metadata->'supplier_sku_id'),
        'supplier_currency', coalesce(nullif(btrim(coalesce(v_kj_metadata->>'supplier_currency', '')), ''), 'CNY'),
        'supplier_max_unit_cost', v_kj_metadata->'supplier_max_unit_cost',
        'supplier_inputs_mapping', coalesce(v_sku.metadata->'supplier_inputs_mapping', v_product.metadata->'supplier_inputs_mapping', '{}'::jsonb),
        'supplier_auto_purchase_enabled', true
      );
      v_supplier_delivery := true;
    end if;
  end if;$new$;
begin
  if v_oid is null then
    raise exception 'CREATE_ORDER_WITH_ITEM_NOT_FOUND';
  end if;

  select replace(pg_get_functiondef(v_oid), E'\r\n', E'\n'), proacl, prosecdef, proconfig
    into v_def, v_before_acl, v_before_secdef, v_before_config
  from pg_proc
  where oid = v_oid;

  -- Already patched (idempotent)
  if position(v_new_block in v_def) > 0 then
    return;
  end if;

  if position(v_old_block in v_def) = 0 then
    raise exception 'UNASSIGNED_V_SKU_ANCHOR_NOT_FOUND';
  end if;

  v_patched := replace(v_def, v_old_block, v_new_block);
  execute v_patched;

  select proacl, prosecdef, proconfig
    into v_after_acl, v_after_secdef, v_after_config
  from pg_proc where oid = v_oid;

  if v_after_acl is distinct from v_before_acl
     or v_after_secdef is distinct from v_before_secdef
     or v_after_config is distinct from v_before_config then
    raise exception 'UNASSIGNED_V_SKU_POSTCHECK_FAILED';
  end if;
end
$fix_unassigned_v_sku$;

commit;
