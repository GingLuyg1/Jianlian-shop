import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { buildGuestLoginUrl } from "../../lib/browser/guest-draft.mjs";
import {
  matchesAdminCatalogOperations,
  parseAdminCatalogOperationFilters,
} from "../../lib/products/admin-catalog-operations.mjs";

const root = path.resolve(process.cwd());
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("buildGuestLoginUrl preserves /en/login for English routes", () => {
  assert.equal(
    buildGuestLoginUrl("/en/tickets", "?tab=new"),
    "/en/login?redirect=%2Fen%2Ftickets%3Ftab%3Dnew"
  );
  assert.equal(
    buildGuestLoginUrl("/en"),
    "/en/login?redirect=%2Fen"
  );
  assert.equal(
    buildGuestLoginUrl("/tickets", "?tab=new"),
    "/login?redirect=%2Ftickets%3Ftab%3Dnew"
  );
  assert.equal(
    buildGuestLoginUrl("/api-otp", ""),
    "/login?redirect=%2Fapi-otp"
  );
});

test("PublicSidebar uses localizedHref in non-home navigation branches", () => {
  const src = read("components/layout/PublicSidebar.tsx");
  assert.doesNotMatch(src, /router\.push\(item\.href\)/);
  assert.doesNotMatch(src, /router\.prefetch\(item\.href\)/);
  assert.match(src, /startCatalogRouteExit\(syntheticEvent,\s*pathname,\s*localizedHref,\s*\(\) => router\.push\(localizedHref\)\)/);
  assert.match(src, /startCatalogRouteExit\(event,\s*pathname,\s*localizedHref,\s*\(\) => router\.push\(localizedHref\)\)/);
});

test("AuthScreen preserves /en prefix during mode switch and login fallback", () => {
  const src = read("components/auth/AuthScreen.tsx");
  assert.match(src, /isEnAuthPath/);
  assert.match(src, /url\.pathname = isEnPath/);
  assert.match(src, /curPath === "\/en\/login" \|\| curPath === "\/en\/register"/);
});

test("order-success degrades gracefully on 401 instead of force-redirecting guests", () => {
  const src = read("app/order-success/page.tsx");
  assert.doesNotMatch(
    src,
    /if \(response\.status === 401\)[\s\S]{0,120}router\.push\(`\/login/
  );
  assert.match(src, /authRequiredForOrder/);
  assert.match(src, /data-testid="order-success-guest-auth-card"/);
  assert.match(src, /免登录邮箱验证码查单/);
});

test("MobileBottomTabBar, LiveChatBubbleWidget clearance, and alipay badge aria-hidden", () => {
  const tabBar = read("components/layout/MobileBottomTabBar.tsx");
  assert.match(tabBar, /data-testid="mobile-bottom-tab-bar"/);
  assert.match(tabBar, /env\(safe-area-inset-bottom\)/);
  assert.match(tabBar, /\/en\/orders/);

  const layout = read("components/layout/PublicLayout.tsx");
  assert.match(layout, /!mobileFooterBottomInset \? \(\s*<MobileBottomTabBar/);

  const bubble = read("components/support/LiveChatBubbleWidget.tsx");
  assert.match(bubble, /viewportWidth < 768 \? 148 : 88/);
  assert.match(bubble, /h-11 w-11 md:h-\[52px\] md:w-\[52px\]/);

  const paySelect = read("components/checkout/CheckoutPaymentMethodSelect.tsx");
  assert.match(paySelect, /aria-hidden="true"[\s\S]{0,300}票/);
});

test("checkout disables unavailable payment methods and surfaces over-limit warning", () => {
  const state = read("hooks/checkout/useCheckoutState.ts");
  assert.match(state, /\(!pendingBalanceOrder && selectedPaymentUnavailable\)/);
  assert.match(state, /该支付方式暂未开放/);
  assert.match(state, /paymentOverLimit/);

  const panel = read("components/checkout/CheckoutPurchasePanel.tsx");
  assert.match(panel, /data-testid="checkout-payment-over-limit-warning"/);
});

test("temp-phone and api-otp use fee-inclusive totals, safe breakpoints, and channel precheck", () => {
  const tpClient = read("components/temp-phone/TempPhoneWorkspaceClient.tsx");
  assert.match(tpClient, /resolveCheckoutFeeSummary/);
  assert.match(tpClient, /xl:grid-cols-\[248px_minmax\(0,1fr\)_324px\]/);

  const otpClient = read("components/api-otp/ApiOtpWorkspaceClient.tsx");
  assert.match(otpClient, /resolveCheckoutFeeSummary/);
  assert.match(otpClient, /xl:grid-cols-\[minmax\(0,1fr\)_428px\]/);

  const tpRoute = read("app/api/temp-phone/checkout/route.ts");
  const otpRoute = read("app/api/api-otp/checkout/route.ts");
  assert.match(tpRoute, /Precheck online payment channel availability BEFORE inserting a pending order/);
  assert.match(otpRoute, /Precheck online payment channel availability BEFORE inserting a pending order/);
});

test("admin catalog supports active_or_sold_out status filter", () => {
  const parsed = parseAdminCatalogOperationFilters(new URLSearchParams("status=active_or_sold_out"));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.filters.productStatus, "active_or_sold_out");
  assert.equal(
    matchesAdminCatalogOperations({ status: "active", delivery_type: "automatic" }, {}, parsed.filters, []),
    true
  );
  assert.equal(
    matchesAdminCatalogOperations({ status: "sold_out", delivery_type: "automatic" }, {}, parsed.filters, []),
    true
  );
  assert.equal(
    matchesAdminCatalogOperations({ status: "inactive", delivery_type: "automatic" }, {}, parsed.filters, []),
    false
  );
  assert.equal(
    matchesAdminCatalogOperations({ status: "draft", delivery_type: "automatic" }, {}, parsed.filters, []),
    false
  );
});
