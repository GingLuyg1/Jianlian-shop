// Isolated local PostgreSQL 17 integration & concurrency test for
// supabase/migrations/20261222120000_merge_guest_to_registered_account.sql
// and scripts/sql/backfill_merge_same_email_guests_20261222.sql
// Never reads .env, auth sessions, or production/test cloud databases.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import cp from "node:child_process";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";

const root = process.cwd();
const pgCandidates = [
  process.env.JIANLIAN_TEST_PG_BIN,
  "D:/Jianlian/tools/postgresql-17.11/pgsql/bin",
  "D:/Jianlian/_bitrefill_v13_local_pg/portable/pgsql/bin",
].filter(Boolean);

const pgBin = pgCandidates.find((dir) =>
  fs.existsSync(path.join(dir, process.platform === "win32" ? "postgres.exe" : "postgres"))
);

const migrationPath = path.join(
  root,
  "supabase/migrations/20261222120000_merge_guest_to_registered_account.sql"
);
const backfillPath = path.join(
  root,
  "scripts/sql/backfill_merge_same_email_guests_20261222.sql"
);

const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(([k]) =>
    /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP)$/i.test(k)
  )
);

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const tmpRoot = path.join(os.tmpdir(), `jianlian-guest-merge-pg17-${runId}`);
const dataDir = path.join(tmpRoot, "data").replaceAll("\\", "/");
const logFile = path.join(tmpRoot, "postgres.log").replaceAll("\\", "/");

let port = 0;
let started = false;
const passed = [];

const q = (v) => "'" + String(v).replaceAll("'", "''") + "'";
const exe = (name) =>
  path.join(pgBin, name + (process.platform === "win32" ? ".exe" : ""));

function runTool(name, args, { input = undefined, allowFail = false } = {}) {
  const res = cp.spawnSync(exe(name), args, {
    env: cleanEnv,
    input,
    encoding: "utf8",
    windowsHide: true,
    timeout: 45_000,
    maxBuffer: 8 * 1024 ** 2,
  });
  if (res.status !== 0 && !allowFail) {
    throw new Error(
      `${name} failed (status=${res.status}): ${res.stderr || res.stdout}`
    );
  }
  return res;
}

