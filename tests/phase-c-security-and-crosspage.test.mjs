import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("[SEC-P0-1] account/agent-api strictly scopes queries by user_id with zero ILIKE email wildcard", () => {
  const src = read("app/api/account/agent-api/route.ts");
  assert.doesNotMatch(src, /email\.ilike\./);
  assert.doesNotMatch(src, /buildAgentAppFilter/);
  const userEqMatches = src.match(/\.eq\("user_id",\s*userId\)/g) ?? [];
  assert.ok(userEqMatches.length >= 2, "GET and reset_secret must strictly filter by user_id");
});

test("[SEC-P0-2/P1-3/P1-4/P2-6] Phase C SQL migration locks down compensation RPC, refund IDOR, and legacy admin RLS", () => {
  const sql = read("supabase/migrations/20261203110000_phase_c_final_security_hardening.sql");
  assert.match(sql, /record_business_compensation_task[\s\S]*from public, anon, authenticated/i);
  assert.match(sql, /COMPENSATION_TASK_REQUIRES_SERVICE_ROLE/);
  assert.match(sql, /create_refund_request.*get_order_refundable_amount/);
  assert.match(sql, /admin_review_order_payment/);
  assert.match(sql, /app_check_database_structure/);
  assert.match(sql, /get_site_setting_boolean/);
  assert.match(sql, /public\.is_admin\(auth\.uid\(\)\)/);
});

test("[SEC-P1-5] payment creation validates known channel code and blocks recharge cross-channel mismatch", () => {
  const createRoute = read("app/api/payments/create/route.ts");
  assert.match(createRoute, /isKnownPaymentChannelCode\(channel\)/);

  const sessionService = read("lib/payments/payment-session-service.ts");
  assert.match(sessionService, /isKnownPaymentChannelCode\(channelCode\)/);
  assert.match(sessionService, /RECHARGE_CHANNEL_MISMATCH/);
});

test("[SEC-P2-7/8/9] JSON-LD escapes <, prod CSP drops unsafe-eval, readiness trims public output, ticket URLs validate scheme", () => {
  assert.match(read("app/layout.tsx"), /\.replace\(\/<\/g,\s*"\\\\u003c"\)/);
  assert.match(read("components/products/ProductSeoShell.tsx"), /\.replace\(\/<\/g,\s*"\\\\u003c"\)/);

  const nextCfg = read("next.config.js");
  assert.match(nextCfg, /isProd\s*=\s*process\.env\.NODE_ENV === "production"/);
  assert.match(nextCfg, /source:\s*"\/tools"/);

  const readiness = read("app/api/health/readiness/route.ts");
  assert.match(readiness, /isAuthorizedHealthDetailCaller/);
  assert.match(readiness, /getServerSuperAdminContext/);

  const tickets = read("lib/tickets/server.ts");
  assert.match(tickets, /isSafeTicketImageUrl/);
  assert.match(tickets, /isSafeTicketAttachmentUrl/);
});

test("[CROSS-PAGE] order resume, payment guards, order-success statuses, promotion settings, and catalog sync are consistent", () => {
  const checkout = [
    read("app/checkout/page.tsx"),
    read("components/checkout/checkout-helpers.ts"),
    read("components/checkout/checkout-detail-registry.tsx"),
    read("components/checkout/CheckoutProductDetailCard.tsx"),
    read("hooks/checkout/useCheckoutState.ts"),
  ].join("\n");
  const detail = read("app/products/[id]/page.tsx");
  assert.doesNotMatch(checkout, /from "@\/components\/products\/details\/gift-card-brand-catalog"/);
  assert.doesNotMatch(detail, /from "@\/components\/products\/details\/gift-card-brand-catalog"/);
  // 商品详情页已收敛复用统一结账桥梁（useCheckoutState + CheckoutPurchasePanel），共享支付方式与 ¥500 限额防线
  assert.match(detail, /useCheckoutState\(/);
  assert.match(detail, /CheckoutPurchasePanel/);
  assert.match(checkout, /"alipay_invoice"/);
  assert.match(checkout, /isOnlineCnyOverLimit/);
  assert.doesNotMatch(detail, /大于2000/);

  const payment = [
    read("app/payment/page.tsx"),
    read("hooks/payment/useOrderPayment.ts"),
    read("components/payment/OrderPaymentPage.tsx"),
  ].join("\n");
  assert.match(payment, /orderStatus === "pending_payment" &&\s*normalizedPaymentStatus === "unpaid"/);
  assert.match(payment, /isShippingDeliveryOrder/);

  const ordersPage = read("app/account/orders/page.tsx");
  assert.match(ordersPage, /canResumeNonChainPay/);
  assert.match(ordersPage, /\["usdt_bep20", "usdt_trc20"\]/);

  const orderDetailPage = read("app/account/orders/[orderNo]/page.tsx");
  assert.match(orderDetailPage, /canResumeNonChainPay/);
  assert.match(orderDetailPage, /getOrderStatusLabel\(log\.to_status\)/);

  const orderSuccess = read("app/order-success/page.tsx");
  assert.match(orderSuccess, /orderStatus === "refunded"/);
  assert.match(orderSuccess, /searchParams\.get\("order"\)/);

  const referrals = read("app/api/referrals/route.ts");
  assert.doesNotMatch(referrals, /Math\.min\(\s*PROMOTION_MIN_WITHDRAW_AMOUNT/);
  const transfer = read("app/api/referrals/transfer-to-balance/route.ts");
  assert.match(transfer, /if \(settings\.enabled === false\)/);

  const promoPage = read("app/promotion/page.tsx");
  assert.match(promoPage, /notifyAccountBalanceUpdated\(\)/);

  const skuMeta = read("app/api/admin/products/[id]/skus/metadata/route.ts");
  assert.match(skuMeta, /toBaseDeliveryType\(patch\.delivery_mode\)/);
  assert.match(skuMeta, /revalidateProductCache\(/);

  const catOps = read("lib/products/admin-catalog-operations.mjs");
  assert.match(catOps, /product\?\.id/);
  assert.match(catOps, /sku_code/);
});
