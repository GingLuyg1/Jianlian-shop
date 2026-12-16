-- ============================================================================
-- Xilu Eco Cross-Site Balance Transfer (Spec v1.2) — Jianlian Outbound-Only
--
-- HARD SECURITY BOUNDARIES:
--   1. Strictly OUTBOUND-ONLY: Jianlian NEVER accepts inbound cross-site
--      transfers. No inbound table, credit RPC, or inbound column is created.
--   2. Forward-only, transactional, idempotent; zero existing business row
--      mutations and zero historical backfill (profiles.email_changed_at stays
--      NULL for existing users so legacy accounts are not wrongly frozen).
--   3. All SECURITY DEFINER functions pin search_path = pg_catalog, public,
--      revoke execute from PUBLIC/anon/authenticated, grant execute ONLY to
--      service_role, and detect service_role cleanly under Supabase sb_secret_.
-- ============================================================================

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

create extension if not exists pgcrypto;

-- 1. Extend balance_transactions.business_type CHECK constraint for outbound transfer & refund ledger rows.
do $patch_bt_check$
begin
  if to_regclass('public.balance_transactions') is null then
    raise exception 'ECO_MIGRATION_MISSING_BALANCE_TRANSACTIONS';
  end if;

  alter table public.balance_transactions
    drop constraint if exists balance_transactions_business_type_check;

  alter table public.balance_transactions
    add constraint balance_transactions_business_type_check
    check (
      business_type in (
        'account_recharge',
        'order_payment',
        'admin_adjustment',
        'refund',
        'promotion',
        'system',
        'eco_transfer_out',
        'eco_transfer_refund'
      )
    );
end;
$patch_bt_check$;

-- 2. Track email change timestamp for 72h outbound transfer cooldown (NULL for existing users).
alter table public.profiles
  add column if not exists email_changed_at timestamptz;

-- 3. Outbound transfer freeze ledger (strictly outbound to weavetok / naifuair only).
create table if not exists public.eco_transfer_out (
  id uuid primary key default gen_random_uuid(),
  transfer_id text not null unique,
  user_id uuid not null references auth.users(id) on delete restrict,
  normalized_email text not null,
  email_sha256 text not null,
  target_site text not null,
  fund_source text not null,
  amount_cents bigint not null,
  amount_cny numeric(12, 2) not null,
  status text not null default 'pending_audit',
  frozen_at_unix bigint not null,
  expires_at_unix bigint not null,
  source_freeze_proof text not null,
  hub_submitted_at timestamptz,
  hub_submit_attempts integer not null default 0,
  hub_last_error text,
  dst_ledger_id text,
  completed_at_unix bigint,
  refund_reason text,
  refunded_at_unix bigint,
  debit_transaction_no text,
  refund_transaction_no text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint eco_transfer_out_transfer_id_check
    check (transfer_id ~ '^eco_jl_(nf|wt)_[a-z0-9]{20}$'),
  constraint eco_transfer_out_email_sha256_check
    check (email_sha256 ~ '^[0-9a-f]{64}$'),
  constraint eco_transfer_out_target_site_check
    check (target_site in ('weavetok', 'naifuair')),
  constraint eco_transfer_out_target_prefix_match_check
    check (
      (target_site = 'weavetok' and left(transfer_id, 10) = 'eco_jl_wt_')
      or (target_site = 'naifuair' and left(transfer_id, 10) = 'eco_jl_nf_')
    ),
  constraint eco_transfer_out_fund_source_check
    check (fund_source in ('paid_balance', 'matured_commission')),
  constraint eco_transfer_out_amount_cents_check
    check (amount_cents between 100 and 20000),
  constraint eco_transfer_out_amount_cny_check
    check (amount_cny = round((amount_cents::numeric / 100.0), 2)),
  constraint eco_transfer_out_status_check
    check (status in ('pending_audit', 'completed', 'rejected_refunded', 'expired_refunded')),
  constraint eco_transfer_out_expiry_check
    check (expires_at_unix > frozen_at_unix),
  constraint eco_transfer_out_refund_reason_check
    check (
      refund_reason is null
      or refund_reason in ('owner_rejected', 'audit_expired', 'credit_failed', 'hub_rejected_4xx')
    )
);

create index if not exists eco_transfer_out_user_created_idx
  on public.eco_transfer_out(user_id, created_at desc);

create index if not exists eco_transfer_out_status_created_idx
  on public.eco_transfer_out(status, created_at desc);

create index if not exists eco_transfer_out_unsubmitted_idx
  on public.eco_transfer_out(created_at asc)
  where status = 'pending_audit' and hub_submitted_at is null;

alter table public.eco_transfer_out enable row level security;

