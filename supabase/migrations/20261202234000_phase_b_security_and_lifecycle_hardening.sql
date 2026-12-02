-- Phase B Security, RLS, RPC ACL, Lifecycle & sb_secret_ Hardening Migration
-- Audited against production read-only snapshot (Jianlian-shop / qvbovrvybirscaurwuov) on 2026-12-02.
-- Note: Deliberately does NOT touch 2026-07 BEP20 automatic settlement migrations/functions per AGENTS.md freeze.
-- Forward-only, transactional, idempotent, with lock_timeout and statement_timeout guards.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- ============================================================================
-- 1. [P0-11] Drop overly broad referral profile SELECT policy on public.profiles
-- ============================================================================
drop policy if exists "Users can view profiles they referred" on public.profiles;

-- ============================================================================
-- 2. [P0-13] Remove legacy 6-arg & 7-arg create_order_with_item overloads
--    (Preserves the canonical 10-arg overload untouched)
-- ============================================================================
do $$
begin
  if to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text)') is not null then
    revoke all on function public.create_order_with_item(uuid, integer, text, text, text, text)
      from public, anon, authenticated;
    drop function public.create_order_with_item(uuid, integer, text, text, text, text);
  end if;

  if to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb)') is not null then
    revoke all on function public.create_order_with_item(uuid, integer, text, text, text, text, jsonb)
      from public, anon, authenticated;
    drop function public.create_order_with_item(uuid, integer, text, text, text, text, jsonb);
  end if;

  if to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid)') is not null then
    revoke all on function public.create_order_with_item(uuid, integer, text, text, text, text, jsonb, uuid)
      from public, anon, authenticated;
    drop function public.create_order_with_item(uuid, integer, text, text, text, text, jsonb, uuid);
  end if;

  if to_regprocedure('public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text)') is not null then
    revoke all on function public.create_order_with_item(uuid, integer, text, text, text, text, jsonb, uuid, text)
      from public, anon, authenticated;
    drop function public.create_order_with_item(uuid, integer, text, text, text, text, jsonb, uuid, text);
  end if;
end;
$$;

-- ============================================================================
-- 3. [P1-18 / P2-05] Tighten legacy RPC ACLs and replace legacy profiles.role RLS
-- ============================================================================
do $$
begin
  if to_regprocedure('public.credit_account_recharge_balance(text,text,numeric,text)') is not null then
    revoke all on function public.credit_account_recharge_balance(text, text, numeric, text)
      from public, anon, authenticated;
    grant execute on function public.credit_account_recharge_balance(text, text, numeric, text)
      to service_role;
  end if;

  if to_regprocedure('public.bind_referrer_by_code(text)') is not null then
    revoke all on function public.bind_referrer_by_code(text) from public, anon;
    grant execute on function public.bind_referrer_by_code(text) to authenticated, service_role;
  end if;

  if to_regprocedure('public.ensure_my_referral_code()') is not null then
    revoke all on function public.ensure_my_referral_code() from public, anon;
    grant execute on function public.ensure_my_referral_code() to authenticated, service_role;
  end if;

  if to_regprocedure('public.submit_order_payment(text,text,text,jsonb,text)') is not null then
    revoke all on function public.submit_order_payment(text, text, text, jsonb, text) from public, anon;
    grant execute on function public.submit_order_payment(text, text, text, jsonb, text) to authenticated, service_role;
  end if;

  if to_regprocedure('public.admin_update_order_status(uuid,text,text,text)') is not null then
    revoke all on function public.admin_update_order_status(uuid, text, text, text) from public, anon;
    grant execute on function public.admin_update_order_status(uuid, text, text, text) to authenticated, service_role;
  end if;
end;
$$;

-- Replace legacy profiles.role = 'admin' RLS policies with admin_users-backed helpers
drop policy if exists "super admins can manage legal documents" on public.legal_documents;
create policy "super admins can manage legal documents"
  on public.legal_documents
  for all
  to authenticated
  using (public.is_super_admin(auth.uid()))
  with check (public.is_super_admin(auth.uid()));

drop policy if exists "super admins can read legal documents" on public.legal_documents;
create policy "super admins can read legal documents"
  on public.legal_documents
  for select
  to authenticated
  using (public.is_super_admin(auth.uid()));

