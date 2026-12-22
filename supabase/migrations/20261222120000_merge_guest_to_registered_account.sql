-- ============================================================================
-- Forward-only migration: merge_guest_to_registered_account
-- Purpose:
--   1. Add nullable idempotent merge-tracking columns (`merged_into_user_id`,
--      `merged_at`) on `public.profiles` (NO historical data backfill here).
--   2. Add a dedicated trigger protecting `merged_into_user_id`, `merged_at`,
--      and `created_at` against non-service_role tampering.
--   3. Create atomic `SECURITY DEFINER` RPC
--      `public.merge_same_email_guests_into_registered(uuid, text)` strictly
--      restricted to `service_role` (compatible with Supabase `sb_secret_`).
--
-- Security & Financial Invariants (OWASP + Anti-Poisoning + Fail-Closed):
--   - Caller must be `service_role` (3-source check for legacy JWT & sb_secret_).
--   - Target user MUST exist in `auth.users` with `email_confirmed_at IS NOT NULL`,
--     exact normalized email match, `is_anonymous = false`, non-guest metadata/email,
--     `profiles.role = 'user'`, not in `admin_users`, not disabled/deleted, and
--     not itself merged.
--   - All JSON metadata boolean checks use safe text equality
--     `lower(btrim(coalesce(...->>'is_guest', ''))) = 'true'` (immune to 22P02
--     cast crashes from user-tampered `raw_user_meta_data`).
--   - Source candidates MUST strictly be unmerged guest accounts (`role = 'user'`,
--     not in `admin_users`, identified by `auth.users.is_anonymous = true`,
--     `@guest.` email, or immutable `raw_app_meta_data->>'is_guest' = 'true'`).
--     NEVER merges another formal registered account or any admin account.
--   - Paid-order-only & Anti-Age-Backdating Gate:
--     * ONLY genuine paid orders (`(payment_status in ('paid','partially_refunded','refunded')
--       or paid_at is not null) and status in ('paid','processing','delivered','completed','refunded')`)
--       are migrated. Unpaid/expired/cancelled guest orders are NEVER migrated
--       (prevents 0-cost unpaid-burst DoS and order-list pollution).
--     * Guests with zero genuine paid orders are skipped (`skipped_unpaid_only`).
--     * Registered `profiles.created_at` backdating ONLY considers
--       `MIN(coalesce(paid_order.paid_at, paid_order.created_at))` across moved
--       paid orders — NEVER `guest.created_at` or unpaid orders (eliminates
--       aging-shell AML/24h trust-tier bypass).
--   - Anti-Risk-Poisoning Gate:
--     * NEVER migrates `public.risk_events` to the formal account (stays on
--       guest ID for audit linkage via `merged_into_user_id`).
--     * Dependent tables (`support_tickets`, `site_notifications`,
--       `system_error_events`, `email_delivery_jobs`, etc.) ONLY migrate rows
--       explicitly bound to moved paid `order_id`s — NEVER `order_id IS NULL`.
--   - Fail-closed financial gate: any guest with non-zero `balance`, non-zero
--     `promotion_balance`, or ANY record in `balance_transactions`,
--     `account_recharges`, `recharge_records`, `bep20_overpayment_dispositions`,
--     `bep20_underpayment_dispositions`, `balance_adjustment_requests`,
--     `eco_transfer_out`, `referral_commissions (referrer_id)`, or
--     `payment_sessions (business_type <> 'order')` is SKIPPED (`skipped_with_balance`).
--   - Unique-index collision safety: handles `UNIQUE(user_id, client_request_id)`
--     on `public.orders`, `public.refund_requests`, and
--     `bitrefill_pin_private.order_quotes` deterministically without 23505 failures.
--   - Serialized per normalized email via `pg_advisory_xact_lock` plus ascending
--     `id` row locking (`FOR UPDATE`) to eliminate deadlocks and races.
--   - Schema change only: executes ZERO backfill mutations. Historical backfill
--     lives separately in `scripts/sql/backfill_merge_same_email_guests_20261222.sql`.
-- ============================================================================

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- ----------------------------------------------------------------------------
-- 0. Fail-Closed Preflight
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.profiles') is null
     or to_regclass('public.orders') is null
     or to_regclass('auth.users') is null then
    raise exception 'GUEST_MERGE_PREFLIGHT_CORE_TABLES_MISSING';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'account_status'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'status_reason'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'balance'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'promotion_balance'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'role'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'created_at'
  ) then
    raise exception 'GUEST_MERGE_PREFLIGHT_PROFILES_COLUMNS_MISSING';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders' and column_name = 'user_id'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders' and column_name = 'customer_email'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders' and column_name = 'payment_status'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders' and column_name = 'status'
  ) then
    raise exception 'GUEST_MERGE_PREFLIGHT_ORDERS_COLUMNS_MISSING';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. Additive, Nullable Merge-Tracking Columns & Indexes on public.profiles
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists merged_into_user_id uuid references public.profiles(id) on delete set null,
  add column if not exists merged_at timestamptz null;

comment on column public.profiles.merged_into_user_id is
  'Target verified registered profile ID when a zero-balance guest profile has been merged into it. NULL for active/unmerged accounts.';
