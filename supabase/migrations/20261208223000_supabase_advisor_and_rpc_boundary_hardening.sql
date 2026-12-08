-- ============================================================================
-- 2026-12-08 Supabase Security Advisor & Direct-RPC Boundary Hardening
--
-- Scope (verified against production qvbovrvybirscaurwuov read-only ledger):
--   1. [P1-A] Enforce check_user_business_allowed(..., 'create_order') inside
--      public.create_order_with_item(...) so restricted/suspended/disabled/
--      blocked accounts cannot bypass Next.js /api/orders via direct PostgREST
--      RPC to reserve inventory or create orders.
--      Uses surgical in-place body patching to preserve all live supplier &
--      addon logic across both 10-arg and 11-arg signatures.
--   2. [P1-B] Enforce check_user_business_allowed(..., 'create_payment'),
--      enabled manual payment method ('manual_contact'), strict proof URL
--      format, and bounded reference/note lengths inside
--      public.submit_order_payment(...) to match /api/payments contract.
--   3. [P1/P2] Exact least-privilege ACL tightening:
--      - Revoke PUBLIC/anon/authenticated on trigger/internal/unused RPCs:
--        handle_new_user(), protect_profile_referral_fields(),
--        role_for_email(varchar), generate_refund_no(),
--        sync_referral_commission_for_recharge(uuid, numeric),
--        admin_import_digital_inventory(uuid, text[], text, text, timestamptz),
--        admin_review_order_payment(uuid, text, text),
--        current_user_role(uuid).
--      - Revoke PUBLIC/anon (retain authenticated + service_role) on:
--        get_site_setting_boolean(text, boolean).
--   4. [P2] Pin search_path = pg_catalog, public on all 19 mutable-search_path
--      SECURITY INVOKER trigger/helper functions.
--
-- Safety guarantees:
--   - Forward-only, transactional, idempotent, zero business row mutations.
--   - Does NOT add permissive policies to the 24 intentionally deny-all tables.
--   - Does NOT touch historical migrations or backfill migration history.
-- ============================================================================

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ============================================================================
-- 0. Fail-Closed Preflight
-- ============================================================================
do $preflight$
declare
  v_create_order_count integer;
begin
  if to_regprocedure('public.check_user_business_allowed(uuid,text)') is null then
    raise exception 'SEC_HARDEN_PREFLIGHT_MISSING_CHECK_USER_BUSINESS_ALLOWED';
  end if;

  if to_regprocedure('public.submit_order_payment(text,text,text,jsonb,text)') is null then
    raise exception 'SEC_HARDEN_PREFLIGHT_MISSING_SUBMIT_ORDER_PAYMENT';
  end if;

  select count(*)::integer
    into v_create_order_count
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'create_order_with_item';

  if v_create_order_count = 0 then
    raise exception 'SEC_HARDEN_PREFLIGHT_MISSING_CREATE_ORDER_WITH_ITEM';
  end if;
end
$preflight$;

