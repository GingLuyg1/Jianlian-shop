-- DO NOT EXECUTE WITHOUT SEPARATE PRODUCTION AUTHORIZATION
-- ============================================================================
-- Forward-only RPC hardening for Supabase sb_secret_ compatibility + auto-refund guards:
--   1. public.system_auto_refund_order_to_balance(uuid, numeric, text, text, text)
--      - Upgrade service_role gate to 3-source check (current_setting('role', true),
--        auth.role(), current_setting('request.jwt.claim.role', true)) matching 20261216210000.
--      - Exclude non-refundable coalesce(orders.addon_amount, 0) from refundable cap and
--        full-refund threshold (aligning with 20261208210000_product_value_added_services.sql).
--      - Reject shared guest pool accounts (*@guest.jianlian.shop) from balance auto-refund.
--   2. public.publish_legal_document_atomic(uuid, uuid, text)
--      - Upgrade service_role gate to 3-source check while preserving is_super_admin guard.
--   3. public.complete_account_recharge_late_payment_manual_v1(...)
--      - Upgrade service_role gate to 3-source check while preserving is_admin, site-fee,
--        trusted-time, and principal-only atomic credit guards.
--
-- SAFETY GUARANTEES:
--   - Forward-only, transactional, idempotent; ZERO existing business data modified.
--   - Preserves original function signatures, SECURITY DEFINER, search_path, and ACLs.
--   - Does NOT touch BEP20 automatic settlement functions or settings.
-- ============================================================================

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
declare
  v_index text;
begin
  if to_regclass('public.orders') is null
     or to_regclass('public.profiles') is null
     or to_regclass('public.refund_requests') is null
     or to_regclass('public.refund_status_logs') is null
     or to_regclass('public.balance_transactions') is null
     or to_regclass('public.referral_commissions') is null then
    raise exception 'RPC_HARDENING_PREFLIGHT_AUTO_REFUND_TABLES_MISSING';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'orders'
      and column_name = 'addon_amount'
  ) then
    raise exception 'RPC_HARDENING_PREFLIGHT_ORDERS_ADDON_AMOUNT_MISSING';
  end if;

  if to_regprocedure('public.is_super_admin(uuid)') is null
     or to_regclass('public.legal_documents') is null then
    raise exception 'RPC_HARDENING_PREFLIGHT_LEGAL_PUBLISH_DEPENDENCY_MISSING';
  end if;

  if to_regprocedure('public.is_admin(uuid)') is null
     or to_regclass('public.recharge_review_events') is null
     or to_regclass('public.account_recharges') is null
     or to_regclass('public.payment_sessions') is null then
    raise exception 'RPC_HARDENING_PREFLIGHT_LATE_PAYMENT_DEPENDENCY_MISSING';
  end if;

  foreach v_index in array array[
    'balance_transactions_business_unique',
    'account_recharges_provider_trade_no_unique',
    'payment_sessions_provider_order_unique',
    'payment_sessions_provider_transaction_unique'
  ] loop
    if not exists (
      select 1 from pg_catalog.pg_index
      where indexrelid = to_regclass('public.' || v_index)
        and indisunique
        and indisvalid
    ) then
      raise exception 'RPC_HARDENING_PREFLIGHT_UNIQUE_INDEX_MISSING: %', v_index;
    end if;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. public.system_auto_refund_order_to_balance
