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
--    In-place minimal patch preserving whichever deployed baseline is present:
--      - 20260715 sensitive-column denylist (currently running in production), OR
--      - 20260727 allowlist variant (ensuring 'updated_at' is not blocked).
--    Upgrades service_role detection to 3-source sb_secret_ compatibility and
--    permits controlled GUC jianlian.internal_email_sync = 'on' strictly when
--    ONLY email / email_changed_at / updated_at change.
--    Preserves signature, SECURITY DEFINER, search_path, and existing ACLs.
-- ----------------------------------------------------------------------------
do $patch_protect_profile_sensitive_fields$
declare
  v_sig regprocedure := to_regprocedure('public.protect_profile_sensitive_fields()');
  v_def text;
  v_patched text;
  v_orig_acl aclitem[];
  v_orig_secdef boolean;
  v_orig_config text[];
  v_is_service_expr constant text :=
    $expr$(pg_catalog.current_setting('role', true) = 'service_role' or coalesce(auth.role(), '') = 'service_role' or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role')$expr$;
  v_guc_guard constant text := E'\n  if coalesce(pg_catalog.current_setting(''jianlian.internal_email_sync'', true), '''') = ''on'' then\n    if (to_jsonb(new) - array[''email'', ''email_changed_at'', ''updated_at'']::text[])\n       is not distinct from\n       (to_jsonb(old) - array[''email'', ''email_changed_at'', ''updated_at'']::text[]) then\n      return new;\n    end if;\n    raise exception ''PROFILE_SENSITIVE_FIELD_UPDATE_DENIED'';\n  end if;\n';
begin
  if v_sig is null then
    raise notice 'public.protect_profile_sensitive_fields() not found; skipping in-place patch';
    return;
  end if;

  select replace(pg_catalog.pg_get_functiondef(p.oid), E'\r\n', E'\n'),
         p.proacl,
         p.prosecdef,
         p.proconfig
    into v_def, v_orig_acl, v_orig_secdef, v_orig_config
  from pg_catalog.pg_proc p
  where p.oid = v_sig;

  v_patched := v_def;

  -- Step A: Upgrade service_role gate to 3-source OR (handles 20260715, 20260727, and 2-source forms).
  if position($needle$current_setting('role', true)$needle$ in v_patched) = 0
     or position($needle$request.jwt.claim.role$needle$ in v_patched) = 0 then
    v_patched := regexp_replace(
      v_patched,
      $re$coalesce\(\s*nullif\(\s*(?:pg_catalog\.)?current_setting\(\s*'role'\s*,\s*true\s*\)\s*,\s*''\s*\)\s*,\s*auth\.role\(\)\s*,\s*''\s*\)\s*=\s*'service_role'$re$,
      v_is_service_expr,
      'gi'
    );
    v_patched := regexp_replace(
      v_patched,
      $re$coalesce\(\s*auth\.role\(\)\s*,\s*''\s*\)\s*=\s*'service_role'$re$,
      v_is_service_expr,
      'gi'
    );
    v_patched := regexp_replace(
      v_patched,
      $re$auth\.role\(\)\s*=\s*'service_role'$re$,
      v_is_service_expr,
      'gi'
    );
  end if;

  -- Step B: Inject controlled jianlian.internal_email_sync = 'on' passthrough after service_role/super_admin early return.
  if position('jianlian.internal_email_sync' in v_patched) = 0 then
    if position('app.sync_auth_email_trigger' in v_patched) > 0 then
      v_patched := replace(
        v_patched,
        $old$coalesce(pg_catalog.current_setting('app.sync_auth_email_trigger', true), '') = '1'$old$,
        $new$coalesce(pg_catalog.current_setting('jianlian.internal_email_sync', true), '') = 'on'$new$
      );
    else
      v_patched := regexp_replace(
        v_patched,
        $re$(if\s+.*?service_role.*?return\s+new;\s*end\s+if;)$re$,
        '\1' || v_guc_guard,
        'i'
      );
    end if;
  end if;

  -- Step C: If allowlist variant (20260727) is deployed, ensure 'updated_at' is allowed alongside profile fields.
  if position('to_jsonb(new)' in lower(v_patched)) > 0
     and position('''avatar_url''' in v_patched) > 0
     and regexp_replace(v_patched, $re$'email'\s*,\s*'email_changed_at'\s*,\s*'updated_at'$re$, '', 'gi') !~* '''updated_at''' then
    v_patched := regexp_replace(
      v_patched,
      $re$'avatar_url'(\s*\])(?:::text\[\])?$re$,
      '''avatar_url'', ''updated_at''\1::text[]',
      'gi'
    );
  end if;

  if v_patched <> v_def then
    execute v_patched;
  end if;

  -- Fail-closed postcheck: verify 3-source check, GUC guard, allowlist updated_at safety, and untouched ACL/security.
  select replace(pg_catalog.pg_get_functiondef(p.oid), E'\r\n', E'\n')
    into v_def
  from pg_catalog.pg_proc p
  where p.oid = v_sig;

  if position($needle$current_setting('role', true)$needle$ in v_def) = 0
     or position($needle$request.jwt.claim.role$needle$ in v_def) = 0
     or position('jianlian.internal_email_sync' in v_def) = 0 then
    raise exception 'PROTECT_PROFILE_SENSITIVE_FIELDS_PATCH_INCOMPLETE';
  end if;

  if position('to_jsonb(new)' in lower(v_def)) > 0
     and position('''avatar_url''' in v_def) > 0
     and regexp_replace(v_def, $re$'email'\s*,\s*'email_changed_at'\s*,\s*'updated_at'$re$, '', 'gi') !~* '''updated_at''' then
    raise exception 'PROTECT_PROFILE_ALLOWLIST_UPDATED_AT_MISSING';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_proc p
    where p.oid = v_sig
      and p.prosecdef = v_orig_secdef
      and p.proconfig is not distinct from v_orig_config
      and p.proacl is not distinct from v_orig_acl
  ) then
    raise exception 'PROTECT_PROFILE_SENSITIVE_FIELDS_ACL_DRIFT';
  end if;
