-- Forward-only:
-- 1) Replace SQLSTATE 40001 (serialization_failure) with P0001 on SKU_WORKSPACE_STALE
--    in public.admin_save_product_sku_workspace so PostgREST does not retry stale optimistic
--    locks for ~128s until Nginx returns 504 Gateway Timeout.
-- 2) Extend public.admin_evaluate_product_sku_activation to recognize all active suppliers
--    (daju, bitrefill, didipifa, kuajingzy, xingxuan) in alignment with
--    lib/products/sku-activation-readiness.mjs.
-- Schema/data neutral at install time. Do not execute without Production authorization.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

create or replace function public.admin_evaluate_product_sku_activation(
  p_product_delivery_type text,
  p_sku_delivery_type text,
  p_stock integer,
  p_metadata jsonb,
  p_local_available_count bigint
) returns jsonb
language plpgsql stable security invoker set search_path = pg_catalog
as $function$
declare
  v_metadata jsonb := case when jsonb_typeof(coalesce(p_metadata, '{}'::jsonb)) = 'object'
    then coalesce(p_metadata, '{}'::jsonb) else '{}'::jsonb end;
  v_effective_delivery_type text := coalesce(nullif(p_sku_delivery_type, ''), nullif(p_product_delivery_type, ''), 'manual');
  v_supplier_requested boolean;
  v_supplier text;
  v_binding_complete boolean := false;
  v_snapshot bigint;
  v_snapshot_valid boolean := false;
  v_last_success_valid boolean := false;
  v_last_success_at timestamptz;
  v_supplier_ready boolean := false;
  v_exact_supplier_ready boolean := false;
  v_boolean_supplier_ready boolean := false;
  v_snapshot_supplier_ready boolean := false;
  v_local_inventory_ready boolean := false;
  v_trusted_source boolean := false;
  v_reasons jsonb := '[]'::jsonb;
  v_mapping jsonb;
  v_cost_text text;
  v_product_id_text text;
  v_supplier_sku_text text;
  v_product_id_numeric numeric;
  v_snapshot_numeric numeric;
  v_product_id_valid boolean := false;
  v_supplier_sku_valid boolean := false;
  v_mapping_valid boolean := false;
  v_cost_valid boolean := false;
  v_auto_purchase_enabled boolean := true;
