import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

const root = process.cwd();

function readRel(relPath) {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

function loadTs(relPath) {
  const fullPath = path.join(root, relPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });
  const mod = { exports: {} };
  const fn = new Function("exports", "module", outputText);
  fn(mod.exports, mod);
  return mod.exports;
}

test("deriveReconciliationLiveState and isReconciliationTrulyActionable enforce fail-safe suppression rules", () => {
  const {
    deriveReconciliationLiveState,
    isReconciliationTrulyActionable,
  } = loadTs("lib/payments/reconciliation-live-display.ts");

  // Historical query_failed but session subsequently paid -> auto_paid (no longer actionable)
  const autoPaid = { result: "query_failed", session_status: "paid", provider_status: null, risk_level: "low" };
  assert.equal(deriveReconciliationLiveState(autoPaid), "auto_paid");
  assert.equal(isReconciliationTrulyActionable(autoPaid), false);

  // Historical query_failed and session expired unpaid -> session_closed (no longer actionable)
  const expiredUnpaid = { result: "query_failed", session_status: "expired", provider_status: null, risk_level: "low" };
  assert.equal(deriveReconciliationLiveState(expiredUnpaid), "session_closed");
  assert.equal(isReconciliationTrulyActionable(expiredUnpaid), false);

  // Late payment (provider paid while session expired) -> NEVER suppressed
  const latePaid = { result: "mismatched", session_status: "expired", provider_status: "paid", risk_level: "medium" };
  assert.equal(deriveReconciliationLiveState(latePaid), null);
  assert.equal(isReconciliationTrulyActionable(latePaid), true);

  // High risk anomaly -> NEVER suppressed regardless of session status
  const highRisk = { result: "query_failed", session_status: "paid", provider_status: "paid", risk_level: "high" };
  assert.equal(deriveReconciliationLiveState(highRisk), null);
  assert.equal(isReconciliationTrulyActionable(highRisk), true);

  // Still pending session with query_failed -> stays actionable
  const stillPending = { result: "query_failed", session_status: "pending", provider_status: null, risk_level: "low" };
  assert.equal(deriveReconciliationLiveState(stillPending), null);
  assert.equal(isReconciliationTrulyActionable(stillPending), true);
});

test("reconciliation and callback panels use AdminGlassSelect with zero native <select> and live state convergence", () => {
  const reconSrc = readRel("components/admin/payments/AdminReconciliationPanel.tsx");
  assert.doesNotMatch(reconSrc, /<select\b/);
  assert.match(reconSrc, /AdminGlassSelect/);
  assert.match(reconSrc, /deriveReconciliationLiveState/);
  assert.match(reconSrc, /isReconciliationTrulyActionable/);
  assert.match(reconSrc, /已付款闭环/);
  assert.match(reconSrc, /已过期未付/);

  const callbackSrc = readRel("components/admin/payments/AdminPaymentCallbackPanel.tsx");
  assert.doesNotMatch(callbackSrc, /<select\b/);
  assert.match(callbackSrc, /AdminGlassSelect/);

  const apiSrc = readRel("app/api/admin/payments/reconciliations/route.ts");
  assert.match(apiSrc, /isReconciliationTrulyActionable/);
  assert.match(apiSrc, /session_status/);
});

test("admin orders table renders payment channel column immediately to the right of status with updated colSpan", () => {
  const ordersSrc = readRel("app/admin/orders/page.tsx");
  assert.match(ordersSrc, /getPaymentMethodLabel/);
  assert.match(
    ordersSrc,
    />状态<\/th>\s*<th[^>]*>支付渠道<\/th>\s*<th[^>]*>交付方式<\/th>/
  );
  assert.match(ordersSrc, /getOrderPaymentChannelBadgeClass\(order\.payment_method\)/);
  assert.match(ordersSrc, /colSpan=\{9\}/);
});
