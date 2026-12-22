// Isolated local PostgreSQL 17 integration & concurrency test for:
//   - supabase/migrations/20261222160000_coupon_relock_on_payment_completion.sql
//   - scripts/sql/fix_JL202612090735459309_coupon_redemption.sql (dry-run on synthetic PG17 data)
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
const pgBin =
  pgBinCandidates.find((dir) =>
    fs.existsSync(path.join(dir, process.platform === "win32" ? "postgres.exe" : "postgres"))
  ) || pgBinCandidates[0];
const migrationPath = path.join(root, "supabase/migrations/20261222160000_coupon_relock_on_payment_completion.sql");
const couponsBasePath = path.join(root, "supabase/migrations/20261125030000_coupons_system.sql");
const repairScriptPath = path.join(root, "scripts/sql/fix_JL202612090735459309_coupon_redemption.sql");

const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP)$/i.test(k)),
);

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const tmpRoot = path.join(os.tmpdir(), `jianlian-coupon-relock-pg17-${runId}`);
const dataDir = path.join(tmpRoot, "data").replaceAll("\\", "/");
const logFile = path.join(tmpRoot, "postgres.log").replaceAll("\\", "/");

let port = 0;
let started = false;
const passed = [];

const q = (v) => "'" + String(v).replaceAll("'", "''") + "'";
const exe = (name) => path.join(pgBin, name + (process.platform === "win32" ? ".exe" : ""));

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

function psql(sqlText, { role = null, sbSecretMode = false, authUid = null, allowFail = false } = {}) {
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
    ["-X", "-qAt", "-w", "-h", "127.0.0.1", "-p", String(port), "-U", "coupon_test_owner", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    { input: wrapped, allowFail },
  );
}

