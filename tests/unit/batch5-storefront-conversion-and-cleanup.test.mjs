import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Batch 5 Part 1: invalid /96 opacity fixed, glued bitrefill stripped, nested blur-xl removed", () => {
  const tempPhone = read("components/temp-phone/TempPhoneWorkspaceClient.tsx");
  assert.doesNotMatch(tempPhone, /bg-\[#fffaf4\]\/96/);
  assert.match(tempPhone, /bg-\[#fffaf4\]\/95/);

  const apiOtp = read("components/api-otp/ApiOtpWorkspaceClient.tsx");
  assert.doesNotMatch(apiOtp, /bg-\[#fffaf4\]\/96/);
  assert.match(apiOtp, /bg-\[#fffaf4\]\/95/);

  const sanitizer = read("lib/orders/sanitize-customer-delivery.ts");
  assert.match(sanitizer, /GLUED_BITREFILL_RE/);

  const chars = read("components/auth/AnimatedCharacters.tsx");
  assert.match(chars, /auxTimersRef/);
  assert.match(chars, /scheduleAuxTimer/);
});

test("Batch 5 Part 2: checkout button stays uncrowded with fee title tooltip, auto coupon verify, recharge login CTA & rate retry, live chat zero-rerender drag", () => {
  const purchasePanel = read("components/checkout/CheckoutPurchasePanel.tsx");
  assert.doesNotMatch(purchasePanel, /data-testid="checkout-fee-breakdown"/);
  assert.match(purchasePanel, /checkoutFeeSummary/);
  assert.match(purchasePanel, /预计实付/);

  const checkoutState = read("hooks/checkout/useCheckoutState.ts");
  assert.doesNotMatch(checkoutState, /if \(!paymentDropdownOpen \|\| isMobile\) return;/);
  assert.match(checkoutState, /setPaymentDropdownOpen\(true\)/);
  assert.match(checkoutState, /已自动为您核验优惠码/);
  assert.doesNotMatch(checkoutState, /请选择余额支付。/);

  const recharge = read("components/account/AccountRechargeContent.tsx");
  assert.match(recharge, /登录后充值/);
  assert.match(recharge, /重新获取汇率/);
  assert.match(recharge, /rateReloadSeq/);

  const liveChat = read("components/support/LiveChatBubbleWidget.tsx");
  assert.match(liveChat, /dragPosRef/);
  assert.match(liveChat, /event\.currentTarget\.style\.transform = `translate3d/);
  assert.doesNotMatch(liveChat, /window\.addEventListener\("pointermove", onPointerMove/);

  const tools = read("app/tools/page.tsx");
  assert.match(tools, /addEventListener\("popstate"/);
  assert.match(tools, /history\.pushState/);

  const tutorials = read("app/tutorials/page.tsx");
  assert.match(tutorials, /left: "20px", bottom: "24px"/);

  const promotion = read("app/promotion/page.tsx");
  assert.doesNotMatch(promotion, /value:\s*"3\.00%"/);
});

test("Batch 5 Part 3 & 4: 6 dead files removed and Tailwind named duration/easing tokens configured", () => {
  const deleted = [
    "app/api/admin/suppliers/daju/route.ts",
    "components/account/RechargeWalletIllustration.tsx",
    "lib/transactions/compensation.ts",
    "lib/providers/kuajingzy/storefront.ts",
    "lib/payments/liuhaoyi-alipay-recovery-service.ts",
    "lib/products/public-slug.ts",
  ];
  for (const rel of deleted) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), false, `Expected ${rel} to be deleted`);
  }

  const tw = read("tailwind.config.ts");
  assert.match(tw, /240:\s*'240ms'/);
  assert.match(tw, /380:\s*'380ms'/);
  assert.match(tw, /apple:\s*'cubic-bezier\(0\.22, 1, 0\.36, 1\)'/);

  const layout = read("components/layout/PublicLayout.tsx");
  assert.doesNotMatch(layout, /jianlian:home-hero-variant/);
});