--    Preserves signature, SECURITY DEFINER, search_path = public, and service_role ACL.
-- ----------------------------------------------------------------------------
create or replace function public.system_auto_refund_order_to_balance(
  p_order_id uuid,
  p_refund_amount numeric default null,
  p_reason text default null,
  p_request_id text default null,
  p_user_visible_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_session_role text := coalesce(current_setting('role', true), '');
  v_auth_role text := coalesce(auth.role(), '');
  v_is_service boolean := (v_session_role = 'service_role' or v_auth_role = 'service_role' or v_jwt_role = 'service_role');
  v_order public.orders;
  v_profile public.profiles;
  v_auth_email text;
  v_reason text := btrim(coalesce(p_reason, '上游通道暂时缺货，系统自动退回站内余额'));
  v_visible_note text := coalesce(
    nullif(btrim(coalesce(p_user_visible_note, '')), ''),
    '上游通道暂时缺货，系统已自动将对应金额退回至您的站内余额'
  );
  v_req_id text := nullif(btrim(coalesce(p_request_id, '')), '');
  v_product_cap numeric(18, 6);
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
begin
  if not v_is_service then
    raise exception 'SYSTEM_REFUND_SERVICE_ROLE_REQUIRED';
  end if;

  if length(v_reason) = 0 then
    v_reason := '上游通道暂时缺货，系统自动退回站内余额';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'REFUND_ORDER_NOT_FOUND';
  end if;

  if v_order.user_id is null then
    raise exception 'REFUND_ORDER_NO_USER_ACCOUNT';
  end if;

  select * into v_profile
  from public.profiles
  where id = v_order.user_id
  for update;

  if not found then
    raise exception 'REFUND_USER_PROFILE_NOT_FOUND';
  end if;

  select u.email into v_auth_email
  from auth.users u
  where u.id = v_order.user_id;

  if lower(btrim(coalesce(v_profile.email, ''))) like '%@guest.jianlian.shop'
     or lower(btrim(coalesce(v_auth_email, ''))) like '%@guest.jianlian.shop' then
    raise exception 'REFUND_GUEST_USER_NOT_ALLOWED';
  end if;

  v_biz_id := coalesce(v_req_id, 'AUTO-OOS-RF-' || v_order.order_no);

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
      'refund_amount', v_existing.amount,
      'refunded_amount', v_existing.amount,
      'transaction_no', v_existing.transaction_no,
      'balance_after', v_existing.balance_after,
      'fully_refunded', coalesce(v_order.refund_status, '') = 'full'
    );
  end if;

  if coalesce(v_order.payment_status, '') not in ('paid', 'partially_refunded') then
    raise exception 'REFUND_ORDER_NOT_PAID';
  end if;

  v_product_cap := round(
    greatest(0, coalesce(v_order.total_amount, 0) - greatest(0, coalesce(v_order.addon_amount, 0)))::numeric,
    6
  );
  v_refundable := round(greatest(0, v_product_cap - coalesce(v_order.refunded_amount, 0))::numeric, 6);
  if v_refundable <= 0 then
    raise exception 'REFUND_ORDER_ALREADY_REFUNDED';
  end if;

  v_amount := round(least(v_refundable, coalesce(p_refund_amount, v_refundable))::numeric, 6);
  if v_amount <= 0 then
    raise exception 'REFUND_AMOUNT_INVALID';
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
    'auto_out_of_stock_refund',
    v_reason,
    v_amount,
    v_amount,
    coalesce(v_order.currency, 'CNY'),
    'succeeded',
    'balance',
    'system_balance_refunded',
    v_reason,
    v_visible_note,
    null,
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
    null,
    'system',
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
      'request_id', v_biz_id,
      'source', 'auto_out_of_stock_refund'
    )
  );

  v_new_refunded := round((coalesce(v_order.refunded_amount, 0) + v_amount)::numeric, 6);
  v_full_refund := (v_new_refunded >= v_product_cap);

  update public.orders
  set refunded_amount = v_new_refunded,
      refund_status = case when v_full_refund then 'full' else 'partial' end,
      status = case when v_full_refund then 'refunded' else status end,
      payment_status = case when v_full_refund then 'refunded' else payment_status end,
      admin_note = case
        when nullif(btrim(coalesce(admin_note, '')), '') is null then '[自动退款] ' || v_reason
        else admin_note || chr(10) || '[自动退款] ' || v_reason
      end,
      updated_at = now()
  where id = v_order.id;

  if v_full_refund then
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
    'fully_refunded', v_full_refund,
    'full_refund', v_full_refund,
    'order_status', case when v_full_refund then 'refunded' else v_order.status end,
    'payment_status', case when v_full_refund then 'refunded' else v_order.payment_status end,
    'balance_before', v_before_balance,
    'balance_after', v_after_balance,
    'transaction_no', v_tx_no
  );
end;
$fn$;

revoke all on function public.system_auto_refund_order_to_balance(uuid, numeric, text, text, text) from public, anon, authenticated;
grant execute on function public.system_auto_refund_order_to_balance(uuid, numeric, text, text, text) to service_role;