begin
  if v_effective_delivery_type <> 'automatic' then
    return jsonb_build_object(
      'ready', true, 'reasons', '[]'::jsonb, 'source', 'not_required',
      'stock', greatest(coalesce(p_stock, 0), 0),
      'local_available_count', greatest(coalesce(p_local_available_count, 0), 0),
      'inventory_state', v_metadata->>'inventory_state'
    );
  end if;

  v_supplier_requested := coalesce(v_metadata->>'fulfillment_source', '') = 'supplier';
  v_supplier := lower(btrim(coalesce(v_metadata->>'supplier', '')));
  v_mapping := case when not (v_metadata ? 'supplier_inputs_mapping') then '{}'::jsonb
    else v_metadata->'supplier_inputs_mapping' end;
  v_cost_text := btrim(coalesce(v_metadata->>'supplier_max_unit_cost', ''));
  v_product_id_text := btrim(coalesce(v_metadata->>'supplier_product_id', ''));
  v_supplier_sku_text := btrim(coalesce(nullif(v_metadata->>'supplier_sku', ''), v_metadata->>'supplier_sku_id', ''));
  v_auto_purchase_enabled := coalesce(v_metadata->'supplier_auto_purchase_enabled', 'true'::jsonb) <> 'false'::jsonb;

  if jsonb_typeof(v_metadata->'supplier_product_id') = 'number' then
    v_product_id_numeric := (v_metadata->'supplier_product_id')::numeric;
    v_product_id_valid := v_product_id_numeric > 0
      and v_product_id_numeric <= 9007199254740991
      and trunc(v_product_id_numeric) = v_product_id_numeric;
  end if;
  v_supplier_sku_valid :=
    not (v_metadata ? 'supplier_sku')
    or jsonb_typeof(v_metadata->'supplier_sku') = 'null'
    or (jsonb_typeof(v_metadata->'supplier_sku') = 'string'
        and length(btrim(v_metadata->>'supplier_sku')) between 1 and 200);
  if jsonb_typeof(v_mapping) = 'object' then
    v_mapping_valid := not exists (
      select 1 from jsonb_each(v_mapping) as mapping_entry(key,value)
      where mapping_entry.key !~ '^[a-zA-Z][a-zA-Z0-9_]{0,79}$'
        or jsonb_typeof(mapping_entry.value) <> 'string'
        or mapping_entry.value #>> '{}' not in
          ('customer_email','customer_name','customer_phone','customer_note')
    );
  end if;
  if v_cost_text ~ '^(0|[1-9][0-9]*)(\.[0-9]{1,6})?$' then
    v_cost_valid := v_cost_text::numeric > 0;
  end if;

  v_binding_complete := v_supplier_requested and (
    (v_supplier = 'daju' and v_product_id_valid and v_supplier_sku_valid
      and v_mapping_valid and v_cost_valid)
    or (v_supplier = 'bitrefill'
      and length(v_product_id_text) between 1 and 200
      and (
        (jsonb_typeof(v_metadata->'supplier_sku') = 'string'
         and length(btrim(v_metadata->>'supplier_sku')) between 1 and 200
         and v_mapping_valid and v_cost_valid)
        or (v_auto_purchase_enabled and length(v_product_id_text) > 0)
      ))
    or (v_supplier = 'didipifa'
      and v_product_id_text ~ '^[1-9][0-9]{0,11}$'
      and v_cost_valid
      and v_auto_purchase_enabled)
    or (v_supplier = 'kuajingzy'
      and length(v_product_id_text) between 1 and 200
      and v_cost_valid
      and v_auto_purchase_enabled)
    or (v_supplier = 'xingxuan'
      and length(v_product_id_text) between 1 and 200
      and length(v_supplier_sku_text) between 1 and 200
      and v_cost_valid
      and v_auto_purchase_enabled)
  );

  if jsonb_typeof(v_metadata->'supplier_stock_snapshot') = 'number' then
    v_snapshot_numeric := (v_metadata->'supplier_stock_snapshot')::numeric;
    if v_snapshot_numeric > 0 and v_snapshot_numeric <= 9007199254740991
       and trunc(v_snapshot_numeric) = v_snapshot_numeric then
      v_snapshot := v_snapshot_numeric::bigint;
      v_snapshot_valid := true;
    end if;
  end if;
  if jsonb_typeof(v_metadata->'supplier_stock_last_success_at') = 'string'
     and (v_metadata->>'supplier_stock_last_success_at')
       ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$' then
    begin
      v_last_success_at := (v_metadata->>'supplier_stock_last_success_at')::timestamptz;
      v_last_success_valid := true;
    exception when others then
      v_last_success_valid := false;
    end;
  end if;

  v_supplier_ready := v_binding_complete and v_snapshot_valid
    and coalesce(v_metadata->>'supplier_stock_sync_status', '') = 'synced'
    and v_last_success_valid
    and coalesce(v_metadata->'supplier_stock_stale', 'false'::jsonb) <> 'true'::jsonb;
  v_exact_supplier_ready := v_supplier = 'daju' and v_supplier_ready
    and v_snapshot = coalesce(p_stock, 0);
  v_boolean_supplier_ready := v_supplier = 'bitrefill' and v_binding_complete
    and v_metadata->'supplier_quantity_known' = 'false'::jsonb
    and coalesce(v_metadata->'supplier_stock_snapshot', 'null'::jsonb) = 'null'::jsonb
    and v_metadata->>'supplier_availability' = 'AVAILABLE'
    and v_metadata->'supplier_available' = 'true'::jsonb
    and coalesce(v_metadata->>'supplier_stock_sync_status', '') = 'synced'
    and v_metadata->'supplier_stock_stale' = 'false'::jsonb
    and v_last_success_valid and v_last_success_at <= now()
    and v_last_success_at > now() - interval '1 hour';
  v_snapshot_supplier_ready := v_supplier in ('didipifa', 'kuajingzy', 'xingxuan', 'bitrefill')
    and v_supplier_ready
    and coalesce(p_stock, 0) > 0;

  v_local_inventory_ready := not v_supplier_requested and coalesce(p_local_available_count, 0) > 0;
  v_trusted_source := v_exact_supplier_ready or v_boolean_supplier_ready or v_snapshot_supplier_ready or v_local_inventory_ready;

  if coalesce(p_stock, 0) <= 0 and not v_boolean_supplier_ready then
    v_reasons := v_reasons || '"ZERO_STOCK"'::jsonb;
  end if;
  if v_supplier_requested then
    if not v_binding_complete then
      v_reasons := v_reasons || '"SUPPLIER_BINDING_INCOMPLETE"'::jsonb;
    elsif not (v_exact_supplier_ready or v_boolean_supplier_ready or v_snapshot_supplier_ready) then
      v_reasons := v_reasons || '"SUPPLIER_STOCK_UNVERIFIED"'::jsonb;
    end if;
  elsif not v_local_inventory_ready then
    v_reasons := v_reasons || '"LOCAL_INVENTORY_EMPTY"'::jsonb;
  end if;
  if not v_trusted_source then v_reasons := v_reasons || '"NO_FULFILLMENT_SOURCE"'::jsonb; end if;
  if coalesce(v_metadata->>'inventory_state', '') = 'requires_verification' and not v_trusted_source then
    v_reasons := v_reasons || '"INVENTORY_REQUIRES_VERIFICATION"'::jsonb;
  end if;
  return jsonb_build_object(
    'ready', jsonb_array_length(v_reasons) = 0, 'reasons', v_reasons,
    'source', case when v_exact_supplier_ready or v_boolean_supplier_ready or v_snapshot_supplier_ready then 'supplier'
      when v_local_inventory_ready then 'local_inventory' else 'none' end,
    'stock', greatest(coalesce(p_stock, 0), 0),
    'local_available_count', greatest(coalesce(p_local_available_count, 0), 0),
    'inventory_state', v_metadata->>'inventory_state'
  );
