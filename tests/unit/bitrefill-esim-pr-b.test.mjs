import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import esbuild from "esbuild";

import {
  createBitrefillLiveClient,
  extractBitrefillEsimRedemption,
  formatBitrefillRedemptionContent,
  parseBitrefillMcpProductDetail,
  parseBitrefillToonPackageLine,
  resolveBitrefillPackageUsdCost,
} from "../../lib/providers/bitrefill/live-client.mjs";
import { resolveProductDetailCloseHref } from "../../lib/products/product-detail-close-href.mjs";
import { buildWhiteLabelReceipt } from "../../lib/orders/white-label-receipt.mjs";
import {
  isSvgOrDataSvgImageUrl,
  resolveStructuredDataProductImagePath,
} from "../../lib/seo-product-image.mjs";

const REPO_ROOT = process.cwd();
const nodeRequire = createRequire(import.meta.url);
const readRel = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");

function loadTs(relPath, mocks = {}, cache = new Map()) {
  const fullPath = path.join(REPO_ROOT, relPath);
  if (cache.has(fullPath)) return cache.get(fullPath).exports;
  const source = fs.readFileSync(fullPath, "utf8");
  const loader = relPath.endsWith(".tsx")
    ? "tsx"
    : relPath.endsWith(".ts")
      ? "ts"
      : "js";
  const { code } = esbuild.transformSync(source, {
    loader,
    format: "cjs",
    target: "node20",
    supported: { "dynamic-import": false },
    sourcefile: fullPath,
  });
  const mod = { exports: {} };
  cache.set(fullPath, mod);
  const localRequire = (specifier) => {
    if (specifier === "server-only") return {};
    if (Object.prototype.hasOwnProperty.call(mocks, specifier)) {
      return mocks[specifier];
    }
    if (specifier.startsWith("@/")) {
      const resolved = path.join(REPO_ROOT, specifier.slice(2));
      for (const ext of ["", ".ts", ".tsx", ".mjs", ".js"]) {
        const candidate = resolved + ext;
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return loadTs(path.relative(REPO_ROOT, candidate).replaceAll("\\", "/"), mocks, cache);
        }
      }
    }
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      const baseDir = path.dirname(fullPath);
      const resolved = path.resolve(baseDir, specifier);
      for (const ext of ["", ".ts", ".tsx", ".mjs", ".js"]) {
        const candidate = resolved + ext;
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return loadTs(path.relative(REPO_ROOT, candidate).replaceAll("\\", "/"), mocks, cache);
        }
      }
    }
    return nodeRequire(specifier);
  };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", code);
  fn(mod.exports, localRequire, mod, fullPath, path.dirname(fullPath));
  return mod.exports;
}

const REAL_ESIM_USA_TOON = [
  "id: bitrefill-esim-usa",
  "name: eSIM USA",
  "country_code: US",
  "currency: USD",
  "recipient_type: mixed",
  "in_stock: true",
  "packages[4]{package_value,package_currency,payment_price,payment_currency}:",
  '  "1GB, 7 Days",USD,2.9,USD',
  '  "2GB, 15 Days","",5.5,USD',
  '  "5GB, 30 Days",null,11.9,USD',
  '  "Unlimited, 1 Day",USD,3.9,USD',
].join("\n");

const REAL_ESIM_ORDER_SAMPLE = {
  id: "esim-child-ord-1",
  status: "delivered",
  redemption_info: {
    code: "MATCHING-ID-23CHARS-XYZ",
    barcode_format: "qrcode",
    barcode_value: "LPA:1$rsp-0042.idemia.io$MATCHING-ID-23CHARS-XYZ",
    expiration_date: "2027-06-24T23:59:59.000Z",
    extra_fields: {
      iccid: "8901234567890123456",
      profileName: "BFR_PRO_9",
      reference: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
      rspUrl: "rsp-0042.idemia.io",
      bundleCode: "ESIM_US_1GB_7D_V2A",
      dataMb: 1000,
      duration: 7,
      isStagingMock: false,
    },
  },
};

