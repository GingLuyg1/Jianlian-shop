// Isolated local PostgreSQL 17 integration & concurrency test for
// supabase/migrations/20261216210000_xilu_eco_balance_transfer_out.sql
// Never reads .env, auth sessions, or production/test cloud databases.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import cp from "node:child_process";
import assert from "node:assert/strict";
import { randomUUID, generateKeyPairSync } from "node:crypto";
import { createServer } from "node:net";

import {
  buildSourceFreezeProofMessage,
  generateEcoNonce,
  generateTransferId,
  sha256LowerHex,
  signEd25519Base64,
} from "../../lib/eco-transfer/protocol.mjs";

const root = process.cwd();
const pgBin = process.env.JIANLIAN_TEST_PG_BIN || "D:/Jianlian/_bitrefill_v13_local_pg/portable/pgsql/bin";
const migrationPath = path.join(root, "supabase/migrations/20261216210000_xilu_eco_balance_transfer_out.sql");
const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP)$/i.test(k)),
);

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const tmpRoot = path.join(os.tmpdir(), `jianlian-eco-pg17-${runId}`);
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
    ["-X", "-qAt", "-w", "-h", "127.0.0.1", "-p", String(port), "-U", "eco_test_owner", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    { input: wrapped, allowFail },
  );
}