end
$function$;

revoke all on function public.admin_evaluate_product_sku_activation(text,text,integer,jsonb,bigint)
  from public, anon, authenticated;
grant execute on function public.admin_evaluate_product_sku_activation(text,text,integer,jsonb,bigint)
  to service_role;

-- Patch errcode = '40001' -> 'P0001' inside public.admin_save_product_sku_workspace
-- without altering its signature, lock ordering, metadata guards, or ACL.
do $$
declare
  v_oid oid := to_regprocedure('public.admin_save_product_sku_workspace(uuid,jsonb)');
  v_def text;
  v_patched text;
begin
  if v_oid is null then
    raise exception 'admin_save_product_sku_workspace(uuid,jsonb) not found';
  end if;
  v_def := pg_get_functiondef(v_oid);
  if position('errcode = ''40001'', message = ''SKU_WORKSPACE_STALE''' in v_def) > 0 then
    v_patched := replace(
      v_def,
      'errcode = ''40001'', message = ''SKU_WORKSPACE_STALE''',
      'errcode = ''P0001'', message = ''SKU_WORKSPACE_STALE'''
    );
    execute v_patched;
  end if;
end
$$;

revoke all on function public.admin_save_product_sku_workspace(uuid, jsonb) from public;
revoke all on function public.admin_save_product_sku_workspace(uuid, jsonb) from anon;
revoke all on function public.admin_save_product_sku_workspace(uuid, jsonb) from authenticated;
grant execute on function public.admin_save_product_sku_workspace(uuid, jsonb) to service_role;

commit;
