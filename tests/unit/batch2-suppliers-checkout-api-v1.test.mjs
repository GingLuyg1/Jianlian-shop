import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { resolveBitrefillPackageUsdCost } from "../../lib/providers/bitrefill/live-client.mjs";
import { evaluatePlanCFailover } from "../../lib/providers/didipifa/plan-c-policy.mjs";
import { parseRetainedCheckoutOrder } from "../../lib/checkout/balance-flow.mjs";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("temp-phone places agreement checkbox below action buttons on desktop and mobile", () => {
  const src = read("components/temp-phone/TempPhoneWorkspaceClient.tsx");

  const mobileSubmitIdx = src.indexOf('data-testid="temp-phone-mobile-checkout-submit"');
  assert.ok(mobileSubmitIdx > 0, "mobile submit button must exist");
  const mobileAgreementIdx = src.indexOf("我已阅读并同意", mobileSubmitIdx);
  assert.ok(mobileAgreementIdx > mobileSubmitIdx && mobileAgreementIdx - mobileSubmitIdx < 2000, "mobile agreement must follow submit button");

  const desktopInboxIdx = src.indexOf('data-testid="global-sms-open-inbox-drawer"', mobileAgreementIdx);
  assert.ok(desktopInboxIdx > 0, "desktop inbox button must exist");
  const desktopAgreementIdx = src.indexOf('data-testid="temp-phone-agreement-label"');
  assert.ok(desktopAgreementIdx > desktopInboxIdx, "desktop agreement label must appear after action buttons");
});