// ============================================================================
// 1. Fail-closed recipient_type gate (mixed ONLY for server-frozen esim_new)
//    + freezeBitrefillOrderBinding + live fulfillment without refill_input
// ============================================================================
test("[PR-B-1] esim_new permits recipientType=mixed (without refill_input) while non-esim_new still strictly rejects mixed/phone/missing", async () => {
  const detail = parseBitrefillMcpProductDetail("bitrefill-esim-usa", REAL_ESIM_USA_TOON);
  assert.equal(detail.recipientType, "mixed");
  assert.equal(detail.inStock, true);
  assert.equal(detail.hasRequiredRecipientFields, false);
  assert.equal(resolveBitrefillPackageUsdCost(detail, "1GB, 7 Days"), 2.9);
  assert.equal(resolveBitrefillPackageUsdCost(detail, "2GB, 15 Days"), 5.5);
  assert.equal(resolveBitrefillPackageUsdCost(detail, "5GB, 30 Days"), 11.9);
  assert.equal(resolveBitrefillPackageUsdCost(detail, "Unlimited, 1 Day"), 3.9);

  // Unpaired quotes on payment currency MUST still fail
  assert.equal(parseBitrefillToonPackageLine('  "1GB, 7 Days",USD,2.9,"USD'), null);

  const liveFulfillment = loadTs("lib/providers/bitrefill/live-fulfillment.ts", {
    "./cost-sync-service": { notifyBitrefillCostAnomaly: async () => true },
    "../core/supplier-balance-alert": { notifySupplierInsufficientBalance: async () => true },
    "../../payments/storefront-usdt-rate": { resolveStorefrontUsdtRate: async () => ({ rate: 7.2 }) },
  });

  // Gate assertions
  assert.doesNotThrow(() => liveFulfillment.assertBitrefillRecipientTypeAllowed(detail, { deliveryKind: "esim_new" }));
  assert.doesNotThrow(() => liveFulfillment.assertBitrefillRecipientTypeAllowed({ recipientType: "none" }));
  assert.throws(
    () => liveFulfillment.assertBitrefillRecipientTypeAllowed(detail),
    /BITREFILL_UNSUPPORTED_RECIPIENT_TYPE:mixed/
  );
  assert.throws(
    () => liveFulfillment.assertBitrefillRecipientTypeAllowed(detail, { deliveryKind: "pin" }),
    /BITREFILL_UNSUPPORTED_RECIPIENT_TYPE:mixed/
  );
  assert.throws(
    () => liveFulfillment.assertBitrefillRecipientTypeAllowed({ recipientType: "phone_number" }, { deliveryKind: "esim_new" }),
    /BITREFILL_UNSUPPORTED_RECIPIENT_TYPE:phone_number/
  );
  assert.throws(
    () => liveFulfillment.assertBitrefillRecipientTypeAllowed({ recipientType: "" }, { deliveryKind: "esim_new" }),
    /BITREFILL_UNSUPPORTED_RECIPIENT_TYPE:unknown/
  );
  assert.throws(
    () => liveFulfillment.assertBitrefillRecipientTypeAllowed(
      { recipientType: "mixed", hasRequiredRecipientFields: true },
      { deliveryKind: "esim_new" }
    ),
    /BITREFILL_UNSUPPORTED_RECIPIENT_TYPE:mixed_requires_recipient_fields/
  );

  // freezeBitrefillOrderBinding freezes bitrefill_delivery_kind ONLY from server DB metadata
  const updatedSnapshots = [];
  const freezeService = {
    from(table) {
      const chain = {
        select: () => chain,
        eq: () => chain,
        update: (payload) => {
          updatedSnapshots.push(payload.product_snapshot);
          return chain;
        },
        maybeSingle: async () => {
          if (table === "product_skus") {
            return {
              data: {
                metadata: {
                  supplier: "bitrefill",
                  supplier_auto_purchase_enabled: true,
                  supplier_product_id: "bitrefill-esim-usa",
                  supplier_sku: "1GB, 7 Days",
                  supplier_max_unit_cost: 3.5,
                  bitrefill_delivery_kind: "esim_new",
                },
              },
              error: null,
            };
          }
          return { data: { metadata: {} }, error: null };
        },
        then(resolve) {
          if (table === "order_items") {
            return resolve({ data: [{ id: "oi-esim-1", product_snapshot: { title: "美国旅行流量 eSIM" } }], error: null });
          }
          return resolve({ data: null, error: null });
        },
      };
      return chain;
    },
  };
  await liveFulfillment.freezeBitrefillOrderBinding(
    freezeService,
    { orderId: "ord-esim-freeze", productId: "prod-esim-us", skuId: "sku-esim-1gb" },
    { SUPPLIER_AUTO_PURCHASE_ENABLED: "true", BITREFILL_REAL_PURCHASE_ENABLED: "true", BITREFILL_API_KEY: "k" }
  );
  assert.equal(updatedSnapshots.length, 1);
  assert.equal(updatedSnapshots[0].supplier_binding.bitrefill_delivery_kind, "esim_new");

  // Full live fulfillment flow with real Bitrefill eSIM JSON commits full white-label LPA block
  const committedPayloads = [];
  const buyPayloadCaptures = [];
  const liveClient = createBitrefillLiveClient({
    apiKey: "synthetic-esim-key",
    fetchImpl: async (url, init) => {
      const urlStr = String(url);
      if (urlStr.includes("/mcp")) {
        const reqBody = JSON.parse(String(init?.body ?? "{}"));
        const toolName = reqBody?.params?.name;
        if (toolName === "get-product-details") {
          return Response.json({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: REAL_ESIM_USA_TOON }] } });
        }
        if (toolName === "get-balances") {
          return Response.json({
            jsonrpc: "2.0",
            id: 1,
            result: {
              content: [
                {
                  type: "text",
                  text: "balances[1]:\n  - payment_method: balance\n    balance_currency: USD\n    amount: 50.00\n    amount_base: 5000\n    decimals: 2",
                },
              ],
            },
          });
        }
        if (toolName === "buy-products") {
          buyPayloadCaptures.push(reqBody.params.arguments);
          return Response.json({
            jsonrpc: "2.0",
            id: 1,
            result: {
              content: [{ type: "text", text: JSON.stringify({ invoice_id: "22222222-2222-4222-8222-222222222222" }) }],
            },
          });
        }
      }
      if (urlStr.includes("/invoices/22222222-2222-4222-8222-222222222222")) {
        return Response.json({
          data: {
            status: "all_delivered",
            payment: { price_usd: 2.9 },
            orders: [REAL_ESIM_ORDER_SAMPLE],
          },
        });
      }
      throw new Error(`unexpected fetch ${urlStr}`);
    },
  });

  const liveService = {
    from(table) {
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        gte: () => chain,
        order: () => chain,
        update: () => chain,
        single: async () => {
          if (table === "orders") {
            return { data: { id: "ord-esim-live", payment_status: "paid", status: "processing", currency: "CNY", total_amount: 25 }, error: null };
          }
          if (table === "supplier_fulfillment_requests") {
            return { data: { id: "root-esim-1", status: "PURCHASING", request_id: "req-esim-1", attempt_token: "tok-esim-1" }, error: null };
          }
          return { data: null, error: null };
        },
        maybeSingle: async () => ({ data: null, error: null }),
        then(resolve) {
          if (table === "order_items") {
            return resolve({
              data: [
                {
                  id: "oi-esim-live",
                  order_id: "ord-esim-live",
                  product_id: "prod-esim-us",
                  sku_id: "sku-esim-1gb",
                  quantity: 1,
                  line_total: 25,
                  delivery_type: "automatic",
                  delivery_status: "pending",
                  product_snapshot: {
                    supplier_binding: {
                      supplier: "bitrefill",
                      supplier_product_id: "bitrefill-esim-usa",
                      supplier_sku: "1GB, 7 Days",
                      supplier_max_unit_cost: 3.5,
                      bitrefill_delivery_kind: "esim_new",
                    },
                  },
                },
              ],
              error: null,
            });
          }
          return resolve({ data: [], error: null });
        },
      };
      return chain;
    },
    async rpc(fn, args) {
      if (fn === "claim_supplier_fulfillment") {
        return { data: { action: "PURCHASE", status: "PURCHASING", request_id: "req-esim-1", attempt_token: "tok-esim-1" }, error: null };
      }
      if (fn === "internal_supplier_purchase_claim") {
        return { data: { result: "CLAIMED", attempt_id: "att-esim-1" }, error: null };
      }
      if (fn === "internal_supplier_purchase_transition") {
        return { data: { result: "TRANSITIONED" }, error: null };
      }
      if (fn === "record_supplier_fulfillment_outcome") {
        committedPayloads.push(args);
        return { data: { ok: true }, error: null };
      }
      return { data: null, error: null };
    },
  };

  const summary = await liveFulfillment.fulfillBitrefillLiveOrderWithSupabase(
    liveService,
    "ord-esim-live",
    "test_esim",
    { BITREFILL_USD_CNY_RATE: "7.2" },
    { client: liveClient, pollDelaysMs: [10] }
  );
  assert.equal(summary.fulfilled, 1);
  assert.equal(buyPayloadCaptures.length, 1);
  assert.equal(buyPayloadCaptures[0].cart_items[0].refill_input, undefined, "buy-products MUST NOT send refill_input for new eSIM");
  assert.equal(committedPayloads.length, 1);
  const deliveredContent = committedPayloads[0].p_delivery_content;
  assert.equal(
    deliveredContent,
    [
      "LPA:1$rsp-0042.idemia.io$MATCHING-ID-23CHARS-XYZ",
      "SM-DP+ 地址: rsp-0042.idemia.io",
      "激活码: MATCHING-ID-23CHARS-XYZ",
      "ICCID: 8901234567890123456",
      "有效期至: 2027-06-24",
    ].join("\n")
  );
  // Zero leakage of internal/upstream metadata
  assert.doesNotMatch(deliveredContent, /BFR_PRO_9|3f2504e0|ESIM_US_1GB_7D_V2A|isStagingMock|bitrefill|https?:\/\//i);
});

