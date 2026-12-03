-- Phase C Final Security Hardening Migration
-- Fixes verified P0/P1/P2 database security findings from the 2026-12-03 full-repo security audit:
--   1. [P0] Revoke PUBLIC/anon/authenticated on record_business_compensation_task + add service_role guard.
--   2. [P1] Upgrade legacy profiles.role = 'admin' checks to admin_users-backed is_admin()/is_super_admin()
--           on admin_review_order_payment, app_check_database_structure, and remaining RLS policies.
--   3. [P1] Revoke PUBLIC/anon/authenticated on create_refund_request and get_order_refundable_amount.
--   4. [P2] Restrict get_site_setting_boolean to public/allowed keys or admins + REVOKE PUBLIC/anon on legacy admin RPCs.
-- Forward-only, transactional, idempotent, with lock_timeout & statement_timeout guards.
-- Does NOT touch 2026-07 BEP20 frozen functions.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- ============================================================================
-- 1. [P0] Lock down public.record_business_compensation_task to service_role only
-- ============================================================================
create or replace function public.record_business_compensation_task(
  p_business_type text,
  p_business_id text,
  p_business_no text,
  p_operation text,
  p_failure_stage text,
  p_retryable boolean,
  p_error_code text,
  p_error_summary text,
  p_request_id text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns public.business_compensation_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := coalesce(nullif(current_setting('role', true), ''), auth.role(), '');
  v_task public.business_compensation_tasks;
begin
  if v_role <> 'service_role' then
    raise exception 'COMPENSATION_TASK_REQUIRES_SERVICE_ROLE';
  end if;

  select * into v_task
  from public.business_compensation_tasks
  where business_type = p_business_type
    and business_id = p_business_id
    and operation = p_operation
    and failure_stage = p_failure_stage
    and status in ('pending','retrying','manual_review')
  order by created_at desc
  limit 1;

  if v_task.id is not null then
    return v_task;
  end if;

  insert into public.business_compensation_tasks (
    business_type,
    business_id,
    business_no,
    operation,
    failure_stage,
    retryable,
    error_code,
    error_summary,
    request_id,
    metadata
  )
  values (
    p_business_type,
    p_business_id,
    nullif(trim(coalesce(p_business_no, '')), ''),
    p_operation,
    p_failure_stage,
    coalesce(p_retryable, false),
    nullif(trim(coalesce(p_error_code, '')), ''),
    left(nullif(trim(coalesce(p_error_summary, '')), ''), 800),
    nullif(trim(coalesce(p_request_id, '')), ''),
    coalesce(p_metadata, '{}'::jsonb)
  )
  returning * into v_task;

  return v_task;
end;
$$;

revoke all on function public.record_business_compensation_task(text,text,text,text,text,boolean,text,text,text,jsonb)
  from public, anon, authenticated;
grant execute on function public.record_business_compensation_task(text,text,text,text,text,boolean,text,text,text,jsonb)
  to service_role;

-- ============================================================================
-- 2. [P1] Revoke disabled self-service create_refund_request and IDOR-prone
--    get_order_refundable_amount from PUBLIC, anon, authenticated
-- ============================================================================
do $$
declare
  v_sig regprocedure;
begin
  for v_sig in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('create_refund_request', 'get_order_refundable_amount')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_sig);
    execute format('grant execute on function %s to service_role', v_sig);
  end loop;
end;
$$;

-- ============================================================================
-- 3. [P1] Patch admin_review_order_payment & app_check_database_structure to
--    verify admin_users via public.is_admin() instead of legacy profiles.role
-- ============================================================================
do $patch_legacy_admin_rpcs$
declare
  v_oid oid;
  v_def text;
  v_patched text;
begin
  -- 3a. admin_review_order_payment(uuid, text, text)
  v_oid := to_regprocedure('public.admin_review_order_payment(uuid,text,text)');
  if v_oid is not null then
    select replace(pg_get_functiondef(v_oid), E'\r\n', E'\n') into v_def;
    if position('public.is_admin(' in v_def) = 0 then
      v_patched := regexp_replace(
        v_def,
        'select exists\s*\(\s*select 1\s+from public\.profiles\s+where id = v_admin_id\s+and role = ''admin''\s*\)\s+into\s+v_is_admin;',
        'v_is_admin := public.is_admin(v_admin_id);',
        'gi'
      );
      if v_patched <> v_def then
        execute v_patched;
      end if;
    end if;
    revoke all on function public.admin_review_order_payment(uuid, text, text) from public, anon;
    grant execute on function public.admin_review_order_payment(uuid, text, text) to authenticated, service_role;
  end if;

  -- 3b. app_check_database_structure()
  v_oid := to_regprocedure('public.app_check_database_structure()');
  if v_oid is not null then
    select replace(pg_get_functiondef(v_oid), E'\r\n', E'\n') into v_def;
    if position('public.is_admin(' in v_def) = 0 and position('profiles' in v_def) > 0 then
      v_patched := regexp_replace(
        v_def,
        'exists\s*\(\s*select 1\s+from public\.profiles\s+where id = auth\.uid\(\)\s+and role = ''admin''\s*\)',
        'public.is_admin(auth.uid())',
        'gi'
      );
      if v_patched <> v_def then
        execute v_patched;
      end if;
    end if;
    revoke all on function public.app_check_database_structure() from public, anon;
    grant execute on function public.app_check_database_structure() to authenticated, service_role;
  end if;
