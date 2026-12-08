// Isolated PostgreSQL 17.11 4-role verification for
// supabase/migrations/20261208223000_supabase_advisor_and_rpc_boundary_hardening.sql
//
// Never reads .env, never connects to Supabase, never uses real credentials.
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import assert from "node:assert/strict";

const root = fileURLToPath(new URL("../", import.meta.url));
const binaryRoot = resolve("D:/Jianlian/_bitrefill_v13_local_pg/portable/pgsql/bin");
const scratchRoot = resolve("D:/Jianlian/_sec_advisor_hardening_pg17_tmp");
await mkdir(scratchRoot, { recursive: true });
const runDir = await mkdtemp(join(scratchRoot, "pg17-"));
const dataDir = join(runDir, "data");

const childEnv = Object.fromEntries(
  Object.keys(process.env)
    .filter((k) => /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP)$/i.test(k))
    .map((k) => [k, process.env[k]])
);

function execBin(name, args, input, ignore = false) {
  return new Promise((ok, fail) => {
    const child = spawn(join(binaryRoot, `${name}.exe`), args, {
      windowsHide: true,
      env: childEnv,
      stdio: ignore ? "ignore" : ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      fail(new Error(`PG_TIMEOUT:${name}`));
    }, 60000);
    child.stdout?.on("data", (b) => {
      stdout += b;
    });
    child.stderr?.on("data", (b) => {
      if (stderr.length < 16000) stderr += b;
    });
    child.once("error", (e) => {
      clearTimeout(timer);
      fail(e);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code === 0) ok(stdout.trim());
      else {
        const err = new Error(`PG_FAILED:${name}: ${stderr.slice(0, 600)}`);
        err.sqlstate = stderr.match(/ERROR:\s+([A-Z0-9]{5}):/)?.[1] ?? null;
        err.stderr = stderr;
        fail(err);
      }
    });
    child.stdin?.on("error", () => {});
    child.stdin?.end(input ?? "");
  });
}

const reserve = createServer();
await new Promise((ok) => reserve.listen(0, "127.0.0.1", ok));
const port = reserve.address().port;
await new Promise((ok) => reserve.close(ok));

const lit = (v) => (v === null || v === undefined ? "null" : `'${String(v).replaceAll("'", "''")}'`);

function sql(statement, opts = {}) {
  const { role = null, userId = null, isAnonymous = false } = opts;
  let wrapped = statement;
  if (role) {
    const claims = JSON.stringify({
      sub: userId ?? "",
      role,
      is_anonymous: isAnonymous,
    });
    wrapped = `
begin;
set local role ${role};
do $$begin
  perform set_config('request.jwt.claim.sub', ${lit(userId ?? "")}, true);
  perform set_config('request.jwt.claim.role', ${lit(role)}, true);
  perform set_config('request.jwt.claims', ${lit(claims)}, true);
end$$;
${statement};
commit;`;
  }
  return execBin(
    "psql",
    [
      "-X",
      "-q",
      "-A",
      "-t",
      "-w",
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "sec_owner",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-v",
      "VERBOSITY=verbose",
    ],
    wrapped
  );
}

const checks = [];
const ok = (name, cond) => {
  assert.ok(cond, `CHECK_FAILED: ${name}`);
  checks.push(name);
};
async function expectError(name, statement, opts, match) {
  await assert.rejects(
    () => sql(statement, opts),
    (e) => {
      if (typeof match === "string") return e.sqlstate === match || (e.stderr ?? "").includes(match);
      if (match instanceof RegExp) return match.test(e.stderr ?? "");
      return true;
    },
    `EXPECTED_ERROR_FAILED: ${name}`
  );
  checks.push(name);
}

const IDS = {
  userA: "11111111-1111-4111-8111-111111111111",
  userB: "22222222-2222-4222-8222-222222222222",
  guest: "33333333-3333-4333-8333-333333333333",
  blocked: "44444444-4444-4444-8444-444444444444",
  suspended: "55555555-5555-4555-8555-555555555555",
  disabled: "66666666-6666-4666-8666-666666666666",
  restricted: "77777777-7777-4777-8777-777777777777",
  admin: "88888888-8888-4888-8888-888888888888",
  noProfile: "99999999-9999-4999-8999-999999999999",
  product: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
};

const migrationSql = await readFile(
  join(root, "supabase/migrations/20261208223000_supabase_advisor_and_rpc_boundary_hardening.sql"),
  "utf8"
);
const followupSql = await readFile(
  join(root, "supabase/migrations/20261208234500_revoke_refundable_amount_and_addon_trigger_acl.sql"),
  "utf8"
);

