-- Batch H1: Close TOCTOU gap in API temp-phone 50-concurrency cap trigger.
-- Forward-only migration (do NOT re-run 20261228173000).
-- Counts both pending_payment orders AND recently paid/processing API_TEMP_PHONE
-- orders that have not yet created a temp_phone_activations row.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- 1. Partial index covering pending_payment, paid, and processing API temp-phone orders
create index if not exists idx_orders_temp_phone_inflight_active_user
  on public.orders (user_id, created_at desc)
  where status in ('pending_payment', 'paid', 'processing')
    and customer_note like 'API_TEMP_PHONE:%';

-- 2. Upgrade trigger function to include paid/processing orders awaiting 5SIM allocation
create or replace function public.enforce_temp_phone_order_concurrency_cap()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $fn$
-- TEMP_PHONE_INFLIGHT_PAID_GUARD_V1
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
     and o.customer_note like 'API_TEMP_PHONE:%'
     and o.created_at > now() - interval '2 minutes'
     and (
       o.status = 'pending_payment'
       or (
         o.status in ('paid', 'processing')
         and coalesce(o.fulfillment_status, 'pending') in ('pending', 'processing')
         and not exists (
           select 1
             from public.temp_phone_activations a
            where a.order_id = o.id
         )
       )
     );

  if (v_active_count + v_inflight_count) >= v_cap then
    raise exception 'TEMP_PHONE_CONCURRENCY_CAP_EXCEEDED'
      using errcode = 'P0001';
  end if;

  return new;
end;
$fn$;

revoke all on function public.enforce_temp_phone_order_concurrency_cap() from public, anon, authenticated;

-- 3. Fail-closed postcheck
do $postcheck$
declare
  v_fn_oid oid := to_regprocedure('public.enforce_temp_phone_order_concurrency_cap()');
begin
  if v_fn_oid is null then
    raise exception 'BATCH_H1_POSTCHECK_FN_MISSING';
  end if;

  if position('TEMP_PHONE_INFLIGHT_PAID_GUARD_V1' in pg_get_functiondef(v_fn_oid)) = 0 then
    raise exception 'BATCH_H1_POSTCHECK_MARKER_MISSING';
  end if;

  if not exists (
    select 1
      from pg_proc
     where oid = v_fn_oid
       and exists (
         select 1 from unnest(coalesce(proconfig, array[]::text[])) cfg
          where cfg like 'search_path=%'
       )
  ) then
    raise exception 'BATCH_H1_POSTCHECK_SEARCH_PATH_MISSING';
  end if;

  if not exists (
    select 1
      from pg_indexes
     where schemaname = 'public'
       and tablename = 'orders'
       and indexname = 'idx_orders_temp_phone_inflight_active_user'
  ) then
    raise exception 'BATCH_H1_POSTCHECK_INDEX_MISSING';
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
    raise exception 'BATCH_H1_POSTCHECK_TRIGGER_MISSING';
  end if;

  if has_function_privilege('anon', v_fn_oid, 'EXECUTE')
     or has_function_privilege('authenticated', v_fn_oid, 'EXECUTE') then
    raise exception 'BATCH_H1_POSTCHECK_ACL_TOO_BROAD';
  end if;
end;
$postcheck$;

commit;
