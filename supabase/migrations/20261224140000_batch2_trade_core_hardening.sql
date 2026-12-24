-- ============================================================================
-- Forward-only migration: batch2_trade_core_hardening
-- Purpose:
--   1. Harden public.admin_update_order_status(uuid, text, text, text):
--      - Treat payment_status = 'partially_refunded' as paid when transitioning
--        to processing / delivered / completed.
--      - Never release reserved inventory or redeemed coupon when cancelling
--        or expiring a 'partially_refunded' order.
--   2. Harden public.release_order_inventory(uuid, text) caller expectations:
--      - Add safe atomic RPC public.finalize_order_refund_atomic(...)
--        (SECURITY DEFINER, fixed search_path = public, pg_temp, service_role only)
--        that atomically updates refund_requests + orders + full-refund inventory
--        release + order_addons cancellation in a single transaction with row locks.
--
--   3. Allow legacy guest orders (user_id is null) to record refund_requests
--      safely with a partial unique index on (order_id, client_request_id).
--
-- Precheck (read-only):
--   select to_regprocedure('public.admin_update_order_status(uuid,text,text,text)'),
--          to_regprocedure('public.release_order_inventory(uuid,text)'),
--          to_regclass('public.refund_requests'),
--          to_regclass('public.orders');
--
-- Postcheck (read-only):
--   select proname, prosecdef, proconfig,
--          has_function_privilege('anon', oid, 'execute') as anon_exec,
--          has_function_privilege('authenticated', oid, 'execute') as auth_exec,
--          has_function_privilege('service_role', oid, 'execute') as svc_exec
--   from pg_proc
--   where pronamespace = 'public'::regnamespace
--     and proname in ('admin_update_order_status', 'finalize_order_refund_atomic');
--   select policyname, cmd, qual from pg_policies where tablename = 'refund_requests';
-- ============================================================================

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- ----------------------------------------------------------------------------
-- 0. Fail-Closed Preflight
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.orders') is null
     or to_regclass('public.order_status_logs') is null
     or to_regclass('public.refund_requests') is null then
    raise exception 'BATCH2_PREFLIGHT_TABLES_MISSING';
  end if;

  if to_regprocedure('public.admin_update_order_status(uuid,text,text,text)') is null then
    raise exception 'BATCH2_PREFLIGHT_ADMIN_UPDATE_ORDER_STATUS_MISSING';
  end if;

  if to_regprocedure('public.release_order_inventory(uuid,text)') is null then
    raise exception 'BATCH2_PREFLIGHT_RELEASE_INVENTORY_MISSING';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. Update public.admin_update_order_status(uuid, text, text, text)
--    for partially_refunded safety
-- ----------------------------------------------------------------------------
create or replace function public.admin_update_order_status(
  p_order_id uuid,
  p_to_status text,
  p_payment_status text default null,
  p_admin_note text default null
)
returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_from_status text;
  v_current_payment_status text;
  v_to_status text := lower(nullif(btrim(coalesce(p_to_status, '')), ''));
  v_payment_status text := lower(nullif(btrim(coalesce(p_payment_status, '')), ''));
  v_release jsonb;
