-- ============================================================================
-- Migration: 20261217180000_non_frozen_rpc_sb_secret_compat.sql
-- Purpose:
--   Batch A — Upgrade all non-frozen triggers & RPCs to 3-source service_role
--   detection compatible with Supabase sb_secret_ (SUPABASE_SECRET_KEY), where
--   PostgREST sets session role='service_role' with NO JWT claim so legacy
--   auth.role() / current_setting('request.jwt.claim.role', true) returns empty.
--
-- Safety & Scope Boundaries:
--   - Forward-only, transactional, lock_timeout=5s, statement_timeout=60s.
--   - ZERO historical data mutations; ZERO changes to orders/balances/payments.
--   - STRICTLY EXCLUDES all 2026-07 frozen BEP20 automatic settlement /
--     overpayment / underpayment functions (enforced by explicit hard guard).
--   - Preserves existing function signatures, SECURITY DEFINER, search_path,
--     volatility (STABLE/VOLATILE), historical hotfix bodies, and ACLs.
-- ============================================================================

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ----------------------------------------------------------------------------
-- 1. public.protect_profile_sensitive_fields()
--    Preserves signature, SECURITY DEFINER, search_path = public, and
--    revoke-all ACL. Adds 3-source service_role check and controlled local-GUC
--    passthrough exclusively for the auth.users -> profiles email sync trigger
--    (still blocking any non-email sensitive field mutation on that path).
-- ----------------------------------------------------------------------------
create or replace function public.protect_profile_sensitive_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_service boolean := (
    pg_catalog.current_setting('role', true) = 'service_role'
    or coalesce(auth.role(), '') = 'service_role'
    or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
  );
begin
  if v_is_service
     or public.is_super_admin(auth.uid()) then
    return new;
  end if;

  -- Controlled passthrough solely for AFTER UPDATE OF email ON auth.users trigger:
  -- only email / email_changed_at / updated_at may change on that path.
  if coalesce(pg_catalog.current_setting('app.sync_auth_email_trigger', true), '') = '1' then
    if (
      to_jsonb(new) - array[
        'email',
        'email_changed_at',
        'updated_at'
      ]::text[]
    ) is not distinct from (
      to_jsonb(old) - array[
        'email',
        'email_changed_at',
        'updated_at'
      ]::text[]
    ) then
      return new;
    end if;
    raise exception 'PROFILE_SENSITIVE_FIELD_UPDATE_DENIED';
  end if;

  -- Compare every deployed or future column except the five user-editable
  -- profile fields. This is NULL-safe and prevents a later broad grant from
  -- exposing financial, authorization, referral, risk or audit columns.
  if (
    to_jsonb(new) - array[
      'display_name',
      'phone',
      'recipient_name',
      'shipping_address',
      'avatar_url'
    ]::text[]
  ) is distinct from (
    to_jsonb(old) - array[
      'display_name',
      'phone',
      'recipient_name',
      'shipping_address',
      'avatar_url'
    ]::text[]
  ) then
    raise exception 'PROFILE_SENSITIVE_FIELD_UPDATE_DENIED';
  end if;

  return new;
end;
$$;

revoke all on function public.protect_profile_sensitive_fields()
  from public, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. public.protect_profile_referral_fields()
--    Preserves signature, SECURITY DEFINER, search_path = public, and ACL.
--    Upgrades request.jwt.claim.role-only check to 3-source service_role check.
-- ----------------------------------------------------------------------------
create or replace function public.protect_profile_referral_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_is_service boolean := (
    pg_catalog.current_setting('role', true) = 'service_role'
    or coalesce(auth.role(), '') = 'service_role'
    or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
  );
begin
  if not v_is_service and auth.uid() is not null and not public.is_admin(auth.uid()) then
    new.role := old.role;
    new.balance := old.balance;
    new.promotion_balance := old.promotion_balance;
    new.invite_code := old.invite_code;
    new.referred_by := old.referred_by;
    new.registration_ip := old.registration_ip;
    new.last_login_ip := old.last_login_ip;
  end if;

  return new;
end;
$fn$;

revoke all on function public.protect_profile_referral_fields()
  from public, anon, authenticated;
grant execute on function public.protect_profile_referral_fields()
  to service_role;

