-- ============================================================================
-- Migration: 20261217181000_batch2_eco_refund_multi_qty_egress_auth_otps.sql
-- Purpose:
--   Batch B — Cross-site risk controls, refund authorization & partial-refund
--   hardening, multi-qty supplier delivery status fix, SQL aggregation RPCs
--   for admin dashboard egress reduction, and persistent auth_email_otps +
--   O(1) auth lookup / session revocation RPCs.
--
-- Safety & Scope Boundaries:
--   - Forward-only, transactional, lock_timeout=5s, statement_timeout=60s.
--   - ZERO historical data backfill; ZERO changes to existing balances/orders.
--   - STRICTLY EXCLUDES all 2026-07 frozen BEP20 automatic settlement /
--     overpayment / underpayment functions.
--   - All service-role RPCs use 3-source sb_secret_ detection, SECURITY DEFINER,
--     explicit search_path, and strict least-privilege ACLs.
-- ============================================================================

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ============================================================================
-- 1. [JL-P0-ECO-COOL] Sync auth.users email changes -> public.profiles
--    Atomically mirrors email & sets email_changed_at = now() so native
--    supabase.auth.updateUser({ email }) cannot bypass the 72h eco cooldown.
-- ============================================================================
create or replace function public.sync_profile_email_from_auth_users()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_old_email text := lower(btrim(coalesce(old.email, '')));
  v_new_email text := lower(btrim(coalesce(new.email, '')));
begin
  if v_old_email is distinct from v_new_email and v_new_email <> '' then
    perform pg_catalog.set_config('jianlian.internal_email_sync', 'on', true);
    update public.profiles
       set email = new.email,
           email_changed_at = case when v_old_email <> '' then now() else email_changed_at end,
           updated_at = now()
     where id = new.id;
    perform pg_catalog.set_config('jianlian.internal_email_sync', '', true);
  end if;
  return new;
end;
$fn$;

revoke all on function public.sync_profile_email_from_auth_users()
  from public, anon, authenticated, service_role;

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
after update of email on auth.users
for each row
execute function public.sync_profile_email_from_auth_users();

-- ============================================================================
-- 2. [JL-P0-ECO-COOL] Harden get_eco_transfer_out_eligibility &
--    create_eco_transfer_out_atomic:
--    - Include admin_adjustment debits in v_eligible_debits
--    - Enforce auth.users.email === profiles.email (and p_normalized_email)
--    - Block synthetic @guest.jianlian.shop accounts
--    - Enforce account_status='active', risk_status not in ('blocked','high_risk'),
--      deleted_at is null, anonymized_at is null
-- ============================================================================
create or replace function public.get_eco_transfer_out_eligibility(
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_jwt_role text := coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '');
  v_session_role text := coalesce(pg_catalog.current_setting('role', true), '');
  v_auth_role text := coalesce(auth.role(), '');
  v_is_service boolean := (v_session_role = 'service_role' or v_auth_role = 'service_role' or v_jwt_role = 'service_role');
  v_profile public.profiles;
  v_auth_email text := null;
  v_profile_email text := '';
  v_norm_auth_email text := '';
  v_is_guest boolean := false;
  v_email_mismatch boolean := false;
  v_account_blocked boolean := false;
  v_blocked_reason text := null;
  v_eligible_credits numeric(18, 6) := 0;
  v_eligible_debits numeric(18, 6) := 0;
  v_paid_transferable_cny numeric(18, 6) := 0;
  v_paid_transferable_cents bigint := 0;
  v_matured_commission_cny numeric(18, 6) := 0;
  v_matured_commission_cents bigint := 0;
  v_frozen_commission_cny numeric(18, 6) := 0;
  v_frozen_commission_cents bigint := 0;
  v_pending_out_cents bigint := 0;
  v_total_paid_cny numeric(18, 6) := 0;
  v_in_cooldown boolean := false;
  v_cooldown_until timestamptz := null;
begin
  if not v_is_service then
    raise exception 'ECO_SERVICE_ROLE_REQUIRED';
  end if;

  if p_user_id is null then
    raise exception 'ECO_USER_REQUIRED';
  end if;

  select * into v_profile
  from public.profiles
  where id = p_user_id;

  if not found then
    raise exception 'ECO_PROFILE_NOT_FOUND';
  end if;

  select u.email into v_auth_email
  from auth.users u
  where u.id = p_user_id;

  v_profile_email := lower(btrim(coalesce(v_profile.email, '')));
  v_norm_auth_email := lower(btrim(coalesce(v_auth_email, '')));

  v_is_guest := (
    v_profile_email like '%@guest.jianlian.shop'
    or v_norm_auth_email like '%@guest.jianlian.shop'
  );
  v_email_mismatch := (
    v_norm_auth_email = ''
    or v_profile_email = ''
    or v_profile_email <> v_norm_auth_email
  );

  if v_is_guest then
    v_account_blocked := true;
    v_blocked_reason := 'ECO_GUEST_NOT_ALLOWED';
  elsif v_profile.deleted_at is not null or v_profile.anonymized_at is not null then
    v_account_blocked := true;
    v_blocked_reason := 'ECO_ACCOUNT_DELETED';
  elsif coalesce(v_profile.account_status, 'active') <> 'active' then
    v_account_blocked := true;
    v_blocked_reason := 'ECO_ACCOUNT_RESTRICTED';
  elsif coalesce(v_profile.risk_status, 'normal') in ('blocked', 'high_risk') then
    v_account_blocked := true;
    v_blocked_reason := 'ECO_RISK_BLOCKED';
  elsif v_email_mismatch then
    v_account_blocked := true;
    v_blocked_reason := 'ECO_EMAIL_MISMATCH';
  end if;

  -- Positive whitelist ledger: strictly exclude admin_adjustment credits,
  -- and include admin_adjustment debits so clawbacks reduce transferable funds.
  select
    coalesce(sum(case
      when direction = 'credit'
       and business_type in ('account_recharge', 'promotion', 'refund', 'system', 'eco_transfer_refund')
      then amount else 0 end), 0),
    coalesce(sum(case
      when direction = 'debit'
       and business_type in ('order_payment', 'eco_transfer_out', 'admin_adjustment')
      then amount else 0 end), 0),
    coalesce(sum(case
      when direction = 'credit'
       and business_type in ('account_recharge', 'system')
      then amount else 0 end), 0)
  into v_eligible_credits, v_eligible_debits, v_total_paid_cny
  from public.balance_transactions
  where user_id = p_user_id
    and status = 'completed'
    and upper(coalesce(currency, 'CNY')) = 'CNY';

  v_paid_transferable_cny := least(
    greatest(0, coalesce(v_profile.balance, 0)),
    greatest(0, v_eligible_credits - v_eligible_debits)
  );
  v_paid_transferable_cents := floor((v_paid_transferable_cny * 100)::numeric)::bigint;

  select
    coalesce(sum(case
      when status = 'available'
        or (status = 'pending' and available_at is not null and available_at <= now())
      then commission_amount else 0 end), 0),
    coalesce(sum(case
      when status = 'pending' and (available_at is null or available_at > now())
      then commission_amount else 0 end), 0)
  into v_matured_commission_cny, v_frozen_commission_cny
  from public.referral_commissions
  where referrer_id = p_user_id;

  v_matured_commission_cents := floor((greatest(0, v_matured_commission_cny) * 100)::numeric)::bigint;
  v_frozen_commission_cents := floor((greatest(0, v_frozen_commission_cny) * 100)::numeric)::bigint;

  select coalesce(sum(amount_cents), 0)
  into v_pending_out_cents
  from public.eco_transfer_out
  where user_id = p_user_id
    and status = 'pending_audit';

  if v_profile.email_changed_at is not null then
    v_cooldown_until := v_profile.email_changed_at + interval '72 hours';
    v_in_cooldown := (v_cooldown_until > now());
  end if;

  return jsonb_build_object(
    'user_id', p_user_id,
    'profile_balance_cny', round(coalesce(v_profile.balance, 0)::numeric, 2),
    'paid_transferable_cents', v_paid_transferable_cents,
    'matured_commission_cents', v_matured_commission_cents,
    'frozen_commission_cents', v_frozen_commission_cents,
    'pending_audit_cents', v_pending_out_cents,
    'total_paid_cents', floor((greatest(0, v_total_paid_cny) * 100)::numeric)::bigint,
    'in_email_cooldown', v_in_cooldown,
    'email_changed_at', v_profile.email_changed_at,
    'email_cooldown_until', v_cooldown_until,
    'registered_at', v_profile.created_at,
    'account_blocked', v_account_blocked,
    'email_mismatch', v_email_mismatch,
    'blocked_reason', v_blocked_reason
  );
end;
$fn$;

revoke all on function public.get_eco_transfer_out_eligibility(uuid) from public, anon, authenticated;
grant execute on function public.get_eco_transfer_out_eligibility(uuid) to service_role;

create or replace function public.create_eco_transfer_out_atomic(
  p_transfer_id text,
  p_user_id uuid,
  p_normalized_email text,
  p_email_sha256 text,
  p_target_site text,
  p_fund_source text,
  p_amount_cents bigint,
  p_frozen_at_unix bigint,
  p_expires_at_unix bigint,
  p_source_freeze_proof text,
  p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_jwt_role text := coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '');
  v_session_role text := coalesce(pg_catalog.current_setting('role', true), '');
  v_auth_role text := coalesce(auth.role(), '');
  v_is_service boolean := (v_session_role = 'service_role' or v_auth_role = 'service_role' or v_jwt_role = 'service_role');
  v_profile public.profiles;
  v_auth_email text := null;
  v_norm_profile_email text := '';
  v_norm_auth_email text := '';
  v_norm_input_email text := lower(btrim(coalesce(p_normalized_email, '')));
  v_amount_cny numeric(12, 2);
  v_before_balance numeric(18, 6);
  v_after_settle numeric(18, 6);
  v_after_debit numeric(18, 6);
  v_eligible_credits numeric(18, 6) := 0;
  v_eligible_debits numeric(18, 6) := 0;
  v_paid_transferable_cny numeric(18, 6) := 0;
  v_commission_ids uuid[];
  v_available_comm numeric(12, 2) := 0;
  v_comm_count integer := 0;
  v_promo_tx_no text := null;
  v_promo_created_at timestamptz := null;
  v_debit_created_at timestamptz := null;
  v_debit_tx_no text;
  v_out public.eco_transfer_out;