comment on column public.profiles.merged_at is
  'Timestamp when this guest profile was atomically merged into merged_into_user_id.';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_merged_into_not_self_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_merged_into_not_self_check
      check (merged_into_user_id is null or merged_into_user_id <> id);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_merged_fields_consistent_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_merged_fields_consistent_check
      check ((merged_into_user_id is null) = (merged_at is null));
  end if;
end;
$$;

create index if not exists profiles_merged_into_user_id_idx
  on public.profiles (merged_into_user_id)
  where merged_into_user_id is not null;

create index if not exists profiles_unmerged_created_id_idx
  on public.profiles (created_at desc, id)
  where merged_into_user_id is null;

-- ----------------------------------------------------------------------------
-- 2. Dedicated Trigger Guard for Merge Metadata & created_at
-- ----------------------------------------------------------------------------
create or replace function public.protect_profile_merge_fields()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_is_service boolean := (
    pg_catalog.current_setting('role', true) = 'service_role'
    or coalesce(auth.role(), '') = 'service_role'
    or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
  );
begin
  if not v_is_service then
    if new.merged_into_user_id is distinct from old.merged_into_user_id
       or new.merged_at is distinct from old.merged_at
       or new.created_at is distinct from old.created_at then
      raise exception 'PROFILE_MERGE_FIELD_UPDATE_DENIED' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.protect_profile_merge_fields()
  from public, anon, authenticated, service_role;

drop trigger if exists profiles_protect_merge_fields on public.profiles;
create trigger profiles_protect_merge_fields
  before update on public.profiles
  for each row execute function public.protect_profile_merge_fields();

