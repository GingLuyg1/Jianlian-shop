import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import esbuild from "esbuild";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const read = (relPath) => fs.readFileSync(path.join(ROOT, relPath), "utf8");

function loadCountdownHelpers() {
  const fullPath = path.join(ROOT, "components/ui/CountdownTimer.tsx");
  const source = fs.readFileSync(fullPath, "utf8");
  const { code } = esbuild.transformSync(source, {
    loader: "tsx",
    format: "cjs",
    target: "node20",
    sourcefile: fullPath,
  });
  const mod = { exports: {} };
  const fakeRequire = (specifier) => {
    if (specifier === "react") {
      return {
        useEffect: () => {},
        useRef: (v) => ({ current: v }),
        useState: (init) => [typeof init === "function" ? init() : init, () => {}],
      };
    }
    throw new Error(`Unexpected import in CountdownTimer helper test: ${specifier}`);
  };
  const fn = new Function("exports", "require", "module", code);
  fn(mod.exports, fakeRequire, mod);
  return mod.exports;
}

test("[WP5-01] CountdownTimer pure helpers compute deadlines, mm:ss formatting, and clamping accurately", () => {
  const { parseDeadlineMs, computeCountdownState } = loadCountdownHelpers();

  assert.equal(parseDeadlineMs(null), null);
  assert.equal(parseDeadlineMs(""), null);
  assert.equal(parseDeadlineMs("invalid-date"), null);
  assert.equal(parseDeadlineMs(1700000000000), 1700000000000);
  assert.equal(parseDeadlineMs("2026-12-17T08:00:00.000Z"), Date.parse("2026-12-17T08:00:00.000Z"));

  const base = 1_700_000_000_000;
  const active = computeCountdownState(base + 125_000, base, 600);
  assert.equal(active.expired, false);
  assert.equal(active.remainingSeconds, 125);
  assert.equal(active.formattedMmSs, "02:05");
  assert.ok(active.pct > 20 && active.pct < 21.5);

  const overTotal = computeCountdownState(base + 999_000, base, 60);
  assert.equal(overTotal.pct, 100);

  const expired = computeCountdownState(base - 1000, base, 600);
  assert.equal(expired.expired, true);
  assert.equal(expired.remainingSeconds, 0);
  assert.equal(expired.pct, 0);
  assert.equal(expired.formattedMmSs, "00:00");
});

