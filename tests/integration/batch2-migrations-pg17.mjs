// Isolated local PostgreSQL 17 integration, idempotency, sb_secret_, & concurrency test for:
//   1. supabase/migrations/20261217180000_non_frozen_rpc_sb_secret_compat.sql
//   2. supabase/migrations/20261217181000_batch2_eco_refund_multi_qty_egress_auth_otps.sql
// Never reads .env, auth sessions, or any remote Supabase database.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import cp from "node:child_process";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { createServer } from "node:net";

const root = process.cwd();
const pgBinCandidates = [
  process.env.JIANLIAN_TEST_PG_BIN,
  "D:/Jianlian/tools/postgresql-17.11/pgsql/bin",
  "D:/Jianlian/_bitrefill_v13_local_pg/portable/pgsql/bin",
].filter(Boolean);

const exeName = (name) => name + (process.platform === "win32" ? ".exe" : "");
const pgBin = pgBinCandidates.find((dir) => fs.existsSync(path.join(dir, exeName("postgres"))));
assert.ok(pgBin, `Portable PG17 binary not found in candidates: ${pgBinCandidates.join(", ")}`);

const migAPath = path.join(root, "supabase/migrations/20261217180000_non_frozen_rpc_sb_secret_compat.sql");
const migBPath = path.join(root, "supabase/migrations/20261217181000_batch2_eco_refund_multi_qty_egress_auth_otps.sql");
const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP)$/i.test(k)),
);

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const tmpRoot = path.join(os.tmpdir(), `jianlian-batch2-pg17-${runId}`);
const dataDir = path.join(tmpRoot, "data").replaceAll("\\", "/");
const logFile = path.join(tmpRoot, "postgres.log").replaceAll("\\", "/");

let port = 0;
let started = false;
const passed = [];

const q = (v) => "'" + String(v).replaceAll("'", "''") + "'";
const exe = (name) => path.join(pgBin, exeName(name));

function runTool(name, args, { input = undefined, allowFail = false } = {}) {
  const res = cp.spawnSync(exe(name), args, {
    env: cleanEnv,
    input,
    encoding: "utf8",
    windowsHide: true,
    timeout: 60_000,
    maxBuffer: 16 * 1024 ** 2,
  });
  if (res.status !== 0 && !allowFail) {
    throw new Error(`${name} failed (status=${res.status}): ${res.stderr || res.stdout}`);
  }
  return res;
}

