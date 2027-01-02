import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("1A: resolved/approved/expired/cancelled risk_events do not downgrade customer trust tier", () => {
  const trustSrc = read("lib/risk/customer-trust-service.ts");
  assert.match(trustSrc, /\.or\("status\.is\.null,status\.not\.in\.\(resolved,approved,expired,cancelled\)"\)/);
});

test("1A: upstream recharge creation failure marks empty pending recharge as failed and surfaces clear message", () => {
  const routeSrc = read("app/api/recharges/route.ts");
  assert.match(routeSrc, /SNPAY_API_REJECTED\|SNPAY_RESPONSE_INVALID\|SNPAY_TIMEOUT/);
  assert.match(routeSrc, /SNPAY_RESPONSE_SIGNATURE_INVALID/);
  assert.match(routeSrc, /微信支付通道上游暂时波动/);
  assert.match(routeSrc, /\.update\(\{[\s\S]*status:\s*"failed"/);
  assert.match(routeSrc, /\.in\("status",\s*\["pending",\s*"waiting_payment"\]\)/);

  const uiSrc = read("components/account/AccountRechargeContent.tsx");
  assert.match(uiSrc, /RECHARGE_SERVICE_UNAVAILABLE[\s\S]*result\?\.error/);
});

test("1A: PAYMENT_SESSION_BURST and RECHARGE_REQUEST_BURST exempt gateway-failed sessions without checkout artifact and sort newest first", () => {
  const riskSrc = read("lib/risk/risk-service.ts");
  assert.match(riskSrc, /input\.businessType === "payment"[\s\S]*qr_code_url,wallet_address[\s\S]*order\("created_at",\s*\{\s*ascending:\s*false\s*\}\)[\s\S]*st === "failed" && !hasCheckoutArtifact/);
  assert.match(riskSrc, /input\.businessType === "recharge"[\s\S]*order\("created_at",\s*\{\s*ascending:\s*false\s*\}\)[\s\S]*qr_code_url,wallet_address[\s\S]*business_type",\s*"recharge"[\s\S]*order\("created_at",\s*\{\s*ascending:\s*false\s*\}\)[\s\S]*gatewayFailedIds\.has\(id\) && !checkoutCreatedIds\.has\(id\)/);
});

test("2A: admin users page uses AdminDateRangePicker and supports spendRange & balanceRange filters", () => {
  const pageSrc = read("app/admin/users/page.tsx");
  assert.match(pageSrc, /import AdminDateRangePicker from "@\/components\/admin\/v2\/AdminDateRangePicker"/);
  assert.match(pageSrc, /<AdminDateRangePicker/);
  assert.doesNotMatch(pageSrc, /type="date"/);
  assert.match(pageSrc, /label="累计消费"/);
  assert.match(pageSrc, /label="当前余额"/);
  assert.match(pageSrc, /params\.set\("spendRange",\s*spendRange\)/);
  assert.match(pageSrc, /params\.set\("balanceRange",\s*balanceRange\)/);

  const apiSrc = read("app/api/admin/users/route.ts");
  assert.match(apiSrc, /resolveAdminDateRangeBounds/);
  assert.match(apiSrc, /AMOUNT_RANGES/);
  assert.match(apiSrc, /matchesAmountRange/);
  assert.match(apiSrc, /balanceRange/);
  assert.match(apiSrc, /spendRange/);
  assert.match(apiSrc, /\.gt\("balance",\s*0\)/);
  assert.match(apiSrc, /\.lte\("balance",\s*0\)/);
});

test("3A: LiveChatBubbleWidget uses WeChat-style two-row 3-line composer with bottom toolbar", () => {
  const widgetSrc = read("components/support/LiveChatBubbleWidget.tsx");
  assert.match(widgetSrc, /rows=\{3\}/);
  assert.match(widgetSrc, /min-h-\[66px\]/);
  assert.match(widgetSrc, /border-t border-orange-100\/80 pt-1\.5/);
  assert.match(widgetSrc, /<span>发送<\/span>/);
  assert.match(widgetSrc, /Enter 发送/);
  assert.match(widgetSrc, /onPaste=\{handlePaste\}/);
  assert.match(widgetSrc, /ChatEmojiPickerPopover/);
});