test("[WP5-02] order-success page adds bounded backoff polling, manual refresh, go-pay action, and removes misleading success copy when unpaid", () => {
  const src = read("app/order-success/page.tsx");

  assert.match(src, /PENDING_PAYMENT_POLL_DELAYS_MS\s*=\s*\[[\s\S]*3000[\s\S]*5000[\s\S]*8000[\s\S]*12000/);
  assert.match(src, /document\.hidden/);
  assert.match(src, /visibilitychange/);
  assert.match(src, /data-testid="order-success-pending-payment-card"/);
  assert.match(src, /data-testid="order-success-go-pay-btn"/);
  assert.match(src, /data-testid="order-success-manual-refresh-btn"/);
  assert.match(src, /前往支付/);
  assert.match(src, /手动刷新状态/);
  assert.match(src, /订单待支付/);
  assert.doesNotMatch(src, /"订单创建成功"/);
  // Preserved contracts
  assert.match(src, /const loadOrder = useCallback\(async \(options\?: \{ silent\?: boolean \}\)/);
  assert.match(src, /onDelivered=\{handleDelivered\}/);
  assert.match(src, /void loadOrder\(\{ silent: true \}\)/);
  assert.match(src, /formatCustomerVisibleOrderNote\(order\?\.customer_note\)/);
  assert.match(src, /viewportLocked/);
  assert.match(src, /StorefrontScrollFadePanel/);
  assert.match(src, /<OrderAddonsSummaryCard/);
  assert.match(src, /\/temp-phone\?tab=workbench&order=/);
  assert.match(src, /全球接码工作台/);
});

test("[WP5-03] TempPhoneWorkspaceClient guards checkout with submittingRef + intent-stable idempotency, polls all pending activations, and isolates 1Hz countdown", () => {
  const src = read("components/temp-phone/TempPhoneWorkspaceClient.tsx");

  assert.match(src, /const submittingRef = useRef\(false\)/);
  assert.match(src, /if \(submittingRef\.current \|\| submitting\) return/);
  assert.match(src, /checkoutIdempotencyRef/);
  assert.match(src, /intentFingerprint/);
  assert.match(src, /checkoutIdempotencyRef\.current = null/);
  assert.match(src, /pollingIdsRef = useRef<Set<string>>\(new Set\(\)\)/);
  assert.match(src, /if \(pollingIdsRef\.current\.has\(id\)\) return/);
  assert.match(src, /if \(document\.hidden\) return/);
  assert.match(src, /for \(const id of ids\)/);
  assert.doesNotMatch(src, /pendingList\[0\]/);
  assert.doesNotMatch(src, /setInterval\(\(\) => setNowMs\(Date\.now\(\)\),\s*1000\)/);
  assert.match(src, /import \{ CountdownTimer \} from "@\/components\/ui\/CountdownTimer"/);
  assert.match(src, /!isGuestAuthUser\(user\)/);
});

test("[WP5-04] ApiOtpWorkspaceClient filters guest fake emails, enforces guest balance block, adds submittingRef + stable idempotency, and debounces/aborts order search", () => {
  const src = read("components/api-otp/ApiOtpWorkspaceClient.tsx");

  assert.match(src, /import \{ isGuestAuthUser \} from "@\/lib\/auth\/guest-user"/);
  assert.match(src, /const isGuestUser = !user \|\| isGuestAuthUser\(user\)/);
  assert.match(src, /@guest\.jianlian\.shop/);
  assert.match(src, /isGuestUser=\{isGuestUser\}/);
  assert.doesNotMatch(src, /isGuestUser=\{!user\}/);
  assert.match(src, /if \(isGuestUser && paymentMethod === "balance"\)/);
  assert.match(src, /const submittingRef = useRef\(false\)/);
  assert.match(src, /checkoutIdempotencyRef/);
  assert.match(src, /ORDER_SEARCH_DEBOUNCE_MS = 300/);
  assert.match(src, /ordersAbortRef = useRef<AbortController \| null>\(null\)/);
  assert.match(src, /ordersRequestSeqRef = useRef\(0\)/);
  assert.match(src, /signal:\s*controller\.signal/);
  assert.match(src, /if \(reqSeq !== ordersRequestSeqRef\.current \|\| controller\.signal\.aborted\) return/);
});

test("[WP5-05] OrderPaymentPage deduplicates safety modal by order_no and useOrderPayment guards queryStatus races + fiat poll backoff/expiry stop", () => {
  const page = read("components/payment/OrderPaymentPage.tsx");
  const hook = read("hooks/payment/useOrderPayment.ts");

  assert.match(page, /const currentNoticeKey = order\?\.order_no \?\? "";/);
  assert.doesNotMatch(page, /\$\{order\.order_no\}:\$\{session\?\.sessionNo/);

  assert.match(hook, /activeSessionNoRef/);
  assert.match(hook, /async function queryStatus\(sessionNo: string\)[\s\S]*requestEpoch !== orderSwitchEpochRef\.current[\s\S]*activeSessionNoRef\.current !== sessionNo/);
  assert.match(hook, /FIAT_POLL_BACKOFF_MS = \[5000, 8000, 12000, 20000\]/);
  assert.match(hook, /sessionExpiredByClock \|\|\s*sessionPaymentBlocked \|\|\s*secondsLeft\(session\?\.expiresAt\) <= 0/);
});

test("[WP5-06] TurnstileWidget uses a module-level script state machine with timeout fallback and preserves error-callback contract", () => {
  const src = read("components/security/TurnstileWidget.tsx");

  assert.match(src, /type TurnstileScriptState = "idle" \| "loading" \| "loaded" \| "error"/);
  assert.match(src, /TURNSTILE_SCRIPT_TIMEOUT_MS = 15_000/);
  assert.match(src, /turnstileScriptListeners/);
  assert.match(src, /size:\s*"flexible"/);
  assert.match(src, /overflow-hidden/);
  assert.match(src, /data-testid="turnstile-manual-retry-btn"/);

  const errCbIdx = src.lastIndexOf('"error-callback":');
  const errCbBlock = src.slice(errCbIdx, src.indexOf("});", errCbIdx));
  assert.doesNotMatch(errCbBlock, /onExpireRef\.current/);
  assert.match(errCbBlock, /setLoadError\(true\)/);
});

test("[WP5-07] Account security page resets Turnstile, validates confirmPassword in email reset, computes dynamic security score, sanitizes errors, and removes 1Hz intervals", () => {
  const src = read("app/account/security/page.tsx");

  assert.doesNotMatch(src, /高 · 95分/);
  assert.doesNotMatch(src, /width:\s*"92%"/);
  assert.match(src, /data-testid="security-score-badge"/);
  assert.match(src, /width:\s*`\$\{securityProfile\.score\}%`/);
  assert.match(src, /onExpire=\{resetSecurityTurnstile\}/);
  assert.doesNotMatch(src, /onExpire=\{\(\) => setCfVerified\(false\)\}/);
  assert.match(src, /id="sec-email-confirm-pwd"/);
  assert.match(src, /confirmPassword:\s*emailPwdForm\.confirmPassword/);
  assert.doesNotMatch(src, /confirmPassword:\s*emailPwdForm\.newPassword/);
  assert.match(src, /function formatSecurityError\(/);
  assert.match(src, /getSafeAuthErrorMessage\(err,\s*fallback\)/);
  assert.doesNotMatch(src, /setInterval\(/);
  assert.match(src, /CountdownTimer/);
  assert.match(src, /data-account-page="\/account\/security"[\s\S]*md:h-full md:overflow-hidden/);
});

test("[WP5-08] EcoTransferOutModal adds submittingRef, resets targetSite on open & cancels in-flight status on close, removes unusable quick amounts, fixes mobile layout, isolates countdown, and unifies NaifuAir EN branding", () => {
  const modal = read("components/eco-transfer/EcoTransferOutModal.tsx");
  const dict = read("lib/i18n/dictionaries/account-promo.ts");

  assert.match(modal, /submittingRef = useRef<boolean>\(false\)/);
  assert.match(modal, /setTargetSite\("weavetok"\)/);
  assert.match(modal, /statusRequestSeqRef\.current \+= 1/);
  assert.doesNotMatch(modal, /QUICK_YUAN_AMOUNTS/);
  assert.doesNotMatch(modal, /最大可转/);
  assert.doesNotMatch(modal, /opacity-0/);
  assert.match(modal, /grid-cols-1 gap-2\.5 sm:grid-cols-2/);
  assert.match(modal, /flex-col gap-2 sm:flex-row sm:items-center/);
  assert.doesNotMatch(modal, /window\.setInterval\(/);
  assert.match(modal, /CountdownTimer/);

  assert.match(dict, /"奶芙云":\s*"NaifuAir"/);
  assert.doesNotMatch(dict, /Naifu Cloud/);
  assert.match(dict, /"本人邮箱：":/);
  assert.match(dict, /"同邮箱已核验：":/);
  assert.match(dict, /"72h 冻结中":/);
});

test("[WP5-09] useCheckoutState resets stale form state on productId change and resets guest Turnstile on all submission failure paths", () => {
  const src = read("hooks/checkout/useCheckoutState.ts");

  assert.match(src, /prevProductIdRef/);
  assert.match(src, /if \(prevProductIdRef\.current === productId\) return/);
  assert.match(src, /setMuseInviteCode\(""\)/);
  assert.match(src, /setCustomerNote\(""\)/);
  assert.match(src, /setCouponCode\(""\)/);
  assert.match(src, /userPickedPaymentRef\.current = false/);
  assert.match(src, /const resetGuestTurnstileToken = \(\) =>/);
  const resetCalls = src.match(/resetGuestTurnstileToken\(\)/g) ?? [];
  assert.ok(resetCalls.length >= 3, `expected >= 3 resetGuestTurnstileToken() calls across failure paths, got ${resetCalls.length}`);
});

test("[WP5-10] AdminModulePermissionsPanel preserves other admins' unsaved permission drafts when saving a single row", () => {
  const src = read("components/admin/settings/AdminModulePermissionsPanel.tsx");

  assert.match(src, /onlyResetUserId\?: string/);
  assert.match(src, /if \(onlyResetUserId && row\.user_id !== onlyResetUserId\)/);
  assert.match(src, /wasDirty && prevDraft \? prevDraft : serverPerms/);
  assert.match(src, /await loadAdminUsers\(\{ silent: true, onlyResetUserId: row\.user_id \}\)/);
});

test("[WP5-11] Orders page removes admin-demo-orders completely, strips hardcoded personal email and isolates otpCountdown 1Hz timer", () => {
  const ordersPage = read("app/account/orders/page.tsx");
  const orderSuccess = read("app/order-success/page.tsx");

  assert.equal(fs.existsSync(path.join(process.cwd(), "lib/orders/admin-demo-orders.ts")), false);
  assert.doesNotMatch(ordersPage, /gac000189@gmail\.com/i);
  assert.doesNotMatch(ordersPage, /isAdminDemoOrderNo/);
  assert.doesNotMatch(orderSuccess, /isAdminDemoOrderNo|JL-DEMO-/);
  assert.doesNotMatch(ordersPage, /setOtpCountdown\(/);
  assert.match(ordersPage, /otpCooldownUntilMs/);
  assert.match(ordersPage, /CountdownTimer/);
});

test("[WP5-12] AccountRechargeContent removes top-level 1Hz historyNowTick interval and isolates countdown inside each record row", () => {
  const src = read("components/account/AccountRechargeContent.tsx");

  assert.doesNotMatch(src, /historyNowTick/);
  assert.doesNotMatch(src, /setInterval\(\(\) => setHistoryNowTick/);
  assert.match(src, /function RechargeRecordRow\(/);
  assert.match(src, /useExpiryReached\(/);
  assert.match(src, /<CountdownTimer/);
});