end;
$patch_protect_profile_sensitive_fields$;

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
    'manage_admin_user',
    'get_admin_user_management_compatibility'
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

  v_resolved_role_expr constant text :=
    $expr$case when (pg_catalog.current_setting('role', true) = 'service_role' or coalesce(auth.role(), '') = 'service_role' or coalesce(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role') then 'service_role' else coalesce(nullif(pg_catalog.current_setting('role', true), ''), auth.role(), pg_catalog.current_setting('request.jwt.claim.role', true), '') end$expr$;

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

    select replace(pg_get_functiondef(v_rec.oid), E'\r\n', E'\n') into v_def;

    -- Idempotency guard: already upgraded to full 3-source service_role check.
    if position($needle$current_setting('role', true)$needle$ in v_def) > 0
       and position($needle$request.jwt.claim.role$needle$ in v_def) > 0 then
      continue;
    end if;

    -- Pure pass-through wrapper exemption (e.g. legacy 4-arg complete_account_recharge
    -- forwarding directly to the 5-arg overload with no role gate of its own).
    if not (v_rec.nspname = 'public' and v_rec.proname = 'get_admin_user_management_compatibility')
       and position('auth.role' in lower(v_def)) = 0
       and position('request.jwt.claim.role' in lower(v_def)) = 0
       and position($needle$current_setting('role'$needle$ in lower(v_def)) = 0 then
      raise notice 'Skipping pure pass-through wrapper without role gate: %.% (oid=%)', v_rec.nspname, v_rec.proname, v_rec.oid;
      continue;
    end if;

    v_patched := v_def;

    -- Special case: get_admin_user_management_compatibility (allow 3-source service_role OR super_admin).
    if v_rec.nspname = 'public' and v_rec.proname = 'get_admin_user_management_compatibility' then
      v_patched := regexp_replace(
        v_patched,
        $re$if\s+not\s+public\.is_super_admin\(\s*auth\.uid\(\)\s*\)\s+then$re$,
        'if ' || v_not_service_expr || ' and not public.is_super_admin(auth.uid()) then',
        'gi'
      );
    end if;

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
        $re$coalesce\(\s*nullif\(\s*(?:pg_catalog\.)?current_setting\(\s*'role'\s*,\s*true\s*\)\s*,\s*''\s*\)\s*,\s*auth\.role\(\)\s*,\s*''\s*\)\s*=\s*'service_role'$re$,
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

    -- Upgrade legacy request.jwt.claim.role <> 'service_role'.
    v_patched := regexp_replace(
      v_patched,
      $re$coalesce\(\s*(?:pg_catalog\.)?current_setting\(\s*'request\.jwt\.claim\.role'\s*,\s*true\s*\)\s*,\s*''\s*\)\s*(?:<>|!=)\s*'service_role'$re$,
      v_not_service_expr,
      'gi'
    );

    -- Upgrade local-variable role assignments used in deliver_digital_order / admin_deliver_order_item_manual
    -- across all three historical shapes:
    --   1) 20260709 / 20260720: v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
    --   2) 20260722 / 20260811: v_jwt_role text := coalesce(auth.role(), '');
    --   3) 20261203095000:      v_jwt_role text := coalesce(nullif(current_setting('role', true), ''), auth.role(), '');
    v_patched := regexp_replace(
      v_patched,
      $re$(:=\s*)coalesce\(\s*nullif\(\s*(?:pg_catalog\.)?current_setting\(\s*'role'\s*,\s*true\s*\)\s*,\s*''\s*\)\s*,\s*auth\.role\(\)\s*,\s*''\s*\)(\s*;)$re$,
      '\1' || v_resolved_role_expr || '\2',
      'gi'
    );
    v_patched := regexp_replace(
      v_patched,
      $re$(:=\s*)coalesce\(\s*(?:pg_catalog\.)?current_setting\(\s*'request\.jwt\.claim\.role'\s*,\s*true\s*\)\s*,\s*''\s*\)(\s*;)$re$,
      '\1' || v_resolved_role_expr || '\2',
      'gi'
    );
    v_patched := regexp_replace(
      v_patched,
      $re$(:=\s*)coalesce\(\s*auth\.role\(\)\s*,\s*''\s*\)(\s*;)$re$,
      '\1' || v_resolved_role_expr || '\2',
      'gi'
    );

    if v_patched <> v_def then
      execute v_patched;
    end if;

    -- Fail-closed postcheck: every existing target function with a role gate MUST contain 3-source check.
    select replace(pg_get_functiondef(v_rec.oid), E'\r\n', E'\n') into v_def;
    if position($needle$current_setting('role', true)$needle$ in v_def) = 0
       or position($needle$request.jwt.claim.role$needle$ in v_def) = 0 then
      raise exception 'SB_SECRET_3SOURCE_PATCH_INCOMPLETE: %.% (oid=%)', v_rec.nspname, v_rec.proname, v_rec.oid;
    end if;
  end loop;
end;
$patch_non_frozen_sb_secret$;

commit;
