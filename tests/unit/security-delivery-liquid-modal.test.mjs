import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("P0-1/P0-5: order-query uses exact eq email match, real client IP for Turnstile, and IP-only rate-limit key", () => {
  const querySvc = read("lib/orders/order-query-service.ts");
  assert.match(querySvc, /\.eq\("customer_email",\s*normalizedEmail\)/);
  assert.doesNotMatch(querySvc, /\.ilike\("customer_email",\s*normalizedEmail\)/);

  const queryRoute = read("app/api/order-query/route.ts");
  assert.match(queryRoute, /verifyTurnstileToken\(body\?\.turnstileToken,\s*getClientIp\(request\)\)/);

  const rateLimit = read("lib/security/rate-limit.ts");
  assert.match(rateLimit, /export function getClientIp\(/);
  assert.doesNotMatch(rateLimit, /hashRateLimitValue\(`\$\{ip\}:\$\{userAgent\}`\)/);
});

test("P0-2/P0-3/P0-4/P0-6: user order sanitization, security email code limits, v1 auth/injection fix, and catalog DoS removal", () => {
  const orderQueries = read("lib/orders/order-queries.ts");
  assert.match(orderQueries, /sanitizeOrderForUser/);
  assert.match(orderQueries, /admin_note:\s*null/);
  assert.match(orderQueries, /lower\.includes\("supplier"\)/);

  const sendCode = read("app/api/account/security/send-code/route.ts");
  assert.match(sendCode, /isGuestAuthUser/);
  assert.match(sendCode, /checkRateLimit\("auth_resend"/);

  const emailCodeSvc = read("lib/security/email-code-service.ts");
  assert.match(emailCodeSvc, /auth-email-otp-service/);
  assert.match(emailCodeSvc, /peekEmailCode/);
  assert.doesNotMatch(emailCodeSvc, /new Map\s*</);

  const authOtpSvc = read("lib/auth/auth-email-otp-service.ts");
  assert.match(authOtpSvc, /timingSafeEqual/);
  assert.match(authOtpSvc, /from\("auth_email_otps"\)/);
  assert.match(authOtpSvc, /peekAuthEmailOtp/);

  const v1Order = read("app/api/v1/orders/[orderNo]/route.ts");
  assert.match(v1Order, /authenticateAgentV1Request\(request,\s*\{\s*requireMerchantCredentials:\s*true\s*\}\)/);
  assert.match(v1Order, /checkRateLimit\("(?:order_lookup|catalog_read)"/);

  const v1Assets = read("app/api/v1/user/assets/route.ts");
  assert.match(v1Assets, /authenticateAgentV1Request\(request,\s*\{\s*requireMerchantCredentials:\s*true\s*\}\)/);

  const v1Auth = read("lib/auth/agent-v1-auth.ts");
  assert.match(v1Auth, /if \(authError \|\| !user\)/);
  assert.match(v1Auth, /requireMerchantCredentials/);

  const v1Products = read("app/api/v1/products/route.ts");
  assert.match(v1Products, /authenticateAgentV1Request\(request,\s*\{\s*requireMerchantCredentials:\s*true\s*\}\)/);
  assert.match(v1Products, /Cache-Control":\s*"no-store"/);

  const v1Product = read("app/api/v1/products/[identifier]/route.ts");
  assert.match(v1Product, /authenticateAgentV1Request\(request,\s*\{\s*requireMerchantCredentials:\s*true\s*\}\)/);
  assert.match(v1Product, /Cache-Control":\s*"no-store"/);
  assert.doesNotMatch(v1Product, /\.or\(`id\.eq\./);
  assert.match(v1Product, /in\("status",\s*\["active",\s*"sold_out"\]\)/);

  const bitrefillWebhook = read("app/api/webhooks/bitrefill/route.ts");
  assert.match(bitrefillWebhook, /checkRateLimit\("payment_callback"/);

  const catalogDetail = read("app/api/catalog/products/[identifier]/route.ts");
  assert.doesNotMatch(catalogDetail, /findVisibleProductSlugByCatalogApi/);
  assert.doesNotMatch(catalogDetail, /sales_boost:\s*boost/);
  assert.match(catalogDetail, /checkRateLimit\("catalog_read"/);
});

test("P1: coupon rollback RPC name, Bitrefill 429 retry throttle, preview prod block, and delivery email short link", () => {
  const ordersRoute = read("app/api/orders/route.ts");
  assert.match(ordersRoute, /cancel_unpaid_order/);
  assert.doesNotMatch(ordersRoute, /cancel_my_unpaid_order/);

  const costSync = read("lib/providers/bitrefill/cost-sync-service.ts");
  assert.match(costSync, /sleepMs\((?:220|pacingMs)\)/);
  assert.match(costSync, /429\|rate\|too many/i);

  assert.equal(fs.existsSync(path.join(process.cwd(), "app/preview/layout.tsx")), false);

  const deliveryEmail = read("lib/email/order-delivery-email.ts");
  assert.match(deliveryEmail, /issueOrderQueryShortLink/);
  assert.match(deliveryEmail, /sendOrderDeliveryEmail/);
  assert.match(deliveryEmail, /\/account\/orders\?orderNo=/);

  const deliverySvc = read("lib/delivery/delivery-service.ts");
  assert.match(deliverySvc, /sendOrderDeliveryEmail/);

  const orderQueryRedirect = read("app/order-query/page.tsx");
  assert.match(orderQueryRedirect, /redirect\(.*\/account\/orders/);

  const ordersPage = read("app/account/orders/page.tsx");
  assert.match(ordersPage, /runTokenLookup/);
  assert.match(ordersPage, /已解锁数字交付内容/);
});

test("Liquid Glass Checkout Modal integrates cleanly with checkout page and secondary category views", () => {
  const modal = read("components/checkout/LiquidGlassCheckoutModal.tsx");
  assert.match(modal, /CheckoutModalProvider/);
  assert.match(modal, /backdropLocked/);
  assert.match(modal, /Escape/);
  assert.match(modal, /copyShareText/);
  assert.doesNotMatch(modal, /独立页面/);
  assert.doesNotMatch(modal, /点击空白处或按 ESC/);

  const css = read("components/checkout/LiquidGlassCheckoutModal.module.css");
  assert.match(css, /backdrop-filter:\s*blur\(/);
  assert.match(css, /width:\s*min\(1520px/);
  assert.match(css, /rgba\(255,\s*250,\s*245,\s*0\.92\)/);
  assert.match(css, /rgba\(255,\s*255,\s*255,\s*0\.94\)/);
  assert.match(css, /data-perf-tier="lite"[\s\S]*?rgba\(255,\s*253,\s*250,\s*0\.98\)/);

  const checkout = [
    read("app/checkout/page.tsx"),
    read("hooks/checkout/useCheckoutState.ts"),
    read("components/checkout/CheckoutProductDetailCard.tsx"),
  ].join("\n");
  assert.match(checkout, /useCheckoutModal/);
  assert.match(checkout, /ModalAwareCheckoutLoadingShell/);
  assert.match(checkout, /onLockBackdropChange/);
  assert.match(checkout, /分享商品/);
  assert.doesNotMatch(checkout, /返回选品/);

  const mall = read("components/products/SupabaseMallContent.tsx");
  assert.match(mall, /LiquidGlassCheckoutModal/);
  assert.match(mall, /rememberProductCardPreview/);
  assert.match(mall, /searchParams\.get\("p"\)/);

  const allProducts = read("components/products/AllProductsContent.tsx");
  assert.match(allProducts, /LiquidGlassCheckoutModal/);
  assert.match(allProducts, /rememberProductCardPreview/);

  const detailApi = read("app/api/catalog/products/[identifier]/route.ts");
  assert.match(detailApi, /SALES_COUNT_CACHE/);
  assert.match(detailApi, /CATEGORY_VISIBILITY_TTL_MS/);
});
