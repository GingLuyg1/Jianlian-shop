import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  classifyLookupQuery,
  deriveOrderLookupAdvice,
  deriveRechargeLookupAdvice,
} from "../../lib/admin/lookup-classifier.mjs";

function read(rel) {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

test("[LOOKUP-CLASSIFIER] accurately classifies order/recharge/session/refund/reconciliation/hash/email/uuid", () => {
  assert.equal(classifyLookupQuery("JL202612090735459309").kind, "order_no");
  assert.equal(classifyLookupQuery("rc202612100001").kind, "recharge_no");
  assert.equal(classifyLookupQuery("PS20261209164532PSWD5X").kind, "session_no");
  assert.equal(classifyLookupQuery("PAY202612101122").kind, "payment_no");
  assert.equal(classifyLookupQuery("RF202612109988").kind, "refund_no");
  assert.equal(classifyLookupQuery("BT202612107766").kind, "balance_tx_no");
  assert.equal(classifyLookupQuery("REC202612105544").kind, "reconciliation_no");
  assert.equal(
    classifyLookupQuery("0x" + "a1".repeat(32)).kind,
    "tx_hash"
  );
  assert.equal(classifyLookupQuery("buyer@example.com").kind, "email");
  assert.equal(
    classifyLookupQuery("991e44d2-8f17-4f12-b8a0-a79abce41d0c").kind,
    "uuid"
  );
  assert.equal(classifyLookupQuery("2026120915354820383").kind, "provider_or_keyword");
});

test("[LOOKUP-ADVICE] produces accurate next-action guidance for order and recharge states", () => {
  const mismatch = deriveOrderLookupAdvice({
    status: "expired",
    paymentStatus: "unpaid",
    hasMismatchedReconciliation: true,
  });
  assert.equal(mismatch.tone, "danger");
  assert.equal(mismatch.suggestedAction, "recheck_reconciliation");

  const undelivered = deriveOrderLookupAdvice({
    status: "processing",
    paymentStatus: "paid",
    deliveryStatus: "failed",
  });
  assert.equal(undelivered.tone, "warning");
  assert.equal(undelivered.suggestedAction, "retry_auto_delivery");

  const unpaid = deriveOrderLookupAdvice({
    status: "pending_payment",
    paymentStatus: "unpaid",
  });
  assert.equal(unpaid.tone, "info");
  assert.equal(unpaid.suggestedAction, "expire_unpaid_order");

  const ok = deriveOrderLookupAdvice({
    status: "completed",
    paymentStatus: "paid",
    deliveryStatus: "delivered",
  });
  assert.equal(ok.tone, "success");

  const recReview = deriveRechargeLookupAdvice({ status: "pending_review" });
  assert.equal(recReview.tone, "warning");
  assert.equal(recReview.suggestedAction, "review_recharge");

  const recMismatch = deriveRechargeLookupAdvice({
    status: "expired",
    hasMismatchedReconciliation: true,
  });
  assert.equal(recMismatch.tone, "danger");
});

test("[LOOKUP-SECURITY] /api/admin/lookup is strictly read-only, admin-guarded, audited, and guest-email safe", () => {
  const routeSrc = read("app/api/admin/lookup/route.ts");
  const serviceSrc = read("lib/admin/lookup-service.ts");

  assert.match(routeSrc, /getServerAdminContext\(\)/);
  assert.match(routeSrc, /checkRateLimit\("order_lookup"/);
  assert.match(routeSrc, /writeAdminAuditLog/);
  assert.match(routeSrc, /Cache-Control": "no-store/);
  assert.doesNotMatch(routeSrc, /export async function (POST|PATCH|PUT|DELETE)/);

  assert.match(serviceSrc, /import "server-only"/);
  assert.match(serviceSrc, /sanitizeAdminEmail/);
  assert.match(serviceSrc, /pickPreferredEmail/);
  assert.match(serviceSrc, /resolveGuestContactEmailsByUserIds/);
  assert.doesNotMatch(serviceSrc, /encrypted_content/);
});

test("[LIQUID-GLASS-P1] glass primitives are pure CSS with reduced-motion fallback and 6-group nav includes /admin/lookup", () => {
  const css = read("components/admin/glass/AdminLiquidGlass.module.css");
  const nav = read("components/admin/admin-navigation.ts");
  const topBar = read("components/admin/AdminTopBar.tsx");

  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /backdrop-filter:/);
  assert.match(nav, /key: "trade"[\s\S]*label: "查单工作台", href: "\/admin\/lookup"/);
  assert.match(nav, /key: "products"[\s\S]*label: "商品与货源"/);
  assert.match(nav, /key: "users"[\s\S]*label: "用户与客服"/);
  assert.match(nav, /key: "operations"[\s\S]*label: "运营设置"/);
  assert.match(nav, /key: "system"[\s\S]*label: "系统运维"/);
  assert.match(topBar, /href="\/admin\/lookup"/);
});
