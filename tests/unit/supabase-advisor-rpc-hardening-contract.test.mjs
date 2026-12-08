import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const migrationPath = path.join(
  root,
  "supabase/migrations/20261208223000_supabase_advisor_and_rpc_boundary_hardening.sql"
);

test("[SEC-ADVISOR] standalone hardening migration is transactional, idempotent, and closes both P1 RPC boundaries", () => {
  const sql = fs.readFileSync(migrationPath, "utf8");

  assert.match(sql, /\bbegin;/i);
  assert.match(sql, /set local lock_timeout\s*=\s*'5s'/i);
  assert.match(sql, /set local statement_timeout\s*=\s*'60s'/i);
  assert.match(sql, /\bcommit;/i);

  // P1-A: create_order_with_item enforces check_user_business_allowed via private helper
  assert.match(sql, /create or replace function public\._assert_rpc_user_business_allowed/i);
  assert.match(sql, /revoke all on function public\._assert_rpc_user_business_allowed\(uuid, text\) from public, anon, authenticated/i);
  assert.match(sql, /_assert_rpc_user_business_allowed\(v_user_id,\s*''create_order''\)/i);

  // P1-B: submit_order_payment enforces account guard, enabled method, and strict proof URL checks
  assert.match(sql, /create or replace function public\.submit_order_payment\(/i);
  assert.match(sql, /_assert_rpc_user_business_allowed\(v_user_id,\s*'create_payment'\)/i);
  assert.match(sql, /v_payment_method not in \('manual_contact'\)/i);
  assert.match(sql, /\^https:\/\/\[\^\/\?#\[:space:\]\]\+/i);
  assert.match(sql, /revoke all on function public\.submit_order_payment\(text, text, text, jsonb, text\) from public, anon/i);
});

test("[SEC-ADVISOR] migration revokes exact internal/unused RPC ACLs and pins search_path on all 19 SECURITY INVOKER functions", () => {
  const sql = fs.readFileSync(migrationPath, "utf8");

  for (const fnSig of [
    "public.handle_new_user()",
    "public.protect_profile_referral_fields()",
    "public.role_for_email(character varying)",
    "public.generate_refund_no()",
    "public.sync_referral_commission_for_recharge(uuid,numeric)",
    "public.admin_import_digital_inventory(uuid,text[],text,text,timestamp with time zone)",
    "public.admin_review_order_payment(uuid,text,text)",
    "public.current_user_role(uuid)",
  ]) {
    assert.ok(sql.includes(fnSig), `Missing exact revocation target: ${fnSig}`);
  }

  assert.match(sql, /public\.get_site_setting_boolean\(text,boolean\)/);
  assert.match(sql, /revoke all on function %s from public, anon/i);

  const expected19 = [
    "generate_payment_no",
    "handle_updated_at",
    "make_referral_code",
    "risk_events_increment_occurrences",
    "set_announcements_updated_at",
    "set_balance_transactions_updated_at",
    "set_chain_payment_updated_at",
    "set_data_consistency_issue_updated_at",
    "set_email_updated_at",
    "set_media_assets_updated_at",
    "set_order_payments_updated_at",
    "set_payment_admin_updated_at",
    "set_payment_reconciliations_updated_at",
    "set_payment_sessions_updated_at",
    "set_privacy_updated_at",
    "set_refund_requests_updated_at",
    "set_site_settings_updated_at",
    "set_updated_at",
    "touch_risk_updated_at",
  ];
  assert.equal(expected19.length, 19);
  for (const name of expected19) {
    assert.ok(sql.includes(`'${name}'`), `Missing search_path target: ${name}`);
  }

  // Must never add permissive RLS policies to the 24 intentionally deny-all tables
  assert.doesNotMatch(sql, /\bcreate\s+policy\b/i);
});

test("[SEC-ADVISOR] follow-up migration revokes get_order_refundable_amount & addon trigger ACLs, and public auth/query routes use readBoundedJsonBody", () => {
  const followupPath = path.join(
    root,
    "supabase/migrations/20261208234500_revoke_refundable_amount_and_addon_trigger_acl.sql"
  );
  const followupSql = fs.readFileSync(followupPath, "utf8");
  assert.match(followupSql, /public\.get_order_refundable_amount\(uuid\)/);
  assert.match(followupSql, /public\.sync_order_addons_on_order_change\(\)/);
  assert.match(followupSql, /revoke all on function %s from public, anon, authenticated/i);
  assert.match(followupSql, /grant execute on function %s to service_role/i);

  for (const rel of [
    "app/api/auth/check-email/route.ts",
    "app/api/auth/guest-session/route.ts",
    "app/api/auth/turnstile/route.ts",
    "app/api/auth/google/route.ts",
    "app/api/order-query/route.ts",
    "app/api/order-query/bind/route.ts",
  ]) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.match(src, /readBoundedJsonBody/, `${rel} must use streaming readBoundedJsonBody`);
  }
});