function psqlRaw(sqlText, { allowFail = false } = {}) {
  assert.ok(started, "PG17 instance must be started");
  return runTool(
    "psql",
    ["-X", "-qAt", "-w", "-h", "127.0.0.1", "-p", String(port), "-U", "coupon_test_owner", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    { input: sqlText, allowFail },
  );
}

function psqlAsync(sqlText) {
  return new Promise((resolve) => {
    const child = cp.spawn(
      exe("psql"),
      ["-X", "-qAt", "-w", "-h", "127.0.0.1", "-p", String(port), "-U", "coupon_test_owner", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
      { env: cleanEnv, windowsHide: true },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d.toString("utf8"); });
    child.stderr.on("data", (d) => { stderr += d.toString("utf8"); });
    child.on("close", (status) => resolve({ status, stdout: stdout.trim(), stderr: stderr.trim() }));
    child.stdin.end(sqlText);
  });
}

function check(name, cond) {
  assert.ok(cond, `FAILED: ${name}`);
  passed.push(name);
  console.log(`PASS: ${name}`);
}

try {
  assert.ok(fs.existsSync(exe("postgres")), `Portable PG17 binary not found at ${pgBin}`);
  fs.mkdirSync(tmpRoot, { recursive: true });

  const srv = createServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  port = srv.address().port;
  await new Promise((r) => srv.close(r));

  runTool("initdb", ["-D", dataDir, "-U", "coupon_test_owner", "-A", "trust", "--encoding=UTF8", "--no-locale"]);
  runTool("pg_ctl", ["-D", dataDir, "-l", logFile, "-o", `-p ${port} -h 127.0.0.1 -k ""`, "-w", "start"]);
  started = true;

  // 1. Bootstrap Supabase-compatible baseline tables & pre-migration functions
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

    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    create or replace function auth.role() returns text language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), '');
    $$;

    create table public.orders (
      id uuid primary key default gen_random_uuid(),
      order_no text not null unique,
      user_id uuid not null,
      status text not null default 'pending_payment',
      payment_status text not null default 'unpaid',
      payment_method text,
      currency text not null default 'CNY',
      total_amount numeric(12,2) not null,
      payment_expires_at timestamptz,
      paid_at timestamptz,
      expired_at timestamptz,
      reservation_released_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create table public.order_payments (
      id uuid primary key default gen_random_uuid(),
      payment_no text not null unique,
      order_id uuid not null references public.orders(id) on delete cascade,
      user_id uuid not null,
      payment_method text,
      amount numeric(18,6),
      currency text,
      status text not null default 'pending',
      transaction_reference text,
      submitted_at timestamptz,
      reviewed_at timestamptz,
      business_type text,
      channel text,
      business_amount numeric(18,6),
      fee_amount numeric(18,6),
      payable_amount numeric(18,6),
      received_amount numeric(18,6),
      order_amount numeric(18,6),
      order_currency text,
      received_currency text,
      provider_trade_no text,
      paid_at timestamptz,
      callback_status text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create table public.payment_sessions (
      id uuid primary key default gen_random_uuid(),
      session_no text not null unique,
      business_type text not null,
      business_id uuid not null,
      status text not null default 'pending',
      closed_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create table public.chain_payment_sessions (
      id uuid primary key default gen_random_uuid(),
      order_id uuid not null references public.orders(id) on delete cascade,
      status text not null default 'waiting_payment'
        constraint chain_payment_sessions_status_check
        check (status in ('waiting_payment', 'submitted', 'confirmed', 'expired', 'failed')),
      submitted_tx_hash text,
      failure_reason text,
      manual_review_reason text,
      completion_error text,
      last_checked_at timestamptz,
      updated_at timestamptz not null default now()
    );

    create table public.order_status_logs (
      id uuid primary key default gen_random_uuid(),
      order_id uuid not null references public.orders(id) on delete cascade,
      from_status text,
      to_status text,
      operator_id uuid,
      operator_type text,
      note text,
      created_at timestamptz not null default now()
    );

    -- Stub pre-migration RPCs matching production signatures
    create or replace function public.release_order_inventory(p_order_id uuid, p_reason text default 'released')
    returns jsonb language plpgsql security definer set search_path = public as $$
    begin
      update public.orders set reservation_released_at = coalesce(reservation_released_at, now()) where id = p_order_id;
      return jsonb_build_object('ok', true, 'reason', p_reason);
    end;
    $$;

    create or replace function public.complete_order_payment(
      p_order_id uuid, p_session_no text, p_channel_code text, p_provider_transaction_id text,
      p_paid_amount numeric, p_currency text, p_paid_at timestamptz default now()
    ) returns jsonb language plpgsql security definer set search_path = public as $$
    begin
      return jsonb_build_object('ok', false);
    end;
    $$;
    revoke all on function public.complete_order_payment(uuid,text,text,text,numeric,text,timestamptz) from public, anon, authenticated;
    grant execute on function public.complete_order_payment(uuid,text,text,text,numeric,text,timestamptz) to service_role;

    create or replace function public.expire_unpaid_order(p_order_id uuid, p_reason text default 'payment_timeout')
    returns jsonb language plpgsql security definer set search_path = public as $$
    begin
      return jsonb_build_object('ok', false);
    end;
    $$;
    revoke all on function public.expire_unpaid_order(uuid,text) from public, anon, authenticated;
    grant execute on function public.expire_unpaid_order(uuid,text) to service_role;

    grant all on all tables in schema public to service_role;
  `);

  // Apply base coupons system migration
  psqlRaw(fs.readFileSync(couponsBasePath, "utf8"));

  // 2. Apply our forward-only migration TWICE to prove strict idempotency & ACL stability
  const migrationSql = fs.readFileSync(migrationPath, "utf8");
  psqlRaw(migrationSql);
  psqlRaw(migrationSql);
  check("MIGRATION_IDEMPOTENT_TWICE_AND_POSTCHECK_PASS", true);

  // Verify strict ACL: anon & authenticated denied; service_role allowed (including sb_secret_ mode with empty JWT role)
  const dummyOrderId = randomUUID();
  const anonComplete = psql(
    `select public.complete_order_payment(${q(dummyOrderId)}::uuid, 'S1', 'wechat', 'TX1', 10, 'CNY', now());`,
    { role: "anon", allowFail: true }
  );
  const authComplete = psql(
    `select public.complete_order_payment(${q(dummyOrderId)}::uuid, 'S1', 'wechat', 'TX1', 10, 'CNY', now());`,
    { role: "authenticated", authUid: randomUUID(), allowFail: true }
  );
  const anonExpire = psql(
    `select public.expire_unpaid_order(${q(dummyOrderId)}::uuid, 'timeout');`,
    { role: "anon", allowFail: true }
  );
  const authExpire = psql(
    `select public.expire_unpaid_order(${q(dummyOrderId)}::uuid, 'timeout');`,
    { role: "authenticated", authUid: randomUUID(), allowFail: true }
  );
  check(
    "ACL_STRICTLY_SERVICE_ROLE_ONLY",
    anonComplete.status !== 0 && authComplete.status !== 0 && anonExpire.status !== 0 && authExpire.status !== 0
  );

  // 3. Scenario A: Normal coupon order payment + idempotent repeat call
  const user1 = randomUUID();
  const orderNormal = randomUUID();
  psqlRaw(`
    insert into public.coupons(code, name, discount_amount, min_order_amount, max_uses, used_count, status)
    values ('NORMAL10', 'Normal ¥10 off', 10.00, 20.00, 1, 0, 'active');

    insert into public.orders(id, order_no, user_id, status, payment_status, payment_method, currency, total_amount, payment_expires_at)
    values (${q(orderNormal)}, 'JL_TEST_NORMAL_1', ${q(user1)}, 'pending_payment', 'unpaid', 'wechat', 'CNY', 50.00, now() + interval '15 minutes');
  `);

  const applyNormal = JSON.parse(
    psql(`select public.apply_coupon_to_order(${q(orderNormal)}::uuid, ${q(user1)}::uuid, 'NORMAL10');`, { role: "service_role", sbSecretMode: true }).stdout.trim()
  );
  assert.equal(applyNormal.ok, true);
  assert.equal(Number(applyNormal.final_amount), 40);

  // Complete in sb_secret_ mode (no request.jwt.claim.role!)
  const payNormal1 = JSON.parse(
    psql(
      `select public.complete_order_payment(${q(orderNormal)}::uuid, 'PS_NORM_1', 'wechat', 'SN_NORM_1', 40.00, 'CNY', now());`,
      { role: "service_role", sbSecretMode: true }
    ).stdout.trim()
  );
  const payNormal2 = JSON.parse(
    psql(
      `select public.complete_order_payment(${q(orderNormal)}::uuid, 'PS_NORM_1', 'wechat', 'SN_NORM_1', 40.00, 'CNY', now());`,
      { role: "service_role", sbSecretMode: true }
    ).stdout.trim()
  );
  const normalState = psqlRaw(
    `select cr.status || '|' || c.used_count || '|' || c.status || '|' || o.payment_status
     from public.orders o
     join public.coupon_redemptions cr on cr.order_id = o.id
     join public.coupons c on c.id = cr.coupon_id
     where o.id = ${q(orderNormal)};`
  ).stdout.trim();
  check(
    "SCENARIO_1_NORMAL_COUPON_PAYMENT_AND_IDEMPOTENT_REPLAY",
    payNormal1.ok === true && payNormal1.idempotent === false &&
    payNormal2.ok === true && payNormal2.idempotent === true &&
    normalState === "applied|1|exhausted|paid"
  );

  // 4. Scenario B: Expired order releases coupon -> later recovery/restore completes order -> coupon auto re-locked
  const user2 = randomUUID();
  const orderRelock = randomUUID();
  psqlRaw(`
    insert into public.coupons(code, name, discount_amount, min_order_amount, max_uses, used_count, status)
    values ('RELOCK15', 'Relock ¥15 off', 15.00, 30.00, 1, 0, 'active');

    insert into public.orders(id, order_no, user_id, status, payment_status, payment_method, currency, total_amount, payment_expires_at)
    values (${q(orderRelock)}, 'JL_TEST_RELOCK_1', ${q(user2)}, 'pending_payment', 'unpaid', 'wechat', 'CNY', 60.00, now() - interval '5 minutes');
  `);

  const applyRelock = JSON.parse(
    psql(`select public.apply_coupon_to_order(${q(orderRelock)}::uuid, ${q(user2)}::uuid, 'RELOCK15');`, { role: "service_role", sbSecretMode: true }).stdout.trim()
  );
  assert.equal(applyRelock.ok, true);

  // Expire order -> releases coupon back to used_count=0, status='active', redemption='released'
  const expRelock = JSON.parse(
    psql(`select public.expire_unpaid_order(${q(orderRelock)}::uuid, 'timeout');`, { role: "service_role", sbSecretMode: true }).stdout.trim()
  );
  assert.equal(expRelock.code, "EXPIRED");
  const afterExpireState = psqlRaw(
    `select cr.status || '|' || (cr.released_at is not null) || '|' || c.used_count || '|' || c.status
     from public.coupon_redemptions cr join public.coupons c on c.id = cr.coupon_id
     where cr.order_id = ${q(orderRelock)};`
  ).stdout.trim();
  assert.equal(afterExpireState, "released|true|0|active");

  // Simulate late payment recovery / operator restore back to pending_payment before calling complete_order_payment
  psqlRaw(`update public.orders set status = 'pending_payment', payment_status = 'unpaid' where id = ${q(orderRelock)};`);

  const completeRelock = JSON.parse(
    psql(
      `select public.complete_order_payment(${q(orderRelock)}::uuid, 'PS_RELOCK_1', 'wechat', 'SN_RELOCK_1', 45.00, 'CNY', now());`,
      { role: "service_role", sbSecretMode: true }
    ).stdout.trim()
  );
  const afterRelockState = psqlRaw(
    `select cr.status || '|' || (cr.released_at is null) || '|' || c.used_count || '|' || c.status || '|' || o.payment_status
     from public.orders o
     join public.coupon_redemptions cr on cr.order_id = o.id
     join public.coupons c on c.id = cr.coupon_id
     where o.id = ${q(orderRelock)};`
  ).stdout.trim();
  check(
    "SCENARIO_2_EXPIRED_RELEASE_THEN_RECOVERY_AUTO_RELOCKS_COUPON",
    completeRelock.ok === true && completeRelock.idempotent === false &&
    afterRelockState === "applied|true|1|exhausted|paid"
  );

  // 5. Scenario C: Released coupon already exhausted by another order -> complete_order_payment MUST ABORT (COUPON_RELOCK_EXHAUSTED)
  const user3a = randomUUID();
  const user3b = randomUUID();
  const orderStolenA = randomUUID();
  const orderStolenB = randomUUID();
  psqlRaw(`
    insert into public.coupons(code, name, discount_amount, min_order_amount, max_uses, used_count, status)
    values ('SINGLE20', 'Single-use ¥20 off', 20.00, 30.00, 1, 0, 'active');

    insert into public.orders(id, order_no, user_id, status, payment_status, payment_method, currency, total_amount, payment_expires_at)
    values
      (${q(orderStolenA)}, 'JL_TEST_STOLEN_A', ${q(user3a)}, 'pending_payment', 'unpaid', 'wechat', 'CNY', 70.00, now() - interval '5 minutes'),
      (${q(orderStolenB)}, 'JL_TEST_STOLEN_B', ${q(user3b)}, 'pending_payment', 'unpaid', 'wechat', 'CNY', 70.00, now() + interval '15 minutes');
  `);

  assert.equal(JSON.parse(psql(`select public.apply_coupon_to_order(${q(orderStolenA)}::uuid, ${q(user3a)}::uuid, 'SINGLE20');`, { role: "service_role", sbSecretMode: true }).stdout.trim()).ok, true);
  assert.equal(JSON.parse(psql(`select public.expire_unpaid_order(${q(orderStolenA)}::uuid, 'timeout');`, { role: "service_role", sbSecretMode: true }).stdout.trim()).code, "EXPIRED");
  // Order B legitimately consumes the released coupon (max_uses=1 -> exhausted)
  assert.equal(JSON.parse(psql(`select public.apply_coupon_to_order(${q(orderStolenB)}::uuid, ${q(user3b)}::uuid, 'SINGLE20');`, { role: "service_role", sbSecretMode: true }).stdout.trim()).ok, true);

  // Order A tries to recover completion -> MUST FAIL CLOSED with COUPON_RELOCK_EXHAUSTED
  psqlRaw(`update public.orders set status = 'pending_payment', payment_status = 'unpaid' where id = ${q(orderStolenA)};`);
  const stolenRes = psql(
    `select public.complete_order_payment(${q(orderStolenA)}::uuid, 'PS_STOLEN_A', 'wechat', 'SN_STOLEN_A', 50.00, 'CNY', now());`,
    { role: "service_role", sbSecretMode: true, allowFail: true }
  );
  const stolenAfter = psqlRaw(
    `select o.payment_status || '|' || cr.status || '|' || c.used_count || '|' || c.status
     from public.orders o
     join public.coupon_redemptions cr on cr.order_id = o.id
     join public.coupons c on c.id = cr.coupon_id
     where o.id = ${q(orderStolenA)};`
  ).stdout.trim();
  check(
    "SCENARIO_3_EXHAUSTED_COUPON_REJECTS_SILENT_RELOCK_AND_ROLLS_BACK",
    stolenRes.status !== 0 &&
    /COUPON_RELOCK_EXHAUSTED/.test(stolenRes.stderr) &&
    stolenAfter === "unpaid|released|1|exhausted"
  );

  // 6. Scenario D: REAL CONCURRENT RACE between Order A relock completion and Order B applying same max_uses=1 coupon
  const user4a = randomUUID();
  const user4b = randomUUID();
  const orderRaceA = randomUUID();
  const orderRaceB = randomUUID();
  psqlRaw(`
    insert into public.coupons(code, name, discount_amount, min_order_amount, max_uses, used_count, status)
    values ('RACE25', 'Race ¥25 off', 25.00, 30.00, 1, 0, 'active');

    insert into public.orders(id, order_no, user_id, status, payment_status, payment_method, currency, total_amount, payment_expires_at)
    values
      (${q(orderRaceA)}, 'JL_TEST_RACE_A', ${q(user4a)}, 'pending_payment', 'unpaid', 'wechat', 'CNY', 80.00, now() - interval '5 minutes'),
      (${q(orderRaceB)}, 'JL_TEST_RACE_B', ${q(user4b)}, 'pending_payment', 'unpaid', 'wechat', 'CNY', 80.00, now() + interval '15 minutes');
  `);
  assert.equal(JSON.parse(psql(`select public.apply_coupon_to_order(${q(orderRaceA)}::uuid, ${q(user4a)}::uuid, 'RACE25');`, { role: "service_role", sbSecretMode: true }).stdout.trim()).ok, true);
  assert.equal(JSON.parse(psql(`select public.expire_unpaid_order(${q(orderRaceA)}::uuid, 'timeout');`, { role: "service_role", sbSecretMode: true }).stdout.trim()).code, "EXPIRED");
  psqlRaw(`update public.orders set status = 'pending_payment', payment_status = 'unpaid' where id = ${q(orderRaceA)};`);

  const [raceComp, raceApply] = await Promise.all([
    psqlAsync(`begin; set local role service_role; select public.complete_order_payment(${q(orderRaceA)}::uuid, 'PS_RACE_A', 'wechat', 'SN_RACE_A', 55.00, 'CNY', now()); commit;`),
    psqlAsync(`begin; set local role service_role; select public.apply_coupon_to_order(${q(orderRaceB)}::uuid, ${q(user4b)}::uuid, 'RACE25'); commit;`),
  ]);
  const raceAOk = raceComp.status === 0;
  const raceBOk = raceApply.status === 0 && JSON.parse(raceApply.stdout).ok === true;
  const raceAppliedCount = Number(psqlRaw(
    `select count(*) from public.coupon_redemptions cr join public.coupons c on c.id = cr.coupon_id where c.code = 'RACE25' and cr.status = 'applied';`
  ).stdout.trim());
  const raceUsedCount = Number(psqlRaw(`select used_count from public.coupons where code = 'RACE25';`).stdout.trim());
  check(
    "SCENARIO_4_CONCURRENT_RELOCK_VS_APPLY_EXACTLY_ONE_WINNER",
    Number(raceAOk) + Number(raceBOk) === 1 && raceAppliedCount === 1 && raceUsedCount === 1
  );

  // 7. Scenario E: expire_unpaid_order MUST NOT release coupon when paid payment_sessions OR paid order_payments exist
  const user5 = randomUUID();
  const orderWithPaidSession = randomUUID();
  const orderWithPaidPayment = randomUUID();
  psqlRaw(`
    insert into public.coupons(code, name, discount_amount, min_order_amount, max_uses, used_count, status)
    values
      ('GUARD_PS', 'Guard PS', 5.00, 10.00, 1, 0, 'active'),
      ('GUARD_OP', 'Guard OP', 5.00, 10.00, 1, 0, 'active');

    insert into public.orders(id, order_no, user_id, status, payment_status, payment_method, currency, total_amount, payment_expires_at)
    values
      (${q(orderWithPaidSession)}, 'JL_GUARD_PS', ${q(user5)}, 'pending_payment', 'unpaid', 'wechat', 'CNY', 30.00, now() - interval '5 minutes'),
      (${q(orderWithPaidPayment)}, 'JL_GUARD_OP', ${q(user5)}, 'pending_payment', 'unpaid', 'wechat', 'CNY', 30.00, now() - interval '5 minutes');
  `);
  psql(`select public.apply_coupon_to_order(${q(orderWithPaidSession)}::uuid, ${q(user5)}::uuid, 'GUARD_PS');`, { role: "service_role", sbSecretMode: true });
  psql(`select public.apply_coupon_to_order(${q(orderWithPaidPayment)}::uuid, ${q(user5)}::uuid, 'GUARD_OP');`, { role: "service_role", sbSecretMode: true });

  psqlRaw(`
    insert into public.payment_sessions(session_no, business_type, business_id, status)
    values ('PS_PAID_GUARD', 'order', ${q(orderWithPaidSession)}, 'paid');

    insert into public.order_payments(payment_no, order_id, user_id, status, amount, currency)
    values ('OP_PAID_GUARD', ${q(orderWithPaidPayment)}, ${q(user5)}, 'paid', 25.00, 'CNY');
  `);

  const expPs = JSON.parse(psql(`select public.expire_unpaid_order(${q(orderWithPaidSession)}::uuid, 'timeout');`, { role: "service_role", sbSecretMode: true }).stdout.trim());
  const expOp = JSON.parse(psql(`select public.expire_unpaid_order(${q(orderWithPaidPayment)}::uuid, 'timeout');`, { role: "service_role", sbSecretMode: true }).stdout.trim());
  const guardStatuses = psqlRaw(
    `select string_agg(cr.coupon_code || ':' || cr.status, ',' order by cr.coupon_code)
     from public.coupon_redemptions cr where cr.coupon_code in ('GUARD_PS', 'GUARD_OP');`
  ).stdout.trim();
  check(
    "SCENARIO_5_EXPIRE_SKIPS_COUPON_RELEASE_WHEN_PAID_SESSION_OR_PAYMENT_EXISTS",
    expPs.code === "SKIPPED_SESSION_PAID" &&
    expOp.code === "SKIPPED_ORDER_PAYMENT_PAID" &&
    guardStatuses === "GUARD_OP:applied,GUARD_PS:applied"
  );

  // 8. Scenario F: Dry-run independent ops repair script fix_JL202612090735459309_coupon_redemption.sql
  const incidentOrderId = randomUUID();
  const incidentUserId = randomUUID();
  const incidentCouponId = randomUUID();
  psqlRaw(`
    insert into public.coupons(id, code, name, discount_amount, min_order_amount, max_uses, used_count, status)
    values (${q(incidentCouponId)}, 'INCIDENT10', 'Incident Coupon', 10.00, 10.00, 1, 0, 'active');

    insert into public.orders(id, order_no, user_id, status, payment_status, payment_method, currency, total_amount, coupon_code, discount_amount, original_total_amount, paid_at)
    values (${q(incidentOrderId)}, 'JL202612090735459309', ${q(incidentUserId)}, 'completed', 'paid', 'wechat', 'CNY', 38.90, 'INCIDENT10', 10.00, 48.90, now());

    insert into public.coupon_redemptions(coupon_id, coupon_code, order_id, user_id, original_amount, discount_amount, final_amount, status, released_at)
    values (${q(incidentCouponId)}, 'INCIDENT10', ${q(incidentOrderId)}, ${q(incidentUserId)}, 48.90, 10.00, 38.90, 'released', now() - interval '1 hour');
  `);

  const repairSql = fs.readFileSync(repairScriptPath, "utf8");
  // First execution repairs released -> applied & used_count 0 -> 1 (exhausted)
  psqlRaw(repairSql);
  // Second execution is idempotent no-op
  psqlRaw(repairSql);
  const incidentAfter = psqlRaw(
    `select cr.status || '|' || (cr.released_at is null) || '|' || c.used_count || '|' || c.status
     from public.coupon_redemptions cr join public.coupons c on c.id = cr.coupon_id
     where cr.order_id = ${q(incidentOrderId)};`
  ).stdout.trim();

  // Also test fail-closed abort when another order already holds an applied redemption for the same coupon
  const otherOrderId = randomUUID();
  psqlRaw(`
    update public.coupon_redemptions set status = 'released', released_at = now() where order_id = ${q(incidentOrderId)};
    update public.coupons set used_count = 1, status = 'exhausted' where id = ${q(incidentCouponId)};
    insert into public.orders(id, order_no, user_id, status, payment_status, payment_method, currency, total_amount)
    values (${q(otherOrderId)}, 'JL_OTHER_ORDER', ${q(randomUUID())}, 'paid', 'paid', 'alipay', 'CNY', 50.00);
    insert into public.coupon_redemptions(coupon_id, coupon_code, order_id, user_id, original_amount, discount_amount, final_amount, status)
    values (${q(incidentCouponId)}, 'INCIDENT10', ${q(otherOrderId)}, ${q(randomUUID())}, 60.00, 10.00, 50.00, 'applied');
  `);
  const repairConflict = psqlRaw(repairSql, { allowFail: true });
  check(
    "SCENARIO_6_INCIDENT_REPAIR_SCRIPT_REPAIRS_IDEMPOTENTLY_AND_FAILS_CLOSED_ON_SECOND_REDEMPTION",
    incidentAfter === "applied|true|1|exhausted" &&
    repairConflict.status !== 0 &&
    /REPAIR_ABORTED_COUPON_REDEEMED_BY_OTHER_ORDER/.test(repairConflict.stderr)
  );

  console.log(`\nALL_COUPON_RELOCK_PG17_CHECKS_PASSED=${passed.length}`);
} finally {
  if (started) {
    runTool("pg_ctl", ["-D", dataDir, "-m", "fast", "-w", "stop"], { allowFail: true });
  }
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