// ============================================================================
// 2. Native eSIM parser: fallback construction from rspUrl+code, fail-closed
//    on bare code / external link / partial multi-qty missing LPA
// ============================================================================
test("[PR-B-2] eSIM redemption extraction handles fallback rspUrl+code and fails closed on missing LPA, external links, or partial multi-qty", async () => {
  // Fallback construction when barcode_value is omitted but extra_fields.rspUrl + info.code are valid
  const fallbackOrder = {
    id: "esim-fb-1",
    status: "delivered",
    redemption_info: {
      code: "ACTIVATION-TOKEN-9988",
      expiration_date: "2027-12-31",
      extra_fields: {
        rspUrl: "rsp.truphone.com",
        iccid: "8944000011112222333",
        reference: "secret-ref-should-drop",
        bundleCode: "secret-bundle-should-drop",
        profileName: "secret-profile-should-drop",
      },
    },
  };
  const extractedFb = extractBitrefillEsimRedemption(fallbackOrder);
  assert.equal(extractedFb.lpa, "LPA:1$rsp.truphone.com$ACTIVATION-TOKEN-9988");
  assert.match(extractedFb.line, /^LPA:1\$rsp\.truphone\.com\$ACTIVATION-TOKEN-9988\nSM-DP\+ 地址: rsp\.truphone\.com\n激活码: ACTIVATION-TOKEN-9988\nICCID: 8944000011112222333\n有效期至: 2027-12-31$/);
  assert.doesNotMatch(extractedFb.line, /secret-ref|secret-bundle|secret-profile/i);

  // Bare code without SM-DP+ / barcode_value MUST fail closed (NEVER downgrade to bare Matching ID)
  const bareCodeOnly = {
    id: "esim-bare-1",
    status: "delivered",
    redemption_info: { code: "ONLY-MATCHING-ID-NO-SMDP" },
  };
  assert.equal(extractBitrefillEsimRedemption(bareCodeOnly).line, "");
  assert.equal(formatBitrefillRedemptionContent([bareCodeOnly], { deliveryKind: "esim_new" }), "");

  // External link / bitrefill mention inside eSIM fields MUST fail closed as hasExternalLink=true
  const linkPolluted = {
    id: "esim-link-1",
    status: "delivered",
    redemption_info: {
      code: "MATCHING-123",
      barcode_value: "LPA:1$rsp-0042.idemia.io$MATCHING-123",
      link: "https://www.bitrefill.com/redeem/abc",
    },
  };
  const extractedLink = extractBitrefillEsimRedemption(linkPolluted);
  assert.equal(extractedLink.line, "");
  assert.equal(extractedLink.hasExternalLink, true);

  // Multi-quantity (2 eSIMs): 2 complete eSIMs join with blank line; 1 complete + 1 missing LPA aborts whole invoice!
  const secondValidOrder = {
    ...REAL_ESIM_ORDER_SAMPLE,
    id: "esim-child-ord-2",
    redemption_info: {
      ...REAL_ESIM_ORDER_SAMPLE.redemption_info,
      code: "SECOND-MATCHING-ID-777",
      barcode_value: "LPA:1$rsp-0042.idemia.io$SECOND-MATCHING-ID-777",
      extra_fields: { ...REAL_ESIM_ORDER_SAMPLE.redemption_info.extra_fields, iccid: "8901234567890999999" },
    },
  };
  const twoCardsText = formatBitrefillRedemptionContent([REAL_ESIM_ORDER_SAMPLE, secondValidOrder], { deliveryKind: "esim_new" });
  assert.ok(twoCardsText.includes("\n\nLPA:1$rsp-0042.idemia.io$SECOND-MATCHING-ID-777"));

  const partialMissingClient = createBitrefillLiveClient({
    apiKey: "synthetic-key",
    fetchImpl: async (url) => {
      const s = String(url);
      if (s.includes("/invoices/inv-esim-partial")) {
        return Response.json({
          data: {
            status: "all_delivered",
            payment: { price_usd: 5.8 },
            orders: [REAL_ESIM_ORDER_SAMPLE, bareCodeOnly],
          },
        });
      }
      if (s.includes("/orders/esim-bare-1")) {
        return Response.json({ data: bareCodeOnly });
      }
      throw new Error(`unexpected fetch ${s}`);
    },
  });
  const partialRes = await partialMissingClient.fetchDeliverables("inv-esim-partial", { deliveryKind: "esim_new" });
  assert.equal(partialRes.delivered, false);
  assert.equal(partialRes.status, "esim_lpa_missing");
  assert.equal(partialRes.content, undefined);

  // Verify reconcileBitrefillOrder persists retryable=false & alerts on esim_lpa_missing
  const rpcCalls = [];
  const alertCalls = [];
  const liveFulfillment = loadTs("lib/providers/bitrefill/live-fulfillment.ts", {
    "./cost-sync-service": { notifyBitrefillCostAnomaly: async (a) => { alertCalls.push(a); return true; } },
    "../core/supplier-balance-alert": { notifySupplierInsufficientBalance: async () => true },
    "../../payments/storefront-usdt-rate": { resolveStorefrontUsdtRate: async () => ({ rate: 7.2 }) },
  });
  const recService = {
    from(table) {
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        order: () => chain,
        single: async () => ({ data: { id: "ord-esim-rec", payment_status: "paid", status: "processing", currency: "CNY", total_amount: 50 }, error: null }),
        maybeSingle: async () => {
          if (table === "supplier_purchase_attempts") {
            return { data: { id: "att-r1", status: "EXTERNAL_CREATED", external_invoice_id: "inv-esim-partial", logical_request_key: "jianlian:ord-esim-rec:oi-r1" }, error: null };
          }
          if (table === "supplier_fulfillment_requests") {
            return { data: { id: "root-r1", request_id: "req-r1", attempt_token: "tok-r1", status: "CLAIMED" }, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve) {
          if (table === "order_items") {
            return resolve({
              data: [
                {
                  id: "oi-r1",
                  order_id: "ord-esim-rec",
                  product_id: "prod-esim-us",
                  sku_id: "sku-esim-1gb",
                  quantity: 2,
                  line_total: 50,
                  delivery_type: "automatic",
                  delivery_status: "pending",
                  product_snapshot: {
                    supplier_binding: {
                      supplier: "bitrefill",
                      supplier_product_id: "bitrefill-esim-usa",
                      supplier_sku: "1GB, 7 Days",
                      bitrefill_delivery_kind: "esim_new",
                    },
                  },
                },
              ],
              error: null,
            });
          }
          return resolve({ data: [], error: null });
        },
      };
      return chain;
    },
    async rpc(fn, args) {
      rpcCalls.push({ fn, args });
      return { data: null, error: null };
    },
  };
  const recSummary = await liveFulfillment.reconcileBitrefillOrder(
    recService,
    "ord-esim-rec",
    { BITREFILL_API_KEY: "k" },
    { client: partialMissingClient, triggerSource: "cron_reconcile" }
  );
  assert.equal(recSummary.uncertain, 1);
  assert.equal(recSummary.lastErrorCode, liveFulfillment.BITREFILL_ESIM_LPA_MISSING_ERROR_CODE);
  const outcome = rpcCalls.find((c) => c.fn === "record_supplier_fulfillment_outcome");
  assert.equal(outcome?.args.p_status, "UNCERTAIN");
  assert.equal(outcome?.args.p_retryable, false);
  assert.equal(outcome?.args.p_error_code, liveFulfillment.BITREFILL_ESIM_LPA_MISSING_ERROR_CODE);
  assert.equal(alertCalls.length, 1);
  assert.equal(alertCalls[0].anomalies[0].kind, "ESIM_LPA_MISSING");
});

// ============================================================================
// 3. Delivery sanitization & email template (LPA preserved, links/bitrefill/_href stripped, zero external QR URL)
// ============================================================================
test("[PR-B-3] sanitizeCustomerDeliveryText preserves LPA eSIM blocks while stripping links/_href/bitrefill, and email renders local-only eSIM guide", () => {
  const { sanitizeCustomerDeliveryText } = loadTs("lib/orders/sanitize-customer-delivery.ts");
  const emailMod = loadTs("lib/email/order-delivery-email.ts", {
    "@/lib/email/provider": { sendEmail: async () => ({ status: "sent" }) },
    "@/lib/orders/order-query-service": {
      generateOrderQueryToken: () => "tok",
      hashOrderQueryToken: () => "hash",
    },
  });

  const polluted = [
    "LPA:1$rsp-0042.idemia.io$MATCHING-ID-23CHARS-XYZ",
    "SM-DP+ 地址: rsp-0042.idemia.io",
    "激活码: MATCHING-ID-23CHARS-XYZ",
    "ICCID: 8901234567890123456",
    "有效期至: 2027-06-24",
    "兑换链接: https://www.bitrefill.com/redeem/secret",
    '_href: https://api.bitrefill.com/v2/orders/123',
    "Bitrefill support https://evil.example/claim www.thirdparty.io/qr",
  ].join("\n");

  const sanitized = sanitizeCustomerDeliveryText(polluted);
  assert.ok(sanitized);
  assert.match(sanitized, /LPA:1\$rsp-0042\.idemia\.io\$MATCHING-ID-23CHARS-XYZ/);
  assert.match(sanitized, /SM-DP\+ 地址: rsp-0042\.idemia\.io/);
  assert.match(sanitized, /激活码: MATCHING-ID-23CHARS-XYZ/);
  assert.match(sanitized, /ICCID: 8901234567890123456/);
  assert.match(sanitized, /有效期至: 2027-06-24/);
  assert.doesNotMatch(sanitized, /bitrefill|_href|https?:\/\/|www\./i);

  // Masked snippet hides full activation code while signaling eSIM LPA
  const masked = emailMod.maskDeliverySnippet(sanitized);
  assert.match(masked, /eSIM/);
  assert.doesNotMatch(masked, /MATCHING-ID-23CHARS/);

  // Email HTML & text for eSIM order includes iOS/Android install guide and ZERO third-party QR image URLs
  const emailOut = emailMod.buildOrderDeliveryEmailContent({
    orderNo: "JL-ESIM-001",
    totalAmount: 25,
    currency: "CNY",
    deliveredAtText: "2026-12-24 09:00:00 (北京时间)",
    items: [{ productName: "美国旅行流量 eSIM", skuTitle: "1GB / 7天", quantity: 1, lineTotal: 25 }],
    deliveryPreviews: [
      {
        productName: "美国旅行流量 eSIM",
        maskedContent: masked,
        fullContent: sanitized,
        isEsim: true,
      },
    ],
    queryUrl: "https://www.jianlian.shop/account/orders?orderNo=JL-ESIM-001&token=testtok",
    queryToken: "testtok",
    includeFullContent: true,
  });
  assert.match(emailOut.subject, /eSIM/);
  assert.match(emailOut.html, /设置.*蜂窝网络.*添加 eSIM/);
  assert.match(emailOut.html, /SM-DP\+/);
  assert.match(emailOut.text, /eSIM 安装指引/);
  // Privacy guard: NEVER embed external QR generator URLs or <img> sending LPA to third parties
  assert.doesNotMatch(emailOut.html, /qrserver|chart\.googleapis|quickchart|<img[^>]+LPA:1/i);
  assert.doesNotMatch(emailOut.html, /bitrefill|_href/i);
});

// ============================================================================
// 4. cost-sync-service handles esim_new (recipientType=mixed, "1GB, 7 Days") cleanly without false OOS
// ============================================================================
test("[PR-B-4] cost-sync-service syncs esim_new (mixed recipientType + comma-quoted package) cleanly without marking OOS", async () => {
  const costSync = loadTs("lib/providers/bitrefill/cost-sync-service.ts", {
    "@/lib/notifications/telegram": { sendTelegramAdminHtmlAlert: async () => ({ ok: true }) },
    "@/lib/payments/recharge-rate-service": { loadLatestRechargeDailyRate: async () => ({ market_rate: 7.12, effective_date: "2026-12-24" }) },
    "@/lib/payments/storefront-usdt-rate": { invalidateStorefrontUsdtRateCache: () => {} },
    "./live-fulfillment": { loadBitrefillDailyUsage: async () => ({ spentTodayUsd: 0, purchasedUnitsToday: 0 }) },
    "./binance-c2c-rate.mjs": {
      ceilRateToTenth: (v) => Math.ceil(Number(v) * 10) / 10,
      fetchBinanceC2cUsdtCnyBuyRate: async () => ({ roundedRate: 7.2, source: "test_rate" }),
    },
  });

  const esimDetail = parseBitrefillMcpProductDetail("bitrefill-esim-usa", REAL_ESIM_USA_TOON);
  const mockDb = {
    from(table) {
      const chain = {
        select: () => chain,
        in: () => chain,
        contains: () => chain,
        order: () => chain,
        range: async () => {
          if (table === "product_skus") {
            return {
              data: [
                {
                  id: "sku-esim-us-1gb",
                  product_id: "prod-esim-us",
                  sku_title: "1GB / 7天",
                  sku_code: "esim-us-1gb-7d",
                  price: 24.0,
                  stock: 99,
                  status: "active",
                  metadata: {
                    supplier: "bitrefill",
                    supplier_product_id: "bitrefill-esim-usa",
                    supplier_sku: "1GB, 7 Days",
                    supplier_max_unit_cost: 3.2,
                    bitrefill_delivery_kind: "esim_new",
                  },
                },
              ],
              error: null,
            };
          }
          return { data: [], error: null };
        },
        then(resolve) {
          if (table === "products") {
            return resolve({ data: [{ id: "prod-esim-us", category_id: "sim-esim-cat", name: "美国旅行流量 eSIM" }], error: null });
          }
          return resolve({ data: [], error: null });
        },
      };
      return chain;
    },
  };

  const report = await costSync.syncBitrefillCostsAndRates(
    mockDb,
    {
      mode: "dry_run",
      updateRetailPrice: true,
      syncStock: true,
      notifyOnAnomaly: false,
      client: {
        async getProductDetail(id) {
          assert.equal(id, "bitrefill-esim-usa");
          return esimDetail;
        },
      },
    },
    { BITREFILL_API_KEY: "synthetic-key" }
  );

  assert.equal(report.scannedSkus, 1);
  assert.equal(report.outOfStockSkus, 0);
  assert.equal(report.anomalyCount, 0);
  assert.equal(report.items.length, 1);
  assert.equal(report.items[0].liveUsdCost, 2.9);
  assert.equal(report.items[0].anomaly, null);
  assert.ok(report.items[0].recommendedRetailCny > 20);
});

// ============================================================================
// 5. EsimDeliveryView local QR, product detail routing, delivery copy, SEO raster & non-regression
// ============================================================================
test("[PR-B-5] EsimDeliveryView, TravelEsimProductDetails, matchers, white-label routes, and SEO raster images work with zero regressions", () => {
  const esimDelivery = loadTs("lib/orders/esim-delivery.ts");
  const matchers = loadTs("lib/products/detail-matchers.ts");
  const deliveryCopyMod = loadTs("lib/products/delivery-and-stock.ts");
  const checkoutNav = loadTs("lib/products/checkout-navigation.ts");
  const search = loadTs("lib/catalog/catalog-search.ts");
  const giftCardDelivery = loadTs("lib/orders/gift-card-delivery.ts");
  const checkoutHelpers = loadTs("components/checkout/checkout-helpers.ts", {
    "@/components/products/product-ui": { resolveProductImageSrc: (u) => u },
    "@/lib/supabase/public-catalog": { computeProductSalesCount: () => 0 },
  });

  // (1) Multi-eSIM parser parses 2 eSIM blocks cleanly
  const twoBlockContent = [
    "LPA:1$rsp-0042.idemia.io$CODE-ONE-111",
    "SM-DP+ 地址: rsp-0042.idemia.io",
    "激活码: CODE-ONE-111",
    "ICCID: 8901234567890123456",
    "有效期至: 2027-06-24",
    "",
    "LPA:1$rsp-0042.idemia.io$CODE-TWO-222",
    "SM-DP+ 地址: rsp-0042.idemia.io",
    "激活码: CODE-TWO-222",
    "ICCID: 8901234567890999999",
  ].join("\n");
  const parsed = esimDelivery.parseEsimDeliveryBlocks([
    { id: "del-esim-1", product_name: "美国旅行流量 eSIM", content: twoBlockContent },
  ]);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].smdpAddress, "rsp-0042.idemia.io");
  assert.equal(parsed[0].activationCode, "CODE-ONE-111");
  assert.equal(parsed[0].iccid, "8901234567890123456");
  assert.equal(parsed[0].expirationDate, "2027-06-24");
  assert.equal(parsed[1].activationCode, "CODE-TWO-222");
  assert.equal(parsed[1].iccid, "8901234567890999999");

  // (2) EsimDeliveryView & integration source contracts: local QRCodeCanvas only, zero external QR URLs, zero Tailwind v4 tokens
  const esimViewSrc = readRel("components/orders/EsimDeliveryView.tsx");
  assert.match(esimViewSrc, /from "qrcode\.react"/);
  assert.match(esimViewSrc, /<QRCodeCanvas/);
  assert.match(esimViewSrc, /toDataURL\("image\/png"\)/);
  assert.doesNotMatch(esimViewSrc, /qrserver|chart\.googleapis|quickchart|api\.qr/i);
  assert.doesNotMatch(esimViewSrc, /\b(?:shadow-xs|shadow-2xs|h-4\.5|py-22)\b/);

  const secureDeliverySrc = readRel("components/account/orders/SecureOrderDelivery.tsx");
  assert.match(secureDeliverySrc, /<EsimDeliveryView/);
  assert.match(secureDeliverySrc, /<GiftCardDeliveryView/);

  const ordersPageSrc = readRel("app/account/orders/page.tsx");
  assert.ok((ordersPageSrc.match(/<EsimDeliveryView/g) ?? []).length >= 2, "Guest lookup & order cards must mount EsimDeliveryView");
  assert.ok((ordersPageSrc.match(/<GiftCardDeliveryView/g) ?? []).length >= 2, "GiftCardDeliveryView must remain intact");

  // (3) Travel eSIM product classification, delivery copy & physical SIM non-collision
  const travelEsimProd = {
    id: "prod-esim-us",
    slug: "bitrefill-esim-usa",
    name: "美国旅行流量 eSIM",
    category: "sim-cards",
    delivery_type: "automatic",
    metadata: { bitrefill_delivery_kind: "esim_new" },
  };
  assert.equal(matchers.isTravelEsimDetailProduct(travelEsimProd), true);
  assert.equal(matchers.isPhysicalSimDetailCandidate(travelEsimProd), false);
  assert.equal(matchers.isSimTopupServiceProduct(travelEsimProd), false);
  assert.equal(matchers.resolveProductPageDetailComponentKey(travelEsimProd), "travel-esim");
  assert.equal(checkoutNav.resolveCheckoutCategory({ slug: "bitrefill-esim-usa", name: "美国旅行流量 eSIM", metadata: { bitrefill_delivery_kind: "esim_new" } }), "sim-cards");
  assert.equal(checkoutNav.resolveCheckoutCategory({ slug: "esim-japan", name: "日本旅行流量 eSIM" }), "sim-cards");
  assert.equal(resolveProductDetailCloseHref({ product: { slug: "bitrefill-esim-usa", name: "美国旅行流量 eSIM", metadata: { bitrefill_delivery_kind: "esim_new" } } }), "/products/sim-cards");
  assert.equal(giftCardDelivery.isGiftCardOrderProduct({ productName: "美国旅行流量 eSIM", productSlug: "esim-usa" }), false);

  // Physical SIM mentioning "支持转 eSIM" MUST stay physical SIM!
  const giffgaffPhysical = {
    id: "sim-001",
    slug: "giffgaff-sim-blank",
    name: "英国 Giffgaff 原生实体卡（支持转 eSIM）",
    category: "sim-cards",
  };
  assert.equal(matchers.isTravelEsimDetailProduct(giffgaffPhysical), false);
  assert.equal(matchers.isPhysicalSimDetailCandidate(giffgaffPhysical), true);
  assert.equal(matchers.resolveProductPageDetailComponentKey(giffgaffPhysical), "giffgaff-sim");

  // Delivery copy for esim_new MUST NEVER say physical shipping / 48h
  const esimCopy = deliveryCopyMod.resolvePublicDeliveryCopy({
    deliveryType: "automatic",
    metadata: { bitrefill_delivery_kind: "esim_new" },
  });
  assert.match(esimCopy.purchaseCardNoteZh, /自动秒发 eSIM 二维码/);
  assert.match(esimCopy.purchaseCardNoteZh, /无需邮寄实体卡/);
  assert.doesNotMatch(esimCopy.purchaseCardNoteZh, /48\s*小时/);

  // TravelEsimProductDetails source guard: zero 免税州, zero 48小时内寄出, zero upstream brand tokens
  const esimDetailSrc = readRel("components/products/details/TravelEsimProductDetails.tsx");
  assert.match(esimDetailSrc, /自动秒发 eSIM 二维码/);
  assert.match(esimDetailSrc, /无需邮寄实体卡/);
  assert.doesNotMatch(esimDetailSrc, /免税州|48\s*小时内寄出|bitrefill/i);

  // (4) SEO raster PNG & checkout artwork & white-label receipt & search synonyms
  const seoImg = resolveStructuredDataProductImagePath("", { slug: "esim-usa", name: "美国旅行流量 eSIM" }, "zh-CN", "国际 SIM 卡");
  assert.equal(seoImg, "/assets/seo-raster/travel-esim-card.png");
  assert.equal(isSvgOrDataSvgImageUrl(seoImg), false);
  assert.equal(
    checkoutHelpers.getProductImage({
      id: "esim-usa",
      slug: "esim-usa",
      name: "美国旅行流量 eSIM",
      category: "sim-cards",
      price: 25,
      metadata: { bitrefill_delivery_kind: "esim_new" },
    }),
    "/assets/travel-esim-card.svg"
  );

  const receipt = buildWhiteLabelReceipt({
    order_no: "JL-ESIM-RCPT",
    status: "completed",
    payment_status: "paid",
    payment_method: "alipay",
    total_amount: 25,
    currency: "CNY",
    created_at: "2026-12-24T01:00:00Z",
    paid_at: "2026-12-24T01:01:00Z",
    items: [{ product_name: "美国旅行流量 eSIM 1GB 7天", quantity: 1, unit_price: 25, line_total: 25 }],
  });
  assert.match(receipt.lineItems[0].itemName, /International Travel Data eSIM/);
  assert.doesNotMatch(JSON.stringify(receipt), /bitrefill/i);

  assert.ok(search.expandSearchToken("旅行esim").includes("esim"));
  assert.ok(search.expandSearchToken("扫码上网").includes("esim"));
});