drop policy if exists "admins can read order agreement acceptances" on public.order_agreement_acceptances;
create policy "admins can read order agreement acceptances"
  on public.order_agreement_acceptances
  for select
  to authenticated
  using (public.is_admin(auth.uid()));

drop policy if exists "admins can read order evidence events" on public.order_evidence_events;
create policy "admins can read order evidence events"
  on public.order_evidence_events
  for select
  to authenticated
  using (public.is_admin(auth.uid()));

drop policy if exists "Admins can read all payment records" on public.order_payments;
create policy "Admins can read all payment records"
  on public.order_payments
  for select
  to authenticated
  using (public.is_admin(auth.uid()));

drop policy if exists "Admins can update payment records" on public.order_payments;
create policy "Admins can update payment records"
  on public.order_payments
  for update
  to authenticated
  using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

-- ============================================================================
-- 4. [P0-14 + P0-02 + P1-15] Harden super_admin_direct_order_refund:
--    - Require public.is_super_admin(v_admin_id)
--    - Scope idempotency by order_id & user_id (conflict raises exception)
--    - Release undelivered reserved digital_inventory on full refund
--    - Revoke PUBLIC and anon
-- ============================================================================
create or replace function public.super_admin_direct_order_refund(
  p_order_id uuid,
  p_refund_amount numeric default null,
  p_reason text default null,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_admin_id uuid := auth.uid();
  v_order public.orders;
  v_profile public.profiles;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_req_id text := nullif(btrim(coalesce(p_request_id, '')), '');
  v_refundable numeric(18, 6);
  v_amount numeric(18, 6);
  v_before_balance numeric(18, 6);
  v_after_balance numeric(18, 6);
  v_new_refunded numeric(18, 6);
  v_full_refund boolean;
  v_refund_no text;
  v_tx_no text;
  v_biz_id text;
  v_existing public.balance_transactions;
  v_refund_id uuid;
  v_referrer_id uuid;
  v_released_reserved_inventory integer := 0;
begin
  if v_admin_id is null or not public.is_super_admin(v_admin_id) then
    raise exception 'REFUND_ADMIN_PERMISSION_DENIED';
  end if;

  if length(v_reason) = 0 then
    raise exception 'REFUND_REASON_REQUIRED';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'REFUND_ORDER_NOT_FOUND';
  end if;

  if coalesce(v_order.payment_status, '') <> 'paid' then
    raise exception 'REFUND_ORDER_NOT_PAID';
  end if;

  if v_order.user_id is null then
    raise exception 'REFUND_ORDER_NO_USER_ACCOUNT';
  end if;

  v_biz_id := coalesce(v_req_id, 'ADMIN-RF-' || v_order.order_no);

  select * into v_existing
  from public.balance_transactions
  where business_type = 'refund'
    and business_id = v_biz_id
    and status = 'completed'
  limit 1;

  if found then
    if v_existing.user_id <> v_order.user_id
       or coalesce(v_existing.metadata->>'order_id', '') <> v_order.id::text then
      raise exception 'REFUND_REQUEST_ID_CONFLICT';
    end if;

    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'order_no', v_order.order_no,
      'refunded_amount', v_existing.amount,
      'transaction_no', v_existing.transaction_no,
      'balance_after', v_existing.balance_after
    );
  end if;

  v_refundable := round(greatest(0, coalesce(v_order.total_amount, 0) - coalesce(v_order.refunded_amount, 0))::numeric, 6);
  if v_refundable <= 0 then
    raise exception 'REFUND_ORDER_ALREADY_REFUNDED';
  end if;

  v_amount := round(coalesce(p_refund_amount, v_refundable)::numeric, 6);
  if v_amount <= 0 or v_amount > v_refundable then
    raise exception 'REFUND_AMOUNT_EXCEEDS_REFUNDABLE';
  end if;

  select * into v_profile
  from public.profiles
  where id = v_order.user_id
  for update;

  if not found then
    raise exception 'REFUND_USER_PROFILE_NOT_FOUND';
  end if;

  v_before_balance := coalesce(v_profile.balance, 0);
  v_after_balance := v_before_balance + v_amount;
  v_refund_no := 'RF' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISS') || upper(substr(md5(v_order.id::text || random()::text), 1, 6));
  v_tx_no := 'BT' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISS') || upper(substr(md5(v_refund_no || random()::text), 1, 8));

  update public.profiles
  set balance = v_after_balance,
      updated_at = now()
  where id = v_order.user_id;

  insert into public.refund_requests (
    refund_no,
    order_id,
    user_id,
    request_type,
    reason_code,
    reason_detail,
    requested_amount,
    approved_amount,
    currency,
    status,
    refund_method,
    provider_status,
    review_note,
    user_visible_note,
    reviewed_by,
    reviewed_at,
    completed_at,
    client_request_id
  ) values (
    v_refund_no,
    v_order.id,
    v_order.user_id,
    'refund',
    'admin_direct_refund',
    v_reason,
    v_amount,
    v_amount,
    coalesce(v_order.currency, 'CNY'),
    'succeeded',
    'balance',
    'admin_balance_refunded',
    v_reason,
    '管理员已将订单金额退回至您的账户余额',
    v_admin_id,
    now(),
    now(),
    v_biz_id
  )
  returning id into v_refund_id;

  insert into public.refund_status_logs (
    refund_id,
    order_id,
    from_status,
    to_status,
    operator_id,
    operator_type,
    note
  ) values (
    v_refund_id,
    v_order.id,
    null,
    'succeeded',
    v_admin_id,
    'admin',
    v_reason
  );

  insert into public.balance_transactions (
    user_id,
    transaction_no,
    business_type,
    business_id,
    direction,
    amount,
    balance_before,
    balance_after,
    currency,
    status,
    remark,
    metadata
  ) values (
    v_order.user_id,
    v_tx_no,
    'refund',
    v_biz_id,
    'credit',
    v_amount,
    v_before_balance,
    v_after_balance,
    coalesce(v_order.currency, 'CNY'),
    'completed',
    '订单退款：' || v_order.order_no || '（' || v_reason || '）',
    jsonb_build_object(
      'refund_id', v_refund_id,
      'refund_no', v_refund_no,
      'order_id', v_order.id,
      'order_no', v_order.order_no,
      'admin_id', v_admin_id,
      'request_id', v_biz_id
    )
  );

  v_new_refunded := round((coalesce(v_order.refunded_amount, 0) + v_amount)::numeric, 6);
  v_full_refund := (v_new_refunded >= round(coalesce(v_order.total_amount, 0)::numeric, 6));

  update public.orders
  set refunded_amount = v_new_refunded,
      refund_status = case when v_full_refund then 'full' else 'partial' end,
      status = case when v_full_refund then 'refunded' else status end,
      payment_status = case when v_full_refund then 'refunded' else payment_status end,
      admin_note = case
        when nullif(btrim(coalesce(admin_note, '')), '') is null then '[退款] ' || v_reason
        else admin_note || chr(10) || '[退款] ' || v_reason
      end,
      updated_at = now()
  where id = v_order.id;

  -- [P1-15] Release only undelivered reserved digital inventory on full refund (never restore delivered codes)
  if v_full_refund then
    update public.digital_inventory di
    set status = 'available',
        order_id = null,
        reserved_at = null,
        updated_at = now()
    where di.order_id = v_order.id
      and di.status = 'reserved'
      and di.delivered_at is null
      and not exists (
        select 1
        from public.order_deliveries od
        where od.inventory_id = di.id
          and od.delivery_status = 'delivered'
      );
    get diagnostics v_released_reserved_inventory = row_count;
  end if;

  -- Cancel unwithdrawn referral commission for refunded order
  update public.referral_commissions
  set status = 'cancelled',
      updated_at = now()
  where order_id = v_order.id
    and status in ('pending', 'available')
  returning referrer_id into v_referrer_id;

  if v_referrer_id is not null then
    update public.profiles p
    set promotion_balance = coalesce((
      select sum(commission_amount)
      from public.referral_commissions rc
      where rc.referrer_id = p.id
        and rc.status = 'available'
    ), 0)
    where p.id = v_referrer_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'refund_id', v_refund_id,
    'refund_no', v_refund_no,
    'order_id', v_order.id,
    'order_no', v_order.order_no,
    'refund_amount', v_amount,
    'refunded_amount', v_amount,
    'total_refunded', v_new_refunded,
    'total_refunded_amount', v_new_refunded,
    'fully_refunded', v_full_refund,
    'full_refund', v_full_refund,
    'released_reserved_inventory', v_released_reserved_inventory,
    'order_status', case when v_full_refund then 'refunded' else v_order.status end,
    'payment_status', case when v_full_refund then 'refunded' else v_order.payment_status end,
    'balance_before', v_before_balance,
    'balance_after', v_after_balance,
    'transaction_no', v_tx_no
  );
