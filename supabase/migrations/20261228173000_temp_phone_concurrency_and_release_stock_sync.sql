-- ============================================================================
-- 2026-12-28 Batch F (Part C2):
--   1. public.release_order_inventory(uuid, text): re-sync products.stock via
--      canonical public.sync_product_available_stock after digital release.
--   2. DB-level atomic concurrency cap (50 active / in-flight) for API temp
--      phone orders using pg_advisory_xact_lock on BEFORE INSERT of public.orders.
--
-- Safety: forward-only, transactional, idempotent, fail-closed preflight &
-- postcheck, preserves signatures / SECURITY DEFINER / search_path / ACL.
-- Zero business row mutations.
-- NOTE: Manual execution ONLY after explicit authorization for the target DB.
--       Do NOT auto-run or use `supabase db push` / `migration repair`.
-- ============================================================================

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- 0. Fail-closed preflight
do $preflight$
begin
  if to_regclass('public.orders') is null
     or to_regclass('public.order_items') is null
     or to_regclass('public.digital_inventory') is null
     or to_regclass('public.temp_phone_activations') is null then
    raise exception 'BATCH_F_PREFLIGHT_TABLES_MISSING';
  end if;

  if to_regprocedure('public.release_order_inventory(uuid,text)') is null then
    raise exception 'BATCH_F_PREFLIGHT_RELEASE_INVENTORY_MISSING';
  end if;

  if to_regprocedure('public.sync_product_available_stock(uuid)') is null then
    raise exception 'BATCH_F_PREFLIGHT_SYNC_STOCK_MISSING';
  end if;
end;
$preflight$;

-- 1. Patch public.release_order_inventory(uuid, text) to re-sync products.stock
--    Idempotent: skips silently if STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1 is present.
do $patch_release$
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
  select pg_get_functiondef(v_oid), proacl, prosecdef, proconfig
    into v_def, v_acl, v_secdef, v_config
    from pg_proc
   where oid = v_oid;

  if position('STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1' in v_def) > 0 then
    return; -- already patched
  end if;

  if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'BATCH_F_RELEASE_INVENTORY_ANCHOR_DRIFT';
  end if;

  v_def := replace(v_def, v_anchor, v_snippet);
  execute v_def;

  if not exists (
    select 1
      from pg_proc
     where oid = v_oid
       and proacl is not distinct from v_acl
       and prosecdef = v_secdef
       and proconfig is not distinct from v_config
       and position('STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1' in pg_get_functiondef(oid)) > 0
  ) then
    raise exception 'BATCH_F_RELEASE_INVENTORY_POSTCHECK_FAILED';
  end if;
end;
$patch_release$;

-- 2. Partial indexes to keep the per-merchant concurrency check fast & bounded
create index if not exists idx_temp_phone_activations_user_active_expires
  on public.temp_phone_activations (user_id, expires_at)
  where status in ('pending', 'received') and refunded = false;

create index if not exists idx_orders_temp_phone_inflight_user
  on public.orders (user_id, created_at desc)
  where status = 'pending_payment' and customer_note like 'API_TEMP_PHONE:%';

-- 3. DB-level atomic concurrency cap trigger for API temp-phone orders (max 50)
create or replace function public.enforce_temp_phone_order_concurrency_cap()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $fn$
declare
  v_active_count integer := 0;
  v_inflight_count integer := 0;
  v_cap constant integer := 50;
begin
  if new.user_id is null or new.customer_note is null or new.customer_note not like 'API_TEMP_PHONE:%' then
    return new;
  end if;

  -- Serialize concurrent API temp-phone order inserts per merchant within transaction
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('temp_phone_cap:' || new.user_id::text)
  );

  select count(*)::integer
    into v_active_count
    from public.temp_phone_activations a
   where a.user_id = new.user_id
     and a.status in ('pending', 'received')
     and a.refunded = false
     and a.expires_at > now();

  select count(*)::integer
    into v_inflight_count
    from public.orders o
   where o.user_id = new.user_id
     and o.status = 'pending_payment'
     and o.customer_note like 'API_TEMP_PHONE:%'
     and o.created_at > now() - interval '2 minutes';

  if (v_active_count + v_inflight_count) >= v_cap then
    raise exception 'TEMP_PHONE_CONCURRENCY_CAP_EXCEEDED'
      using errcode = 'P0001';
  end if;

  return new;
end;
$fn$;

revoke all on function public.enforce_temp_phone_order_concurrency_cap() from public, anon, authenticated;

drop trigger if exists trg_orders_temp_phone_concurrency_cap on public.orders;
create trigger trg_orders_temp_phone_concurrency_cap
  before insert on public.orders
  for each row
  when (new.customer_note like 'API_TEMP_PHONE:%')
  execute function public.enforce_temp_phone_order_concurrency_cap();

-- 4. Fail-closed postcheck
do $postcheck$
begin
  if not exists (
    select 1
      from pg_proc
     where oid = to_regprocedure('public.release_order_inventory(uuid,text)')
       and position('STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1' in pg_get_functiondef(oid)) > 0
  ) then
    raise exception 'BATCH_F_POSTCHECK_RELEASE_SYNC_MISSING';
  end if;

  if not exists (
    select 1
      from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname = 'orders'
       and t.tgname = 'trg_orders_temp_phone_concurrency_cap'
       and not t.tgisinternal
  ) then
    raise exception 'BATCH_F_POSTCHECK_TRIGGER_MISSING';
  end if;
end;
$postcheck$;

commit;