-- ----------------------------------------------------------------------------
-- 3. Atomic RPC: public.merge_same_email_guests_into_registered
-- ----------------------------------------------------------------------------
create or replace function public.merge_same_email_guests_into_registered(
  p_registered_user_id uuid,
  p_verified_email text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_is_service boolean := (
    pg_catalog.current_setting('role', true) = 'service_role'
    or coalesce(auth.role(), '') = 'service_role'
    or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
  );
  v_now timestamptz := now();
  v_email text := lower(btrim(coalesce(p_verified_email, '')));
  v_auth_email text;
  v_auth_confirmed_at timestamptz;
  v_auth_is_anon boolean;
  v_auth_app_is_guest boolean;
  v_auth_user_is_guest boolean;
  v_reg_profile record;
  v_has_admin_users boolean := to_regclass('public.admin_users') is not null;
  v_has_orders_paid_at boolean := false;
  v_has_orders_client_request_id boolean := false;
  v_has_support_tickets_order_id boolean := false;
  v_has_email_jobs_business boolean := false;
  v_is_admin boolean := false;
  v_candidate_ids uuid[] := '{}'::uuid[];
  v_lock_ids uuid[];
  v_guest_id uuid;
  v_guest_rec record;
  v_has_balance_tx boolean;
  v_has_wallet_records boolean;
  v_has_mixed_orders boolean;
  v_guest_paid_count integer := 0;
  v_guest_order_ids uuid[];
  v_guest_order_id_texts text[];
  v_guest_min_paid_at timestamptz;
  v_guest_moved_orders integer := 0;
  v_row_count integer := 0;
  v_merged_guest_ids uuid[] := '{}'::uuid[];
  v_partially_cleared_guests jsonb := '[]'::jsonb;
  v_skipped_with_balance jsonb := '[]'::jsonb;
  v_skipped_mixed_email jsonb := '[]'::jsonb;
  v_skipped_unpaid_only jsonb := '[]'::jsonb;
  v_total_moved_orders integer := 0;
  v_moved_order_deliveries integer := 0;
  v_moved_order_payments integer := 0;
  v_moved_payment_sessions integer := 0;
  v_moved_refund_requests integer := 0;
  v_moved_agreement_acceptances integer := 0;
  v_moved_evidence_events integer := 0;
  v_moved_coupon_redemptions integer := 0;
  v_moved_api_otp_mailboxes integer := 0;
  v_moved_temp_phone_activations integer := 0;
  v_moved_support_tickets integer := 0;
  v_moved_site_notifications integer := 0;
  v_moved_email_delivery_jobs integer := 0;
  v_moved_system_error_events integer := 0;
  v_moved_bitrefill_quotes integer := 0;
  v_earliest_paid_at timestamptz;
  v_created_at_updated boolean := false;
  v_skip_reason text;
begin
  -- 1. Strict service_role authorization (legacy JWT + Supabase sb_secret_)
  if not v_is_service then
    raise exception 'GUEST_MERGE_REQUIRES_SERVICE_ROLE' using errcode = '42501';
  end if;

  -- Bridge sb_secret_ mode (session role = service_role without JWT claim) for any
  -- legacy trigger that still checks auth.role() = 'service_role'. Never elevates
  -- non-service callers because we already verified current_setting('role') above.
  if pg_catalog.current_setting('role', true) = 'service_role'
     and coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = '' then
    perform pg_catalog.set_config('request.jwt.claim.role', 'service_role', true);
  end if;

  -- 2. Input validation
  if p_registered_user_id is null
     or v_email = ''
     or length(v_email) > 254
     or v_email !~ '^[^[:space:]@%\\]+@[^[:space:]@%\\]+\.[^[:space:]@%\\]+$'
     or v_email like '%@guest.%' then
    raise exception 'GUEST_MERGE_INVALID_TARGET_INPUT' using errcode = '22023';
  end if;

  -- 3. OWASP anti-account-takeover verification against authoritative auth.users
  --    Safe text equality on JSONB flags prevents 22P02 cast crashes from tampered metadata.
  select lower(btrim(coalesce(u.email, ''))),
         u.email_confirmed_at,
         coalesce(u.is_anonymous, false),
         lower(btrim(coalesce(u.raw_app_meta_data->>'is_guest', ''))) = 'true',
         lower(btrim(coalesce(u.raw_user_meta_data->>'is_guest', ''))) = 'true'
    into v_auth_email,
         v_auth_confirmed_at,
         v_auth_is_anon,
         v_auth_app_is_guest,
         v_auth_user_is_guest
  from auth.users u
  where u.id = p_registered_user_id;

  if not found then
    raise exception 'GUEST_MERGE_TARGET_AUTH_USER_NOT_FOUND' using errcode = '22023';
  end if;

  if v_auth_confirmed_at is null then
    raise exception 'GUEST_MERGE_TARGET_EMAIL_UNVERIFIED' using errcode = '42501';
  end if;

  if v_auth_email <> v_email then
    raise exception 'GUEST_MERGE_TARGET_EMAIL_MISMATCH' using errcode = '42501';
  end if;

  if v_auth_is_anon or v_auth_app_is_guest or v_auth_user_is_guest or v_auth_email like '%@guest.%' then
    raise exception 'GUEST_MERGE_TARGET_IS_NOT_FORMAL_ACCOUNT' using errcode = '42501';
  end if;

  -- 4. Verify target profile eligibility (must be an active/non-disabled regular user)
  select p.id, p.email, p.role, p.account_status, p.merged_into_user_id, p.created_at
    into v_reg_profile
  from public.profiles p
  where p.id = p_registered_user_id;

  if not found then
    raise exception 'GUEST_MERGE_TARGET_PROFILE_NOT_FOUND' using errcode = '22023';
  end if;

  if coalesce(v_reg_profile.role, 'user') <> 'user' then
    raise exception 'GUEST_MERGE_TARGET_ADMIN_NOT_ALLOWED' using errcode = '42501';
  end if;

  if v_has_admin_users then
    execute 'select exists(select 1 from public.admin_users where user_id = $1)'
      into v_is_admin
      using p_registered_user_id;
    if v_is_admin then
      raise exception 'GUEST_MERGE_TARGET_ADMIN_NOT_ALLOWED' using errcode = '42501';
    end if;
  end if;

  if v_reg_profile.merged_into_user_id is not null
     or coalesce(v_reg_profile.account_status, 'active') in ('disabled', 'deleted') then
    raise exception 'GUEST_MERGE_TARGET_PROFILE_INACTIVE' using errcode = '42501';
  end if;

  -- 5. Serialize concurrent merges for the same normalized email (deadlock-free)
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('jianlian_guest_merge:' || v_email, 20261222)
  );

  -- Inspect optional schema columns once
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders' and column_name = 'paid_at'
  ) into v_has_orders_paid_at;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders' and column_name = 'client_request_id'
  ) into v_has_orders_client_request_id;

  -- 6. Discover unmerged pure-guest candidates associated with this exact verified email.
  --    Guest identity MUST be proven by auth.users.is_anonymous = true, synthetic @guest.*
  --    email, or immutable raw_app_meta_data->>'is_guest' = 'true'.
  --    NEVER trusts mutable raw_user_meta_data and NEVER touches formal or admin accounts.
  select coalesce(array_agg(cand.id order by cand.id asc), '{}'::uuid[])
    into v_candidate_ids
  from (
    select distinct p.id
    from public.profiles p
    left join auth.users au on au.id = p.id
    where p.id <> p_registered_user_id
      and p.merged_into_user_id is null
      and coalesce(p.role, 'user') = 'user'
      and (
        coalesce(au.is_anonymous, false) = true
        or lower(btrim(coalesce(p.email, ''))) like '%@guest.%'
        or lower(btrim(coalesce(au.email, ''))) like '%@guest.%'
        or lower(btrim(coalesce(au.raw_app_meta_data->>'is_guest', ''))) = 'true'
      )
      and (
        exists (
          select 1
          from public.orders o
          where o.user_id = p.id
            and lower(btrim(coalesce(o.customer_email, ''))) = v_email
        )
        or lower(btrim(coalesce(au.raw_app_meta_data->>'contact_email', ''))) = v_email
        or (
          coalesce(au.is_anonymous, false) = true
          and lower(btrim(coalesce(p.email, ''))) = v_email
        )
      )
  ) cand;

  if array_length(v_candidate_ids, 1) is null then
    return jsonb_build_object(
      'ok', true,
      'registered_user_id', p_registered_user_id,
      'verified_email', v_email,
      'merged_guests', 0,
      'merged_guest_ids', '[]'::jsonb,
      'partially_cleared_guests', '[]'::jsonb,
      'moved_orders', 0,
      'moved_related', jsonb_build_object(
        'order_deliveries', 0,
        'order_payments', 0,
        'payment_sessions', 0,
        'refund_requests', 0,
        'order_agreement_acceptances', 0,
        'order_evidence_events', 0,
        'coupon_redemptions', 0,
        'api_otp_mailboxes', 0,
        'temp_phone_activations', 0,
        'support_tickets', 0,
        'site_notifications', 0,
        'email_delivery_jobs', 0,
        'system_error_events', 0,
        'bitrefill_order_quotes', 0
      ),
      'earliest_created_at', v_reg_profile.created_at,
      'created_at_updated', false,
      'skipped_with_balance', '[]'::jsonb,
      'skipped_mixed_email', '[]'::jsonb,
      'skipped_unpaid_only', '[]'::jsonb
    );
  end if;

  -- 7. Lock target + all candidate profiles in strict ascending UUID order (deadlock-free)
  select array_agg(uid order by uid asc)
    into v_lock_ids
  from (
    select distinct uid
    from unnest(array_append(v_candidate_ids, p_registered_user_id)) as uid
  ) dedup;

  perform 1
  from public.profiles p
  where p.id = any(v_lock_ids)
  order by p.id asc
  for update;

  -- Re-read locked target profile state
  select p.id, p.email, p.role, p.account_status, p.merged_into_user_id, p.created_at
    into v_reg_profile
  from public.profiles p
  where p.id = p_registered_user_id;

  if v_reg_profile.merged_into_user_id is not null
     or coalesce(v_reg_profile.account_status, 'active') in ('disabled', 'deleted') then
    raise exception 'GUEST_MERGE_TARGET_PROFILE_INACTIVE' using errcode = '42501';
  end if;

  v_earliest_paid_at := v_reg_profile.created_at;

  if to_regclass('public.support_tickets') is not null then
    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'support_tickets' and column_name = 'order_id'
    ) into v_has_support_tickets_order_id;
  end if;

  if to_regclass('public.email_delivery_jobs') is not null then
    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'email_delivery_jobs' and column_name = 'business_type'
    ) and exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'email_delivery_jobs' and column_name = 'business_id'
    ) into v_has_email_jobs_business;
  end if;

  -- 8. Process each locked candidate guest with strict fail-closed gates
  foreach v_guest_id in array v_candidate_ids loop
    select p.id,
           p.email,
           p.role,
           coalesce(p.balance, 0) as balance,
           coalesce(p.promotion_balance, 0) as promotion_balance,
           p.account_status,
           p.merged_into_user_id,
           p.created_at
      into v_guest_rec
    from public.profiles p
    where p.id = v_guest_id;

    if not found or v_guest_rec.merged_into_user_id is not null then
      continue;
    end if;

    -- Re-verify candidate is strictly non-admin regular user
    if coalesce(v_guest_rec.role, 'user') <> 'user' then
      continue;
    end if;

    if v_has_admin_users then
      execute 'select exists(select 1 from public.admin_users where user_id = $1)'
        into v_is_admin
        using v_guest_id;
      if v_is_admin then
        continue;
      end if;
    end if;

    -- 8a. Fail-Closed Financial Gate: NEVER touch balances or merge accounts with any
    --     balance, ledger, recharge, commission, or non-order payment session trace.
    v_skip_reason := null;
    v_has_balance_tx := false;
    v_has_wallet_records := false;

    if v_guest_rec.balance <> 0 or v_guest_rec.promotion_balance <> 0 then
      v_skip_reason := 'nonzero_balance';
    end if;

    if v_skip_reason is null and to_regclass('public.balance_transactions') is not null then
      execute 'select exists(select 1 from public.balance_transactions where user_id = $1)'
        into v_has_balance_tx
        using v_guest_id;
      if v_has_balance_tx then
        v_skip_reason := 'has_balance_transactions';
      end if;
    end if;

    if v_skip_reason is null and to_regclass('public.account_recharges') is not null then
      execute 'select exists(select 1 from public.account_recharges where user_id = $1)'
        into v_has_wallet_records
        using v_guest_id;
      if v_has_wallet_records then
        v_skip_reason := 'has_account_recharges';
      end if;
    end if;

    if v_skip_reason is null and to_regclass('public.recharge_records') is not null then
      execute 'select exists(select 1 from public.recharge_records where user_id = $1)'
        into v_has_wallet_records
        using v_guest_id;
      if v_has_wallet_records then
        v_skip_reason := 'has_recharge_records';
      end if;
    end if;

    if v_skip_reason is null and to_regclass('public.bep20_overpayment_dispositions') is not null then
      execute 'select exists(select 1 from public.bep20_overpayment_dispositions where user_id = $1)'
        into v_has_wallet_records
        using v_guest_id;
      if v_has_wallet_records then
        v_skip_reason := 'has_bep20_overpayment_dispositions';
      end if;
    end if;

    if v_skip_reason is null and to_regclass('public.bep20_underpayment_dispositions') is not null then
      execute 'select exists(select 1 from public.bep20_underpayment_dispositions where user_id = $1)'
        into v_has_wallet_records
        using v_guest_id;
      if v_has_wallet_records then
        v_skip_reason := 'has_bep20_underpayment_dispositions';
      end if;
    end if;

    if v_skip_reason is null and to_regclass('public.balance_adjustment_requests') is not null then
      execute 'select exists(select 1 from public.balance_adjustment_requests where user_id = $1)'
        into v_has_wallet_records
        using v_guest_id;
      if v_has_wallet_records then
        v_skip_reason := 'has_balance_adjustment_requests';
      end if;
    end if;

    if v_skip_reason is null and to_regclass('public.eco_transfer_out') is not null then
      execute 'select exists(select 1 from public.eco_transfer_out where user_id = $1)'
        into v_has_wallet_records
        using v_guest_id;
      if v_has_wallet_records then
        v_skip_reason := 'has_eco_transfer_out';
      end if;
    end if;

    if v_skip_reason is null and to_regclass('public.referral_commissions') is not null then
      execute 'select exists(select 1 from public.referral_commissions where referrer_id = $1)'
        into v_has_wallet_records
        using v_guest_id;
      if v_has_wallet_records then
        v_skip_reason := 'has_referral_commissions';
      end if;
    end if;

    if v_skip_reason is null and to_regclass('public.payment_sessions') is not null then
      execute 'select exists(select 1 from public.payment_sessions where user_id = $1 and lower(coalesce(business_type, '''')) <> ''order'')'
        into v_has_wallet_records
        using v_guest_id;
      if v_has_wallet_records then
        v_skip_reason := 'has_non_order_payment_sessions';
      end if;
    end if;

    if v_skip_reason is not null then
      v_skipped_with_balance := v_skipped_with_balance || jsonb_build_array(
        jsonb_build_object(
          'guest_user_id', v_guest_id,
          'reason', v_skip_reason,
          'balance', v_guest_rec.balance,
          'promotion_balance', v_guest_rec.promotion_balance
        )
      );
      continue;
    end if;

    -- 8b. Fail-Closed Mixed-Email Gate: never merge a guest holding orders for another/empty email
    select exists (
      select 1
      from public.orders o
      where o.user_id = v_guest_id
        and lower(btrim(coalesce(o.customer_email, ''))) <> v_email
    ) into v_has_mixed_orders;

    if v_has_mixed_orders then
      v_skipped_mixed_email := v_skipped_mixed_email || jsonb_build_array(
        jsonb_build_object(
          'guest_user_id', v_guest_id,
          'reason', 'orders_with_other_or_empty_email'
        )
      );
      continue;
    end if;

    -- 8c. Paid-Order-Only Gate: ONLY guests with >= 1 genuine paid order matching v_email
    --     are eligible. Pure unpaid/expired/cancelled/0-order guests are skipped to prevent
    --     0-cost unpaid-burst DoS, order list pollution, and account-age backdating abuse.
    if v_has_orders_paid_at then
      execute $sql$
        select count(*)::integer
        from public.orders o
        where o.user_id = $1
          and lower(btrim(coalesce(o.customer_email, ''))) = $2
          and (
            lower(coalesce(o.payment_status, '')) in ('paid', 'partially_refunded', 'refunded')
            or o.paid_at is not null
          )
          and lower(coalesce(o.status, '')) in ('paid', 'processing', 'delivered', 'completed', 'refunded')
      $sql$
        into v_guest_paid_count
        using v_guest_id, v_email;
    else
      select count(*)::integer
        into v_guest_paid_count
      from public.orders o
      where o.user_id = v_guest_id
        and lower(btrim(coalesce(o.customer_email, ''))) = v_email
        and lower(coalesce(o.payment_status, '')) in ('paid', 'partially_refunded', 'refunded')
        and lower(coalesce(o.status, '')) in ('paid', 'processing', 'delivered', 'completed', 'refunded');
    end if;

    if v_guest_paid_count = 0 then
      v_skipped_unpaid_only := v_skipped_unpaid_only || jsonb_build_array(
        jsonb_build_object(
          'guest_user_id', v_guest_id,
          'reason', 'no_paid_orders'
        )
      );
      continue;
    end if;

    -- 8d. Lock and migrate ONLY genuine paid orders for this guest (ascending id order),
    --     clearing colliding `client_request_id` values safely to prevent 23505 on
    --     `orders_user_client_request_uidx`.
    if v_has_orders_paid_at and v_has_orders_client_request_id then
      execute $sql$
        with locked_orders as (
          select o.id,
                 coalesce(o.paid_at, o.created_at) as effective_paid_at,
                 o.client_request_id
          from public.orders o
          where o.user_id = $3
            and lower(btrim(coalesce(o.customer_email, ''))) = $4
            and (
              lower(coalesce(o.payment_status, '')) in ('paid', 'partially_refunded', 'refunded')
              or o.paid_at is not null
            )
            and lower(coalesce(o.status, '')) in ('paid', 'processing', 'delivered', 'completed', 'refunded')
          order by o.id asc
          for update
        ),
        ranked_orders as (
          select lo.id,
                 lo.effective_paid_at,
                 lo.client_request_id,
                 row_number() over (
                   partition by nullif(btrim(coalesce(lo.client_request_id, '')), '')
                   order by lo.id asc
                 ) as req_rn
          from locked_orders lo
        ),
        moved_orders as (
          update public.orders o
             set user_id = $1,
                 client_request_id = case
                   when ro.client_request_id is not null
                    and btrim(ro.client_request_id) <> ''
                    and (
                      ro.req_rn > 1
                      or exists (
                        select 1
                        from public.orders existing_o
                        where existing_o.user_id = $1
                          and existing_o.client_request_id = ro.client_request_id
                          and existing_o.id <> o.id
                      )
                    )
                   then null
                   else o.client_request_id
                 end,
                 updated_at = $2
            from ranked_orders ro
           where o.id = ro.id
          returning o.id, ro.effective_paid_at
        )
        select coalesce(array_agg(id order by id asc), '{}'::uuid[]),
               min(effective_paid_at),
               count(*)::integer
        from moved_orders
      $sql$
        into v_guest_order_ids, v_guest_min_paid_at, v_guest_moved_orders
        using p_registered_user_id, v_now, v_guest_id, v_email;
    elsif v_has_orders_paid_at then
      execute $sql$
        with locked_orders as (
          select o.id, coalesce(o.paid_at, o.created_at) as effective_paid_at
          from public.orders o
          where o.user_id = $3
            and lower(btrim(coalesce(o.customer_email, ''))) = $4
            and (
              lower(coalesce(o.payment_status, '')) in ('paid', 'partially_refunded', 'refunded')
              or o.paid_at is not null
            )
            and lower(coalesce(o.status, '')) in ('paid', 'processing', 'delivered', 'completed', 'refunded')
          order by o.id asc
          for update
        ),
        moved_orders as (
          update public.orders o
             set user_id = $1,
                 updated_at = $2
            from locked_orders lo
           where o.id = lo.id
          returning o.id, lo.effective_paid_at
        )
        select coalesce(array_agg(id order by id asc), '{}'::uuid[]),
               min(effective_paid_at),
               count(*)::integer
        from moved_orders
      $sql$
        into v_guest_order_ids, v_guest_min_paid_at, v_guest_moved_orders
        using p_registered_user_id, v_now, v_guest_id, v_email;
    elsif v_has_orders_client_request_id then
      execute $sql$
        with locked_orders as (
          select o.id,
                 o.created_at as effective_paid_at,
                 o.client_request_id
          from public.orders o
          where o.user_id = $3
            and lower(btrim(coalesce(o.customer_email, ''))) = $4
            and lower(coalesce(o.payment_status, '')) in ('paid', 'partially_refunded', 'refunded')
            and lower(coalesce(o.status, '')) in ('paid', 'processing', 'delivered', 'completed', 'refunded')
          order by o.id asc
          for update
        ),
        ranked_orders as (
          select lo.id,
                 lo.effective_paid_at,
                 lo.client_request_id,
                 row_number() over (
                   partition by nullif(btrim(coalesce(lo.client_request_id, '')), '')
                   order by lo.id asc
                 ) as req_rn
          from locked_orders lo
        ),
        moved_orders as (
          update public.orders o
             set user_id = $1,
                 client_request_id = case
                   when ro.client_request_id is not null
                    and btrim(ro.client_request_id) <> ''
                    and (
                      ro.req_rn > 1
                      or exists (
                        select 1
                        from public.orders existing_o
                        where existing_o.user_id = $1
                          and existing_o.client_request_id = ro.client_request_id
                          and existing_o.id <> o.id
                      )
                    )
                   then null
                   else o.client_request_id
                 end,
                 updated_at = $2
            from ranked_orders ro
           where o.id = ro.id
          returning o.id, ro.effective_paid_at
        )
        select coalesce(array_agg(id order by id asc), '{}'::uuid[]),
               min(effective_paid_at),
               count(*)::integer
        from moved_orders
      $sql$
        into v_guest_order_ids, v_guest_min_paid_at, v_guest_moved_orders
        using p_registered_user_id, v_now, v_guest_id, v_email;
    else
      with locked_orders as (
        select o.id, o.created_at as effective_paid_at
        from public.orders o
        where o.user_id = v_guest_id
          and lower(btrim(coalesce(o.customer_email, ''))) = v_email
          and lower(coalesce(o.payment_status, '')) in ('paid', 'partially_refunded', 'refunded')
          and lower(coalesce(o.status, '')) in ('paid', 'processing', 'delivered', 'completed', 'refunded')
        order by o.id asc
        for update
      ),
      moved_orders as (
        update public.orders o
           set user_id = p_registered_user_id,
               updated_at = v_now
          from locked_orders lo
         where o.id = lo.id
        returning o.id, lo.effective_paid_at
      )
      select coalesce(array_agg(id order by id asc), '{}'::uuid[]),
             min(effective_paid_at),
             count(*)::integer
        into v_guest_order_ids, v_guest_min_paid_at, v_guest_moved_orders
      from moved_orders;
    end if;

    if v_guest_moved_orders = 0 then
      continue;
    end if;

    v_total_moved_orders := v_total_moved_orders + v_guest_moved_orders;
    select coalesce(array_agg(oid::text), '{}'::text[])
      into v_guest_order_id_texts
    from unnest(v_guest_order_ids) as oid;

    -- 8e. Migrate ONLY order-scoped dependent rows bound strictly to `v_guest_order_ids`.
    --     NEVER migrates `public.risk_events` or `order_id IS NULL` guest-level rows.
    if to_regclass('public.order_deliveries') is not null then
      execute 'update public.order_deliveries set user_id = $1, updated_at = $2 where user_id = $3 and order_id = any($4)'
        using p_registered_user_id, v_now, v_guest_id, v_guest_order_ids;
      get diagnostics v_row_count = row_count;
      v_moved_order_deliveries := v_moved_order_deliveries + v_row_count;
    end if;

    if to_regclass('public.order_payments') is not null then
      execute 'update public.order_payments set user_id = $1, updated_at = $2 where user_id = $3 and order_id = any($4)'
        using p_registered_user_id, v_now, v_guest_id, v_guest_order_ids;
      get diagnostics v_row_count = row_count;
      v_moved_order_payments := v_moved_order_payments + v_row_count;
    end if;

    if to_regclass('public.payment_sessions') is not null then
      execute 'update public.payment_sessions set user_id = $1, updated_at = $2 where user_id = $3 and business_type = ''order'' and business_id = any($4)'
        using p_registered_user_id, v_now, v_guest_id, v_guest_order_ids;
      get diagnostics v_row_count = row_count;
      v_moved_payment_sessions := v_moved_payment_sessions + v_row_count;
    end if;

    if to_regclass('public.refund_requests') is not null then
      execute $sql$
        update public.refund_requests rr
           set user_id = $1,
               client_request_id = case
                 when rr.client_request_id is not null
                  and rr.client_request_id <> ''
                  and exists (
                    select 1
                    from public.refund_requests existing_rr
                    where existing_rr.user_id = $1
                      and existing_rr.client_request_id = rr.client_request_id
                      and existing_rr.id <> rr.id
                  )
                 then null
                 else rr.client_request_id
               end,
               updated_at = $2
         where rr.user_id = $3
           and rr.order_id = any($4)
      $sql$
        using p_registered_user_id, v_now, v_guest_id, v_guest_order_ids;
      get diagnostics v_row_count = row_count;
      v_moved_refund_requests := v_moved_refund_requests + v_row_count;
    end if;

    if to_regclass('public.order_agreement_acceptances') is not null then
      execute 'update public.order_agreement_acceptances set user_id = $1 where user_id = $2 and order_id = any($3)'
        using p_registered_user_id, v_guest_id, v_guest_order_ids;
      get diagnostics v_row_count = row_count;
      v_moved_agreement_acceptances := v_moved_agreement_acceptances + v_row_count;
    end if;

    if to_regclass('public.order_evidence_events') is not null then
      execute 'update public.order_evidence_events set user_id = $1 where user_id = $2 and order_id = any($3)'
        using p_registered_user_id, v_guest_id, v_guest_order_ids;
      get diagnostics v_row_count = row_count;
      v_moved_evidence_events := v_moved_evidence_events + v_row_count;
    end if;

    if to_regclass('public.coupon_redemptions') is not null then
      execute 'update public.coupon_redemptions set user_id = $1 where user_id = $2 and order_id = any($3)'
        using p_registered_user_id, v_guest_id, v_guest_order_ids;
      get diagnostics v_row_count = row_count;
      v_moved_coupon_redemptions := v_moved_coupon_redemptions + v_row_count;
    end if;

    if to_regclass('public.api_otp_mailboxes') is not null then
      execute 'update public.api_otp_mailboxes set user_id = $1, updated_at = $2 where user_id = $3 and order_id = any($4)'
        using p_registered_user_id, v_now, v_guest_id, v_guest_order_ids;
      get diagnostics v_row_count = row_count;
      v_moved_api_otp_mailboxes := v_moved_api_otp_mailboxes + v_row_count;
    end if;

    if to_regclass('public.temp_phone_activations') is not null then
      execute 'update public.temp_phone_activations set user_id = $1, updated_at = $2 where user_id = $3 and order_id = any($4)'
        using p_registered_user_id, v_now, v_guest_id, v_guest_order_ids;
      get diagnostics v_row_count = row_count;
      v_moved_temp_phone_activations := v_moved_temp_phone_activations + v_row_count;
    end if;

    -- bitrefill_pin_private.order_quotes has NOT NULL client_request_id (1..120) + UNIQUE(user_id, client_request_id)
    if to_regclass('bitrefill_pin_private.order_quotes') is not null then
      execute $sql$
        update bitrefill_pin_private.order_quotes oq
           set user_id = $1,
               client_request_id = case
                 when exists (
                   select 1
                   from bitrefill_pin_private.order_quotes existing_oq
                   where existing_oq.user_id = $1
                     and existing_oq.client_request_id = oq.client_request_id
                     and existing_oq.id <> oq.id
                 )
                 then left(oq.client_request_id, 95) || ':mg:' || left(oq.id::text, 8)
                 else oq.client_request_id
               end
         where oq.user_id = $2
           and oq.order_id = any($3)
      $sql$
        using p_registered_user_id, v_guest_id, v_guest_order_ids;
      get diagnostics v_row_count = row_count;
      v_moved_bitrefill_quotes := v_moved_bitrefill_quotes + v_row_count;
    end if;

    -- Strictly order-scoped auxiliary records ONLY (NEVER migrate order_id/related_id IS NULL)
    if v_has_support_tickets_order_id then
      execute 'update public.support_tickets set user_id = $1 where user_id = $2 and order_id = any($3)'
        using p_registered_user_id, v_guest_id, v_guest_order_ids;
      get diagnostics v_row_count = row_count;
      v_moved_support_tickets := v_moved_support_tickets + v_row_count;
    end if;

    if to_regclass('public.site_notifications') is not null then
      execute 'update public.site_notifications set user_id = $1 where user_id = $2 and related_id = any($3)'
        using p_registered_user_id, v_guest_id, v_guest_order_ids;
      get diagnostics v_row_count = row_count;
      v_moved_site_notifications := v_moved_site_notifications + v_row_count;
    end if;

    if v_has_email_jobs_business then
      execute 'update public.email_delivery_jobs set user_id = $1 where user_id = $2 and lower(coalesce(business_type, '''')) = ''order'' and business_id = any($3)'
        using p_registered_user_id, v_guest_id, v_guest_order_id_texts;
      get diagnostics v_row_count = row_count;
      v_moved_email_delivery_jobs := v_moved_email_delivery_jobs + v_row_count;
    end if;

    if to_regclass('public.system_error_events') is not null then
      execute 'update public.system_error_events set user_id = $1 where user_id = $2 and order_id = any($3)'
        using p_registered_user_id, v_guest_id, v_guest_order_ids;
      get diagnostics v_row_count = row_count;
      v_moved_system_error_events := v_moved_system_error_events + v_row_count;
    end if;

    -- 8f. Track earliest effective paid timestamp ONLY from moved paid orders
    --     (NEVER use guest.created_at or unpaid orders).
    if v_guest_min_paid_at is not null
       and (v_earliest_paid_at is null or v_guest_min_paid_at < v_earliest_paid_at) then
      v_earliest_paid_at := v_guest_min_paid_at;
    end if;

    -- 8g. Mark guest profile as merged & disabled ONLY when zero orders remain on the guest.
    if not exists (select 1 from public.orders o where o.user_id = v_guest_id) then
      update public.profiles
         set merged_into_user_id = p_registered_user_id,
             merged_at = v_now,
             account_status = 'disabled',
             status_reason = 'merged_into_registered_account',
             updated_at = v_now
       where id = v_guest_id
         and merged_into_user_id is null;

      v_merged_guest_ids := array_append(v_merged_guest_ids, v_guest_id);
    else
      v_partially_cleared_guests := v_partially_cleared_guests || jsonb_build_array(
        jsonb_build_object(
          'guest_user_id', v_guest_id,
          'moved_paid_orders', v_guest_moved_orders,
          'reason', 'unpaid_orders_retained_on_guest'
        )
      );
    end if;
  end loop;

  -- 9. Update formal registered account's created_at strictly to earliest paid order timestamp
  if v_total_moved_orders > 0
     and v_earliest_paid_at is not null
     and v_reg_profile.created_at is not null
     and v_earliest_paid_at < v_reg_profile.created_at then
    update public.profiles
       set created_at = v_earliest_paid_at,
           updated_at = v_now
     where id = p_registered_user_id
       and created_at > v_earliest_paid_at;
    get diagnostics v_row_count = row_count;
    v_created_at_updated := v_row_count > 0;
  end if;

  return jsonb_build_object(
    'ok', true,
    'registered_user_id', p_registered_user_id,
    'verified_email', v_email,
    'merged_guests', coalesce(array_length(v_merged_guest_ids, 1), 0),
    'merged_guest_ids', coalesce(to_jsonb(v_merged_guest_ids), '[]'::jsonb),
    'partially_cleared_guests', v_partially_cleared_guests,
    'moved_orders', v_total_moved_orders,
    'moved_related', jsonb_build_object(
      'order_deliveries', v_moved_order_deliveries,
      'order_payments', v_moved_order_payments,
      'payment_sessions', v_moved_payment_sessions,
      'refund_requests', v_moved_refund_requests,
      'order_agreement_acceptances', v_moved_agreement_acceptances,
      'order_evidence_events', v_moved_evidence_events,
      'coupon_redemptions', v_moved_coupon_redemptions,
      'api_otp_mailboxes', v_moved_api_otp_mailboxes,
      'temp_phone_activations', v_moved_temp_phone_activations,
      'support_tickets', v_moved_support_tickets,
      'site_notifications', v_moved_site_notifications,
      'email_delivery_jobs', v_moved_email_delivery_jobs,
      'system_error_events', v_moved_system_error_events,
      'bitrefill_order_quotes', v_moved_bitrefill_quotes
    ),
    'earliest_created_at', v_earliest_paid_at,
    'created_at_updated', v_created_at_updated,
    'skipped_with_balance', v_skipped_with_balance,
    'skipped_mixed_email', v_skipped_mixed_email,
    'skipped_unpaid_only', v_skipped_unpaid_only
  );
end;
$$;

comment on function public.merge_same_email_guests_into_registered(uuid, text) is
  'Atomically merges verified same-email zero-balance guest accounts that hold genuine paid orders into a verified formal registered account. Paid-order-only, anti-poisoning, service_role only.';

revoke all on function public.merge_same_email_guests_into_registered(uuid, text)
  from public, anon, authenticated;
grant execute on function public.merge_same_email_guests_into_registered(uuid, text)
  to service_role;

-- ----------------------------------------------------------------------------
-- 4. Fail-Closed Postcheck
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'merged_into_user_id'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'merged_at'
  ) then
    raise exception 'GUEST_MERGE_POSTCHECK_COLUMNS_MISSING';
  end if;

  if to_regprocedure('public.merge_same_email_guests_into_registered(uuid,text)') is null then
    raise exception 'GUEST_MERGE_POSTCHECK_RPC_MISSING';
  end if;
end;
$$;

commit;
