// Isolated local PostgreSQL 17 integration & concurrency test for
// supabase/migrations/20261221140000_admin_mfa_recovery_codes.sql
// Never reads .env, auth sessions, or production/test cloud databases.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import cp from "node:child_process";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";

import {
  generateRecoveryCodeSet,
  hashRecoveryCode,
} from "../../lib/auth/admin-mfa-recovery-core.mjs";

const root = process.cwd();
const pgBin =
  process.env.JIANLIAN_TEST_PG_BIN ||
  "D:/Jianlian/_bitrefill_v13_local_pg/portable/pgsql/bin";
const migrationPath = path.join(
  root,
  "supabase/migrations/20261221140000_admin_mfa_recovery_codes.sql"
);
const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(([k]) =>
    /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP)$/i.test(k)
  )
);

const runId = randomUUID().replaceAll("-", "").slice(0, 12);
const tmpRoot = path.join(os.tmpdir(), `jianlian-mfa-pg17-${runId}`);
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
      "mfa_test_owner",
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
      "mfa_test_owner",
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
        "mfa_test_owner",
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
    fs.existsSync(exe("postgres")),
    `Portable PG17 binary not found at ${pgBin}`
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
    "mfa_test_owner",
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

  // 1. Bootstrap minimal Supabase-compatible schema & roles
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
      select nullif(pg_catalog.current_setting('request.jwt.claim.role', true), '');
    $$;
    grant execute on function auth.role() to anon, authenticated, service_role;
  `);

  // 2. Apply migration TWICE to verify strict idempotency
  const migrationSql = fs.readFileSync(migrationPath, "utf8");
  psqlRaw(migrationSql);
  psqlRaw(migrationSql);
  check("MIGRATION_IDEMPOTENT_TWICE", true);

  // Verify RLS enabled & forced
  const rlsFlags = psqlRaw(`
    select relrowsecurity::text || ':' || relforcerowsecurity::text
    from pg_class
    where oid = 'public.admin_mfa_recovery_codes'::regclass;
  `).stdout.trim();
  check("RLS_ENABLED_AND_FORCED", rlsFlags === "true:true", rlsFlags);

  // Seed two synthetic admin users
  const adminA = randomUUID();
  const adminB = randomUUID();
  psqlRaw(`
    insert into auth.users(id, email) values
      (${q(adminA)}, 'admin-a@example.com'),
      (${q(adminB)}, 'admin-b@example.com');
  `);

  const setA = generateRecoveryCodeSet(8);
  const setB = generateRecoveryCodeSet(8);
  const hashesArraySql = (hashes) => `array[${hashes.map(q).join(",")}]::text[]`;

  // 3. service_role (sb_secret_ mode without request.jwt.claim.role) replaces 8 codes for Admin A & Admin B
  const insertedA = psql(
    `select public.replace_admin_mfa_recovery_codes(${q(adminA)}::uuid, ${hashesArraySql(setA.hashes)});`,
    { role: "service_role", sbSecretMode: true }
  ).stdout.trim();
  const insertedB = psql(
    `select public.replace_admin_mfa_recovery_codes(${q(adminB)}::uuid, ${hashesArraySql(setB.hashes)});`,
    { role: "service_role", sbSecretMode: true }
  ).stdout.trim();
  check(
    "SERVICE_ROLE_REPLACE_8_CODES_SB_SECRET",
    insertedA === "8" && insertedB === "8",
    `A=${insertedA}, B=${insertedB}`
  );

  // 4. Reject plaintext / invalid hash insertion at DB CHECK constraint level
  const plaintextInsert = psql(
    `insert into public.admin_mfa_recovery_codes (user_id, code_hash) values (${q(adminA)}::uuid, 'ABCD-EFGH-JKLM');`,
    { role: "service_role", sbSecretMode: true, allowFail: true }
  );
  const badCountRpc = psql(
    `select public.replace_admin_mfa_recovery_codes(${q(adminA)}::uuid, array[${q(setA.hashes[0])}]::text[]);`,
    { role: "service_role", sbSecretMode: true, allowFail: true }
  );
  check(
    "REJECT_PLAINTEXT_AND_NON_8_CODE_SET",
    plaintextInsert.status !== 0 && badCountRpc.status !== 0
  );

  // 5. RLS & ACL strictly deny anon and authenticated on table and all RPCs
  const anonSelect = psql(`select count(*) from public.admin_mfa_recovery_codes;`, {
    role: "anon",
    allowFail: true,
  });
  const anonInsert = psql(
    `insert into public.admin_mfa_recovery_codes (user_id, code_hash) values (${q(adminA)}::uuid, ${q(hashRecoveryCode("ZZZZ-YYYY-XXXX"))});`,
    { role: "anon", allowFail: true }
  );
  const authSelect = psql(`select count(*) from public.admin_mfa_recovery_codes;`, {
    role: "authenticated",
    authUid: adminA,
    allowFail: true,
  });
  const authUpdate = psql(
    `update public.admin_mfa_recovery_codes set used_at = now() where user_id = ${q(adminA)}::uuid;`,
    { role: "authenticated", authUid: adminA, allowFail: true }
  );
  const authDelete = psql(
    `delete from public.admin_mfa_recovery_codes where user_id = ${q(adminA)}::uuid;`,
    { role: "authenticated", authUid: adminA, allowFail: true }
  );
  const anonRpc = psql(
    `select public.consume_admin_mfa_recovery_code(${q(adminA)}::uuid, ${q(setA.hashes[0])});`,
    { role: "anon", allowFail: true }
  );
  const authRpcConsume = psql(
    `select public.consume_admin_mfa_recovery_code(${q(adminA)}::uuid, ${q(setA.hashes[0])});`,
    { role: "authenticated", authUid: adminA, allowFail: true }
  );
  const authRpcReplace = psql(
    `select public.replace_admin_mfa_recovery_codes(${q(adminA)}::uuid, ${hashesArraySql(setA.hashes)});`,
    { role: "authenticated", authUid: adminA, allowFail: true }
  );
  const authRpcRevoke = psql(
    `select public.revoke_admin_mfa_recovery_codes(${q(adminA)}::uuid);`,
    { role: "authenticated", authUid: adminA, allowFail: true }
  );

  check(
    "RLS_AND_ACL_DENY_ANON_AND_AUTHENTICATED",
    [
      anonSelect,
      anonInsert,
      authSelect,
      authUpdate,
      authDelete,
      anonRpc,
      authRpcConsume,
      authRpcReplace,
      authRpcRevoke,
    ].every((r) => r.status !== 0)
  );

  // 6. REAL CONCURRENT DOUBLE-CONSUME RACE via RPC on the exact same recovery code (Admin A code #0)
  const raceHashRpc = setA.hashes[0];
  const consumeRpcSql = `
    begin;
    set local role service_role;
    select coalesce(public.consume_admin_mfa_recovery_code(${q(adminA)}::uuid, ${q(raceHashRpc)})::text, 'NULL');
    commit;
  `;
  const [rpcRace1, rpcRace2] = await Promise.all([
    psqlAsync(consumeRpcSql),
    psqlAsync(consumeRpcSql),
  ]);
  assert.equal(rpcRace1.status, 0, rpcRace1.stderr);
  assert.equal(rpcRace2.status, 0, rpcRace2.stderr);
  const rpcWinners = [rpcRace1.stdout, rpcRace2.stdout].filter((v) => v && v !== "NULL");
  const rpcMisses = [rpcRace1.stdout, rpcRace2.stdout].filter((v) => v === "NULL");
  check(
    "CONCURRENT_DOUBLE_CONSUME_RPC_EXACTLY_ONE_WINS",
    rpcWinners.length === 1 && rpcMisses.length === 1,
    `results=[${rpcRace1.stdout}, ${rpcRace2.stdout}]`
  );

  // 7. REAL CONCURRENT DOUBLE-CONSUME RACE via direct UPDATE ... WHERE used_at IS NULL RETURNING id (Admin A code #1)
  const raceHashDirect = setA.hashes[1];
  const consumeDirectSql = `
    begin;
    set local role service_role;
    update public.admin_mfa_recovery_codes
       set used_at = now()
     where user_id = ${q(adminA)}::uuid
       and code_hash = ${q(raceHashDirect)}
       and used_at is null
    returning id;
    commit;
  `;
  const [dirRace1, dirRace2] = await Promise.all([
    psqlAsync(consumeDirectSql),
    psqlAsync(consumeDirectSql),
  ]);
  assert.equal(dirRace1.status, 0, dirRace1.stderr);
  assert.equal(dirRace2.status, 0, dirRace2.stderr);
  const dirWinners = [dirRace1.stdout, dirRace2.stdout].filter(Boolean);
  const dirMisses = [dirRace1.stdout, dirRace2.stdout].filter((v) => !v);
  check(
    "CONCURRENT_DOUBLE_CONSUME_DIRECT_SQL_EXACTLY_ONE_WINS",
    dirWinners.length === 1 && dirMisses.length === 1,
    `results=[${dirRace1.stdout}, ${dirRace2.stdout}]`
  );

  // 8. Revoke remaining unused codes for Admin A => revokes exact 6 remaining, leaves Admin B's 8 untouched
  const revokedCount = psql(
    `select public.revoke_admin_mfa_recovery_codes(${q(adminA)}::uuid);`,
    { role: "service_role", sbSecretMode: true }
  ).stdout.trim();
  const adminAUnused = psql(
    `select count(*) from public.admin_mfa_recovery_codes where user_id = ${q(adminA)}::uuid and used_at is null;`,
    { role: "service_role", sbSecretMode: true }
  ).stdout.trim();
  const adminBUnused = psql(
    `select count(*) from public.admin_mfa_recovery_codes where user_id = ${q(adminB)}::uuid and used_at is null;`,
    { role: "service_role", sbSecretMode: true }
  ).stdout.trim();
  const consumeRevoked = psql(
    `select coalesce(public.consume_admin_mfa_recovery_code(${q(adminA)}::uuid, ${q(setA.hashes[2])})::text, 'NULL');`,
    { role: "service_role", sbSecretMode: true }
  ).stdout.trim();

  check(
    "REVOKE_REMAINING_CODES_ISOLATED_AND_BLOCKS_REUSE",
    revokedCount === "6" &&
      adminAUnused === "0" &&
      adminBUnused === "8" &&
      consumeRevoked === "NULL",
    `revoked=${revokedCount}, aUnused=${adminAUnused}, bUnused=${adminBUnused}, consumeRevoked=${consumeRevoked}`
  );

  console.log(`\nALL_ADMIN_MFA_PG17_CHECKS_PASSED=${passed.length}`);
} finally {
  if (started) {
    runTool("pg_ctl", ["-D", dataDir, "-m", "fast", "-w", "stop"], {
      allowFail: true,
    });
  }
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
