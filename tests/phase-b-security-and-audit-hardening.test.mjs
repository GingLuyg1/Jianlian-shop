import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function readRepoFile(relPath) {
  return readFileSync(path.join(ROOT, relPath), "utf8");
}

test("[P0-15] GET /api/admin/reports strips bulk raw table dumps from response", () => {
  const src = readRepoFile("app/api/admin/reports/route.ts");
  assert.match(src, /const\s*\{\s*raw:\s*_omittedRaw,\s*\.\.\.safeReport\s*\}\s*=\s*report/);
  assert.match(src, /NextResponse\.json\(safeReport\)/);
});

test("[P0-01] payment-session-service enforces order.payment_method === channelCode and expiry", () => {
  const src = readRepoFile("lib/payments/payment-session-service.ts");
  assert.match(src, /select\("id,order_no,user_id,status,payment_status,payment_method,payment_expires_at,total_amount,currency"\)/);
  assert.match(src, /ORDER_CHANNEL_MISMATCH/);
  assert.match(src, /business\.channelCode\s*&&\s*business\.channelCode\s*!==\s*channelCode/);
});

test("[P0-03] USDT chain switch enforces account guard, closes legacy sessions, and clamps expiry", () => {
  const orderRoute = readRepoFile("app/api/orders/[orderNo]/switch-usdt-chain/route.ts");
  const rechargeRoute = readRepoFile("app/api/recharges/[rechargeNo]/switch-usdt-chain/route.ts");
  assert.match(orderRoute, /assertUserBusinessAllowed\(supabase,\s*authData\.user\.id,\s*"create_payment"\)/);
  assert.match(orderRoute, /from\("payment_sessions"\)\s*\.update\(/);
  assert.match(orderRoute, /sessionExpiresMs\s*>\s*orderExpiresMs/);
  assert.match(rechargeRoute, /assertUserBusinessAllowed\(supabase,\s*authData\.user\.id,\s*"create_recharge"\)/);
});

test("[P0-06/P0-09/P1-14] xingxuan & didipifa enforce cost circuit breaker, 409 UNCERTAIN, and manual redirect", () => {
  const xx = readRepoFile("lib/providers/xingxuan/fulfillment.ts");
  const dd = readRepoFile("lib/providers/didipifa/fulfillment.ts");
  const ddClient = readRepoFile("lib/providers/didipifa/client.ts");

  assert.match(xx, /XINGXUAN_UNIT_COST_EXCEEDED/);
  assert.match(xx, /XINGXUAN_IDEMPOTENCY_CONFLICT/);
  assert.match(dd, /DIDIPIFA_UNIT_COST_EXCEEDED/);
  assert.match(dd, /DIDIPIFA_IDEMPOTENCY_CONFLICT/);
  assert.match(dd, /DIDIPIFA_ORDER_\$\{statusLower\.toUpperCase\(\)\}/);
  assert.match(ddClient, /redirect:\s*"manual"/);
  assert.match(ddClient, /DIDIPIFA_REDIRECT_REJECTED/);
});

test("[P0-07] POST /api/orders enforces physical shipping address and Muse 6-char invite code", () => {
  const src = readRepoFile("app/api/orders/route.ts");
  assert.match(src, /SHIPPING_ADDRESS_REQUIRED/);
  assert.match(src, /MUSE_INVITE_CODE_REQUIRED/);
  assert.match(src, /MUSE_INVITE_QUANTITY_EXCEEDED/);
});

test("[P0-10] guest-session creates isolated guest accounts without overwriting existing accounts", () => {
  const src = readRepoFile("app/api/auth/guest-session/route.ts");
  assert.match(src, /buildIsolatedGuestEmail/);
  assert.doesNotMatch(src, /updateUserById/);
});

test("[P1-16] HMAC helpers never fall back to NEXT_PUBLIC_SUPABASE_ANON_KEY or hardcoded constants", () => {
  for (const rel of [
    "lib/security/guest-order-cookie.ts",
    "lib/security/turnstile-pass.ts",
    "app/api/order-query/route.ts",
  ]) {
    const src = readRepoFile(rel);
    assert.doesNotMatch(src, /NEXT_PUBLIC_SUPABASE_ANON_KEY/, `${rel} must not use public anon key as HMAC secret`);
    assert.doesNotMatch(src, /fallback"/, `${rel} must not use hardcoded fallback secret`);
  }
});

test("[P1-01/P1-02/P1-20] reconciliation uses service role & strict amountEqual; internal routes use timingSafeEqual", () => {
  const recheck = readRepoFile("app/api/admin/payments/reconciliations/[reconciliationId]/recheck/route.ts");
  assert.match(recheck, /getSupabaseServiceRoleClient\(\)/);

  const recon = readRepoFile("lib/payments/reconciliation-service.ts");
  assert.match(recon, /if\s*\(provider\s*==\s*null\s*\|\|\s*!Number\.isFinite\(provider\)\)\s*return\s*false/);
  assert.match(recon, /provider_amount_missing/);

  for (const rel of [
    "app/api/internal/data-consistency/route.ts",
    "app/api/internal/payments/reconcile/route.ts",
    "app/api/internal/payments/liuhaoyi-alipay-recharge-recovery/route.ts",
    "app/api/internal/payments/liuhaoyi-wechat-recharge-recovery/route.ts",
  ]) {
    const src = readRepoFile(rel);
    assert.match(src, /timingSafeEqual/, `${rel} must compare internal secrets with timingSafeEqual`);
  }
});

test("[Phase B Migration] security & lifecycle hardening SQL is transactional, complete, and respects BEP20 freeze", () => {
  const sql = readRepoFile("supabase/migrations/20261202234000_phase_b_security_and_lifecycle_hardening.sql");
  assert.match(sql, /\bbegin;/i);
  assert.match(sql, /set local lock_timeout\s*=\s*'5s'/i);
  assert.match(sql, /set local statement_timeout\s*=\s*'30s'/i);
  assert.match(sql, /drop policy if exists "Users can view profiles they referred" on public\.profiles/i);
  assert.match(sql, /drop function public\.create_order_with_item\(uuid, integer, text, text, text, text\)/i);
  assert.match(sql, /not public\.is_super_admin\(v_admin_id\)/i);
  assert.match(sql, /REFUND_REQUEST_ID_CONFLICT/);
  assert.match(sql, /live_supplier_reserved/);
  assert.match(sql, /perform public\.release_order_coupon\(p_order_id\)/i);
  assert.match(sql, /current_setting\('role', true\)/i);
  // Must never touch frozen 2026-07 BEP20 automatic settlement procs
  assert.doesNotMatch(sql, /settle_bep20_automatic_overpayment|settle_bep20_underpayment_to_wallet/i);
});