begin
  if not public.is_admin() then
    raise exception 'admin permission required';
  end if;

  if v_to_status in ('paid', 'payment_completed', 'completed_payment')
     or v_payment_status = 'paid' then
    raise exception 'ORDER_PAYMENT_STATUS_REQUIRES_PAYMENT_FLOW: use complete_payment_session / complete_order_payment for paid transitions';
  end if;

  if v_to_status = 'refunded' then
    raise exception 'ORDER_REFUND_STATUS_REQUIRES_REFUND_FLOW: refunded status must only be written by the refund workflow';
  end if;

  if v_to_status not in ('pending_payment','processing','delivered','completed','cancelled','expired','failed') then
    raise exception 'invalid order status';
  end if;

  if v_payment_status is not null
     and v_payment_status not in ('unpaid','refunded','partially_refunded','failed') then
    raise exception 'invalid payment status';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'order not found';
  end if;

  v_from_status := lower(coalesce(v_order.status, ''));
  v_current_payment_status := lower(coalesce(v_order.payment_status, 'unpaid'));

  if v_payment_status is not null and v_payment_status <> v_current_payment_status then
    raise exception 'ORDER_PAYMENT_STATUS_MANUAL_UPDATE_FORBIDDEN: payment_status cannot be overwritten via admin_update_order_status';
  end if;

  if v_from_status <> v_to_status then
    if v_to_status = 'pending_payment' then
      raise exception 'ORDER_STATUS_TRANSITION_FORBIDDEN: 不可将订单逆转为待支付状态';
    end if;

    if v_from_status in ('completed', 'delivered', 'refunded')
       and v_to_status in ('cancelled', 'expired', 'failed') then
      raise exception 'ORDER_STATUS_TRANSITION_FORBIDDEN: 已交付、已完成或已退款的订单不可逆转为取消/过期/失败，请使用退款流程';
    end if;

    if v_from_status = 'refunded' then
      raise exception 'ORDER_STATUS_TRANSITION_FORBIDDEN: 已退款订单为终态，不可继续流转';
    end if;

    if v_from_status in ('cancelled', 'expired')
       and v_to_status in ('processing', 'delivered', 'completed') then
      raise exception 'ORDER_STATUS_TRANSITION_FORBIDDEN: 已取消或已过期订单不可流转为履约或完成状态';
    end if;

    if v_to_status in ('processing', 'delivered', 'completed')
       and v_current_payment_status not in ('paid', 'partially_refunded') then
      raise exception 'ORDER_STATUS_TRANSITION_FORBIDDEN: 未支付订单不可跳过支付直接进入处理中、已交付或已完成状态';
    end if;
  end if;

  -- Only release reserved inventory and coupon when cancelling/expiring an UNPAID order
  -- (never release redeemed coupons for paid or partially_refunded orders).
  if v_to_status in ('cancelled', 'expired')
     and v_from_status not in ('cancelled', 'expired')
     and v_current_payment_status not in ('paid', 'partially_refunded') then
    v_release := public.release_order_inventory(
      p_order_id,
      'admin_status:' || v_to_status || ':' || coalesce(nullif(btrim(p_admin_note), ''), 'no_reason')
    );
    if to_regprocedure('public.release_order_coupon(uuid)') is not null then
      perform public.release_order_coupon(p_order_id);
    end if;
  end if;

  update public.orders
  set status = v_to_status,
      admin_note = coalesce(nullif(trim(p_admin_note), ''), admin_note),
      processed_at = case when v_to_status = 'processing' and processed_at is null then now() else processed_at end,
      completed_at = case when v_to_status = 'completed' and completed_at is null then now() else completed_at end,
      cancelled_at = case when v_to_status = 'cancelled' and cancelled_at is null then now() else cancelled_at end,
      expired_at = case when v_to_status = 'expired' and expired_at is null then now() else expired_at end,
      updated_at = now()
  where id = p_order_id
  returning * into v_order;

  insert into public.order_status_logs (
    order_id,
    from_status,
    to_status,
    operator_id,
    operator_type,
    note
  )
  values (
    p_order_id,
    v_from_status,
    v_to_status,
    auth.uid(),
    'admin',
    coalesce(nullif(trim(p_admin_note), ''), 'admin_update_order_status')
  );

  return v_order;
end;
$$;