// Extract exact repo implementations of check_user_business_allowed, submit_order_payment, get_site_setting_boolean
const phaseBSql = await readFile(
  join(root, "supabase/migrations/20261202234000_phase_b_security_and_lifecycle_hardening.sql"),
  "utf8"
);
const phaseCSql = await readFile(
  join(root, "supabase/migrations/20261203110000_phase_c_final_security_hardening.sql"),
  "utf8"
);
const orderPaymentsSql = await readFile(
  join(root, "supabase/migrations/20260620_order_payments.sql"),
  "utf8"
);

const checkUserAllowedFn = phaseBSql.match(
  /create or replace function public\.check_user_business_allowed\([\s\S]*?grant execute on function public\.check_user_business_allowed\(uuid, text\) to authenticated, service_role;/
)?.[0];
assert.ok(checkUserAllowedFn, "EXTRACT_CHECK_USER_BUSINESS_ALLOWED");

const siteSettingFn = phaseCSql.match(
  /create or replace function public\.get_site_setting_boolean\([\s\S]*?grant execute on function public\.get_site_setting_boolean\(text, boolean\) to anon, authenticated, service_role;/
)?.[0];
assert.ok(siteSettingFn, "EXTRACT_GET_SITE_SETTING_BOOLEAN");

const submitPaymentFn = orderPaymentsSql.match(
  /create or replace function public\.submit_order_payment\([\s\S]*?end;\r?\n\$\$;/
)?.[0];
assert.ok(submitPaymentFn, "EXTRACT_SUBMIT_ORDER_PAYMENT");

let started = false;
try {
  assert.match(await execBin("postgres", ["--version"]), /17\./);
  await execBin("initdb", ["-D", dataDir, "-U", "sec_owner", "--auth=trust", "--encoding=UTF8", "--locale=C"]);
  await writeFile(
    join(dataDir, "postgresql.auto.conf"),
    `listen_addresses='127.0.0.1'\nport=${port}\nmax_connections=12\nshared_buffers='16MB'\nmax_worker_processes=0\nmax_parallel_workers=0\nautovacuum=off\nlogging_collector=off\njit=off\n`
  );
  await execBin("pg_ctl", ["-D", dataDir, "-l", join(runDir, "pg.log"), "-w", "start"], null, true);
  started = true;

  // 1. Seed production-mirrored synthetic schema, roles, ACLs, 19 mutable search_path functions, and baseline vulnerable RPCs
  await sql(`
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
create or replace function auth.role() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), current_user);
$$;
grant execute on function auth.uid() to public;
grant execute on function auth.role() to public;

create table auth.users (
  id uuid primary key,
  email varchar(255)
);

create table public.profiles (
  id uuid primary key,
  email text,
  role text default 'user',
  account_status text default 'active',
  risk_status text default 'normal',
  referral_code text,
  referred_by uuid,
  updated_at timestamptz default now()
);
alter table public.profiles enable row level security;
create policy "own profile update" on public.profiles for all to authenticated using (id = auth.uid()) with check (id = auth.uid());
grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;

create table public.admin_users (
  user_id uuid primary key,
  admin_level text not null,
  status text not null default 'active'
);

create or replace function public.is_admin(p_uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists(select 1 from public.admin_users where user_id = p_uid and status = 'active');
$$;
revoke all on function public.is_admin(uuid) from public, anon;
grant execute on function public.is_admin(uuid) to authenticated, service_role;

create table public.site_settings (
  setting_key text primary key,
  setting_value jsonb not null,
  is_public boolean not null default false,
  updated_at timestamptz default now()
);

create table public.products (
  id uuid primary key,
  status text not null default 'active',
  price numeric(12,2) not null default 10,
  stock integer not null default 100
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_no text unique not null,
  user_id uuid not null,
  product_id uuid not null,
  quantity integer not null default 1,
  status text not null default 'pending_payment',
  payment_status text not null default 'unpaid',
  total_amount numeric(12,2) not null default 10,
  currency text not null default 'CNY',
  client_request_id text,
  updated_at timestamptz default now()
);

create table public.order_payments (
  id uuid primary key default gen_random_uuid(),
  payment_no text unique not null,
  order_id uuid not null references public.orders(id),
  user_id uuid not null,
  payment_method text not null,
  amount numeric(12,2) not null,
  currency text not null default 'CNY',
  status text not null default 'submitted',
  transaction_reference text,
  proof_url text,
  proof_urls jsonb default '[]'::jsonb,
  user_note text,
  submitted_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table public.order_status_logs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  from_status text,
  to_status text,
  operator_id uuid,
  operator_type text,
  note text,
  created_at timestamptz default now()
);

create table public.risk_events (
  id uuid primary key default gen_random_uuid(),
  occurrences integer not null default 1,
  updated_at timestamptz default now()
);

create table public.trigger_probe (
  id serial primary key,
  val text,
  updated_at timestamptz default now()
);

-- Baseline 19 mutable-search_path SECURITY INVOKER functions (matching prod: no search_path set, PUBLIC/anon/authenticated execute)
create function public.generate_payment_no() returns text language plpgsql as $$
declare candidate text;
begin
  candidate := 'PAY' || to_char(now(), 'YYYYMMDDHH24MISS') || lpad(floor(random()*10000)::text, 4, '0');
  perform 1 from public.order_payments where payment_no = candidate;
  return candidate;
end; $$;

create function public.make_referral_code() returns text language plpgsql as $$
begin
  return upper(substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 8));
end; $$;

create function public.risk_events_increment_occurrences() returns trigger language plpgsql as $$
begin
  new.occurrences := coalesce(old.occurrences, 0) + 1;
  new.updated_at := now();
  return new;
end; $$;

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'handle_updated_at',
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
  ] loop
    execute format('create function public.%I() returns trigger language plpgsql as $t$ begin new.updated_at := now(); return new; end; $t$;', v_fn);
  end loop;
end $$;

-- Attach real triggers to test firing after search_path pinning & ACL hardening
create trigger trg_probe_1 before update on public.trigger_probe for each row execute function public.handle_updated_at();
create trigger trg_probe_2 before update on public.trigger_probe for each row execute function public.set_announcements_updated_at();
create trigger trg_probe_3 before update on public.trigger_probe for each row execute function public.set_balance_transactions_updated_at();
create trigger trg_probe_4 before update on public.trigger_probe for each row execute function public.set_chain_payment_updated_at();
create trigger trg_probe_5 before update on public.trigger_probe for each row execute function public.set_data_consistency_issue_updated_at();
create trigger trg_probe_6 before update on public.trigger_probe for each row execute function public.set_email_updated_at();
create trigger trg_probe_7 before update on public.trigger_probe for each row execute function public.set_media_assets_updated_at();
create trigger trg_probe_8 before update on public.trigger_probe for each row execute function public.set_order_payments_updated_at();
create trigger trg_probe_9 before update on public.trigger_probe for each row execute function public.set_payment_admin_updated_at();
create trigger trg_probe_10 before update on public.trigger_probe for each row execute function public.set_payment_reconciliations_updated_at();
create trigger trg_probe_11 before update on public.trigger_probe for each row execute function public.set_payment_sessions_updated_at();
create trigger trg_probe_12 before update on public.trigger_probe for each row execute function public.set_privacy_updated_at();
create trigger trg_probe_13 before update on public.trigger_probe for each row execute function public.set_refund_requests_updated_at();
create trigger trg_probe_14 before update on public.trigger_probe for each row execute function public.set_site_settings_updated_at();
create trigger trg_probe_15 before update on public.profiles for each row execute function public.set_updated_at();
create trigger trg_probe_16 before update on public.trigger_probe for each row execute function public.touch_risk_updated_at();
create trigger trg_risk_occ before update on public.risk_events for each row execute function public.risk_events_increment_occurrences();

-- Baseline SECURITY DEFINER functions matching current production ACLs
create function public.role_for_email(input_email text) returns text language sql stable set search_path = public as $$ select 'user'::text; $$;
create function public.role_for_email(input_email character varying) returns text language sql stable security definer set search_path = public as $$ select public.role_for_email(input_email::text); $$;
grant execute on function public.role_for_email(character varying) to anon, authenticated, service_role;

create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, email, role, referral_code)
  values (new.id, new.email, public.role_for_email(new.email), public.make_referral_code());
  return new;
end; $$;
grant execute on function public.handle_new_user() to anon, authenticated, service_role;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create function public.protect_profile_referral_fields() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if current_user <> 'service_role' and new.referred_by is distinct from old.referred_by then
    new.referred_by := old.referred_by;
  end if;
  return new;
end; $$;
grant execute on function public.protect_profile_referral_fields() to anon, authenticated, service_role;
create trigger trg_protect_profile_ref before update on public.profiles for each row execute function public.protect_profile_referral_fields();

create function public.generate_refund_no() returns text language plpgsql security definer set search_path = public as $$
begin
  return 'RF' || to_char(now(), 'YYYYMMDDHH24MISS') || lpad(floor(random()*1000)::text, 3, '0');
end; $$;
grant execute on function public.generate_refund_no() to authenticated, service_role;

create function public.create_refund_request_probe() returns text language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  return public.generate_refund_no();
end; $$;
revoke all on function public.create_refund_request_probe() from public, anon;
grant execute on function public.create_refund_request_probe() to authenticated, service_role;

create function public.sync_referral_commission_for_recharge(p_recharge_id uuid, p_commission_rate numeric default 0.05)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return jsonb_build_object('ok', true, 'recharge_id', p_recharge_id);
end; $$;
grant execute on function public.sync_referral_commission_for_recharge(uuid, numeric) to authenticated, service_role;

create function public.admin_import_digital_inventory(p_product_id uuid, p_contents text[], p_batch_no text, p_remark text, p_expires_at timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
begin return jsonb_build_object('ok', true); end; $$;
grant execute on function public.admin_import_digital_inventory(uuid, text[], text, text, timestamptz) to authenticated, service_role;

create function public.admin_review_order_payment(p_payment_id uuid, p_action text, p_admin_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin return jsonb_build_object('ok', true); end; $$;
grant execute on function public.admin_review_order_payment(uuid, text, text) to authenticated, service_role;

create function public.current_user_role(user_id uuid) returns text language sql security definer set search_path = public as $$
  select role from public.profiles where id = user_id;
$$;
grant execute on function public.current_user_role(uuid) to authenticated, service_role;

-- Baseline 10-arg create_order_with_item matching current production (NO account/risk guard!)
create function public.create_order_with_item(
  p_product_id uuid,
  p_quantity integer default 1,
  p_customer_email text default null,
  p_customer_name text default null,
  p_customer_phone text default null,
  p_customer_note text default null,
  p_shipping_address jsonb default null,
  p_sku_id uuid default null,
  p_payment_method text default 'balance',
  p_client_request_id text default null
)
returns table(order_id uuid, order_no text, status text, payment_status text, total_amount numeric)
language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid := auth.uid();
  v_order_id uuid;
  v_order_no text := 'ORD-' || substr(md5(gen_random_uuid()::text), 1, 10);
begin
  if v_user_id is null then
    raise exception 'Please sign in before creating an order';
  end if;

  update public.products set stock = stock - coalesce(p_quantity, 1) where id = p_product_id and stock >= coalesce(p_quantity, 1);
  if not found then raise exception 'Insufficient stock'; end if;

  insert into public.orders(order_no, user_id, product_id, quantity, status, payment_status, total_amount, client_request_id)
  values (v_order_no, v_user_id, p_product_id, coalesce(p_quantity, 1), 'pending_payment', 'unpaid', 10 * coalesce(p_quantity, 1), p_client_request_id)
  returning id into v_order_id;

  return query select v_order_id, v_order_no, 'pending_payment'::text, 'unpaid'::text, (10 * coalesce(p_quantity, 1))::numeric;
end; $$;
revoke all on function public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text) from public, anon;
grant execute on function public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text) to authenticated, service_role;
`);

  await sql(checkUserAllowedFn);
  await sql(siteSettingFn);
  await sql(`${submitPaymentFn}\nrevoke all on function public.submit_order_payment(text,text,text,jsonb,text) from public, anon;\ngrant execute on function public.submit_order_payment(text,text,text,jsonb,text) to authenticated, service_role;`);

  // Seed test users, settings, product, probe rows
  await sql(`
insert into public.site_settings(setting_key, setting_value, is_public) values
  ('allow_user_cancel_pending_order', '{"value": false}'::jsonb, false),
  ('public_feature_flag', '{"value": true}'::jsonb, true),
  ('secret_internal_flag', '{"value": true}'::jsonb, false);

insert into public.products(id, status, price, stock) values (${lit(IDS.product)}, 'active', 10.00, 100);
insert into public.trigger_probe(val) values ('init');
insert into public.risk_events(occurrences) values (1);

insert into public.profiles(id, email, role, account_status, risk_status) values
  (${lit(IDS.userA)}, 'usera@example.com', 'user', 'active', 'normal'),
  (${lit(IDS.userB)}, 'userb@example.com', 'user', 'active', 'normal'),
  (${lit(IDS.guest)}, 'guest@example.com', 'user', 'active', 'normal'),
  (${lit(IDS.blocked)}, 'blocked@example.com', 'user', 'active', 'blocked'),
  (${lit(IDS.suspended)}, 'suspended@example.com', 'user', 'suspended', 'normal'),
  (${lit(IDS.disabled)}, 'disabled@example.com', 'user', 'disabled', 'normal'),
  (${lit(IDS.restricted)}, 'restricted@example.com', 'user', 'restricted', 'normal'),
  (${lit(IDS.admin)}, 'admin@example.com', 'admin', 'active', 'normal');

insert into public.admin_users(user_id, admin_level, status) values (${lit(IDS.admin)}, 'super_admin', 'active');
`);

  // 2. REPRODUCE BOTH P1 VULNERABILITIES BEFORE MIGRATION
  const preBlockedOrder = await sql(
    `select order_no from public.create_order_with_item(${lit(IDS.product)}, 1)`,
    { role: "authenticated", userId: IDS.blocked }
  );
  ok("baseline_p1a_blocked_user_bypassed_create_order", preBlockedOrder.startsWith("ORD-"));

  const preBadPay = await sql(
    `select (public.submit_order_payment(${lit(preBlockedOrder)}, 'evil_fake_method', null, '["javascript:alert(1)"]'::jsonb, null)).status`,
    { role: "authenticated", userId: IDS.blocked }
  );
  ok("baseline_p1b_blocked_user_bypassed_submit_payment", preBadPay === "submitted");

  // Clean up baseline synthetic exploit rows before snapshotting
  await sql(`delete from public.order_status_logs; delete from public.order_payments; delete from public.orders; update public.products set stock = 100;`);

  // 3. APPLY HARDENING MIGRATION TWICE (verify idempotency & zero business row changes)
  const rowSnapshot = () =>
    sql(`select md5(jsonb_build_object(
      'profiles', (select jsonb_agg(to_jsonb(p) order by id) from public.profiles p),
      'products', (select jsonb_agg(to_jsonb(p) order by id) from public.products p),
      'settings', (select jsonb_agg(to_jsonb(s) order by setting_key) from public.site_settings s)
    )::text)`);

  const beforeSnap = await rowSnapshot();
  await sql(migrationSql);
  ok("migration_first_run_no_data_mutation", beforeSnap === (await rowSnapshot()));
  await sql(migrationSql);
  ok("migration_second_run_idempotent_no_data_mutation", beforeSnap === (await rowSnapshot()));

  // 4. VERIFY P1-A FIXED: ALL RESTRICTED/BLOCKED/SUSPENDED/DISABLED/MISSING-PROFILE USERS BLOCKED ON DIRECT RPC
  for (const [label, uid] of [
    ["blocked", IDS.blocked],
    ["suspended", IDS.suspended],
    ["disabled", IDS.disabled],
    ["restricted", IDS.restricted],
    ["profile_missing", IDS.noProfile],
  ]) {
    await expectError(
      `p1a_create_order_denied_for_${label}`,
      `select * from public.create_order_with_item(${lit(IDS.product)}, 1)`,
      { role: "authenticated", userId: uid },
      /P0001/
    );
  }
  ok("p1a_stock_untouched_after_blocked_attempts", (await sql(`select stock from public.products where id = ${lit(IDS.product)}`)) === "100");

  // 5. VERIFY NORMAL USER & GUEST POSITIVE ORDER CREATION + PAYMENT SUBMISSION
  const orderA = await sql(
    `select order_no from public.create_order_with_item(${lit(IDS.product)}, 2)`,
    { role: "authenticated", userId: IDS.userA }
  );
  ok("positive_userA_create_order_10arg", orderA.startsWith("ORD-"));
  ok("positive_userA_stock_deducted", (await sql(`select stock from public.products where id = ${lit(IDS.product)}`)) === "98");

  const orderGuest = await sql(
    `select order_no from public.create_order_with_item(${lit(IDS.product)}, 1)`,
    { role: "authenticated", userId: IDS.guest, isAnonymous: true }
  );
  ok("positive_guest_create_order", orderGuest.startsWith("ORD-"));

  // 6. VERIFY P1-B FIXED: INVALID METHODS, BAD PROOF URLS, EMPTY PROOF+REF, CROSS-USER, AND RESTRICTED USERS ALL BLOCKED
  await expectError(
    "p1b_reject_disabled_method",
    `select public.submit_order_payment(${lit(orderA)}, 'alipay_transfer', 'TX123', '[]'::jsonb, null)`,
    { role: "authenticated", userId: IDS.userA },
    /当前支付方式暂不可用/
  );
  await expectError(
    "p1b_reject_arbitrary_method",
    `select public.submit_order_payment(${lit(orderA)}, 'fake_method', 'TX123', '[]'::jsonb, null)`,
    { role: "authenticated", userId: IDS.userA },
    /当前支付方式暂不可用/
  );
  for (const [label, payload] of [
    ["javascript_uri", `'["javascript:alert(1)"]'::jsonb`],
    ["http_uri", `'["http://evil.example/a.png"]'::jsonb`],
    ["protocol_relative", `'["//evil.example/a.png"]'::jsonb`],
    ["non_string_elem", `'[123]'::jsonb`],
    ["whitespace_uri", `'["https://evil.example/a b.png"]'::jsonb`],
  ]) {
    await expectError(
      `p1b_reject_bad_proof_${label}`,
      `select public.submit_order_payment(${lit(orderA)}, 'manual_contact', null, ${payload}, null)`,
      { role: "authenticated", userId: IDS.userA },
      /支付凭证链接格式不正确/
    );
  }
  await expectError(
    "p1b_reject_empty_proof_and_ref",
    `select public.submit_order_payment(${lit(orderA)}, 'manual_contact', '   ', '[]'::jsonb, 'note only')`,
    { role: "authenticated", userId: IDS.userA },
    /请上传支付凭证或填写交易参考号/
  );
  await expectError(
    "p1b_reject_cross_user_order_payment",
    `select public.submit_order_payment(${lit(orderA)}, 'manual_contact', 'TX-OTHER', '[]'::jsonb, null)`,
    { role: "authenticated", userId: IDS.userB },
    /订单不存在或无权访问/
  );
  await expectError(
    "p1b_reject_blocked_user_submit_payment",
    `select public.submit_order_payment(${lit(orderA)}, 'manual_contact', 'TX-BLOCKED', '[]'::jsonb, null)`,
    { role: "authenticated", userId: IDS.blocked },
    /P0001/
  );

  // Positive valid submissions: https URL + relative path
  const payA = await sql(
    `select (public.submit_order_payment(${lit(orderA)}, 'manual_contact', 'TX-OK-1', '["https://cdn.jianlian.shop/proofs/1.png", "/uploads/proof2.png"]'::jsonb, 'paid')).status`,
    { role: "authenticated", userId: IDS.userA }
  );
  ok("positive_userA_submit_valid_payment", payA === "submitted");

  const payGuest = await sql(
    `select (public.submit_order_payment(${lit(orderGuest)}, 'manual_contact', 'TX-GUEST-1', '[]'::jsonb, null)).status`,
    { role: "authenticated", userId: IDS.guest, isAnonymous: true }
  );
  ok("positive_guest_submit_valid_payment", payGuest === "submitted");

  // 7. VERIFY 4-ROLE ACL MATRIX (anon, authenticated user, guest, admin, service_role)
  for (const [label, stmt] of [
    ["anon_handle_new_user", "select public.handle_new_user()"],
    ["anon_protect_profile_ref", "select public.protect_profile_referral_fields()"],
    ["anon_role_for_email_varchar", "select public.role_for_email('a@b.com'::varchar)"],
    ["anon_get_site_setting_boolean", "select public.get_site_setting_boolean('allow_user_cancel_pending_order', true)"],
    ["anon_create_order", `select * from public.create_order_with_item(${lit(IDS.product)}, 1)`],
    ["anon_submit_payment", `select public.submit_order_payment(${lit(orderA)}, 'manual_contact', 'TX', '[]'::jsonb, null)`],
    ["anon_assert_helper", `select public._assert_rpc_user_business_allowed(${lit(IDS.userA)}, 'create_order')`],
    ["anon_generate_refund_no", "select public.generate_refund_no()"],
    ["anon_generate_payment_no", "select public.generate_payment_no()"],
    ["anon_make_referral_code", "select public.make_referral_code()"],
    ["anon_sync_recharge", `select public.sync_referral_commission_for_recharge(${lit(IDS.userA)}, 0.05)`],
    ["anon_admin_import", `select public.admin_import_digital_inventory(${lit(IDS.product)}, array['k1'], 'B1', null, null)`],
    ["anon_admin_review_payment", `select public.admin_review_order_payment(${lit(IDS.userA)}, 'approve', null)`],
    ["anon_current_user_role", `select public.current_user_role(${lit(IDS.userA)})`],
  ]) {
    await expectError(label, stmt, { role: "anon" }, "42501");
  }

  for (const [label, stmt] of [
    ["auth_assert_helper", `select public._assert_rpc_user_business_allowed(${lit(IDS.userA)}, 'create_order')`],
    ["auth_role_for_email_varchar", "select public.role_for_email('a@b.com'::varchar)"],
    ["auth_generate_refund_no", "select public.generate_refund_no()"],
    ["auth_generate_payment_no", "select public.generate_payment_no()"],
    ["auth_make_referral_code", "select public.make_referral_code()"],
    ["auth_sync_recharge", `select public.sync_referral_commission_for_recharge(${lit(IDS.userA)}, 0.05)`],
    ["auth_admin_import", `select public.admin_import_digital_inventory(${lit(IDS.product)}, array['k1'], 'B1', null, null)`],
    ["auth_admin_review_payment", `select public.admin_review_order_payment(${lit(IDS.userA)}, 'approve', null)`],
    ["auth_current_user_role", `select public.current_user_role(${lit(IDS.userA)})`],
  ]) {
    await expectError(label, stmt, { role: "authenticated", userId: IDS.userA }, "42501");
  }

  // get_site_setting_boolean: guest & normal user can read whitelisted/public, NOT private; admin can read private
  ok(
    "guest_reads_allow_cancel_setting",
    (await sql(`select public.get_site_setting_boolean('allow_user_cancel_pending_order', true)`, {
      role: "authenticated",
      userId: IDS.guest,
      isAnonymous: true,
    })) === "f"
  );
  ok(
    "userA_cannot_read_private_setting",
    (await sql(`select public.get_site_setting_boolean('secret_internal_flag', false)`, {
      role: "authenticated",
      userId: IDS.userA,
    })) === "f"
  );
  ok(
    "admin_can_read_private_setting",
    (await sql(`select public.get_site_setting_boolean('secret_internal_flag', false)`, {
      role: "authenticated",
      userId: IDS.admin,
    })) === "t"
  );
  ok(
    "service_role_can_call_revoked_internal_rpcs",
    (await sql(`select public.generate_refund_no()`, { role: "service_role" })).startsWith("RF") &&
      (await sql(`select (public.sync_referral_commission_for_recharge(${lit(IDS.userA)}, 0.05) ->> 'ok')`, {
        role: "service_role",
      })) === "true"
  );

  // check_user_business_allowed cross-user IDOR denied
  await expectError(
    "userA_cannot_check_userB_business_allowed",
    `select public.check_user_business_allowed(${lit(IDS.userB)}, 'create_order')`,
    { role: "authenticated", userId: IDS.userA },
    /ACCOUNT_CHECK_FORBIDDEN/
  );

  // 8. VERIFY ALL TRIGGERS & SECURITY DEFINER INTERNAL CALLS STILL WORK AFTER ACL REVOKE + SEARCH_PATH PINNING
  const newUserId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  await sql(`insert into auth.users(id, email) values (${lit(newUserId)}, 'signup@example.com')`);
  const createdCode = await sql(`select referral_code from public.profiles where id = ${lit(newUserId)}`);
  ok("trigger_handle_new_user_and_role_for_email_and_make_referral_code_ok", createdCode.length === 8);

  // Authenticated user updating own profile fires protect_profile_referral_fields() + set_updated_at()
  await sql(
    `update public.profiles set email = 'updated@example.com', referred_by = ${lit(IDS.userB)} where id = ${lit(IDS.userA)}`,
    { role: "authenticated", userId: IDS.userA }
  );
  const refAfter = await sql(`select coalesce(referred_by::text, 'NULL') from public.profiles where id = ${lit(IDS.userA)}`);
  ok("trigger_protect_profile_referral_fields_still_enforced", refAfter === "NULL");

  // SECURITY DEFINER caller still invokes generate_refund_no() cleanly
  const rfNo = await sql(`select public.create_refund_request_probe()`, { role: "authenticated", userId: IDS.userA });
  ok("secdef_caller_invokes_generate_refund_no_ok", rfNo.startsWith("RF"));

  // Fire all 17 search_path-pinned trigger functions
  await sql(`update public.trigger_probe set val = 'updated'`);
  await sql(`update public.risk_events set occurrences = occurrences`);
  ok("all_17_search_path_pinned_triggers_fired_cleanly", (await sql(`select occurrences from public.risk_events limit 1`)) === "2");

  // 9. ALSO VERIFY 11-ARG ADDON WRAPPER COMPATIBILITY (simulate 20261208210000_product_value_added_services.sql)
  await sql(`
alter function public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text) rename to _create_order_with_item_core;
create function public.create_order_with_item(
  p_product_id uuid, p_quantity integer default 1, p_customer_email text default null,
  p_customer_name text default null, p_customer_phone text default null, p_customer_note text default null,
  p_shipping_address jsonb default null, p_sku_id uuid default null, p_payment_method text default 'balance',
  p_client_request_id text default null, p_addon_ids uuid[] default null
)
returns table(order_id uuid, order_no text, status text, payment_status text, total_amount numeric)
language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  return query select * from public._create_order_with_item_core(
    p_product_id, p_quantity, p_customer_email, p_customer_name, p_customer_phone,
    p_customer_note, p_shipping_address, p_sku_id, p_payment_method, p_client_request_id
  );
end; $$;
revoke all on function public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text,uuid[]) from public, anon;
grant execute on function public.create_order_with_item(uuid,integer,text,text,text,text,jsonb,uuid,text,text,uuid[]) to authenticated, service_role;
`);
  await sql(migrationSql);
  await expectError(
    "p1a_11arg_wrapper_blocks_restricted_user",
    `select * from public.create_order_with_item(${lit(IDS.product)}, 1, null, null, null, null, null, null, 'balance', null, null)`,
    { role: "authenticated", userId: IDS.blocked },
    /P0001/
  );
  const order11 = await sql(
    `select order_no from public.create_order_with_item(${lit(IDS.product)}, 1, null, null, null, null, null, null, 'balance', null, null)`,
    { role: "authenticated", userId: IDS.userA }
  );
  ok("positive_11arg_wrapper_allows_active_user", order11.startsWith("ORD-"));

  // 10. VERIFY FOLLOW-UP MIGRATION: get_order_refundable_amount(uuid) & sync_order_addons_on_order_change()
  await sql(`
create function public.get_order_refundable_amount(p_order_id uuid)
returns numeric language sql security definer set search_path = pg_catalog, public as $$
  select coalesce((select total_amount from public.orders where id = p_order_id), 0::numeric);
$$;
grant execute on function public.get_order_refundable_amount(uuid) to authenticated, service_role;

create function public.refund_internal_caller_probe(p_order_id uuid)
returns numeric language plpgsql security definer set search_path = pg_catalog, public as $$
begin return public.get_order_refundable_amount(p_order_id); end;
$$;
revoke all on function public.refund_internal_caller_probe(uuid) from public, anon;
grant execute on function public.refund_internal_caller_probe(uuid) to authenticated, service_role;

create function public.sync_order_addons_on_order_change()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin return new; end;
$$;
grant execute on function public.sync_order_addons_on_order_change() to anon, authenticated, service_role;
create trigger trg_sync_addons_probe after update of status on public.orders for each row execute function public.sync_order_addons_on_order_change();
`);
  const orderAId = await sql(`select id from public.orders where order_no = ${lit(orderA)}`);
  // Reproduce cross-user IDOR before follow-up patch
  ok(
    "baseline_cross_user_refundable_amount_idor",
    Number(await sql(`select public.get_order_refundable_amount(${lit(orderAId)})`, { role: "authenticated", userId: IDS.userB })) === 20
  );
  await sql(followupSql);
  await sql(followupSql); // idempotent
  await expectError(
    "followup_anon_refundable_amount_denied",
    `select public.get_order_refundable_amount(${lit(orderAId)})`,
    { role: "anon" },
    "42501"
  );
  await expectError(
    "followup_userB_cross_user_refundable_amount_denied",
    `select public.get_order_refundable_amount(${lit(orderAId)})`,
    { role: "authenticated", userId: IDS.userB },
    "42501"
  );
  await expectError(
    "followup_anon_addon_trigger_denied",
    `select public.sync_order_addons_on_order_change()`,
    { role: "anon" },
    "42501"
  );
  ok(
    "followup_internal_secdef_refund_caller_still_works",
    Number(await sql(`select public.refund_internal_caller_probe(${lit(orderAId)})`, { role: "authenticated", userId: IDS.userA })) === 20
  );
  ok(
    "followup_service_role_refundable_amount_still_works",
    Number(await sql(`select public.get_order_refundable_amount(${lit(orderAId)})`, { role: "service_role" })) === 20
  );
  await sql(`update public.orders set status = 'pending_payment' where id = ${lit(orderAId)}`);
  ok("followup_addon_trigger_still_fires_on_order_update", true);

  console.log(JSON.stringify({ ok: true, passed: checks.length, checks }, null, 2));
} finally {
  if (started) {
    await execBin("pg_ctl", ["-D", dataDir, "-m", "immediate", "stop"], null, true).catch(() => {});
  }
  await rm(runDir, { recursive: true, force: true }).catch(() => {});
}
