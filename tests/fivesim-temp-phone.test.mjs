import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  computeFivesimRetailPrice,
  FIVESIM_POPULAR_PRODUCTS,
  getFivesimCountryLabel,
  getFivesimProductLabel,
  resolveFivesimPricingPolicy,
} from "../lib/providers/fivesim/pricing.mjs";
import { discoverSupplierProvider } from "../lib/providers/core/supplier-router-core.mjs";
import {
  buildOrderSuccessGuide,
  resolveTutorialForOrderProduct,
} from "../lib/orders/order-success-guide.mjs";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("[5SIM-UNIT-1] 精确整数分计价：1.5x 倍率、¥0.50 最低加价与 ¥1.00 保底售价", () => {
  // 低价项目：$0.05 × 6.7 = ¥0.34 -> 1.5x = ¥0.51, +¥0.50 = ¥0.84 -> 触发保底售价 ¥1.00
  const low = computeFivesimRetailPrice({ upstreamCostUsd: 0.05, usdtCnyRate: 6.7 });
  assert.equal(low.baseCostCny, 0.34);
  assert.equal(low.sellPriceCny, 1.0);

  // 中低价项目：$0.12 × 6.7 = ¥0.81 -> 1.5x = ¥1.22, +¥0.50 = ¥1.31 -> 取最低加价 ¥1.31
  const midLow = computeFivesimRetailPrice({ upstreamCostUsd: 0.12, usdtCnyRate: 6.7 });
  assert.equal(midLow.baseCostCny, 0.81);
  assert.equal(midLow.sellPriceCny, 1.31);

  // 中高价项目：$0.90 × 6.7 = ¥6.03 -> 1.5x = ¥9.05 (> +¥0.50 = ¥6.53) -> 取 ¥9.05
  const high = computeFivesimRetailPrice({ upstreamCostUsd: 0.9, usdtCnyRate: 6.7 });
  assert.equal(high.baseCostCny, 6.03);
  assert.equal(high.sellPriceCny, 9.05);

  // 环境变量覆盖策略
  const policy = resolveFivesimPricingPolicy({
    FIVESIM_MARKUP_MULTIPLIER: "1.35",
    FIVESIM_MIN_MARKUP_CNY: "0.30",
    FIVESIM_MIN_SELL_PRICE_CNY: "0.80",
  });
  assert.deepEqual(policy, { multiplier: 1.35, minMarkupCny: 0.3, minSellPriceCny: 0.8 });

  assert.throws(() => computeFivesimRetailPrice({ upstreamCostUsd: 0 }), /FIVESIM_INVALID_UPSTREAM_COST/);
  assert.equal(getFivesimCountryLabel("england"), "英国");
  assert.equal(getFivesimProductLabel("openai"), "ChatGPT / OpenAI");
});

test("[5SIM-ROUTER] 5SIM 已注册到统一供应商自动履约路由", () => {
  const discovered = discoverSupplierProvider("fivesim");
  assert.equal(discovered.supplier, "fivesim");
  assert.equal(discovered.capabilities.purchase, true);
  assert.equal(discovered.capabilities.delivery, true);

  const routerSrc = read("lib/providers/core/supplier-router.ts");
  assert.match(routerSrc, /fivesim:\s*fulfillFivesimOrderWithSupabase/);
});