function psql(
  sqlText,
  { role = null, sbSecretMode = false, authUid = null, allowFail = false } = {}
) {
  assert.ok(started, "PG17 instance must be started");
  const preamble = ["set statement_timeout = '10s';", "set lock_timeout = '3s';"];
  if (role) {
    preamble.push(`set local role ${role};`);
    if (!sbSecretMode) {
      preamble.push(`set local "request.jwt.claim.role" = ${q(role)};`);
    }
  }
  if (authUid) {
    preamble.push(`set local "request.jwt.claim.sub" = ${q(authUid)};`);
  }
  const wrapped = `begin;\n${preamble.join("\n")}\n${sqlText}\ncommit;`;
  return runTool(
    "psql",
    [
      "-X",
      "-qAt",
      "-w",
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "merge_test_owner",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { input: wrapped, allowFail }
  );
}

function psqlRaw(sqlText, { allowFail = false } = {}) {
  assert.ok(started, "PG17 instance must be started");
  return runTool(
    "psql",
    [
      "-X",
      "-qAt",
      "-w",
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "merge_test_owner",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { input: sqlText, allowFail }
  );
}

function psqlAsync(sqlText) {
  return new Promise((resolve) => {
    const child = cp.spawn(
      exe("psql"),
      [
        "-X",
        "-qAt",
        "-w",
        "-h",
        "127.0.0.1",
        "-p",
        String(port),
        "-U",
        "merge_test_owner",
        "-d",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
      ],
      { env: cleanEnv, windowsHide: true }
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString("utf8");
    });
    child.on("close", (status) =>
      resolve({ status, stdout: stdout.trim(), stderr: stderr.trim() })
    );
    child.stdin.end(sqlText);
  });
}

function check(name, cond, detail = "") {
  assert.ok(cond, `FAILED: ${name}${detail ? ` (${detail})` : ""}`);
  passed.push(name);
  console.log(`PASS: ${name}`);
}

try {
  assert.ok(
    pgBin && fs.existsSync(exe("postgres")),
    `Portable PG17 binary not found in candidates: ${pgCandidates.join(", ")}`
  );
  fs.mkdirSync(tmpRoot, { recursive: true });

  const srv = createServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  port = srv.address().port;
  await new Promise((r) => srv.close(r));

  runTool("initdb", [
    "-D",
    dataDir,
    "-U",
    "merge_test_owner",
    "-A",
    "trust",
    "--encoding=UTF8",
    "--no-locale",
  ]);
  runTool("pg_ctl", [
    "-D",
    dataDir,
    "-l",
    logFile,
    "-o",
    `-p ${port} -h 127.0.0.1 -k ""`,
    "-w",
    "start",
  ]);
  started = true;

  // 1. Bootstrap realistic Supabase-compatible schema including production UNIQUE indexes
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
    grant usage on schema auth to anon, authenticated, service_role;
    grant usage on schema public to anon, authenticated, service_role;
    grant usage on schema bitrefill_pin_private to service_role;

    create table auth.users (
      id uuid primary key,
      email text,
      email_confirmed_at timestamptz,
      is_anonymous boolean not null default false,
      raw_app_meta_data jsonb not null default '{}'::jsonb,
      raw_user_meta_data jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now()
    );
    -- Mirror production Supabase: service_role does NOT have direct SELECT on auth.users
    revoke all on table auth.users from public, anon, authenticated, service_role;

    create or replace function auth.role() returns text language sql stable as $$
      select nullif(pg_catalog.current_setting('request.jwt.claim.role', true), '');
    $$;
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(pg_catalog.current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    grant execute on function auth.role() to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;

    create table public.profiles (
      id uuid primary key references auth.users(id) on delete cascade,
      email text,
      display_name text,
      role text not null default 'user',
      balance numeric(18, 6) not null default 0,
      promotion_balance numeric(18, 6) not null default 0,
      account_status text not null default 'active'
        check (account_status in ('active','restricted','suspended','disabled')),
      risk_status text not null default 'normal',
      status_reason text,
      risk_reason text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    grant select, update on public.profiles to authenticated;
    grant all on public.profiles to service_role;

    -- Legacy protect_profile_sensitive_fields() checking only auth.role() = 'service_role'
    create or replace function public.protect_profile_sensitive_fields()
    returns trigger language plpgsql security definer set search_path = public as $$
    begin
      if coalesce(auth.role(), '') = 'service_role' then
        return new;
      end if;
      if new.account_status is distinct from old.account_status
         or new.status_reason is distinct from old.status_reason
         or new.balance is distinct from old.balance
         or new.role is distinct from old.role then
        raise exception 'PROFILE_SENSITIVE_FIELD_UPDATE_DENIED';
      end if;
      return new;
    end;
    $$;
    create trigger profiles_protect_sensitive_fields
      before update on public.profiles
      for each row execute function public.protect_profile_sensitive_fields();

    create table public.admin_users (
      user_id uuid primary key references auth.users(id) on delete restrict,
      admin_level text not null default 'admin',
      is_active boolean not null default true
    );

    create table public.orders (
      id uuid primary key default gen_random_uuid(),
      order_no text not null unique,
      user_id uuid references auth.users(id) on delete set null,
      customer_email text,
      client_request_id text,
      total_amount numeric(18, 6) not null default 0,
      status text not null default 'completed',
      payment_status text not null default 'paid',
      paid_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    -- Production unique index from 20260629_direct_purchase_order_idempotency.sql
    create unique index orders_user_client_request_uidx
      on public.orders(user_id, client_request_id)
      where client_request_id is not null and btrim(client_request_id) <> '';

    create table public.order_deliveries (
      id uuid primary key default gen_random_uuid(),
      order_id uuid not null references public.orders(id) on delete cascade,
      user_id uuid not null references auth.users(id) on delete cascade,
      delivery_status text not null default 'delivered',
      updated_at timestamptz not null default now()
    );

    create table public.order_payments (
      id uuid primary key default gen_random_uuid(),
      order_id uuid not null references public.orders(id) on delete cascade,
      user_id uuid not null references auth.users(id) on delete cascade,
      amount numeric(18, 6) not null default 0,
      updated_at timestamptz not null default now()
    );

    create table public.payment_sessions (
      id uuid primary key default gen_random_uuid(),
      session_no text not null unique,
      business_type text not null,
      business_id uuid not null,
      user_id uuid not null references auth.users(id) on delete cascade,
      updated_at timestamptz not null default now()
    );

    create table public.refund_requests (
      id uuid primary key default gen_random_uuid(),
      refund_no text not null unique,
      order_id uuid not null references public.orders(id) on delete restrict,
      user_id uuid not null references auth.users(id) on delete cascade,
      client_request_id text,
      status text not null default 'requested',
      updated_at timestamptz not null default now()
    );
    create unique index refund_requests_user_client_request_unique
      on public.refund_requests(user_id, client_request_id)
      where client_request_id is not null and client_request_id <> '';

    create table public.order_agreement_acceptances (
      id uuid primary key default gen_random_uuid(),
      order_id uuid not null references public.orders(id) on delete cascade,
      user_id uuid not null references auth.users(id) on delete cascade
    );

    create table public.order_evidence_events (
      id uuid primary key default gen_random_uuid(),
      order_id uuid not null references public.orders(id) on delete cascade,
      user_id uuid references auth.users(id) on delete set null
    );

    create table public.coupon_redemptions (
      id uuid primary key default gen_random_uuid(),
      order_id uuid not null unique references public.orders(id) on delete cascade,
      user_id uuid not null
    );

    create table public.api_otp_mailboxes (
      id uuid primary key default gen_random_uuid(),
      order_id uuid not null references public.orders(id) on delete cascade,
      user_id uuid not null,
      updated_at timestamptz not null default now()
    );

    create table public.temp_phone_activations (
      id uuid primary key default gen_random_uuid(),
      order_id uuid not null unique references public.orders(id) on delete cascade,
      user_id uuid not null references auth.users(id) on delete cascade,
      updated_at timestamptz not null default now()
    );

    -- Production table constraint from 20261101064049_bitrefill_pin_order_entry_v2.sql
    create table bitrefill_pin_private.order_quotes (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null,
      client_request_id text not null check (length(client_request_id) between 1 and 120),
      order_id uuid unique references public.orders(id) on delete restrict,
      unique (user_id, client_request_id)
    );

    create table public.support_tickets (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users(id) on delete cascade,
      order_id uuid references public.orders(id) on delete set null,
      subject text not null
    );

    create table public.site_notifications (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users(id) on delete cascade,
      related_id uuid,
      title text not null
    );

    create table public.email_delivery_jobs (
      id uuid primary key default gen_random_uuid(),
      user_id uuid references auth.users(id) on delete set null,
      business_type text,
      business_id text
    );

    create table public.system_error_events (
      id uuid primary key default gen_random_uuid(),
      user_id uuid references auth.users(id) on delete set null,
      order_id uuid references public.orders(id) on delete set null
    );

    create table public.risk_events (
      id uuid primary key default gen_random_uuid(),
      fingerprint text not null unique,
      risk_level text not null default 'critical',
      user_id uuid references public.profiles(id) on delete set null
    );

    create table public.balance_transactions (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users(id) on delete cascade,
      amount numeric(18, 6) not null default 0
    );

    create table public.account_recharges (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users(id) on delete cascade,
      amount numeric(18, 6) not null default 0
    );

    create table public.referral_commissions (
      id uuid primary key default gen_random_uuid(),
      referrer_id uuid not null references public.profiles(id) on delete cascade,
      amount numeric(18, 6) not null default 1
    );
  `);

  // 2. Apply migration TWICE for strict idempotency
  const migrationSql = fs.readFileSync(migrationPath, "utf8");
  psqlRaw(migrationSql);
  psqlRaw(migrationSql);
  check("MIGRATION_IDEMPOTENT_TWICE", true);

  // Verify service_role still cannot directly read auth.users
  const directAuthRead = psql(`select count(*) from auth.users;`, {
    role: "service_role",
    sbSecretMode: true,
    allowFail: true,
  });
  check("SERVICE_ROLE_NO_DIRECT_AUTH_USERS_SELECT", directAuthRead.status !== 0);

  // 3. Seed comprehensive test dataset covering all P0/P1/P2 invariants
  const regAlice = randomUUID();
  const guestAlicePaidFull = randomUUID();     // created 2025-03-01, 2 paid orders (earliest paid_at 2026-12-02) -> FULL MERGE
  const guestAlicePaidPlusUnpaid = randomUUID(); // is_anonymous, created 2025-06-01, 1 paid (paid_at 2026-11-10) + 1 unpaid -> MOVE PAID ONLY, RETAIN UNPAID
  const guestAliceUnpaidShell = randomUUID();  // created 2025-01-01, 2 unpaid/expired orders, high-risk event -> SKIP_UNPAID_ONLY, NO BACKDATE, NO RISK POISONING
  const guestAliceZeroOrder = randomUUID();    // created 2024-01-01, 0 orders -> SKIP_UNPAID_ONLY
  const guestAliceNonZeroBal = randomUUID();   // balance = 10 -> SKIP
  const guestAlicePromoBal = randomUUID();     // promotion_balance = 5 -> SKIP
  const guestAliceHasTx = randomUUID();        // balance_transactions -> SKIP
  const guestAliceHasRecharge = randomUUID();  // account_recharges -> SKIP
  const guestAliceHasComm = randomUUID();      // referral_commissions -> SKIP (P1-2)
  const guestAliceHasRechSess = randomUUID();  // payment_sessions(recharge) -> SKIP (P1-2)
  const guestAliceMixedEmail = randomUUID();   // alice + bob orders -> SKIP
  const otherFormalUser = randomUUID();        // formal user with alice customer_email -> NEVER MERGE
  const unverifiedUser = randomUUID();         // unverified target -> REJECT
  const adminUser = randomUUID();              // admin target -> REJECT

  const ordRegOwn = randomUUID();
  const ordA1 = randomUUID();
  const ordA2 = randomUUID();
  const ordA3Paid = randomUUID();
  const ordA3Unpaid = randomUUID();
  const ordMaliciousUnpaid1 = randomUUID();
  const ordMaliciousUnpaid2 = randomUUID();
  const ordBalGuest = randomUUID();
  const ordCommGuest = randomUUID();
  const ordRechSessGuest = randomUUID();
  const ordMixedA = randomUUID();
  const ordMixedB = randomUUID();
  const ordOtherFormal = randomUUID();

  const longQuoteReqId = "q".repeat(110);

  psqlRaw(`
    -- Note: regAlice has user-tampered non-boolean raw_user_meta_data.is_guest = "evil_not_bool" (P1-1 regression)
    insert into auth.users (id, email, email_confirmed_at, is_anonymous, raw_app_meta_data, raw_user_meta_data) values
      (${q(regAlice)}, 'alice@example.com', '2026-12-20T10:00:00Z', false, '{}'::jsonb, '{"is_guest":"evil_not_bool"}'::jsonb),
      (${q(guestAlicePaidFull)}, 'guest_aaa111@guest.jianlian.shop', '2025-03-01T08:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{"is_guest":"garbage_string"}'::jsonb),
      (${q(guestAlicePaidPlusUnpaid)}, null, null, true, '{}'::jsonb, '{}'::jsonb),
      (${q(guestAliceUnpaidShell)}, 'guest_evil_unpaid@guest.jianlian.shop', '2025-01-01T00:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{}'::jsonb),
      (${q(guestAliceZeroOrder)}, 'guest_shell00@guest.jianlian.shop', '2024-01-01T00:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{}'::jsonb),
      (${q(guestAliceNonZeroBal)}, 'guest_bal10@guest.jianlian.shop', '2026-12-03T00:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{}'::jsonb),
      (${q(guestAlicePromoBal)}, 'guest_promo5@guest.jianlian.shop', '2026-12-04T00:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{}'::jsonb),
      (${q(guestAliceHasTx)}, 'guest_tx0@guest.jianlian.shop', '2026-12-05T00:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{}'::jsonb),
      (${q(guestAliceHasRecharge)}, 'guest_rech0@guest.jianlian.shop', '2026-12-06T00:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{}'::jsonb),
      (${q(guestAliceHasComm)}, 'guest_comm0@guest.jianlian.shop', '2026-12-06T01:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{}'::jsonb),
      (${q(guestAliceHasRechSess)}, 'guest_rsess0@guest.jianlian.shop', '2026-12-06T02:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{}'::jsonb),
      (${q(guestAliceMixedEmail)}, 'guest_mixed@guest.jianlian.shop', '2026-12-07T00:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{}'::jsonb),
      (${q(otherFormalUser)}, 'friend@example.com', '2026-11-01T00:00:00Z', false, '{}'::jsonb, '{}'::jsonb),
      (${q(unverifiedUser)}, 'unverified@example.com', null, false, '{}'::jsonb, '{}'::jsonb),
      (${q(adminUser)}, 'boss@example.com', '2026-01-01T00:00:00Z', false, '{}'::jsonb, '{}'::jsonb);

    insert into public.profiles (id, email, role, balance, promotion_balance, account_status, created_at) values
      (${q(regAlice)}, 'alice@example.com', 'user', 50, 0, 'active', '2026-12-20T10:00:00Z'),
      (${q(guestAlicePaidFull)}, 'guest_aaa111@guest.jianlian.shop', 'user', 0, 0, 'active', '2025-03-01T08:00:00Z'),
      (${q(guestAlicePaidPlusUnpaid)}, null, 'user', 0, 0, 'active', '2025-06-01T08:00:00Z'),
      (${q(guestAliceUnpaidShell)}, 'guest_evil_unpaid@guest.jianlian.shop', 'user', 0, 0, 'active', '2025-01-01T00:00:00Z'),
      (${q(guestAliceZeroOrder)}, 'guest_shell00@guest.jianlian.shop', 'user', 0, 0, 'active', '2024-01-01T00:00:00Z'),
      (${q(guestAliceNonZeroBal)}, 'guest_bal10@guest.jianlian.shop', 'user', 10, 0, 'active', '2026-12-03T00:00:00Z'),
      (${q(guestAlicePromoBal)}, 'guest_promo5@guest.jianlian.shop', 'user', 0, 5, 'active', '2026-12-04T00:00:00Z'),
      (${q(guestAliceHasTx)}, 'guest_tx0@guest.jianlian.shop', 'user', 0, 0, 'active', '2026-12-05T00:00:00Z'),
      (${q(guestAliceHasRecharge)}, 'guest_rech0@guest.jianlian.shop', 'user', 0, 0, 'active', '2026-12-06T00:00:00Z'),
      (${q(guestAliceHasComm)}, 'guest_comm0@guest.jianlian.shop', 'user', 0, 0, 'active', '2026-12-06T01:00:00Z'),
      (${q(guestAliceHasRechSess)}, 'guest_rsess0@guest.jianlian.shop', 'user', 0, 0, 'active', '2026-12-06T02:00:00Z'),
      (${q(guestAliceMixedEmail)}, 'guest_mixed@guest.jianlian.shop', 'user', 0, 0, 'active', '2026-12-07T00:00:00Z'),
      (${q(otherFormalUser)}, 'friend@example.com', 'user', 0, 0, 'active', '2026-11-01T00:00:00Z'),
      (${q(unverifiedUser)}, 'unverified@example.com', 'user', 0, 0, 'active', '2026-12-19T00:00:00Z'),
      (${q(adminUser)}, 'boss@example.com', 'admin', 0, 0, 'active', '2026-01-01T00:00:00Z');

    insert into public.admin_users (user_id, admin_level, is_active) values (${q(adminUser)}, 'super_admin', true);

    -- Financial traces on skipped guests
    insert into public.balance_transactions (user_id, amount) values (${q(guestAliceHasTx)}, 1);
    insert into public.account_recharges (user_id, amount) values (${q(guestAliceHasRecharge)}, 20);
    insert into public.referral_commissions (referrer_id, amount) values (${q(guestAliceHasComm)}, 2.5);
    insert into public.payment_sessions (session_no, business_type, business_id, user_id)
      values ('PS-NON-ORDER-GATE', 'recharge', ${q(randomUUID())}, ${q(guestAliceHasRechSess)});

    -- Orders including deliberate client_request_id collisions across reg & multiple guests (P0-3)
    insert into public.orders (id, order_no, user_id, customer_email, client_request_id, total_amount, status, payment_status, paid_at, created_at) values
      (${q(ordRegOwn)}, 'JL-REG-01', ${q(regAlice)}, 'alice@example.com', 'collide-ord-key', 99, 'completed', 'paid', '2026-12-20T12:00:00Z', '2026-12-20T11:55:00Z'),
      (${q(ordA1)}, 'JL-GA1-01', ${q(guestAlicePaidFull)}, '  Alice@EXAMPLE.com ', 'collide-ord-key', 30, 'completed', 'paid', '2026-12-02T09:05:00Z', '2026-12-02T09:00:00Z'),
      (${q(ordA2)}, 'JL-GA1-02', ${q(guestAlicePaidFull)}, 'alice@example.com', 'cross-guest-key', 40, 'delivered', 'paid', '2026-12-08T09:05:00Z', '2026-12-08T09:00:00Z'),
      (${q(ordA3Paid)}, 'JL-GA2-PAID', ${q(guestAlicePaidPlusUnpaid)}, 'alice@example.com', 'cross-guest-key', 25, 'completed', 'paid', '2026-11-10T06:00:00Z', '2026-11-10T05:55:00Z'),
      (${q(ordA3Unpaid)}, 'JL-GA2-UNPAID', ${q(guestAlicePaidPlusUnpaid)}, 'alice@example.com', null, 999, 'pending_payment', 'unpaid', null, '2026-12-09T06:00:00Z'),
      (${q(ordMaliciousUnpaid1)}, 'JL-EVIL-U1', ${q(guestAliceUnpaidShell)}, 'alice@example.com', null, 500, 'pending_payment', 'unpaid', null, '2025-01-02T00:00:00Z'),
      (${q(ordMaliciousUnpaid2)}, 'JL-EVIL-U2', ${q(guestAliceUnpaidShell)}, 'alice@example.com', null, 500, 'expired', 'unpaid', null, '2025-01-03T00:00:00Z'),
      (${q(ordBalGuest)}, 'JL-BAL-01', ${q(guestAliceNonZeroBal)}, 'alice@example.com', null, 15, 'completed', 'paid', '2026-12-03T05:00:00Z', '2026-12-03T05:00:00Z'),
      (${q(ordCommGuest)}, 'JL-COMM-01', ${q(guestAliceHasComm)}, 'alice@example.com', null, 15, 'completed', 'paid', '2026-12-06T01:05:00Z', '2026-12-06T01:00:00Z'),
      (${q(ordRechSessGuest)}, 'JL-RSESS-01', ${q(guestAliceHasRechSess)}, 'alice@example.com', null, 15, 'completed', 'paid', '2026-12-06T02:05:00Z', '2026-12-06T02:00:00Z'),
      (${q(ordMixedA)}, 'JL-MIX-01', ${q(guestAliceMixedEmail)}, 'alice@example.com', null, 12, 'completed', 'paid', '2026-12-07T05:00:00Z', '2026-12-07T05:00:00Z'),
      (${q(ordMixedB)}, 'JL-MIX-02', ${q(guestAliceMixedEmail)}, 'bob@example.com', null, 18, 'completed', 'paid', '2026-12-07T06:00:00Z', '2026-12-07T06:00:00Z'),
      (${q(ordOtherFormal)}, 'JL-FRM-01', ${q(otherFormalUser)}, 'alice@example.com', null, 66, 'completed', 'paid', '2026-11-05T00:00:00Z', '2026-11-05T00:00:00Z');

    -- Dependent records on guestAlicePaidFull & guestAlicePaidPlusUnpaid
    insert into public.order_deliveries (order_id, user_id) values (${q(ordA1)}, ${q(guestAlicePaidFull)}), (${q(ordA3Paid)}, ${q(guestAlicePaidPlusUnpaid)});
    insert into public.order_payments (order_id, user_id, amount) values (${q(ordA1)}, ${q(guestAlicePaidFull)}, 30);
    insert into public.payment_sessions (session_no, business_type, business_id, user_id) values
      ('PS-ORD-A1', 'order', ${q(ordA1)}, ${q(guestAlicePaidFull)}),
      ('PS-ORD-UNPAID-STAY', 'order', ${q(ordA3Unpaid)}, ${q(guestAlicePaidPlusUnpaid)});

    -- Deliberate client_request_id collisions on refund_requests & bitrefill_pin_private.order_quotes (P0-3)
    insert into public.refund_requests (refund_no, order_id, user_id, client_request_id) values
      ('RF-REG-01', ${q(ordRegOwn)}, ${q(regAlice)}, 'dup-req-key'),
      ('RF-GA1-01', ${q(ordA1)}, ${q(guestAlicePaidFull)}, 'dup-req-key');
    insert into bitrefill_pin_private.order_quotes (user_id, client_request_id, order_id) values
      (${q(regAlice)}, ${q(longQuoteReqId)}, ${q(ordRegOwn)}),
      (${q(guestAlicePaidFull)}, ${q(longQuoteReqId)}, ${q(ordA1)});

    insert into public.order_agreement_acceptances (order_id, user_id) values (${q(ordA1)}, ${q(guestAlicePaidFull)});
    insert into public.order_evidence_events (order_id, user_id) values (${q(ordA1)}, ${q(guestAlicePaidFull)});
    insert into public.coupon_redemptions (order_id, user_id) values (${q(ordA1)}, ${q(guestAlicePaidFull)});
    insert into public.api_otp_mailboxes (order_id, user_id) values (${q(ordA1)}, ${q(guestAlicePaidFull)});
    insert into public.temp_phone_activations (order_id, user_id) values (${q(ordA2)}, ${q(guestAlicePaidFull)});

    -- Order-bound auxiliary records (SHOULD move) vs NULL-order junk records & risk_events (MUST NOT move, P0-2)
    insert into public.support_tickets (user_id, order_id, subject) values
      (${q(guestAlicePaidFull)}, ${q(ordA1)}, 'Paid Order Support'),
      (${q(guestAlicePaidFull)}, null, 'Junk Null-Order Ticket');
    insert into public.site_notifications (user_id, related_id, title) values
      (${q(guestAlicePaidFull)}, ${q(ordA1)}, 'Order Delivered'),
      (${q(guestAlicePaidFull)}, null, 'Junk Null-Related Notice');
    insert into public.email_delivery_jobs (user_id, business_type, business_id) values
      (${q(guestAlicePaidFull)}, 'order', ${q(ordA1)}),
      (${q(guestAlicePaidFull)}, 'marketing', 'junk-campaign');
    insert into public.system_error_events (user_id, order_id) values
      (${q(guestAlicePaidFull)}, ${q(ordA1)}),
      (${q(guestAlicePaidFull)}, null);
    insert into public.risk_events (fingerprint, risk_level, user_id) values
      ('fp-poison-paid-guest', 'critical', ${q(guestAlicePaidFull)}),
      ('fp-poison-unpaid-guest', 'critical', ${q(guestAliceUnpaidShell)});
  `);

  // 4. ACL & trigger guard checks for anon and authenticated
  const anonRpc = psql(
    `select public.merge_same_email_guests_into_registered(${q(regAlice)}::uuid, 'alice@example.com');`,
    { role: "anon", allowFail: true }
  );
  const authRpc = psql(
    `select public.merge_same_email_guests_into_registered(${q(regAlice)}::uuid, 'alice@example.com');`,
    { role: "authenticated", authUid: regAlice, allowFail: true }
  );
  const authTamperMerged = psql(
    `update public.profiles set merged_into_user_id = ${q(regAlice)}::uuid, merged_at = now() where id = ${q(guestAlicePaidFull)}::uuid;`,
    { role: "authenticated", authUid: guestAlicePaidFull, allowFail: true }
  );
  const authTamperCreatedAt = psql(
    `update public.profiles set created_at = '2020-01-01T00:00:00Z' where id = ${q(regAlice)}::uuid;`,
    { role: "authenticated", authUid: regAlice, allowFail: true }
  );
  check(
    "ACL_AND_TRIGGER_DENY_ANON_AND_AUTHENTICATED",
    [anonRpc, authRpc, authTamperMerged, authTamperCreatedAt].every((r) => r.status !== 0)
  );

  // 5. OWASP anti-takeover target rejections
  const rejectUnverified = psql(
    `select public.merge_same_email_guests_into_registered(${q(unverifiedUser)}::uuid, 'unverified@example.com');`,
    { role: "service_role", sbSecretMode: true, allowFail: true }
  );
  const rejectEmailMismatch = psql(
    `select public.merge_same_email_guests_into_registered(${q(regAlice)}::uuid, 'someoneelse@example.com');`,
    { role: "service_role", sbSecretMode: true, allowFail: true }
  );
  const rejectGuestTarget = psql(
    `select public.merge_same_email_guests_into_registered(${q(guestAlicePaidFull)}::uuid, 'guest_aaa111@guest.jianlian.shop');`,
    { role: "service_role", sbSecretMode: true, allowFail: true }
  );
  const rejectAdminTarget = psql(
    `select public.merge_same_email_guests_into_registered(${q(adminUser)}::uuid, 'boss@example.com');`,
    { role: "service_role", sbSecretMode: true, allowFail: true }
  );
  check(
    "OWASP_REJECT_UNVERIFIED_MISMATCH_GUEST_AND_ADMIN_TARGETS",
    rejectUnverified.status !== 0 &&
      rejectUnverified.stderr.includes("GUEST_MERGE_TARGET_EMAIL_UNVERIFIED") &&
      rejectEmailMismatch.status !== 0 &&
      rejectEmailMismatch.stderr.includes("GUEST_MERGE_TARGET_EMAIL_MISMATCH") &&
      rejectGuestTarget.status !== 0 &&
      rejectAdminTarget.status !== 0 &&
      rejectAdminTarget.stderr.includes("GUEST_MERGE_TARGET_ADMIN_NOT_ALLOWED")
  );

  // 6. Execute atomic merge in Supabase sb_secret_ mode (no JWT claim)
  const mergeResRaw = psql(
    `select public.merge_same_email_guests_into_registered(${q(regAlice)}::uuid, '  ALICE@Example.com  ')::text;`,
    { role: "service_role", sbSecretMode: true }
  ).stdout.trim();
  const mergeRes = JSON.parse(mergeResRaw);

  const financialSkipReasons = new Set(mergeRes.skipped_with_balance.map((x) => x.reason));
  check(
    "MERGE_PAID_ONLY_WITH_COLLISION_AND_FINANCIAL_GATES",
    mergeRes.ok === true &&
      mergeRes.merged_guests === 1 && // ONLY guestAlicePaidFull has 0 remaining orders
      mergeRes.partially_cleared_guests.length === 1 && // guestAlicePaidPlusUnpaid retained its unpaid order
      mergeRes.moved_orders === 3 && // ordA1, ordA2, ordA3Paid (NEVER unpaid orders!)
      mergeRes.created_at_updated === true &&
      mergeRes.skipped_with_balance.length === 6 && // bal, promo, tx, recharge, referral_commissions, non-order payment_session
      financialSkipReasons.has("has_referral_commissions") &&
      financialSkipReasons.has("has_non_order_payment_sessions") &&
      mergeRes.skipped_mixed_email.length === 1 &&
      mergeRes.skipped_unpaid_only.length === 2 && // guestAliceUnpaidShell + guestAliceZeroOrder
      mergeRes.moved_related.order_deliveries === 2 &&
      mergeRes.moved_related.order_payments === 1 &&
      mergeRes.moved_related.payment_sessions === 1 &&
      mergeRes.moved_related.refund_requests === 1 &&
      mergeRes.moved_related.bitrefill_order_quotes === 1 &&
      mergeRes.moved_related.support_tickets === 1 && // ONLY order-bound ticket
      mergeRes.moved_related.site_notifications === 1 && // ONLY order-bound notice
      mergeRes.moved_related.email_delivery_jobs === 1 && // ONLY order-bound email job
      mergeRes.moved_related.system_error_events === 1 && // ONLY order-bound error
      !("risk_events" in mergeRes.moved_related),
    JSON.stringify(mergeRes)
  );

  // 7. Verify all post-merge security, anti-poisoning, unique-index, and created_at invariants
  const stateJson = psqlRaw(`
    select jsonb_build_object(
      'reg_created_at', (select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') from public.profiles where id = ${q(regAlice)}),
      'reg_balance', (select balance from public.profiles where id = ${q(regAlice)}),
      'reg_orders', (select count(*) from public.orders where user_id = ${q(regAlice)}),
      'reg_unpaid_orders', (select count(*) from public.orders where user_id = ${q(regAlice)} and payment_status = 'unpaid'),
      'reg_risk_events', (select count(*) from public.risk_events where user_id = ${q(regAlice)}),
      'guest_paid_full_risk_kept', (select count(*) from public.risk_events where user_id = ${q(guestAlicePaidFull)}),
      'guest_paid_full_null_ticket_kept', (select count(*) from public.support_tickets where user_id = ${q(guestAlicePaidFull)} and order_id is null),
      'guest_paid_full_null_notice_kept', (select count(*) from public.site_notifications where user_id = ${q(guestAlicePaidFull)} and related_id is null),
      'guest_paid_full_junk_email_kept', (select count(*) from public.email_delivery_jobs where user_id = ${q(guestAlicePaidFull)} and business_type = 'marketing'),
      'guest_paid_full_null_err_kept', (select count(*) from public.system_error_events where user_id = ${q(guestAlicePaidFull)} and order_id is null),
      'guest_paid_full_status', (select account_status || '|' || coalesce(status_reason, '') || '|' || coalesce(merged_into_user_id::text, 'NULL') from public.profiles where id = ${q(guestAlicePaidFull)}),
      'guest_partial_unmerged_with_unpaid', (select merged_into_user_id is null and (select count(*) from public.orders where user_id = ${q(guestAlicePaidPlusUnpaid)}) = 1 from public.profiles where id = ${q(guestAlicePaidPlusUnpaid)}),
      'evil_unpaid_shell_untouched', (select merged_into_user_id is null and (select count(*) from public.orders where user_id = ${q(guestAliceUnpaidShell)}) = 2 from public.profiles where id = ${q(guestAliceUnpaidShell)}),
      'ord_a1_req_cleared', (select user_id = ${q(regAlice)}::uuid and client_request_id is null from public.orders where id = ${q(ordA1)}),
      'cross_guest_req_distinct', (select count(*) = 2 and count(client_request_id) = 1 from public.orders where id in (${q(ordA2)}, ${q(ordA3Paid)}) and user_id = ${q(regAlice)}::uuid),
      'quote_rewritten_safely', (select user_id = ${q(regAlice)}::uuid and client_request_id like '%:mg:%' and length(client_request_id) <= 120 from bitrefill_pin_private.order_quotes where order_id = ${q(ordA1)}),
      'refund_moved', (select user_id = ${q(regAlice)}::uuid and client_request_id is null from public.refund_requests where refund_no = 'RF-GA1-01'),
      'comm_guest_untouched', (select merged_into_user_id is null and (select user_id = ${q(guestAliceHasComm)}::uuid from public.orders where id = ${q(ordCommGuest)}) from public.profiles where id = ${q(guestAliceHasComm)}),
      'rsess_guest_untouched', (select merged_into_user_id is null and (select user_id = ${q(guestAliceHasRechSess)}::uuid from public.orders where id = ${q(ordRechSessGuest)}) from public.profiles where id = ${q(guestAliceHasRechSess)}),
      'other_formal_untouched', (select merged_into_user_id is null and (select user_id = ${q(otherFormalUser)}::uuid from public.orders where id = ${q(ordOtherFormal)}) from public.profiles where id = ${q(otherFormalUser)})
    )::text;
  `).stdout.trim();
  const state = JSON.parse(stateJson);

  check(
    "ANTI_POISONING_UNIQUE_COLLISION_AND_PAID_AT_ONLY_BACKDATE",
    // Backdated ONLY to earliest paid_at (2026-11-10T06:00:00Z), NEVER guest.created_at (2025-03-01 / 2025-06-01 / 2025-01-01)
    state.reg_created_at === "2026-11-10T06:00:00Z" &&
      Number(state.reg_balance) === 50 &&
      state.reg_orders === 4 &&
      state.reg_unpaid_orders === 0 &&
      state.reg_risk_events === 0 &&
      state.guest_paid_full_risk_kept === 1 &&
      state.guest_paid_full_null_ticket_kept === 1 &&
      state.guest_paid_full_null_notice_kept === 1 &&
      state.guest_paid_full_junk_email_kept === 1 &&
      state.guest_paid_full_null_err_kept === 1 &&
      state.guest_paid_full_status === `disabled|merged_into_registered_account|${regAlice}` &&
      state.guest_partial_unmerged_with_unpaid === true &&
      state.evil_unpaid_shell_untouched === true &&
      state.ord_a1_req_cleared === true &&
      state.cross_guest_req_distinct === true &&
      state.quote_rewritten_safely === true &&
      state.refund_moved === true &&
      state.comm_guest_untouched === true &&
      state.rsess_guest_untouched === true &&
      state.other_formal_untouched === true,
    JSON.stringify(state)
  );

  // 8. Re-calling RPC is strictly idempotent
  const repeatRes = JSON.parse(
    psql(
      `select public.merge_same_email_guests_into_registered(${q(regAlice)}::uuid, 'alice@example.com')::text;`,
      { role: "service_role", sbSecretMode: true }
    ).stdout.trim()
  );
  check(
    "IDEMPOTENT_REPEAT_CALL",
    repeatRes.ok === true &&
      repeatRes.merged_guests === 0 &&
      repeatRes.moved_orders === 0 &&
      repeatRes.created_at_updated === false &&
      repeatRes.skipped_with_balance.length === 6 &&
      repeatRes.skipped_unpaid_only.length === 3, // unpaid shell + 0-order shell + partially cleared guest now has 0 paid orders
    JSON.stringify(repeatRes)
  );

  // 9. Real concurrent double-merge race (zero deadlocks, exactly one merges)
  const raceReg = randomUUID();
  const raceGuest1 = randomUUID();
  const raceGuest2 = randomUUID();
  psqlRaw(`
    insert into auth.users (id, email, email_confirmed_at, is_anonymous, raw_app_meta_data) values
      (${q(raceReg)}, 'race@example.com', '2026-12-21T00:00:00Z', false, '{}'::jsonb),
      (${q(raceGuest1)}, 'guest_r1@guest.jianlian.shop', '2026-12-10T00:00:00Z', false, '{"is_guest":true,"contact_email":"race@example.com"}'::jsonb),
      (${q(raceGuest2)}, 'guest_r2@guest.jianlian.shop', '2026-12-11T00:00:00Z', false, '{"is_guest":true,"contact_email":"race@example.com"}'::jsonb);
    insert into public.profiles (id, email, role, balance, promotion_balance, account_status, created_at) values
      (${q(raceReg)}, 'race@example.com', 'user', 0, 0, 'active', '2026-12-21T00:00:00Z'),
      (${q(raceGuest1)}, 'guest_r1@guest.jianlian.shop', 'user', 0, 0, 'active', '2026-12-10T00:00:00Z'),
      (${q(raceGuest2)}, 'guest_r2@guest.jianlian.shop', 'user', 0, 0, 'active', '2026-12-11T00:00:00Z');
    insert into public.orders (order_no, user_id, customer_email, total_amount, status, payment_status, paid_at, created_at) values
      ('JL-RACE-1', ${q(raceGuest1)}, 'race@example.com', 10, 'completed', 'paid', '2026-12-10T01:00:00Z', '2026-12-10T00:55:00Z'),
      ('JL-RACE-2', ${q(raceGuest1)}, 'race@example.com', 20, 'completed', 'paid', '2026-12-10T02:00:00Z', '2026-12-10T01:55:00Z'),
      ('JL-RACE-3', ${q(raceGuest2)}, 'race@example.com', 30, 'delivered', 'paid', '2026-12-11T01:00:00Z', '2026-12-11T00:55:00Z');
  `);

  const raceSql = `
    begin;
    set local role service_role;
    select public.merge_same_email_guests_into_registered(${q(raceReg)}::uuid, 'race@example.com')::text;
    commit;
  `;
  const [race1, race2] = await Promise.all([psqlAsync(raceSql), psqlAsync(raceSql)]);
  assert.equal(race1.status, 0, race1.stderr);
  assert.equal(race2.status, 0, race2.stderr);
  const r1 = JSON.parse(race1.stdout);
  const r2 = JSON.parse(race2.stdout);
  const raceCounts = [r1.merged_guests, r2.merged_guests].sort((a, b) => a - b);
  const raceOrders = [r1.moved_orders, r2.moved_orders].sort((a, b) => a - b);
  check(
    "CONCURRENT_DOUBLE_MERGE_NO_DEADLOCK_AND_EXACTLY_ONCE",
    raceCounts[0] === 0 && raceCounts[1] === 2 && raceOrders[0] === 0 && raceOrders[1] === 3,
    `r1=${race1.stdout}, r2=${race2.stdout}`
  );

  // 10. End-to-end execution of separated REPEATABLE READ backfill SQL script (twice for idempotency)
  const bfReg = randomUUID();
  const bfGuestPaid = randomUUID();
  const bfGuestUnpaidOnly = randomUUID();
  const bfGuestBal = randomUUID();
  psqlRaw(`
    insert into auth.users (id, email, email_confirmed_at, is_anonymous, raw_app_meta_data, raw_user_meta_data) values
      (${q(bfReg)}, 'backfill@example.com', '2026-12-22T00:00:00Z', false, '{}'::jsonb, '{"is_guest":"not-bool"}'::jsonb),
      (${q(bfGuestPaid)}, 'guest_bf0@guest.jianlian.shop', '2025-05-01T00:00:00Z', false, '{"is_guest":true,"contact_email":"backfill@example.com"}'::jsonb, '{}'::jsonb),
      (${q(bfGuestUnpaidOnly)}, 'guest_bfu@guest.jianlian.shop', '2025-01-01T00:00:00Z', false, '{"is_guest":true,"contact_email":"backfill@example.com"}'::jsonb, '{}'::jsonb),
      (${q(bfGuestBal)}, 'guest_bfbal@guest.jianlian.shop', '2026-12-02T00:00:00Z', false, '{"is_guest":true,"contact_email":"backfill@example.com"}'::jsonb, '{}'::jsonb);
    insert into public.profiles (id, email, role, balance, promotion_balance, account_status, created_at) values
      (${q(bfReg)}, 'backfill@example.com', 'user', 0, 0, 'active', '2026-12-22T00:00:00Z'),
      (${q(bfGuestPaid)}, 'guest_bf0@guest.jianlian.shop', 'user', 0, 0, 'active', '2025-05-01T00:00:00Z'),
      (${q(bfGuestUnpaidOnly)}, 'guest_bfu@guest.jianlian.shop', 'user', 0, 0, 'active', '2025-01-01T00:00:00Z'),
      (${q(bfGuestBal)}, 'guest_bfbal@guest.jianlian.shop', 'user', 99, 0, 'active', '2026-12-02T00:00:00Z');
    insert into public.orders (order_no, user_id, customer_email, total_amount, status, payment_status, paid_at, created_at) values
      ('JL-BF-PAID', ${q(bfGuestPaid)}, 'backfill@example.com', 50, 'completed', 'paid', '2026-12-01T02:00:00Z', '2026-12-01T01:55:00Z'),
      ('JL-BF-UNPAID', ${q(bfGuestUnpaidOnly)}, 'backfill@example.com', 99, 'pending_payment', 'unpaid', null, '2025-01-02T00:00:00Z'),
      ('JL-BF-BAL', ${q(bfGuestBal)}, 'backfill@example.com', 80, 'completed', 'paid', '2026-12-02T02:00:00Z', '2026-12-02T01:55:00Z');
  `);

  const backfillSql = fs.readFileSync(backfillPath, "utf8");
  const bfRun1 = psqlRaw(backfillSql);
  const bfRun2 = psqlRaw(backfillSql);
  const bfVerify = JSON.parse(
    psqlRaw(`
      select jsonb_build_object(
        'paid_merged', (select merged_into_user_id = ${q(bfReg)}::uuid from public.profiles where id = ${q(bfGuestPaid)}),
        'unpaid_skipped', (select merged_into_user_id is null and (select count(*) from public.orders where user_id = ${q(bfGuestUnpaidOnly)}) = 1 from public.profiles where id = ${q(bfGuestUnpaidOnly)}),
        'bal_unmerged', (select merged_into_user_id is null and balance = 99 from public.profiles where id = ${q(bfGuestBal)}),
        'bf_reg_orders', (select count(*) from public.orders where user_id = ${q(bfReg)}),
        'bf_reg_created', (select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') from public.profiles where id = ${q(bfReg)})
      )::text;
    `).stdout.trim()
  );
  check(
    "BACKFILL_SCRIPT_REPEATABLE_READ_IDEMPOTENT_AND_PAID_ONLY",
    bfRun1.status === 0 &&
      bfRun2.status === 0 &&
      bfVerify.paid_merged === true &&
      bfVerify.unpaid_skipped === true &&
      bfVerify.bal_unmerged === true &&
      bfVerify.bf_reg_orders === 1 &&
      bfVerify.bf_reg_created === "2026-12-01T02:00:00Z", // paid_at, NOT guest.created_at 2025-05-01
    JSON.stringify({ bfVerify, run1Err: bfRun1.stderr, run2Err: bfRun2.stderr })
  );

  console.log(`\nALL_GUEST_MERGE_PG17_CHECKS_PASSED=${passed.length}`);
} finally {
  if (started) {
    runTool("pg_ctl", ["-D", dataDir, "-m", "fast", "-w", "stop"], {
      allowFail: true,
    });
  }
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