-- ============================================================================
-- 1. Private Account/Risk Enforcement Helper (service_role + internal only)
-- ============================================================================
create or replace function public._assert_rpc_user_business_allowed(
  p_user_id uuid,
  p_action text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_check jsonb;
begin
  if p_user_id is null then
    raise exception using
      errcode = 'P0001',
      message = '请先登录';
  end if;

  v_check := public.check_user_business_allowed(p_user_id, coalesce(nullif(btrim(p_action), ''), 'generic'));

  if coalesce((v_check ->> 'allowed')::boolean, false) is distinct from true then
    raise exception using
      errcode = 'P0001',
      message = coalesce(
        nullif(btrim(v_check ->> 'message'), ''),
        '账户当前暂不能执行该操作，请联系客服。'
      );
  end if;
end;
$fn$;

revoke all on function public._assert_rpc_user_business_allowed(uuid, text) from public, anon, authenticated;
grant execute on function public._assert_rpc_user_business_allowed(uuid, text) to service_role;

-- ============================================================================
-- 2. [P1-A] Surgically Patch public.create_order_with_item(...) in-place
--    Works identically on current 10-arg prod signature AND 11-arg addon
--    signature (and _create_order_with_item_core if present).
-- ============================================================================
do $patch_create_order$
declare
  v_rec record;
  v_orig text;
  v_patched text;
  v_acl aclitem[];
  v_secdef boolean;
  v_after_acl aclitem[];
  v_after_secdef boolean;
  v_guard_stmt text := E'\n  perform public._assert_rpc_user_business_allowed(v_user_id, ''create_order'');';
  v_patched_count integer := 0;
begin
  for v_rec in
    select p.oid, p.oid::regprocedure as sig, p.proacl, p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('create_order_with_item', '_create_order_with_item_core')
    order by p.proname, p.oid
  loop
    select replace(pg_get_functiondef(v_rec.oid), E'\r\n', E'\n')
      into v_orig;

    v_acl := v_rec.proacl;
    v_secdef := v_rec.prosecdef;

    if not v_secdef then
      raise exception 'SEC_HARDEN_CREATE_ORDER_NOT_SECDEF: %', v_rec.sig;
    end if;

    -- Idempotent: skip if already hardened
    if position('_assert_rpc_user_business_allowed' in v_orig) > 0 then
      v_patched_count := v_patched_count + 1;
      continue;
    end if;

    -- Anchor right after the initial `if v_user_id is null then raise exception ...; end if;`
    if v_orig !~* 'if\s+v_user_id\s+is\s+null\s+then\s+raise\s+exception\s+''[^'']+'';\s+end\s+if;' then
      raise exception 'SEC_HARDEN_CREATE_ORDER_ANCHOR_MISSING: %', v_rec.sig;
    end if;

    v_patched := regexp_replace(
      v_orig,
      '(if\s+v_user_id\s+is\s+null\s+then\s+raise\s+exception\s+''[^'']+'';\s+end\s+if;)',
      '\1' || v_guard_stmt,
      'i'
    );

    if v_patched = v_orig or position('_assert_rpc_user_business_allowed' in v_patched) = 0 then
      raise exception 'SEC_HARDEN_CREATE_ORDER_PATCH_NOOP: %', v_rec.sig;
    end if;

    execute v_patched;

    select p.proacl, p.prosecdef
      into v_after_acl, v_after_secdef
    from pg_proc p
    where p.oid = v_rec.oid;

    if v_after_acl is distinct from v_acl or v_after_secdef is distinct from v_secdef then
      raise exception 'SEC_HARDEN_CREATE_ORDER_ACL_OR_SECDEF_DRIFT: %', v_rec.sig;
    end if;

    v_patched_count := v_patched_count + 1;
  end loop;

  if v_patched_count = 0 then
    raise exception 'SEC_HARDEN_CREATE_ORDER_NONE_PATCHED';
  end if;
end
$patch_create_order$;

-- ============================================================================
-- 3. [P1-B] Harden public.submit_order_payment(text, text, text, jsonb, text)
--    Matches /api/payments POST contract:
--      - check_user_business_allowed(v_user_id, 'create_payment')
--      - enabled manual payment method ('manual_contact')
--      - strict proof URLs (<= 3 strings, <= 1000 chars, single-slash relative
--        path or https:// URL, no whitespace/control chars)
--      - at least one proof URL or non-empty transaction reference
--      - bounded reference (<= 200) and note (<= 1000) lengths
-- ============================================================================
create or replace function public.submit_order_payment(
  p_order_no text,
  p_payment_method text,
  p_transaction_reference text default null,
  p_proof_urls jsonb default '[]'::jsonb,
  p_user_note text default null
)
returns public.order_payments
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_user_id uuid := auth.uid();
  v_order public.orders%rowtype;
  v_payment public.order_payments%rowtype;
  v_payment_method text := nullif(btrim(coalesce(p_payment_method, '')), '');
  v_tx_ref text := nullif(btrim(coalesce(p_transaction_reference, '')), '');
  v_user_note text := nullif(btrim(coalesce(p_user_note, '')), '');
  v_raw_proofs jsonb := coalesce(p_proof_urls, '[]'::jsonb);
  v_clean_proofs jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_url text;
  v_first_proof text := null;
begin
  if v_user_id is null then
    raise exception '请先登录';
  end if;

  perform public._assert_rpc_user_business_allowed(v_user_id, 'create_payment');

  if v_payment_method is null or v_payment_method not in ('manual_contact') then
    raise exception '当前支付方式暂不可用';
  end if;

  if v_tx_ref is not null and char_length(v_tx_ref) > 200 then
    raise exception '交易参考号过长';
  end if;

  if v_user_note is not null and char_length(v_user_note) > 1000 then
    raise exception '备注内容过长';
  end if;

  if jsonb_typeof(v_raw_proofs) <> 'array' then
    raise exception '支付凭证格式不正确';
  end if;

  if jsonb_array_length(v_raw_proofs) > 3 then
    raise exception '最多上传 3 个支付凭证';
  end if;

  for v_elem in select value from jsonb_array_elements(v_raw_proofs)
  loop
    if jsonb_typeof(v_elem) <> 'string' then
      raise exception '支付凭证链接格式不正确';
    end if;

    v_url := btrim(v_elem #>> '{}');
    if v_url = '' or char_length(v_url) > 1000 or v_url ~ '[[:space:][:cntrl:]]' then
      raise exception '支付凭证链接格式不正确';
    end if;

    if not (
      (left(v_url, 1) = '/' and left(v_url, 2) <> '//')
      or v_url ~* '^https://[^/?#[:space:]]+'
    ) then
      raise exception '支付凭证链接格式不正确';
    end if;

    v_clean_proofs := v_clean_proofs || jsonb_build_array(v_url);
    if v_first_proof is null then
      v_first_proof := v_url;
    end if;
  end loop;

  if jsonb_array_length(v_clean_proofs) = 0 and v_tx_ref is null then
    raise exception '请上传支付凭证或填写交易参考号';
  end if;

  select * into v_order
  from public.orders
  where order_no = p_order_no and user_id = v_user_id
  for update;

  if not found then
    raise exception '订单不存在或无权访问';
  end if;

  if v_order.status in ('cancelled', 'refunded', 'failed') then
    raise exception '当前订单状态不允许提交支付凭证';
  end if;

  if v_order.payment_status = 'paid' then
    raise exception '订单已支付';
  end if;

  if exists (
    select 1 from public.order_payments
    where order_id = v_order.id
      and status in ('submitted', 'under_review', 'paid')
  ) then
    raise exception '该订单已有待审核支付记录，请勿重复提交';
  end if;

  insert into public.order_payments (
    payment_no, order_id, user_id, payment_method, amount, currency, status,
    transaction_reference, proof_url, proof_urls, user_note, submitted_at
  ) values (
    public.generate_payment_no(), v_order.id, v_user_id, v_payment_method,
    v_order.total_amount, v_order.currency, 'submitted',
    v_tx_ref, v_first_proof, v_clean_proofs, v_user_note, now()
  ) returning * into v_payment;

  insert into public.order_status_logs (order_id, from_status, to_status, operator_id, operator_type, note)
  values (v_order.id, v_order.status, v_order.status, v_user_id, 'user', '用户提交支付凭证，等待人工审核');

  return v_payment;
end;
$fn$;

revoke all on function public.submit_order_payment(text, text, text, jsonb, text) from public, anon;
grant execute on function public.submit_order_payment(text, text, text, jsonb, text) to authenticated, service_role;

-- ============================================================================
-- 4. [P1/P2] Exact Least-Privilege ACL Revocations
-- ============================================================================
do $revoke_exact_acls$
declare
  v_service_only_sigs text[] := array[
    'public.handle_new_user()',
    'public.protect_profile_referral_fields()',
    'public.role_for_email(character varying)',
    'public.generate_refund_no()',
    'public.sync_referral_commission_for_recharge(uuid,numeric)',
    'public.admin_import_digital_inventory(uuid,text[],text,text,timestamp with time zone)',
    'public.admin_review_order_payment(uuid,text,text)',
    'public.current_user_role(uuid)'
  ];
  v_sig text;
  v_oid oid;
begin
  foreach v_sig in array v_service_only_sigs
  loop
    v_oid := to_regprocedure(v_sig);
    if v_oid is not null then
      execute format('revoke all on function %s from public, anon, authenticated', v_oid::regprocedure);
      execute format('grant execute on function %s to service_role', v_oid::regprocedure);
    end if;
  end loop;

  -- get_site_setting_boolean: only called after supabase.auth.getUser() in
  -- app/api/orders/[orderNo]/route.ts (guests use authenticated JWT).
  v_oid := to_regprocedure('public.get_site_setting_boolean(text,boolean)');
  if v_oid is not null then
    execute format('revoke all on function %s from public, anon', v_oid::regprocedure);
    execute format('grant execute on function %s to authenticated, service_role', v_oid::regprocedure);
  end if;
end
$revoke_exact_acls$;

-- ============================================================================
-- 5. [P2] Pin search_path = pg_catalog, public on all 19 SECURITY INVOKER
--    Trigger & Helper Functions (clears 0011_function_search_path_mutable)
-- ============================================================================
do $pin_search_paths$
declare
  v_target_names text[] := array[
    'generate_payment_no',
    'handle_updated_at',
    'make_referral_code',
    'risk_events_increment_occurrences',
    'set_announcements_updated_at',
    'set_balance_transactions_updated_at',
    'set_chain_payment_updated_at',
    'set_data_consistency_issue_updated_at',
    'set_email_updated_at',
    'set_media_assets_updated_at',
    'set_order_payments_updated_at',
    'set_payment_admin_updated_at',
    'set_payment_reconciliations_updated_at',
    'set_payment_sessions_updated_at',
    'set_privacy_updated_at',
    'set_refund_requests_updated_at',
    'set_site_settings_updated_at',
    'set_updated_at',
    'touch_risk_updated_at'
  ];
  v_name text;
  v_oid oid;
begin
  foreach v_name in array v_target_names
  loop
    v_oid := to_regprocedure(format('public.%I()', v_name));
    if v_oid is not null then
      execute format('alter function %s set search_path = pg_catalog, public', v_oid::regprocedure);
    end if;
  end loop;

  -- Also strip PUBLIC/anon on the 2 internal helper functions (callers are SECURITY DEFINER)
  foreach v_name in array array['generate_payment_no', 'make_referral_code']
  loop
    v_oid := to_regprocedure(format('public.%I()', v_name));
    if v_oid is not null then
      execute format('revoke all on function %s from public, anon, authenticated', v_oid::regprocedure);
      execute format('grant execute on function %s to service_role', v_oid::regprocedure);
    end if;
  end loop;
end
$pin_search_paths$;

-- ============================================================================
-- 6. Fail-Closed Postcheck Assertions
-- ============================================================================
do $postcheck$
declare
  v_rec record;
  v_oid oid;
  v_sig text;
  v_name text;
  v_def text;
  v_proconfig text[];
begin
  -- 6a. Every create_order_with_item overload must invoke _assert_rpc_user_business_allowed
  for v_rec in
    select p.oid, p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'create_order_with_item'
  loop
    select pg_get_functiondef(v_rec.oid) into v_def;
    if position('_assert_rpc_user_business_allowed' in v_def) = 0 then
      raise exception 'SEC_HARDEN_POSTCHECK_CREATE_ORDER_GUARD_MISSING: %', v_rec.sig;
    end if;
    if not has_function_privilege('authenticated', v_rec.oid, 'EXECUTE') then
      raise exception 'SEC_HARDEN_POSTCHECK_CREATE_ORDER_AUTH_LOST: %', v_rec.sig;
    end if;
    if has_function_privilege('anon', v_rec.oid, 'EXECUTE') then
      raise exception 'SEC_HARDEN_POSTCHECK_CREATE_ORDER_ANON_EXPOSED: %', v_rec.sig;
    end if;
  end loop;

  -- 6b. submit_order_payment hardened & ACL intact
  v_oid := to_regprocedure('public.submit_order_payment(text,text,text,jsonb,text)');
  select pg_get_functiondef(v_oid) into v_def;
  if position('_assert_rpc_user_business_allowed' in v_def) = 0
     or position('manual_contact' in v_def) = 0 then
    raise exception 'SEC_HARDEN_POSTCHECK_SUBMIT_PAYMENT_GUARD_MISSING';
  end if;
  if not has_function_privilege('authenticated', v_oid, 'EXECUTE')
     or has_function_privilege('anon', v_oid, 'EXECUTE') then
    raise exception 'SEC_HARDEN_POSTCHECK_SUBMIT_PAYMENT_ACL_INVALID';
  end if;

  -- 6c. service_role-only targets must deny anon & authenticated
  foreach v_sig in array array[
    'public._assert_rpc_user_business_allowed(uuid,text)',
    'public.handle_new_user()',
    'public.protect_profile_referral_fields()',
    'public.role_for_email(character varying)',
    'public.generate_refund_no()',
    'public.sync_referral_commission_for_recharge(uuid,numeric)',
    'public.admin_import_digital_inventory(uuid,text[],text,text,timestamp with time zone)',
    'public.admin_review_order_payment(uuid,text,text)',
    'public.current_user_role(uuid)',
    'public.generate_payment_no()',
    'public.make_referral_code()'
  ]
  loop
    v_oid := to_regprocedure(v_sig);
    if v_oid is not null then
      if has_function_privilege('anon', v_oid, 'EXECUTE')
         or has_function_privilege('authenticated', v_oid, 'EXECUTE') then
        raise exception 'SEC_HARDEN_POSTCHECK_ACL_NOT_REVOKED: %', v_sig;
      end if;
      if not has_function_privilege('service_role', v_oid, 'EXECUTE') then
        raise exception 'SEC_HARDEN_POSTCHECK_SERVICE_ROLE_MISSING: %', v_sig;
      end if;
    end if;
  end loop;

  -- 6d. get_site_setting_boolean must deny anon and retain authenticated
  v_oid := to_regprocedure('public.get_site_setting_boolean(text,boolean)');
  if v_oid is not null then
    if has_function_privilege('anon', v_oid, 'EXECUTE')
       or not has_function_privilege('authenticated', v_oid, 'EXECUTE') then
      raise exception 'SEC_HARDEN_POSTCHECK_SITE_SETTING_ACL_INVALID';
    end if;
  end if;

  -- 6e. Every existing function in the 19 search_path targets must now have search_path pinned
  foreach v_name in array array[
    'generate_payment_no',
    'handle_updated_at',
    'make_referral_code',
    'risk_events_increment_occurrences',
    'set_announcements_updated_at',
    'set_balance_transactions_updated_at',
    'set_chain_payment_updated_at',
    'set_data_consistency_issue_updated_at',
    'set_email_updated_at',
    'set_media_assets_updated_at',
    'set_order_payments_updated_at',
    'set_payment_admin_updated_at',
    'set_payment_reconciliations_updated_at',
    'set_payment_sessions_updated_at',
    'set_privacy_updated_at',
    'set_refund_requests_updated_at',
    'set_site_settings_updated_at',
    'set_updated_at',
    'touch_risk_updated_at'
  ]
  loop
    v_oid := to_regprocedure(format('public.%I()', v_name));
    if v_oid is not null then
      select p.proconfig into v_proconfig from pg_proc p where p.oid = v_oid;
      if v_proconfig is null or not ('search_path=pg_catalog, public' = any(v_proconfig)) then
        raise exception 'SEC_HARDEN_POSTCHECK_SEARCH_PATH_UNPINNED: public.%()', v_name;
      end if;
    end if;
  end loop;
end
$postcheck$;

commit;
