-- ============================================================================
-- 2027-01-02: Sync products.stock after digital inventory release in
-- public.release_order_inventory(uuid, text).
--
-- Background:
--   2026-12-09 read-only audit confirmed complete_payment_session already had
--   WECHAT_SITE_FEE_BOUNDARY_V1, while release_order_inventory(uuid, text)
--   still lacked automatic public.sync_product_available_stock(product_id)
--   after releasing reserved digital_inventory rows (leaving products.stock
--   stale at 0 on order expiration/cancellation until the next sync).
--
-- IMPORTANT:
--   - DO NOT run automatically without explicit authorization for the target
--     Supabase project (Jianlian-shop / qvbovrvybirscaurwuov).
--   - Forward-only, transactional, idempotent body-only patch.
--   - Preserves exact signature, SECURITY DEFINER, search_path, and ACLs.
--   - Zero mutations to historical orders, balances, payment states, or stock
--     business rows.
--
-- Readonly Precheck:
--   select
--     p.oid::regprocedure::text as fn_sig,
--     position('STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1' in pg_get_functiondef(p.oid)) > 0 as already_patched,
--     position('get diagnostics v_released_digital = row_count;' in pg_get_functiondef(p.oid)) > 0 as has_anchor,
--     to_regprocedure('public.sync_product_available_stock(uuid)') is not null as has_sync_fn,
--     p.prosecdef,
--     p.proconfig
--   from pg_proc p
--   where p.oid = to_regprocedure('public.release_order_inventory(uuid,text)');
--
-- Readonly Postcheck:
--   select
--     p.oid::regprocedure::text as fn_sig,
--     position('STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1' in pg_get_functiondef(p.oid)) > 0 as stock_sync_ok,
--     p.prosecdef,
--     p.proconfig,
--     has_function_privilege('anon', 'public.release_order_inventory(uuid,text)', 'execute') as anon_exec,
--     has_function_privilege('authenticated', 'public.release_order_inventory(uuid,text)', 'execute') as auth_exec,
--     has_function_privilege('service_role', 'public.release_order_inventory(uuid,text)', 'execute') as service_exec
--   from pg_proc p
--   where p.oid = to_regprocedure('public.release_order_inventory(uuid,text)');
-- ============================================================================

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $patch_release_stock_sync$
declare
  v_oid oid := to_regprocedure('public.release_order_inventory(uuid,text)');
  v_def text;
  v_acl aclitem[];
  v_secdef boolean;
  v_config text[];
  v_anchor text := 'get diagnostics v_released_digital = row_count;';
  v_snippet text := 'get diagnostics v_released_digital = row_count;

  -- STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1: mirror create_order_with_item, which
  -- calls sync_product_available_stock after reserving digital inventory.
  if v_released_digital > 0 then
    perform public.sync_product_available_stock(x.product_id)
    from (
      select distinct di.product_id
      from public.digital_inventory di
      where di.product_id in (
          select oi.product_id from public.order_items oi
          where oi.order_id = p_order_id and oi.product_id is not null
        )
        and di.status = ''available''
        and di.updated_at = v_now
    ) x;
  end if;';
begin
  if v_oid is null then
    raise exception 'STOCK_SYNC_RELEASE_INVENTORY_MISSING';
  end if;
  if to_regprocedure('public.sync_product_available_stock(uuid)') is null then
    raise exception 'STOCK_SYNC_FUNCTION_MISSING';
  end if;

  select replace(pg_get_functiondef(v_oid), E'\r\n', E'\n'), proacl, prosecdef, proconfig
    into v_def, v_acl, v_secdef, v_config
    from pg_proc
   where oid = v_oid;

  if position('STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1' in v_def) > 0 then
    return;
  end if;

  if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1
     or position('v_now' in v_def) = 0 then
    raise exception 'STOCK_SYNC_ANCHOR_DRIFT';
  end if;

  execute replace(v_def, v_anchor, v_snippet);

  if not exists (
    select 1 from pg_proc
     where oid = v_oid
       and proacl is not distinct from v_acl
       and prosecdef = v_secdef
       and proconfig is not distinct from v_config
       and position('STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1' in pg_get_functiondef(oid)) > 0
  ) then
    raise exception 'STOCK_SYNC_POSTCHECK_FAILED';
  end if;

  if has_function_privilege('anon', 'public.release_order_inventory(uuid,text)', 'execute')
     or has_function_privilege('authenticated', 'public.release_order_inventory(uuid,text)', 'execute')
     or not has_function_privilege('service_role', 'public.release_order_inventory(uuid,text)', 'execute') then
    raise exception 'STOCK_SYNC_ACL_UNSAFE';
  end if;
end;
$patch_release_stock_sync$;

commit;