begin
  if not v_is_service then
    raise exception 'ECO_SERVICE_ROLE_REQUIRED';
  end if;

  if p_user_id is null then
    raise exception 'ECO_USER_REQUIRED';
  end if;

  if coalesce(p_target_site, '') not in ('weavetok', 'naifuair') then
    raise exception 'ONE_WAY_VALVE_BLOCKED';
  end if;

  if coalesce(p_fund_source, '') not in ('paid_balance', 'matured_commission') then
    raise exception 'ECO_INVALID_FUND_SOURCE';
  end if;

  if p_amount_cents is null or p_amount_cents < 100 or p_amount_cents > 20000 then
    raise exception 'AMOUNT_OUT_OF_RANGE';
  end if;

  if coalesce(p_transfer_id, '') !~ '^eco_jl_(nf|wt)_[a-z0-9]{20}$'
     or (p_target_site = 'weavetok' and left(p_transfer_id, 10) <> 'eco_jl_wt_')
     or (p_target_site = 'naifuair' and left(p_transfer_id, 10) <> 'eco_jl_nf_') then
    raise exception 'ECO_INVALID_TRANSFER_ID';
  end if;

  if coalesce(p_email_sha256, '') !~ '^[0-9a-f]{64}$'
     or v_norm_input_email = ''
     or nullif(btrim(coalesce(p_source_freeze_proof, '')), '') is null
     or p_frozen_at_unix is null
     or p_expires_at_unix is null
     or p_expires_at_unix <= p_frozen_at_unix then
    raise exception 'ECO_INVALID_PROOF_PAYLOAD';
  end if;

  -- Lock order invariant: ALWAYS lock profiles row first to serialize all concurrent balance mutations.
  select * into v_profile
  from public.profiles
  where id = p_user_id
  for update;

  if not found then
    raise exception 'ECO_PROFILE_NOT_FOUND';
  end if;

  select u.email into v_auth_email
  from auth.users u
  where u.id = p_user_id;

  v_norm_profile_email := lower(btrim(coalesce(v_profile.email, '')));
  v_norm_auth_email := lower(btrim(coalesce(v_auth_email, '')));

  if v_norm_profile_email like '%@guest.jianlian.shop'
     or v_norm_auth_email like '%@guest.jianlian.shop'
     or v_norm_input_email like '%@guest.jianlian.shop' then
    raise exception 'ECO_GUEST_NOT_ALLOWED';
  end if;

  if v_profile.deleted_at is not null
     or v_profile.anonymized_at is not null
     or coalesce(v_profile.account_status, 'active') <> 'active'
     or coalesce(v_profile.risk_status, 'normal') in ('blocked', 'high_risk') then
    raise exception 'ECO_ACCOUNT_RESTRICTED';
  end if;

  if v_norm_auth_email = ''
     or v_norm_profile_email = ''
     or v_norm_profile_email <> v_norm_auth_email
     or v_norm_input_email <> v_norm_auth_email then
    raise exception 'ECO_EMAIL_MISMATCH';
  end if;

  if exists (select 1 from public.eco_transfer_out where transfer_id = p_transfer_id) then
    raise exception 'DUPLICATE_TRANSFER_ID';
  end if;

  if v_profile.email_changed_at is not null
     and v_profile.email_changed_at + interval '72 hours' > now() then
    raise exception 'EMAIL_CHANGE_COOLDOWN';
  end if;

  v_amount_cny := round((p_amount_cents::numeric / 100.0), 2);
  v_before_balance := coalesce(v_profile.balance, 0);

  if p_fund_source = 'matured_commission' then
    update public.referral_commissions
    set status = 'available',
        updated_at = now()
    where referrer_id = p_user_id
      and status = 'pending'
      and available_at is not null
      and available_at <= now();

    select array_agg(id), coalesce(round(sum(commission_amount)::numeric, 2), 0), count(*)
    into v_commission_ids, v_available_comm, v_comm_count
    from (
      select id, commission_amount
      from public.referral_commissions
      where referrer_id = p_user_id
        and status = 'available'
      for update
    ) locked_comm;

    if v_comm_count = 0 or floor((v_available_comm * 100)::numeric)::bigint < p_amount_cents then
      raise exception 'INSUFFICIENT_MATURED_FUNDS';
    end if;

    v_after_settle := v_before_balance + v_available_comm;
    v_promo_created_at := clock_timestamp();
    v_promo_tx_no := 'PT' || to_char(v_promo_created_at, 'YYYYMMDDHH24MISS') || upper(substr(md5(p_transfer_id || 'promo' || random()::text), 1, 8));

    update public.referral_commissions
    set status = 'withdrawn',
        withdrawn_at = now(),
        updated_at = now()
    where id = any(v_commission_ids);

    insert into public.balance_transactions (
      user_id, transaction_no, business_type, business_id, direction, amount,
      balance_before, balance_after, currency, status, remark, metadata, created_at, updated_at
    ) values (
      p_user_id, v_promo_tx_no, 'promotion', 'ECO-PROMO-' || p_transfer_id, 'credit', v_available_comm,
      v_before_balance, v_after_settle, 'CNY', 'completed',
      '跨站划转自动结算已解冻推广返佣至余额',
      jsonb_build_object(
        'transfer_id', p_transfer_id,
        'commission_count', v_comm_count,
        'commission_ids', v_commission_ids,
        'destination', 'eco_transfer_out'
      ),
      v_promo_created_at, v_promo_created_at
    );

    v_before_balance := v_after_settle;
    v_after_debit := v_before_balance - v_amount_cny;

    if v_after_debit < 0 then
      raise exception 'INSUFFICIENT_MATURED_FUNDS';
    end if;

    update public.profiles
    set balance = v_after_debit,
        promotion_balance = 0,
        updated_at = now()
    where id = p_user_id;
  else
    -- paid_balance: fail-closed positive whitelist ledger excluding admin_adjustment credits
    -- and including admin_adjustment debits.
    select
      coalesce(sum(case
        when direction = 'credit'
         and business_type in ('account_recharge', 'promotion', 'refund', 'system', 'eco_transfer_refund')
        then amount else 0 end), 0),
      coalesce(sum(case
        when direction = 'debit'
         and business_type in ('order_payment', 'eco_transfer_out', 'admin_adjustment')
        then amount else 0 end), 0)
    into v_eligible_credits, v_eligible_debits
    from public.balance_transactions
    where user_id = p_user_id
      and status = 'completed'
      and upper(coalesce(currency, 'CNY')) = 'CNY';

    v_paid_transferable_cny := least(
      greatest(0, v_before_balance),
      greatest(0, v_eligible_credits - v_eligible_debits)
    );

    if floor((v_paid_transferable_cny * 100)::numeric)::bigint < p_amount_cents
       or v_before_balance < v_amount_cny then
      raise exception 'INSUFFICIENT_MATURED_FUNDS';
    end if;

    v_after_debit := v_before_balance - v_amount_cny;

    update public.profiles
    set balance = v_after_debit,
        updated_at = now()
    where id = p_user_id;
  end if;

  v_debit_created_at := case
    when v_promo_created_at is not null then greatest(clock_timestamp(), v_promo_created_at + interval '1 millisecond')
    else clock_timestamp()
  end;
  v_debit_tx_no := 'ET' || to_char(v_debit_created_at, 'YYYYMMDDHH24MISS') || upper(substr(md5(p_transfer_id || 'debit' || random()::text), 1, 8));

  insert into public.balance_transactions (
    user_id, transaction_no, business_type, business_id, direction, amount,
    balance_before, balance_after, currency, status, remark, metadata, created_at, updated_at
  ) values (
    p_user_id, v_debit_tx_no, 'eco_transfer_out', p_transfer_id, 'debit', v_amount_cny,
    v_before_balance, v_after_debit, 'CNY', 'completed',
    '单向生态划转冻结出站（目标：' || p_target_site || '）',
    jsonb_build_object(
      'transfer_id', p_transfer_id,
      'target_site', p_target_site,
      'fund_source', p_fund_source,
      'amount_cents', p_amount_cents,
      'settled_promo_tx_no', v_promo_tx_no
    ),
    v_debit_created_at, v_debit_created_at
  );

  insert into public.eco_transfer_out (
    transfer_id, user_id, normalized_email, email_sha256, target_site, fund_source,
    amount_cents, amount_cny, status, frozen_at_unix, expires_at_unix,
    source_freeze_proof, debit_transaction_no, metadata
  ) values (
    p_transfer_id, p_user_id, v_norm_input_email, lower(p_email_sha256), p_target_site, p_fund_source,
    p_amount_cents, v_amount_cny, 'pending_audit', p_frozen_at_unix, p_expires_at_unix,
    p_source_freeze_proof, v_debit_tx_no,
    coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object(
      'settled_commission_cny', v_available_comm,
      'settled_promo_tx_no', v_promo_tx_no
    )
  )
  returning * into v_out;

  return jsonb_build_object(
    'ok', true,
    'id', v_out.id,
    'transfer_id', v_out.transfer_id,
    'status', v_out.status,
    'amount_cents', v_out.amount_cents,
    'amount_cny', v_out.amount_cny,
    'balance_after', v_after_debit,
    'debit_transaction_no', v_debit_tx_no,
    'settled_commission_cny', v_available_comm
  );
end;
$fn$;

