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

  // 1. Bootstrap realistic Supabase-compatible schema, roles, constraints, and legacy trigger
  psqlRaw(`
    do $$
    begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
    end $$;

    create extension if not exists pgcrypto;
    create schema if not exists auth;
    grant usage on schema auth to anon, authenticated, service_role;
    grant usage on schema public to anon, authenticated, service_role;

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

    -- Simulate a legacy protect_profile_sensitive_fields() that only checks auth.role() = 'service_role'
    -- to verify our RPC's sb_secret_ compatibility bridge works even before legacy trigger patching.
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
      total_amount numeric(18, 6) not null default 0,
      status text not null default 'completed',
      payment_status text not null default 'paid',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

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
      user_id uuid references auth.users(id) on delete set null
    );

    create table public.system_error_events (
      id uuid primary key default gen_random_uuid(),
      user_id uuid references auth.users(id) on delete set null,
      order_id uuid references public.orders(id) on delete set null
    );

    create table public.risk_events (
      id uuid primary key default gen_random_uuid(),
      fingerprint text not null unique,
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

  // 3. Seed comprehensive test dataset
  const regAlice = randomUUID();
  const guestAlice1 = randomUUID(); // synthetic @guest email, 2 orders
  const guestAlice2 = randomUUID(); // is_anonymous = true, 1 earlier order
  const guestAliceZeroOrder = randomUUID(); // 0-order shell from 2025 (must NOT backdate created_at)
  const guestAliceNonZeroBal = randomUUID(); // balance = 10 -> MUST skip
  const guestAlicePromoBal = randomUUID(); // promotion_balance = 5 -> MUST skip
  const guestAliceHasTx = randomUUID(); // balance = 0 but has balance_transactions -> MUST skip
  const guestAliceHasRecharge = randomUUID(); // balance = 0 but has account_recharges -> MUST skip
  const guestAliceMixedEmail = randomUUID(); // has alice + bob orders -> MUST skip
  const otherFormalUser = randomUUID(); // another formal user who typed alice email on an order -> NEVER merge!
  const unverifiedUser = randomUUID(); // email_confirmed_at IS NULL -> MUST reject
  const adminUser = randomUUID(); // role='admin' / admin_users -> MUST reject

  const ordA1 = randomUUID();
  const ordA2 = randomUUID();
  const ordA3 = randomUUID();
  const ordRegOwn = randomUUID();
  const ordBalGuest = randomUUID();
  const ordMixedA = randomUUID();
  const ordMixedB = randomUUID();
  const ordOtherFormal = randomUUID();

  psqlRaw(`
    insert into auth.users (id, email, email_confirmed_at, is_anonymous, raw_app_meta_data, raw_user_meta_data) values
      (${q(regAlice)}, 'alice@example.com', '2026-12-20T10:00:00Z', false, '{}'::jsonb, '{}'::jsonb),
      (${q(guestAlice1)}, 'guest_aaa111@guest.jianlian.shop', '2026-12-01T08:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb),
      (${q(guestAlice2)}, null, null, true, '{}'::jsonb, '{}'::jsonb),
      (${q(guestAliceZeroOrder)}, 'guest_shell00@guest.jianlian.shop', '2025-01-01T00:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{}'::jsonb),
      (${q(guestAliceNonZeroBal)}, 'guest_bal10@guest.jianlian.shop', '2026-12-03T00:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{}'::jsonb),
      (${q(guestAlicePromoBal)}, 'guest_promo5@guest.jianlian.shop', '2026-12-04T00:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{}'::jsonb),
      (${q(guestAliceHasTx)}, 'guest_tx0@guest.jianlian.shop', '2026-12-05T00:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{}'::jsonb),
      (${q(guestAliceHasRecharge)}, 'guest_rech0@guest.jianlian.shop', '2026-12-06T00:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{}'::jsonb),
      (${q(guestAliceMixedEmail)}, 'guest_mixed@guest.jianlian.shop', '2026-12-07T00:00:00Z', false, '{"is_guest":true,"contact_email":"alice@example.com"}'::jsonb, '{}'::jsonb),
      (${q(otherFormalUser)}, 'friend@example.com', '2026-11-01T00:00:00Z', false, '{}'::jsonb, '{}'::jsonb),
      (${q(unverifiedUser)}, 'unverified@example.com', null, false, '{}'::jsonb, '{}'::jsonb),
      (${q(adminUser)}, 'boss@example.com', '2026-01-01T00:00:00Z', false, '{}'::jsonb, '{}'::jsonb);

    insert into public.profiles (id, email, role, balance, promotion_balance, account_status, created_at) values
      (${q(regAlice)}, 'alice@example.com', 'user', 50, 0, 'active', '2026-12-20T10:00:00Z'),
      (${q(guestAlice1)}, 'guest_aaa111@guest.jianlian.shop', 'user', 0, 0, 'active', '2026-12-01T08:00:00Z'),
      (${q(guestAlice2)}, null, 'user', 0, 0, 'active', '2026-11-15T08:00:00Z'),
      (${q(guestAliceZeroOrder)}, 'guest_shell00@guest.jianlian.shop', 'user', 0, 0, 'active', '2025-01-01T00:00:00Z'),
      (${q(guestAliceNonZeroBal)}, 'guest_bal10@guest.jianlian.shop', 'user', 10, 0, 'active', '2026-12-03T00:00:00Z'),
      (${q(guestAlicePromoBal)}, 'guest_promo5@guest.jianlian.shop', 'user', 0, 5, 'active', '2026-12-04T00:00:00Z'),
      (${q(guestAliceHasTx)}, 'guest_tx0@guest.jianlian.shop', 'user', 0, 0, 'active', '2026-12-05T00:00:00Z'),
      (${q(guestAliceHasRecharge)}, 'guest_rech0@guest.jianlian.shop', 'user', 0, 0, 'active', '2026-12-06T00:00:00Z'),
      (${q(guestAliceMixedEmail)}, 'guest_mixed@guest.jianlian.shop', 'user', 0, 0, 'active', '2026-12-07T00:00:00Z'),
      (${q(otherFormalUser)}, 'friend@example.com', 'user', 0, 0, 'active', '2026-11-01T00:00:00Z'),
      (${q(unverifiedUser)}, 'unverified@example.com', 'user', 0, 0, 'active', '2026-12-19T00:00:00Z'),
      (${q(adminUser)}, 'boss@example.com', 'admin', 0, 0, 'active', '2026-01-01T00:00:00Z');

    insert into public.admin_users (user_id, admin_level, is_active) values (${q(adminUser)}, 'super_admin', true);

    insert into public.balance_transactions (user_id, amount) values (${q(guestAliceHasTx)}, 1);
    insert into public.account_recharges (user_id, amount) values (${q(guestAliceHasRecharge)}, 20);

    insert into public.orders (id, order_no, user_id, customer_email, total_amount, created_at) values
      (${q(ordRegOwn)}, 'JL-REG-01', ${q(regAlice)}, 'alice@example.com', 99, '2026-12-20T12:00:00Z'),
      (${q(ordA1)}, 'JL-GA1-01', ${q(guestAlice1)}, '  Alice@EXAMPLE.com ', 30, '2026-12-02T09:00:00Z'),
      (${q(ordA2)}, 'JL-GA1-02', ${q(guestAlice1)}, 'alice@example.com', 40, '2026-12-08T09:00:00Z'),
      (${q(ordA3)}, 'JL-GA2-01', ${q(guestAlice2)}, 'alice@example.com', 25, '2026-11-10T06:00:00Z'),
      (${q(ordBalGuest)}, 'JL-BAL-01', ${q(guestAliceNonZeroBal)}, 'alice@example.com', 15, '2026-12-03T05:00:00Z'),
      (${q(ordMixedA)}, 'JL-MIX-01', ${q(guestAliceMixedEmail)}, 'alice@example.com', 12, '2026-12-07T05:00:00Z'),
      (${q(ordMixedB)}, 'JL-MIX-02', ${q(guestAliceMixedEmail)}, 'bob@example.com', 18, '2026-12-07T06:00:00Z'),
      (${q(ordOtherFormal)}, 'JL-FRM-01', ${q(otherFormalUser)}, 'alice@example.com', 66, '2026-11-05T00:00:00Z');

    -- Dependent records on guestAlice1 & guestAlice2
    insert into public.order_deliveries (order_id, user_id) values (${q(ordA1)}, ${q(guestAlice1)}), (${q(ordA3)}, ${q(guestAlice2)});
    insert into public.order_payments (order_id, user_id, amount) values (${q(ordA1)}, ${q(guestAlice1)}, 30);
    insert into public.payment_sessions (session_no, business_type, business_id, user_id) values
      ('PS-ORD-A1', 'order', ${q(ordA1)}, ${q(guestAlice1)}),
      ('PS-RECH-UNTOUCHED', 'recharge', ${q(ordA1)}, ${q(guestAlice1)});
    -- Deliberate client_request_id collision between regAlice & guestAlice1 to verify unique-index safety
    insert into public.refund_requests (refund_no, order_id, user_id, client_request_id) values
      ('RF-REG-01', ${q(ordRegOwn)}, ${q(regAlice)}, 'dup-req-key'),
      ('RF-GA1-01', ${q(ordA1)}, ${q(guestAlice1)}, 'dup-req-key');
    insert into public.order_agreement_acceptances (order_id, user_id) values (${q(ordA1)}, ${q(guestAlice1)});
    insert into public.order_evidence_events (order_id, user_id) values (${q(ordA1)}, ${q(guestAlice1)});
    insert into public.coupon_redemptions (order_id, user_id) values (${q(ordA1)}, ${q(guestAlice1)});
    insert into public.api_otp_mailboxes (order_id, user_id) values (${q(ordA1)}, ${q(guestAlice1)});
    insert into public.temp_phone_activations (order_id, user_id) values (${q(ordA2)}, ${q(guestAlice1)});
    insert into public.support_tickets (user_id, order_id, subject) values (${q(guestAlice1)}, ${q(ordA1)}, 'Help');
    insert into public.site_notifications (user_id, related_id, title) values (${q(guestAlice1)}, ${q(ordA1)}, 'Delivered');
    insert into public.email_delivery_jobs (user_id) values (${q(guestAlice1)});
    insert into public.system_error_events (user_id, order_id) values (${q(guestAlice1)}, ${q(ordA1)});
    insert into public.risk_events (fingerprint, user_id) values ('fp-guest-alice-1', ${q(guestAlice1)});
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
    `update public.profiles set merged_into_user_id = ${q(regAlice)}::uuid, merged_at = now() where id = ${q(guestAlice1)}::uuid;`,
    { role: "authenticated", authUid: guestAlice1, allowFail: true }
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
    `select public.merge_same_email_guests_into_registered(${q(guestAlice1)}::uuid, 'guest_aaa111@guest.jianlian.shop');`,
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
      rejectAdminTarget.stderr.includes("GUEST_MERGE_TARGET_ADMIN_NOT_ALLOWED"),
    `unverified=${rejectUnverified.stderr} mismatch=${rejectEmailMismatch.stderr} admin=${rejectAdminTarget.stderr}`
  );

  // 6. Execute atomic merge in Supabase sb_secret_ mode (no JWT claim)
  const mergeResRaw = psql(
    `select public.merge_same_email_guests_into_registered(${q(regAlice)}::uuid, '  ALICE@Example.com  ')::text;`,
    { role: "service_role", sbSecretMode: true }
  ).stdout.trim();
  const mergeRes = JSON.parse(mergeResRaw);

  check(
    "MERGE_ZERO_BALANCE_GUESTS_AND_SKIP_RISK_ACCOUNTS",
    mergeRes.ok === true &&
      mergeRes.merged_guests === 3 &&
      mergeRes.moved_orders === 3 &&
      mergeRes.created_at_updated === true &&
      mergeRes.skipped_with_balance.length === 4 &&
      mergeRes.skipped_mixed_email.length === 1 &&
      mergeRes.moved_related.order_deliveries === 2 &&
      mergeRes.moved_related.order_payments === 1 &&
      mergeRes.moved_related.payment_sessions === 1 &&
      mergeRes.moved_related.refund_requests === 1 &&
      mergeRes.moved_related.order_agreement_acceptances === 1 &&
      mergeRes.moved_related.order_evidence_events === 1 &&
      mergeRes.moved_related.coupon_redemptions === 1 &&
      mergeRes.moved_related.api_otp_mailboxes === 1 &&
      mergeRes.moved_related.temp_phone_activations === 1 &&
      mergeRes.moved_related.support_tickets === 1 &&
      mergeRes.moved_related.site_notifications === 1 &&
      mergeRes.moved_related.email_delivery_jobs === 1 &&
      mergeRes.moved_related.system_error_events === 1 &&
      mergeRes.moved_related.risk_events === 1,
    JSON.stringify(mergeRes)
  );

  // Verify DB state post-merge
  const stateJson = psqlRaw(`
    select jsonb_build_object(
      'reg_created_at', (select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') from public.profiles where id = ${q(regAlice)}),
      'reg_balance', (select balance from public.profiles where id = ${q(regAlice)}),
      'reg_orders', (select count(*) from public.orders where user_id = ${q(regAlice)}),
      'guest1_status', (select account_status || '|' || coalesce(status_reason, '') || '|' || coalesce(merged_into_user_id::text, 'NULL') from public.profiles where id = ${q(guestAlice1)}),
      'guest2_merged', (select merged_into_user_id = ${q(regAlice)}::uuid and merged_at is not null from public.profiles where id = ${q(guestAlice2)}),
      'guest_shell_merged', (select merged_into_user_id = ${q(regAlice)}::uuid from public.profiles where id = ${q(guestAliceZeroOrder)}),
      'bal_guest_untouched', (select balance = 10 and merged_into_user_id is null and account_status = 'active' from public.profiles where id = ${q(guestAliceNonZeroBal)}),
      'bal_order_untouched', (select user_id = ${q(guestAliceNonZeroBal)}::uuid from public.orders where id = ${q(ordBalGuest)}),
      'mixed_guest_untouched', (select merged_into_user_id is null and (select count(*) from public.orders where user_id = ${q(guestAliceMixedEmail)}) = 2 from public.profiles where id = ${q(guestAliceMixedEmail)}),
      'other_formal_untouched', (select merged_into_user_id is null and (select user_id = ${q(otherFormalUser)}::uuid from public.orders where id = ${q(ordOtherFormal)}) from public.profiles where id = ${q(otherFormalUser)}),
      'recharge_session_untouched', (select user_id = ${q(guestAlice1)}::uuid from public.payment_sessions where session_no = 'PS-RECH-UNTOUCHED'),
      'refund_moved', (select user_id = ${q(regAlice)}::uuid and client_request_id is null from public.refund_requests where refund_no = 'RF-GA1-01')
    )::text;
  `).stdout.trim();
  const state = JSON.parse(stateJson);

  check(
    "DB_POST_MERGE_INVARIANTS_AND_EARLIEST_CREATED_AT",
    state.reg_created_at === "2026-11-10T06:00:00Z" &&
      Number(state.reg_balance) === 50 &&
      state.reg_orders === 4 &&
      state.guest1_status === `disabled|merged_into_registered_account|${regAlice}` &&
      state.guest2_merged === true &&
      state.guest_shell_merged === true &&
      state.bal_guest_untouched === true &&
      state.bal_order_untouched === true &&
      state.mixed_guest_untouched === true &&
      state.other_formal_untouched === true &&
      state.recharge_session_untouched === true &&
      state.refund_moved === true,
    JSON.stringify(state)
  );

  // 7. Re-calling RPC is strictly idempotent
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
      repeatRes.skipped_with_balance.length === 4,
    JSON.stringify(repeatRes)
  );

  // 8. Real concurrent double-merge race (zero deadlocks, exactly one merges)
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
    insert into public.orders (order_no, user_id, customer_email, total_amount, created_at) values
      ('JL-RACE-1', ${q(raceGuest1)}, 'race@example.com', 10, '2026-12-10T01:00:00Z'),
      ('JL-RACE-2', ${q(raceGuest1)}, 'race@example.com', 20, '2026-12-10T02:00:00Z'),
      ('JL-RACE-3', ${q(raceGuest2)}, 'race@example.com', 30, '2026-12-11T01:00:00Z');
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

  // 9. End-to-end execution of separated historical backfill SQL script (twice for idempotency)
  const bfReg = randomUUID();
  const bfGuestZero = randomUUID();
  const bfGuestBal = randomUUID();
  psqlRaw(`
    insert into auth.users (id, email, email_confirmed_at, is_anonymous, raw_app_meta_data) values
      (${q(bfReg)}, 'backfill@example.com', '2026-12-22T00:00:00Z', false, '{}'::jsonb),
      (${q(bfGuestZero)}, 'guest_bf0@guest.jianlian.shop', '2026-12-01T00:00:00Z', false, '{"is_guest":true,"contact_email":"backfill@example.com"}'::jsonb),
      (${q(bfGuestBal)}, 'guest_bfbal@guest.jianlian.shop', '2026-12-02T00:00:00Z', false, '{"is_guest":true,"contact_email":"backfill@example.com"}'::jsonb);
    insert into public.profiles (id, email, role, balance, promotion_balance, account_status, created_at) values
      (${q(bfReg)}, 'backfill@example.com', 'user', 0, 0, 'active', '2026-12-22T00:00:00Z'),
      (${q(bfGuestZero)}, 'guest_bf0@guest.jianlian.shop', 'user', 0, 0, 'active', '2026-12-01T00:00:00Z'),
      (${q(bfGuestBal)}, 'guest_bfbal@guest.jianlian.shop', 'user', 99, 0, 'active', '2026-12-02T00:00:00Z');
    insert into public.orders (order_no, user_id, customer_email, total_amount, created_at) values
      ('JL-BF-1', ${q(bfGuestZero)}, 'backfill@example.com', 50, '2026-12-01T02:00:00Z'),
      ('JL-BF-2', ${q(bfGuestBal)}, 'backfill@example.com', 80, '2026-12-02T02:00:00Z');
  `);

  const backfillSql = fs.readFileSync(backfillPath, "utf8");
  const bfRun1 = psqlRaw(backfillSql);
  const bfRun2 = psqlRaw(backfillSql);
  const bfVerify = JSON.parse(
    psqlRaw(`
      select jsonb_build_object(
        'zero_merged', (select merged_into_user_id = ${q(bfReg)}::uuid from public.profiles where id = ${q(bfGuestZero)}),
        'bal_unmerged', (select merged_into_user_id is null and balance = 99 from public.profiles where id = ${q(bfGuestBal)}),
        'bf_reg_orders', (select count(*) from public.orders where user_id = ${q(bfReg)}),
        'bf_reg_created', (select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') from public.profiles where id = ${q(bfReg)})
      )::text;
    `).stdout.trim()
  );
  check(
    "BACKFILL_SCRIPT_IDEMPOTENT_AND_FAIL_CLOSED",
    bfRun1.status === 0 &&
      bfRun2.status === 0 &&
      bfVerify.zero_merged === true &&
      bfVerify.bal_unmerged === true &&
      bfVerify.bf_reg_orders === 1 &&
      bfVerify.bf_reg_created === "2026-12-01T00:00:00Z",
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