-- ----------------------------------------------------------------------------
-- 2. public.publish_legal_document_atomic
--    Preserves signature, SECURITY DEFINER, search_path = pg_catalog, public, and ACL.
-- ----------------------------------------------------------------------------
create or replace function public.publish_legal_document_atomic(
  p_document_id uuid,
  p_published_by uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_session_role text := coalesce(current_setting('role', true), '');
  v_auth_role text := coalesce(auth.role(), '');
  v_is_service boolean := (v_session_role = 'service_role' or v_auth_role = 'service_role' or v_jwt_role = 'service_role');
  v_doc public.legal_documents;
  v_published public.legal_documents;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_now timestamptz := now();
begin
  if not v_is_service then
    raise exception 'LEGAL_PUBLISH_SERVICE_ROLE_REQUIRED' using errcode = '42501';
  end if;

  if p_published_by is null or not public.is_super_admin(p_published_by) then
    raise exception 'LEGAL_PUBLISH_SUPER_ADMIN_REQUIRED' using errcode = '42501';
  end if;

  if p_document_id is null then
    raise exception 'LEGAL_DOCUMENT_ID_REQUIRED' using errcode = '22023';
  end if;

  if v_reason = '' or char_length(v_reason) > 500 then
    raise exception 'LEGAL_PUBLISH_REASON_INVALID' using errcode = '22023';
  end if;

  select *
    into v_doc
  from public.legal_documents
  where id = p_document_id
  for update;

  if not found then
    raise exception 'LEGAL_DOCUMENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_doc.status <> 'draft' then
    raise exception 'LEGAL_DOCUMENT_NOT_DRAFT' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('legal_publish:' || v_doc.document_type, 0));

  update public.legal_documents
     set status = 'archived',
         updated_at = v_now
   where document_type = v_doc.document_type
     and status = 'published';

  update public.legal_documents
     set status = 'published',
         published_at = v_now,
         published_by = p_published_by,
         publish_reason = v_reason,
         effective_at = coalesce(v_doc.effective_at, v_now),
         updated_at = v_now
   where id = p_document_id
     and status = 'draft'
   returning * into v_published;

  if not found then
    raise exception 'LEGAL_PUBLISH_CONFLICT' using errcode = '40001';
  end if;

  return to_jsonb(v_published);
end;
$fn$;

