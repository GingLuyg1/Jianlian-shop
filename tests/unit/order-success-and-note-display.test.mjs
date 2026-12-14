import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { formatCustomerVisibleOrderNote } from "../../lib/orders/order-note-display.mjs";
import { buildOrderSuccessGuide } from "../../lib/orders/order-success-guide.mjs";

const REPO_ROOT = process.cwd();

function readSource(relativePath) {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");
}

test("formatCustomerVisibleOrderNote hides auto-injected SKU lines while preserving invite codes and user notes", () => {
  assert.equal(formatCustomerVisibleOrderNote(null), "");
  assert.equal(formatCustomerVisibleOrderNote(""), "");
  assert.equal(formatCustomerVisibleOrderNote("SKU：IMAP_GRAPH 双令牌通用"), "");
  assert.equal(formatCustomerVisibleOrderNote("SKU: 10 TRY"), "");
  assert.equal(
    formatCustomerVisibleOrderNote("SKU：自动助力 10亿 Token\nMuse 邀请码：111111"),
    "Muse 邀请码：111111"
  );
  assert.equal(
    formatCustomerVisibleOrderNote("SKU：标准版\nMuse 邀请码：ABCDEF\n请尽快处理"),
    "Muse 邀请码：ABCDEF\n请尽快处理"
  );
});

test("single-SKU checkout does not inject SKU line into customer_note", () => {
  const checkoutHook = readSource("hooks/checkout/useCheckoutState.ts");
  assert.match(checkoutHook, /skuOptions\.length > 1 && selectedSku \? `SKU：\$\{selectedSku\.label\}` : ""/);
});