end;
$patch_legacy_admin_rpcs$;

-- ============================================================================
-- 4. [P1] Replace remaining legacy profiles.role = 'admin' RLS policies with
--    admin_users-backed public.is_admin(auth.uid())
-- ============================================================================
do $$
begin
  if to_regclass('public.recharge_records') is not null then
    drop policy if exists "Admins can read all recharge records" on public.recharge_records;
    create policy "Admins can read all recharge records"
      on public.recharge_records for select to authenticated
      using (public.is_admin(auth.uid()));

    drop policy if exists "Admins can update recharge records" on public.recharge_records;
    create policy "Admins can update recharge records"
      on public.recharge_records for update to authenticated
      using (public.is_admin(auth.uid()))
      with check (public.is_admin(auth.uid()));
  end if;

  if to_regclass('public.app_migration_history') is not null then
    drop policy if exists app_migration_history_admin_select on public.app_migration_history;
    create policy app_migration_history_admin_select
      on public.app_migration_history for select to authenticated
      using (public.is_admin(auth.uid()));

    drop policy if exists app_migration_history_admin_insert on public.app_migration_history;
    create policy app_migration_history_admin_insert
      on public.app_migration_history for insert to authenticated
      with check (public.is_super_admin(auth.uid()));

    drop policy if exists app_migration_history_admin_update on public.app_migration_history;
    create policy app_migration_history_admin_update
      on public.app_migration_history for update to authenticated
      using (public.is_super_admin(auth.uid()))
      with check (public.is_super_admin(auth.uid()));
  end if;

  if to_regclass('public.backup_runs') is not null then
    drop policy if exists backup_runs_admin_select on public.backup_runs;
    create policy backup_runs_admin_select
      on public.backup_runs for select to authenticated
      using (public.is_admin(auth.uid()));

    drop policy if exists backup_runs_admin_insert on public.backup_runs;
    create policy backup_runs_admin_insert
      on public.backup_runs for insert to authenticated
      with check (public.is_super_admin(auth.uid()));

    drop policy if exists backup_runs_admin_update on public.backup_runs;
    create policy backup_runs_admin_update
      on public.backup_runs for update to authenticated
      using (public.is_super_admin(auth.uid()))
      with check (public.is_super_admin(auth.uid()));
  end if;

  if to_regclass('public.data_consistency_runs') is not null then
    drop policy if exists "Admins can read consistency runs" on public.data_consistency_runs;
    create policy "Admins can read consistency runs"
      on public.data_consistency_runs for select to authenticated
      using (public.is_admin(auth.uid()));
  end if;

  if to_regclass('public.data_consistency_issues') is not null then
    drop policy if exists "Admins can read consistency issues" on public.data_consistency_issues;
    create policy "Admins can read consistency issues"
      on public.data_consistency_issues for select to authenticated
      using (public.is_admin(auth.uid()));
  end if;

  -- Storage bucket policies (gracefully skip only if hosted role lacks storage.objects ownership)
  begin
    if to_regclass('storage.objects') is not null then
      drop policy if exists "Users can read own payment proofs" on storage.objects;
      create policy "Users can read own payment proofs"
        on storage.objects for select to authenticated
        using (
          bucket_id = 'payment-proofs'
          and (
            (storage.foldername(name))[1] = auth.uid()::text
            or public.is_admin(auth.uid())
          )
        );

      drop policy if exists "Admins can manage payment proofs" on storage.objects;
      create policy "Admins can manage payment proofs"
        on storage.objects for all to authenticated
        using (bucket_id = 'payment-proofs' and public.is_admin(auth.uid()))
        with check (bucket_id = 'payment-proofs' and public.is_admin(auth.uid()));
    end if;
  exception when insufficient_privilege then
    raise notice 'Skipped storage.objects policy update due to hosted table ownership.';
  end;
end;
$$;

-- ============================================================================
-- 5. [P2] Restrict get_site_setting_boolean to public/whitelisted settings or admins
--    and REVOKE PUBLIC/anon on legacy admin helper RPCs
-- ============================================================================
create or replace function public.get_site_setting_boolean(
  p_setting_key text,
  p_default boolean
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select (setting_value ->> 'value')::boolean
      from public.site_settings
      where setting_key = p_setting_key
        and (
          is_public = true
          or setting_key = 'allow_user_cancel_pending_order'
          or coalesce(nullif(current_setting('role', true), ''), auth.role(), '') = 'service_role'
          or public.is_admin(auth.uid())
        )
      limit 1
    ),
    p_default
  )
$$;

revoke all on function public.get_site_setting_boolean(text, boolean) from public;
grant execute on function public.get_site_setting_boolean(text, boolean) to anon, authenticated, service_role;

do $$
declare
  v_sig regprocedure;
begin
  for v_sig in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'admin_disable_digital_inventory',
        'admin_import_digital_inventory',
        'admin_mark_delivery_failed',
        'admin_list_digital_inventory_items',
        'admin_list_digital_inventory_summary',
        'admin_user_controls_assert_admin',
        'current_admin_email',
        'generate_unique_referral_code'
      )
  loop
    execute format('revoke all on function %s from public, anon', v_sig);
    execute format('grant execute on function %s to authenticated, service_role', v_sig);
  end loop;
end;
$$;

commit;