test("[5SIM-SECURITY] 5SIM 客户端仅读服务端环境变量、使用 Bearer 鉴权、防路径注入且绝不硬编码密钥", () => {
  const clientSrc = read("lib/providers/fivesim/client.ts");
  assert.match(clientSrc, /import "server-only"/);
  assert.match(clientSrc, /process\.env\.FIVESIM_API_KEY/);
  assert.match(clientSrc, /Authorization = `Bearer \$\{apiKey\}`/);
  assert.match(clientSrc, /assertSafePathSegment/);
  assert.doesNotMatch(clientSrc, /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/);
  assert.doesNotMatch(clientSrc, /["'][a-f0-9]{32}["']/i);
});

test("[5SIM-SQL] temp_phone_activations Migration 具备事务、超时、RLS、唯一幂等约束与最小权限", () => {
  const sql = read("supabase/migrations/20261208233000_fivesim_temp_phone_system.sql");
  assert.match(sql, /^begin;/im);
  assert.match(sql, /^commit;/im);
  assert.match(sql, /set local lock_timeout = '5s'/i);
  assert.match(sql, /create table if not exists public\.temp_phone_activations/i);
  assert.match(sql, /unique \(order_id\)/i);
  assert.match(sql, /unique \(provider, upstream_order_id\)/i);
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /using \(user_id = auth\.uid\(\)\)/i);
  assert.match(sql, /revoke all on table public\.temp_phone_activations from public, anon, authenticated/i);
});

test("[5SIM-API-UI] 下单/轮询/取消退款 API 完整鉴权防薅，导航包含「全球接码」分类", () => {
  const checkout = read("app/api/temp-phone/checkout/route.ts");
  assert.match(checkout, /computeFivesimRetailPrice/);
  assert.match(checkout, /payOrderWithBalance/);
  assert.match(checkout, /createPaymentSession/);
  assert.match(checkout, /createBep20PaymentSession/);
  assert.match(checkout, /createTrc20PaymentSession/);
  assert.match(checkout, /supplier:\s*"fivesim"/);

  const cancelRoute = read("app/api/temp-phone/activations/[id]/cancel/route.ts");
  assert.match(cancelRoute, /\.eq\("user_id",\s*user\.id\)/);
  assert.match(cancelRoute, /SMS_ALREADY_RECEIVED/);
  assert.match(cancelRoute, /cancelFivesimOrder/);
  assert.match(cancelRoute, /refundTempPhoneActivationIfEligible/);

  const pollRoute = read("app/api/temp-phone/activations/[id]/poll/route.ts");
  assert.match(pollRoute, /\.eq\("user_id",\s*user\.id\)/);
  assert.match(pollRoute, /syncTempPhoneActivationWithUpstream/);

  assert.match(read("components/layout/PublicSidebar.tsx"), /label:\s*"全球接码",\s*href:\s*"\/temp-phone"/);
  assert.match(read("components/layout/MobileMenu.tsx"), /label:\s*"全球接码",\s*href:\s*"\/temp-phone"/);
  assert.match(read("app/temp-phone/page.tsx"), /TempPhoneWorkspaceClient/);
});

test("[5SIM-PAYMENT-GUIDE] 全球接码热门字典、支付成功直跳与专属上手指引闭环正确", () => {
  // 94 verified popular apps, using real 5SIM slug claudeai (not dead claude)
  assert.ok(FIVESIM_POPULAR_PRODUCTS.length >= 80, `expected >= 80 popular apps, got ${FIVESIM_POPULAR_PRODUCTS.length}`);
  assert.ok(FIVESIM_POPULAR_PRODUCTS.some((p) => p.code === "claudeai"), "must use real 5SIM slug claudeai");
  assert.ok(!FIVESIM_POPULAR_PRODUCTS.some((p) => p.code === "claude"), "must not keep dead slug claude");

  // Order-success guide must treat temp-phone-5sim-service as Global SMS (never API OTP Gmail)
  const guide = buildOrderSuccessGuide({
    orderNo: "JL2026120901",
    productName: "英国 · Claude AI 全球接码",
    productSlug: "temp-phone-5sim-service",
    deliveryType: "automatic",
  });
  assert.equal(guide.mode, "automatic");
  assert.equal(guide.badgeText, "全球号码已分配");
  assert.match(guide.title, /全球接码号码已就绪/);
  assert.equal(guide.tiles.length, 0);
  assert.equal(resolveTutorialForOrderProduct("英国 · Google / Gmail 全球接码"), null);

  // Payment hook, payment page, and order-success page all link to /temp-phone?tab=workbench
  assert.match(read("hooks/payment/useOrderPayment.ts"), /\/temp-phone\?tab=workbench&order=/);
  assert.match(read("app/order-success/page.tsx"), /\/temp-phone\?tab=workbench&order=/);
  assert.match(read("app/order-success/page.tsx"), /全球接码工作台/);
  assert.match(read("components/payment/OrderPaymentPage.tsx"), /\/temp-phone\?tab=workbench&order=/);
  assert.match(read("components/payment/OrderPaymentPage.tsx"), /全球接码工作台/);
  assert.match(read("components/temp-phone/TempPhoneWorkspaceClient.tsx"), /global-sms-auto-import-banner/);
  assert.match(read("components/temp-phone/TempPhoneWorkspaceClient.tsx"), /global-sms-offer-skeleton/);
});

test("[5SIM-CLAIM-CONTRACT] 5SIM 领单 request_id 与 supplier_product_id / supplier_sku 严格匹配 claim_supplier_fulfillment SQL 契约", () => {
  const fulfillmentSrc = read("lib/providers/fivesim/fulfillment.ts");
  const sql = read("supabase/migrations/20260826190000_supplier_fulfillment_core_v1.sql");

  assert.match(sql, /v_expected_request_id\s*:=\s*'jianlian:'\s*\|\|\s*p_order_id::text\s*\|\|\s*':'\s*\|\|\s*p_order_item_id::text/);
  assert.match(fulfillmentSrc, /const requestId = `jianlian:\$\{orderId\}:\$\{orderItemId\}`;/);
  assert.doesNotMatch(fulfillmentSrc, /jianlian:fivesim:/);
  assert.match(fulfillmentSrc, /p_supplier_product_id:\s*supplierProductId/);
  assert.match(fulfillmentSrc, /p_supplier_sku:\s*supplierSku/);
  assert.doesNotMatch(fulfillmentSrc, /p_supplier_sku:\s*productCode/);
});

test("[5SIM-RECEIVED-FIX] 5SIM RECEIVED 状态在 0 短信时必须保持 pending，并纳入历史无短信 received 巡检与前端轮询", () => {
  const clientSrc = read("lib/providers/fivesim/client.ts");
  const fnMatch = clientSrc.match(
    /export function normalizeFivesimStatus\([\s\S]*?\)[\s\S]*?\{([\s\S]*?)\n\}/
  );
  assert.ok(fnMatch, "normalizeFivesimStatus function must exist in lib/providers/fivesim/client.ts");
  const normalizeFivesimStatus = new Function("rawStatus", "smsCount", fnMatch[1]);

  assert.equal(normalizeFivesimStatus("RECEIVED", 0), "pending");
  assert.equal(normalizeFivesimStatus("RECEIVED", 1), "received");
  assert.equal(normalizeFivesimStatus("PENDING", 0), "pending");
  assert.equal(normalizeFivesimStatus("PENDING", 1), "received");
  assert.equal(normalizeFivesimStatus("FINISHED", 1), "finished");
  assert.equal(normalizeFivesimStatus("FINISHED", 0), "finished");
  assert.equal(normalizeFivesimStatus("CANCELED", 0), "canceled");
  assert.equal(normalizeFivesimStatus("TIMEOUT", 0), "timeout");
  assert.equal(normalizeFivesimStatus("BANNED", 0), "banned");

  const fulfillmentSrc = read("lib/providers/fivesim/fulfillment.ts");
  assert.match(
    fulfillmentSrc,
    /\.from\("temp_phone_activations"\)[\s\S]*?\.eq\("status", "pending"\)[\s\S]*?\.eq\("refunded", false\)/
  );
  assert.doesNotMatch(fulfillmentSrc, /\.or\("status\.eq\.pending/);
  assert.match(
    fulfillmentSrc,
    /\.eq\("status", "received"\)[\s\S]*?\.eq\("refunded", false\)[\s\S]*?\.is\("latest_code", null\)/
  );
  assert.match(fulfillmentSrc, /row\.status !== "received" \|\| row\.refunded/);

  const cancelSrc = read("app/api/temp-phone/activations/[id]/cancel/route.ts");
  assert.match(cancelSrc, /const hasLocalSms =/);
  assert.doesNotMatch(cancelSrc, /activation\.status === "received"\s*\|\|/);

  const uiSrc = read("components/temp-phone/TempPhoneWorkspaceClient.tsx");
  assert.match(uiSrc, /function hasActivationSms\(/);
  assert.match(uiSrc, /function isAwaitingSms\(/);
  assert.match(uiSrc, /activations\.filter\(\(a\) => isAwaitingSms\(a\)\)\.map/);
  assert.doesNotMatch(uiSrc, /if \(act\.status === "received" \|\| act\.latest_code\)/);
});
