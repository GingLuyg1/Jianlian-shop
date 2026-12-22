-- ============================================================================
-- Migration: 20261222160000_coupon_relock_on_payment_completion.sql
-- Purpose:
--   1. [P1-2] Atomically re-lock released coupon redemptions inside
--      public.complete_order_payment(...) whenever a coupon-discounted order
--      completes payment (e.g. after timeout release + recovery/manual restore),
--      or fail closed with COUPON_RELOCK_EXHAUSTED if another order already
--      exhausted the coupon's max_uses.
--   2. Harden public.expire_unpaid_order(...) so it checks BOTH paid
--      payment_sessions AND paid order_payments before expiring or calling
--      public.release_order_coupon(p_order_id), and only releases the coupon
--      after the order row has atomically transitioned into 'expired'.
--
-- Safety & Scope Boundaries:
--   - Forward-only, transactional, idempotent, lock_timeout='5s', statement_timeout='30s'.
--   - ZERO historical data mutations; historical incident repair lives in a
--     separate audited ops script (scripts/sql/fix_JL202612090735459309_coupon_redemption.sql).
--   - Preserves exact function signatures, SECURITY DEFINER, SET search_path = public,
--     3-source sb_secret_ service_role checks, and strict service_role-only ACLs.
--   - Does NOT touch 2026-07 frozen BEP20 automatic settlement functions.
-- ============================================================================

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- ----------------------------------------------------------------------------
-- Preflight checks (fail-closed)
-- ----------------------------------------------------------------------------
do $preflight$
declare
  v_missing text[];
begin
  select array_agg(v.object_name order by v.object_name)
    into v_missing
  from (
    values
      ('public.orders'),
      ('public.order_payments'),
      ('public.payment_sessions'),
      ('public.chain_payment_sessions'),
      ('public.order_status_logs'),
      ('public.coupons'),
      ('public.coupon_redemptions')
  ) as v(object_name)
  where to_regclass(v.object_name) is null;

  if coalesce(cardinality(v_missing), 0) > 0 then
    raise exception 'COUPON_RELOCK_PREFLIGHT_TABLES_MISSING: %', v_missing;
  end if;

  if to_regprocedure('public.complete_order_payment(uuid,text,text,text,numeric,text,timestamptz)') is null then
    raise exception 'COUPON_RELOCK_PREFLIGHT_COMPLETE_ORDER_PAYMENT_MISSING';
  end if;

  if to_regprocedure('public.expire_unpaid_order(uuid,text)') is null then
    raise exception 'COUPON_RELOCK_PREFLIGHT_EXPIRE_UNPAID_ORDER_MISSING';
  end if;

  if to_regprocedure('public.release_order_coupon(uuid)') is null then
    raise exception 'COUPON_RELOCK_PREFLIGHT_RELEASE_ORDER_COUPON_MISSING';
  end if;

  if to_regprocedure('public.release_order_inventory(uuid,text)') is null then
    raise exception 'COUPON_RELOCK_PREFLIGHT_RELEASE_ORDER_INVENTORY_MISSING';
  end if;
end;
$preflight$;

