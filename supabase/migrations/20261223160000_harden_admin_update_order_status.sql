-- ============================================================================
-- Forward-only migration: harden_admin_update_order_status
-- Purpose:
--   [P0-1] Harden public.admin_update_order_status(uuid, text, text, text):
--     1. Forbid transitioning orders to 'refunded' via manual status updates
--        (refunded status must only be written by dedicated refund workflows).
--     2. Forbid overwriting orders.payment_status via admin_update_order_status
--        (only p_payment_status IS NULL or exact current value no-op is allowed,
--        and orders.payment_status is never mutated here).
--     3. Preserve exact function signature, SECURITY DEFINER, fixed
--        search_path = public, pg_temp, coupon release integration, and ACLs.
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
     or to_regclass('public.order_status_logs') is null then
    raise exception 'HARDEN_ADMIN_ORDER_STATUS_PREFLIGHT_TABLES_MISSING';
  end if;

  if to_regprocedure('public.admin_update_order_status(uuid,text,text,text)') is null then
    raise exception 'HARDEN_ADMIN_ORDER_STATUS_PREFLIGHT_RPC_MISSING';
  end if;

  if to_regprocedure('public.is_admin()') is null then
    raise exception 'HARDEN_ADMIN_ORDER_STATUS_PREFLIGHT_IS_ADMIN_MISSING';
  end if;

  if to_regprocedure('public.release_order_inventory(uuid,text)') is null then
    raise exception 'HARDEN_ADMIN_ORDER_STATUS_PREFLIGHT_RELEASE_INVENTORY_MISSING';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. Hardened public.admin_update_order_status(uuid, text, text, text)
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

  -- Forbid modifying payment_status through manual order status updates
  if v_payment_status is not null and v_payment_status <> v_current_payment_status then
    raise exception 'ORDER_PAYMENT_STATUS_MANUAL_UPDATE_FORBIDDEN: payment_status cannot be overwritten via admin_update_order_status';
  end if;

  -- Strict order state transition matrix (same-status note updates are permitted)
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
       and v_current_payment_status <> 'paid' then
      raise exception 'ORDER_STATUS_TRANSITION_FORBIDDEN: 未支付订单不可跳过支付直接进入处理中、已交付或已完成状态';
    end if;
  end if;

  -- Only release reserved inventory (and coupon) when transitioning an unpaid order into cancelled/expired
  if v_to_status in ('cancelled', 'expired')
     and v_from_status not in ('cancelled', 'expired')
     and v_current_payment_status <> 'paid' then
    v_release := public.release_order_inventory(
      p_order_id,
      'admin_status:' || v_to_status || ':' || coalesce(nullif(btrim(p_admin_note), ''), 'no_reason')
    );
    if to_regprocedure('public.release_order_coupon(uuid)') is not null then
      perform public.release_order_coupon(p_order_id);
    end if;
  end if;

  -- Intentionally never mutate payment_status here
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
    order_id, from_status, to_status, operator_id, operator_type, note
  ) values (
    p_order_id,
    v_from_status,
    v_to_status,
    auth.uid(),
    'admin',
    nullif(trim(coalesce(p_admin_note, '')), '')
  );

  return v_order;
end;
$$;

revoke all on function public.admin_update_order_status(uuid, text, text, text) from public, anon;
grant execute on function public.admin_update_order_status(uuid, text, text, text) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Fail-Closed Postcheck
-- ----------------------------------------------------------------------------
do $$
declare
  v_oid oid;
  v_secdef boolean;
  v_config text[];
begin
  v_oid := to_regprocedure('public.admin_update_order_status(uuid,text,text,text)');
  if v_oid is null then
    raise exception 'HARDEN_ADMIN_ORDER_STATUS_POSTCHECK_RPC_MISSING';
  end if;

  select prosecdef, proconfig
    into v_secdef, v_config
  from pg_proc
  where oid = v_oid;

  if not coalesce(v_secdef, false) then
    raise exception 'HARDEN_ADMIN_ORDER_STATUS_POSTCHECK_SECDEF_MISSING';
  end if;

  if v_config is null or not exists (
    select 1 from unnest(v_config) as cfg
    where cfg like 'search_path=%'
  ) then
    raise exception 'HARDEN_ADMIN_ORDER_STATUS_POSTCHECK_SEARCH_PATH_MISSING';
  end if;

  if has_function_privilege('anon', v_oid, 'EXECUTE') then
    raise exception 'HARDEN_ADMIN_ORDER_STATUS_POSTCHECK_ANON_PRIVILEGE_LEAK';
  end if;

  if not has_function_privilege('authenticated', v_oid, 'EXECUTE')
     or not has_function_privilege('service_role', v_oid, 'EXECUTE') then
    raise exception 'HARDEN_ADMIN_ORDER_STATUS_POSTCHECK_EXPECTED_GRANT_MISSING';
  end if;
end;
$$;

commit;