revoke all on function public.create_eco_transfer_out_atomic(text, uuid, text, text, text, text, bigint, bigint, bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.create_eco_transfer_out_atomic(text, uuid, text, text, text, text, bigint, bigint, bigint, text, jsonb) to service_role;

-- ============================================================================
-- 3. [P1-REFUND-PERM] Harden refund RPC family:
--    - get_order_refundable_amount & get_order_refundable_amount_excluding:
--      allow payment_status IN ('paid', 'partially_refunded')
--    - super_admin_direct_order_refund: require is_super_admin, allow
--      ('paid','partially_refunded'), block @guest.jianlian.shop, subtract
--      in-flight refund_requests, verify idempotency ownership, set
--      partially_refunded on partial refund, release undelivered reserved
--      inventory on full refund, loop multi-row referral_commissions
--    - system_auto_refund_order_to_balance: subtract in-flight refund_requests,
--      set partially_refunded on partial refund, loop multi-row commissions
-- ============================================================================
create or replace function public.get_order_refundable_amount(p_order_id uuid)
returns numeric
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_order public.orders;
  v_product_cap numeric(18, 6) := 0;
  v_succeeded numeric(18, 6) := 0;
  v_processing numeric(18, 6) := 0;
begin
  select * into v_order from public.orders where id = p_order_id limit 1;
  if not found or coalesce(v_order.payment_status, 'unpaid') not in ('paid', 'partially_refunded') then
    return 0;
  end if;

  v_product_cap := greatest(
    round((coalesce(v_order.total_amount, 0) - greatest(0, coalesce(v_order.addon_amount, 0)))::numeric, 6),
    0
  );

  select coalesce(sum(coalesce(approved_amount, requested_amount)), 0)
    into v_succeeded
  from public.refund_requests
  where order_id = p_order_id and status = 'succeeded';

  select coalesce(sum(coalesce(approved_amount, requested_amount)), 0)
    into v_processing
  from public.refund_requests
  where order_id = p_order_id and status in ('requested', 'reviewing', 'approved', 'processing');

  return greatest(
    round((v_product_cap - greatest(v_succeeded, coalesce(v_order.refunded_amount, 0)) - v_processing)::numeric, 6),
    0
  );
end;
$$;

create or replace function public.get_order_refundable_amount_excluding(p_order_id uuid, p_refund_id uuid)
returns numeric
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_order public.orders;
  v_product_cap numeric(18, 6) := 0;
  v_succeeded numeric(18, 6) := 0;
  v_processing numeric(18, 6) := 0;
begin
  select * into v_order from public.orders where id = p_order_id limit 1;
  if not found or coalesce(v_order.payment_status, 'unpaid') not in ('paid', 'partially_refunded') then
    return 0;
  end if;

  v_product_cap := greatest(
    round((coalesce(v_order.total_amount, 0) - greatest(0, coalesce(v_order.addon_amount, 0)))::numeric, 6),
    0
  );

  select coalesce(sum(coalesce(approved_amount, requested_amount)), 0)
    into v_succeeded
  from public.refund_requests
  where order_id = p_order_id and status = 'succeeded' and id <> p_refund_id;

  select coalesce(sum(coalesce(approved_amount, requested_amount)), 0)
    into v_processing
  from public.refund_requests
  where order_id = p_order_id and status in ('requested', 'reviewing', 'approved', 'processing') and id <> p_refund_id;

  return greatest(round((v_product_cap - v_succeeded - v_processing)::numeric, 6), 0);
end;
$$;

revoke all on function public.get_order_refundable_amount(uuid) from public, anon, authenticated;
revoke all on function public.get_order_refundable_amount_excluding(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_order_refundable_amount(uuid) to service_role;
grant execute on function public.get_order_refundable_amount_excluding(uuid, uuid) to service_role;

create or replace function public.super_admin_direct_order_refund(
  p_order_id uuid,
  p_refund_amount numeric default null,
  p_reason text default null,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_admin_id uuid := auth.uid();
  v_order public.orders;
  v_profile public.profiles;
  v_auth_email text;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_req_id text := nullif(btrim(coalesce(p_request_id, '')), '');
  v_product_cap numeric(18, 6);
  v_in_flight numeric(18, 6) := 0;
  v_refundable numeric(18, 6);
  v_amount numeric(18, 6);
  v_before_balance numeric(18, 6);
  v_after_balance numeric(18, 6);
  v_new_refunded numeric(18, 6);
  v_full_refund boolean;
  v_next_payment_status text;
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

  if coalesce(v_order.payment_status, '') not in ('paid', 'partially_refunded') then
    raise exception 'REFUND_ORDER_NOT_PAID';
  end if;

  select coalesce(sum(coalesce(approved_amount, requested_amount)), 0)
    into v_in_flight
  from public.refund_requests
  where order_id = v_order.id
    and status in ('requested', 'reviewing', 'approved', 'processing');

  v_product_cap := round(
    greatest(0, coalesce(v_order.total_amount, 0) - greatest(0, coalesce(v_order.addon_amount, 0)))::numeric,
    6
  );
  v_refundable := round(
    greatest(0, v_product_cap - coalesce(v_order.refunded_amount, 0) - coalesce(v_in_flight, 0))::numeric,
    6
  );
  if v_refundable <= 0 then
    raise exception 'REFUND_ORDER_ALREADY_REFUNDED';
  end if;

  v_amount := round(coalesce(p_refund_amount, v_refundable)::numeric, 6);
  if v_amount <= 0 or v_amount > v_refundable then
    raise exception 'REFUND_AMOUNT_EXCEEDS_REFUNDABLE';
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
    refund_no, order_id, user_id, request_type, reason_code, reason_detail,
    requested_amount, approved_amount, currency, status, refund_method,
    provider_status, review_note, user_visible_note, reviewed_by, reviewed_at, completed_at, client_request_id
  ) values (
    v_refund_no, v_order.id, v_order.user_id, 'refund', 'admin_direct_refund', v_reason,
    v_amount, v_amount, coalesce(v_order.currency, 'CNY'), 'succeeded', 'balance',
    'admin_balance_refunded', v_reason,
    case
      when coalesce(v_order.addon_amount, 0) > 0
        then '管理员已将商品售价部分退回至您的账户余额（增值服务费不参与退款）'
      else '管理员已将订单金额退回至您的账户余额'
    end,
    v_admin_id, now(), now(), v_biz_id
  ) returning id into v_refund_id;

  insert into public.refund_status_logs (
    refund_id, order_id, from_status, to_status, operator_id, operator_type, note
  ) values (
    v_refund_id, v_order.id, null, 'succeeded', v_admin_id, 'admin', v_reason
  );

  insert into public.balance_transactions (
    user_id, transaction_no, business_type, business_id, direction, amount,
    balance_before, balance_after, currency, status, remark, metadata
  ) values (
    v_order.user_id, v_tx_no, 'refund', v_biz_id, 'credit', v_amount,
    v_before_balance, v_after_balance, coalesce(v_order.currency, 'CNY'), 'completed',
    '订单退款：' || v_order.order_no || '（' || v_reason || '）',
    jsonb_build_object(
      'refund_id', v_refund_id,
      'refund_no', v_refund_no,
      'order_id', v_order.id,
      'order_no', v_order.order_no,
      'admin_id', v_admin_id,
      'request_id', v_biz_id,
      'excluded_addon_amount', coalesce(v_order.addon_amount, 0)
    )
  );

  v_new_refunded := round((coalesce(v_order.refunded_amount, 0) + v_amount)::numeric, 6);
  v_full_refund := (v_new_refunded >= v_product_cap);
  v_next_payment_status := case when v_full_refund then 'refunded' else 'partially_refunded' end;

  update public.orders
  set refunded_amount = v_new_refunded,
      refund_status = case when v_full_refund then 'full' else 'partial' end,
      status = case when v_full_refund then 'refunded' else status end,
      payment_status = v_next_payment_status,
      admin_note = case
        when nullif(btrim(coalesce(admin_note, '')), '') is null then '[退款] ' || v_reason
        else admin_note || chr(10) || '[退款] ' || v_reason
      end,
      updated_at = now()
  where id = v_order.id;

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

  if v_full_refund then
    for v_referrer_id in
      with cancelled as (
        update public.referral_commissions
        set status = 'cancelled',
            updated_at = now()
        where order_id = v_order.id
          and status in ('pending', 'available')
        returning referrer_id
      )
      select distinct referrer_id from cancelled where referrer_id is not null
    loop
      update public.profiles p
      set promotion_balance = coalesce((
        select sum(commission_amount)
        from public.referral_commissions rc
        where rc.referrer_id = p.id
          and rc.status = 'available'
      ), 0)
      where p.id = v_referrer_id;
    end loop;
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
    'excluded_addon_amount', coalesce(v_order.addon_amount, 0),
    'fully_refunded', v_full_refund,
    'full_refund', v_full_refund,
    'released_reserved_inventory', v_released_reserved_inventory,
    'order_status', case when v_full_refund then 'refunded' else v_order.status end,
    'payment_status', v_next_payment_status,
    'balance_before', v_before_balance,
    'balance_after', v_after_balance,
    'transaction_no', v_tx_no
  );
end;
$fn$;

revoke all on function public.super_admin_direct_order_refund(uuid, numeric, text, text) from public, anon;
grant execute on function public.super_admin_direct_order_refund(uuid, numeric, text, text) to authenticated, service_role;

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
  v_jwt_role text := coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '');
  v_session_role text := coalesce(pg_catalog.current_setting('role', true), '');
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
  v_in_flight numeric(18, 6) := 0;
  v_refundable numeric(18, 6);
  v_amount numeric(18, 6);
  v_before_balance numeric(18, 6);
  v_after_balance numeric(18, 6);
  v_new_refunded numeric(18, 6);
  v_full_refund boolean;
  v_next_payment_status text;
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

  select coalesce(sum(coalesce(approved_amount, requested_amount)), 0)
    into v_in_flight
  from public.refund_requests
  where order_id = v_order.id
    and status in ('requested', 'reviewing', 'approved', 'processing');

  v_product_cap := round(
    greatest(0, coalesce(v_order.total_amount, 0) - greatest(0, coalesce(v_order.addon_amount, 0)))::numeric,
    6
  );
  v_refundable := round(
    greatest(0, v_product_cap - coalesce(v_order.refunded_amount, 0) - coalesce(v_in_flight, 0))::numeric,
    6
  );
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
    refund_no, order_id, user_id, request_type, reason_code, reason_detail,
    requested_amount, approved_amount, currency, status, refund_method,
    provider_status, review_note, user_visible_note, reviewed_by, reviewed_at, completed_at, client_request_id
  ) values (
    v_refund_no, v_order.id, v_order.user_id, 'refund', 'auto_out_of_stock_refund', v_reason,
    v_amount, v_amount, coalesce(v_order.currency, 'CNY'), 'succeeded', 'balance',
    'system_balance_refunded', v_reason, v_visible_note, null, now(), now(), v_biz_id
  ) returning id into v_refund_id;

  insert into public.refund_status_logs (
    refund_id, order_id, from_status, to_status, operator_id, operator_type, note
  ) values (
    v_refund_id, v_order.id, null, 'succeeded', null, 'system', v_reason
  );

  insert into public.balance_transactions (
    user_id, transaction_no, business_type, business_id, direction, amount,
    balance_before, balance_after, currency, status, remark, metadata
  ) values (
    v_order.user_id, v_tx_no, 'refund', v_biz_id, 'credit', v_amount,
    v_before_balance, v_after_balance, coalesce(v_order.currency, 'CNY'), 'completed',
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
  v_next_payment_status := case when v_full_refund then 'refunded' else 'partially_refunded' end;

  update public.orders
  set refunded_amount = v_new_refunded,
      refund_status = case when v_full_refund then 'full' else 'partial' end,
      status = case when v_full_refund then 'refunded' else status end,
      payment_status = v_next_payment_status,
      admin_note = case
        when nullif(btrim(coalesce(admin_note, '')), '') is null then '[自动退款] ' || v_reason
        else admin_note || chr(10) || '[自动退款] ' || v_reason
      end,
      updated_at = now()
  where id = v_order.id;

  if v_full_refund then
    for v_referrer_id in
      with cancelled as (
        update public.referral_commissions
        set status = 'cancelled',
            updated_at = now()
        where order_id = v_order.id
          and status in ('pending', 'available')
        returning referrer_id
      )
      select distinct referrer_id from cancelled where referrer_id is not null
    loop
      update public.profiles p
      set promotion_balance = coalesce((
        select sum(commission_amount)
        from public.referral_commissions rc
        where rc.referrer_id = p.id
          and rc.status = 'available'
      ), 0)
      where p.id = v_referrer_id;
    end loop;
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
    'payment_status', v_next_payment_status,
    'balance_before', v_before_balance,
    'balance_after', v_after_balance,
    'transaction_no', v_tx_no
  );
end;
$fn$;

revoke all on function public.system_auto_refund_order_to_balance(uuid, numeric, text, text, text) from public, anon, authenticated;
grant execute on function public.system_auto_refund_order_to_balance(uuid, numeric, text, text, text) to service_role;