function psqlRaw(sqlText, { allowFail = false } = {}) {
  assert.ok(started, "PG17 instance must be started");
  return runTool(
    "psql",
    ["-X", "-qAt", "-w", "-h", "127.0.0.1", "-p", String(port), "-U", "eco_test_owner", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
    { input: sqlText, allowFail },
  );
}

function psqlAsync(sqlText) {
  return new Promise((resolve) => {
    const child = cp.spawn(
      exe("psql"),
      ["-X", "-qAt", "-w", "-h", "127.0.0.1", "-p", String(port), "-U", "eco_test_owner", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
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

const { privateKey: jlPrivKey } = generateKeyPairSync("ed25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

function makeSignedFreezeArgs({ userId, email, targetSite = "weavetok", fundSource = "paid_balance", amountCents }) {
  const transferId = generateTransferId(targetSite);
  const normalizedEmail = email.trim().toLowerCase();
  const emailSha256 = sha256LowerHex(normalizedEmail);
  const frozenAt = Math.floor(Date.now() / 1000);
  const expiresAt = frozenAt + 86400;
  const msg = buildSourceFreezeProofMessage({
    transferId,
    targetSite,
    emailSha256,
    amountCents,
    frozenAt,
    expiresAt,
  });
  const proof = signEd25519Base64(msg, jlPrivKey);
  return { transferId, userId, normalizedEmail, emailSha256, targetSite, fundSource, amountCents, frozenAt, expiresAt, proof };
}

function callCreateSql(a, { sbSecretMode = true } = {}) {
  const roleLine = sbSecretMode
    ? "set local role service_role;"
    : "set local role service_role; select set_config('request.jwt.claim.role', 'service_role', true);";
  return `
    begin;
    ${roleLine}
    select public.create_eco_transfer_out_atomic(
      p_transfer_id => ${q(a.transferId)},
      p_user_id => ${q(a.userId)}::uuid,
      p_normalized_email => ${q(a.normalizedEmail)},
      p_email_sha256 => ${q(a.emailSha256)},
      p_target_site => ${q(a.targetSite)},
      p_fund_source => ${q(a.fundSource)},
      p_amount_cents => ${a.amountCents}::bigint,
      p_frozen_at_unix => ${a.frozenAt}::bigint,
      p_expires_at_unix => ${a.expiresAt}::bigint,
      p_source_freeze_proof => ${q(a.proof)},
      p_metadata => '{}'::jsonb
    );
    commit;
  `;
}

try {
  assert.ok(fs.existsSync(exe("postgres")), `Portable PG17 binary not found at ${pgBin}`);
  fs.mkdirSync(tmpRoot, { recursive: true });

  const srv = createServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  port = srv.address().port;
  await new Promise((r) => srv.close(r));

  runTool("initdb", ["-D", dataDir, "-U", "eco_test_owner", "-A", "trust", "--encoding=UTF8", "--no-locale"]);
  runTool("pg_ctl", ["-D", dataDir, "-l", logFile, "-o", `-p ${port} -h 127.0.0.1 -k ""`, "-w", "start"]);
  started = true;

  // 1. Bootstrap minimal Supabase-compatible baseline schema & roles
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
      email_confirmed_at timestamptz
    );

    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    create or replace function auth.role() returns text language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), current_setting('role', true));
    $$;

    create table public.profiles (
      id uuid primary key references auth.users(id) on delete cascade,
      email text,
      balance numeric(18, 6) not null default 0,
      promotion_balance numeric(18, 6) not null default 0,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create table public.balance_transactions (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users(id) on delete cascade,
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
      updated_at timestamptz not null default now(),
      constraint balance_transactions_business_type_check
        check (business_type in ('account_recharge','order_payment','admin_adjustment','refund','promotion','system')),
      constraint balance_transactions_direction_check check (direction in ('credit','debit')),
      constraint balance_transactions_status_check check (status in ('pending','completed','failed','cancelled')),
      constraint balance_transactions_amount_positive_check check (amount > 0)
    );
    create unique index balance_transactions_business_unique
      on public.balance_transactions(business_type, business_id) where status = 'completed';

    create table public.referral_commissions (
      id uuid primary key default gen_random_uuid(),
      referrer_id uuid not null references auth.users(id) on delete cascade,
      commission_amount numeric(12, 2) not null,
      status text not null default 'pending',
      available_at timestamptz,
      withdrawn_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    grant all on all tables in schema public to service_role;
  `);

  // 2. Apply our real forward-only migration TWICE to verify strict idempotency
  const migrationSql = fs.readFileSync(migrationPath, "utf8");
  psqlRaw(migrationSql);
  psqlRaw(migrationSql);
  check("MIGRATION_IDEMPOTENT_TWICE", true);

  // Verify NO inbound table or credit RPC exists in catalog
  const inboundCount = psqlRaw(`
    select count(*) from (
      select tablename as obj from pg_tables where schemaname = 'public' and tablename ilike '%eco_transfer_in%'
      union all
      select proname as obj from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and proname ilike '%credit_eco_transfer%'
    ) t;
  `).stdout.trim();
  check("ZERO_INBOUND_OBJECTS_IN_PG", inboundCount === "0");

  // Seed synthetic test users
  const userA = randomUUID(); // clean paid + admin compensation
  const userB = randomUUID(); // matured + frozen referral commissions
  const userC = randomUUID(); // 72h email change cooldown
  const userD = randomUUID(); // concurrency race test

  psqlRaw(`
    insert into auth.users(id, email, email_confirmed_at) values
      (${q(userA)}, 'alice@example.com', now()),
      (${q(userB)}, 'bob@example.com', now()),
      (${q(userC)}, 'carol@example.com', now()),
      (${q(userD)}, 'dave@example.com', now());

    insert into public.profiles(id, email, balance, promotion_balance, email_changed_at) values
      (${q(userA)}, 'alice@example.com', 150.00, 0, null),
      (${q(userB)}, 'bob@example.com', 0.00, 0, null),
      (${q(userC)}, 'carol@example.com', 100.00, 0, now() - interval '12 hours'),
      (${q(userD)}, 'dave@example.com', 100.00, 0, null);

    -- Alice: 100 real recharge + 50 manual admin_adjustment (only 100 transferable!)
    insert into public.balance_transactions(user_id, transaction_no, business_type, business_id, direction, amount, balance_before, balance_after, currency, status) values
      (${q(userA)}, 'BT_A_1', 'account_recharge', 'RC-A-1', 'credit', 100.00, 0, 100.00, 'CNY', 'completed'),
      (${q(userA)}, 'BT_A_2', 'admin_adjustment', 'ADM-A-1', 'credit', 50.00, 100.00, 150.00, 'CNY', 'completed'),
      (${q(userC)}, 'BT_C_1', 'account_recharge', 'RC-C-1', 'credit', 100.00, 0, 100.00, 'CNY', 'completed'),
      (${q(userD)}, 'BT_D_1', 'account_recharge', 'RC-D-1', 'credit', 100.00, 0, 100.00, 'CNY', 'completed');

    -- Bob: 30.00 matured (pending with available_at <= now()) + 25.00 still frozen (72h not elapsed)
    insert into public.referral_commissions(referrer_id, commission_amount, status, available_at) values
      (${q(userB)}, 12.50, 'pending', now() - interval '2 hours'),
      (${q(userB)}, 17.50, 'pending', now() - interval '1 hour'),
      (${q(userB)}, 25.00, 'pending', now() + interval '48 hours');
  `);

  // 3. ACL & RLS checks: anon and authenticated cannot execute RPCs or write tables
  const anonRpc = psql(`select public.get_eco_transfer_out_eligibility(${q(userA)}::uuid);`, { role: "anon", allowFail: true });
  const authRpc = psql(`select public.get_eco_transfer_out_eligibility(${q(userA)}::uuid);`, { role: "authenticated", authUid: userA, allowFail: true });
  const authOtpRead = psql(`select count(*) from public.eco_transfer_otps;`, { role: "authenticated", authUid: userA, allowFail: true });
  const authNonceRead = psql(`select count(*) from public.eco_internal_nonces;`, { role: "authenticated", authUid: userA, allowFail: true });
  check("ACL_DENY_ANON_AND_AUTHENTICATED_RPCS_AND_SECRET_TABLES",
    anonRpc.status !== 0 && authRpc.status !== 0 && authOtpRead.status !== 0 && authNonceRead.status !== 0);

  // 4. sb_secret_ mode (SET LOCAL ROLE service_role without request.jwt.claim.role) + admin_adjustment exclusion
  const eligARaw = psql(`select public.get_eco_transfer_out_eligibility(${q(userA)}::uuid);`, { role: "service_role", sbSecretMode: true }).stdout.trim();
  const eligA = JSON.parse(eligARaw);
  check("SB_SECRET_ELIGIBILITY_EXCLUDES_ADMIN_ADJUSTMENT",
    eligA.paid_transferable_cents === 10000 && Number(eligA.profile_balance_cny) === 150);

  // Attempt to transfer 120.00 from Alice (exceeds 100.00 clean paid balance even though profile.balance=150) => MUST FAIL
  const overCleanArgs = makeSignedFreezeArgs({ userId: userA, email: "alice@example.com", targetSite: "weavetok", fundSource: "paid_balance", amountCents: 12000 });
  const overCleanRes = psqlRaw(callCreateSql(overCleanArgs, { sbSecretMode: true }), { allowFail: true });
  check("REJECT_ADMIN_ADJUSTMENT_CASHOUT", overCleanRes.status !== 0 && /INSUFFICIENT_MATURED_FUNDS/.test(overCleanRes.stderr));

  // 5. Plan A: matured_commission auto-matures 30.00 pending commissions, settles to main balance, then debits 20.00 leaving 10.00
  const eligBRaw = psql(`select public.get_eco_transfer_out_eligibility(${q(userB)}::uuid);`, { role: "service_role", sbSecretMode: true }).stdout.trim();
  const eligB = JSON.parse(eligBRaw);
  check("COMMISSION_72H_SPLIT_ACCURATE", eligB.matured_commission_cents === 3000 && eligB.frozen_commission_cents === 2500);

  // Try transferring 35.00 from Bob (only 30.00 matured; 25.00 still frozen) => MUST FAIL
  const bobOver = makeSignedFreezeArgs({ userId: userB, email: "bob@example.com", targetSite: "naifuair", fundSource: "matured_commission", amountCents: 3500 });
  const bobOverRes = psqlRaw(callCreateSql(bobOver, { sbSecretMode: true }), { allowFail: true });
  check("REJECT_FROZEN_72H_COMMISSION", bobOverRes.status !== 0 && /INSUFFICIENT_MATURED_FUNDS/.test(bobOverRes.stderr));

  // Valid 20.00 transfer from Bob matured_commission => succeeds, settles 30.00, debits 20.00, leaves 10.00
  const bobOk = makeSignedFreezeArgs({ userId: userB, email: "bob@example.com", targetSite: "naifuair", fundSource: "matured_commission", amountCents: 2000 });
  const bobOkRes = psqlRaw(callCreateSql(bobOk, { sbSecretMode: true }));
  const bobJson = JSON.parse(bobOkRes.stdout.trim());
  const bobLedger = psqlRaw(`select business_type || ':' || direction || ':' || amount::numeric(12,2) || ':' || balance_before::numeric(12,2) || '->' || balance_after::numeric(12,2) from public.balance_transactions where user_id = ${q(userB)} order by created_at asc, id asc;`)
    .stdout.trim()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  check("PLAN_A_MATURED_COMMISSION_SETTLE_AND_DEBIT_CONTINUOUS",
    bobJson.ok === true &&
    Number(bobJson.balance_after) === 10 &&
    bobLedger.length === 2 &&
    bobLedger[0] === "promotion:credit:30.00:0.00->30.00" &&
    bobLedger[1] === "eco_transfer_out:debit:20.00:30.00->10.00");

  // Verify RLS: Bob can read his own eco_transfer_out row, Alice sees 0 rows
  const bobOwnCount = psql(`select count(*) from public.eco_transfer_out;`, { role: "authenticated", authUid: userB }).stdout.trim();
  const aliceOwnCount = psql(`select count(*) from public.eco_transfer_out;`, { role: "authenticated", authUid: userA }).stdout.trim();
  check("RLS_OWNERSHIP_ISOLATION_ON_ECO_TRANSFER_OUT", bobOwnCount === "1" && aliceOwnCount === "0");

  // 6. 72h email change cooldown rejects Carol
  const carolArgs = makeSignedFreezeArgs({ userId: userC, email: "carol@example.com", targetSite: "weavetok", fundSource: "paid_balance", amountCents: 1000 });
  const carolRes = psqlRaw(callCreateSql(carolArgs, { sbSecretMode: true }), { allowFail: true });
  check("REJECT_EMAIL_CHANGE_72H_COOLDOWN", carolRes.status !== 0 && /EMAIL_CHANGE_COOLDOWN/.test(carolRes.stderr));

  // 7. One-way valve & range bounds enforced at DB level
  const badTargetRes = psqlRaw(`
    begin; set local role service_role;
    select public.create_eco_transfer_out_atomic('eco_jl_wt_0123456789abcdef0123', ${q(userA)}::uuid, 'alice@example.com', ${q(sha256LowerHex("alice@example.com"))}, 'jianlian', 'paid_balance', 1000, 1797420000, 1797506400, 'dummy', '{}'::jsonb);
    commit;
  `, { allowFail: true });
  const badAmountRes = psqlRaw(`
    begin; set local role service_role;
    select public.create_eco_transfer_out_atomic('eco_jl_wt_0123456789abcdef0123', ${q(userA)}::uuid, 'alice@example.com', ${q(sha256LowerHex("alice@example.com"))}, 'weavetok', 'paid_balance', 20001, 1797420000, 1797506400, 'dummy', '{}'::jsonb);
    commit;
  `, { allowFail: true });
  check("DB_ONE_WAY_VALVE_AND_RANGE_CHECKS",
    badTargetRes.status !== 0 && /ONE_WAY_VALVE_BLOCKED/.test(badTargetRes.stderr) &&
    badAmountRes.status !== 0 && /AMOUNT_OUT_OF_RANGE/.test(badAmountRes.stderr));

  // 8. REAL CONCURRENT DOUBLE-DEBIT RACE: Dave (balance 100.00) fires two simultaneous 80.00 debits
  const race1 = makeSignedFreezeArgs({ userId: userD, email: "dave@example.com", targetSite: "weavetok", fundSource: "paid_balance", amountCents: 8000 });
  const race2 = makeSignedFreezeArgs({ userId: userD, email: "dave@example.com", targetSite: "naifuair", fundSource: "paid_balance", amountCents: 8000 });
  const [r1, r2] = await Promise.all([
    psqlAsync(callCreateSql(race1, { sbSecretMode: true })),
    psqlAsync(callCreateSql(race2, { sbSecretMode: true })),
  ]);
  const raceSuccesses = [r1, r2].filter((r) => r.status === 0);
  const raceFailures = [r1, r2].filter((r) => r.status !== 0);
  const daveBalanceAfterRace = Number(psqlRaw(`select balance from public.profiles where id = ${q(userD)};`).stdout.trim());
  const daveOutRows = Number(psqlRaw(`select count(*) from public.eco_transfer_out where user_id = ${q(userD)};`).stdout.trim());
  check("CONCURRENT_DOUBLE_DEBIT_STRICTLY_ONE_WINS",
    raceSuccesses.length === 1 &&
    raceFailures.length === 1 &&
    /INSUFFICIENT_MATURED_FUNDS/.test(raceFailures[0].stderr) &&
    daveBalanceAfterRace === 20 &&
    daveOutRows === 1);

  const winningTransferId = r1.status === 0 ? race1.transferId : race2.transferId;

  // 9. Idempotent finalize on Bob's transfer + refund rejected after completion
  const finSql = `
    begin; set local role service_role;
    select public.finalize_eco_transfer_out_atomic(${q(bobOk.transferId)}, 'nf_ledger_888', 1797420500);
    commit;
  `;
  const fin1 = JSON.parse(psqlRaw(finSql).stdout.trim());
  const fin2 = JSON.parse(psqlRaw(finSql).stdout.trim());
  const refundAfterComplete = psqlRaw(`
    begin; set local role service_role;
    select public.refund_eco_transfer_out_atomic(${q(bobOk.transferId)}, 'owner_rejected', 1797420600);
    commit;
  `, { allowFail: true });
  check("FINALIZE_IDEMPOTENT_AND_BLOCKS_REFUND",
    fin1.ok === true && fin1.idempotent === false &&
    fin2.ok === true && fin2.idempotent === true &&
    refundAfterComplete.status !== 0 && /TRANSFER_ALREADY_COMPLETED/.test(refundAfterComplete.stderr));

  // 10. REAL CONCURRENT DOUBLE-REFUND RACE on Dave's winning 80.00 freeze
  const refSql = `
    begin; set local role service_role;
    select public.refund_eco_transfer_out_atomic(${q(winningTransferId)}, 'owner_rejected', 1797420700);
    commit;
  `;
  const [rf1, rf2] = await Promise.all([psqlAsync(refSql), psqlAsync(refSql)]);
  assert.equal(rf1.status, 0);
  assert.equal(rf2.status, 0);
  const rf1Json = JSON.parse(rf1.stdout);
  const rf2Json = JSON.parse(rf2.stdout);
  const daveBalanceAfterRefund = Number(psqlRaw(`select balance from public.profiles where id = ${q(userD)};`).stdout.trim());
  const refundTxCount = Number(psqlRaw(`select count(*) from public.balance_transactions where business_type = 'eco_transfer_refund' and business_id = ${q(winningTransferId)};`).stdout.trim());
  const finalizeAfterRefund = psqlRaw(`
    begin; set local role service_role;
    select public.finalize_eco_transfer_out_atomic(${q(winningTransferId)}, 'wt_ledger_late', 1797420800);
    commit;
  `, { allowFail: true });
  check("CONCURRENT_DOUBLE_REFUND_EXACTLY_ONCE_AND_BLOCKS_FINALIZE",
    [rf1Json.idempotent, rf2Json.idempotent].sort().join(",") === "false,true" &&
    daveBalanceAfterRefund === 100 &&
    refundTxCount === 1 &&
    finalizeAfterRefund.status !== 0 && /TRANSFER_ALREADY_REFUNDED/.test(finalizeAfterRefund.stderr));

  // 11. Persistent nonce anti-replay
  const testNonce = generateEcoNonce();
  const n1 = psql(`select public.consume_eco_internal_nonce('hub', ${q(testNonce)}, 180);`, { role: "service_role", sbSecretMode: true }).stdout.trim();
  const n2 = psql(`select public.consume_eco_internal_nonce('hub', ${q(testNonce)}, 180);`, { role: "service_role", sbSecretMode: true }).stdout.trim();
  const n3 = psql(`select public.consume_eco_internal_nonce('weavetok', ${q(generateEcoNonce())}, 180);`, { role: "service_role", sbSecretMode: true }).stdout.trim();
  check("PERSISTENT_NONCE_ANTI_REPLAY", n1 === "t" && n2 === "f" && n3 === "f");

  console.log(`\nALL_PG17_CHECKS_PASSED=${passed.length}`);
} finally {
  if (started) {
    runTool("pg_ctl", ["-D", dataDir, "-m", "fast", "-w", "stop"], { allowFail: true });
  }
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