end;
$fn$;

revoke all on function public.super_admin_direct_order_refund(uuid, numeric, text, text) from public, anon;
grant execute on function public.super_admin_direct_order_refund(uuid, numeric, text, text) to authenticated, service_role;

-- ============================================================================
-- 5. [P0-02] Harden transfer_promotion_commission_to_balance idempotency scoping
-- ============================================================================
create or replace function public.transfer_promotion_commission_to_balance(
  p_request_id text default null,
  p_min_amount numeric default 10
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_user_id uuid := auth.uid();
  v_profile public.profiles;
  v_min numeric(12, 2) := greatest(0.01, round(coalesce(p_min_amount, 10)::numeric, 2));
  v_available numeric(12, 2) := 0;
  v_count integer := 0;
  v_before_balance numeric(18, 6);
  v_after_balance numeric(18, 6);
  v_req_id text := nullif(btrim(coalesce(p_request_id, '')), '');
  v_scoped_req_id text;
  v_biz_id text;
  v_tx_no text;
  v_existing public.balance_transactions;
  v_commission_ids uuid[];
begin
  if v_user_id is null or public.is_guest_jwt() then
    raise exception 'PROMOTION_LOGIN_REQUIRED';
  end if;

  -- Lock user profile first for strict serializability
  select * into v_profile
  from public.profiles
  where id = v_user_id
  for update;

  if not found then
    raise exception 'PROMOTION_PROFILE_NOT_FOUND';
  end if;

  if v_req_id is not null then
    v_scoped_req_id := v_user_id::text || ':' || v_req_id;
    select * into v_existing
    from public.balance_transactions
    where user_id = v_user_id
      and business_type = 'promotion'
      and business_id in (v_scoped_req_id, v_req_id)
      and status = 'completed'
    limit 1;

    if found then
      return jsonb_build_object(
        'ok', true,
        'idempotent', true,
        'transferred_amount', v_existing.amount,
        'balance_before', v_existing.balance_before,
        'balance_after', v_existing.balance_after,
        'transaction_no', v_existing.transaction_no
      );
    end if;
  end if;

  -- Atomically mature any pending commissions whose 72h freeze period has passed.
  update public.referral_commissions
  set status = 'available',
      updated_at = now()
  where referrer_id = v_user_id
    and status = 'pending'
    and available_at is not null
    and available_at <= now();

  select array_agg(id), coalesce(round(sum(commission_amount)::numeric, 2), 0), count(*)
  into v_commission_ids, v_available, v_count
  from (
    select id, commission_amount
    from public.referral_commissions
    where referrer_id = v_user_id
      and status = 'available'
    for update
  ) locked_rows;

  if v_available <= 0 or v_count = 0 then
    raise exception 'PROMOTION_NO_AVAILABLE_COMMISSION';
  end if;

  if v_available < v_min then
    raise exception 'PROMOTION_BELOW_MIN_TRANSFER';
  end if;

  v_before_balance := coalesce(v_profile.balance, 0);
  v_after_balance := v_before_balance + v_available;
  v_biz_id := coalesce(
    v_scoped_req_id,
    'PROMO-' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(v_user_id::text || random()::text), 1, 8)
  );
  v_tx_no := 'PT' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISS') || upper(substr(md5(v_biz_id || random()::text), 1, 8));

  update public.referral_commissions
  set status = 'withdrawn',
      withdrawn_at = now(),
      updated_at = now()
  where id = any(v_commission_ids);

  update public.profiles
  set balance = v_after_balance,
      promotion_balance = 0,
      updated_at = now()
  where id = v_user_id;

  insert into public.balance_transactions (
    user_id,
    transaction_no,
    business_type,
    business_id,
    direction,
    amount,
    balance_before,
    balance_after,
    currency,
    status,
    remark,
    metadata
  ) values (
    v_user_id,
    v_tx_no,
    'promotion',
    v_biz_id,
    'credit',
    v_available,
    v_before_balance,
    v_after_balance,
    'CNY',
    'completed',
    '推广返佣转入本站账户余额',
    jsonb_build_object(
      'commission_count', v_count,
      'commission_ids', v_commission_ids,
      'destination', 'site_balance'
    )
  );

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'transferred_amount', v_available,
    'balance_before', v_before_balance,
    'balance_after', v_after_balance,
    'transaction_no', v_tx_no,
    'commission_count', v_count
  );