-- ----------------------------------------------------------------------------
-- 1. public.complete_order_payment(...)
--    Lock order: orders -> coupon_redemptions -> coupons (matches expire/apply).
-- ----------------------------------------------------------------------------
create or replace function public.complete_order_payment(
  p_order_id uuid,
  p_session_no text,
  p_channel_code text,
  p_provider_transaction_id text,
  p_paid_amount numeric,
  p_currency text,
  p_paid_at timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_redemption public.coupon_redemptions%rowtype;
  v_coupon public.coupons%rowtype;
  v_next_coupon_used integer;
  v_from_status text;
  v_next_status text;
  v_payment_no text := 'AUTO-' || coalesce(nullif(btrim(p_session_no), ''), p_order_id::text);
  v_provider_trade_no text := nullif(btrim(coalesce(p_provider_transaction_id, '')), '');
  v_channel text := lower(coalesce(nullif(btrim(p_channel_code), ''), 'unknown'));
begin
  if not (
    pg_catalog.current_setting('role', true) = 'service_role'
    or coalesce(auth.role(), '') = 'service_role'
    or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
  ) then
    raise exception 'complete_order_payment can only be called by trusted server role';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'order not found';
  end if;

  if v_order.payment_status = 'paid' then
    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'businessType', 'order',
      'businessId', v_order.id,
      'businessNo', v_order.order_no,
      'status', v_order.status,
      'paymentStatus', v_order.payment_status
    );
  end if;

  if v_order.status in ('cancelled', 'expired', 'refunded', 'failed') then
    raise exception 'current order status does not allow payment completion';
  end if;

  if round(coalesce(p_paid_amount, 0)::numeric, 6)
     <> round(coalesce(v_order.total_amount, 0)::numeric, 6) then
    raise exception 'paid amount does not match order amount';
  end if;

  if upper(coalesce(p_currency, 'CNY')) <> upper(coalesce(v_order.currency, 'CNY')) then
    raise exception 'paid currency does not match order currency';
  end if;

  if v_provider_trade_no is not null and exists (
    select 1
    from public.order_payments op
    where op.provider_trade_no = v_provider_trade_no
      and op.order_id <> v_order.id
  ) then
    raise exception 'provider transaction is already used by another order';
  end if;

  -- [P1-2] Coupon re-lock guard: if this discounted order's coupon redemption was
  -- previously released (e.g. via expiration before late/recovered completion),
  -- atomically re-apply it while enforcing max_uses, or abort to prevent silent
  -- double redemption / ledger split.
  if coalesce(v_order.discount_amount, 0) > 0
     or nullif(btrim(coalesce(v_order.coupon_code, '')), '') is not null then
    select * into v_redemption
    from public.coupon_redemptions
    where order_id = v_order.id
    for update;

    if found then
      if v_redemption.status = 'released' then
        select * into v_coupon
        from public.coupons
        where id = v_redemption.coupon_id
        for update;

        if not found then
          raise exception 'COUPON_RELOCK_COUPON_NOT_FOUND: coupon % missing for order %',
            v_redemption.coupon_id, v_order.order_no;
        end if;

        if v_coupon.used_count >= v_coupon.max_uses then
          raise exception 'COUPON_RELOCK_EXHAUSTED: coupon % for order % already reached max_uses (%) and cannot be silently re-locked',
            v_coupon.code, v_order.order_no, v_coupon.max_uses;
        end if;

        v_next_coupon_used := v_coupon.used_count + 1;

        update public.coupons
        set used_count = v_next_coupon_used,
            status = case when v_next_coupon_used >= max_uses then 'exhausted' else status end,
            updated_at = now()
        where id = v_coupon.id;

        update public.coupon_redemptions
        set status = 'applied',
            released_at = null
        where id = v_redemption.id;
      elsif v_redemption.status <> 'applied' then
        raise exception 'COUPON_RELOCK_INVALID_STATUS: unexpected coupon redemption status % for order %',
          v_redemption.status, v_order.order_no;
      end if;
    elsif nullif(btrim(coalesce(v_order.coupon_code, '')), '') is not null then
      raise exception 'COUPON_RELOCK_REDEMPTION_MISSING: order % has coupon_code % without coupon_redemptions row',
        v_order.order_no, v_order.coupon_code;
    end if;
  end if;

  -- Inventory is already deducted or reserved by create_order_with_item.
  -- Do not update public.products, public.product_skus, or public.digital_inventory here.
  v_from_status := v_order.status;
  v_next_status := case
    when v_order.status = 'pending_payment' then 'paid'
    else v_order.status
  end;

  update public.orders
  set payment_status = 'paid',
      status = v_next_status,
      payment_method = v_channel,
      paid_at = coalesce(p_paid_at, now()),
      updated_at = now()
  where id = v_order.id
  returning * into v_order;

  insert into public.order_payments (
    payment_no,
    order_id,
    user_id,
    payment_method,
    amount,
    currency,
    status,
    transaction_reference,
    submitted_at,
    reviewed_at,
    business_type,
    channel,
    business_amount,
    fee_amount,
    payable_amount,
    received_amount,
    order_amount,
    order_currency,
    received_currency,
    provider_trade_no,
    paid_at,
    callback_status
  ) values (
    v_payment_no,
    v_order.id,
    v_order.user_id,
    v_channel,
    v_order.total_amount,
    upper(coalesce(v_order.currency, 'CNY')),
    'paid',
    v_provider_trade_no,
    now(),
    now(),
    'order',
    v_channel,
    v_order.total_amount,
    0,
    v_order.total_amount,
    p_paid_amount,
    v_order.total_amount,
    upper(coalesce(v_order.currency, 'CNY')),
    upper(coalesce(p_currency, v_order.currency, 'CNY')),
    v_provider_trade_no,
    coalesce(p_paid_at, now()),
    'success'
  )
  on conflict (payment_no) do update
  set status = 'paid',
      provider_trade_no = coalesce(excluded.provider_trade_no, public.order_payments.provider_trade_no),
      transaction_reference = coalesce(excluded.transaction_reference, public.order_payments.transaction_reference),
      amount = excluded.amount,
      currency = excluded.currency,
      business_amount = excluded.business_amount,
      payable_amount = excluded.payable_amount,
      received_amount = excluded.received_amount,
      order_amount = excluded.order_amount,
      order_currency = excluded.order_currency,
      received_currency = excluded.received_currency,
      paid_at = coalesce(public.order_payments.paid_at, excluded.paid_at),
      callback_status = 'success',
      updated_at = now();

  insert into public.order_status_logs (
    order_id, from_status, to_status, operator_id, operator_type, note
  ) values (
    v_order.id,
    v_from_status,
    v_next_status,
    null,
    'system',
    'payment flow confirmed payment; inventory was already handled at order creation'
  );

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'businessType', 'order',
    'businessId', v_order.id,
    'businessNo', v_order.order_no,
    'status', v_order.status,
    'paymentStatus', v_order.payment_status
  );
