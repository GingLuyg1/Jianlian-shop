-- Enable Xiamuid ('xiamuid' / 下木供应链) supplier-bound SKU order binding freeze
-- in public._create_order_with_item_core (or legacy 10-arg public.create_order_with_item)
-- and SKU stock restoration on cancel/expiry in public.release_order_inventory(uuid, text).
--
-- IMPORTANT:
-- - DO NOT run automatically without explicit authorization.
-- - Run in Supabase SQL Editor after running the readonly Precheck below.
-- - Forward-only, transactional, idempotent body-only extension.
-- - Preserves exact function signatures, SECURITY DEFINER, search_path, and ACLs.
-- - Compatible with all 4 baseline states (with/without 'esimaccess' or 'fivemail').
-- - Also enforces DB-level supplier_sku requirement for 'xiamuid' alongside 'xingxuan'.
-- - Never touches historical orders, balances, payment states, or existing suppliers.
--
-- Readonly Precheck:
--   with target_fn as (
--     select coalesce(
--       to_regprocedure('public._create_order_with_item_core(uuid,integer,text,text,text,text,jsonb,uuid,text,text)'),
--       to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text)')
--     ) as fn_oid
--   )
--   select
--     fn_oid::regprocedure::text as create_fn_sig,
--     position('''xiamuid''' in pg_get_functiondef(fn_oid)) > 0 as create_has_xiamuid,
--     position('''xiamuid''' in pg_get_functiondef(to_regprocedure('public.release_order_inventory(uuid,text)'))) > 0 as release_has_xiamuid,
--     position('''esimaccess''' in pg_get_functiondef(fn_oid)) > 0 as create_has_esimaccess,
--     position('''fivemail''' in pg_get_functiondef(fn_oid)) > 0 as create_has_fivemail
--   from target_fn;
--
-- Readonly Postcheck:
--   with target_fn as (
--     select coalesce(
--       to_regprocedure('public._create_order_with_item_core(uuid,integer,text,text,text,text,jsonb,uuid,text,text)'),
--       to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text)')
--     ) as fn_oid
--   )
--   select
--     p.oid::regprocedure::text as create_fn_sig,
--     position('''xiamuid''' in pg_get_functiondef(p.oid)) > 0 as create_ok,
--     position('v_kj_metadata->>''supplier'' not in (''xingxuan'', ''xiamuid'')' in pg_get_functiondef(p.oid)) > 0 as create_sku_guard_ok,
--     position('''xiamuid''' in pg_get_functiondef(to_regprocedure('public.release_order_inventory(uuid,text)'))) > 0 as release_ok,
--     position('STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1' in pg_get_functiondef(to_regprocedure('public.release_order_inventory(uuid,text)'))) > 0 as release_stock_sync_preserved,
--     p.prosecdef as create_secdef,
--     p.proconfig as create_proconfig,
--     r.prosecdef as release_secdef,
--     r.proconfig as release_proconfig
--   from target_fn
--   join pg_proc p on p.oid = target_fn.fn_oid
--   join pg_proc r on r.oid = to_regprocedure('public.release_order_inventory(uuid,text)');

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $xiamuid_order_binding$
declare
  v_create_oid oid := coalesce(
    to_regprocedure('public._create_order_with_item_core(uuid,integer,text,text,text,text,jsonb,uuid,text,text)'),
    to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text)')
  );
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
  -- 1. Extend _create_order_with_item_core (or legacy 10-arg create_order_with_item) to recognize 'xiamuid'
  if v_create_oid is null then
    raise exception 'XIAMUID_CREATE_ORDER_WITH_ITEM_NOT_FOUND';
  end if;

  select replace(pg_get_functiondef(v_create_oid), E'\r\n', E'\n'), proacl, prosecdef, proconfig
    into v_create_orig, v_create_acl, v_create_secdef, v_create_config
  from pg_proc
  where oid = v_create_oid;

  if position('''xiamuid''' in v_create_orig) = 0 then
    v_create_patched := v_create_orig;

    if position('v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''fivemail'', ''esimaccess'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''fivemail'', ''esimaccess'')',
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''fivemail'', ''esimaccess'', ''xiamuid'')'
      );
    elsif position('v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''esimaccess'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''esimaccess'')',
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''esimaccess'', ''xiamuid'')'
      );
    elsif position('v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''fivemail'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''fivemail'')',
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''fivemail'', ''xiamuid'')'
      );
    elsif position('v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'')',
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''xiamuid'')'
      );
    else
      raise exception 'XIAMUID_CREATE_ORDER_ANCHOR_1_MISSING';
    end if;

    -- Also enforce DB-level supplier_sku requirement for 'xiamuid' alongside 'xingxuan'
    if position('v_kj_metadata->>''supplier'' <> ''xingxuan''' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'v_kj_metadata->>''supplier'' <> ''xingxuan''',
        'v_kj_metadata->>''supplier'' not in (''xingxuan'', ''xiamuid'')'
      );
    else
      raise exception 'XIAMUID_CREATE_ORDER_SKU_GUARD_ANCHOR_MISSING';
    end if;

    if position('not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''fivemail'',''esimaccess'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''fivemail'',''esimaccess'')',
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''fivemail'',''esimaccess'',''xiamuid'')'
      );
    elsif position('not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''esimaccess'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''esimaccess'')',
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''esimaccess'',''xiamuid'')'
      );
    elsif position('not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''fivemail'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''fivemail'')',
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''fivemail'',''xiamuid'')'
      );
    elsif position('not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'')',
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''xiamuid'')'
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
      raise exception 'XIAMUID_CREATE_ORDER_SECURITY_DRIFT';
    end if;
  end if;

  -- 2. Extend public.release_order_inventory(uuid, text) to restore SKU stock on cancel/expiry for 'xiamuid'
  if v_release_oid is null then
    raise exception 'XIAMUID_RELEASE_INVENTORY_NOT_FOUND';
  end if;

  select replace(pg_get_functiondef(v_release_oid), E'\r\n', E'\n'), proacl, prosecdef, proconfig
    into v_release_orig, v_release_acl, v_release_secdef, v_release_config
  from pg_proc
  where oid = v_release_oid;

  if position('''xiamuid''' in v_release_orig) = 0 then
    v_release_patched := v_release_orig;

    if position('in (''xingxuan'', ''didipifa'', ''bitrefill'', ''fivemail'', ''esimaccess'')' in v_release_patched) > 0 then
      v_release_patched := replace(
        v_release_patched,
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''fivemail'', ''esimaccess'')',
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''fivemail'', ''esimaccess'', ''xiamuid'')'
      );
    elsif position('in (''xingxuan'', ''didipifa'', ''bitrefill'', ''esimaccess'')' in v_release_patched) > 0 then
      v_release_patched := replace(
        v_release_patched,
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''esimaccess'')',
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''esimaccess'', ''xiamuid'')'
      );
    elsif position('in (''xingxuan'', ''didipifa'', ''bitrefill'', ''fivemail'')' in v_release_patched) > 0 then
      v_release_patched := replace(
        v_release_patched,
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''fivemail'')',
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''fivemail'', ''xiamuid'')'
      );
    elsif position('in (''xingxuan'', ''didipifa'', ''bitrefill'')' in v_release_patched) > 0 then
      v_release_patched := replace(
        v_release_patched,
        'in (''xingxuan'', ''didipifa'', ''bitrefill'')',
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''xiamuid'')'
      );
    else
      raise exception 'XIAMUID_RELEASE_INVENTORY_ANCHOR_MISSING';
    end if;

    execute v_release_patched;

    select proacl, prosecdef, proconfig
      into v_after_acl, v_after_secdef, v_after_config
    from pg_proc
    where oid = v_release_oid;

    if v_after_acl is distinct from v_release_acl
       or v_after_secdef is distinct from v_release_secdef
       or v_after_config is distinct from v_release_config then
      raise exception 'XIAMUID_RELEASE_INVENTORY_SECURITY_DRIFT';
    end if;
  end if;
end
$xiamuid_order_binding$;

commit;