end;
$fn$;

revoke all on function public.transfer_promotion_commission_to_balance(text, numeric) from public, anon;
grant execute on function public.transfer_promotion_commission_to_balance(text, numeric) to authenticated, service_role;

-- ============================================================================
-- 6. [P1-08 + P0-04] Harden pay_order_with_balance:
--    - sb_secret_ service_role compatibility via current_setting('role', true)
--    - Enforce reservation_released_at is null and payment_expires_at > now()
-- ============================================================================
create or replace function public.pay_order_with_balance(
  p_order_id uuid,
  p_user_id uuid,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_profile public.profiles;
  v_existing_tx public.balance_transactions;
  v_before numeric(18, 6);
  v_after numeric(18, 6);
  v_amount numeric(18, 6);
  v_currency text;
  v_transaction_no text;
  v_payment_ref text;
  v_complete jsonb;
begin
  if coalesce(nullif(current_setting('role', true), ''), auth.role(), '') <> 'service_role' then
    raise exception 'pay_order_with_balance can only be called by trusted server role';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception '订单不存在';
  end if;

  if v_order.user_id <> p_user_id then
    raise exception '无权支付该订单';
  end if;

  if coalesce(v_order.payment_method, 'balance') not in ('balance', '') then
    raise exception '该订单不是余额支付订单';
  end if;

  select * into v_existing_tx
  from public.balance_transactions
  where business_type = 'order_payment'
    and business_id = v_order.id::text
    and status = 'completed'
  limit 1;

  if coalesce(v_order.payment_status, 'unpaid') = 'paid' then
    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'orderId', v_order.id,
      'orderNo', v_order.order_no,
      'paymentStatus', v_order.payment_status,
      'status', v_order.status,
      'transactionNo', v_existing_tx.transaction_no
    );
  end if;

  if v_order.status in ('cancelled', 'refunded', 'failed', 'expired', 'closed') then
    raise exception '当前订单状态不允许余额支付';
  end if;

  if v_order.reservation_released_at is not null then
    raise exception '订单库存预占已释放，请重新下单';
  end if;

  if v_order.payment_expires_at is not null and v_order.payment_expires_at <= now() then
    raise exception '订单支付已超时，请重新下单';
  end if;

  v_amount := round(coalesce(v_order.total_amount, 0)::numeric, 6);
  v_currency := upper(coalesce(v_order.currency, 'CNY'));

  if v_amount <= 0 then
    raise exception '订单金额不正确';
  end if;

  select * into v_profile
  from public.profiles
  where id = p_user_id
  for update;

  if not found then
    raise exception '用户资料不存在';
  end if;

  v_before := round(coalesce(v_profile.balance, 0)::numeric, 6);
  if v_before < v_amount then
    raise exception '账户余额不足';
  end if;

  v_after := round(v_before - v_amount, 6);
  v_transaction_no := 'BT' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISS') || upper(substr(md5(random()::text), 1, 8));
  v_payment_ref := 'BAL-' || v_order.order_no;

  update public.profiles
  set balance = v_after,
      updated_at = now()
  where id = p_user_id;

  insert into public.balance_transactions (
    user_id,
    transaction_no,
    business_type,
    business_id,
    direction,
    amount,
    balance_before,
    balance_after,
    currency,
    status,
    remark,
    metadata
  ) values (
    p_user_id,
    v_transaction_no,
    'order_payment',
    v_order.id::text,
    'debit',
    v_amount,
    v_before,
    v_after,
    v_currency,
    'completed',
    '订单余额支付',
    jsonb_build_object(
      'order_no', v_order.order_no,
      'client_request_id_present', nullif(btrim(coalesce(p_client_request_id, '')), '') is not null
    )
  )
  returning * into v_existing_tx;

  v_complete := public.complete_order_payment(
    v_order.id,
    v_payment_ref,
    'balance',
    v_payment_ref,
    v_amount,
    v_currency,
    now()
  );

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'orderId', v_order.id,
    'orderNo', v_order.order_no,
    'paymentStatus', 'paid',
    'status', coalesce(v_complete->>'status', 'paid'),
    'transactionNo', v_existing_tx.transaction_no
  );
