-- Enable Xingxuan AI ('xingxuan') and Didipifa ('didipifa') supplier-bound SKU
-- order binding freeze & atomic SKU stock decrement in public.create_order_with_item.
-- Idempotent body-only extension; preserves existing KuajingZY, Bitrefill, Daju,
-- and local digital_inventory flows and never alters RPC signatures or ACLs.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $ext_supplier_freeze$
declare
  target oid := to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text)');
  original text;
  patched text;
begin
  if target is null then
    raise exception 'CREATE_ORDER_WITH_ITEM_NOT_FOUND';
  end if;

  select replace(pg_get_functiondef(target), E'\r\n', E'\n') into original;

  -- Idempotent: already applied
  if position('v_ext_supplier_binding' in original) > 0 then
    return;
  end if;

  patched := original;

  -- 1. Declare v_ext_supplier_binding
  if position('  v_kuajingzy_binding jsonb := null;' in patched) = 0 then
    raise exception 'EXT_SUPPLIER_ANCHOR_1_MISSING';
  end if;
  patched := replace(
    patched,
    '  v_kuajingzy_binding jsonb := null;',
    '  v_kuajingzy_binding jsonb := null;
  v_ext_supplier_binding jsonb := null;'
  );

  -- 2. Recognize Xingxuan / Didipifa supplier-bound SKUs and set v_supplier_delivery := true
  --    so create_order_with_item bypasses local digital_inventory reservation and freezes supplier_binding.
  if position('  -- Bitrefill Live V1: server-side DB metadata binding freeze' in patched) > 0 then
    patched := replace(
      patched,
      '  -- Bitrefill Live V1: server-side DB metadata binding freeze',
      $hook$  -- Xingxuan & Didipifa V1: server-side DB metadata binding freeze (never client-supplied)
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
  end if;

  -- Bitrefill Live V1: server-side DB metadata binding freeze$hook$
    );
  elsif position('  if exists(select 1 from bitrefill_pin_private.sale_authorizations a where a.product_id=p_product_id) and' in patched) > 0 then
    patched := replace(
      patched,
      '  if exists(select 1 from bitrefill_pin_private.sale_authorizations a where a.product_id=p_product_id) and',
      $hook$  -- Xingxuan & Didipifa V1: server-side DB metadata binding freeze (never client-supplied)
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
  end if;

  if exists(select 1 from bitrefill_pin_private.sale_authorizations a where a.product_id=p_product_id) and$hook$
    );
  else
    raise exception 'EXT_SUPPLIER_ANCHOR_2_MISSING';
  end if;

  -- 3. Allow 'xingxuan' and 'didipifa' in the UNKNOWN_SUPPLIER guard
  if position('not in (''kuajingzy'',''daju'',''bitrefill'')' in patched) > 0 then
    patched := replace(
      patched,
      'not in (''kuajingzy'',''daju'',''bitrefill'')',
      'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'')'
    );
  end if;

  -- 4. Decrement product_skus.stock atomically for Xingxuan / Didipifa supplier SKUs
  if position('  if v_kuajingzy_binding is not null or v_bitrefill_live_binding is not null then' in patched) > 0 then
    patched := replace(
      patched,
      '  if v_kuajingzy_binding is not null or v_bitrefill_live_binding is not null then',
      '  if v_kuajingzy_binding is not null or v_bitrefill_live_binding is not null or v_ext_supplier_binding is not null then'
    );
  elsif position('  if v_kuajingzy_binding is not null then' in patched) > 0 then
    patched := replace(
      patched,
      '  if v_kuajingzy_binding is not null then',
      '  if v_kuajingzy_binding is not null or v_ext_supplier_binding is not null then'
    );
  else
    raise exception 'EXT_SUPPLIER_ANCHOR_4_MISSING';
  end if;

  -- 5. Freeze v_ext_supplier_binding onto order_items.product_snapshot->'supplier_binding'
  if position('''supplier_binding'', case when v_kuajingzy_binding is not null then v_kuajingzy_binding ' in patched) = 0 then
    raise exception 'EXT_SUPPLIER_ANCHOR_5_MISSING';
  end if;
  patched := replace(
    patched,
    '''supplier_binding'', case when v_kuajingzy_binding is not null then v_kuajingzy_binding ',
    '''supplier_binding'', case when v_kuajingzy_binding is not null then v_kuajingzy_binding when v_ext_supplier_binding is not null then v_ext_supplier_binding '
  );

  execute patched;
end
$ext_supplier_freeze$;

commit;