function psqlRaw(sqlText, { allowFail = false } = {}) {
  assert.ok(started, "PG17 instance must be started");
  return runTool(
    "psql",
    ["-X", "-qAt", "-w", "-h", "127.0.0.1", "-p", String(port), "-U", "batch2_owner", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    { input: sqlText, allowFail },
  );
}

function psqlAsync(sqlText) {
  return new Promise((resolve) => {
    const child = cp.spawn(
      exe("psql"),
      ["-X", "-qAt", "-w", "-h", "127.0.0.1", "-p", String(port), "-U", "batch2_owner", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
      { env: cleanEnv, windowsHide: true },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d) => (stderr += d.toString("utf8")));
    child.on("close", (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(sqlText);
  });
}

function psqlAs(sqlText, { role = "service_role", sbSecretMode = true, uid = null, allowFail = false } = {}) {
  const lines = ["begin;", "set local statement_timeout = '15s';", `set local role ${role};`];
  if (!sbSecretMode) {
    lines.push(`set local "request.jwt.claim.role" = ${q(role)};`);
  }
  if (uid) {
    lines.push(`set local "request.jwt.claim.sub" = ${q(uid)};`);
  }
  lines.push(sqlText);
  lines.push("commit;");
  return psqlRaw(lines.join("\n"), { allowFail });
}

function check(name, cond) {
  assert.ok(cond, `FAILED: ${name}`);
  passed.push(name);
  console.log(`PASS: ${name}`);
}

try {
  fs.mkdirSync(tmpRoot, { recursive: true });
  const srv = createServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  port = srv.address().port;
  await new Promise((r) => srv.close(r));

  runTool("initdb", ["-D", dataDir, "-U", "batch2_owner", "-A", "trust", "--encoding=UTF8", "--no-locale"]);
  runTool("pg_ctl", ["-D", dataDir, "-l", logFile, "-o", `-p ${port} -h 127.0.0.1 -k ""`, "-w", "start"]);
  started = true;

  // Bootstrap minimal Supabase-compatible schema including auth.*, bitrefill_pin_private.*,
  // representative non-frozen legacy RPCs, AND a mock frozen 2026-07 BEP20 function to prove zero mutation.
  psqlRaw(`
    do $$
    begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
    end $$;

    create extension if not exists pgcrypto;
    create schema if not exists auth;
    create schema if not exists bitrefill_pin_private;
    grant usage on schema auth, public, bitrefill_pin_private to anon, authenticated, service_role;

    create table auth.users (
      id uuid primary key,
      email text,
      email_confirmed_at timestamptz,
      banned_until timestamptz,
      raw_app_meta_data jsonb default '{}'::jsonb,
      raw_user_meta_data jsonb default '{}'::jsonb,
      created_at timestamptz default now()
    );
    create table auth.sessions (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null,
      created_at timestamptz default now()
    );
    create table auth.refresh_tokens (
      id bigserial primary key,
      user_id text not null,
      revoked boolean default false,
      updated_at timestamptz default now()
    );

    create or replace function auth.role() returns text language sql stable as $$
      select nullif(current_setting('request.jwt.claim.role', true), '');
    $$;
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;

    create table public.profiles (
      id uuid primary key,
      email text,
      role text not null default 'user',
      display_name text,
      phone text,
      recipient_name text,
      shipping_address text,
      avatar_url text,
      balance numeric(18, 6) not null default 0,
      promotion_balance numeric(18, 6) not null default 0,
      invite_code text,
      referred_by uuid,
      registration_ip text,
      last_login_ip text,
      account_status text not null default 'active',
      risk_status text not null default 'normal',
      status_reason text,
      risk_reason text,
      last_login_at timestamptz,
      email_changed_at timestamptz,
      deleted_at timestamptz,
      anonymized_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create or replace function public.profiles_touch_updated_at() returns trigger language plpgsql as $$
    begin
      new.updated_at := now();
      return new;
    end;
    $$;
    create trigger a_profiles_touch_updated_at
      before update on public.profiles
      for each row execute function public.profiles_touch_updated_at();

    create table public.admin_users (
      user_id uuid primary key,
      admin_level text not null default 'admin',
      status text not null default 'active'
    );

    create or replace function public.is_admin(p_uid uuid) returns boolean language sql stable as $$
      select exists (
        select 1 from public.admin_users where user_id = p_uid and status = 'active' and admin_level in ('admin', 'super_admin')
      );
    $$;
    create or replace function public.is_super_admin(p_uid uuid) returns boolean language sql stable as $$
      select exists (
        select 1 from public.admin_users where user_id = p_uid and status = 'active' and admin_level = 'super_admin'
      );
    $$;

    create table public.orders (
      id uuid primary key default gen_random_uuid(),
      order_no text unique not null,
      user_id uuid,
      customer_email text,
      total_amount numeric(18, 6) not null default 0,
      addon_amount numeric(18, 6) not null default 0,
      refunded_amount numeric(18, 6) not null default 0,
      currency text not null default 'CNY',
      status text not null default 'paid',
      payment_status text not null default 'paid',
      payment_method text,
      delivery_type text,
      fulfillment_status text not null default 'pending',
      refund_status text not null default 'none',
      admin_note text,
      paid_at timestamptz,
      processed_at timestamptz,
      completed_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create table public.order_items (
      id uuid primary key default gen_random_uuid(),
      order_id uuid not null references public.orders(id),
      product_id uuid,
      product_name text,
      quantity integer not null default 1,
      line_total numeric(18, 6) not null default 0,
      delivery_type text not null default 'automatic',
      delivery_status text not null default 'pending',
      delivered_quantity integer not null default 0,
      delivery_failure_reason text,
      delivery_completed_at timestamptz,
      delivery_status_updated_at timestamptz,
      created_at timestamptz not null default now()
    );

    create table public.digital_inventory (
      id uuid primary key default gen_random_uuid(),
      order_id uuid,
      status text not null default 'available',
      reserved_at timestamptz,
      delivered_at timestamptz,
      updated_at timestamptz not null default now()
    );

    create table public.order_deliveries (
      id uuid primary key default gen_random_uuid(),
      order_id uuid not null,
      order_item_id uuid,
      inventory_id uuid,
      delivery_type text not null,
      delivery_status text not null,
      failure_reason text,
      created_at timestamptz not null default now()
    );

    create or replace function public.normalize_order_item_delivery_type(p_type text) returns text language sql immutable as $$
      select lower(coalesce(p_type, 'automatic'));
    $$;
    create or replace function public.log_order_item_delivery_status(uuid, uuid, text, text, text, text) returns void language plpgsql as $$
    begin null; end;
    $$;

    create table public.refund_requests (
      id uuid primary key default gen_random_uuid(),
      refund_no text unique not null,
      order_id uuid not null,
      user_id uuid,
      request_type text not null default 'refund',
      reason_code text,
      reason_detail text,
      requested_amount numeric(18, 6) not null,
      approved_amount numeric(18, 6),
      currency text not null default 'CNY',
      status text not null,
      refund_method text,
      provider_status text,
      review_note text,
      user_visible_note text,
      reviewed_by uuid,
      reviewed_at timestamptz,
      completed_at timestamptz,
      client_request_id text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create table public.refund_status_logs (
      id uuid primary key default gen_random_uuid(),
      refund_id uuid,
      order_id uuid,
      from_status text,
      to_status text,
      operator_id uuid,
      operator_type text,
      note text,
      created_at timestamptz not null default now()
    );

    create table public.balance_transactions (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null,
      transaction_no text unique not null,
      business_type text not null,
      business_id text not null,
      direction text not null,
      amount numeric(18, 6) not null,
      balance_before numeric(18, 6) not null,
      balance_after numeric(18, 6) not null,
      currency text not null default 'CNY',
      status text not null default 'completed',
      remark text,
      metadata jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create unique index balance_transactions_business_unique
      on public.balance_transactions(business_type, business_id)
      where status = 'completed';

    create table public.referrals (
      id uuid primary key default gen_random_uuid(),
      referrer_id uuid,
      referred_user_id uuid,
      created_at timestamptz not null default now()
    );

    create table public.referral_commissions (
      id uuid primary key default gen_random_uuid(),
      referrer_id uuid not null,
      order_id uuid,
      commission_amount numeric(18, 6) not null default 0,
      status text not null default 'available',
      available_at timestamptz,
      withdrawn_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create table public.eco_transfer_out (
      id uuid primary key default gen_random_uuid(),
      transfer_id text unique not null,
      user_id uuid not null,
      normalized_email text not null,
      email_sha256 text not null,
      target_site text not null,
      fund_source text not null,
      amount_cents bigint not null,
      amount_cny numeric(12, 2) not null,
      status text not null,
      frozen_at_unix bigint not null,
      expires_at_unix bigint not null,
      source_freeze_proof text not null,
      debit_transaction_no text not null,
      metadata jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now()
    );

    create table public.account_recharges (
      id uuid primary key default gen_random_uuid(),
      recharge_no text unique not null,
      user_id uuid,
      user_email text,
      channel_code text,
      channel_name text,
      amount numeric(18, 6) default 0,
      requested_amount numeric(18, 6) default 0,
      credited_amount numeric(18, 6),
      status text not null default 'paid',
      review_mode text,
      exception_type text,
      error_summary text,
      paid_at timestamptz,
      created_at timestamptz not null default now()
    );

    create table public.order_payments (
      id uuid primary key default gen_random_uuid(),
      status text,
      exception_type text
    );
    create table public.payment_channels (
      code text primary key,
      display_name text,
      enabled boolean default true,
      configured boolean default true,
      provider text,
      network text,
      merchant_id text,
      api_url text
    );
    create table public.payment_sessions (
      id uuid primary key default gen_random_uuid(),
      channel_code text,
      status text,
      reconcile_status text not null default 'unchecked'
        constraint payment_sessions_reconcile_status_check
        check (reconcile_status in ('unchecked','matched','provider_paid_local_unpaid','local_paid_provider_unpaid','amount_mismatch','query_failed')),
      payable_amount numeric(18, 6) default 0,
      created_at timestamptz not null default now()
    );
    create table public.payment_callback_logs (
      id uuid primary key default gen_random_uuid(),
      channel text,
      business_id text,
      process_result text,
      received_at timestamptz not null default now()
    );
    create table public.payment_reconciliations (
      id uuid primary key default gen_random_uuid(),
      payment_session_id uuid,
      business_id text,
      result text,
      checked_at timestamptz,
      created_at timestamptz not null default now()
    );
    create table public.page_visit_events (
      id bigserial primary key,
      visit_date timestamptz not null default now(),
      visitor_key text,
      page_path text
    );
    create table public.products (
      id uuid primary key default gen_random_uuid(),
      name text not null,
      slug text not null,
      price numeric(18, 2) default 0,
      stock integer default 0,
      status text default 'active',
      has_skus boolean default false,
      delivery_type text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create table public.product_skus (
      id uuid primary key default gen_random_uuid(),
      product_id uuid not null,
      stock integer default 0,
      status text default 'active'
    );
    create table public.system_error_events (
      id uuid primary key default gen_random_uuid(),
      fingerprint text
    );

    -- Pre-install legacy non-frozen RPC stubs to verify Batch A in-place patching
    create or replace function public.reserve_payment_session(p_session_no text) returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
    begin
      if auth.role() is distinct from 'service_role' then raise exception 'SERVICE_ROLE_REQUIRED'; end if;
      return jsonb_build_object('ok', true);
    end;
    $$;
    revoke all on function public.reserve_payment_session(text) from public, anon, authenticated;
    grant execute on function public.reserve_payment_session(text) to service_role;

    create or replace function public.claim_supplier_fulfillment(p_id uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
    begin
      if coalesce(auth.role(), '') <> 'service_role' then raise exception 'SERVICE_ROLE_REQUIRED'; end if;
      return jsonb_build_object('ok', true);
    end;
    $$;
    revoke all on function public.claim_supplier_fulfillment(uuid) from public, anon, authenticated;
    grant execute on function public.claim_supplier_fulfillment(uuid) to service_role;

    create or replace function public.cancel_unpaid_order(p_order_id uuid, p_reason text default 'user_cancelled') returns jsonb language plpgsql security definer set search_path = public as $$
    declare
      v_is_service_role boolean := coalesce(auth.role(), '') = 'service_role';
    begin
      if not v_is_service_role then raise exception 'ORDER_CANCEL_FORBIDDEN'; end if;
      return jsonb_build_object('ok', true);
    end;
    $$;
    revoke all on function public.cancel_unpaid_order(uuid, text) from public, anon;
    grant execute on function public.cancel_unpaid_order(uuid, text) to authenticated, service_role;

    create or replace function public.claim_trc20_chain_transaction(p_id uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
    begin
      if auth.role() <> 'service_role' then raise exception 'SERVICE_ROLE_REQUIRED'; end if;
      return jsonb_build_object('ok', true);
    end;
    $$;
    revoke all on function public.claim_trc20_chain_transaction(uuid) from public, anon, authenticated;
    grant execute on function public.claim_trc20_chain_transaction(uuid) to service_role;

    create or replace function public.claim_account_recharge_bep20_transfer(p_id uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
    begin
      if auth.role() <> 'service_role' then raise exception 'SERVICE_ROLE_REQUIRED'; end if;
      return jsonb_build_object('ok', true);
    end;
    $$;
    revoke all on function public.claim_account_recharge_bep20_transfer(uuid) from public, anon, authenticated;
    grant execute on function public.claim_account_recharge_bep20_transfer(uuid) to service_role;

    create or replace function public.upsert_system_error_event(p_event jsonb) returns public.system_error_events language plpgsql security definer set search_path = public as $$
    declare
      v_event public.system_error_events;
      v_role text;
    begin
      v_role := nullif(auth.role(), '');
      if v_role is null then
        v_role := nullif(current_setting('request.jwt.claim.role', true), '');
      end if;
      if v_role <> 'service_role' then
        raise exception 'SYSTEM_ERROR_EVENT_SERVICE_ROLE_REQUIRED';
      end if;
      v_event.fingerprint := coalesce(p_event->>'fingerprint', '');
      return v_event;
    end;
    $$;
    revoke all on function public.upsert_system_error_event(jsonb) from public, anon, authenticated;
    grant execute on function public.upsert_system_error_event(jsonb) to service_role;

    create or replace function bitrefill_pin_private.entry_status(p_user uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
    begin
      if coalesce(auth.role(),'') <> 'service_role' then raise exception 'SERVICE_ROLE_REQUIRED'; end if;
      return jsonb_build_object('ok', true);
    end;
    $$;
    revoke all on function bitrefill_pin_private.entry_status(uuid) from public, anon, authenticated;
    grant execute on function bitrefill_pin_private.entry_status(uuid) to service_role;

    -- Real historical shape 1 (20260709 / 20260720): local v_jwt_role from request.jwt.claim.role
    create or replace function public.deliver_digital_order(
      p_order_id uuid,
      p_trigger_source text default 'system'
    ) returns jsonb language plpgsql security definer set search_path = public as $$
    declare
      v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
    begin
      if v_jwt_role <> 'service_role' and not public.is_admin(auth.uid()) then
        raise exception 'delivery requires service role or administrator';
      end if;
      return jsonb_build_object('ok', true, 'shape', '20260709');
    end;
    $$;
    revoke all on function public.deliver_digital_order(uuid, text) from public, anon, authenticated;
    grant execute on function public.deliver_digital_order(uuid, text) to service_role;

    create or replace function public.admin_deliver_order_item_manual(
      p_order_id uuid,
      p_order_item_id uuid,
      p_delivery_content text,
      p_delivery_note text default null
    ) returns jsonb language plpgsql security definer set search_path = public as $$
    declare
      v_jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
    begin
      if v_jwt_role <> 'service_role' then
        raise exception 'manual delivery requires service role';
      end if;
      return jsonb_build_object('ok', true, 'shape', '20260720');
    end;
    $$;
    revoke all on function public.admin_deliver_order_item_manual(uuid, uuid, text, text) from public, anon, authenticated;
    grant execute on function public.admin_deliver_order_item_manual(uuid, uuid, text, text) to service_role;

    -- Legacy 4-arg pure pass-through complete_account_recharge wrapper (20260926130000) + 5-arg body
    create or replace function public.complete_account_recharge(
      p_recharge_id uuid,
      p_provider_transaction_id text,
      p_paid_amount numeric,
      p_currency text,
      p_paid_at timestamptz
    ) returns jsonb language plpgsql security definer set search_path = public as $$
    begin
      if auth.role() <> 'service_role' then
        raise exception 'RECHARGE_SERVICE_ROLE_REQUIRED';
      end if;
      return jsonb_build_object('ok', true, 'arity', 5);
    end;
    $$;
    revoke all on function public.complete_account_recharge(uuid, text, numeric, text, timestamptz) from public, anon, authenticated;
    grant execute on function public.complete_account_recharge(uuid, text, numeric, text, timestamptz) to service_role;

    create or replace function public.complete_account_recharge(
      p_recharge_id uuid,
      p_provider_transaction_id text,
      p_paid_amount numeric,
      p_currency text default 'CNY'
    ) returns jsonb language plpgsql security definer set search_path = public as $$
    begin
      return public.complete_account_recharge(
        p_recharge_id, p_provider_transaction_id, p_paid_amount, p_currency, statement_timestamp()
      );
    end;
    $$;
    revoke all on function public.complete_account_recharge(uuid, text, numeric, text) from public, anon, authenticated;
    grant execute on function public.complete_account_recharge(uuid, text, numeric, text) to service_role;

    -- Non-frozen get_admin_user_management_compatibility (20260811100000)
    create or replace function public.get_admin_user_management_compatibility()
    returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public as $$
    begin
      if not public.is_super_admin(auth.uid()) then
        raise exception 'SUPER_ADMIN_REQUIRED';
      end if;
      return jsonb_build_object('schemaReady', true);
    end;
    $$;
    revoke all on function public.get_admin_user_management_compatibility() from public, anon, authenticated, service_role;
    grant execute on function public.get_admin_user_management_compatibility() to authenticated, service_role;

    -- Frozen 2026-07 BEP20 sentinel function: MUST remain 100% UNCHANGED after migrations!
    create or replace function public.settle_bep20_automatic_overpayment(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
    begin
      if auth.role() <> 'service_role' then raise exception 'FROZEN_SENTINEL'; end if;
      return jsonb_build_object('frozen', true);
    end;
    $$;

    -- Install REAL 20260715 denylist baseline for protect_profile_sensitive_fields() (production baseline)
    create or replace function public.protect_profile_sensitive_fields()
    returns trigger language plpgsql security definer set search_path = public as $$
    begin
      if auth.role() = 'service_role' or public.is_super_admin(auth.uid()) then
        return new;
      end if;
      if new.id is distinct from old.id
        or new.email is distinct from old.email
        or new.role is distinct from old.role
        or new.balance is distinct from old.balance
        or new.promotion_balance is distinct from old.promotion_balance
        or new.invite_code is distinct from old.invite_code
        or new.referred_by is distinct from old.referred_by
        or new.account_status is distinct from old.account_status
        or new.risk_status is distinct from old.risk_status
        or new.status_reason is distinct from old.status_reason
        or new.risk_reason is distinct from old.risk_reason
        or new.last_login_at is distinct from old.last_login_at
      then
        raise exception 'PROFILE_SENSITIVE_FIELD_UPDATE_REQUIRES_SUPER_ADMIN';
      end if;
      return new;
    end;
    $$;
    revoke all on function public.protect_profile_sensitive_fields() from public, anon, authenticated, service_role;

    create or replace function public.protect_profile_referral_fields() returns trigger language plpgsql as $$ begin return new; end; $$;
    create trigger profiles_protect_sensitive_fields before update on public.profiles for each row execute function public.protect_profile_sensitive_fields();
    create trigger profiles_protect_referral_fields before update on public.profiles for each row execute function public.protect_profile_referral_fields();
    grant all on all tables in schema public to service_role;
  `);

  const frozenDefBefore = psqlRaw(`select pg_get_functiondef('public.settle_bep20_automatic_overpayment(uuid)'::regprocedure);`).stdout;

  // 1. Run BOTH migrations TWICE for strict idempotency on 20260709/20260720 + 20260715 denylist baseline
  const sqlA = fs.readFileSync(migAPath, "utf8");
  const sqlB = fs.readFileSync(migBPath, "utf8");
  psqlRaw(sqlA);
  psqlRaw(sqlB);
  psqlRaw(sqlA);
  psqlRaw(sqlB);
  check("1. Double idempotent migration execution (20260709/20260720 + 20260715 denylist + Batch B x2)", true);

  // 1b. Also verify real historical shapes 2 (20260722) & 3 (20261203095000) for deliver_digital_order / admin_deliver_order_item_manual
  //     AND 20260727 allowlist baseline for protect_profile_sensitive_fields() (both double-idempotent!)
  psqlRaw(`
    create or replace function public.deliver_digital_order(p_order_id uuid, p_trigger_source text default 'system')
    returns jsonb language plpgsql security definer set search_path = public as $$
    declare
      v_jwt_role text := coalesce(auth.role(), '');
    begin
      if v_jwt_role <> 'service_role' and not public.is_admin(auth.uid()) then
        raise exception 'delivery requires service role or administrator';
      end if;
      return jsonb_build_object('ok', true, 'shape', '20260722');
    end;
    $$;
    create or replace function public.admin_deliver_order_item_manual(p_order_id uuid, p_order_item_id uuid, p_delivery_content text, p_delivery_note text default null)
    returns jsonb language plpgsql security definer set search_path = public as $$
    declare
      v_jwt_role text := coalesce(auth.role(), '');
    begin
      if v_jwt_role <> 'service_role' then
        raise exception 'manual delivery requires service role';
      end if;
      return jsonb_build_object('ok', true, 'shape', '20260722');
    end;
    $$;
  `);
  psqlRaw(sqlA);
  psqlRaw(sqlA);
  const s2Deliv = psqlAs(`select public.deliver_digital_order(gen_random_uuid(), 'system')->>'shape';`, { sbSecretMode: true }).stdout.trim();
  const s2Man = psqlAs(`select public.admin_deliver_order_item_manual(gen_random_uuid(), gen_random_uuid(), 'k')->>'shape';`, { sbSecretMode: true }).stdout.trim();
  check("1b. Shape 2 (20260722 auth.role()) patches idempotently & works under sb_secret_", s2Deliv === "20260722" && s2Man === "20260722");

  psqlRaw(`
    create or replace function public.deliver_digital_order(p_order_id uuid, p_trigger_source text default 'system')
    returns jsonb language plpgsql security definer set search_path = public as $$
    declare
      v_jwt_role text := coalesce(nullif(current_setting('role', true), ''), auth.role(), '');
    begin
      if v_jwt_role <> 'service_role' and not public.is_admin(auth.uid()) then
        raise exception 'delivery requires service role or administrator';
      end if;
      return jsonb_build_object('ok', true, 'shape', '20261203095000');
    end;
    $$;
    create or replace function public.admin_deliver_order_item_manual(p_order_id uuid, p_order_item_id uuid, p_delivery_content text, p_delivery_note text default null)
    returns jsonb language plpgsql security definer set search_path = public as $$
    declare
      v_jwt_role text := coalesce(nullif(current_setting('role', true), ''), auth.role(), '');
    begin
      if v_jwt_role <> 'service_role' then
        raise exception 'manual delivery requires service role';
      end if;
      return jsonb_build_object('ok', true, 'shape', '20261203095000');
    end;
    $$;
  `);
  psqlRaw(sqlA);
  psqlRaw(sqlA);
  const s3Deliv = psqlAs(`select public.deliver_digital_order(gen_random_uuid(), 'system')->>'shape';`, { sbSecretMode: true }).stdout.trim();
  const s3Man = psqlAs(`select public.admin_deliver_order_item_manual(gen_random_uuid(), gen_random_uuid(), 'k')->>'shape';`, { sbSecretMode: true }).stdout.trim();
  const s3AuthFail = psqlAs(`select public.admin_deliver_order_item_manual(gen_random_uuid(), gen_random_uuid(), 'k');`, { role: "authenticated", uid: randomUUID(), sbSecretMode: false, allowFail: true });
  check("1c. Shape 3 (20261203095000 2-source) patches to 3-source idempotently & blocks authenticated", s3Deliv === "20261203095000" && s3Man === "20261203095000" && s3AuthFail.status !== 0);

  // 1d. Verify 20260715 denylist baseline was preserved (NOT overwritten with 20260727 allowlist)
  const p0715Def = psqlRaw(`select pg_get_functiondef('public.protect_profile_sensitive_fields()'::regprocedure);`).stdout;
  check(
    "1d. 20260715 denylist baseline preserved in-place with 3-source + jianlian.internal_email_sync",
    p0715Def.includes("PROFILE_SENSITIVE_FIELD_UPDATE_REQUIRES_SUPER_ADMIN") &&
      p0715Def.includes("jianlian.internal_email_sync") &&
      !p0715Def.includes("display_name"),
  );

  // 1e. Also test 20260727 allowlist baseline upgrade: adds 'updated_at' so user profile update + updated_at trigger succeeds!
  const uAllowlist = randomUUID();
  psqlRaw(`
    insert into auth.users(id, email, email_confirmed_at) values (${q(uAllowlist)}, 'allow@example.com', now());
    insert into public.profiles(id, email, display_name, balance) values (${q(uAllowlist)}, 'allow@example.com', 'old', 50);
    create or replace function public.protect_profile_sensitive_fields()
    returns trigger language plpgsql security definer set search_path = public as $$
    begin
      if coalesce(auth.role(), '') = 'service_role'
         or public.is_super_admin(auth.uid()) then
        return new;
      end if;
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
    revoke all on function public.protect_profile_sensitive_fields() from public, anon, authenticated, service_role;
  `);
  psqlRaw(sqlA);
  psqlRaw(sqlA);
  psqlRaw(`grant select, update on public.profiles to authenticated;`);
  const allowUserOk = psqlAs(
    `update public.profiles set display_name = 'new-name' where id = ${q(uAllowlist)};`,
    { role: "authenticated", uid: uAllowlist, sbSecretMode: false, allowFail: true },
  );
  const allowUserBlock = psqlAs(
    `update public.profiles set account_status = 'suspended' where id = ${q(uAllowlist)};`,
    { role: "authenticated", uid: uAllowlist, sbSecretMode: false, allowFail: true },
  );
  psqlRaw(`revoke select, update on public.profiles from authenticated;`);
  check(
    `1e. 20260727 allowlist baseline upgraded with updated_at: user profile save + updated_at trigger succeeds, sensitive update blocked`,
    allowUserOk.status === 0 && allowUserBlock.status !== 0 && allowUserBlock.stderr.includes("PROFILE_SENSITIVE_FIELD_UPDATE_DENIED"),
  );

  // Restore 20260715 denylist baseline & re-apply Batch A for remaining checks
  psqlRaw(`
    create or replace function public.protect_profile_sensitive_fields()
    returns trigger language plpgsql security definer set search_path = public as $$
    begin
      if auth.role() = 'service_role' or public.is_super_admin(auth.uid()) then
        return new;
      end if;
      if new.id is distinct from old.id
        or new.email is distinct from old.email
        or new.role is distinct from old.role
        or new.balance is distinct from old.balance
        or new.promotion_balance is distinct from old.promotion_balance
        or new.invite_code is distinct from old.invite_code
        or new.referred_by is distinct from old.referred_by
        or new.account_status is distinct from old.account_status
        or new.risk_status is distinct from old.risk_status
        or new.status_reason is distinct from old.status_reason
        or new.risk_reason is distinct from old.risk_reason
        or new.last_login_at is distinct from old.last_login_at
      then
        raise exception 'PROFILE_SENSITIVE_FIELD_UPDATE_REQUIRES_SUPER_ADMIN';
      end if;
      return new;
    end;
    $$;
    revoke all on function public.protect_profile_sensitive_fields() from public, anon, authenticated, service_role;
  `);
  psqlRaw(sqlA);

  // Verify normal user profile save + updated_at trigger also succeeds on 20260715 denylist baseline
  psqlRaw(`grant select, update on public.profiles to authenticated;`);
  const denyUserOk = psqlAs(
    `update public.profiles set display_name = 'denylist-name' where id = ${q(uAllowlist)};`,
    { role: "authenticated", uid: uAllowlist, sbSecretMode: false, allowFail: true },
  );
  psqlRaw(`revoke select, update on public.profiles from authenticated;`);
  check("1f. 20260715 denylist baseline allows ordinary user profile save + updated_at trigger", denyUserOk.status === 0);

  // 2. Frozen 2026-07 BEP20 sentinel untouched byte-for-byte
  const frozenDefAfter = psqlRaw(`select pg_get_functiondef('public.settle_bep20_automatic_overpayment(uuid)'::regprocedure);`).stdout;
  check("2. 2026-07 BEP20 frozen function byte-for-byte untouched", frozenDefBefore === frozenDefAfter);

  // 3. sb_secret_ mode (role=service_role, NO JWT claim) works on all Batch A patched RPCs
  const r1 = psqlAs(`select public.reserve_payment_session('S1')->>'ok';`, { sbSecretMode: true });
  const r2 = psqlAs(`select public.claim_supplier_fulfillment(gen_random_uuid())->>'ok';`, { sbSecretMode: true });
  const r3 = psqlAs(`select public.cancel_unpaid_order(gen_random_uuid())->>'ok';`, { sbSecretMode: true });
  const r4 = psqlAs(`select public.claim_trc20_chain_transaction(gen_random_uuid())->>'ok';`, { sbSecretMode: true });
  const r5 = psqlAs(`select public.claim_account_recharge_bep20_transfer(gen_random_uuid())->>'ok';`, { sbSecretMode: true });
  const r6 = psqlAs(`select (public.upsert_system_error_event('{"fingerprint":"abc"}'::jsonb)).fingerprint;`, { sbSecretMode: true });
  const r7 = psqlAs(`select bitrefill_pin_private.entry_status(gen_random_uuid())->>'ok';`, { sbSecretMode: true });
  const r8 = psqlAs(`select public.complete_account_recharge(gen_random_uuid(), 'TX1', 10, 'CNY')->>'ok';`, { sbSecretMode: true });
  const r9 = psqlAs(`select public.get_admin_user_management_compatibility()->>'schemaReady';`, { sbSecretMode: true });
  const r9Deny = psqlAs(`select public.get_admin_user_management_compatibility();`, { role: "authenticated", uid: uAllowlist, sbSecretMode: false, allowFail: true });
  check(
    "3. Batch A sb_secret_ (no JWT claim) succeeds across payment/supplier/trc20/bep20-recharge/error/bitrefill/wrapper/admin-compat RPCs",
    r1.stdout.trim() === "true" &&
      r2.stdout.trim() === "true" &&
      r3.stdout.trim() === "true" &&
      r4.stdout.trim() === "true" &&
      r5.stdout.trim() === "true" &&
      r6.stdout.trim() === "abc" &&
      r7.stdout.trim() === "true" &&
      r8.stdout.trim() === "true" &&
      r9.stdout.trim() === "true" &&
      r9Deny.status !== 0 &&
      r9Deny.stderr.includes("SUPER_ADMIN_REQUIRED"),
  );

  // 4. AFTER UPDATE OF email ON auth.users syncs profiles.email & email_changed_at and triggers 72h cooldown;
  //    forged GUC still cannot modify balance or role.
  const uEmail = randomUUID();
  psqlRaw(`
    insert into auth.users(id, email, email_confirmed_at) values (${q(uEmail)}, 'old@example.com', now());
    insert into public.profiles(id, email, balance) values (${q(uEmail)}, 'old@example.com', 100);
    insert into public.balance_transactions(user_id, transaction_no, business_type, business_id, direction, amount, balance_before, balance_after)
    values (${q(uEmail)}, 'TX-R1', 'account_recharge', 'R1', 'credit', 100, 0, 100);
  `);
  // Simulate native supabase.auth.updateUser email change (owner/supabase_auth_admin without JWT claim)
  psqlRaw(`update auth.users set email = 'new@example.com' where id = ${q(uEmail)};`);
  const synced = psqlRaw(`select email || '|' || (email_changed_at is not null)::text from public.profiles where id = ${q(uEmail)};`).stdout.trim();
  check("4a. auth.users email update atomically syncs profiles.email & sets email_changed_at", synced === "new@example.com|true");

  // Simulate initial email binding (old.email = null -> new.email = 'first@example.com'): MUST NOT trigger 72h cooldown!
  const uFirstBind = randomUUID();
  psqlRaw(`
    insert into auth.users(id, email) values (${q(uFirstBind)}, null);
    insert into public.profiles(id, email, balance) values (${q(uFirstBind)}, null, 50);
    update auth.users set email = 'first@example.com' where id = ${q(uFirstBind)};
  `);
  const firstBindState = psqlRaw(`select email || '|' || (email_changed_at is null)::text from public.profiles where id = ${q(uFirstBind)};`).stdout.trim();
  check("4a0. First-time email binding (old.email empty) syncs email WITHOUT triggering 72h email_changed_at cooldown", firstBindState === "first@example.com|true");

  // Attempt to forge jianlian.internal_email_sync GUC as authenticated:
  // (a) balance mutation is neutralized by profiles_protect_referral_fields
  // (b) account_status mutation is rejected with PROFILE_SENSITIVE_FIELD_UPDATE_DENIED
  psqlRaw(`grant select, update on public.profiles to authenticated;`);
  psqlAs(
    `select pg_catalog.set_config('jianlian.internal_email_sync', 'on', true); update public.profiles set balance = 99999 where id = ${q(uEmail)};`,
    { role: "authenticated", uid: uEmail, sbSecretMode: false, allowFail: true },
  );
  const balanceAfterForge = Number(psqlRaw(`select balance from public.profiles where id = ${q(uEmail)};`).stdout.trim());
  const forged2 = psqlAs(
    `select pg_catalog.set_config('jianlian.internal_email_sync', 'on', true); update public.profiles set account_status = 'suspended' where id = ${q(uEmail)};`,
    { role: "authenticated", uid: uEmail, sbSecretMode: false, allowFail: true },
  );
  psqlRaw(`revoke select, update on public.profiles from authenticated;`);
  check(
    `4b. protect_profile_sensitive_fields & referral trigger block sensitive mutations even with forged trigger GUC (stderr=${forged2.stderr.trim()})`,
    balanceAfterForge === 100 && forged2.status !== 0 && forged2.stderr.includes("PROFILE_SENSITIVE_FIELD_UPDATE_DENIED"),
  );

  // Cooldown must now block eco transfer
  const emailHash = createHash("sha256").update("new@example.com").digest("hex");
  const nowSec = Math.floor(Date.now() / 1000);
  const coolRes = psqlAs(
    `select public.create_eco_transfer_out_atomic('eco_jl_wt_12345678901234567890', ${q(uEmail)}, 'new@example.com', ${q(emailHash)}, 'weavetok', 'paid_balance', 1000, ${nowSec}, ${nowSec + 3600}, 'proof');`,
    { sbSecretMode: true, allowFail: true },
  );
  check("4c. Eco transfer blocked by EMAIL_CHANGE_COOLDOWN after native auth.users email update", coolRes.status !== 0 && coolRes.stderr.includes("EMAIL_CHANGE_COOLDOWN"));

  // 5. Eco transfer: admin_adjustment debit + email mismatch + suspended account + guest rejection
  const uEco = randomUUID();
  psqlRaw(`
    insert into auth.users(id, email, email_confirmed_at) values (${q(uEco)}, 'eco@example.com', now());
    insert into public.profiles(id, email, balance) values (${q(uEco)}, 'eco@example.com', 100);
    insert into public.balance_transactions(user_id, transaction_no, business_type, business_id, direction, amount, balance_before, balance_after)
    values
      (${q(uEco)}, 'TX-E1', 'account_recharge', 'E1', 'credit', 100, 0, 100),
      (${q(uEco)}, 'TX-E2', 'admin_adjustment', 'E2', 'debit', 40, 100, 60),
      (${q(uEco)}, 'TX-E3', 'admin_adjustment', 'E3', 'credit', 40, 60, 100);
  `);
  const eligJson = JSON.parse(psqlAs(`select public.get_eco_transfer_out_eligibility(${q(uEco)});`, { sbSecretMode: true }).stdout.trim());
  check("5a. Eco eligibility deducts admin_adjustment debit (100 - 40 = 60.00 -> 6000 cents)", eligJson.paid_transferable_cents === 6000 && eligJson.account_blocked === false);

  const ecoHash = createHash("sha256").update("eco@example.com").digest("hex");
  const overRes = psqlAs(
    `select public.create_eco_transfer_out_atomic('eco_jl_wt_aaaaaaaaaaaaaaaaaaaa', ${q(uEco)}, 'eco@example.com', ${q(ecoHash)}, 'weavetok', 'paid_balance', 7000, ${nowSec}, ${nowSec + 3600}, 'proof');`,
    { sbSecretMode: true, allowFail: true },
  );
  check("5b. Eco transfer blocks cashing out beyond admin_adjustment-deducted cap", overRes.status !== 0 && overRes.stderr.includes("INSUFFICIENT_MATURED_FUNDS"));

  const mismatchRes = psqlAs(
    `select public.create_eco_transfer_out_atomic('eco_jl_wt_bbbbbbbbbbbbbbbbbbbb', ${q(uEco)}, 'other@example.com', ${q(ecoHash)}, 'weavetok', 'paid_balance', 1000, ${nowSec}, ${nowSec + 3600}, 'proof');`,
    { sbSecretMode: true, allowFail: true },
  );
  check("5c. Eco transfer rejects email mismatch (ECO_EMAIL_MISMATCH)", mismatchRes.status !== 0 && mismatchRes.stderr.includes("ECO_EMAIL_MISMATCH"));

  psqlAs(`update public.profiles set risk_status = 'blocked' where id = ${q(uEco)};`, { sbSecretMode: true });
  const blockedRes = psqlAs(
    `select public.create_eco_transfer_out_atomic('eco_jl_wt_cccccccccccccccccccc', ${q(uEco)}, 'eco@example.com', ${q(ecoHash)}, 'weavetok', 'paid_balance', 1000, ${nowSec}, ${nowSec + 3600}, 'proof');`,
    { sbSecretMode: true, allowFail: true },
  );
  check("5d. Eco transfer rejects risk_status='blocked' (ECO_ACCOUNT_RESTRICTED)", blockedRes.status !== 0 && blockedRes.stderr.includes("ECO_ACCOUNT_RESTRICTED"));

  // 6. Refund RPC family: super_admin only, guest block, in-flight deduction, multi-step partial refund -> partially_refunded,
  //    multi-row referral_commissions without TOO_MANY_ROWS, AND true concurrent refund race!
  const normalAdminId = randomUUID();
  const superAdminId = randomUUID();
  const buyerId = randomUUID();
  const guestId = randomUUID();
  const ref1 = randomUUID();
  const ref2 = randomUUID();
  const orderId = randomUUID();
  const guestOrderId = randomUUID();
  const raceOrderId = randomUUID();
  psqlRaw(`
    insert into public.admin_users(user_id, admin_level, status) values
      (${q(normalAdminId)}, 'admin', 'active'),
      (${q(superAdminId)}, 'super_admin', 'active');
    insert into auth.users(id, email, email_confirmed_at) values
      (${q(buyerId)}, 'buyer@example.com', now()),
      (${q(guestId)}, 'guest_0123456789abcdef_0123456789ab@guest.jianlian.shop', now()),
      (${q(ref1)}, 'ref1@example.com', now()),
      (${q(ref2)}, 'ref2@example.com', now());
    insert into public.profiles(id, email, balance, promotion_balance) values
      (${q(buyerId)}, 'buyer@example.com', 0, 0),
      (${q(guestId)}, 'guest_0123456789abcdef_0123456789ab@guest.jianlian.shop', 0, 0),
      (${q(ref1)}, 'ref1@example.com', 0, 5),
      (${q(ref2)}, 'ref2@example.com', 0, 3);
    insert into public.orders(id, order_no, user_id, customer_email, total_amount, addon_amount, status, payment_status) values
      (${q(orderId)}, 'JL-RF-001', ${q(buyerId)}, 'buyer@example.com', 120, 20, 'delivered', 'paid'),
      (${q(guestOrderId)}, 'JL-RF-GUEST', ${q(guestId)}, 'guest_0123456789abcdef_0123456789ab@guest.jianlian.shop', 50, 0, 'delivered', 'paid'),
      (${q(raceOrderId)}, 'JL-RF-RACE', ${q(buyerId)}, 'buyer@example.com', 100, 0, 'delivered', 'paid');
    -- Insert an in-flight refund_request of 10 yuan on orderId
    insert into public.refund_requests(refund_no, order_id, user_id, requested_amount, status)
    values ('RF-INFLIGHT-1', ${q(orderId)}, ${q(buyerId)}, 10, 'processing');
    -- Two referral_commissions rows on same order to verify zero TOO_MANY_ROWS
    insert into public.referral_commissions(referrer_id, order_id, commission_amount, status) values
      (${q(ref1)}, ${q(orderId)}, 5, 'available'),
      (${q(ref2)}, ${q(orderId)}, 3, 'available');
  `);

  const nonSuperRes = psqlAs(
    `select public.super_admin_direct_order_refund(${q(orderId)}, 30, 'test', 'REQ-NON-SUPER');`,
    { role: "authenticated", uid: normalAdminId, sbSecretMode: false, allowFail: true },
  );
  check("6a. super_admin_direct_order_refund blocks normal admin", nonSuperRes.status !== 0 && nonSuperRes.stderr.includes("REFUND_ADMIN_PERMISSION_DENIED"));

  const guestRfRes = psqlAs(
    `select public.super_admin_direct_order_refund(${q(guestOrderId)}, 10, 'test', 'REQ-GUEST');`,
    { role: "authenticated", uid: superAdminId, sbSecretMode: false, allowFail: true },
  );
  check("6b. super_admin_direct_order_refund blocks @guest.jianlian.shop", guestRfRes.status !== 0 && guestRfRes.stderr.includes("REFUND_GUEST_USER_NOT_ALLOWED"));

  // Cap is 120 - 20 = 100; minus 10 in-flight = 90 refundable -> trying 95 must fail!
  const exceedInFlight = psqlAs(
    `select public.super_admin_direct_order_refund(${q(orderId)}, 95, 'exceed', 'REQ-EXCEED');`,
    { role: "authenticated", uid: superAdminId, sbSecretMode: false, allowFail: true },
  );
  check("6c. super_admin_direct_order_refund deducts in-flight refund_requests (95 > 90 rejected)", exceedInFlight.status !== 0 && exceedInFlight.stderr.includes("REFUND_AMOUNT_EXCEEDS_REFUNDABLE"));

  // Partial refund 40 -> payment_status='partially_refunded', commissions PRESERVED (only full refund cancels them!)
  const part1 = JSON.parse(
    psqlAs(
      `select public.super_admin_direct_order_refund(${q(orderId)}, 40, 'partial 1', 'REQ-P1');`,
      { role: "authenticated", uid: superAdminId, sbSecretMode: false },
    ).stdout.trim(),
  );
  const remAfterPart1 = Number(psqlAs(`select public.get_order_refundable_amount(${q(orderId)});`, { sbSecretMode: true }).stdout.trim());
  const promoAfterPart1 = psqlRaw(`select sum(promotion_balance)::numeric(12,2) from public.profiles where id in (${q(ref1)}, ${q(ref2)});`).stdout.trim();
  check(
    "6d. Partial refund sets partially_refunded, PRESERVES referral commissions, refundable=50",
    part1.payment_status === "partially_refunded" && remAfterPart1 === 50 && promoAfterPart1 === "8.00",
  );

  // Second partial refund via system_auto_refund_order_to_balance on partially_refunded order (20 yuan)
  const part2 = JSON.parse(
    psqlAs(
      `select public.system_auto_refund_order_to_balance(${q(orderId)}, 20, 'auto partial 2', 'REQ-P2', null);`,
      { sbSecretMode: true },
    ).stdout.trim(),
  );
  check("6e. system_auto_refund_order_to_balance works on partially_refunded & preserves partially_refunded", part2.ok === true && part2.payment_status === "partially_refunded" && Number(part2.total_refunded) === 60);

  // Mark in-flight refund failed & perform remaining full refund (40 yuan) -> NOW multi-row referral commissions cancel cleanly without TOO_MANY_ROWS!
  psqlRaw(`update public.refund_requests set status = 'failed' where refund_no = 'RF-INFLIGHT-1';`);
  const fullRf = JSON.parse(
    psqlAs(
      `select public.super_admin_direct_order_refund(${q(orderId)}, 40, 'final full', 'REQ-FULL');`,
      { role: "authenticated", uid: superAdminId, sbSecretMode: false },
    ).stdout.trim(),
  );
  const promoAfterFull = psqlRaw(`select sum(promotion_balance)::numeric(12,2) from public.profiles where id in (${q(ref1)}, ${q(ref2)});`).stdout.trim();
  check(
    "6e2. Full refund cancels multi-row referral_commissions cleanly without TOO_MANY_ROWS",
    fullRf.payment_status === "refunded" && fullRf.full_refund === true && promoAfterFull === "0.00",
  );

  // Idempotency cross-order conflict check
  const crossConflict = psqlAs(
    `select public.super_admin_direct_order_refund(${q(raceOrderId)}, 10, 'conflict', 'REQ-P1');`,
    { role: "authenticated", uid: superAdminId, sbSecretMode: false, allowFail: true },
  );
  check("6f. super_admin_direct_order_refund blocks cross-order request_id conflict", crossConflict.status !== 0 && crossConflict.stderr.includes("REFUND_REQUEST_ID_CONFLICT"));

  // True 2-session concurrent refund race on 100-yuan order (each requests 60 yuan -> strictly 1 wins, 1 fails)
  const raceSql1 = `begin; set local role authenticated; set local "request.jwt.claim.role" = 'authenticated'; set local "request.jwt.claim.sub" = ${q(superAdminId)}; select public.super_admin_direct_order_refund(${q(raceOrderId)}, 60, 'race 1', 'REQ-RACE-1'); commit;`;
  const raceSql2 = `begin; set local role authenticated; set local "request.jwt.claim.role" = 'authenticated'; set local "request.jwt.claim.sub" = ${q(superAdminId)}; select public.super_admin_direct_order_refund(${q(raceOrderId)}, 60, 'race 2', 'REQ-RACE-2'); commit;`;
  const [raceA, raceB] = await Promise.all([psqlAsync(raceSql1), psqlAsync(raceSql2)]);
  const raceSuccesses = [raceA, raceB].filter((r) => r.status === 0).length;
  const raceFailures = [raceA, raceB].filter((r) => r.status !== 0 && r.stderr.includes("REFUND_AMOUNT_EXCEEDS_REFUNDABLE")).length;
  const raceOrderRefunded = Number(psqlRaw(`select refunded_amount from public.orders where id = ${q(raceOrderId)};`).stdout.trim());
  check("6g. True 2-session concurrent refund race: strictly 1 wins, 1 rejected, refunded_amount=60", raceSuccesses === 1 && raceFailures === 1 && raceOrderRefunded === 60);

  // 7. Multi-qty aggregated supplier_delivery does NOT downgrade to processing
  const mqOrderId = randomUUID();
  const mqItemId = randomUUID();
  psqlRaw(`
    insert into public.orders(id, order_no, user_id, total_amount, status, payment_status, fulfillment_status)
    values (${q(mqOrderId)}, 'JL-MQ-001', ${q(buyerId)}, 50, 'paid', 'paid', 'pending');
    insert into public.order_items(id, order_id, product_name, quantity, line_total, delivery_type, delivery_status, delivered_quantity)
    values (${q(mqItemId)}, ${q(mqOrderId)}, '5mail Pack', 5, 50, 'automatic', 'delivered', 5);
    insert into public.order_deliveries(order_id, order_item_id, delivery_type, delivery_status)
    values (${q(mqOrderId)}, ${q(mqItemId)}, 'supplier_delivery', 'delivered');
  `);
  const mqStatus = psqlAs(`select public.refresh_order_fulfillment_status(${q(mqOrderId)});`, { sbSecretMode: true }).stdout.trim();
  const mqRow = psqlRaw(`select o.status || '|' || o.fulfillment_status || '|' || oi.delivery_status || '|' || oi.delivered_quantity from public.orders o join public.order_items oi on oi.order_id = o.id where o.id = ${q(mqOrderId)};`).stdout.trim();
  check("7. Multi-qty (qty=5) single-row supplier_delivery stays delivered (not downgraded to processing)", mqStatus === "delivered" && mqRow === "delivered|delivered|delivered|5");

  // 7b. Partial out-of-stock delivered item (qty=5, delivered_quantity=3, failure_reason + partial refund) preserves delivered_quantity=3
  const oosOrderId = randomUUID();
  const oosItemId = randomUUID();
  psqlRaw(`
    insert into public.orders(id, order_no, user_id, total_amount, refunded_amount, refund_status, status, payment_status, fulfillment_status)
    values (${q(oosOrderId)}, 'JL-MQ-OOS', ${q(buyerId)}, 50, 20, 'partial', 'delivered', 'partially_refunded', 'delivered');
    insert into public.order_items(id, order_id, product_name, quantity, line_total, delivery_type, delivery_status, delivered_quantity, delivery_failure_reason)
    values (${q(oosItemId)}, ${q(oosOrderId)}, '5mail Pack', 5, 50, 'automatic', 'delivered', 3, 'FIVEMAIL_PARTIAL_OUT_OF_STOCK_REFUNDED');
    insert into public.order_deliveries(order_id, order_item_id, delivery_type, delivery_status)
    values (${q(oosOrderId)}, ${q(oosItemId)}, 'supplier_delivery', 'delivered');
  `);
  const oosStatus = psqlAs(`select public.refresh_order_fulfillment_status(${q(oosOrderId)});`, { sbSecretMode: true }).stdout.trim();
  const oosRow = psqlRaw(`select oi.delivery_status || '|' || oi.delivered_quantity from public.order_items oi where oi.id = ${q(oosItemId)};`).stdout.trim();
  check("7b. Partial OOS delivered item preserves true delivered_quantity=3 (not overwritten to 5)", oosStatus === "delivered" && oosRow === "delivered|3");

  // 7c. payment_sessions_reconcile_status_check rejects illegal 'manual_review' (PG 23514) and accepts 'provider_paid_local_unpaid'
  const badReconcile = psqlRaw(`insert into public.payment_sessions(channel_code, status, reconcile_status, payable_amount) values ('alipay', 'expired', 'manual_review', 10);`, { allowFail: true });
  const goodReconcile = psqlRaw(`insert into public.payment_sessions(channel_code, status, reconcile_status, payable_amount) values ('alipay', 'expired', 'provider_paid_local_unpaid', 10);`, { allowFail: true });
  check(
    "7c. payment_sessions_reconcile_status_check rejects manual_review and accepts provider_paid_local_unpaid",
    badReconcile.status !== 0 && badReconcile.stderr.includes("payment_sessions_reconcile_status_check") && goodReconcile.status === 0,
  );

  // 8. Dashboard SQL aggregation RPCs (sb_secret_ + ACL + hourly + daily_channel_stats + daily_fiat_flows + buyer_totals)
  psqlRaw(`
    insert into public.page_visit_events(visit_date, visitor_key, page_path) values
      (now(), 'v1', '/'),
      (now(), 'v1', '/products/alpha'),
      (now(), 'v2', '/products/alpha'),
      (now(), 'v3', '/admin/orders');
    insert into public.products(name, slug, price, stock, status) values
      ('Low Stock Item', 'low-stock', 10, 2, 'active'),
      ('Sold Out Item', 'sold-out', 10, 0, 'sold_out');
    insert into public.payment_channels(code, display_name, enabled, configured) values ('alipay', 'Alipay', true, true);
    insert into public.payment_sessions(channel_code, status, reconcile_status, payable_amount, created_at) values
      ('alipay', 'paid', 'matched', 88, now()),
      ('wechat', 'paid', 'matched', 32, now() - interval '2 days');
    insert into public.orders(order_no, user_id, customer_email, total_amount, status, payment_status, payment_method, paid_at, created_at) values
      ('JL-DASH-FIAT-1', ${q(buyerId)}, 'repeat@example.com', 100, 'delivered', 'paid', 'alipay', now(), now()),
      ('JL-DASH-FIAT-2', ${q(buyerId)}, 'repeat@example.com', 50, 'delivered', 'paid', 'wechat', now() - interval '2 days', now() - interval '2 days');
    insert into public.account_recharges(recharge_no, user_id, user_email, channel_code, amount, credited_amount, status, paid_at, created_at) values
      ('RC-DASH-FIAT-1', ${q(buyerId)}, 'repeat@example.com', 'alipay', 200, 200, 'paid', now(), now());
  `);
  const seriesAgg = JSON.parse(psqlAs(`select public.admin_dashboard_series_agg(now() - interval '30 days');`, { sbSecretMode: true }).stdout.trim());
  const summaryAgg = JSON.parse(psqlAs(`select public.admin_dashboard_summary_agg();`, { sbSecretMode: true }).stdout.trim());
  const anonSeries = psqlAs(`select public.admin_dashboard_series_agg(now() - interval '7 days');`, { role: "anon", sbSecretMode: false, allowFail: true });
  const totalRefundInSeries = (seriesAgg.daily_refunds || []).reduce((s, r) => s + Number(r.refund_amount || 0), 0);
  const hourlyTodayArr = Array.isArray(seriesAgg.hourly_today) ? seriesAgg.hourly_today : [];
  const hourlyYesterdayArr = Array.isArray(seriesAgg.hourly_yesterday) ? seriesAgg.hourly_yesterday : [];
  const dailyChannelArr = Array.isArray(seriesAgg.daily_channel_stats) ? seriesAgg.daily_channel_stats : [];
  const dailyFiatArr = Array.isArray(seriesAgg.daily_fiat_flows) ? seriesAgg.daily_fiat_flows : [];
  check(
    "8. Dashboard SQL agg RPCs return exact PV/UV, succeeded refunds, 24h hourly buckets, daily_channel_stats, daily_fiat_flows, dedup buyer_totals & deny anon",
    Number(seriesAgg.visit_totals.today_pv) === 3 &&
      Number(seriesAgg.visit_totals.today_uv) === 2 &&
      totalRefundInSeries === 160 &&
      hourlyTodayArr.length === 24 &&
      hourlyYesterdayArr.length === 24 &&
      dailyChannelArr.some((r) => r.channel_code === "alipay" && Number(r.amount) === 88) &&
      dailyChannelArr.some((r) => r.channel_code === "wechat" && Number(r.amount) === 32) &&
      dailyFiatArr.some((r) => r.source === "order" && r.method === "alipay" && Number(r.amount) === 100) &&
      dailyFiatArr.some((r) => r.source === "recharge" && r.method === "alipay" && Number(r.amount) === 200) &&
      Number(seriesAgg.buyer_totals?.week_buyers) >= 1 &&
      Number(seriesAgg.buyer_totals?.week_buyers) <= (seriesAgg.daily_orders || []).reduce((s, r) => s + Number(r.buyers_count || 0), 0) &&
      Number(summaryAgg.today.pv) === 3 &&
      Number(summaryAgg.catalog.lowStockProducts) === 1 &&
      anonSeries.status !== 0,
  );

  // 9. auth_email_otps RLS/ACL + auth_lookup_user_by_email + auth_revoke_user_sessions
  const codeHash = createHash("sha256").update("123456").digest("hex");
  psqlAs(
    `insert into public.auth_email_otps(purpose, email, code_hash, expires_at) values ('register', 'buyer@example.com', ${q(codeHash)}, now() + interval '10 minutes');`,
    { sbSecretMode: true },
  );
  const anonOtp = psqlAs(`select count(*) from public.auth_email_otps;`, { role: "anon", sbSecretMode: false, allowFail: true });
  const authOtp = psqlAs(`select count(*) from public.auth_email_otps;`, { role: "authenticated", uid: buyerId, sbSecretMode: false, allowFail: true });
  const lookupReal = JSON.parse(psqlAs(`select public.auth_lookup_user_by_email('  BUYER@example.com ');`, { sbSecretMode: true }).stdout.trim());
  const lookupGuest = JSON.parse(psqlAs(`select public.auth_lookup_user_by_email('guest_0123456789abcdef_0123456789ab@guest.jianlian.shop');`, { sbSecretMode: true }).stdout.trim());
  psqlRaw(`
    insert into auth.sessions(user_id) values (${q(buyerId)}), (${q(buyerId)});
    insert into auth.refresh_tokens(user_id, revoked) values (${q(buyerId)}, false), (${q(buyerId)}, false);
  `);
  const revoked = JSON.parse(psqlAs(`select public.auth_revoke_user_sessions(${q(buyerId)});`, { sbSecretMode: true }).stdout.trim());
  const leftSessions = Number(psqlRaw(`select count(*) from auth.sessions where user_id = ${q(buyerId)};`).stdout.trim());
  check(
    "9. auth_email_otps locked to service_role; auth_lookup_user_by_email & auth_revoke_user_sessions pass",
    anonOtp.status !== 0 &&
      authOtp.status !== 0 &&
      lookupReal.found === true &&
      lookupReal.is_guest === false &&
      lookupGuest.found === true &&
      lookupGuest.is_guest === true &&
      revoked.revoked_sessions === 2 &&
      revoked.revoked_refresh_tokens === 2 &&
      leftSessions === 0,
  );

  console.log(`\nALL_BATCH2_PG17_CHECKS_PASSED=${passed.length}`);
} finally {
  if (started) {
    runTool("pg_ctl", ["-D", dataDir, "-m", "fast", "-w", "stop"], { allowFail: true });
  }
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
