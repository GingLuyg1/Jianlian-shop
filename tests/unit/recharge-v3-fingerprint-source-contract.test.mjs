import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const migration = fs.readFileSync("supabase/migrations/20260814171000_account_recharge_amount_fingerprint_v3.sql", "utf8");
const createRoute = fs.readFileSync("app/api/recharges/route.ts", "utf8");
const verifyRoute = fs.readFileSync("app/api/recharges/[rechargeNo]/bep20/verify/route.ts", "utf8");
const ui = fs.readFileSync("components/account/AccountRechargeContent.tsx", "utf8");
const paymentEntry = fs.readFileSync("app/payment/page.tsx", "utf8");
const paymentHelpers = fs.readFileSync("components/payment/payment-helpers.ts", "utf8");
const rechargeHook = fs.readFileSync("hooks/payment/useRechargePayment.ts", "utf8");
const rechargePage = fs.readFileSync("components/payment/RechargePaymentPage.tsx", "utf8");
const paymentWidgets = fs.readFileSync("components/payment/PaymentQrWidgets.tsx", "utf8");
const paymentPage = [
  paymentEntry,
  paymentHelpers,
  rechargeHook,
  rechargePage,
  paymentWidgets,
].join("\n");
const bep20ChainService = fs.readFileSync("lib/payments/bep20-chain-service.ts", "utf8");
const bep20RechargeScanner = fs.readFileSync("lib/recharges/bep20-recharge-scanner.ts", "utf8");

test("V3 reserves a four-decimal fingerprint with a reuse quarantine", () => {
  assert.match(migration, /reserve_account_recharge_usdt_fingerprint_v3/);
  assert.match(migration, /numeric\(36, 4\)/);
  assert.match(migration, /interval '24 hours'/);
  assert.match(createRoute, /createAccountRechargeExpiryWindow\(\)/);
  assert.doesNotMatch(createRoute, /20 \* 60 \* 1000/);
  assert.match(createRoute, /reserve_account_recharge_usdt_fingerprint_v3/);
});