drop policy if exists "Users can read own eco outbound transfers" on public.eco_transfer_out;
create policy "Users can read own eco outbound transfers"
on public.eco_transfer_out for select
to authenticated
using (user_id = auth.uid());

revoke all on table public.eco_transfer_out from public, anon;
revoke insert, update, delete, truncate, references, trigger on table public.eco_transfer_out from authenticated;
grant select on table public.eco_transfer_out to authenticated;
grant all on table public.eco_transfer_out to service_role;

-- 4. Persistent context-bound 6-digit email OTP table (strictly service_role only).
create table if not exists public.eco_transfer_otps (
  otp_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  normalized_email text not null,
  target_site text not null,
  fund_source text not null,
  amount_cents bigint not null,
  code_sha256 text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  invalidated_at timestamptz,
  created_at timestamptz not null default now(),
  constraint eco_transfer_otps_target_site_check
    check (target_site in ('weavetok', 'naifuair')),
  constraint eco_transfer_otps_fund_source_check
    check (fund_source in ('paid_balance', 'matured_commission')),
  constraint eco_transfer_otps_amount_cents_check
    check (amount_cents between 100 and 20000),
  constraint eco_transfer_otps_code_sha256_check
    check (code_sha256 ~ '^[0-9a-f]{64}$'),
  constraint eco_transfer_otps_attempts_check
    check (attempts >= 0)
);

create index if not exists eco_transfer_otps_user_created_idx
  on public.eco_transfer_otps(user_id, created_at desc);

alter table public.eco_transfer_otps enable row level security;

revoke all on table public.eco_transfer_otps from public, anon, authenticated;
grant all on table public.eco_transfer_otps to service_role;

-- 5. Persistent Ed25519 replay-protection nonce table (strictly service_role only).
create table if not exists public.eco_internal_nonces (
  caller text not null,
  nonce text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (caller, nonce),
  constraint eco_internal_nonces_caller_check
    check (caller in ('hub')),
  constraint eco_internal_nonces_nonce_check
    check (nonce ~ '^[0-9a-f]{32}$')
);

create index if not exists eco_internal_nonces_expires_idx
  on public.eco_internal_nonces(expires_at);

alter table public.eco_internal_nonces enable row level security;

revoke all on table public.eco_internal_nonces from public, anon, authenticated;
grant all on table public.eco_internal_nonces to service_role;