-- ============================================================================
-- 4. [P1-MULTI-QTY] Fix refresh_order_fulfillment_status for aggregated
--    single-row supplier_delivery / manual_delivery items with quantity > 1.
-- ============================================================================
create or replace function public.refresh_order_fulfillment_status(p_order_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item record;
  v_delivered integer;
  v_has_aggregate_delivery boolean;
  v_order_has_partial_refund boolean := false;
  v_is_partial_oos_delivered boolean := false;
  v_status text;
  v_total integer;
  v_done integer;
  v_failed integer;
  v_processing integer;
  v_pending integer;
  v_fulfillment text;
begin
  select (
    coalesce(refund_status, '') = 'partial'
    or coalesce(refunded_amount, 0) > 0
  )
    into v_order_has_partial_refund
  from public.orders
  where id = p_order_id;

  for v_item in
    select * from public.order_items where order_id = p_order_id order by created_at asc
  loop
    select
      count(*)::integer,
      coalesce(bool_or(delivery_type in ('supplier_delivery', 'manual_delivery')), false)
      into v_delivered, v_has_aggregate_delivery
    from public.order_deliveries
    where order_item_id = v_item.id and delivery_status = 'delivered';

    v_is_partial_oos_delivered := (
      coalesce(v_item.delivered_quantity, 0) > 0
      and coalesce(v_item.delivered_quantity, 0) < coalesce(v_item.quantity, 1)
      and (
        nullif(btrim(coalesce(v_item.delivery_failure_reason, '')), '') is not null
        or coalesce(v_order_has_partial_refund, false)
      )
    );

    if v_has_aggregate_delivery then
      if v_is_partial_oos_delivered then
        v_delivered := greatest(coalesce(v_delivered, 0), coalesce(v_item.delivered_quantity, 0));
      else
        v_delivered := greatest(coalesce(v_delivered, 0), coalesce(v_item.quantity, 1));
      end if;
    end if;

    if public.normalize_order_item_delivery_type(v_item.delivery_type) = 'service' then
      v_status := 'not_required';
      v_delivered := coalesce(v_item.quantity, 1);
    elsif public.normalize_order_item_delivery_type(v_item.delivery_type) = 'physical' then
      v_status := case when coalesce(v_item.delivery_status, '') = 'delivered' then 'delivered' else 'processing' end;
    elsif exists (select 1 from public.order_deliveries where order_item_id = v_item.id and delivery_status = 'failed') then
      v_status := 'failed';
    elsif v_is_partial_oos_delivered and v_has_aggregate_delivery then
      v_status := 'delivered';
    elsif coalesce(v_delivered, 0) >= coalesce(v_item.quantity, 1) then
      v_status := 'delivered';
    elsif coalesce(v_delivered, 0) > 0 then
      v_status := 'processing';
    else
      v_status := coalesce(v_item.delivery_status, 'pending');
    end if;

    if v_status <> coalesce(v_item.delivery_status, '') or coalesce(v_delivered, 0) <> coalesce(v_item.delivered_quantity, 0) then
      update public.order_items
         set delivery_status = v_status,
             delivered_quantity = least(coalesce(v_item.quantity, 1), coalesce(v_delivered, 0)),
             delivery_completed_at = case when v_status in ('delivered','not_required') then coalesce(delivery_completed_at, now()) else delivery_completed_at end,
             delivery_status_updated_at = now()
       where id = v_item.id;

      perform public.log_order_item_delivery_status(p_order_id, v_item.id, v_item.delivery_status, v_status, 'system', 'delivery status refreshed');
    end if;
  end loop;

  select count(*),
         count(*) filter (where delivery_status in ('delivered','not_required')),
         count(*) filter (where delivery_status = 'failed'),
         count(*) filter (where delivery_status = 'processing'),
         count(*) filter (where delivery_status = 'pending')
    into v_total, v_done, v_failed, v_processing, v_pending
  from public.order_items
  where order_id = p_order_id;

  if coalesce(v_total, 0) = 0 then
    v_fulfillment := 'pending';
  elsif v_done = v_total then
    v_fulfillment := 'delivered';
  elsif v_done > 0 then
    v_fulfillment := 'partially_delivered';
  elsif v_failed > 0 and v_pending = 0 and v_processing = 0 then
    v_fulfillment := 'delivery_failed';
  elsif v_processing > 0 or v_failed > 0 then
    v_fulfillment := 'processing';
  else
    v_fulfillment := 'pending';
  end if;

  update public.orders
     set fulfillment_status = v_fulfillment,
         status = case
           when status in ('cancelled','expired','refunded','failed','completed') then status
           when v_fulfillment = 'delivered' then 'delivered'
           when payment_status in ('paid','partially_refunded') and v_fulfillment in ('partially_delivered','processing','delivery_failed') then 'processing'
           else status
         end,
         processed_at = case when payment_status in ('paid','partially_refunded') and v_fulfillment in ('partially_delivered','processing','delivery_failed') then coalesce(processed_at, now()) else processed_at end,
         completed_at = case when v_fulfillment = 'delivered' then coalesce(completed_at, now()) else completed_at end,
         updated_at = now()
   where id = p_order_id;

  return v_fulfillment;
end;
$$;

revoke all on function public.refresh_order_fulfillment_status(uuid) from public, anon, authenticated;
grant execute on function public.refresh_order_fulfillment_status(uuid) to service_role;

-- ============================================================================
-- 5. [P1-EGRESS] Read-only SQL aggregation RPCs for admin dashboard:
--    - public.admin_dashboard_series_agg(p_since timestamptz, p_until timestamptz)
--    - public.admin_dashboard_summary_agg()
--    Replaces up to 210k-row PostgREST pulls with compact in-DB SQL aggregates.
-- ============================================================================
create or replace function public.admin_dashboard_series_agg(
  p_since timestamptz,
  p_until timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_is_service boolean := (
    pg_catalog.current_setting('role', true) = 'service_role'
    or coalesce(auth.role(), '') = 'service_role'
    or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
  );
  v_now timestamptz := coalesce(p_until, now());
  v_today_start timestamptz := (date_trunc('day', v_now at time zone 'Asia/Shanghai') at time zone 'Asia/Shanghai');
  v_yesterday_start timestamptz := v_today_start - interval '1 day';
  v_tomorrow_start timestamptz := v_today_start + interval '1 day';
  v_week_start timestamptz := v_today_start - interval '6 days';
  v_prev_week_start timestamptz := v_today_start - interval '13 days';
  v_thirty_start timestamptz := v_today_start - interval '29 days';
  v_prev_thirty_start timestamptz := v_today_start - interval '59 days';
  v_since timestamptz := greatest(coalesce(p_since, v_thirty_start), v_today_start - interval '366 days');
  v_daily_visits jsonb;
  v_visit_totals jsonb;
  v_product_page_visits jsonb;
  v_daily_orders jsonb;
  v_daily_recharges jsonb;
  v_daily_fiat_flows jsonb;
  v_daily_users jsonb;
  v_user_totals jsonb;
  v_buyer_totals jsonb;
  v_daily_referrals jsonb;
  v_total_referrals bigint := 0;
  v_daily_refunds jsonb;
  v_channel_stats jsonb;
  v_daily_channel_stats jsonb;
  v_hourly_today jsonb;
  v_hourly_yesterday jsonb;
  v_product_ranks jsonb;
  v_todos jsonb;
  v_recent_recharges jsonb;
  v_channels jsonb;
begin
  if not v_is_service then
    raise exception 'DASHBOARD_AGG_SERVICE_ROLE_REQUIRED';
  end if;

  if v_since > v_thirty_start then
    v_since := v_thirty_start;
  end if;

  -- Visits (Asia/Shanghai daily PV & UV)
  select coalesce(jsonb_agg(row_to_json(t) order by t.day), '[]'::jsonb)
    into v_daily_visits
  from (
    select
      to_char(visit_date at time zone 'Asia/Shanghai', 'YYYY-MM-DD') as day,
      count(*)::bigint as pv,
      count(distinct nullif(visitor_key, ''))::bigint as uv
    from public.page_visit_events
    where visit_date >= v_since
      and visit_date < v_tomorrow_start
      and coalesce(page_path, '') not like '/admin%'
      and coalesce(page_path, '') not like '/__event/%'
    group by 1
  ) t;

  select jsonb_build_object(
    'today_pv', count(*) filter (where visit_date >= v_today_start and visit_date < v_tomorrow_start),
    'today_uv', count(distinct nullif(visitor_key, '')) filter (where visit_date >= v_today_start and visit_date < v_tomorrow_start),
    'yesterday_pv', count(*) filter (where visit_date >= v_yesterday_start and visit_date < v_today_start),
    'yesterday_uv', count(distinct nullif(visitor_key, '')) filter (where visit_date >= v_yesterday_start and visit_date < v_today_start),
    'week_pv', count(*) filter (where visit_date >= v_week_start and visit_date < v_tomorrow_start),
    'week_uv', count(distinct nullif(visitor_key, '')) filter (where visit_date >= v_week_start and visit_date < v_tomorrow_start),
    'month_pv', count(*) filter (where visit_date >= v_thirty_start and visit_date < v_tomorrow_start),
    'month_uv', count(distinct nullif(visitor_key, '')) filter (where visit_date >= v_thirty_start and visit_date < v_tomorrow_start)
  )
    into v_visit_totals
  from public.page_visit_events
  where visit_date >= v_thirty_start
    and visit_date < v_tomorrow_start
    and coalesce(page_path, '') not like '/admin%'
    and coalesce(page_path, '') not like '/__event/%';

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    into v_product_page_visits
  from (
    select
      to_char(visit_date at time zone 'Asia/Shanghai', 'YYYY-MM-DD') as day,
      page_path,
      count(*)::bigint as pv,
      count(distinct nullif(visitor_key, ''))::bigint as uv
    from public.page_visit_events
    where visit_date >= v_since
      and visit_date < v_tomorrow_start
      and page_path like '/products/%'
    group by 1, 2
  ) t;

  -- Orders (daily revenue aligned with order-revenue-metrics.mjs)
  select coalesce(jsonb_agg(row_to_json(t) order by t.day), '[]'::jsonb)
    into v_daily_orders
  from (
    with scoped as (
      select
        to_char(created_at at time zone 'Asia/Shanghai', 'YYYY-MM-DD') as day,
        customer_email,
        payment_method,
        (
          coalesce(status, '') not in ('cancelled', 'expired', 'failed', 'refunded')
          and (
            coalesce(payment_status, '') = 'paid'
            or (
              coalesce(payment_status, '') = 'partially_refunded'
              and greatest(0, coalesce(total_amount, 0) - coalesce(refunded_amount, 0)) > 0
            )
            or (
              payment_status is null
              and coalesce(status, '') in ('paid', 'processing', 'delivered', 'completed')
            )
          )
        ) as is_paid,
        greatest(0, coalesce(total_amount, 0) - coalesce(refunded_amount, 0))::numeric(18, 2) as net_amount
      from public.orders
      where created_at >= v_since
        and created_at < v_tomorrow_start
    )
    select
      day,
      count(*)::bigint as order_count,
      count(*) filter (where is_paid)::bigint as paid_count,
      coalesce(round(sum(case when is_paid then net_amount else 0 end)::numeric, 2), 0) as pay_amount,
      coalesce(round(sum(case when is_paid and lower(btrim(coalesce(payment_method, ''))) = 'balance' then net_amount else 0 end)::numeric, 2), 0) as balance_consume_amount,
      coalesce(round(sum(case
        when is_paid
          and lower(btrim(coalesce(payment_method, ''))) <> ''
          and lower(btrim(coalesce(payment_method, ''))) not in ('balance', 'manual', 'transfer')
          and lower(btrim(coalesce(payment_method, ''))) not like '%usdt%'
          and lower(btrim(coalesce(payment_method, ''))) not like '%bep20%'
          and lower(btrim(coalesce(payment_method, ''))) not like '%trc20%'
          and lower(btrim(coalesce(payment_method, ''))) not like '%crypto%'
        then net_amount else 0 end)::numeric, 2), 0) as fiat_online_amount,
      count(distinct case when is_paid then nullif(customer_email, '') else null end)::bigint as buyers_count
    from scoped
    group by day
  ) t;

  -- Recharges (daily)
  select coalesce(jsonb_agg(row_to_json(t) order by t.day), '[]'::jsonb)
    into v_daily_recharges
  from (
    select
      to_char(created_at at time zone 'Asia/Shanghai', 'YYYY-MM-DD') as day,
      count(*)::bigint as total_count,
      count(*) filter (where status in ('succeeded', 'paid', 'completed'))::bigint as succeeded_count,
      coalesce(round(sum(case when status in ('succeeded', 'paid', 'completed') then coalesce(credited_amount, amount, requested_amount, 0) else 0 end)::numeric, 2), 0) as succeeded_amount,
      coalesce(round(sum(case
        when status in ('succeeded', 'paid', 'completed')
          and lower(btrim(coalesce(channel_code, ''))) <> ''
          and lower(btrim(coalesce(channel_code, ''))) not in ('balance', 'manual', 'transfer')
          and lower(btrim(coalesce(channel_code, ''))) not like '%usdt%'
          and lower(btrim(coalesce(channel_code, ''))) not like '%bep20%'
          and lower(btrim(coalesce(channel_code, ''))) not like '%trc20%'
          and lower(btrim(coalesce(channel_code, ''))) not like '%crypto%'
        then coalesce(credited_amount, amount, requested_amount, 0) else 0 end)::numeric, 2), 0) as fiat_succeeded_amount
    from public.account_recharges
    where created_at >= v_since
      and created_at < v_tomorrow_start
    group by 1
  ) t;

  -- Daily fiat online flows by (day, source, method) for exact gateway fee & netProfit computation
  select coalesce(jsonb_agg(row_to_json(t) order by t.day, t.source, t.method), '[]'::jsonb)
    into v_daily_fiat_flows
  from (
    select
      to_char(o.created_at at time zone 'Asia/Shanghai', 'YYYY-MM-DD') as day,
      'order'::text as source,
      lower(btrim(coalesce(o.payment_method, ''))) as method,
      coalesce(round(sum(greatest(0, coalesce(o.total_amount, 0) - coalesce(o.refunded_amount, 0)))::numeric, 2), 0) as amount
    from public.orders o
    where o.created_at >= v_since
      and o.created_at < v_tomorrow_start
      and coalesce(o.status, '') not in ('cancelled', 'expired', 'failed', 'refunded')
      and (
        coalesce(o.payment_status, '') = 'paid'
        or (coalesce(o.payment_status, '') = 'partially_refunded' and greatest(0, coalesce(o.total_amount, 0) - coalesce(o.refunded_amount, 0)) > 0)
        or (o.payment_status is null and coalesce(o.status, '') in ('paid', 'processing', 'delivered', 'completed'))
      )
      and lower(btrim(coalesce(o.payment_method, ''))) <> ''
      and lower(btrim(coalesce(o.payment_method, ''))) not in ('balance', 'manual', 'transfer')
      and lower(btrim(coalesce(o.payment_method, ''))) not like '%usdt%'
      and lower(btrim(coalesce(o.payment_method, ''))) not like '%bep20%'
      and lower(btrim(coalesce(o.payment_method, ''))) not like '%trc20%'
      and lower(btrim(coalesce(o.payment_method, ''))) not like '%crypto%'
    group by 1, 2, 3
    union all
    select
      to_char(r.created_at at time zone 'Asia/Shanghai', 'YYYY-MM-DD') as day,
      'recharge'::text as source,
      lower(btrim(coalesce(r.channel_code, ''))) as method,
      coalesce(round(sum(coalesce(r.credited_amount, r.amount, r.requested_amount, 0))::numeric, 2), 0) as amount
    from public.account_recharges r
    where r.created_at >= v_since
      and r.created_at < v_tomorrow_start
      and r.status in ('succeeded', 'paid', 'completed')
      and lower(btrim(coalesce(r.channel_code, ''))) <> ''
      and lower(btrim(coalesce(r.channel_code, ''))) not in ('balance', 'manual', 'transfer')
      and lower(btrim(coalesce(r.channel_code, ''))) not like '%usdt%'
      and lower(btrim(coalesce(r.channel_code, ''))) not like '%bep20%'
      and lower(btrim(coalesce(r.channel_code, ''))) not like '%trc20%'
      and lower(btrim(coalesce(r.channel_code, ''))) not like '%crypto%'
    group by 1, 2, 3
  ) t;

  -- Deduplicated paying buyers across standard date presets & previous periods
  with paid_orders as (
    select
      created_at,
      nullif(customer_email, '') as email
    from public.orders
    where created_at >= least(v_since, v_prev_thirty_start)
      and created_at < v_tomorrow_start
      and coalesce(status, '') not in ('cancelled', 'expired', 'failed', 'refunded')
      and (
        coalesce(payment_status, '') = 'paid'
        or (coalesce(payment_status, '') = 'partially_refunded' and greatest(0, coalesce(total_amount, 0) - coalesce(refunded_amount, 0)) > 0)
        or (payment_status is null and coalesce(status, '') in ('paid', 'processing', 'delivered', 'completed'))
      )
  )
  select jsonb_build_object(
    'today_buyers', count(distinct email) filter (where created_at >= v_today_start and created_at < v_tomorrow_start)::bigint,
    'yesterday_buyers', count(distinct email) filter (where created_at >= v_yesterday_start and created_at < v_today_start)::bigint,
    'prev_yesterday_buyers', count(distinct email) filter (where created_at >= (v_yesterday_start - interval '1 day') and created_at < v_yesterday_start)::bigint,
    'week_buyers', count(distinct email) filter (where created_at >= v_week_start and created_at < v_tomorrow_start)::bigint,
    'prev_week_buyers', count(distinct email) filter (where created_at >= v_prev_week_start and created_at < v_week_start)::bigint,
    'month_buyers', count(distinct email) filter (where created_at >= v_thirty_start and created_at < v_tomorrow_start)::bigint,
    'prev_month_buyers', count(distinct email) filter (where created_at >= v_prev_thirty_start and created_at < v_thirty_start)::bigint,
    'window_buyers', count(distinct email) filter (where created_at >= v_since and created_at < v_tomorrow_start)::bigint
  )
    into v_buyer_totals
  from paid_orders;

  -- Users (daily + global counts)
  select coalesce(jsonb_agg(row_to_json(t) order by t.day), '[]'::jsonb)
    into v_daily_users
  from (
    select
      to_char(created_at at time zone 'Asia/Shanghai', 'YYYY-MM-DD') as day,
      count(*)::bigint as new_users
    from public.profiles
    where created_at >= v_since
      and created_at < v_tomorrow_start
    group by 1
  ) t;

  select jsonb_build_object(
    'total_users', count(*)::bigint,
    'admin_users', count(*) filter (where role = 'admin')::bigint,
    'today_new_users', count(*) filter (where created_at >= v_today_start and created_at < v_tomorrow_start)::bigint,
    'yesterday_new_users', count(*) filter (where created_at >= v_yesterday_start and created_at < v_today_start)::bigint,
    'week_new_users', count(*) filter (where created_at >= v_week_start and created_at < v_tomorrow_start)::bigint,
    'paying_buyers_count', (
      select count(distinct nullif(customer_email, ''))::bigint
      from public.orders
      where created_at >= v_since
        and coalesce(status, '') not in ('cancelled', 'expired', 'failed', 'refunded')
        and (
          coalesce(payment_status, '') = 'paid'
          or (coalesce(payment_status, '') = 'partially_refunded' and greatest(0, coalesce(total_amount, 0) - coalesce(refunded_amount, 0)) > 0)
        )
    )
  )
    into v_user_totals
  from public.profiles;

  -- Referrals (daily + total)
  select coalesce(jsonb_agg(row_to_json(t) order by t.day), '[]'::jsonb)
    into v_daily_referrals
  from (
    select
      to_char(created_at at time zone 'Asia/Shanghai', 'YYYY-MM-DD') as day,
      count(*)::bigint as invited_count
    from public.referrals
    where created_at >= v_since
      and created_at < v_tomorrow_start
    group by 1
  ) t;

  select count(*)::bigint into v_total_referrals from public.referrals;

  -- Refunds (includes 'succeeded', 'refunded', 'completed')
  select coalesce(jsonb_agg(row_to_json(t) order by t.day), '[]'::jsonb)
    into v_daily_refunds
  from (
    select
      to_char(coalesce(rr.completed_at, rr.created_at) at time zone 'Asia/Shanghai', 'YYYY-MM-DD') as day,
      count(*)::bigint as refund_count,
      coalesce(round(sum(coalesce(rr.approved_amount, rr.requested_amount, 0))::numeric, 2), 0) as refund_amount,
      coalesce(round(sum(case
        when lower(coalesce(rr.refund_method, '')) = 'balance'
          or lower(coalesce(rr.provider_status, '')) like '%balance%'
        then coalesce(rr.approved_amount, rr.requested_amount, 0) else 0 end)::numeric, 2), 0) as balance_amount,
      coalesce(round(sum(case
        when not (lower(coalesce(rr.refund_method, '')) = 'balance' or lower(coalesce(rr.provider_status, '')) like '%balance%')
        then coalesce(rr.approved_amount, rr.requested_amount, 0) else 0 end)::numeric, 2), 0) as external_amount
    from public.refund_requests rr
    where rr.status in ('succeeded', 'refunded', 'completed')
      and coalesce(rr.completed_at, rr.created_at) >= v_since
      and coalesce(rr.completed_at, rr.created_at) < v_tomorrow_start
    group by 1
  ) t;

  -- Channel stats (last 30 days legacy summary + per-day breakdown for date filter)
  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    into v_channel_stats
  from (
    select
      channel_code,
      count(*)::bigint as initiated,
      count(*) filter (where status = 'paid')::bigint as successful,
      coalesce(round(sum(case when status = 'paid' then coalesce(payable_amount, 0) else 0 end)::numeric, 2), 0) as amount,
      count(*) filter (where status in ('failed', 'expired', 'closed'))::bigint as exceptions
    from public.payment_sessions
    where created_at >= v_thirty_start
    group by channel_code
  ) t;

  select coalesce(jsonb_agg(row_to_json(t) order by t.day, t.channel_code), '[]'::jsonb)
    into v_daily_channel_stats
  from (
    select
      to_char(created_at at time zone 'Asia/Shanghai', 'YYYY-MM-DD') as day,
      channel_code,
      count(*)::bigint as initiated,
      count(*) filter (where status = 'paid')::bigint as successful,
      coalesce(round(sum(case when status = 'paid' then coalesce(payable_amount, 0) else 0 end)::numeric, 2), 0) as amount,
      count(*) filter (where status in ('failed', 'expired', 'closed'))::bigint as exceptions
    from public.payment_sessions
    where created_at >= v_since
      and created_at < v_tomorrow_start
    group by 1, 2
  ) t;

  -- Hourly 24-bucket series for today & yesterday (Asia/Shanghai)
  with hours as (
    select generate_series(0, 23) as hour
  ),
  o_created as (
    select
      extract(hour from (created_at at time zone 'Asia/Shanghai'))::integer as hour,
      count(*)::bigint as order_count
    from public.orders
    where created_at >= v_today_start and created_at < v_tomorrow_start
    group by 1
  ),
  o_paid as (
    select
      extract(hour from (coalesce(paid_at, created_at) at time zone 'Asia/Shanghai'))::integer as hour,
      count(*)::bigint as paid_count,
      coalesce(round(sum(greatest(0, coalesce(total_amount, 0) - coalesce(refunded_amount, 0)))::numeric, 2), 0) as pay_amount,
      count(distinct nullif(customer_email, ''))::bigint as buyers_count
    from public.orders
    where coalesce(paid_at, created_at) >= v_today_start
      and coalesce(paid_at, created_at) < v_tomorrow_start
      and coalesce(status, '') not in ('cancelled', 'expired', 'failed', 'refunded')
      and (
        coalesce(payment_status, '') = 'paid'
        or (coalesce(payment_status, '') = 'partially_refunded' and greatest(0, coalesce(total_amount, 0) - coalesce(refunded_amount, 0)) > 0)
        or (payment_status is null and coalesce(status, '') in ('paid', 'processing', 'delivered', 'completed'))
      )
    group by 1
  ),
  r_paid as (
    select
      extract(hour from (coalesce(paid_at, created_at) at time zone 'Asia/Shanghai'))::integer as hour,
      coalesce(round(sum(coalesce(credited_amount, amount, requested_amount, 0))::numeric, 2), 0) as recharge_amount
    from public.account_recharges
    where coalesce(paid_at, created_at) >= v_today_start
      and coalesce(paid_at, created_at) < v_tomorrow_start
      and status in ('succeeded', 'paid', 'completed')
    group by 1
  ),
  v_hr as (
    select
      extract(hour from (visit_date at time zone 'Asia/Shanghai'))::integer as hour,
      count(*)::bigint as pv,
      count(distinct nullif(visitor_key, ''))::bigint as uv
    from public.page_visit_events
    where visit_date >= v_today_start
      and visit_date < v_tomorrow_start
      and coalesce(page_path, '') not like '/admin%'
      and coalesce(page_path, '') not like '/__event/%'
    group by 1
  ),
  u_hr as (
    select
      extract(hour from (created_at at time zone 'Asia/Shanghai'))::integer as hour,
      count(*)::bigint as new_users
    from public.profiles
    where created_at >= v_today_start and created_at < v_tomorrow_start
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'hour', h.hour,
    'order_count', coalesce(oc.order_count, 0),
    'paid_count', coalesce(op.paid_count, 0),
    'pay_amount', coalesce(op.pay_amount, 0),
    'recharge_amount', coalesce(rp.recharge_amount, 0),
    'pv', coalesce(vh.pv, 0),
    'uv', coalesce(vh.uv, 0),
    'new_users', coalesce(uh.new_users, 0),
    'buyers_count', coalesce(op.buyers_count, 0)
  ) order by h.hour), '[]'::jsonb)
    into v_hourly_today
  from hours h
  left join o_created oc on oc.hour = h.hour
  left join o_paid op on op.hour = h.hour
  left join r_paid rp on rp.hour = h.hour
  left join v_hr vh on vh.hour = h.hour
  left join u_hr uh on uh.hour = h.hour;

  with hours as (
    select generate_series(0, 23) as hour
  ),
  o_created as (
    select
      extract(hour from (created_at at time zone 'Asia/Shanghai'))::integer as hour,
      count(*)::bigint as order_count
    from public.orders
    where created_at >= v_yesterday_start and created_at < v_today_start
    group by 1
  ),
  o_paid as (
    select
      extract(hour from (coalesce(paid_at, created_at) at time zone 'Asia/Shanghai'))::integer as hour,
      count(*)::bigint as paid_count,
      coalesce(round(sum(greatest(0, coalesce(total_amount, 0) - coalesce(refunded_amount, 0)))::numeric, 2), 0) as pay_amount,
      count(distinct nullif(customer_email, ''))::bigint as buyers_count
    from public.orders
    where coalesce(paid_at, created_at) >= v_yesterday_start
      and coalesce(paid_at, created_at) < v_today_start
      and coalesce(status, '') not in ('cancelled', 'expired', 'failed', 'refunded')
      and (
        coalesce(payment_status, '') = 'paid'
        or (coalesce(payment_status, '') = 'partially_refunded' and greatest(0, coalesce(total_amount, 0) - coalesce(refunded_amount, 0)) > 0)
        or (payment_status is null and coalesce(status, '') in ('paid', 'processing', 'delivered', 'completed'))
      )
    group by 1
  ),
  r_paid as (
    select
      extract(hour from (coalesce(paid_at, created_at) at time zone 'Asia/Shanghai'))::integer as hour,
      coalesce(round(sum(coalesce(credited_amount, amount, requested_amount, 0))::numeric, 2), 0) as recharge_amount
    from public.account_recharges
    where coalesce(paid_at, created_at) >= v_yesterday_start
      and coalesce(paid_at, created_at) < v_today_start
      and status in ('succeeded', 'paid', 'completed')
    group by 1
  ),
  v_hr as (
    select
      extract(hour from (visit_date at time zone 'Asia/Shanghai'))::integer as hour,
      count(*)::bigint as pv,
      count(distinct nullif(visitor_key, ''))::bigint as uv
    from public.page_visit_events
    where visit_date >= v_yesterday_start
      and visit_date < v_today_start
      and coalesce(page_path, '') not like '/admin%'
      and coalesce(page_path, '') not like '/__event/%'
    group by 1
  ),
  u_hr as (
    select
      extract(hour from (created_at at time zone 'Asia/Shanghai'))::integer as hour,
      count(*)::bigint as new_users
    from public.profiles
    where created_at >= v_yesterday_start and created_at < v_today_start
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'hour', h.hour,
    'order_count', coalesce(oc.order_count, 0),
    'paid_count', coalesce(op.paid_count, 0),
    'pay_amount', coalesce(op.pay_amount, 0),
    'recharge_amount', coalesce(rp.recharge_amount, 0),
    'pv', coalesce(vh.pv, 0),
    'uv', coalesce(vh.uv, 0),
    'new_users', coalesce(uh.new_users, 0),
    'buyers_count', coalesce(op.buyers_count, 0)
  ) order by h.hour), '[]'::jsonb)
    into v_hourly_yesterday
  from hours h
  left join o_created oc on oc.hour = h.hour
  left join o_paid op on op.hour = h.hour
  left join r_paid rp on rp.hour = h.hour
  left join v_hr vh on vh.hour = h.hour
  left join u_hr uh on uh.hour = h.hour;

  -- Product ranks (effective paid orders in window)
  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    into v_product_ranks
  from (
    select
      coalesce(oi.product_id::text, oi.product_name, '') as id,
      max(coalesce(oi.product_name, '未知商品')) as product_name,
      coalesce(sum(coalesce(oi.quantity, 0)), 0)::bigint as sales,
      coalesce(round(sum(coalesce(oi.line_total, 0))::numeric, 2), 0) as amount
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where oi.created_at >= v_since
      and coalesce(o.status, '') not in ('cancelled', 'expired', 'failed', 'refunded')
      and (
        coalesce(o.payment_status, '') = 'paid'
        or (coalesce(o.payment_status, '') = 'partially_refunded' and greatest(0, coalesce(o.total_amount, 0) - coalesce(o.refunded_amount, 0)) > 0)
      )
    group by coalesce(oi.product_id::text, oi.product_name, '')
    order by sales desc
    limit 50
  ) t;

  -- Todos (30d window, matching delivery-attention & dashboard-payment-schema)
  select jsonb_build_object(
    'pending_orders', (
      select count(*)::bigint from public.orders
      where payment_status = 'paid' and status in ('paid', 'processing') and created_at >= v_thirty_start
    ),
    'manual_delivery', (
      select count(distinct od.order_id)::bigint
      from public.order_deliveries od
      join public.orders o on o.id = od.order_id
      where od.created_at >= v_thirty_start
        and od.delivery_status = 'pending'
        and lower(coalesce(od.delivery_type, '')) not in ('automatic','auto','card','account','auto_delivery','supplier_delivery')
        and o.payment_status = 'paid'
        and o.status in ('paid', 'processing', 'failed')
    ),
    'auto_delivery_failed', (
      select count(distinct od.order_id)::bigint
      from public.order_deliveries od
      join public.orders o on o.id = od.order_id
      where od.created_at >= v_thirty_start
        and od.delivery_status = 'failed'
        and lower(coalesce(od.delivery_type, '')) in ('automatic','auto','card','account','auto_delivery','supplier_delivery')
        and o.payment_status = 'paid'
        and o.status in ('paid', 'processing', 'failed')
    ),
    'inventory_shortage', (
      select count(distinct od.order_id)::bigint
      from public.order_deliveries od
      join public.orders o on o.id = od.order_id
      where od.created_at >= v_thirty_start
        and od.delivery_status = 'failed'
        and o.payment_status = 'paid'
        and o.status in ('paid', 'processing', 'failed')
        and coalesce(od.failure_reason, '') ~* '(库存|insufficient|shortage|out[_ ]of[_ ]stock|sellable_cap_exhausted|digital_inventory_insufficient)'
    ),
    'callback_failed', (
      select count(*)::bigint from public.payment_callback_logs
      where received_at >= v_thirty_start
        and process_result in ('signature_failed','amount_mismatch','currency_mismatch','business_not_found','order_not_found','processing_failed')
    ),
    'reconciliation_failed', (
      with latest as (
        select distinct on (coalesce(payment_session_id::text, business_id::text, id::text))
          result
        from public.payment_reconciliations
        where created_at >= v_thirty_start
        order by coalesce(payment_session_id::text, business_id::text, id::text), coalesce(checked_at, created_at) desc, id desc
      )
      select count(*)::bigint from latest where result in ('mismatched', 'query_failed', 'manual_review')
    ),
    'pending_recharges', (
      select count(*)::bigint from public.account_recharges
      where created_at >= v_thirty_start
        and lower(coalesce(status, '')) not in ('paid', 'succeeded')
        and (
          lower(coalesce(status, '')) in ('submitted', 'reviewing', 'approved', 'failed')
          or (
            lower(coalesce(status, '')) in ('pending', 'waiting_payment')
            and (nullif(btrim(coalesce(exception_type, '')), '') is not null or nullif(btrim(coalesce(error_summary, '')), '') is not null)
          )
          or (
            lower(coalesce(status, '')) in ('rejected', 'cancelled', 'expired')
            and (
              nullif(btrim(coalesce(exception_type, '')), '') is not null
              or (
                nullif(btrim(coalesce(error_summary, '')), '') is not null
                and btrim(error_summary) !~ '^(充值订单已过期|支付已过期|已超时过期|支付已超时自动过期|充值已超时自动过期)$'
              )
            )
          )
        )
    )
  ) into v_todos;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    into v_recent_recharges
  from (
    select id, recharge_no, user_email, amount, channel_name, channel_code, status, created_at
    from public.account_recharges
    order by created_at desc
    limit 7
  ) t;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    into v_channels
  from (
    select code, display_name, enabled, configured, provider, network, merchant_id, api_url
    from public.payment_channels
    order by code asc
  ) t;

  return jsonb_build_object(
    'query_start_iso', v_since,
    'daily_visits', v_daily_visits,
    'visit_totals', v_visit_totals,
    'product_page_visits', v_product_page_visits,
    'daily_orders', v_daily_orders,
    'daily_recharges', v_daily_recharges,
    'daily_fiat_flows', v_daily_fiat_flows,
    'daily_users', v_daily_users,
    'user_totals', v_user_totals,
    'buyer_totals', v_buyer_totals,
    'daily_referrals', v_daily_referrals,
    'total_referrals', v_total_referrals,
    'daily_refunds', v_daily_refunds,
    'channel_stats', v_channel_stats,
    'daily_channel_stats', v_daily_channel_stats,
    'hourly_today', v_hourly_today,
    'hourly_yesterday', v_hourly_yesterday,
    'product_ranks', v_product_ranks,
    'todos', v_todos,
    'recent_recharges', v_recent_recharges,
    'channels', v_channels
  );
