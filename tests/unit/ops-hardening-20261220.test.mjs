import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { getCombinedOrderStatusBadge } from "../../lib/orders/combined-order-status.mjs";
import {
  hasUpstreamSlugPrefix,
  isB2bHiddenCatalogProduct,
  matchesB2bProductIdentifier,
  normalizeB2bDeliveryType,
  sanitizeB2bDeliveryContent,
  sanitizeB2bImageUrl,
  sanitizeB2bLogistics,
  sanitizeB2bSkuCode,
  sanitizeB2bSlug,
  sanitizeB2bText,
  serializeB2bProduct,
} from "../../lib/v1/b2b-catalog-sanitizer.mjs";

const ROOT = process.cwd();
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

test("B2B catalog sanitizer strips all upstream supplier identifiers from slugs, SKU codes, URLs, and descriptions", () => {
  assert.equal(sanitizeB2bSlug("bitrefill-itunes-turkey"), "itunes-turkey");
  assert.equal(sanitizeB2bSlug("appleid-shadowrocket-daju-16"), "appleid-shadowrocket-16");
  assert.equal(sanitizeB2bSlug("temp-phone-5sim-service"), "temp-phone-global-service");
  assert.equal(sanitizeB2bSkuCode("BFR-GOOGLE-PLAY-JAPAN-3000"), "JL-GC-GOOGLE-PLAY-JAPAN-3000");
  assert.equal(sanitizeB2bSkuCode("DAJU-US-01"), "JL-US-01");

  assert.equal(isB2bHiddenCatalogProduct({ slug: "temp-phone-5sim-service" }), true);
  assert.equal(isB2bHiddenCatalogProduct({ slug: "api-otp-gmail-service" }), true);
  assert.equal(isB2bHiddenCatalogProduct({ slug: "account-recharge" }), true);
  assert.equal(
    isB2bHiddenCatalogProduct({ slug: "custom-item", metadata: { hidden_from_standard_catalog: true } }),
    true
  );
  assert.equal(isB2bHiddenCatalogProduct({ slug: "bitrefill-google-play-japan" }), false);

  assert.equal(sanitizeB2bImageUrl("/assets/giftcard-amazon.svg"), "https://www.jianlian.shop/assets/giftcard-amazon.svg");
  assert.equal(sanitizeB2bImageUrl("https://www.bitrefill.com/img/card.png"), null);
  assert.equal(sanitizeB2bImageUrl("//cdn.example.com/card.png"), null);
  assert.equal(
    sanitizeB2bText("官方礼品卡，由 Bitrefill https://bitrefill.com/redeem/abc 与 大橘 供货"),
    "官方礼品卡，由 与 供货"
  );
  assert.equal(
    sanitizeB2bDeliveryContent("卡号: PIN-1234\n兑换链接: https://www.bitrefill.com/redeem/abc\n备注: 星选AI"),
    "卡号: PIN-1234\n备注:"
  );

  assert.equal(normalizeB2bDeliveryType("auto_delivery"), "automatic");
  assert.equal(normalizeB2bDeliveryType("supplier_delivery"), "automatic");
  assert.equal(normalizeB2bDeliveryType("digital"), "automatic");
  assert.equal(normalizeB2bDeliveryType("shipping"), "shipping");
  assert.equal(normalizeB2bDeliveryType("manual_delivery"), "manual");

  const prod = serializeB2bProduct(
    {
      id: "00000000-0000-4000-8000-000000000101",
      name: "Google Play 礼品卡（日本区）",
      slug: "bitrefill-google-play-japan",
      price: "23.96",
      original_price: null,
      stock: 0,
      status: "active",
      delivery_type: "automatic",
      has_skus: true,
      image_url: "/assets/gp.png",
      description: "自动发货，非 bitrefill 外链",
      metadata: { supplier: "bitrefill", cost_price: 21.1 },
    },
    {
      skus: [
        {
          id: "sku-1",
          sku_code: "BFR-GOOGLE-PLAY-JAPAN-500",
          sku_title: "500 JPY",
          price: 23.96,
          stock: 99,
          status: "active",
          sort_order: 1,
        },
        {
          id: "sku-2",
          sku_code: "BFR-GOOGLE-PLAY-JAPAN-3000",
          sku_title: "3000 JPY",
          price: 143.87,
          stock: 50,
          status: "sold_out",
          sort_order: 2,
        },
      ],
    }
  );

  assert.equal(prod.slug, "google-play-japan");
  assert.equal(prod.stock, 99);
  assert.equal(prod.currency, "CNY");
  assert.equal(prod.skus?.[0].sku_code, "JL-GC-GOOGLE-PLAY-JAPAN-500");
  assert.equal(prod.skus?.[1].stock, 0, "sold_out SKU must serialize stock as 0");
  assert.equal("metadata" in prod, false);
  assert.doesNotMatch(JSON.stringify(prod), /bitrefill|BFR-/i);

  assert.equal(hasUpstreamSlugPrefix("bitrefill-google-play-japan"), true);
  assert.equal(hasUpstreamSlugPrefix("google-play-japan"), false);
  assert.equal(
    matchesB2bProductIdentifier({ id: prod.id, slug: "bitrefill-google-play-japan" }, "google-play-japan"),
    true
  );
  // Probing raw upstream slug prefix is intentionally rejected to avoid leaking upstream ownership
  assert.equal(
    matchesB2bProductIdentifier({ id: prod.id, slug: "bitrefill-google-play-japan" }, "bitrefill-google-play-japan"),
    false
  );
  assert.equal(
    matchesB2bProductIdentifier({ id: prod.id, slug: "bitrefill-google-play-japan" }, prod.id),
    true
  );

  const logistics = sanitizeB2bLogistics({
    carrier: "顺丰速运",
    tracking_no: "SF0000000000000",
    shipped_at: "2026-01-02T08:30:00.000Z",
    updated_by: "admin@example.com",
    phone: "13800000000",
    address: "example street address",
  });
  assert.deepEqual(logistics, {
    carrier: "顺丰速运",
    tracking_no: "SF0000000000000",
    shipped_at: "2026-01-02T08:30:00.000Z",
    shipping_note: null,
  });
});