end;
$$;

revoke all on function public.complete_order_payment(uuid, text, text, text, numeric, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.complete_order_payment(uuid, text, text, text, numeric, text, timestamptz)
  to service_role;

-- ----------------------------------------------------------------------------
-- 2. public.expire_unpaid_order(uuid, text)
--    Guard both payment_sessions AND order_payments before expiring or
--    releasing the order coupon, and release coupon only after transitioning
--    the order to 'expired'.
-- ----------------------------------------------------------------------------
create or replace function public.expire_unpaid_order(
  p_order_id uuid,
  p_reason text default 'payment_timeout'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_release jsonb;
  v_now timestamptz := now();
  v_note text := coalesce(nullif(btrim(p_reason), ''), 'payment_timeout');
  v_expired_chain_sessions integer := 0;
begin
  select o.*
    into v_order
  from public.orders as o
  where o.id = p_order_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'ORDER_NOT_FOUND', 'message', 'order not found');
  end if;

  if v_order.payment_status = 'paid'
     or v_order.status in ('paid', 'processing', 'delivered', 'completed', 'refunded') then
    return jsonb_build_object(
      'ok', true,
      'code', 'SKIPPED_PAID_OR_FINAL',
      'order_id', p_order_id,
      'status', v_order.status,
      'payment_status', v_order.payment_status
    );
  end if;

  if v_order.status = 'expired' then
    update public.chain_payment_sessions as cps
       set status = 'expired',
           failure_reason = case
             when nullif(btrim(coalesce(cps.failure_reason, '')), '') is null
               then 'order_payment_expired'
             else cps.failure_reason
           end,
           updated_at = v_now
     where cps.order_id = p_order_id
       and cps.status = 'waiting_payment'
       and nullif(btrim(coalesce(cps.submitted_tx_hash, '')), '') is null;
    get diagnostics v_expired_chain_sessions = row_count;

    return jsonb_build_object(
      'ok', true,
      'code', 'ALREADY_EXPIRED',
      'order_id', p_order_id,
      'released', v_order.reservation_released_at is not null,
      'expired_chain_sessions', v_expired_chain_sessions
    );
  end if;

  if v_order.status = 'cancelled' then
    return jsonb_build_object(
      'ok', true,
      'code', 'ALREADY_CANCELLED',
      'order_id', p_order_id,
      'released', v_order.reservation_released_at is not null
    );
  end if;

  if coalesce(v_order.payment_expires_at, v_order.created_at + interval '30 minutes') > v_now then
    return jsonb_build_object(
      'ok', true,
      'code', 'NOT_DUE',
      'order_id', p_order_id,
      'expires_at', coalesce(v_order.payment_expires_at, v_order.created_at + interval '30 minutes')
    );
  end if;

  if exists (
    select 1
    from public.payment_sessions as ps
    where ps.business_type = 'order'
      and ps.business_id = p_order_id
      and ps.status = 'paid'
  ) then
    return jsonb_build_object('ok', true, 'code', 'SKIPPED_SESSION_PAID', 'order_id', p_order_id);
  end if;

  if exists (
    select 1
    from public.order_payments as op
    where op.order_id = p_order_id
      and op.status = 'paid'
  ) then
    return jsonb_build_object('ok', true, 'code', 'SKIPPED_ORDER_PAYMENT_PAID', 'order_id', p_order_id);
  end if;

  update public.payment_sessions as ps
     set status = case when ps.status in ('pending', 'processing') then 'expired' else ps.status end,
         closed_at = coalesce(ps.closed_at, v_now),
         updated_at = v_now
   where ps.business_type = 'order'
     and ps.business_id = p_order_id
     and ps.status in ('pending', 'processing', 'failed');

  update public.chain_payment_sessions as cps
     set status = 'expired',
         failure_reason = case
           when nullif(btrim(coalesce(cps.failure_reason, '')), '') is null
             then 'order_payment_expired'
           else cps.failure_reason
         end,
         updated_at = v_now
   where cps.order_id = p_order_id
     and cps.status = 'waiting_payment'
     and nullif(btrim(coalesce(cps.submitted_tx_hash, '')), '') is null;
  get diagnostics v_expired_chain_sessions = row_count;

  v_release := public.release_order_inventory(p_order_id, 'expired:' || v_note);

  update public.orders as o
     set status = 'expired',
         payment_status = case when o.payment_status = 'unpaid' then 'failed' else o.payment_status end,
         expired_at = coalesce(o.expired_at, v_now),
         updated_at = v_now
   where o.id = p_order_id
     and o.payment_status <> 'paid'
     and o.status = 'pending_payment'
   returning o.* into v_order;

  if not found then
    return jsonb_build_object('ok', true, 'code', 'STATE_CHANGED', 'order_id', p_order_id);
  end if;

  -- Only release the order's coupon after the order has atomically transitioned
  -- to 'expired' AND neither payment_sessions nor order_payments has a paid record.
  if not exists (
    select 1
    from public.payment_sessions as ps
    where ps.business_type = 'order'
      and ps.business_id = p_order_id
      and ps.status = 'paid'
  ) and not exists (
    select 1
    from public.order_payments as op
    where op.order_id = p_order_id
      and op.status = 'paid'
  ) then
    perform public.release_order_coupon(p_order_id);
  end if;

  insert into public.order_status_logs(
    order_id,
    from_status,
    to_status,
    operator_id,
    operator_type,
    note
  )
  values (
    p_order_id,
    'pending_payment',
    'expired',
    null,
    'system',
    'unpaid order expired: ' || left(v_note, 160)
  );

  return jsonb_build_object(
    'ok', true,
    'code', 'EXPIRED',
    'order_id', p_order_id,
    'order_no', v_order.order_no,
    'release', v_release,
    'expired_chain_sessions', v_expired_chain_sessions,
    'status', v_order.status,
    'payment_status', v_order.payment_status
  );
end;
$$;

revoke all on function public.expire_unpaid_order(uuid, text) from public, anon, authenticated;
grant execute on function public.expire_unpaid_order(uuid, text) to service_role;

-- ----------------------------------------------------------------------------
-- Postcheck (fail-closed): verify signatures, SECURITY DEFINER, search_path,
-- 3-source sb_secret_ compatibility, guard markers, and strict ACLs.
-- ----------------------------------------------------------------------------
do $postcheck$
declare
  v_complete_oid oid := to_regprocedure('public.complete_order_payment(uuid,text,text,text,numeric,text,timestamptz)');
  v_expire_oid oid := to_regprocedure('public.expire_unpaid_order(uuid,text)');
  v_complete_def text;
  v_expire_def text;
  v_fn record;
begin
  if v_complete_oid is null or v_expire_oid is null then
    raise exception 'COUPON_RELOCK_POSTCHECK_FUNCTION_MISSING';
  end if;

  for v_fn in
    select p.oid, p.proname, p.prosecdef, p.proconfig
    from pg_catalog.pg_proc p
    where p.oid in (v_complete_oid, v_expire_oid)
  loop
    if not v_fn.prosecdef
       or v_fn.proconfig is distinct from array['search_path=public']::text[] then
      raise exception 'COUPON_RELOCK_POSTCHECK_SECURITY_ATTR_DRIFT: %', v_fn.proname;
    end if;
  end loop;

  if has_function_privilege('anon', 'public.complete_order_payment(uuid,text,text,text,numeric,text,timestamptz)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.complete_order_payment(uuid,text,text,text,numeric,text,timestamptz)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.complete_order_payment(uuid,text,text,text,numeric,text,timestamptz)', 'EXECUTE')
     or has_function_privilege('anon', 'public.expire_unpaid_order(uuid,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.expire_unpaid_order(uuid,text)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.expire_unpaid_order(uuid,text)', 'EXECUTE') then
    raise exception 'COUPON_RELOCK_POSTCHECK_ACL_FAILED';
  end if;

  select replace(pg_catalog.pg_get_functiondef(v_complete_oid), E'\r\n', E'\n') into v_complete_def;
  select replace(pg_catalog.pg_get_functiondef(v_expire_oid), E'\r\n', E'\n') into v_expire_def;

  if position('COUPON_RELOCK_EXHAUSTED' in v_complete_def) = 0
     or position($needle$current_setting('role', true)$needle$ in v_complete_def) = 0
     or position($needle$request.jwt.claim.role$needle$ in v_complete_def) = 0 then
    raise exception 'COUPON_RELOCK_POSTCHECK_COMPLETE_BODY_INCOMPLETE';
  end if;

  if position('SKIPPED_ORDER_PAYMENT_PAID' in v_expire_def) = 0
     or position('release_order_coupon' in v_expire_def) = 0
     or position('cps.status = ''waiting_payment''' in v_expire_def) = 0
     or position('cps.submitted_tx_hash' in v_expire_def) = 0
     or position('order_payment_expired' in v_expire_def) = 0
     or position('expired_chain_sessions' in v_expire_def) = 0 then
    raise exception 'COUPON_RELOCK_POSTCHECK_EXPIRE_BODY_INCOMPLETE';
  end if;
end;
$postcheck$;

commit;
