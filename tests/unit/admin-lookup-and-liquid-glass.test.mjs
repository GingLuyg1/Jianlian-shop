import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  classifyLookupQuery,
  deriveOrderLookupAdvice,
  deriveRechargeLookupAdvice,
} from "../../lib/admin/lookup-classifier.mjs";
import {
  getCombinedOrderStatusBadge,
  mapCombinedStatusFilterToParams,
} from "../../lib/orders/combined-order-status.mjs";
import { humanizeErrorMessage } from "../../lib/errors/humanize-error.mjs";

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
  assert.match(routeSrc, /checkRateLimit\("admin_lookup"/);
  assert.match(routeSrc, /writeAdminAuditLog/);
  assert.match(routeSrc, /Cache-Control": "no-store/);
  assert.doesNotMatch(routeSrc, /export async function (POST|PATCH|PUT|DELETE)/);

  assert.match(serviceSrc, /import "server-only"/);
  assert.match(serviceSrc, /sanitizeAdminEmail/);
  assert.match(serviceSrc, /pickPreferredEmail/);
  assert.match(serviceSrc, /resolveGuestContactEmailsByUserIds/);
  assert.doesNotMatch(serviceSrc, /encrypted_content/);
});

test("[LIQUID-GLASS-P1] glass primitives are pure CSS with reduced-motion fallback and main nav hides /admin/lookup button while keeping route prefix", () => {
  const css = read("components/admin/glass/AdminLiquidGlass.module.css");
  const nav = read("components/admin/admin-navigation.ts");
  const topBar = read("components/admin/AdminTopBar.tsx");

  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /backdrop-filter:/);
  assert.match(nav, /key: "trade"[\s\S]*routePrefixes:\s*\[[\s\S]*"\/admin\/lookup"/);
  assert.doesNotMatch(nav, /label: "查单工作台"/);
  assert.match(nav, /key: "products"[\s\S]*label: "商品与货源"/);
  assert.match(nav, /key: "users"[\s\S]*label: "用户与客服"/);
  assert.match(nav, /key: "operations"[\s\S]*label: "运营设置"/);
  assert.match(nav, /key: "system"[\s\S]*label: "系统运维"/);
  assert.doesNotMatch(topBar, /href="\/admin\/lookup"/);
});

test("[P3-GOVERNANCE-AND-SAFETY] wires user governance, risk decisions, mark_failed, SNPay fee lock, and deduped TG announcement", () => {
  const userPage = read("app/admin/users/[userId]/page.tsx");
  const userGov = read("components/admin/users/AdminUserGovernanceCard.tsx");
  const riskPage = read("app/admin/risk/[id]/page.tsx");
  const riskBar = read("components/admin/risk/AdminRiskDecisionBar.tsx");
  const lookupUi = read("components/admin/lookup/AdminLookupWorkspace.tsx");
  const payPanel = read("components/admin/payments/PaymentSettingsPanel.tsx");
  const settingsApi = read("app/api/admin/settings/route.ts");
  const settingsPage = read("app/admin/settings/page.tsx");

  assert.match(userPage, /AdminUserGovernanceCard/);
  assert.match(userGov, /\/api\/admin\/users\/\$\{userId\}\/actions/);
  assert.match(userGov, /update_account_status/);
  assert.match(userGov, /update_risk_status/);
  assert.match(userGov, /adjust_balance/);
  assert.match(userGov, /confirmKeyword: "CONFIRM"/);

  assert.match(riskPage, /AdminRiskDecisionBar/);
  assert.match(riskBar, /\/api\/admin\/risk\/\$\{eventId\}/);
  assert.match(riskBar, /confirmHighRisk: isHighRisk/);

  assert.match(lookupUi, /action: "mark_failed"/);
  assert.match(payPanel, /disabled=\{channel\.provider === "snpay"\}/);
  assert.match(payPanel, /订单 BEP20 收款地址读取服务器环境变量/);
  assert.match(settingsApi, /nextAnnouncement !== previousAnnouncement/);
  assert.match(settingsPage, /页头与页脚显示名称（不影响 SEO）/);
});

test("[P4-P5-TRADE-AND-OPS-POLISH] trade and operations pages remove redundant lookup buttons and hint banners while AdminPageShell renders description", () => {
  const shell = read("components/admin/AdminPageShell.tsx");
  const orders = read("app/admin/orders/page.tsx");
  const payments = read("components/admin/payments/AdminPaymentRecordsPage.tsx");
  const refunds = read("app/admin/refunds/page.tsx");
  const inventory = read("app/admin/inventory/page.tsx");
  const risk = read("app/admin/risk/page.tsx");
  const coupons = read("app/admin/coupons/page.tsx");

  assert.match(shell, /\{description \?/);
  assert.match(orders, /getCombinedOrderStatusBadge/);
  for (const src of [orders, payments, refunds, inventory, risk, coupons]) {
    assert.doesNotMatch(src, /GlassOpsHintBanner/);
    assert.doesNotMatch(src, /lookupHref="\/admin\/lookup"/);
    assert.doesNotMatch(src, /href="\/admin\/lookup"/);
    assert.doesNotMatch(src, /查单工作台/);
  }
});

test("[ORDERS-COMBINED-STATUS-AND-ZH-ERRORS] combines order/payment statuses without hiding anomalies and humanizes English error codes", () => {
  assert.equal(getCombinedOrderStatusBadge("pending_payment", "unpaid").label, "待支付");
  assert.equal(getCombinedOrderStatusBadge("completed", "paid").label, "已完成");
  assert.equal(getCombinedOrderStatusBadge("expired", "failed").label, "已过期");
  assert.equal(getCombinedOrderStatusBadge("refunded", "refunded").label, "已退款");
  assert.equal(getCombinedOrderStatusBadge("cancelled", "paid").label, "已取消 · 已支付");
  assert.equal(getCombinedOrderStatusBadge("cancelled", "paid").tone, "danger");
  assert.equal(getCombinedOrderStatusBadge("processing", "paid").label, "已支付 · 待发货");
  assert.equal(getCombinedOrderStatusBadge("processing", "paid").tone, "info");
  assert.equal(getCombinedOrderStatusBadge("paid", "paid").tone, "info");
  assert.equal(getCombinedOrderStatusBadge("pending_payment", "unpaid").tone, "warning");
  assert.notEqual(
    getCombinedOrderStatusBadge("paid", "paid").tone,
    getCombinedOrderStatusBadge("pending_payment", "unpaid").tone
  );
  assert.deepEqual(mapCombinedStatusFilterToParams("payment_failed"), { status: "all", paymentStatus: "failed" });

  assert.match(humanizeErrorMessage("ORDER_SESSION_FROZEN_CONTEXT_BOUNDARY"), /支付金额、手续费或渠道限额/);
  assert.match(humanizeErrorMessage("Invalid Refresh Token: Refresh Token Not Found"), /登录状态已过期/);
  assert.match(humanizeErrorMessage("Failed to fetch"), /网络连接异常/);
  assert.match(humanizeErrorMessage("record \"v_sku\" is not assigned yet"), /数据库下单记录校验异常/);
  assert.equal(humanizeErrorMessage("商品库存不足，请调整数量"), "商品库存不足，请调整数量");
});