test("Agent v1 auth fails closed on disabled whitelist, broad /0 CIDR, missing profile, and enforces per-merchant quota", () => {
  const authSrc = read("lib/auth/agent-v1-auth.ts");
  assert.match(authSrc, /allWlRows\.length > 0 && activeIps\.length === 0/);
  assert.match(authSrc, /prefix < 8 \|\| prefix > 32/);
  assert.doesNotMatch(authSrc, /if \(prefix === 0\) return true/);
  assert.match(authSrc, /if \(profileErr\)/);
  assert.match(authSrc, /if \(!profile\)/);
  assert.match(authSrc, /checkRateLimit\("v1_merchant_api"/);
  assert.match(authSrc, /checkRateLimit\("v1_auth_fail"/);

  const orderRoute = read("app/api/v1/orders/[orderNo]/route.ts");
  assert.match(orderRoute, /sanitizeCustomerDeliveryText/);
  assert.match(orderRoute, /sanitizeB2bDeliveryContent/);
  assert.match(orderRoute, /sanitizeB2bLogistics/);
  assert.match(orderRoute, /digital_delivery_secrets/);
  assert.doesNotMatch(orderRoute, /\bdelivery_no\b/);

  const docsSrc = read("components/docs/ApiDocsClient.tsx");
  assert.doesNotMatch(docsSrc, /X-Api-Key/);
  assert.match(docsSrc, /预约定制 · 暂未开放/);
  assert.match(docsSrc, /ipWhitelistEnforced/);
  assert.match(docsSrc, /logistics/);
});

test("Bitrefill live fulfillment strictly gates external purchase on exclusive claim & transition outcomes", () => {
  const src = read("lib/providers/bitrefill/live-fulfillment.ts");
  assert.match(src, /const \{ data: claimRootData, error: claimRootErr \} = await service\.rpc\("claim_supplier_fulfillment"/);
  assert.match(src, /if \(claimAction !== "PURCHASE"\)/);
  assert.match(src, /if \(claimOutcome && claimOutcome !== "CLAIMED"\)/);
  assert.match(src, /const \{ data: subData, error: subErr \} = await service\.rpc\("internal_supplier_purchase_transition"/);
  assert.match(src, /if \(subOutcome && subOutcome !== "TRANSITIONED"\)/);
});

test("Order delivery email prevents concurrent query-token clobbering and registration auto-claims guest orders", () => {
  const emailSrc = read("lib/email/order-delivery-email.ts");
  assert.match(emailSrc, /onlyIfMissingOrExpired/);
  assert.match(emailSrc, /order_query_token_hash\.is\.null/);
  assert.match(emailSrc, /reason: "already_issued"/);
  assert.match(emailSrc, /\.eq\("order_query_token_hash", tokenHash\)/);

  const claimSrc = read("lib/orders/claim-guest-orders.ts");
  assert.match(claimSrc, /isSyntheticGuestEmail/);
  assert.match(claimSrc, /from\("order_deliveries"\)/);

  const regSrc = read("app/api/auth/register/complete/route.ts");
  assert.match(regSrc, /claimGuestOrdersForVerifiedEmail/);
});

test("Admin order badges clearly separate paid-pending-delivery from unpaid and dashboard cost table is editable", () => {
  const paidPending = getCombinedOrderStatusBadge("paid", "paid");
  const processingPaid = getCombinedOrderStatusBadge("processing", "paid");
  const unpaid = getCombinedOrderStatusBadge("pending_payment", "unpaid");

  assert.equal(paidPending.label, "已支付 · 待发货");
  assert.equal(paidPending.tone, "info");
  assert.equal(processingPaid.tone, "info");
  assert.equal(unpaid.label, "待支付");
  assert.equal(unpaid.tone, "warning");
  assert.notEqual(paidPending.tone, unpaid.tone);

  const widgetsSrc = read("components/admin/dashboard/AdminDashboardWidgets.tsx");
  assert.match(widgetsSrc, /ProductCostEditorDialog/);
  assert.match(widgetsSrc, /setEditingCostRow\(row\)/);
  assert.match(widgetsSrc, /onCostUpdated/);

  const adminPageSrc = read("app/admin/page.tsx");
  assert.match(adminPageSrc, /onCostUpdated=\{refreshFinance\}/);
});