test("post-order-stock-refresh fixes Bitrefill throw contract, Xingxuan fields, and retires KuajingZY", () => {
  const inStockCost = resolveBitrefillPackageUsdCost(
    { inStock: true, packages: [{ value: "10", usd: 10.5 }], range: null },
    "10"
  );
  assert.equal(inStockCost, 10.5);
  assert.throws(
    () =>
      resolveBitrefillPackageUsdCost(
        { inStock: false, packages: [{ value: "10", usd: 10.5 }], range: null },
        "10"
      ),
    /BITREFILL_PRODUCT_OUT_OF_STOCK/
  );
  assert.throws(
    () =>
      resolveBitrefillPackageUsdCost(
        { inStock: true, packages: [{ value: "20", usd: 21 }], range: null },
        "10"
      ),
    /BITREFILL_PACKAGE_UNAVAILABLE/
  );

  const src = read("lib/providers/core/post-order-stock-refresh.ts");
  assert.doesNotMatch(src, /resolved\.ok/);
  assert.match(src, /BITREFILL_PRODUCT_OUT_OF_STOCK/);
  assert.match(src, /rec\.stockQuantity/);
  assert.match(src, /rec\.stockStatus/);
  assert.match(src, /if \(!matched\) \{[\s\S]{0,160}return 0;/);
  assert.doesNotMatch(src, /createKuajingZyReadonlyClient/);
});

test("plan-c-policy enforces primary cost circuit breaker and ignores retired kuajingzy backup", () => {
  const primaryOverPriced = evaluatePlanCFailover({
    salePrice: 10,
    currentStatus: "active",
    primaryGoodsId: 101,
    primaryStock: 50,
    primaryCost: 10,
    backupSupplier: null,
    backupProductId: null,
    backupSku: null,
    backupStock: 0,
    backupCost: null,
  });
  assert.equal(primaryOverPriced.mode, "sold_out");
  assert.equal(primaryOverPriced.effectiveStock, 0);
  assert.equal(primaryOverPriced.nextStatus, "sold_out");
  assert.equal(primaryOverPriced.circuitBreakerTripped, true);
  assert.equal(primaryOverPriced.reason, "PRIMARY_COST_CIRCUIT_BREAKER");

  const ignoreRetiredBackup = evaluatePlanCFailover({
    salePrice: 20,
    currentStatus: "active",
    primaryGoodsId: 102,
    primaryStock: 0,
    primaryCost: 10,
    backupSupplier: "kuajingzy",
    backupProductId: "legacy-1",
    backupSku: "legacy-sku",
    backupStock: 99,
    backupCost: 12,
  });
  assert.equal(ignoreRetiredBackup.mode, "sold_out");
  assert.equal(ignoreRetiredBackup.failoverActive, false);
  assert.equal(ignoreRetiredBackup.reason, "SINGLE_SOURCE_OUT_OF_STOCK");

  const syncScript = read("scripts/ops/sync-didipifa-stock-snapshots.mjs");
  assert.doesNotMatch(syncScript, /888\.kuajing\.one/);
  assert.doesNotMatch(syncScript, /fetchAllKuajingZyCatalog/);
});

test("suppliers enforce fail-closed cost caps, refund_status guards, and USD currency", () => {
  const didiClient = read("lib/providers/didipifa/client.ts");
  assert.match(didiClient, /formatPositiveMoneyString/);

  const didiFulfill = read("lib/providers/didipifa/fulfillment.ts");
  assert.match(didiFulfill, /refund_status/);
  assert.match(didiFulfill, /DIDIPIFA_COST_CAP_UNAVAILABLE/);
  assert.match(didiFulfill, /DIDIPIFA_REALTIME_PRICE_MISSING/);
  assert.match(didiFulfill, /DIDIPIFA_UNIT_COST_EXCEEDED/);

  const xxClient = read("lib/providers/xingxuan/client.ts");
  assert.match(xxClient, /skuPriceNum !== null && skuPriceNum > 0/);

  const xxFulfill = read("lib/providers/xingxuan/fulfillment.ts");
  assert.match(xxFulfill, /XINGXUAN_SKU_NOT_FOUND/);
  assert.match(xxFulfill, /XINGXUAN_COST_CAP_UNAVAILABLE/);
  assert.doesNotMatch(xxFulfill, /matchedVariant\?\.price \?\? detail\.price/);

  const bitrefillFulfill = read("lib/providers/bitrefill/live-fulfillment.ts");
  assert.match(bitrefillFulfill, /order\.refund_status && order\.refund_status !== "none"/);
  assert.match(bitrefillFulfill, /BITREFILL_COST_CAP_UNAVAILABLE/);
  assert.match(bitrefillFulfill, /BITREFILL_UNIT_COST_EXCEEDS_RETAIL/);

  const fivesimAdmin = read("app/api/admin/suppliers/fivesim/route.ts");
  assert.match(fivesimAdmin, /currency:\s*"USD"/);
  assert.doesNotMatch(fivesimAdmin, /currency:\s*"RUB"/);

  const fivemailAdmin = read("app/api/admin/suppliers/fivemail/route.ts");
  assert.doesNotMatch(fivemailAdmin, /currency:\s*"CNY"/);
  assert.match(fivemailAdmin, /currency:\s*"USD"/);
});

test("telegram ops removes kuajingzy, adds 5SIM/5mail, monitors fulfillment/email dead letters, and relays direct replies", () => {
  const botOps = read("lib/notifications/telegram-bot-ops.ts");
  assert.doesNotMatch(botOps, /getKuajingZyReadonlyRuntime/);
  assert.doesNotMatch(botOps, /跨境资源网/);
  assert.match(botOps, /5SIM 全球接码/);
  assert.match(botOps, /5mail API 接码/);

  const monitor = read("lib/notifications/telegram-ops-monitor.ts");
  assert.match(monitor, /supplier_fulfillment_requests/);
  assert.match(monitor, /email_delivery_jobs/);
  assert.match(monitor, /last_error_code/);
  assert.match(monitor, /supplierReqRes\.error/);
  assert.match(monitor, /emailJobsRes\.error/);
  assert.match(monitor, /"FAILED", "UNCERTAIN"/);

  const tg = read("lib/notifications/telegram.ts");
  const fnStart = tg.indexOf("export async function sendTelegramDirectReply");
  const fnBody = tg.slice(fnStart, fnStart + 600);
  assert.match(fnBody, /relayUrl:\s*config\.relayUrl/);
  assert.match(fnBody, /relaySecret:\s*config\.relaySecret/);
});

test("balance-flow parseRetainedCheckoutOrder preserves quantity, coupon, and addonIds", () => {
  const parsed = parseRetainedCheckoutOrder({
    requestId: "req-1",
    orderNo: "JL202612260001",
    customerEmail: "buyer@example.com",
    skuId: "sku-1",
    quantity: 3,
    couponCode: "save10",
    appliedCoupon: {
      code: "save10",
      name: "满减券",
      appliedDiscount: 10,
      finalAmount: 90,
    },
    addonIds: ["addon-a", "addon-a", "  addon-b  ", ""],
  });
  assert.deepEqual(parsed, {
    requestId: "req-1",
    orderNo: "JL202612260001",
    customerEmail: "buyer@example.com",
    skuId: "sku-1",
    quantity: 3,
    couponCode: "SAVE10",
    appliedCoupon: {
      code: "SAVE10",
      name: "满减券",
      appliedDiscount: 10,
      finalAmount: 90,
    },
    addonIds: ["addon-a", "addon-b"],
  });
});

test("checkout drawer, risk dialog switching, member cancel, guest query retry, and API v1 docs/products", () => {
  const drawer = read("components/checkout/CheckoutMobileDrawer.tsx");
  assert.match(drawer, /hasAnyAvailableSku/);
  assert.match(drawer, /切换规格 \/ 下单/);

  const checkoutPage = read("app/checkout/page.tsx");
  assert.match(checkoutPage, /setPaymentMethod=\{handleSelectPaymentMethod\}/);
  const productPage = read("app/products/[id]/page.tsx");
  assert.match(productPage, /setPaymentMethod=\{handleSelectPaymentMethod\}/);

  const ordersPage = read("app/account/orders/page.tsx");
  assert.match(ordersPage, /canUserCancelOrder/);
  assert.match(ordersPage, /GlassConfirmDialog/);
  assert.match(ordersPage, /返回重新验证邮箱/);
  assert.doesNotMatch(ordersPage, /mode:\s*"email",\s*email:\s*emailToQuery/);

  const apiPortal = read("app/account/api/page.tsx");
  assert.match(apiPortal, /\/24~\/32/);
  assert.match(apiPortal, /\/64~\/128/);
  assert.doesNotMatch(apiPortal, /暂放行合法凭证请求/);

  const apiDocs = read("components/docs/ApiDocsClient.tsx");
  assert.match(apiDocs, /态 B · 尚未配置白名单 \(Fail-Closed\)/);
  assert.doesNotMatch(apiDocs, /暂放行合法双请求头/);

  const apiSpec = read("lib/docs/api-v1-spec.ts");
  assert.match(apiSpec, /\/24~\/32/);
  assert.match(apiSpec, /\/64~\/128/);

  const v1Products = read("app/api/v1/products/route.ts");
  assert.match(v1Products, /SKU_PAGE_SIZE = 1000/);
  assert.match(v1Products, /\.range\(offset, offset \+ SKU_PAGE_SIZE - 1\)/);
});
