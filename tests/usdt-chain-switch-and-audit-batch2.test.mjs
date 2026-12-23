import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("order USDT chain switch route enforces ownership, unpaid state, no txHash, and valid chain_payment_sessions status", () => {
  const src = read("app/api/orders/[orderNo]/switch-usdt-chain/route.ts");
  assert.match(src, /supabase\.auth\.getUser\(\)/);
  assert.match(src, /hasGuestOrderAccess/);
  assert.match(src, /checkRateLimit/);
  assert.match(src, /\.eq\("user_id",\s*authData\.user\.id\)/);
  assert.match(src, /order\.status !== "pending_payment" \|\| order\.payment_status !== "unpaid"/);
  assert.match(src, /order\.payment_expires_at/);
  assert.match(src, /submitted_tx_hash/);
  // chain_payment_sessions check constraint permits 'expired', NOT 'closed' or 'cancelled'
  assert.match(src, /status:\s*"expired"/);
  assert.match(src, /createTrc20PaymentSession/);
  assert.match(src, /createBep20PaymentSession/);
  // Must not extend payment_expires_at during chain switch
  assert.doesNotMatch(src, /payment_expires_at:\s*/);
});

test("recharge USDT chain switch route enforces non-guest ownership, unpaid unmatched checks, and closes old session", () => {
  const src = read("app/api/recharges/[rechargeNo]/switch-usdt-chain/route.ts");
  assert.match(src, /isGuestAuthUser\(authData\.user\)/);
  assert.match(src, /\.eq\("user_id",\s*authData\.user\.id\)/);
  assert.match(src, /recharge\.matched_at \|\| recharge\.paid_at/);
  assert.doesNotMatch(src, /tx_hash/);
  assert.match(src, /recharge\.expires_at/);
  assert.match(src, /provider_transaction_id/);
  assert.match(src, /status:\s*"closed"/);
  assert.match(src, /requestedCnyAmount/);
});

test("payment page renders interactive BEP20 <-> TRC20 switch buttons for both order and recharge flows", () => {
  const src = [
    read("app/payment/page.tsx"),
    read("hooks/payment/useRechargePayment.ts"),
    read("hooks/payment/useOrderPayment.ts"),
    read("components/payment/RechargePaymentPage.tsx"),
    read("components/payment/OrderPaymentPage.tsx"),
    read("components/payment/Bep20PaymentPanel.tsx"),
  ].join("\n");
  assert.match(src, /handleSwitchRechargeChain/);
  assert.match(src, /\/api\/recharges\/\$\{encodeURIComponent\(rechargeNo\)\}\/switch-usdt-chain/);
  assert.match(src, /data-testid="recharge-chain-bep20"/);
  assert.match(src, /data-testid="recharge-chain-trc20"/);

  assert.match(src, /handleSwitchOrderChain/);
  assert.match(src, /\/api\/orders\/\$\{encodeURIComponent\(order\.order_no\)\}\/switch-usdt-chain/);
  assert.match(src, /data-testid="order-chain-bep20"/);
  assert.match(src, /data-testid="order-chain-trc20"/);
});

test("/api/account/assets uses selectAllPaginated for full order/recharge totals when list hits 100-row cap", () => {
  const src = read("app/api/account/assets/route.ts");
  assert.match(src, /selectAllPaginated/);
  assert.match(src, /loadOrderAggregateStats/);
  assert.match(src, /loadRechargeAggregateStats/);
  assert.match(src, /ACCOUNT_RECENT_LIST_LIMIT/);
  assert.match(src, /ACCOUNT_AGGREGATE_MAX_ROWS/);
});

test("/admin/finance delegates aggregation to server-side /api/admin/finance/summary with requireApiSuperAdmin", () => {
  const apiSrc = read("app/api/admin/finance/summary/route.ts");
  assert.match(apiSrc, /requireApiSuperAdmin/);
  assert.match(apiSrc, /getShanghaiDayBoundsIso/);
  assert.match(apiSrc, /selectAllPaginated/);
  assert.match(apiSrc, /computeFinanceCostSummary/);
  assert.match(apiSrc, /SUMMARY_MAX_ROWS/);

  const pageSrc = read("app/admin/finance/page.tsx");
  assert.match(pageSrc, /\/api\/admin\/finance\/summary\?from=/);
  assert.doesNotMatch(pageSrc, /getSupabaseBrowserClient/);
  assert.doesNotMatch(pageSrc, /fetchAllClientRows/);
});

test("DatabaseStatusClient separates live schema integrity check from app_migration_history registry", () => {
  const src = read("components/admin/system/DatabaseStatusClient.tsx");
  assert.match(src, /实时结构完整性检查/);
  assert.match(src, /应用升级登记表（仅供参考）/);
  assert.match(src, /未登记 ≠ 未执行/);
  assert.match(src, /app_migration_history/);
});

test("promotion service_role compat migration preserves SECURITY DEFINER, search_path, and checks session role", () => {
  const sql = read("supabase/migrations/20261202190500_promotion_rpc_service_role_compat.sql");
  assert.match(sql, /set local lock_timeout = '5s'/);
  assert.match(sql, /set local statement_timeout = '30s'/);
  assert.match(sql, /current_setting\('role', true\)/);
  assert.match(sql, /auth\.role\(\)/);
  assert.match(sql, /record_user_network_and_evaluate_referral/);
  assert.match(sql, /sync_referral_commission_for_order/);
  assert.match(sql, /sync_referral_commission_for_recharge/);
  assert.match(sql, /interval '72 hours'/);
});