test("V3 credits requested CNY instead of recalculating from actual USDT", () => {
  assert.match(migration, /credited_cny := target_recharge\.requested_cny_amount/);
  assert.match(migration, /credit_policy', 'requested_cny_exact'/);
  assert.doesNotMatch(
    migration.slice(migration.indexOf("create or replace function public.complete_account_recharge_usdt_cny_v1")),
    /credited_cny\s*:=\s*trunc\(target_recharge\.actual_received_usdt\s*\*/
  );
});

test("manual TxHash fallback requires the exact fingerprint and respects expiry", () => {
  assert.match(verifyRoute, /RECHARGE_AMOUNT_MISMATCH/);
  assert.match(verifyRoute, /RECHARGE_PAYMENT_EXPIRED/);
  assert.match(verifyRoute, /compareRechargeDecimals\(evidence\.actualReceivedUsdt, expectedUsdtAmount\) !== 0/);
  assert.match(paymentPage, /canSubmitRechargeTxHash/);
  assert.ok(paymentPage.includes("/bep20/verify"));
  assert.doesNotMatch(ui, /输入 BEP20 TxHash/);
});

test("manual BEP20 receipt inspection can use a dedicated RPC without changing scanner RPC", () => {
  const manualConfig = bep20ChainService.slice(
    bep20ChainService.indexOf("function readBep20ManualVerificationConfig"),
    bep20ChainService.indexOf("async function assertConfiguredTokenDecimals"),
  );
  assert.match(manualConfig, /process\.env\.BSC_RECEIPT_RPC_URL \|\| process\.env\.BSC_RPC_URL/);
  assert.match(manualConfig, /return \{ \.\.\.config, rpcUrl \}/);

  const rechargeInspection = bep20ChainService.slice(
    bep20ChainService.indexOf("export async function inspectAccountRechargeBep20Transfer"),
    bep20ChainService.indexOf("export async function recheckAdminBep20ChainPaymentSession"),
  );
  assert.match(rechargeInspection, /const config = readBep20ManualVerificationConfig\(\)/);
  assert.match(rechargeInspection, /assertConfiguredTokenDecimals\(config\)/);
  assert.match(rechargeInspection, /loadReceipt\(config, txHash\)/);
  assert.match(rechargeInspection, /findUsdtTransfer\(config, receipt, txHash\)/);

  assert.match(bep20RechargeScanner, /process\.env\.BSC_RPC_URL/);
  assert.doesNotMatch(bep20RechargeScanner, /BSC_RECEIPT_RPC_URL/);
});

test("account recharge stays scrollable and presents the minimal BEP20 flow", () => {
  assert.doesNotMatch(ui, /h-\[calc\(100dvh-87px\)\]/);
  assert.doesNotMatch(ui, /contentClassName="[^"]*overflow-hidden/);
  assert.match(ui, /账户充值/);
  assert.match(ui, /请选择可用渠道，填写充值金额，付款信息以创建后的充值单为准/);
  assert.match(paymentPage, /BNB Smart Chain/);
  assert.doesNotMatch(ui, /今日结算汇率/);
  assert.match(ui, /预计应付/);
  assert.match(ui, /创建充值单/);
  assert.doesNotMatch(ui, /USDT-BEP20 付款信息/);
  assert.match(paymentPage, /canTransfer && recharge\.paymentAddress/);
  assert.doesNotMatch(ui, /付款后人工审核|人工付款信息/);
  assert.doesNotMatch(ui, /最终按链上实际到账 USDT 与本单锁定汇率折算人民币|少付或多付均按实收结算/);
  assert.match(ui, /payableDisplay =[^;]+expectedUsdtAmount[\s\S]*label="预计应付" value=\{payableDisplay\}/);
  assert.doesNotMatch(ui, /请精确支付|RechargeBep20VerifyForm/);
  assert.match(paymentPage, /recharge\.expectedUsdtAmount/);
  assert.match(paymentPage, /人工复核/);
  assert.match(ui, /calculateExpectedUsdtAmount\(requestedCnyAmount, dailyRate\.settlementRate\)/);
});

test("recharge creation enters an isolated payment recharge mode", () => {
  assert.match(ui, /new URLSearchParams\(\{\s*recharge:\s*result\.rechargeNo\s*\}\)/);
  assert.match(ui, /if \(!response\.ok\) \{[\s\S]*?throw new Error\([\s\S]{0,180}if \(result\?\.rechargeNo\) \{[\s\S]{0,700}router\.push\(`\/payment\?\$\{paymentQuery\.toString\(\)\}`\)/);
  assert.match(ui, /client_request_id: clientRequestIdRef\.current/);
  assert.match(ui, /hasValidAmount && !isSubmitting/);
  assert.match(ui, /<div className=\{channelGridStyles\.grid\}>/);
  assert.match(paymentPage, /searchParams\.get\("recharge"\)/);
  assert.match(paymentPage, /const paymentMode = rechargeNo \? "recharge" : "order"/);
  assert.match(paymentPage, /paymentMode === "recharge"[\s\S]{0,100}<RechargePaymentPage/);

  const terminalStatuses = paymentHelpers.slice(
    paymentHelpers.indexOf("const RECHARGE_TERMINAL_STATUSES"),
  );
  assert.match(terminalStatuses, /"succeeded"[\s\S]*"rejected"[\s\S]*"cancelled"[\s\S]*"expired"/);
  assert.doesNotMatch(terminalStatuses, /"failed"|"paid"|"closed"/);

  const rechargeMode = [rechargeHook, rechargePage].join("\n");
  assert.match(rechargeMode, /fetch\(`\/api\/recharges\/\$\{encodeURIComponent\(rechargeNo\)\}`/);
  assert.match(rechargeMode, /\/api\/recharges\/\$\{encodeURIComponent\(rechargeNo\)\}\/bep20\/verify/);
  assert.match(rechargeMode, /\/api\/recharges\/\$\{encodeURIComponent\(rechargeNo\)\}\/trc20\/verify/);
  assert.match(rechargeMode, /body: JSON\.stringify\(\{ txHash: txHash\.trim\(\) \}\)/);
  assert.doesNotMatch(rechargeMode, /\/api\/payments\/bep20\/(?:session|verify)|\/api\/orders\//);
  assert.doesNotMatch(rechargeMode, /businessType:\s*"order"|setOrder\(|OrderRecord/);

  for (const field of [
    "requestedCnyAmount",
    "expectedUsdtAmount",
    "actualReceivedUsdt",
    "creditedCnyAmount",
    "paymentAddress",
    "paymentTokenContract",
    "expiresAt",
    "status",
  ]) assert.match(rechargeMode, new RegExp(`\\b${field}\\b`));
  assert.doesNotMatch(rechargePage, /锁定汇率|1 USDT =/);

  assert.match(rechargeMode, /document\.hidden \? 30000 : elapsed < 120000 \? 4000 : 10000/);
  assert.match(rechargeMode, /RECHARGE_TERMINAL_STATUSES\.has/);
  assert.match(rechargeMode, /const succeeded = rechargeStatus === "succeeded"/);
  assert.match(rechargeMode, /if \(!succeeded \|\| balanceNotificationRechargeRef\.current === rechargeNo\) return;[\s\S]{0,180}notifyAccountBalanceUpdated\(\)/);
  assert.match(rechargeMode, /\["pending", "waiting_payment"\]\.includes\(rechargeStatus\)/);
  assert.match(rechargeMode, /当前充值正在处理或等待人工复核，请勿重复付款/);
  assert.match(rechargeMode, /document\.addEventListener\("visibilitychange"/);
  assert.match(rechargeMode, /document\.removeEventListener\("visibilitychange"/);
  assert.match(rechargeMode, /TxHash/);
});