-- ----------------------------------------------------------------------------
-- 3. In-place deterministic 3-source sb_secret_ upgrade for all remaining
--    non-frozen RPCs (preserving exact signatures, historical patches,
--    SECURITY DEFINER, search_path, STABLE/VOLATILE, and ACLs).
-- ----------------------------------------------------------------------------
do $patch_non_frozen_sb_secret$
declare
  v_frozen_names constant text[] := array[
    'set_chain_payment_updated_at',
    'begin_bep20_payment_completion',
    'claim_bep20_chain_transaction',
    'finish_bep20_payment_completion',
    'decide_bep20_manual_review',
    'prepare_bep20_payment_completion',
    'sync_bep20_chain_order_payment',
    'credit_bep20_overpayment_to_wallet',
    'protect_bep20_overpayment_risk_settings',
    'configure_bep20_automatic_overpayment_limits',
    'enforce_bep20_txhash_business_uniqueness',
    'settle_bep20_automatic_overpayment',
    'settle_bep20_underpayment_to_wallet',
    'list_expirable_bep20_underpayments'
  ];

  v_target_public_names constant text[] := array[
    -- Core payment & recharge (including 5-arg and 4-arg overloads)
    'reserve_payment_session',
    'complete_payment_session',
    'complete_order_payment',
    'complete_account_recharge',
    'credit_account_recharge_balance',
    -- 7 suppliers & digital delivery / order cancellation
    'claim_supplier_fulfillment',
    'record_supplier_fulfillment_outcome',
    'reserve_local_inventory_for_supplier_order',
    'deliver_digital_order',
    'admin_deliver_order_item_manual',
    'internal_supplier_purchase_deliver_daju_attempt',
    'cancel_unpaid_order',
    -- TRC20 non-frozen 5 RPCs
    'reserve_account_recharge_usdt_fingerprint_v3',
    'release_orphan_account_recharge_usdt_fingerprint_v3',
    'claim_account_recharge_trc20_transfer',
    'complete_account_recharge_usdt_cny_v1',
    'claim_trc20_chain_transaction',
    -- 2026-08/09 non-frozen BEP20 recharge scan 4 RPCs
    'claim_account_recharge_bep20_transfer',
    'match_account_recharge_bep20_fingerprint_v2',
    'credit_auto_matched_account_recharge_bep20_v3',
    'match_and_credit_account_recharge_bep20_v3',
    -- Misc non-frozen RPCs
    'upsert_system_error_event',
    'publish_email_template_atomic',
    'manage_admin_user'
  ];

  v_target_bitrefill_names constant text[] := array[
    'entry_status',
    'authorize_quote',
    'read_order_binding',
    'reserve_budget',
    'transition_budget',
    'budget_totals'
  ];

  v_not_service_expr constant text :=
    $expr$not (pg_catalog.current_setting('role', true) = 'service_role' or coalesce(auth.role(), '') = 'service_role' or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role')$expr$;

  v_is_service_expr constant text :=
    $expr$(pg_catalog.current_setting('role', true) = 'service_role' or coalesce(auth.role(), '') = 'service_role' or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role')$expr$;

  v_rec record;
  v_def text;
  v_patched text;
begin
  -- Hard safety assertion: target whitelist must NEVER intersect frozen BEP20 list.
  if exists (
    select 1
    from unnest(v_target_public_names) as t(name)
    where t.name = any(v_frozen_names)
  ) then
    raise exception 'FROZEN_BEP20_GUARD_VIOLATION';
  end if;

  for v_rec in
    select p.oid, n.nspname, p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname = any(v_target_public_names))
       or (n.nspname = 'bitrefill_pin_private' and p.proname = any(v_target_bitrefill_names))
    order by n.nspname, p.proname, p.oid
  loop
    if v_rec.proname = any(v_frozen_names) then
      raise exception 'FROZEN_BEP20_GUARD_VIOLATION: %.%', v_rec.nspname, v_rec.proname;
    end if;

    select pg_get_functiondef(v_rec.oid) into v_def;

    -- Idempotency guard: already upgraded to full 3-source service_role check.
    if position($needle$current_setting('role', true)$needle$ in v_def) > 0
       and position($needle$request.jwt.claim.role$needle$ in v_def) > 0 then
      continue;
    end if;

    v_patched := v_def;

    -- Special case: upsert_system_error_event (also closes legacy NULL v_role bypass).
    if v_rec.nspname = 'public' and v_rec.proname = 'upsert_system_error_event' then
      v_patched := regexp_replace(
        v_patched,
        $re$v_role\s*:=\s*nullif\(auth\.role\(\),\s*''\);\s*if\s+v_role\s+is\s+null\s+then\s*v_role\s*:=\s*nullif\(current_setting\('request\.jwt\.claim\.role',\s*true\),\s*''\);\s*end\s+if;\s*if\s+v_role\s*(?:<>|!=)\s*'service_role'\s+then$re$,
        'if ' || v_not_service_expr || ' then',
        'gi'
      );
    end if;

    -- Special case: cancel_unpaid_order positive boolean check.
    if v_rec.nspname = 'public' and v_rec.proname = 'cancel_unpaid_order' then
      v_patched := regexp_replace(
        v_patched,
        $re$coalesce\(\s*auth\.role\(\)\s*,\s*''\s*\)\s*=\s*'service_role'$re$,
        v_is_service_expr,
        'gi'
      );
      v_patched := regexp_replace(
        v_patched,
        $re$coalesce\(\s*nullif\(\s*current_setting\(\s*'role'\s*,\s*true\s*\)\s*,\s*''\s*\)\s*,\s*auth\.role\(\)\s*,\s*''\s*\)\s*=\s*'service_role'$re$,
        v_is_service_expr,
        'gi'
      );
    end if;

    -- Upgrade legacy 2-source patch from 20261202234000 / 20261203095000 to full 3-source OR.
    v_patched := regexp_replace(
      v_patched,
      $re$coalesce\(\s*nullif\(\s*(?:pg_catalog\.)?current_setting\(\s*'role'\s*,\s*true\s*\)\s*,\s*''\s*\)\s*,\s*auth\.role\(\)\s*,\s*''\s*\)\s*(?:<>|!=)\s*'service_role'$re$,
      v_not_service_expr,
      'gi'
    );

    -- Upgrade coalesce(auth.role(), '') <> 'service_role' (with arbitrary whitespace).
    v_patched := regexp_replace(
      v_patched,
      $re$coalesce\(\s*auth\.role\(\)\s*,\s*''\s*\)\s*(?:<>|!=)\s*'service_role'$re$,
      v_not_service_expr,
      'gi'
    );

    -- Upgrade auth.role() is distinct from 'service_role'.
    v_patched := regexp_replace(
      v_patched,
      $re$auth\.role\(\)\s+is\s+distinct\s+from\s+'service_role'$re$,
      v_not_service_expr,
      'gi'
    );

    -- Upgrade bare auth.role() <> 'service_role' or != 'service_role'.
    v_patched := regexp_replace(
      v_patched,
      $re$auth\.role\(\)\s*(?:<>|!=)\s*'service_role'$re$,
      v_not_service_expr,
      'gi'
    );

    -- Upgrade legacy request.jwt.claim.role <> 'service_role' (e.g. unpatched deliver_digital_order).
    v_patched := regexp_replace(
      v_patched,
      $re$coalesce\(\s*(?:pg_catalog\.)?current_setting\(\s*'request\.jwt\.claim\.role'\s*,\s*true\s*\)\s*,\s*''\s*\)\s*(?:<>|!=)\s*'service_role'$re$,
      v_not_service_expr,
      'gi'
    );

    if v_patched <> v_def then
      execute v_patched;
    end if;

    -- Fail-closed postcheck: every existing target function MUST contain 3-source check.
    select pg_get_functiondef(v_rec.oid) into v_def;
    if position($needle$current_setting('role', true)$needle$ in v_def) = 0
       or position($needle$request.jwt.claim.role$needle$ in v_def) = 0 then
      raise exception 'SB_SECRET_3SOURCE_PATCH_INCOMPLETE: %.% (oid=%)', v_rec.nspname, v_rec.proname, v_rec.oid;
    end if;
  end loop;
end;
$patch_non_frozen_sb_secret$;

commit;