end;
$fn$;

revoke all on function public.admin_dashboard_series_agg(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.admin_dashboard_series_agg(timestamptz, timestamptz) to service_role;

create or replace function public.admin_dashboard_summary_agg()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_is_service boolean := (
    pg_catalog.current_setting('role', true) = 'service_role'
    or coalesce(auth.role(), '') = 'service_role'
    or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
  );
  v_today_start timestamptz := (date_trunc('day', now() at time zone 'Asia/Shanghai') at time zone 'Asia/Shanghai');
  v_yesterday_start timestamptz := v_today_start - interval '1 day';
  v_tomorrow_start timestamptz := v_today_start + interval '1 day';
  v_thirty_start timestamptz := v_today_start - interval '29 days';
  v_today jsonb;
  v_todos jsonb;
  v_catalog jsonb;
begin
  if not v_is_service then
    raise exception 'DASHBOARD_AGG_SERVICE_ROLE_REQUIRED';
  end if;

  with order_metrics as (
    select
      created_at,
      updated_at,
      id,
      customer_email,
      payment_method,
      coalesce(refunded_amount, 0) as refunded_amount,
      (
        coalesce(status, '') not in ('cancelled', 'expired', 'failed', 'refunded')
        and (
          coalesce(payment_status, '') = 'paid'
          or (coalesce(payment_status, '') = 'partially_refunded' and greatest(0, coalesce(total_amount, 0) - coalesce(refunded_amount, 0)) > 0)
          or (payment_status is null and coalesce(status, '') in ('paid', 'processing', 'delivered', 'completed'))
        )
      ) as is_paid,
      greatest(0, coalesce(total_amount, 0) - coalesce(refunded_amount, 0)) as net_amount
    from public.orders
    where created_at >= v_yesterday_start and created_at < v_tomorrow_start
  ),
  today_refunds as (
    select
      coalesce(sum(coalesce(rr.approved_amount, rr.requested_amount, 0)), 0) as total_amt,
      coalesce(sum(case
        when lower(coalesce(rr.refund_method, '')) = 'balance'
          or lower(coalesce(rr.provider_status, '')) like '%balance%'
        then coalesce(rr.approved_amount, rr.requested_amount, 0) else 0 end), 0) as balance_amt,
      coalesce(sum(case
        when not (lower(coalesce(rr.refund_method, '')) = 'balance' or lower(coalesce(rr.provider_status, '')) like '%balance%')
        then coalesce(rr.approved_amount, rr.requested_amount, 0) else 0 end), 0) as external_amt
    from public.refund_requests rr
    where rr.status in ('succeeded', 'refunded', 'completed')
      and coalesce(rr.completed_at, rr.created_at) >= v_today_start
      and coalesce(rr.completed_at, rr.created_at) < v_tomorrow_start
  ),
  recharge_metrics as (
    select
      coalesce(sum(case when created_at >= v_today_start and status in ('succeeded', 'paid', 'completed') then coalesce(credited_amount, amount, requested_amount, 0) else 0 end), 0) as today_amt,
      coalesce(sum(case when created_at >= v_yesterday_start and created_at < v_today_start and status in ('succeeded', 'paid', 'completed') then coalesce(credited_amount, amount, requested_amount, 0) else 0 end), 0) as yesterday_amt
    from public.account_recharges
    where created_at >= v_yesterday_start and created_at < v_tomorrow_start
  ),
  visit_metrics as (
    select
      count(*) filter (where visit_date >= v_today_start)::bigint as pv,
      count(distinct nullif(visitor_key, '')) filter (where visit_date >= v_today_start)::bigint as uv,
      count(*) filter (where visit_date < v_today_start)::bigint as yesterday_pv,
      count(distinct nullif(visitor_key, '')) filter (where visit_date < v_today_start)::bigint as yesterday_uv
    from public.page_visit_events
    where visit_date >= v_yesterday_start
      and visit_date < v_tomorrow_start
      and coalesce(page_path, '') not like '/admin%'
      and coalesce(page_path, '') not like '/__event/%'
  ),
  user_metrics as (
    select
      count(*)::bigint as total_users,
      count(*) filter (where created_at >= v_today_start and created_at < v_tomorrow_start)::bigint as new_users,
      count(*) filter (where created_at >= v_yesterday_start and created_at < v_today_start)::bigint as yesterday_new_users
    from public.profiles
  ),
  referral_metrics as (
    select
      count(*)::bigint as total_invited,
      count(*) filter (where created_at >= v_today_start and created_at < v_tomorrow_start)::bigint as today_invited
    from public.referrals
  )
  select jsonb_build_object(
    'payAmount', coalesce((select round(sum(case when created_at >= v_today_start and is_paid then net_amount else 0 end)::numeric, 2) from order_metrics), 0),
    'yesterdayPayAmount', coalesce((select round(sum(case when created_at < v_today_start and is_paid then net_amount else 0 end)::numeric, 2) from order_metrics), 0),
    'refundAmount', coalesce((select round(total_amt::numeric, 2) from today_refunds), 0),
    'refundBalanceAmount', coalesce((select round(balance_amt::numeric, 2) from today_refunds), 0),
    'refundExternalAmount', coalesce((select round(external_amt::numeric, 2) from today_refunds), 0),
    'rechargeAmount', coalesce((select round(today_amt::numeric, 2) from recharge_metrics), 0),
    'yesterdayRechargeAmount', coalesce((select round(yesterday_amt::numeric, 2) from recharge_metrics), 0),
    'balanceConsumeAmount', coalesce((select round(sum(case when created_at >= v_today_start and is_paid and lower(btrim(coalesce(payment_method, ''))) = 'balance' then net_amount else 0 end)::numeric, 2) from order_metrics), 0),
    'orderCount', coalesce((select count(*) filter (where created_at >= v_today_start)::bigint from order_metrics), 0),
    'yesterdayOrderCount', coalesce((select count(*) filter (where created_at < v_today_start)::bigint from order_metrics), 0),
    'paidOrderCount', coalesce((select count(*) filter (where created_at >= v_today_start and is_paid)::bigint from order_metrics), 0),
    'yesterdayPaidOrderCount', coalesce((select count(*) filter (where created_at < v_today_start and is_paid)::bigint from order_metrics), 0),
    'buyersCount', coalesce((select count(distinct nullif(customer_email, '')) filter (where created_at >= v_today_start and is_paid)::bigint from order_metrics), 0),
    'uv', coalesce((select uv from visit_metrics), 0),
    'yesterdayUv', coalesce((select yesterday_uv from visit_metrics), 0),
    'pv', coalesce((select pv from visit_metrics), 0),
    'yesterdayPv', coalesce((select yesterday_pv from visit_metrics), 0),
    'newUsers', coalesce((select new_users from user_metrics), 0),
    'yesterdayNewUsers', coalesce((select yesterday_new_users from user_metrics), 0),
    'invitedNewUsers', coalesce((select today_invited from referral_metrics), 0),
    'totalInvitedUsers', coalesce((select total_invited from referral_metrics), 0),
    'totalUsers', coalesce((select total_users from user_metrics), 0)
  ) into v_today;

  with sku_stock as (
    select product_id, coalesce(sum(greatest(coalesce(stock, 0), 0)), 0)::bigint as active_stock
    from public.product_skus
    where status = 'active'
    group by product_id
  ),
  prod as (
    select
      p.id,
      p.name,
      p.slug,
      coalesce(p.price, 0)::numeric as price,
      case
        when coalesce(p.has_skus, false) then coalesce(s.active_stock, 0)
        else greatest(coalesce(p.stock, 0), 0)
      end::bigint as stock,
      coalesce(p.status, '') as status,
      p.delivery_type,
      p.created_at,
      p.updated_at
    from public.products p
    left join sku_stock s on s.product_id = p.id
  )
  select jsonb_build_object(
    'totalProducts', count(*)::bigint,
    'activeProducts', count(*) filter (where status = 'active')::bigint,
    'lowStockProducts', count(*) filter (where stock > 0 and stock <= 5)::bigint,
    'soldOutProducts', count(*) filter (where status = 'sold_out' or stock <= 0)::bigint,
    'lowStock', coalesce((
      select jsonb_agg(row_to_json(t)) from (
        select id, name, slug, price, stock, status, delivery_type, created_at, updated_at
        from prod where stock > 0 and stock <= 5 order by stock asc limit 8
      ) t
    ), '[]'::jsonb),
    'soldOut', coalesce((
      select jsonb_agg(row_to_json(t)) from (
        select id, name, slug, price, stock, status, delivery_type, created_at, updated_at
        from prod where status = 'sold_out' or stock <= 0 order by updated_at desc nulls last limit 8
      ) t
    ), '[]'::jsonb),
    'recentProducts', coalesce((
      select jsonb_agg(row_to_json(t)) from (
        select id, name, slug, price, stock, status, delivery_type, created_at, updated_at
        from prod order by created_at desc nulls last limit 8
      ) t
    ), '[]'::jsonb),
    'staleProducts', coalesce((
      select jsonb_agg(row_to_json(t)) from (
        select id, name, slug, price, stock, status, delivery_type, created_at, updated_at
        from prod order by updated_at desc nulls last limit 8
      ) t
    ), '[]'::jsonb)
  )
    into v_catalog
  from prod;

  select jsonb_build_object(
    'pendingOrders', (
      select count(*)::bigint from public.orders
      where payment_status = 'paid' and status in ('paid', 'processing') and created_at >= v_thirty_start
    ),
    'manualDelivery', (
      select count(distinct od.order_id)::bigint
      from public.order_deliveries od
      join public.orders o on o.id = od.order_id
      where od.created_at >= v_thirty_start
        and od.delivery_status = 'pending'
        and lower(coalesce(od.delivery_type, '')) not in ('automatic','auto','card','account','auto_delivery','supplier_delivery')
        and o.payment_status = 'paid'
        and o.status in ('paid', 'processing', 'failed')
    ),
    'autoDeliveryFailed', (
      select count(distinct od.order_id)::bigint
      from public.order_deliveries od
      join public.orders o on o.id = od.order_id
      where od.created_at >= v_thirty_start
        and od.delivery_status = 'failed'
        and lower(coalesce(od.delivery_type, '')) in ('automatic','auto','card','account','auto_delivery','supplier_delivery')
        and o.payment_status = 'paid'
        and o.status in ('paid', 'processing', 'failed')
    ),
    'inventoryShortage', (
      select count(distinct od.order_id)::bigint
      from public.order_deliveries od
      join public.orders o on o.id = od.order_id
      where od.created_at >= v_thirty_start
        and od.delivery_status = 'failed'
        and o.payment_status = 'paid'
        and o.status in ('paid', 'processing', 'failed')
        and coalesce(od.failure_reason, '') ~* '(库存|insufficient|shortage|out[_ ]of[_ ]stock|sellable_cap_exhausted|digital_inventory_insufficient)'
    ),
    'paymentExceptionSessions', (
      (select count(*)::bigint from public.order_payments where exception_type is not null and status not in ('paid','completed','succeeded','cancelled','expired','closed'))
      + (select count(*)::bigint from public.account_recharges where exception_type is not null and status not in ('paid','completed','succeeded','cancelled','expired','rejected'))
    ),
    'callbackFailed', (
      select count(*)::bigint from public.payment_callback_logs
      where received_at >= v_thirty_start
        and process_result in ('signature_failed','amount_mismatch','currency_mismatch','business_not_found','order_not_found','processing_failed')
    ),
    'reconciliationFailed', (
      with latest as (
        select distinct on (coalesce(payment_session_id::text, business_id::text, id::text))
          result
        from public.payment_reconciliations
        where created_at >= v_thirty_start
        order by coalesce(payment_session_id::text, business_id::text, id::text), coalesce(checked_at, created_at) desc, id desc
      )
      select count(*)::bigint from latest where result in ('mismatched', 'query_failed', 'manual_review')
    ),
    'pendingRecharges', (
      select count(*)::bigint from public.account_recharges
      where created_at >= v_thirty_start
        and lower(coalesce(status, '')) not in ('paid', 'succeeded')
        and (
          lower(coalesce(status, '')) in ('submitted', 'reviewing', 'approved', 'failed')
          or (
            lower(coalesce(status, '')) in ('pending', 'waiting_payment')
            and (nullif(btrim(coalesce(exception_type, '')), '') is not null or nullif(btrim(coalesce(error_summary, '')), '') is not null)
          )
          or (
            lower(coalesce(status, '')) in ('rejected', 'cancelled', 'expired')
            and (
              nullif(btrim(coalesce(exception_type, '')), '') is not null
              or (
                nullif(btrim(coalesce(error_summary, '')), '') is not null
                and btrim(error_summary) !~ '^(充值订单已过期|支付已过期|已超时过期|支付已超时自动过期|充值已超时自动过期)$'
              )
            )
          )
        )
    ),
    'lowStockProducts', coalesce((v_catalog->>'lowStockProducts')::bigint, 0),
    'activeProducts', coalesce((v_catalog->>'activeProducts')::bigint, 0),
    'totalProducts', coalesce((v_catalog->>'totalProducts')::bigint, 0),
    'soldOutProducts', coalesce((v_catalog->>'soldOutProducts')::bigint, 0)
  ) into v_todos;

  return jsonb_build_object(
    'today', v_today,
    'todos', v_todos,
    'catalog', v_catalog
  );
end;
$fn$;

revoke all on function public.admin_dashboard_summary_agg() from public, anon, authenticated;
grant execute on function public.admin_dashboard_summary_agg() to service_role;

-- ============================================================================
-- 6. [P1-RESEND-OTP] Persistent public.auth_email_otps + O(1) auth helper RPCs
--    - Full RLS enabled, strictly service_role only (no anon/authenticated access)
--    - SHA-256 code_hash + CAS attempt_count
--    - auth_lookup_user_by_email & auth_revoke_user_sessions (3-source sb_secret_)
-- ============================================================================
create table if not exists public.auth_email_otps (
  id uuid primary key default gen_random_uuid(),
  purpose text not null,
  email text not null,
  user_id uuid null,
  code_hash text not null,
  attempt_count integer not null default 0,
  max_attempts integer not null default 5,
  status text not null default 'active',
  expires_at timestamptz not null,
  consumed_at timestamptz null,
  client_ip text null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint auth_email_otps_purpose_check check (
    purpose in (
      'register',
      'forgot_password',
      'change_email_current',
      'change_email_new',
      'reset_password',
      'order_query'
    )
  ),
  constraint auth_email_otps_status_check check (
    status in ('active', 'consumed', 'expired', 'revoked', 'failed')
  ),
  constraint auth_email_otps_code_hash_check check (
    code_hash ~ '^[0-9a-f]{64}$'
  ),
  constraint auth_email_otps_attempts_check check (
    attempt_count >= 0 and max_attempts between 1 and 20
  )
);

create index if not exists auth_email_otps_purpose_email_created_idx
  on public.auth_email_otps(purpose, email, created_at desc);

create index if not exists auth_email_otps_lookup_active_idx
  on public.auth_email_otps(email, purpose, status, expires_at desc);

create index if not exists auth_email_otps_ip_created_idx
  on public.auth_email_otps(client_ip, created_at desc)
  where client_ip is not null and client_ip <> '';

alter table public.auth_email_otps enable row level security;
revoke all on table public.auth_email_otps from public, anon, authenticated;
grant select, insert, update, delete on table public.auth_email_otps to service_role;

create or replace function public.auth_lookup_user_by_email(
  p_email text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_is_service boolean := (
    pg_catalog.current_setting('role', true) = 'service_role'
    or coalesce(auth.role(), '') = 'service_role'
    or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
  );
  v_norm text := lower(btrim(coalesce(p_email, '')));
  v_row record;
  v_is_guest boolean := false;
begin
  if not v_is_service then
    raise exception 'AUTH_LOOKUP_SERVICE_ROLE_REQUIRED';
  end if;

  if v_norm = '' then
    return jsonb_build_object(
      'found', false,
      'user_id', null,
      'email', null,
      'email_confirmed', false,
      'is_guest', false,
      'banned_until', null
    );
  end if;

  select
    u.id,
    u.email,
    (u.email_confirmed_at is not null) as email_confirmed,
    u.banned_until,
    coalesce(u.raw_app_meta_data, '{}'::jsonb) as app_meta,
    coalesce(u.raw_user_meta_data, '{}'::jsonb) as user_meta
  into v_row
  from auth.users u
  where lower(btrim(coalesce(u.email, ''))) = v_norm
  order by u.created_at asc nulls last
  limit 1;

  if not found then
    return jsonb_build_object(
      'found', false,
      'user_id', null,
      'email', null,
      'email_confirmed', false,
      'is_guest', false,
      'banned_until', null
    );
  end if;

  v_is_guest := (
    lower(btrim(coalesce(v_row.email, ''))) like '%@guest.jianlian.shop'
    or coalesce(v_row.app_meta->>'is_guest', '') = 'true'
    or coalesce(v_row.user_meta->>'is_guest', '') = 'true'
  );

  return jsonb_build_object(
    'found', true,
    'user_id', v_row.id,
    'email', v_row.email,
    'email_confirmed', coalesce(v_row.email_confirmed, false),
    'is_guest', v_is_guest,
    'banned_until', v_row.banned_until
  );
end;
$fn$;

revoke all on function public.auth_lookup_user_by_email(text) from public, anon, authenticated;
grant execute on function public.auth_lookup_user_by_email(text) to service_role;

create or replace function public.auth_revoke_user_sessions(
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_is_service boolean := (
    pg_catalog.current_setting('role', true) = 'service_role'
    or coalesce(auth.role(), '') = 'service_role'
    or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
  );
  v_revoked_sessions integer := 0;
  v_revoked_refresh_tokens integer := 0;
begin
  if not v_is_service then
    raise exception 'AUTH_REVOKE_SERVICE_ROLE_REQUIRED';
  end if;

  if p_user_id is null then
    raise exception 'AUTH_REVOKE_USER_REQUIRED';
  end if;

  if to_regclass('auth.refresh_tokens') is not null then
    execute 'update auth.refresh_tokens set revoked = true, updated_at = now() where user_id = $1::text and coalesce(revoked, false) = false'
      using p_user_id;
    get diagnostics v_revoked_refresh_tokens = row_count;
  end if;

  if to_regclass('auth.sessions') is not null then
    execute 'delete from auth.sessions where user_id = $1'
      using p_user_id;
    get diagnostics v_revoked_sessions = row_count;
  end if;

  return jsonb_build_object(
    'ok', true,
    'user_id', p_user_id,
    'revoked_sessions', v_revoked_sessions,
    'revoked_refresh_tokens', v_revoked_refresh_tokens
  );
end;
$fn$;

revoke all on function public.auth_revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.auth_revoke_user_sessions(uuid) to service_role;

commit;