test("order-success page uses silent reload onDelivered to prevent unmount/remount polling loops", () => {
  const orderSuccessPage = readSource("app/order-success/page.tsx");
  assert.match(orderSuccessPage, /const loadOrder = useCallback\(async \(options\?: \{ silent\?: boolean \}\)/);
  assert.match(orderSuccessPage, /onDelivered=\{handleDelivered\}/);
  assert.match(orderSuccessPage, /void loadOrder\(\{ silent: true \}\)/);
  assert.match(orderSuccessPage, /formatCustomerVisibleOrderNote\(order\?\.customer_note\)/);
  assert.doesNotMatch(orderSuccessPage, /onDelivered=\{loadOrder\}/);

  const deliveryPanel = readSource("components/account/orders/SecureOrderDelivery.tsx");
  assert.match(deliveryPanel, /onDeliveredRef\.current\?\.\(\)/);
});

test("recharge payment summary does not expose internal site service fee split", () => {
  const rechargePaymentPage = readSource("components/payment/RechargePaymentPage.tsx");
  const paymentWidgets = readSource("components/payment/PaymentQrWidgets.tsx");
  assert.doesNotMatch(rechargePaymentPage, /本站服务费/);
  assert.doesNotMatch(paymentWidgets, /本站服务费/);
  assert.match(paymentWidgets, /backdrop-blur-2xl/);
});

test("buildOrderSuccessGuide routes manual, Gemini 3m, Antigravity, and generic digital orders accurately", () => {
  const manual = buildOrderSuccessGuide({
    orderNo: "JL2026120701",
    productName: "Claude Pro 已过 KYC 成品号（首登质保）【下单预约 24H内发货】",
    productSlug: "claude-pro-premade-kyc-24h",
    deliveryType: "manual",
  });
  assert.equal(manual.mode, "manual");
  assert.match(manual.title, /联系客服/);
  assert.match(manual.manualScript, /JL2026120701/);
  assert.ok(manual.tiles.some((t) => t.kind === "support"));

  const gemini = buildOrderSuccessGuide({
    orderNo: "JL2026120702",
    productName: "3个月 Gemini Ai Pro会员代订阅代充值",
    productSlug: "gemini-ai-pro-3m-wesub",
    deliveryType: "automatic",
  });
  assert.equal(gemini.mode, "automatic");
  assert.match(gemini.warningText, /别去关闭支付资料/);
  assert.match(gemini.warningText, /卡图形人机验证直接发售后/);
  assert.ok(gemini.steps.some((s) => s.linkLabel === "兑换站" && s.linkHref === "https://go.wesub.cc/"));

  const anti = buildOrderSuccessGuide({
    orderNo: "JL2026120703",
    productName: "反重力Antigravity 24小时自助代过",
    productSlug: "antigravity-24h-qr-pass",
    deliveryType: "manual",
  });
  assert.equal(anti.mode, "manual");
  assert.match(anti.warningText, /扫描二维码.*自拍/);
  assert.ok(!anti.steps.some((s) => s.linkHref === "https://86ai.one"));
  assert.ok(anti.steps.some((s) => s.linkHref === "https://myaccount.google.com/age-verification"));

  const generic = buildOrderSuccessGuide({
    orderNo: "JL2026120704",
    productName: "hotmail-令牌长效",
    productSlug: "outlook-hotmail",
    deliveryType: "automatic",
  });
  assert.equal(generic.mode, "automatic");
  assert.ok(generic.tiles.some((t) => t.href === "/products/outlook-hotmail"));
});

test("Gemini 3m and Antigravity detail pages use hyperlinked 兑换站 and required warnings", () => {
  const details = readSource("components/checkout/CheckoutInlineProductDetails.tsx");
  assert.match(details, /订阅成功的别去关闭支付资料，有概率掉订阅/);
  assert.match(details, /卡图形人机验证直接发售后/);
  assert.match(details, /前往兑换站/);
  assert.match(details, /export function ClaudeManualServiceDetails/);
  assert.doesNotMatch(details, /export function ClaudeRechargeDetails/);
  assert.doesNotMatch(details, />aikkcc\.com</);
  assert.doesNotMatch(details, />https:\/\/cdk-card\.dajuai\.us\/</);
});

test("order-success, payment pages, and delivery box support sticky topbar, scroll-fade masks, auto-delivery polling, and resizable secret boxes", () => {
  const orderSuccess = readSource("app/order-success/page.tsx");
  const rechargePage = readSource("components/payment/RechargePaymentPage.tsx");
  const orderPaymentPage = readSource("components/payment/OrderPaymentPage.tsx");
  const deliveryBox = readSource("components/account/orders/SecureOrderDelivery.tsx");
  const deliveryRoute = readSource("app/api/orders/[orderNo]/delivery/route.ts");
  const rechargeContent = readSource("components/account/AccountRechargeContent.tsx");
  const scrollPanel = readSource("components/layout/StorefrontScrollFadePanel.tsx");
  const details = readSource("components/checkout/CheckoutInlineProductDetails.tsx");
  const toolsPage = readSource("app/tools/page.tsx");

  assert.match(orderSuccess, /viewportLocked/);
  assert.match(orderSuccess, /StorefrontScrollFadePanel/);
  assert.match(rechargePage, /viewportLocked/);
  assert.match(rechargePage, /StorefrontScrollFadePanel/);
  assert.match(orderPaymentPage, /viewportLocked/);
  assert.match(orderPaymentPage, /StorefrontScrollFadePanel/);
  assert.match(orderPaymentPage, /buildOrderSuccessGuide/);
  assert.match(orderPaymentPage, /lg:min-h-\[calc\(100dvh-118px\)\]/);
  assert.match(scrollPanel, /scroll-fade-y/);
  assert.match(deliveryBox, /resize-y overflow-y-auto/);
  assert.match(deliveryBox, /timeoutMs:\s*60000/);
  assert.match(deliveryRoute, /kSummary\.uncertain > 0 && ageMs >= 45_000/);
  assert.doesNotMatch(rechargeContent, /支付宝 \/ 微信：通道手续费 3%/);
  assert.match(rechargeContent, /微信 4\.5%/);

  const claudeSection = details.slice(details.indexOf("export function ClaudeManualServiceDetails"));
  const claudeSupportMatches = claudeSection.match(/openPublicSupport\(\)/g) ?? [];
  assert.equal(claudeSupportMatches.length, 1);

  assert.match(toolsPage, /min-w-0 truncate text-\[15px\]/);
  assert.match(toolsPage, /shrink-0 items-center gap-1 whitespace-nowrap/);
});