revoke all on function public.admin_update_order_status(uuid,text,text,text) from public, anon;
grant execute on function public.admin_update_order_status(uuid,text,text,text) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Atomic refund finalization RPC (service_role only)
--    Updates refund_requests + orders + full-refund inventory release atomically.
-- ----------------------------------------------------------------------------
create or replace function public.finalize_order_refund_atomic(
  p_refund_request_id uuid,
  p_order_id uuid,
  p_confirmed_amount numeric,
  p_provider_refund_id text default null,
  p_provider_status text default null,
  p_full_refund boolean default false,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_refund public.refund_requests;
  v_order public.orders;
  v_amount numeric(12,2);
  v_new_refunded numeric(12,2);
  v_is_full boolean;
  v_release jsonb := null;
begin
  if current_user not in ('postgres', 'service_role')
     and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role permission required';
  end if;

  if p_confirmed_amount is null or p_confirmed_amount <= 0 then
    raise exception 'INVALID_REFUND_AMOUNT';
  end if;

  v_amount := round(p_confirmed_amount::numeric, 2);

  -- Lock order first (consistent lock order to prevent deadlocks)
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  select * into v_refund
  from public.refund_requests
  where id = p_refund_request_id
    and order_id = p_order_id
  for update;

  if not found then
    raise exception 'REFUND_REQUEST_NOT_FOUND';
  end if;

  -- Idempotent return when already finalized
  if lower(coalesce(v_refund.status, '')) = 'succeeded' then
    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'refund_id', v_refund.id,
      'order_id', v_order.id,
      'refunded_amount', v_order.refunded_amount,
      'full_refund', (lower(coalesce(v_order.refund_status, '')) = 'full')
    );
  end if;

  if lower(coalesce(v_refund.status, '')) not in ('processing', 'approved', 'requested', 'reviewing') then
    raise exception 'REFUND_REQUEST_NOT_FINALIZABLE';
  end if;

  if lower(coalesce(v_order.payment_status, '')) not in ('paid', 'partially_refunded')
     or lower(coalesce(v_order.status, '')) = 'refunded' then
    raise exception 'ORDER_NOT_REFUNDABLE';
  end if;

  v_new_refunded := round(coalesce(v_order.refunded_amount, 0)::numeric + v_amount, 2);
  if v_new_refunded > round(coalesce(v_order.total_amount, 0)::numeric, 2) + 0.0001 then
    raise exception 'REFUND_EXCEEDS_ORDER_TOTAL';
  end if;
  v_is_full := p_full_refund or v_new_refunded >= round(coalesce(v_order.total_amount, 0)::numeric, 2);

  -- Release reserved (undelivered) inventory BEFORE marking the order status = 'refunded'
  -- so release_order_inventory does not short-circuit on ORDER_NOT_RELEASABLE.
  if v_is_full then
    v_release := public.release_order_inventory(
      v_order.id,
      'refund:' || left(coalesce(nullif(btrim(p_note), ''), v_refund.refund_no, 'full_refund'), 120)
    );

    if to_regclass('public.order_addons') is not null then
      execute 'update public.order_addons set service_status = ''cancelled'', updated_at = now() where order_id = $1 and service_status = ''active'''
      using v_order.id;
    end if;
  end if;

  update public.refund_requests
  set status = 'succeeded',
      approved_amount = v_amount,
      provider_refund_id = coalesce(nullif(btrim(p_provider_refund_id), ''), provider_refund_id),
      provider_status = coalesce(nullif(btrim(p_provider_status), ''), provider_status),
      completed_at = coalesce(completed_at, now()),
      updated_at = now()
  where id = v_refund.id;

  update public.orders
  set refunded_amount = v_new_refunded,
      refund_status = case when v_is_full then 'full' else 'partial' end,
      payment_status = case when v_is_full then 'refunded' else 'partially_refunded' end,
      status = case when v_is_full then 'refunded' else status end,
      updated_at = now()
  where id = v_order.id
  returning * into v_order;

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'refund_id', v_refund.id,
    'order_id', v_order.id,
    'refunded_amount', v_order.refunded_amount,
    'full_refund', v_is_full,
    'inventory_release', v_release
  );
end;
$$;

revoke all on function public.finalize_order_refund_atomic(uuid,uuid,numeric,text,text,boolean,text) from public, anon, authenticated;
grant execute on function public.finalize_order_refund_atomic(uuid,uuid,numeric,text,text,boolean,text) to service_role;

-- ----------------------------------------------------------------------------
-- 3. Allow refund_requests.user_id to be nullable for legacy guest orders
--    (RLS policies strictly require auth.uid() = user_id or is_admin(), so
--     non-admins can never read rows where user_id is null.)
-- ----------------------------------------------------------------------------
alter table public.refund_requests
  alter column user_id drop not null;

create unique index if not exists refund_requests_guest_order_req_uniq
  on public.refund_requests (order_id, client_request_id)
  where user_id is null and client_request_id is not null;

commit;