// ============================================================================
// 6. Red-team round-1 remediation regressions (P0 pre-populated binding merge,
//    P1 per-entry required fields, P1 transient 502/empty retry, P2 text/receipt)
// ============================================================================
test("[PR-B-6] Red-team regressions: merge pre-populated supplier_binding, per-entry recipient_fields, transient 502 retry, and P2 text/receipt hardening", async () => {
  const liveFulfillment = loadTs("lib/providers/bitrefill/live-fulfillment.ts", {
    "./cost-sync-service": { notifyBitrefillCostAnomaly: async () => true },
    "../core/supplier-balance-alert": { notifySupplierInsufficientBalance: async () => true },
    "../../payments/storefront-usdt-rate": { resolveStorefrontUsdtRate: async () => ({ rate: 7.2 }) },
  });

  // (1) P0: create_order_with_item already wrote supplier_binding WITHOUT bitrefill_delivery_kind;
  //     freezeBitrefillOrderBinding MUST merge bitrefill_delivery_kind="esim_new" for matching Bitrefill eSIM item
  //     and NEVER touch non-Bitrefill (xingxuan) or mismatched Bitrefill product snapshots.
  const writtenUpdates = [];
  const mergeService = {
    from(table) {
      let updatePayload = null;
      let targetItemId = null;
      const chain = {
        select: () => chain,
        eq: (col, val) => {
          if (table === "order_items" && col === "id") targetItemId = val;
          return chain;
        },
        update: (payload) => {
          updatePayload = payload;
          return chain;
        },
        maybeSingle: async () => {
          if (table === "product_skus") {
            return {
              data: {
                metadata: {
                  supplier: "bitrefill",
                  supplier_auto_purchase_enabled: true,
                  supplier_product_id: "bitrefill-esim-usa",
                  supplier_sku: "1GB, 7 Days",
                  supplier_max_unit_cost: 3.5,
                  bitrefill_delivery_kind: "esim_new",
                },
              },
              error: null,
            };
          }
          return { data: { metadata: {} }, error: null };
        },
        then(resolve) {
          if (table === "order_items" && updatePayload) {
            writtenUpdates.push({ id: targetItemId, snapshot: updatePayload.product_snapshot });
            return resolve({ data: null, error: null });
          }
          if (table === "order_items") {
            return resolve({
              data: [
                {
                  id: "oi-bitrefill-esim-prewritten",
                  product_snapshot: {
                    title: "美国旅行流量 eSIM",
                    supplier_binding: {
                      supplier: "bitrefill",
                      supplier_product_id: "bitrefill-esim-usa",
                      supplier_sku: "1GB, 7 Days",
                      supplier_max_unit_cost: 3.5,
                      supplier_binding_version: 2,
                    },
                  },
                },
                {
                  id: "oi-xingxuan-untouched",
                  product_snapshot: {
                    title: "Claude Pro 月卡",
                    supplier_binding: {
                      supplier: "xingxuan",
                      supplier_product_id: "xx-claude-1m",
                      supplier_sku: "claude-pro",
                    },
                  },
                },
                {
                  id: "oi-other-bitrefill-gift-untouched",
                  product_snapshot: {
                    title: "Apple Gift Card US",
                    supplier_binding: {
                      supplier: "bitrefill",
                      supplier_product_id: "apple-usa",
                      supplier_sku: "10",
                    },
                  },
                },
              ],
              error: null,
            });
          }
          return resolve({ data: null, error: null });
        },
      };
      return chain;
    },
  };
  await liveFulfillment.freezeBitrefillOrderBinding(
    mergeService,
    { orderId: "ord-merge-1", productId: "prod-esim-us", skuId: "sku-esim-1gb" },
    { SUPPLIER_AUTO_PURCHASE_ENABLED: "true", BITREFILL_REAL_PURCHASE_ENABLED: "true", BITREFILL_API_KEY: "k" }
  );
  assert.equal(writtenUpdates.length, 1, "ONLY the matching pre-populated Bitrefill eSIM item should be merged");
  assert.equal(writtenUpdates[0].id, "oi-bitrefill-esim-prewritten");
  assert.equal(writtenUpdates[0].snapshot.supplier_binding.bitrefill_delivery_kind, "esim_new");
  assert.equal(writtenUpdates[0].snapshot.supplier_binding.supplier_binding_version, 2, "existing binding fields MUST be preserved");
  assert.equal(writtenUpdates[0].snapshot.supplier_binding.supplier_max_unit_cost, 3.5);

  // (2) P1: Per-entry TOON field inspection prevents optional-field bypass of sibling required phone/msisdn/iccid
  const mixedOptionalAndRequiredToon = [
    "id: mixed-bypass-test",
    "name: Mixed Bypass Test",
    "country_code: US",
    "currency: USD",
    "recipient_type: mixed",
    "in_stock: true",
    "recipient_fields[2]:",
    "  - name: promo_code",
    "    required: false",
    "  - name: phone_number",
    "    required: true",
    "packages[1]{package_value,package_currency,payment_price,payment_currency}:",
    '  "1GB, 7 Days",USD,2.9,USD',
  ].join("\n");
  const detailBypass = parseBitrefillMcpProductDetail("mixed-bypass-test", mixedOptionalAndRequiredToon);
  assert.equal(detailBypass.hasRequiredRecipientFields, true);
  assert.throws(
    () => liveFulfillment.assertBitrefillRecipientTypeAllowed(detailBypass, { deliveryKind: "esim_new" }),
    /BITREFILL_UNSUPPORTED_RECIPIENT_TYPE:mixed_requires_recipient_fields/
  );

  const unlabeledMsisdnToon = [
    "id: mixed-msisdn",
    "name: Mixed MSISDN",
    "country_code: US",
    "currency: USD",
    "recipient_type: mixed",
    "in_stock: true",
    "input_fields[1]:",
    "  - name: msisdn",
    "packages[1]{package_value,package_currency,payment_price,payment_currency}:",
    '  "1GB, 7 Days",USD,2.9,USD',
  ].join("\n");
  assert.equal(parseBitrefillMcpProductDetail("mixed-msisdn", unlabeledMsisdnToon).hasRequiredRecipientFields, true);

  const tableMixedRequiredToon = [
    "id: mixed-table",
    "name: Mixed Table",
    "country_code: US",
    "currency: USD",
    "recipient_type: mixed",
    "in_stock: true",
    "recipient_fields[2]{name,type,required}:",
    "  promo,string,false",
    "  iccid,string,true",
    "packages[1]{package_value,package_currency,payment_price,payment_currency}:",
    '  "1GB, 7 Days",USD,2.9,USD',
  ].join("\n");
  assert.equal(parseBitrefillMcpProductDetail("mixed-table", tableMixedRequiredToon).hasRequiredRecipientFields, true);

  const optionalOnlyRefillToon = [
    "id: bitrefill-esim-usa",
    "name: eSIM USA",
    "country_code: US",
    "currency: USD",
    "recipient_type: mixed",
    "in_stock: true",
    "refill_fields[1]:",
    "  - name: iccid",
    "    required: false",
    "packages[1]{package_value,package_currency,payment_price,payment_currency}:",
    '  "1GB, 7 Days",USD,2.9,USD',
  ].join("\n");
  const detailOptionalOnly = parseBitrefillMcpProductDetail("bitrefill-esim-usa", optionalOnlyRefillToon);
  assert.equal(detailOptionalOnly.hasRequiredRecipientFields, false);
  assert.doesNotThrow(() => liveFulfillment.assertBitrefillRecipientTypeAllowed(detailOptionalOnly, { deliveryKind: "esim_new" }));

  // (3) P1: Transient 502 on /v2/orders/:id when inline redemption is missing MUST rethrow (not lock esim_lpa_missing),
  //     and empty orders[] on all_delivered returns pending_delivery_detail (not esim_lpa_missing).
  let orderFetchCount = 0;
  const flakyClient = createBitrefillLiveClient({
    apiKey: "synthetic-key",
    fetchImpl: async (url) => {
      const s = String(url);
      if (s.includes("/invoices/inv-502-retry")) {
        return Response.json({
          data: {
            status: "all_delivered",
            payment: { price_usd: 2.9 },
            orders: [{ id: "child-502", status: "delivered" }],
          },
        });
      }
      if (s.includes("/orders/child-502")) {
        orderFetchCount += 1;
        if (orderFetchCount === 1) {
          return new Response("Bad Gateway", { status: 502 });
        }
        return Response.json({ data: REAL_ESIM_ORDER_SAMPLE });
      }
      if (s.includes("/invoices/inv-inline-iccid-502")) {
        return Response.json({
          data: {
            status: "all_delivered",
            payment: { price_usd: 2.9 },
            orders: [
              {
                id: "child-inline-ok",
                status: "delivered",
                redemption_info: {
                  code: "MATCHING-INLINE-99",
                  barcode_value: "LPA:1$rsp-0042.idemia.io$MATCHING-INLINE-99",
                },
              },
            ],
          },
        });
      }
      if (s.includes("/orders/child-inline-ok")) {
        return new Response("Bad Gateway", { status: 502 });
      }
      if (s.includes("/invoices/inv-empty-orders")) {
        return Response.json({
          data: { status: "all_delivered", payment: { price_usd: 2.9 }, orders: [] },
        });
      }
      throw new Error(`unexpected ${s}`);
    },
  });

  // First call hits 502 -> MUST reject with BITREFILL_REST_HTTP_502 so outer poll retries
  await assert.rejects(
    () => flakyClient.fetchDeliverables("inv-502-retry", { deliveryKind: "esim_new" }),
    /BITREFILL_REST_HTTP_502/
  );
  // Second poll succeeds cleanly!
  const retryOk = await flakyClient.fetchDeliverables("inv-502-retry", { deliveryKind: "esim_new" });
  assert.equal(retryOk.delivered, true);
  assert.match(retryOk.content ?? "", /^LPA:1\$rsp-0042\.idemia\.io\$MATCHING-ID-23CHARS-XYZ/);

  // Inline LPA present + optional ICCID enrich 502 -> gracefully falls back to inline LPA
  const inlineFallbackOk = await flakyClient.fetchDeliverables("inv-inline-iccid-502", { deliveryKind: "esim_new" });
  assert.equal(inlineFallbackOk.delivered, true);
  assert.match(inlineFallbackOk.content ?? "", /^LPA:1\$rsp-0042\.idemia\.io\$MATCHING-INLINE-99/);

  // Empty orders[] -> returns pending_delivery_detail, NEVER esim_lpa_missing
  const emptyRes = await flakyClient.fetchDeliverables("inv-empty-orders", { deliveryKind: "esim_new" });
  assert.equal(emptyRes.delivered, false);
  assert.equal(emptyRes.status, "pending_delivery_detail");

  // (4) P2: Glued bitrefill variants stripped, plain-text email sanitized identically to HTML,
  //     and physical SIM supporting eSIM transfer never misclassified as Travel Data eSIM in receipt.
  const { sanitizeCustomerDeliveryText } = loadTs("lib/orders/sanitize-customer-delivery.ts");
  const emailMod = loadTs("lib/email/order-delivery-email.ts", {
    "@/lib/email/provider": { sendEmail: async () => ({ status: "sent" }) },
    "@/lib/orders/order-query-service": {
      generateOrderQueryToken: () => "tok",
      hashOrderQueryToken: () => "hash",
    },
  });

  const gluedClean = sanitizeCustomerDeliveryText("via mybitrefill.io and bitrefill.com/x");
  assert.doesNotMatch(gluedClean ?? "", /bitrefill/i);

  const emailSanitized = emailMod.buildOrderDeliveryEmailContent({
    orderNo: "JL-ESIM-TEXT-SAN",
    totalAmount: 25,
    currency: "CNY",
    deliveredAtText: "2026-12-24 10:00:00 (北京时间)",
    items: [{ productName: "美国旅行流量 eSIM", quantity: 1, lineTotal: 25 }],
    deliveryPreviews: [
      {
        productName: "美国旅行流量 eSIM",
        maskedContent: "eSIM 激活凭证",
        fullContent: "LPA:1$rsp-0042.idemia.io$CODE123\n_href: https://mybitrefill.io/claim",
        deliveryNote: "Visit https://evil.example/help or mybitrefill.io",
        isEsim: true,
      },
    ],
    queryUrl: "https://www.jianlian.shop/account/orders?orderNo=JL-ESIM-TEXT-SAN&token=tok",
    queryToken: "tok",
    includeFullContent: true,
  });
  assert.doesNotMatch(emailSanitized.text, /bitrefill|_href|evil\.example/i);
  assert.doesNotMatch(emailSanitized.html, /bitrefill|_href|evil\.example/i);
  assert.match(emailSanitized.text, /LPA:1\$rsp-0042\.idemia\.io\$CODE123/);

  const physicalTransferReceipt = buildWhiteLabelReceipt({
    order_no: "JL-PHYS-ESIM-1",
    status: "completed",
    payment_status: "paid",
    payment_method: "alipay",
    total_amount: 68,
    currency: "CNY",
    created_at: "2026-12-24T01:00:00Z",
    paid_at: "2026-12-24T01:01:00Z",
    items: [{ product_name: "英国 Giffgaff 原生实体卡（支持转 eSIM）", quantity: 1, unit_price: 68, line_total: 68 }],
  });
  assert.match(physicalTransferReceipt.lineItems[0].itemName, /International SIM \/ Top-Up Service/);
  assert.doesNotMatch(physicalTransferReceipt.lineItems[0].itemName, /Travel Data eSIM/);
});