exception
  when unique_violation then
    select * into v_existing_tx
    from public.balance_transactions
    where business_type = 'order_payment'
      and business_id = p_order_id::text
      and status = 'completed'
    limit 1;

    if found then
      select * into v_order from public.orders where id = p_order_id;
      return jsonb_build_object(
        'ok', true,
        'idempotent', true,
        'orderId', p_order_id,
        'orderNo', v_order.order_no,
        'paymentStatus', v_order.payment_status,
        'status', v_order.status,
        'transactionNo', v_existing_tx.transaction_no
      );
    end if;
    raise;
end;
$$;

revoke all on function public.pay_order_with_balance(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.pay_order_with_balance(uuid, uuid, text) to service_role;

-- ============================================================================
-- 7. [P1-19] Harden check_user_business_allowed against cross-user IDOR
-- ============================================================================
create or replace function public.check_user_business_allowed(
  p_user_id uuid,
  p_action text default 'generic'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller_role text := coalesce(nullif(current_setting('role', true), ''), auth.role(), '');
  v_caller_uid uuid := auth.uid();
  v_profile public.profiles;
  v_action text := coalesce(nullif(btrim(p_action), ''), 'generic');
  v_allowed boolean := true;
  v_reason text := null;
begin
  if v_caller_role <> 'service_role' then
    if v_caller_uid is null then
      raise exception 'ACCOUNT_CHECK_UNAUTHORIZED';
    end if;
    if v_caller_uid <> p_user_id and not public.is_admin(v_caller_uid) then
      raise exception 'ACCOUNT_CHECK_FORBIDDEN';
    end if;
  end if;

  select * into v_profile from public.profiles where id = p_user_id limit 1;
  if not found then
    return jsonb_build_object('allowed', false, 'code', 'profile_missing', 'message', '账户资料不存在，请联系客服。');
  end if;

  if coalesce(v_profile.account_status, 'active') = 'disabled' then
    v_allowed := false;
    v_reason := '账户已被禁用，请联系客服。';
  elsif coalesce(v_profile.account_status, 'active') = 'suspended' and v_action in ('create_order','create_recharge','create_payment') then
    v_allowed := false;
    v_reason := '账户当前暂停相关操作，请联系客服。';
  elsif coalesce(v_profile.risk_status, 'normal') = 'blocked' and v_action in ('create_order','create_recharge','create_payment') then
    v_allowed := false;
    v_reason := '账户当前暂不能执行该操作，请联系客服。';
  elsif coalesce(v_profile.account_status, 'active') = 'restricted' and v_action in ('create_order','create_recharge','create_payment','update_profile') then
    v_allowed := false;
    v_reason := '账户当前受限，请联系客服处理。';
  end if;

  return jsonb_build_object(
    'allowed', v_allowed,
    'account_status', coalesce(v_profile.account_status, 'active'),
    'risk_status', coalesce(v_profile.risk_status, 'normal'),
    'message', coalesce(v_reason, 'allowed')
  );
end;
$$;

revoke all on function public.check_user_business_allowed(uuid, text) from public, anon;
grant execute on function public.check_user_business_allowed(uuid, text) to authenticated, service_role;

-- ============================================================================
-- 8. [P0-05] Patch release_order_inventory(uuid, text) to restore SKU stock
--    for xingxuan / didipifa / bitrefill live automatic orders on cancel/expiry
-- ============================================================================
do $patch_release$
declare
  v_oid oid := to_regprocedure('public.release_order_inventory(uuid,text)');
  v_def text;
  v_patched text;
  v_anchor text := '  get diagnostics v_released_kuajingzy_cap = row_count;';
  v_snippet text := $snip$  get diagnostics v_released_kuajingzy_cap = row_count;

  -- [P0-05] Restore SKU stock for xingxuan / didipifa / bitrefill live automatic orders on cancel/expiry.
  with live_supplier_reserved as (
    select oi.sku_id, oi.product_id, sum(oi.quantity)::integer as quantity
    from public.order_items oi
    where oi.order_id = p_order_id
      and v_order.payment_status in ('unpaid','failed')
      and v_order.status in ('pending_payment','cancelled','expired','failed')
      and oi.sku_id is not null
      and oi.quantity > 0
      and lower(coalesce(oi.delivery_type, '')) in ('automatic','auto','card','account','auto_delivery')
      and lower(coalesce(oi.product_snapshot->'supplier_binding'->>'supplier', '')) in ('xingxuan', 'didipifa', 'bitrefill')
      and not (
        coalesce(oi.product_snapshot->'sellable_cap_reservation', '{}'::jsonb) @> jsonb_build_object('provider', 'kuajingzy', 'reserved', true)
      )
      and not exists (
        select 1 from public.order_deliveries od
        where od.order_item_id = oi.id and od.delivery_status = 'delivered'
      )
    group by oi.sku_id, oi.product_id
  )
  update public.product_skus s
     set stock = s.stock + r.quantity,
         status = case when s.status = 'sold_out' then 'active' else s.status end,
         updated_at = v_now
    from live_supplier_reserved r
   where s.id = r.sku_id and s.product_id = r.product_id;$snip$;
  v_orig_acl aclitem[];
  v_orig_secdef boolean;
begin
  if v_oid is null then
    raise exception 'PHASE_B_RELEASE_INVENTORY_MISSING';
  end if;
  select replace(pg_get_functiondef(v_oid), E'\r\n', E'\n'), proacl, prosecdef
    into v_def, v_orig_acl, v_orig_secdef
    from pg_proc where oid = v_oid;

  if position('live_supplier_reserved' in v_def) > 0 then
    return; -- already patched
  end if;

  if position(v_anchor in v_def) = 0 then
    raise exception 'PHASE_B_RELEASE_INVENTORY_ANCHOR_MISSING';
  end if;

  v_patched := replace(v_def, v_anchor, v_snippet);
  execute v_patched;

  if not exists (
    select 1 from pg_proc
    where oid = v_oid and proacl is not distinct from v_orig_acl and prosecdef = v_orig_secdef
  ) then
    raise exception 'PHASE_B_RELEASE_INVENTORY_POSTCHECK_FAILED';
  end if;
end;
$patch_release$;

-- ============================================================================
-- 9. [P0-08] Wire public.release_order_coupon(p_order_id) into
--    expire_unpaid_order, cancel_unpaid_order, and admin_update_order_status
-- ============================================================================
do $patch_coupons$
declare
  v_oid oid;
  v_def text;
  v_patched text;
  v_orig_acl aclitem[];
  v_orig_secdef boolean;
begin
  -- 9a. expire_unpaid_order(uuid, text)
  v_oid := to_regprocedure('public.expire_unpaid_order(uuid,text)');
  if v_oid is not null then
    select replace(pg_get_functiondef(v_oid), E'\r\n', E'\n'), proacl, prosecdef
      into v_def, v_orig_acl, v_orig_secdef
      from pg_proc where oid = v_oid;

    if position('release_order_coupon' in v_def) = 0 then
      if position('v_release := public.release_order_inventory(p_order_id, ''expired:'' || v_note);' in v_def) = 0 then
        raise exception 'PHASE_B_EXPIRE_COUPON_ANCHOR_MISSING';
      end if;
      v_patched := replace(
        v_def,
        'v_release := public.release_order_inventory(p_order_id, ''expired:'' || v_note);',
        'v_release := public.release_order_inventory(p_order_id, ''expired:'' || v_note);' || E'\n' ||
        '  perform public.release_order_coupon(p_order_id);'
      );
      execute v_patched;
      if not exists (select 1 from pg_proc where oid = v_oid and proacl is not distinct from v_orig_acl and prosecdef = v_orig_secdef) then
        raise exception 'PHASE_B_EXPIRE_COUPON_POSTCHECK_FAILED';
      end if;
    end if;
  end if;

  -- 9b. admin_update_order_status(uuid, text, text, text)
  v_oid := to_regprocedure('public.admin_update_order_status(uuid,text,text,text)');
  if v_oid is not null then
    select replace(pg_get_functiondef(v_oid), E'\r\n', E'\n'), proacl, prosecdef
      into v_def, v_orig_acl, v_orig_secdef
      from pg_proc where oid = v_oid;

    if position('release_order_coupon' in v_def) = 0 then
      v_patched := regexp_replace(
        v_def,
        '(v_release\s*:=\s*public\.release_order_inventory\([^;]+\);)',
        E'\\1\n    perform public.release_order_coupon(p_order_id);'
      );
      if position('release_order_coupon' in v_patched) = 0 then
        raise exception 'PHASE_B_ADMIN_STATUS_COUPON_ANCHOR_MISSING';
      end if;
      execute v_patched;
      if not exists (select 1 from pg_proc where oid = v_oid and proacl is not distinct from v_orig_acl and prosecdef = v_orig_secdef) then
        raise exception 'PHASE_B_ADMIN_STATUS_COUPON_POSTCHECK_FAILED';
      end if;
    end if;
  end if;

  -- 9c. cancel_unpaid_order(uuid, text)
  v_oid := to_regprocedure('public.cancel_unpaid_order(uuid,text)');
  if v_oid is not null then
    select replace(pg_get_functiondef(v_oid), E'\r\n', E'\n'), proacl, prosecdef
      into v_def, v_orig_acl, v_orig_secdef
      from pg_proc where oid = v_oid;

    if position('release_order_coupon' in v_def) = 0 then
      if position('public.release_order_inventory(' in v_def) > 0 then
        v_patched := regexp_replace(
          v_def,
          '(v_release\s*:=\s*public\.release_order_inventory\([^;]+\);)',
          E'\\1\n  perform public.release_order_coupon(p_order_id);'
        );
        if position('release_order_coupon' in v_patched) = 0 then
          raise exception 'PHASE_B_CANCEL_COUPON_ANCHOR_MISSING';
        end if;
        execute v_patched;
        if not exists (select 1 from pg_proc where oid = v_oid and proacl is not distinct from v_orig_acl and prosecdef = v_orig_secdef) then
          raise exception 'PHASE_B_CANCEL_COUPON_POSTCHECK_FAILED';
        end if;
      end if;
    end if;
  end if;
end;
$patch_coupons$;

-- ============================================================================
-- 10. [P0-04] Upgrade legacy auth.role() <> 'service_role' checks to support
--     sb_secret_ keys (current_setting('role', true) = 'service_role') on
--     core non-frozen payment / recharge / TRC20 RPCs.
--     Explicitly EXCLUDES 2026-07 BEP20 overpayment/underpayment frozen RPCs.
-- ============================================================================
do $patch_sb_secret$
declare
  v_rec record;
  v_def text;
  v_patched text;
begin
  for v_rec in
    select p.oid, p.proname, p.proacl, p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef = true
      and p.proname in (
        'complete_payment_session',
        'complete_account_recharge',
        'complete_account_recharge_usdt_cny_v1',
        'credit_account_recharge_balance',
        'complete_order_payment',
        'claim_supplier_fulfillment',
        'record_supplier_fulfillment_outcome',
        'create_trc20_order_session',
        'claim_trc20_order_tx',
        'complete_trc20_order_payment',
        'complete_trc20_recharge_v1',
        'release_order_coupon'
      )
      and p.prosrc ~* 'auth\.role\(\)\s*(<>|!=)\s*''service_role'''
      and p.prosrc not ilike '%current_setting(''role''%'
  loop
    v_def := replace(pg_get_functiondef(v_rec.oid), E'\r\n', E'\n');
    v_patched := regexp_replace(
      v_def,
      'auth\.role\(\)\s*(<>|!=)\s*''service_role''',
      'coalesce(nullif(current_setting(''role'', true), ''''), auth.role(), '''') <> ''service_role''',
      'gi'
    );
    if v_patched <> v_def then
      execute v_patched;
      if not exists (
        select 1 from pg_proc
        where oid = v_rec.oid
          and proacl is not distinct from v_rec.proacl
          and prosecdef = v_rec.prosecdef
      ) then
        raise exception 'PHASE_B_SB_SECRET_POSTCHECK_FAILED: %', v_rec.proname;
      end if;
    end if;
  end loop;
end;
$patch_sb_secret$;

commit;