-- 6. Service-role-only helper: persistent atomic nonce consumer.
create or replace function public.consume_eco_internal_nonce(
  p_caller text,
  p_nonce text,
  p_ttl_seconds integer default 180
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_session_role text := coalesce(current_setting('role', true), '');
  v_auth_role text := coalesce(auth.role(), '');
  v_is_service boolean := (v_session_role = 'service_role' or v_auth_role = 'service_role' or v_jwt_role = 'service_role');
  v_ttl integer := greatest(120, least(3600, coalesce(p_ttl_seconds, 180)));
  v_inserted text;
begin
  if not v_is_service then
    raise exception 'ECO_SERVICE_ROLE_REQUIRED';
  end if;

  if p_caller is distinct from 'hub' or coalesce(p_nonce, '') !~ '^[0-9a-f]{32}$' then
    return false;
  end if;

  delete from public.eco_internal_nonces
  where expires_at < now();

  insert into public.eco_internal_nonces (caller, nonce, expires_at)
  values (p_caller, p_nonce, now() + make_interval(secs => v_ttl))
  on conflict (caller, nonce) do nothing
  returning nonce into v_inserted;

  return v_inserted is not null;
end;
$fn$;

revoke all on function public.consume_eco_internal_nonce(text, text, integer) from public, anon, authenticated;
grant execute on function public.consume_eco_internal_nonce(text, text, integer) to service_role;

-- 7. Service-role-only read helper: clean whitelist transferable balances & cooldown state.
create or replace function public.get_eco_transfer_out_eligibility(
  p_user_id uuid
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
  v_profile public.profiles;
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

  -- Positive whitelist ledger: strictly exclude admin_adjustment credits so manual compensation cannot cash out.
  select
    coalesce(sum(case
      when direction = 'credit'
       and business_type in ('account_recharge', 'promotion', 'refund', 'system', 'eco_transfer_refund')
      then amount else 0 end), 0),
    coalesce(sum(case
      when direction = 'debit'
       and business_type in ('order_payment', 'eco_transfer_out')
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
    'registered_at', v_profile.created_at
  );
end;
$fn$;

revoke all on function public.get_eco_transfer_out_eligibility(uuid) from public, anon, authenticated;
grant execute on function public.get_eco_transfer_out_eligibility(uuid) to service_role;

-- 8. Atomic outbound freeze & debit RPC (Spec v1.2 Plan A for matured_commission; positive whitelist for paid_balance).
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
  v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_session_role text := coalesce(current_setting('role', true), '');
  v_auth_role text := coalesce(auth.role(), '');
  v_is_service boolean := (v_session_role = 'service_role' or v_auth_role = 'service_role' or v_jwt_role = 'service_role');
  v_profile public.profiles;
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
     or nullif(btrim(coalesce(p_normalized_email, '')), '') is null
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
    -- Plan A: atomically mature elapsed 72h pending commissions, settle to main balance without splitting rows, then debit.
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
      metadata,
      created_at,
      updated_at
    ) values (
      p_user_id,
      v_promo_tx_no,
      'promotion',
      'ECO-PROMO-' || p_transfer_id,
      'credit',
      v_available_comm,
      v_before_balance,
      v_after_settle,
      'CNY',
      'completed',
      '跨站划转自动结算已解冻推广返佣至余额',
      jsonb_build_object(
        'transfer_id', p_transfer_id,
        'commission_count', v_comm_count,
        'commission_ids', v_commission_ids,
        'destination', 'eco_transfer_out'
      ),
      v_promo_created_at,
      v_promo_created_at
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
    -- paid_balance: fail-closed positive whitelist ledger excluding admin_adjustment credits.
    select
      coalesce(sum(case
        when direction = 'credit'
         and business_type in ('account_recharge', 'promotion', 'refund', 'system', 'eco_transfer_refund')
        then amount else 0 end), 0),
      coalesce(sum(case
        when direction = 'debit'
         and business_type in ('order_payment', 'eco_transfer_out')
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
    metadata,
    created_at,
    updated_at
  ) values (
    p_user_id,
    v_debit_tx_no,
    'eco_transfer_out',
    p_transfer_id,
    'debit',
    v_amount_cny,
    v_before_balance,
    v_after_debit,
    'CNY',
    'completed',
    '单向生态划转冻结出站（目标：' || p_target_site || '）',
    jsonb_build_object(
      'transfer_id', p_transfer_id,
      'target_site', p_target_site,
      'fund_source', p_fund_source,
      'amount_cents', p_amount_cents,
      'settled_promo_tx_no', v_promo_tx_no
    ),
    v_debit_created_at,
    v_debit_created_at
  );

  insert into public.eco_transfer_out (
    transfer_id,
    user_id,
    normalized_email,
    email_sha256,
    target_site,
    fund_source,
    amount_cents,
    amount_cny,
    status,
    frozen_at_unix,
    expires_at_unix,
    source_freeze_proof,
    debit_transaction_no,
    metadata
  ) values (
    p_transfer_id,
    p_user_id,
    lower(btrim(p_normalized_email)),
    lower(p_email_sha256),
    p_target_site,
    p_fund_source,
    p_amount_cents,
    v_amount_cny,
    'pending_audit',
    p_frozen_at_unix,
    p_expires_at_unix,
    p_source_freeze_proof,
    v_debit_tx_no,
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

-- 9. Idempotent finalize RPC (pending_audit -> completed).
create or replace function public.finalize_eco_transfer_out_atomic(
  p_transfer_id text,
  p_dst_ledger_id text,
  p_completed_at_unix bigint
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
  v_row public.eco_transfer_out;
  v_dst_id text := nullif(btrim(coalesce(p_dst_ledger_id, '')), '');
begin
  if not v_is_service then
    raise exception 'ECO_SERVICE_ROLE_REQUIRED';
  end if;

  if coalesce(p_transfer_id, '') = '' or v_dst_id is null or p_completed_at_unix is null or p_completed_at_unix <= 0 then
    raise exception 'ECO_INVALID_FINALIZE_PAYLOAD';
  end if;

  select * into v_row
  from public.eco_transfer_out
  where transfer_id = p_transfer_id
  for update;

  if not found then
    raise exception 'TRANSFER_NOT_FOUND';
  end if;

  if v_row.status = 'completed' then
    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'transfer_id', v_row.transfer_id,
      'status', v_row.status,
      'dst_ledger_id', v_row.dst_ledger_id,
      'completed_at_unix', v_row.completed_at_unix
    );
  end if;

  if v_row.status <> 'pending_audit' then
    raise exception 'TRANSFER_ALREADY_REFUNDED';
  end if;

  update public.eco_transfer_out
  set status = 'completed',
      dst_ledger_id = v_dst_id,
      completed_at_unix = p_completed_at_unix,
      hub_submitted_at = coalesce(hub_submitted_at, now()),
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'transfer_id', v_row.transfer_id,
    'status', v_row.status,
    'dst_ledger_id', v_row.dst_ledger_id,
    'completed_at_unix', v_row.completed_at_unix
  );
end;
$fn$;

revoke all on function public.finalize_eco_transfer_out_atomic(text, text, bigint) from public, anon, authenticated;
grant execute on function public.finalize_eco_transfer_out_atomic(text, text, bigint) to service_role;

-- 10. Strictly idempotent refund RPC (pending_audit -> rejected_refunded / expired_refunded).
create or replace function public.refund_eco_transfer_out_atomic(
  p_transfer_id text,
  p_reason text,
  p_refunded_at_unix bigint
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
  v_owner_user_id uuid;
  v_profile public.profiles;
  v_row public.eco_transfer_out;
  v_existing_tx public.balance_transactions;
  v_next_status text;
  v_before_balance numeric(18, 6);
  v_after_balance numeric(18, 6);
  v_refund_tx_no text;
begin
  if not v_is_service then
    raise exception 'ECO_SERVICE_ROLE_REQUIRED';
  end if;

  if coalesce(p_transfer_id, '') = ''
     or coalesce(p_reason, '') not in ('owner_rejected', 'audit_expired', 'credit_failed', 'hub_rejected_4xx')
     or p_refunded_at_unix is null
     or p_refunded_at_unix <= 0 then
    raise exception 'ECO_INVALID_REFUND_PAYLOAD';
  end if;

  -- Resolve user_id unlocked first so we preserve strict global lock order: profiles -> eco_transfer_out.
  select user_id into v_owner_user_id
  from public.eco_transfer_out
  where transfer_id = p_transfer_id;

  if not found then
    raise exception 'TRANSFER_NOT_FOUND';
  end if;

  select * into v_profile
  from public.profiles
  where id = v_owner_user_id
  for update;

  if not found then
    raise exception 'ECO_PROFILE_NOT_FOUND';
  end if;

  select * into v_row
  from public.eco_transfer_out
  where transfer_id = p_transfer_id
  for update;

  if v_row.status in ('rejected_refunded', 'expired_refunded') then
    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'transfer_id', v_row.transfer_id,
      'status', v_row.status,
      'refund_reason', v_row.refund_reason,
      'refund_transaction_no', v_row.refund_transaction_no,
      'balance_after', v_profile.balance
    );
  end if;

  if v_row.status = 'completed' then
    raise exception 'TRANSFER_ALREADY_COMPLETED';
  end if;

  -- Secondary ledger idempotency guard.
  select * into v_existing_tx
  from public.balance_transactions
  where business_type = 'eco_transfer_refund'
    and business_id = p_transfer_id
    and status = 'completed'
  limit 1;

  v_next_status := case when p_reason = 'audit_expired' then 'expired_refunded' else 'rejected_refunded' end;

  if found then
    update public.eco_transfer_out
    set status = v_next_status,
        refund_reason = coalesce(refund_reason, p_reason),
        refunded_at_unix = coalesce(refunded_at_unix, p_refunded_at_unix),
        refund_transaction_no = coalesce(refund_transaction_no, v_existing_tx.transaction_no),
        updated_at = now()
    where id = v_row.id
    returning * into v_row;

    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'transfer_id', v_row.transfer_id,
      'status', v_row.status,
      'refund_reason', v_row.refund_reason,
      'refund_transaction_no', v_row.refund_transaction_no,
      'balance_after', v_profile.balance
    );
  end if;

  v_before_balance := coalesce(v_profile.balance, 0);
  v_after_balance := v_before_balance + v_row.amount_cny;
  v_refund_tx_no := 'ER' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISS') || upper(substr(md5(p_transfer_id || 'refund' || random()::text), 1, 8));

  update public.profiles
  set balance = v_after_balance,
      updated_at = now()
  where id = v_row.user_id;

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
    v_row.user_id,
    v_refund_tx_no,
    'eco_transfer_refund',
    p_transfer_id,
    'credit',
    v_row.amount_cny,
    v_before_balance,
    v_after_balance,
    'CNY',
    'completed',
    '单向生态划转退回至余额（原因：' || p_reason || '）',
    jsonb_build_object(
      'transfer_id', p_transfer_id,
      'target_site', v_row.target_site,
      'refund_reason', p_reason,
      'amount_cents', v_row.amount_cents
    )
  );

  update public.eco_transfer_out
  set status = v_next_status,
      refund_reason = p_reason,
      refunded_at_unix = p_refunded_at_unix,
      refund_transaction_no = v_refund_tx_no,
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'transfer_id', v_row.transfer_id,
    'status', v_row.status,
    'refund_reason', v_row.refund_reason,
    'refund_transaction_no', v_refund_tx_no,
    'balance_after', v_after_balance
  );
end;
$fn$;

revoke all on function public.refund_eco_transfer_out_atomic(text, text, bigint) from public, anon, authenticated;
grant execute on function public.refund_eco_transfer_out_atomic(text, text, bigint) to service_role;

commit;
