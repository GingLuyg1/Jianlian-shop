-- Enable TigerAcc ('tigeracc' / 老虎网 5ee.ee) supplier-bound SKU order binding freeze
-- in public._create_order_with_item_core (or legacy 10-arg public.create_order_with_item)
-- and SKU stock restoration on cancel/expiry in public.release_order_inventory(uuid, text).
--
-- IMPORTANT:
-- - DO NOT run automatically without explicit authorization.
-- - Run in Supabase SQL Editor after running the readonly Precheck below.
-- - Forward-only, transactional, idempotent body-only extension.
-- - Preserves exact function signatures, SECURITY DEFINER, search_path, and ACLs.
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
--     position('''tigeracc''' in pg_get_functiondef(fn_oid)) > 0 as create_has_tigeracc,
--     position('''tigeracc''' in pg_get_functiondef(to_regprocedure('public.release_order_inventory(uuid,text)'))) > 0 as release_has_tigeracc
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
--     position('''tigeracc''' in pg_get_functiondef(p.oid)) > 0 as create_ok,
--     position('v_kj_metadata->>''supplier'' not in (''xingxuan'', ''xiamuid'', ''tigeracc'')' in pg_get_functiondef(p.oid)) > 0 as create_sku_guard_ok,
--     position('''tigeracc''' in pg_get_functiondef(to_regprocedure('public.release_order_inventory(uuid,text)'))) > 0 as release_ok,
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

do $tigeracc_order_binding$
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

  v_release_oid oid := to_regprocedure('public.release_order_inventory(uuid,text)');
  v_release_orig text;
  v_release_patched text;
  v_release_acl aclitem[];
  v_release_secdef boolean;
  v_release_config text[];
begin
  if v_create_oid is null then
    raise exception 'TIGERACC_CREATE_ORDER_WITH_ITEM_NOT_FOUND';
  end if;

  select replace(pg_get_functiondef(v_create_oid), E'\r\n', E'\n'), proacl, prosecdef, proconfig
    into v_create_orig, v_create_acl, v_create_secdef, v_create_config
  from pg_proc
  where oid = v_create_oid;

  if position('''tigeracc''' in v_create_orig) = 0 then
    v_create_patched := v_create_orig;

    if position('v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''fivemail'', ''esimaccess'', ''xiamuid'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''fivemail'', ''esimaccess'', ''xiamuid'')',
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''fivemail'', ''esimaccess'', ''xiamuid'', ''tigeracc'')'
      );
    elsif position('v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''esimaccess'', ''xiamuid'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''esimaccess'', ''xiamuid'')',
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''esimaccess'', ''xiamuid'', ''tigeracc'')'
      );
    elsif position('v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''fivemail'', ''xiamuid'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''fivemail'', ''xiamuid'')',
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''fivemail'', ''xiamuid'', ''tigeracc'')'
      );
    elsif position('v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''xiamuid'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''xiamuid'')',
        'v_kj_metadata->>''supplier'' in (''xingxuan'', ''didipifa'', ''xiamuid'', ''tigeracc'')'
      );
    else
      raise exception 'TIGERACC_CREATE_ORDER_ANCHOR_1_MISSING';
    end if;

    if position('v_kj_metadata->>''supplier'' not in (''xingxuan'', ''xiamuid'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'v_kj_metadata->>''supplier'' not in (''xingxuan'', ''xiamuid'')',
        'v_kj_metadata->>''supplier'' not in (''xingxuan'', ''xiamuid'', ''tigeracc'')'
      );
    else
      raise exception 'TIGERACC_CREATE_ORDER_SKU_GUARD_ANCHOR_MISSING';
    end if;

    if position('not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''fivemail'',''esimaccess'',''xiamuid'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''fivemail'',''esimaccess'',''xiamuid'')',
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''fivemail'',''esimaccess'',''xiamuid'',''tigeracc'')'
      );
    elsif position('not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''esimaccess'',''xiamuid'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''esimaccess'',''xiamuid'')',
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''esimaccess'',''xiamuid'',''tigeracc'')'
      );
    elsif position('not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''fivemail'',''xiamuid'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''fivemail'',''xiamuid'')',
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''fivemail'',''xiamuid'',''tigeracc'')'
      );
    elsif position('not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''xiamuid'')' in v_create_patched) > 0 then
      v_create_patched := replace(
        v_create_patched,
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''xiamuid'')',
        'not in (''kuajingzy'',''daju'',''bitrefill'',''xingxuan'',''didipifa'',''xiamuid'',''tigeracc'')'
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
      raise exception 'TIGERACC_CREATE_ORDER_SECURITY_DRIFT';
    end if;
  end if;

  if v_release_oid is null then
    raise exception 'TIGERACC_RELEASE_INVENTORY_NOT_FOUND';
  end if;

  select replace(pg_get_functiondef(v_release_oid), E'\r\n', E'\n'), proacl, prosecdef, proconfig
    into v_release_orig, v_release_acl, v_release_secdef, v_release_config
  from pg_proc
  where oid = v_release_oid;

  if position('''tigeracc''' in v_release_orig) = 0 then
    v_release_patched := v_release_orig;

    if position('in (''xingxuan'', ''didipifa'', ''bitrefill'', ''fivemail'', ''esimaccess'', ''xiamuid'')' in v_release_patched) > 0 then
      v_release_patched := replace(
        v_release_patched,
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''fivemail'', ''esimaccess'', ''xiamuid'')',
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''fivemail'', ''esimaccess'', ''xiamuid'', ''tigeracc'')'
      );
    elsif position('in (''xingxuan'', ''didipifa'', ''bitrefill'', ''esimaccess'', ''xiamuid'')' in v_release_patched) > 0 then
      v_release_patched := replace(
        v_release_patched,
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''esimaccess'', ''xiamuid'')',
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''esimaccess'', ''xiamuid'', ''tigeracc'')'
      );
    elsif position('in (''xingxuan'', ''didipifa'', ''bitrefill'', ''fivemail'', ''xiamuid'')' in v_release_patched) > 0 then
      v_release_patched := replace(
        v_release_patched,
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''fivemail'', ''xiamuid'')',
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''fivemail'', ''xiamuid'', ''tigeracc'')'
      );
    elsif position('in (''xingxuan'', ''didipifa'', ''bitrefill'', ''xiamuid'')' in v_release_patched) > 0 then
      v_release_patched := replace(
        v_release_patched,
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''xiamuid'')',
        'in (''xingxuan'', ''didipifa'', ''bitrefill'', ''xiamuid'', ''tigeracc'')'
      );
    else
      raise exception 'TIGERACC_RELEASE_INVENTORY_ANCHOR_MISSING';
    end if;

    execute v_release_patched;

    select proacl, prosecdef, proconfig
      into v_after_acl, v_after_secdef, v_after_config
    from pg_proc
    where oid = v_release_oid;

    if v_after_acl is distinct from v_release_acl
       or v_after_secdef is distinct from v_release_secdef
       or v_after_config is distinct from v_release_config then
      raise exception 'TIGERACC_RELEASE_INVENTORY_SECURITY_DRIFT';
    end if;
  end if;
end
$tigeracc_order_binding$;

commit;
