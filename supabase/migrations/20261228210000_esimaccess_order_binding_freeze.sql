-- Enable eSIM Access ('esimaccess') supplier-bound SKU order binding freeze
-- in public.create_order_with_item and SKU stock restoration on cancel/expiry
-- in public.release_order_inventory.
--
-- IMPORTANT:
-- - DO NOT run automatically without explicit authorization.
-- - Run in Supabase SQL Editor after running the readonly Precheck below.
-- - Forward-only, transactional, idempotent body-only extension.
-- - Preserves exact function signatures, SECURITY DEFINER, search_path, and ACLs.
-- - Never touches historical orders, balances, payment states, or existing suppliers.
--
-- Readonly Precheck:
--   select
--     position('''esimaccess''' in pg_get_functiondef(to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text)'))) > 0 as create_has_esimaccess,
--     position('''esimaccess''' in pg_get_functiondef(to_regprocedure('public.release_order_inventory(uuid,text)'))) > 0 as release_has_esimaccess;
--
-- Readonly Postcheck:
--   select
--     position('''esimaccess''' in pg_get_functiondef(to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text)'))) > 0 as create_ok,
--     position('''esimaccess''' in pg_get_functiondef(to_regprocedure('public.release_order_inventory(uuid,text)'))) > 0 as release_ok,
--     position('STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1' in pg_get_functiondef(to_regprocedure('public.release_order_inventory(uuid,text)'))) > 0 as release_stock_sync_preserved,
--     prosecdef as create_secdef,
--     proconfig as create_proconfig
--   from pg_proc
--   where oid = to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text)');

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $esimaccess_order_binding$
declare
  v_create_oid oid := to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text)');
  v_create_orig text;
  v_create_patched text;
  v_create_acl aclitem[];
  v_create_secdef boolean;
  v_create_config text[];
  v_after_acl aclitem[];
  v_after_secdef boolean;
  v_after_config text[];

  -- Real inventory release function is (uuid, text); (uuid) is only a thin legacy wrapper.
  v_release_oid oid := to_regprocedure('public.release_order_inventory(uuid,text)');
  v_release_orig text;
  v_release_patched text;
  v_release_acl aclitem[];
  v_release_secdef boolean;
  v_release_config text[];
begin
  -- 1. Extend public.create_order_with_item to recognize 'esimaccess' alongside xingxuan/didipifa/fivemail
  if v_create_oid is null then
    raise exception 'ESIMACCESS_CREATE_ORDER_WITH_ITEM_NOT_FOUND';
  end if;

  select replace(pg_get_functiondef(v_create_oid), E'\r\n', E'\n'), proacl, prosecdef, proconfig
    into v_create_orig, v_create_acl, v_create_secdef, v_create_config
  from pg_proc
  where oid = v_create_oid;

  if position('''esimaccess''' in v_create_orig) = 0 then
    v_create_patched := v_create_orig;

    if position('v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''fivemail'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''fivemail'')',
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''fivemail'', ''esimaccess'')'
      );
    elsif position('v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'')',
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''esimaccess'')'
      );
    else
      raise exception 'ESIMACCESS_CREATE_ORDER_ANCHOR_1_MISSING';
    end if;

    if position('not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''fivemail'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''fivemail'')',
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''fivemail'',''esimaccess'')'
      );
    elsif position('not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'')',
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''esimaccess'')'
      );
    end if;

    execute v_create_patched;

    select proacl, prosecdef, proconfig
      into v_after_acl, v_after_secdef, v_after_config
    from pg_proc
    where oid = v_create_oid;

    if v_after_acl is distinct from v_create_acl
       or v_after_secdef is distinct from v_create_secdef
       or v_after_config is distinct from v_create_config then
      raise exception 'ESIMACCESS_CREATE_ORDER_SECURITY_DRIFT';
    end if;
  end if;

  -- 2. Extend public.release_order_inventory(uuid, text) to restore SKU stock on cancel/expiry for 'esimaccess'
  --    while preserving STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1 added in 20261228173000.
  if v_release_oid is null then
    raise exception 'ESIMACCESS_RELEASE_INVENTORY_NOT_FOUND';
  end if;

  select replace(pg_get_functiondef(v_release_oid), E'\r\n', E'\n'), proacl, prosecdef, proconfig
    into v_release_orig, v_release_acl, v_release_secdef, v_release_config
  from pg_proc
  where oid = v_release_oid;

  if position('''esimaccess''' in v_release_orig) = 0 then
    v_release_patched := v_release_orig;

    if position('in (''xingxuan'', ''didipifa'', ''bitrefill'', ''fivemail'')' in v_release_patched) > 0 then
      v_release_patched := replace(
        v_release_patched,
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''fivemail'')',
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''fivemail'', ''esimaccess'')'
      );
    elsif position('in (''xingxuan'', ''didipifa'', ''bitrefill'')' in v_release_patched) > 0 then
      v_release_patched := replace(
        v_release_patched,
        'in (''xingxuan'', ''didipifa'', ''bitrefill'')',
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''esimaccess'')'
      );
    else
      raise exception 'ESIMACCESS_RELEASE_INVENTORY_ANCHOR_MISSING';
    end if;

    execute v_release_patched;

    select proacl, prosecdef, proconfig
      into v_after_acl, v_after_secdef, v_after_config
    from pg_proc
    where oid = v_release_oid;

    if v_after_acl is distinct from v_release_acl
       or v_after_secdef is distinct from v_release_secdef
       or v_after_config is distinct from v_release_config then
      raise exception 'ESIMACCESS_RELEASE_INVENTORY_SECURITY_DRIFT';
    end if;
  end if;
end
$esimaccess_order_binding$;

commit;
