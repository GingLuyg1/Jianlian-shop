-- Security hardening:
-- 1. Prevent reused guest checkout JWTs from directly querying historical orders,
--    payments, recharges, ledger rows, or plaintext digital delivery RPCs via PostgREST.
--    Legitimate guest checkout sessions read their own current order exclusively through
--    verified Next.js API routes guarded by the HMAC-signed HttpOnly `jl_guest_orders` cookie.
-- 2. Tighten explicit `anon` execute revocations on promotion functions.
-- Forward-only, idempotent, transactional.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- 1. Helper: detect guest checkout JWTs cleanly without touching tables.
create or replace function public.is_guest_jwt()
returns boolean
language sql
stable
set search_path = pg_catalog, public
as $fn$
  select
    coalesce((auth.jwt() -> 'user_metadata' ->> 'is_guest')::boolean, false)
    or lower(coalesce(auth.jwt() ->> 'email', '')) like '%@guest.jianlian.shop';
$fn$;

revoke all on function public.is_guest_jwt() from public, anon;
grant execute on function public.is_guest_jwt() to authenticated, service_role;

-- 2. Harden user delivery RPCs so a reused guest JWT cannot call PostgREST RPC directly
--    to steal plaintext card codes from prior orders sharing the same canonical guest user_id.
create or replace function public.get_order_fulfillment_for_user(p_order_no text)
returns table (
  order_item_id uuid,
  product_name text,
  delivery_status text,
  delivery_type text,
  quantity integer,
  delivered_quantity integer,
  delivered_at timestamptz,
  masked_content text,
  content text,
  delivery_note text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
begin
  if auth.uid() is null then
    raise exception 'please sign in first';
  end if;

  if public.is_guest_jwt() then
    raise exception 'order not found or access denied';
  end if;

  select o.*
    into v_order
  from public.orders as o
  where o.order_no = p_order_no
    and o.user_id = auth.uid()
  limit 1;

  if not found then
    raise exception 'order not found or access denied';
  end if;
  if v_order.payment_status <> 'paid' then
    raise exception 'order is not paid';
  end if;
  if v_order.status in ('cancelled', 'expired', 'failed') then
    raise exception 'order status does not allow delivery access';
  end if;

  update public.order_deliveries as od
     set viewed_at = coalesce(od.viewed_at, clock_timestamp())
   where od.order_id = v_order.id
     and od.user_id = auth.uid()
     and od.delivery_status = 'delivered'
     and od.viewed_at is null;

  return query
  select
    oi.id,
    oi.product_name,
    coalesce(oi.delivery_status, 'pending'),
    public.normalize_order_item_delivery_type(oi.delivery_type),
    coalesce(oi.quantity, 1)::integer,
    coalesce(oi.delivered_quantity, 0)::integer,
    coalesce(oi.delivery_completed_at, max(od.delivered_at)),
    public.mask_delivery_secret(string_agg(ds.content, E'\n' order by od.delivered_at asc)),
    case
      when coalesce(oi.delivery_status, '') = 'delivered'
        then string_agg(ds.content, E'\n' order by od.delivered_at asc)
      else null
    end,
    max(od.delivery_note)
  from public.order_items as oi
  left join public.order_deliveries as od
    on od.order_item_id = oi.id
   and od.order_id = v_order.id
   and od.user_id = auth.uid()
   and od.delivery_status = 'delivered'
  left join public.digital_delivery_secrets as ds
    on ds.delivery_id = od.id
  where oi.order_id = v_order.id
  group by
    oi.id,
    oi.product_name,
    oi.delivery_status,
    oi.delivery_type,
    oi.quantity,
    oi.delivered_quantity,
    oi.delivery_completed_at
  order by min(oi.created_at) asc;
end;
$$;

create or replace function public.get_order_delivery_for_user(p_order_no text)
returns table (
  order_no text,
  order_status text,
  payment_status text,
  product_name text,
  delivery_id uuid,
  delivery_status text,
  delivery_type text,
  delivered_at timestamptz,
  viewed_at timestamptz,
  masked_content text,
  content text,
  delivery_note text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
begin
  if auth.uid() is null then
    raise exception 'please sign in first';
  end if;

  if public.is_guest_jwt() then
    raise exception 'order not found or access denied';
  end if;

  select o.*
    into v_order
  from public.orders as o
  where o.order_no = p_order_no
    and o.user_id = auth.uid()
  limit 1;

  if not found then
    raise exception 'order not found or access denied';
  end if;
  if v_order.payment_status <> 'paid' then
    raise exception 'order is not paid';
  end if;
  if v_order.status in ('cancelled', 'expired', 'failed') then
    raise exception 'order status does not allow delivery access';
  end if;

  update public.order_deliveries as od
     set viewed_at = coalesce(od.viewed_at, clock_timestamp())
   where od.order_id = v_order.id
     and od.user_id = auth.uid()
     and od.delivery_status = 'delivered'
     and od.viewed_at is null;

  return query
  select
    v_order.order_no,
    v_order.status,
    v_order.payment_status,
    oi.product_name,
    od.id,
    od.delivery_status,
    od.delivery_type,
    od.delivered_at,
    od.viewed_at,
    public.mask_delivery_secret(ds.content),
    ds.content,
    od.delivery_note
  from public.order_deliveries as od
  join public.order_items as oi
    on oi.id = od.order_item_id
   and oi.order_id = v_order.id
  join public.digital_delivery_secrets as ds
    on ds.delivery_id = od.id
  where od.order_id = v_order.id
    and od.user_id = auth.uid()
    and od.delivery_status = 'delivered'
  order by od.delivered_at asc, od.id asc;
end;
$$;

revoke execute on function public.get_order_fulfillment_for_user(text) from public, anon;
revoke execute on function public.get_order_delivery_for_user(text) from public, anon;
grant execute on function public.get_order_fulfillment_for_user(text) to authenticated, service_role;
grant execute on function public.get_order_delivery_for_user(text) to authenticated, service_role;

-- 3. Add RESTRICTIVE SELECT policies blocking direct PostgREST reads by guest JWTs.
--    Existing permissive policies for regular members and admins remain completely intact.
do $rls$
declare
  tbl text;
begin
  foreach tbl in array array[
    'orders',
    'order_items',
    'order_deliveries',
    'order_payments',
    'payment_sessions',
    'account_recharges',
    'balance_transactions',
    'refund_requests'
  ] loop
    if to_regclass('public.' || tbl) is not null then
      execute format('drop policy if exists "deny_guest_jwt_direct_select" on public.%I', tbl);
      execute format(
        'create policy "deny_guest_jwt_direct_select" on public.%I as restrictive for select to authenticated using (not public.is_guest_jwt())',
        tbl
      );
    end if;
  end loop;
end;
$rls$;

-- 4. Explicitly revoke anon execute on promotion functions (hygiene / defense-in-depth).
do $promo_acl$
begin
  if to_regprocedure('public.mature_my_referral_commissions()') is not null then
    revoke all on function public.mature_my_referral_commissions() from public, anon;
    grant execute on function public.mature_my_referral_commissions() to authenticated, service_role;
  end if;
  if to_regprocedure('public.sync_referral_commission_for_order(uuid, numeric)') is not null then
    revoke all on function public.sync_referral_commission_for_order(uuid, numeric) from public, anon;
    grant execute on function public.sync_referral_commission_for_order(uuid, numeric) to authenticated, service_role;
  end if;
  if to_regprocedure('public.sync_referral_commission_for_recharge(uuid, numeric)') is not null then
    revoke all on function public.sync_referral_commission_for_recharge(uuid, numeric) from public, anon;
    grant execute on function public.sync_referral_commission_for_recharge(uuid, numeric) to authenticated, service_role;
  end if;
  if to_regprocedure('public.transfer_promotion_commission_to_balance(text, numeric)') is not null then
    revoke all on function public.transfer_promotion_commission_to_balance(text, numeric) from public, anon;
    grant execute on function public.transfer_promotion_commission_to_balance(text, numeric) to authenticated;
  end if;
end;
$promo_acl$;

commit;
