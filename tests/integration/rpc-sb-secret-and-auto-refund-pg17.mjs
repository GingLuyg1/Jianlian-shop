// Isolated local PostgreSQL 17 integration & idempotency test for:
//   supabase/migrations/20261217140000_rpc_sb_secret_and_auto_refund_hardening.sql
// Never reads .env, auth sessions, or production/test cloud databases.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import cp from "node:child_process";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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

const migrationPath = path.join(
  root,
  "supabase/migrations/20261217140000_rpc_sb_secret_and_auto_refund_hardening.sql",
);
const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP)$/i.test(k)),
);

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const tmpRoot = path.join(os.tmpdir(), `jianlian-rpc-hardening-pg17-${runId}`);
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
    timeout: 45_000,
    maxBuffer: 8 * 1024 ** 2,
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
    ["-X", "-qAt", "-w", "-h", "127.0.0.1", "-p", String(port), "-U", "rpc_test_owner", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    { input: sqlText, allowFail },
  );
}

function psqlAs(sqlText, { role = "service_role", sbSecretMode = true, allowFail = false } = {}) {
  const lines = ["begin;", "set local statement_timeout = '10s';", `set local role ${role};`];
  if (!sbSecretMode) {
    lines.push(`set local "request.jwt.claim.role" = ${q(role)};`);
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

  runTool("initdb", ["-D", dataDir, "-U", "rpc_test_owner", "-A", "trust", "--encoding=UTF8", "--no-locale"]);
  runTool("pg_ctl", ["-D", dataDir, "-l", logFile, "-o", `-p ${port} -h 127.0.0.1 -k ""`, "-w", "start"]);
  started = true;

  // 1. Bootstrap minimal Supabase-compatible schema.
  // CRITICAL: auth.role() ONLY reads request.jwt.claim.role (matching real Supabase sb_secret_ behavior where
  // PostgREST sets session role='service_role' with NO JWT claim, causing legacy auth.role() = ''!).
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
      email text
    );

    create or replace function auth.role() returns text language sql stable as $$
      select nullif(current_setting('request.jwt.claim.role', true), '');
    $$;

    create table public.profiles (
      id uuid primary key references auth.users(id) on delete cascade,
      email text,
      role text not null default 'user',
      balance numeric(18, 6) not null default 0,
      promotion_balance numeric(18, 6) not null default 0,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create or replace function public.is_admin(p_uid uuid) returns boolean language sql stable as $$
      select exists (select 1 from public.profiles where id = p_uid and role in ('admin', 'super_admin'));
    $$;

    create or replace function public.is_super_admin(p_uid uuid) returns boolean language sql stable as $$
      select exists (select 1 from public.profiles where id = p_uid and role = 'super_admin');
    $$;

    create table public.orders (
      id uuid primary key default gen_random_uuid(),
      order_no text not null unique,
      user_id uuid references auth.users(id),
      status text not null default 'paid',
      payment_status text not null default 'paid',
      total_amount numeric(18, 6) not null default 0,
      addon_amount numeric(12, 2) not null default 0,
      refunded_amount numeric(18, 6) not null default 0,
      refund_status text not null default 'none',
      currency text not null default 'CNY',
      admin_note text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create table public.refund_requests (
      id uuid primary key default gen_random_uuid(),
      refund_no text not null unique,
      order_id uuid not null references public.orders(id),
      user_id uuid not null references auth.users(id),
      request_type text not null default 'refund',
      reason_code text not null default 'other',
      reason_detail text,
      requested_amount numeric(18, 6) not null,
      approved_amount numeric(18, 6),
      currency text not null default 'CNY',
      status text not null default 'requested',
      refund_method text not null default 'balance',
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
    create unique index refund_requests_user_client_request_unique
      on public.refund_requests(user_id, client_request_id) where client_request_id is not null;

    create table public.refund_status_logs (
      id uuid primary key default gen_random_uuid(),
      refund_id uuid not null references public.refund_requests(id),
      order_id uuid not null references public.orders(id),
      from_status text,
      to_status text not null,
      operator_id uuid,
      operator_type text not null,
      note text,
      created_at timestamptz not null default now()
    );

    create table public.balance_transactions (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users(id),
      transaction_no text not null unique,
      business_type text not null,
      business_id text not null,
      direction text not null,
      amount numeric(18, 6) not null,
      balance_before numeric(18, 6),
      balance_after numeric(18, 6),
      currency text not null default 'CNY',
      status text not null default 'completed',
      remark text,
      metadata jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create unique index balance_transactions_business_unique
      on public.balance_transactions(business_type, business_id) where status = 'completed';

    create table public.referral_commissions (
      id uuid primary key default gen_random_uuid(),
      order_id uuid references public.orders(id),
      referrer_id uuid not null references auth.users(id),
      commission_amount numeric(12, 2) not null,
      status text not null default 'pending',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create table public.legal_documents (
      id uuid primary key default gen_random_uuid(),
      document_type text not null,
      version text not null,
      status text not null default 'draft',
      published_at timestamptz,
      published_by uuid,
      publish_reason text,
      effective_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create table public.account_recharges (
      id uuid primary key default gen_random_uuid(),
      recharge_no text not null unique,
      user_id uuid not null references auth.users(id),
      provider text,
      channel_code text,
      currency text not null default 'CNY',
      amount numeric(18, 6) not null default 0,
      requested_amount numeric(18, 6) not null default 0,
      fee_amount numeric(18, 6),
      payable_amount numeric(18, 6) not null default 0,
      received_amount numeric(18, 6) not null default 0,
      credited_amount numeric(18, 6) not null default 0,
      status text not null default 'expired',
      provider_trade_no text,
      paid_at timestamptz,
      completed_at timestamptz,
      expires_at timestamptz,
      reviewed_at timestamptz,
      reviewed_by uuid,
      review_reason text,
      exception_type text,
      callback_status text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create unique index account_recharges_provider_trade_no_unique
      on public.account_recharges(provider_trade_no) where provider_trade_no is not null;

    create table public.payment_sessions (
      id uuid primary key default gen_random_uuid(),
      session_no text not null unique,
      business_type text not null,
      business_id uuid not null,
      business_no text,
      user_id uuid not null references auth.users(id),
      provider text,
      channel_code text,
      currency text not null default 'CNY',
      fee_amount numeric(18, 6),
      payable_amount numeric(18, 6) not null default 0,
      status text not null default 'expired',
      provider_order_no text,
      provider_transaction_id text,
      expires_at timestamptz,
      paid_at timestamptz,
      reconcile_status text,
      last_error text,
      last_synced_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create unique index payment_sessions_provider_order_unique
      on public.payment_sessions(provider, provider_order_no) where provider_order_no is not null;
    create unique index payment_sessions_provider_transaction_unique
      on public.payment_sessions(provider, provider_transaction_id) where provider_transaction_id is not null;

    create table public.recharge_review_events (
      id uuid primary key default gen_random_uuid(),
      recharge_id uuid not null references public.account_recharges(id),
      recharge_no text not null,
      actor_user_id uuid,
      actor_type text not null,
      action text not null,
      from_status text,
      to_status text,
      reason text,
      request_id text,
      metadata jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now()
    );

    grant all on all tables in schema public to service_role;
  `);

  // 2. Apply our forward-only migration TWICE to verify strict idempotency
  const migrationSql = fs.readFileSync(migrationPath, "utf8");
  psqlRaw(migrationSql);
  psqlRaw(migrationSql);
  check("MIGRATION_IDEMPOTENT_TWICE", true);

  // 3. Verify SECURITY DEFINER, search_path, and strict service_role-only ACLs on all 3 functions
  const metaOut = psqlRaw(`
    select
      p.proname,
      p.prosecdef,
      coalesce(array_to_string(p.proconfig, ','), ''),
      has_function_privilege('public', p.oid, 'EXECUTE'),
      has_function_privilege('anon', p.oid, 'EXECUTE'),
      has_function_privilege('authenticated', p.oid, 'EXECUTE'),
      has_function_privilege('service_role', p.oid, 'EXECUTE')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'system_auto_refund_order_to_balance',
        'publish_legal_document_atomic',
        'complete_account_recharge_late_payment_manual_v1'
      )
    order by p.proname;
  `).stdout.trim().split(/\r?\n/);

  assert.equal(metaOut.length, 3);
  for (const line of metaOut) {
    const [name, secdef, config, pubExec, anonExec, authExec, svcExec] = line.split("|");
    assert.equal(secdef, "t", `${name} must be SECURITY DEFINER`);
    assert.equal(pubExec, "f", `${name} PUBLIC execute must be revoked`);
    assert.equal(anonExec, "f", `${name} anon execute must be revoked`);
    assert.equal(authExec, "f", `${name} authenticated execute must be revoked`);
    assert.equal(svcExec, "t", `${name} service_role execute must be granted`);
    if (name === "system_auto_refund_order_to_balance") {
      assert.equal(config, "search_path=public");
    } else {
      assert.equal(config, "search_path=pg_catalog, public");
    }
  }
  check("ALL_THREE_RPC_SECURITY_DEFINER_SEARCH_PATH_AND_ACL_PRESERVED", true);

  // Seed test users & records
  const buyerId = randomUUID();
  const guestId = randomUUID();
  const superAdminId = randomUUID();
  const regularAdminId = randomUUID();
  const orderWithAddonId = randomUUID();
  const guestOrderId = randomUUID();
  const legalDraftId = randomUUID();
  const legalPublishedId = randomUUID();
  const rechargeId = randomUUID();
  const sessionId = randomUUID();

  psqlRaw(`
    insert into auth.users(id, email) values
      (${q(buyerId)}, 'realbuyer@example.com'),
      (${q(guestId)}, 'shared-pool@guest.jianlian.shop'),
      (${q(superAdminId)}, 'super@jianlian.shop'),
      (${q(regularAdminId)}, 'ops@jianlian.shop');

    insert into public.profiles(id, email, role, balance) values
      (${q(buyerId)}, 'realbuyer@example.com', 'user', 20.00),
      (${q(guestId)}, 'shared-pool@guest.jianlian.shop', 'user', 0.00),
      (${q(superAdminId)}, 'super@jianlian.shop', 'super_admin', 0.00),
      (${q(regularAdminId)}, 'ops@jianlian.shop', 'admin', 0.00);

    -- Order: total 115.00 (product 100.00 + non-refundable addon 15.00)
    insert into public.orders(id, order_no, user_id, status, payment_status, total_amount, addon_amount, refunded_amount, refund_status, currency)
    values
      (${q(orderWithAddonId)}, 'JL_TEST_ADDON_01', ${q(buyerId)}, 'paid', 'paid', 115.00, 15.00, 0, 'none', 'CNY'),
      (${q(guestOrderId)}, 'JL_TEST_GUEST_01', ${q(guestId)}, 'paid', 'paid', 50.00, 0.00, 0, 'none', 'CNY');

    insert into public.legal_documents(id, document_type, version, status) values
      (${q(legalPublishedId)}, 'terms', 'v1', 'published'),
      (${q(legalDraftId)}, 'terms', 'v2', 'draft');

    insert into public.account_recharges(
      id, recharge_no, user_id, provider, channel_code, currency,
      amount, requested_amount, fee_amount, payable_amount, received_amount, credited_amount,
      status, created_at, expires_at
    ) values (
      ${q(rechargeId)}, 'RC_TEST_LATE_01', ${q(buyerId)}, 'snpay', 'alipay_invoice', 'CNY',
      100.00, 100.00, 5.00, 105.00, 0, 0,
      'expired', now() - interval '30 minutes', now() - interval '15 minutes'
    );

    insert into public.payment_sessions(
      id, session_no, business_type, business_id, business_no, user_id,
      provider, channel_code, currency, fee_amount, payable_amount, status,
      provider_order_no, created_at, expires_at
    ) values (
      ${q(sessionId)}, 'PS_TEST_LATE_01', 'recharge', ${q(rechargeId)}, 'RC_TEST_LATE_01', ${q(buyerId)},
      'snpay', 'alipay_invoice', 'CNY', 5.00, 105.00, 'expired',
      'SNPAY_ORD_999', now() - interval '30 minutes', now() - interval '15 minutes'
    );
  `);

  // 4. Test system_auto_refund_order_to_balance under sb_secret_ (NO jwt claim!) + addon_amount deduction
  const refundResRaw = psqlAs(`
    select public.system_auto_refund_order_to_balance(
      ${q(orderWithAddonId)}::uuid,
      115.00,
      '上游缺货自动退',
      'REQ-ADDON-CAP-1',
      '缺货已自动退款'
    );
  `, { role: "service_role", sbSecretMode: true }).stdout.trim();
  const refundRes = JSON.parse(refundResRaw);
  assert.equal(refundRes.ok, true);
  assert.equal(refundRes.idempotent, false);
  assert.equal(Number(refundRes.refund_amount), 100, "Must exclude 15.00 addon_amount and refund only 100.00 product net");
  assert.equal(refundRes.fully_refunded, true, "Refunding 100% of product net (100.00) must mark full refund");
  assert.equal(Number(refundRes.balance_after), 120);
  check("AUTO_REFUND_SB_SECRET_AND_ADDON_DEDUCTION", true);

  // Idempotent replay
  const refundReplay = JSON.parse(
    psqlAs(`
      select public.system_auto_refund_order_to_balance(
        ${q(orderWithAddonId)}::uuid, 115.00, 'dup', 'REQ-ADDON-CAP-1', null
      );
    `, { role: "service_role", sbSecretMode: true }).stdout.trim(),
  );
  assert.equal(refundReplay.ok, true);
  assert.equal(refundReplay.idempotent, true);
  check("AUTO_REFUND_IDEMPOTENT_REPLAY", true);

  // 5. Test guest account (@guest.jianlian.shop) blocked with zero balance mutation
  const guestFail = psqlAs(`
    select public.system_auto_refund_order_to_balance(
      ${q(guestOrderId)}::uuid, 50.00, 'guest test', 'REQ-GUEST-1', null
    );
  `, { role: "service_role", sbSecretMode: true, allowFail: true });
  assert.notEqual(guestFail.status, 0);
  assert.match(guestFail.stderr, /REFUND_GUEST_USER_NOT_ALLOWED/);
  const guestBal = Number(psqlRaw(`select balance from public.profiles where id = ${q(guestId)};`).stdout.trim());
  assert.equal(guestBal, 0);
  check("AUTO_REFUND_BLOCKS_GUEST_POOL_ACCOUNT", true);

  // 6. Test publish_legal_document_atomic under sb_secret_ mode
  const legalNonSuper = psqlAs(`
    select public.publish_legal_document_atomic(${q(legalDraftId)}::uuid, ${q(regularAdminId)}::uuid, 'ops try');
  `, { role: "service_role", sbSecretMode: true, allowFail: true });
  assert.notEqual(legalNonSuper.status, 0);
  assert.match(legalNonSuper.stderr, /LEGAL_PUBLISH_SUPER_ADMIN_REQUIRED/);

  const legalOk = JSON.parse(
    psqlAs(`
      select public.publish_legal_document_atomic(${q(legalDraftId)}::uuid, ${q(superAdminId)}::uuid, 'v2 release');
    `, { role: "service_role", sbSecretMode: true }).stdout.trim(),
  );
  assert.equal(legalOk.status, "published");
  assert.equal(legalOk.id, legalDraftId);
  check("PUBLISH_LEGAL_SB_SECRET_AND_SUPER_ADMIN_GUARD", true);

  // 7. Test complete_account_recharge_late_payment_manual_v1 under sb_secret_ mode (alipay_invoice 5% fee, principal-only credit)
  const timesRow = psqlRaw(`
    select r.created_at, r.expires_at, s.created_at, s.expires_at
    from public.account_recharges r, public.payment_sessions s
    where r.id = ${q(rechargeId)} and s.id = ${q(sessionId)};
  `).stdout.trim().split("|");
  const [rCreated, rExpires, sCreated, sExpires] = timesRow;

  const lateOk = JSON.parse(
    psqlAs(`
      select public.complete_account_recharge_late_payment_manual_v1(
        ${q(rechargeId)}::uuid,
        ${q(sessionId)}::uuid,
        ${q(buyerId)}::uuid,
        'PS_TEST_LATE_01',
        'SNPAY_ORD_999',
        100.00,
        now() - interval '5 minutes',
        ${q(rCreated)}::timestamptz,
        ${q(rExpires)}::timestamptz,
        ${q(sCreated)}::timestamptz,
        ${q(sExpires)}::timestamptz,
        ${q(regularAdminId)}::uuid,
        'Verified SNPAY late payment receipt',
        'REQ-LATE-01'
      );
    `, { role: "service_role", sbSecretMode: true }).stdout.trim(),
  );
  assert.equal(lateOk.ok, true);
  assert.equal(lateOk.idempotent, false);

  const buyerBalAfter = Number(psqlRaw(`select balance from public.profiles where id = ${q(buyerId)};`).stdout.trim());
  assert.equal(buyerBalAfter, 220, "Must credit ONLY 100.00 principal (120 + 100 = 220), never the 5.00 site fee");
  check("LATE_PAYMENT_SB_SECRET_PRINCIPAL_ONLY_CREDIT", true);

  // 8. Verify authenticated / anon cannot execute any of the 3 RPCs
  for (const role of ["anon", "authenticated"]) {
    const deny = psqlAs(`
      select public.system_auto_refund_order_to_balance(${q(orderWithAddonId)}::uuid, 1, 'x', 'x', null);
    `, { role, sbSecretMode: false, allowFail: true });
    assert.notEqual(deny.status, 0);
  }
  check("ANON_AND_AUTHENTICATED_EXECUTE_DENIED", true);

  console.log(`ALL_PG17_CHECKS_PASSED=${passed.length}`);
} finally {
  if (started) {
    try {
      runTool("pg_ctl", ["-D", dataDir, "-m", "immediate", "stop"], { allowFail: true });
    } catch {}
  }
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {}
}