revoke all on function public.publish_legal_document_atomic(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.publish_legal_document_atomic(uuid, uuid, text) to service_role;

-- ----------------------------------------------------------------------------
-- 3. public.complete_account_recharge_late_payment_manual_v1
--    Preserves signature, SECURITY DEFINER, search_path = pg_catalog, public, and ACL.
-- ----------------------------------------------------------------------------
create or replace function public.complete_account_recharge_late_payment_manual_v1(
  p_recharge_id uuid, p_session_id uuid, p_user_id uuid,
  p_session_no text, p_provider_order_no text, p_amount numeric, p_paid_at timestamptz,
  p_recharge_created_at timestamptz, p_recharge_expires_at timestamptz,
  p_session_created_at timestamptz, p_session_expires_at timestamptz,
  p_admin_id uuid, p_reason text, p_request_id text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_session_role text := coalesce(current_setting('role', true), '');
  v_auth_role text := coalesce(auth.role(), '');
  v_is_service boolean := (v_session_role = 'service_role' or v_auth_role = 'service_role' or v_jwt_role = 'service_role');
  r public.account_recharges;
  s public.payment_sessions;
  t public.balance_transactions;
  v_before numeric;
  v_after numeric;
  v_count bigint;
  v_site_fee numeric;
  v_expected_fee numeric;
begin
  if not v_is_service or p_admin_id is null
     or not public.is_admin(p_admin_id) then
    raise exception 'LATE_PAYMENT_ADMIN_REQUIRED';
  end if;
  if nullif(btrim(p_reason), '') is null or length(p_reason) > 500
     or p_reason ~* 'sb_secret_|-----BEGIN|https?://|eyJ[a-zA-Z0-9_-]{20}|(secret|token|signature|merchant.?key)[[:space:]]*[:=]'
     or nullif(btrim(p_request_id), '') is null or length(p_request_id) > 160 then
    raise exception 'LATE_PAYMENT_REVIEW_REASON_REQUIRED';
  end if;

  -- Match canonical complete_payment_session lock ordering (session -> recharge -> profile).
  select * into s from public.payment_sessions where id = p_session_id for update;
  if not found then raise exception 'LATE_PAYMENT_SESSION_MISSING'; end if;
  select * into r from public.account_recharges where id = p_recharge_id for update;
  if not found then raise exception 'LATE_PAYMENT_RECHARGE_MISSING'; end if;

  if r.provider is distinct from 'snpay' or s.provider is distinct from 'snpay'
     or r.channel_code not in ('alipay', 'alipay_invoice', 'wechat') or r.channel_code is null
     or s.channel_code is distinct from r.channel_code
     or r.currency is distinct from 'CNY' or s.currency is distinct from 'CNY'
     or r.user_id is distinct from p_user_id or s.user_id is distinct from r.user_id
     or s.business_type is distinct from 'recharge' or s.business_id is distinct from r.id
     or s.business_no is distinct from r.recharge_no
     or s.session_no is distinct from p_session_no
     or nullif(btrim(p_provider_order_no), '') is null
     or s.provider_order_no is distinct from p_provider_order_no
     or (s.provider_transaction_id is not null and s.provider_transaction_id <> p_provider_order_no)
     or (r.provider_trade_no is not null and r.provider_trade_no <> p_provider_order_no) then
    raise exception 'LATE_PAYMENT_IDENTITY_CONFLICT';
  end if;

  select count(*) into v_count from public.payment_sessions
    where business_type = 'recharge' and business_id = r.id
      and provider = 'snpay' and nullif(btrim(provider_order_no), '') is not null;
  if v_count <> 1 then raise exception 'LATE_PAYMENT_SESSION_AMBIGUOUS'; end if;

  -- Validate principal (p_amount) and channel-allowed site fee breakdown (LATE_PAYMENT_SITE_FEE_COMPAT_V1).
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2)
     or r.amount is distinct from p_amount
     or r.requested_amount is distinct from p_amount
     or r.payable_amount is null or r.payable_amount <> round(r.payable_amount, 2)
     or s.payable_amount is distinct from r.payable_amount then
    raise exception 'LATE_PAYMENT_AMOUNT_CONFLICT';
  end if;

  v_site_fee := round((r.payable_amount - p_amount)::numeric, 2);
  v_expected_fee := case
    when r.channel_code = 'alipay_invoice' then round((p_amount * 0.05)::numeric, 2)
    when r.channel_code = 'wechat' and v_site_fee <> 0 then round((p_amount * 0.015)::numeric, 2)
    else 0::numeric
  end;
  if v_site_fee < 0
     or v_site_fee is distinct from v_expected_fee
     or r.payable_amount is distinct from round((p_amount + v_expected_fee)::numeric, 2)
     or (r.fee_amount is not null and r.fee_amount is distinct from v_expected_fee)
     or (s.fee_amount is not null and s.fee_amount is distinct from v_expected_fee) then
    raise exception 'LATE_PAYMENT_AMOUNT_CONFLICT';
  end if;

  if p_paid_at is null or not isfinite(p_paid_at)
     or r.created_at is distinct from p_recharge_created_at
     or s.created_at is distinct from p_session_created_at
     or r.expires_at is distinct from p_recharge_expires_at
     or s.expires_at is distinct from p_session_expires_at
     or r.expires_at is null or s.expires_at is null
     or p_paid_at <= r.created_at or p_paid_at <= s.created_at
     or p_paid_at <= r.expires_at or p_paid_at <= s.expires_at
     or p_paid_at > statement_timestamp() + interval '5 minutes' then
    raise exception 'LATE_PAYMENT_TRUSTED_TIME_INVALID';
  end if;

  if exists (select 1 from public.payment_sessions x where x.id <> s.id
      and (x.provider_order_no = p_provider_order_no or x.provider_transaction_id = p_provider_order_no))
     or exists (select 1 from public.account_recharges x where x.id <> r.id
      and x.provider_trade_no = p_provider_order_no) then
    raise exception 'LATE_PAYMENT_PROVIDER_TRANSACTION_REUSED';
  end if;

  select count(*) into v_count from public.balance_transactions
    where business_id = r.recharge_no and status = 'completed';
  select * into t from public.balance_transactions where business_id = r.recharge_no
    and status = 'completed' limit 1;
  if r.status = 'succeeded' and r.exception_type = 'snpay_late_payment_manual_v1' then
    if v_count <> 1 or t.business_type <> 'account_recharge' or t.direction <> 'credit'
       or t.user_id <> r.user_id or t.amount <> p_amount or t.currency <> 'CNY'
       or r.credited_amount is distinct from p_amount or r.completed_at is null
       or r.paid_at is distinct from p_paid_at or s.status <> 'paid'
       or s.paid_at is distinct from p_paid_at then
      raise exception 'LATE_PAYMENT_IDEMPOTENCY_CONFLICT';
    end if;
    return jsonb_build_object('ok', true, 'idempotent', true);
  end if;

  if r.status is distinct from 'expired' or s.status is distinct from 'expired'
     or r.credited_amount is distinct from 0::numeric or r.completed_at is not null
     or v_count <> 0 then
    raise exception 'LATE_PAYMENT_EXISTING_CREDIT_OR_STATUS_CONFLICT';
  end if;

  -- Dedicated atomic accounting credits ONLY principal (p_amount), never site/external fees.
  select balance into v_before from public.profiles where id = r.user_id for update;
  if not found or v_before is null then raise exception 'LATE_PAYMENT_PROFILE_MISSING'; end if;
  v_after := v_before + p_amount;
  update public.profiles set balance = v_after, updated_at = now() where id = r.user_id;
  insert into public.balance_transactions (
    user_id, transaction_no, business_type, business_id, direction, amount,
    balance_before, balance_after, currency, status, remark, metadata
  ) values (
    r.user_id, 'BT' || replace(gen_random_uuid()::text, '-', ''), 'account_recharge', r.recharge_no,
    'credit', p_amount, v_before, v_after, 'CNY', 'completed', '过期付款管理员核验入账',
    jsonb_build_object(
      'manualLatePayment', true,
      'provider', 'snpay',
      'providerOrderPresent', true,
      'payableAmount', r.payable_amount,
      'siteFeeAmount', v_site_fee
    )
  );
  update public.account_recharges
     set status = 'succeeded',
         received_amount = r.payable_amount,
         credited_amount = p_amount,
         paid_at = p_paid_at,
         completed_at = now(),
         provider_trade_no = p_provider_order_no,
         reviewed_at = now(),
         reviewed_by = p_admin_id,
         review_reason = btrim(p_reason),
         exception_type = 'snpay_late_payment_manual_v1',
         callback_status = 'manual_review',
         updated_at = now()
   where id = r.id;
  update public.payment_sessions
     set status = 'paid',
         paid_at = p_paid_at,
         provider_transaction_id = p_provider_order_no,
         reconcile_status = 'matched',
         last_error = null,
         last_synced_at = now(),
         updated_at = now()
   where id = s.id;
  insert into public.recharge_review_events (
    recharge_id, recharge_no, actor_user_id, actor_type, action, from_status, to_status, reason, request_id, metadata
  ) values (
    r.id, r.recharge_no, p_admin_id, 'admin', 'approve_late_payment', 'expired', 'succeeded', btrim(p_reason), p_request_id,
    jsonb_build_object(
      'provider', 'snpay',
      'channel', r.channel_code,
      'principalAmount', p_amount,
      'payableAmount', r.payable_amount,
      'siteFeeAmount', v_site_fee,
      'providerOrderPresent', true,
      'providerPaidAt', p_paid_at,
      'expiresAt', r.expires_at,
      'paidAfterExpirySeconds', extract(epoch from (p_paid_at - r.expires_at))
    )
  );
  return jsonb_build_object('ok', true, 'idempotent', false);
end;
$$;

revoke all on function public.complete_account_recharge_late_payment_manual_v1(
  uuid, uuid, uuid, text, text, numeric, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, uuid, text, text
) from public, anon, authenticated;
grant execute on function public.complete_account_recharge_late_payment_manual_v1(
  uuid, uuid, uuid, text, text, numeric, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, uuid, text, text
) to service_role;

commit;
