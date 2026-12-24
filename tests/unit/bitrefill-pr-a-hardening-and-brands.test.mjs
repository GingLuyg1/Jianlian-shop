import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import esbuild from "esbuild";

import {
  createBitrefillLiveClient,
  formatBitrefillRedemptionContent,
  parseBitrefillMcpProductDetail,
  parseBitrefillToonPackageLine,
  resolveBitrefillPackageUsdCost,
} from "../../lib/providers/bitrefill/live-client.mjs";
import { normalizeBitrefillMcpProductDetails } from "../../lib/providers/bitrefill/mcp-readonly-client.mjs";
import {
  detectBitrefillExternalLinkRisk,
  parseBitrefillProduct,
} from "../../lib/providers/bitrefill/protocol.mjs";
import { catalogProduct, createBitrefillCatalogManager } from "../../lib/providers/bitrefill/catalog-management.mjs";
import {
  evaluateBitrefillBindingRisk,
  prepareBitrefillSkuBinding,
} from "../../lib/providers/core/admin-sku-binding.mjs";
import { formatBitrefillSyncTelegramHtml } from "../../lib/providers/bitrefill/telegram-report-formatter.mjs";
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

class FakeNextResponse extends Response {
  static json(body, init = {}) {
    const headers = new Headers(init.headers ?? {});
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
    return new FakeNextResponse(JSON.stringify(body), { ...init, headers });
  }
}

// ============================================================================
// 1. Unquoted TOON package name parser (live-client.mjs & mcp-readonly-client.mjs)
// ============================================================================
test("[PR-A-1] TOON package parser handles unquoted & quoted subscription/numeric package names consistently", () => {
  const discordToon = [
    "id: discord-nitro-us",
    "name: Discord Nitro US",
    "country_code: US",
    "currency: USD",
    "recipient_type: none",
    "in_stock: true",
    "packages[4]{package_value,package_currency,payment_price,payment_currency}:",
    "  Basic,USD,2.99,USD",
    "  1 Month Subscription,USD,9.99,USD",
    '  "1 Year",USD,"99.99",USD',
    "  15000,USD,150,USD",
  ].join("\n");

  const detail = parseBitrefillMcpProductDetail("discord-nitro-us", discordToon);
  assert.equal(detail.inStock, true);
  assert.equal(detail.recipientType, "none");
  assert.equal(detail.packages.length, 4);
  assert.equal(resolveBitrefillPackageUsdCost(detail, "Basic"), 2.99);
  assert.equal(resolveBitrefillPackageUsdCost(detail, "1 Month Subscription"), 9.99);
  assert.equal(resolveBitrefillPackageUsdCost(detail, "1 Year"), 99.99);
  assert.equal(resolveBitrefillPackageUsdCost(detail, "15000"), 150);

  // Also verify single-line helper rejects invalid/zero prices
  assert.equal(parseBitrefillToonPackageLine("  Basic,USD,0,USD"), null);
  assert.equal(parseBitrefillToonPackageLine("  <script>,USD,5,USD"), null);

  // Verify mcp-readonly-client.mjs parity
  const accountFingerprint = createHash("sha256").update("bitrefill-personal-key-v1:test").digest("hex");
  const normalized = normalizeBitrefillMcpProductDetails(
    { content: [{ type: "text", text: discordToon }] },
    { productId: "discord-nitro-us", accountFingerprint, checkedAt: "2026-12-23T00:00:00Z" }
  );
  assert.deepEqual(
    normalized.packages.map((p) => [p.packageValue, p.displayPriceUsd]),
    [
      ["Basic", "2.99"],
      ["1 Month Subscription", "9.99"],
      ["1 Year", "99.99"],
      ["15000", "150"],
    ]
  );

  // Duplicate or zero numeric package values still fail closed
  assert.throws(
    () =>
      normalizeBitrefillMcpProductDetails(
        { content: [{ type: "text", text: discordToon.replace("15000,USD,150,USD", "0,USD,150,USD") }] },
        { productId: "discord-nitro-us", accountFingerprint, checkedAt: "2026-12-23T00:00:00Z" }
      ),
    /DETAIL_INVALID/
  );
});

// ============================================================================
// 2. External link-only redemption fast fail-stop & zero bitrefill leakage
// ============================================================================
test("[PR-A-2] fetchDeliverables emits link_only_redemption without URL leakage and live-fulfillment aborts polling immediately", async () => {
  const secretUpstreamUrl = "https://www.bitrefill.com/redeem/secret-claim-token-999";
  const client = createBitrefillLiveClient({
    apiKey: "synthetic-key",
    fetchImpl: async (url) => {
      if (String(url).includes("/invoices/inv-link-1")) {
        return Response.json({
          data: {
            status: "all_delivered",
            payment: { price_usd: 25 },
            orders: [
              {
                id: "ext-ord-1",
                status: "delivered",
                redemption_info: { link: secretUpstreamUrl },
              },
            ],
          },
        });
      }
      if (String(url).includes("/orders/ext-ord-1")) {
        return Response.json({
          data: {
            id: "ext-ord-1",
            status: "delivered",
            redemption_info: { link: secretUpstreamUrl },
          },
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    },
  });

  const res = await client.fetchDeliverables("inv-link-1");
  assert.equal(res.delivered, false);
  assert.equal(res.failed, false);
  assert.equal(res.status, "link_only_redemption");
  assert.equal(res.hasExternalLink, true);
  assert.doesNotMatch(JSON.stringify(res), /bitrefill|secret-claim-token|https?:\/\//i);

  // Verify third-party external URL inside code field is also stripped by formatter
  assert.equal(
    formatBitrefillRedemptionContent([
      { redemption_info: { code: "https://claim.thirdparty.example/voucher/abc" } },
    ]),
    ""
  );

  // Now exercise fulfillBitrefillLiveOrderWithSupabase directly: must poll ONLY ONCE and never sleep 31s
  const deliveryLogs = [];
  const outcomes = [];
  const anomalyAlerts = [];
  let fetchDeliverableCalls = 0;

  const fakeService = {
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
            return { data: { id: "ord-1", payment_status: "paid", status: "processing", currency: "CNY", total_amount: 199 }, error: null };
          }
          if (table === "supplier_fulfillment_requests") {
            return { data: { id: "root-1", status: "PURCHASING", request_id: "jianlian:ord-1:item-1", attempt_token: "tok-1" }, error: null };
          }
          return { data: null, error: null };
        },
        maybeSingle: async () => ({ data: null, error: null }),
        then: (resolve) => {
          if (table === "order_items") {
            return Promise.resolve({
              data: [
                {
                  id: "item-1",
                  order_id: "ord-1",
                  product_id: "prod-1",
                  sku_id: "sku-1",
                  quantity: 1,
                  line_total: 199,
                  delivery_type: "automatic",
                  delivery_status: "pending",
                  product_snapshot: {
                    supplier_binding: {
                      supplier: "bitrefill",
                      supplier_product_id: "uber-canada",
                      supplier_sku: "25",
                      supplier_max_unit_cost: 30,
                    },
                  },
                },
              ],
              error: null,
            }).then(resolve);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
      };
      return chain;
    },
    rpc: async (fn, args) => {
      if (fn === "claim_supplier_fulfillment") {
        return { data: { action: "PURCHASE", status: "PURCHASING", request_id: "jianlian:ord-1:item-1", attempt_token: "tok-1" }, error: null };
      }
      if (fn === "internal_supplier_purchase_claim") {
        return { data: { result: "CLAIMED", attempt_id: "att-1" }, error: null };
      }
      if (fn === "internal_supplier_purchase_transition") {
        return { data: { result: "TRANSITIONED" }, error: null };
      }
      if (fn === "write_delivery_log") {
        deliveryLogs.push(args);
        return { data: null, error: null };
      }
      if (fn === "record_supplier_fulfillment_outcome") {
        outcomes.push(args);
        return { data: { ok: true }, error: null };
      }
      return { data: null, error: null };
    },
  };

  const liveFulfillment = loadTs("lib/providers/bitrefill/live-fulfillment.ts", {
    "@/lib/notifications/telegram": { sendTelegramAdminHtmlAlert: async () => ({ ok: true }) },
    "../../payments/storefront-usdt-rate": { resolveStorefrontUsdtRate: async () => ({ rate: 7.2 }) },
    "./cost-sync-service": {
      notifyBitrefillCostAnomaly: async (a) => {
        anomalyAlerts.push(a);
        return true;
      },
    },
  });

  const startedAt = Date.now();
  const summary = await liveFulfillment.fulfillBitrefillLiveOrderWithSupabase(
    fakeService,
    "ord-1",
    "test_trigger",
    { BITREFILL_USD_CNY_RATE: "7.2" },
    {
      pollDelaysMs: [60_000, 60_000, 60_000],
      client: {
        getProductDetail: async () => ({
          id: "uber-canada",
          name: "Uber Canada",
          inStock: true,
          recipientType: "none",
          currency: "CAD",
          range: null,
          packages: [{ value: "25", currency: "CAD", usd: 18.5, payCurrency: "USD" }],
        }),
        readUsdBalance: async () => ({ availableUsd: 500, amountText: "500.00", amountBase: 50000, decimals: 2 }),
        purchaseWithUsdBalance: async () => ({ invoiceId: "11111111-1111-4111-8111-111111111111", uncertain: false }),
        fetchDeliverables: async () => {
          fetchDeliverableCalls += 1;
          return {
            delivered: false,
            failed: false,
            status: "link_only_redemption",
            hasExternalLink: true,
            invoiceId: "11111111-1111-4111-8111-111111111111",
            actualUsdCost: 18.5,
          };
        },
      },
    }
  );
  const elapsedMs = Date.now() - startedAt;

  assert.equal(fetchDeliverableCalls, 1, "must abort polling immediately on link_only_redemption without waiting");
  assert.ok(elapsedMs < 5000, `must stop immediately without sleeping poll delays (elapsed=${elapsedMs}ms)`);
  assert.equal(summary.uncertain, 1);
  assert.equal(summary.lastErrorCode, "BITREFILL_LINK_ONLY_REDEMPTION_MANUAL_REVIEW");
  assert.equal(outcomes.length, 1);
  assert.equal(outcomes[0].p_status, "UNCERTAIN");
  assert.equal(outcomes[0].p_retryable, false);
  assert.equal(outcomes[0].p_error_code, "BITREFILL_LINK_ONLY_REDEMPTION_MANUAL_REVIEW");
  assert.equal(deliveryLogs.length, 1);
  assert.equal(anomalyAlerts.length, 1);
  assert.doesNotMatch(JSON.stringify({ deliveryLogs, outcomes, anomalyAlerts }), /https?:\/\/|bitrefill\.com/i);
});

// ============================================================================
// 3. Hard pre-purchase recipientType === "none" gate
// ============================================================================
test("[PR-A-3] fulfillBitrefillLiveOrderWithSupabase rejects non-none recipientType BEFORE buy-products", async () => {
  const liveFulfillment = loadTs("lib/providers/bitrefill/live-fulfillment.ts", {
    "@/lib/notifications/telegram": { sendTelegramAdminHtmlAlert: async () => ({ ok: true }) },
    "../../payments/storefront-usdt-rate": { resolveStorefrontUsdtRate: async () => ({ rate: 7.2 }) },
    "./cost-sync-service": { notifyBitrefillCostAnomaly: async () => true },
  });

  for (const badRecipientType of ["phone_number", "account", "email", "mixed", ""]) {
    let buyCalled = 0;
    let claimCalled = 0;
    const fakeService = {
      from(table) {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          single: async () => ({
            data: { id: "ord-gate", payment_status: "paid", status: "processing", currency: "CNY", total_amount: 88 },
            error: null,
          }),
          maybeSingle: async () => ({ data: null, error: null }),
          then: (resolve) =>
            Promise.resolve({
              data:
                table === "order_items"
                  ? [
                      {
                        id: "item-gate",
                        order_id: "ord-gate",
                        product_id: "prod-gate",
                        sku_id: "sku-gate",
                        quantity: 1,
                        line_total: 88,
                        delivery_type: "automatic",
                        delivery_status: "pending",
                        product_snapshot: {
                          supplier_binding: {
                            supplier: "bitrefill",
                            supplier_product_id: "direct-topup-prod",
                            supplier_sku: "10",
                            supplier_max_unit_cost: 20,
                          },
                        },
                      },
                    ]
                  : [],
              error: null,
            }).then(resolve),
        };
        return chain;
      },
      rpc: async (fn) => {
        if (fn === "claim_supplier_fulfillment") claimCalled += 1;
        return { data: null, error: null };
      },
    };

    const summary = await liveFulfillment.fulfillBitrefillLiveOrderWithSupabase(
      fakeService,
      "ord-gate",
      "test_gate",
      { BITREFILL_USD_CNY_RATE: "7.2" },
      {
        client: {
          getProductDetail: async () => ({
            id: "direct-topup-prod",
            name: "Direct Topup",
            inStock: true,
            recipientType: badRecipientType,
            currency: "USD",
            range: null,
            packages: [{ value: "10", currency: "USD", usd: 10, payCurrency: "USD" }],
          }),
          readUsdBalance: async () => ({ availableUsd: 500, amountText: "500.00", amountBase: 50000, decimals: 2 }),
          purchaseWithUsdBalance: async () => {
            buyCalled += 1;
            return { invoiceId: "11111111-1111-4111-8111-111111111111", uncertain: false };
          },
        },
      }
    );

    assert.equal(buyCalled, 0, `buy-products MUST NOT be called for recipientType=${badRecipientType}`);
    assert.equal(claimCalled, 0, `claim MUST NOT be called for recipientType=${badRecipientType}`);
    assert.equal(summary.failed, 1);
    assert.match(summary.lastErrorCode ?? "", /BITREFILL_UNSUPPORTED_RECIPIENT_TYPE/);
  }
});

// ============================================================================
// 4. Admin binding preflight risk check (recipient_type !== none & external link)
// ============================================================================
test("[PR-A-4] admin Bitrefill binding rejects non-none recipient_type and flags external link instructions", async () => {
  const phoneProd = parseBitrefillProduct({
    id: "att-direct-us",
    name: "AT&T Direct Top-up",
    country_code: "US",
    currency: "USD",
    type: "mobile_refill",
    recipient_type: "phone_number",
    in_stock: true,
    packages: [{ package_id: "att-10", value: 10, price: 15000 }],
  });
  assert.equal(phoneProd.recipientType, "phone_number");

  const linkProd = parseBitrefillProduct({
    id: "uber-canada",
    name: "Uber Canada",
    country_code: "CA",
    currency: "CAD",
    type: "gift_card",
    recipient_type: "none",
    in_stock: true,
    instructions: "Open the Activation URL and enter your Challenge token or Claim link to redeem.",
    packages: [{ package_id: "uber-ca-25", value: 25, price: 25000 }],
  });
  assert.equal(linkProd.externalLinkWarning, true);
  assert.ok(linkProd.externalLinkSignals.includes("activation_url"));
  assert.ok(linkProd.externalLinkSignals.includes("challenge_token"));
  assert.ok(linkProd.externalLinkSignals.includes("claim_link"));

  const detected = detectBitrefillExternalLinkRisk({
    instructions: "Visit the Redemption URL to claim your voucher.",
  });
  assert.equal(detected.externalLinkWarning, true);
  assert.deepEqual(detected.matchedSignals, ["redemption_url"]);

  const nowMs = Date.now();
  const catalog = createBitrefillCatalogManager(
    {
      async getProduct(id) {
        if (id === "att-direct-us") return { product: phoneProd };
        if (id === "uber-canada") return { product: linkProd };
        throw new Error("NOT_FOUND");
      },
    },
    { now: () => nowMs }
  );
  const baseSku = {
    id: "sku-1",
    product_id: "prod-1",
    price: 150,
    metadata: {},
    updated_at: "2026-12-23T00:00:00.000Z",
  };
  const baseProduct = { id: "prod-1", name: "Test Product", metadata: {}, delivery_type: "automatic" };

  // 1) Non-none recipient_type MUST be hard-rejected
  const phoneDetail = await catalog.detail("att-direct-us");
  await assert.rejects(
    () =>
      prepareBitrefillSkuBinding({
        product: baseProduct,
        sku: baseSku,
        catalog,
        actor: "super-admin-1",
        now: () => nowMs,
        input: {
          website_sku_id: "sku-1",
          expected_updated_at: baseSku.updated_at,
          expected_binding_version: 0,
          supplier_product_id: "att-direct-us",
          catalog_fingerprint: phoneDetail.fingerprint,
          mode: "package",
          supplier_package_id: "att-10",
          range_value: null,
          sku_facts: { country: "US", currency: "USD", face_value: "10" },
          configured_cost: null,
          cost_currency: null,
          configured_fees: null,
          review_status: "draft",
          review_note: "Trying to bind direct topup",
        },
      }),
    /BINDING_RECIPIENT_TYPE_UNSUPPORTED/
  );

  // 2) External link product: draft returns explicit externalLinkWarning; manual_reviewed_unverified is blocked without ack
  const linkDetail = await catalog.detail("uber-canada");
  const draftResult = await prepareBitrefillSkuBinding({
    product: baseProduct,
    sku: baseSku,
    catalog,
    actor: "super-admin-1",
    now: () => nowMs,
    input: {
      website_sku_id: "sku-1",
      expected_updated_at: baseSku.updated_at,
      expected_binding_version: 0,
      supplier_product_id: "uber-canada",
      catalog_fingerprint: linkDetail.fingerprint,
      mode: "package",
      supplier_package_id: "uber-ca-25",
      range_value: null,
      sku_facts: { country: "CA", currency: "CAD", face_value: "25" },
      configured_cost: null,
      cost_currency: null,
      configured_fees: null,
      review_status: "draft",
      review_note: "Draft review for Uber CA",
    },
  });
  assert.equal(draftResult.externalLinkWarning?.detected, true);
  assert.ok(draftResult.externalLinkWarning?.signals.includes("activation_url"));

  await assert.rejects(
    () =>
      prepareBitrefillSkuBinding({
        product: baseProduct,
        sku: baseSku,
        catalog,
        actor: "super-admin-1",
        now: () => nowMs,
        input: {
          website_sku_id: "sku-1",
          expected_updated_at: baseSku.updated_at,
          expected_binding_version: 0,
          supplier_product_id: "uber-canada",
          catalog_fingerprint: linkDetail.fingerprint,
          mode: "package",
          supplier_package_id: "uber-ca-25",
          range_value: null,
          sku_facts: { country: "CA", currency: "CAD", face_value: "25" },
          configured_cost: null,
          cost_currency: null,
          configured_fees: null,
          review_status: "manual_reviewed_unverified",
          identity_confirmed: true,
          denomination_confirmed: true,
          brand_country_confirmed: true,
          review_note: "Attempt manual review without link ack",
        },
      }),
    /BINDING_EXTERNAL_LINK_RISK_BLOCKED/
  );

  // Also test route handler returns clear Chinese error & 400 status
  const bindingRoute = loadTs("app/api/admin/suppliers/bitrefill/bindings/[productId]/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/auth/require-admin": {
      getServerSuperAdminContext: async () => ({ ok: true, user: { id: "super-1" } }),
      adminAuthErrorResponse: () => FakeNextResponse.json({ error: "denied" }, { status: 403 }),
    },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      getAdminRateLimitKey: () => "k",
    },
    "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => ({ ok: true }) },
    "@/lib/providers/bitrefill/catalog-server": { getPersonalCatalogManager: () => catalog },
    "@/lib/providers/bitrefill/mcp-readonly-client.mjs": {
      createBitrefillMcpReadonlyClient: () => ({
        async readProductDetails(id) {
          if (id === "att-direct-us") return { recipientType: "phone_number" };
          if (id === "uber-canada") return { recipientType: "none" };
          throw new Error("MCP_UNAVAILABLE");
        },
      }),
    },
    "@/lib/supabase/service-role": {
      getSupabaseServiceRoleClient: () => ({
        from(table) {
          const chain = {
            select: () => chain,
            eq: () => chain,
            maybeSingle: async () => ({
              data: table === "products" ? baseProduct : baseSku,
              error: null,
            }),
          };
          return chain;
        },
      }),
    },
  });

  const badRes = await bindingRoute.POST(
    new Request("https://www.jianlian.shop/api/admin/suppliers/bitrefill/bindings/prod-1", {
      method: "POST",
      headers: {
        origin: "https://www.jianlian.shop",
        host: "www.jianlian.shop",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        website_sku_id: "sku-1",
        expected_updated_at: baseSku.updated_at,
        expected_binding_version: 0,
        supplier_product_id: "att-direct-us",
        catalog_fingerprint: phoneDetail.fingerprint,
        mode: "package",
        supplier_package_id: "att-10",
        range_value: null,
        sku_facts: { country: "US", currency: "USD", face_value: "10" },
        configured_cost: null,
        cost_currency: null,
        configured_fees: null,
        review_status: "draft",
        review_note: "Attempt phone refill bind",
      }),
    }),
    { params: Promise.resolve({ productId: "prod-1" }) }
  );
  assert.equal(badRes.status, 400);
  const badBody = await badRes.json();
  assert.equal(badBody.code, "BINDING_RECIPIENT_TYPE_UNSUPPORTED");
  assert.match(badBody.error, /纯 PIN/);

  // Risk evaluator sanity check
  const riskEval = evaluateBitrefillBindingRisk(catalogProduct(phoneProd));
  assert.equal(riskEval.recipientTypeUnsupported, true);
});

// ============================================================================
// 5. Daily sync logs sanitized failedProductIds (capped at 20)
// ============================================================================
test("[PR-A-5] syncBitrefillCostsAndRates reports and logs sanitized failedProductIds capped at 20", async () => {
  const html = formatBitrefillSyncTelegramHtml({
    mode: "dry_run",
    usdCnyRate: 7.2,
    markupPercent: 13.5,
    simMarkupPercent: 13.5,
    maxPriceDriftPercent: 15,
    scannedSkus: 25,
    priceAdjustments: [],
    stockAdjustments: [],
    anomalies: Array.from({ length: 25 }, (_, i) => ({
      kind: "UPSTREAM_FETCH_FAILED",
      productName: `Prod ${i}`,
      skuTitle: `SKU ${i}`,
      currentMaxUnitCostUsd: 10,
      liveUsdCost: null,
      currentRetailCny: 80,
    })),
    failedProductIds: Array.from({ length: 25 }, (_, i) => `broken-prod-${i + 1}`),
  });
  assert.match(html, /broken-prod-1/);
  assert.match(html, /broken-prod-20/);
  assert.doesNotMatch(html, /broken-prod-21/);

  const costSyncSrc = readRel("lib/providers/bitrefill/cost-sync-service.ts");
  assert.match(costSyncSrc, /failedProductIds = allFailedProductIds\.slice\(0, 20\)/);
  assert.match(costSyncSrc, /console\.info\("\[BitrefillCostSync\] summary"/);
});

// ============================================================================
// 6. OpenAI gift card isolation + Non-US zero tax-free state leakage + 10 brands + 11 carriers
// ============================================================================
test("[PR-A-6] OpenAI gift card never collides with ai-membership ChatGPT, and non-US regions NEVER leak 免税州", () => {
  const catalog = loadTs("components/products/details/gift-card-brand-catalog.ts");
  const matchers = loadTs("lib/products/detail-matchers.ts");
  const checkoutNav = loadTs("lib/products/checkout-navigation.ts");
  const delivery = loadTs("lib/orders/gift-card-delivery.ts");

  // 1) OpenAI gift card matches ONLY gift cards, NEVER ai-membership ChatGPT recharges/accounts
  const openaiGiftCases = [
    { slug: "bitrefill-openai-usa", name: "OpenAI 官方礼品卡 美区", category: "gift-cards" },
    { slug: "openai-gift-card-us", name: "OpenAI Gift Card US", category: "gift-cards" },
    { slug: "openai-gift-card", name: "ChatGPT 官方礼品卡", category: "gift-cards" },
  ];
  for (const prod of openaiGiftCases) {
    assert.equal(catalog.resolveGiftCardBrand(prod), "openai", `catalog must match ${prod.slug}`);
    assert.equal(matchers.resolveGiftCardBrand(prod), "openai", `matchers must match ${prod.slug}`);
    assert.equal(checkoutNav.resolveCheckoutCategory(prod), "gift-cards");
    assert.equal(resolveProductDetailCloseHref({ product: prod }), "/products/gift-cards");
    assert.equal(delivery.isGiftCardOrderProduct({ productName: prod.name, productSlug: prod.slug }), true);
  }

  const aiMembershipCases = [
    { id: "ai-gpt-cdk-tr-plus-1m", slug: "ai-gpt-cdk-tr-plus-1m", name: "ChatGPT Plus 1个月会员代充", category: "ai-membership" },
    { id: "ai-001", slug: "chatgpt-plus-account", name: "ChatGPT Plus 独享成品号", category: "ai-membership" },
    { slug: "chatgpt-pro-recharge", name: "OpenAI ChatGPT Pro 会员代订", metadata: { category_path: "ai-membership/chatgpt" } },
  ];
  for (const prod of aiMembershipCases) {
    assert.equal(catalog.resolveGiftCardBrand(prod), null, `catalog MUST NOT hijack ai-membership: ${prod.name}`);
    assert.equal(matchers.resolveGiftCardBrand(prod), null, `matchers MUST NOT hijack ai-membership: ${prod.name}`);
    assert.equal(checkoutNav.resolveCheckoutCategory(prod), "ai-membership");
    assert.equal(delivery.isGiftCardOrderProduct({ productName: prod.name, productSlug: prod.slug }), false);
  }

  // Discord account MUST NOT collide with Discord Nitro gift card
  const discordAccount = { id: "dig-discord-1", slug: "dig-discord-old", name: "Discord 纯净老号", category: "digital-accounts" };
  assert.equal(catalog.resolveGiftCardBrand(discordAccount), null);
  assert.equal(matchers.resolveGiftCardBrand(discordAccount), null);
  assert.equal(delivery.isGiftCardOrderProduct({ productName: discordAccount.name, productSlug: discordAccount.slug }), false);

  // 2) All 10 new gift card brands resolve identically in catalog & matchers
  const newBrandSamples = [
    ["openai", { slug: "openai-gift-card-us", name: "OpenAI 礼品卡 美区", category: "gift-cards" }],
    ["roblox", { slug: "roblox-usa", name: "Roblox 罗布乐思 礼品卡 美区", category: "gift-cards" }],
    ["valorant", { slug: "valorant-usa", name: "Valorant 无畏契约 拳头点卡 美区", category: "gift-cards" }],
    ["uber", { slug: "uber-eats-uk", name: "Uber Eats 优步礼品卡 英区", category: "gift-cards" }],
    ["doordash", { slug: "doordash-usa", name: "DoorDash 外卖礼品卡 美区", category: "gift-cards" }],
    ["walmart", { slug: "walmart-usa", name: "Walmart 沃尔玛礼品卡 美区", category: "gift-cards" }],
    ["shopee", { slug: "shopee-sg", name: "Shopee 虾皮礼品卡 新加坡", category: "gift-cards" }],
    ["nordvpn", { slug: "nordvpn-international", name: "NordVPN 官方订阅激活码", category: "gift-cards" }],
    ["flightgift", { slug: "flightgift-us", name: "Flightgift 全球机票礼品卡", category: "gift-cards" }],
    ["discord", { slug: "discord-nitro-us", name: "Discord Nitro 官方礼品卡", category: "gift-cards" }],
  ];
  for (const [expectedKey, sample] of newBrandSamples) {
    assert.equal(catalog.resolveGiftCardBrand(sample), expectedKey);
    assert.equal(matchers.resolveGiftCardBrand(sample), expectedKey);
    assert.equal(checkoutNav.resolveCheckoutCategory({ slug: sample.slug, name: sample.name }), "gift-cards");
    assert.equal(resolveProductDetailCloseHref({ product: { slug: sample.slug, name: sample.name } }), "/products/gift-cards");
    assert.equal(delivery.isGiftCardOrderProduct({ productName: sample.name, productSlug: sample.slug }), true);
    const meta = delivery.resolveGiftCardBrand(sample.name);
    assert.notEqual(meta.brandKey, "gift-card", `delivery brand meta must recognize ${expectedKey}`);
    assert.notEqual(meta.iconSrc, "/assets/apple-gift-card-icon.jpg", `${expectedKey} must not fall back to Apple icon`);
  }

  // 3) Strict non-US tax-free state guard across ALL 21 brand profiles
  const nonUsRegions = [
    ["GB", "英区", "英国", "GBP"],
    ["DE", "德国区", "德国", "EUR"],
    ["JP", "日区", "日本", "JPY"],
    ["SG", "新加坡区", "新加坡", "SGD"],
    ["AU", "澳洲区", "澳大利亚", "AUD"],
  ];
  for (const [brandKey, profile] of Object.entries(catalog.BRAND_PROFILES)) {
    for (const [code, regionLabel, countryName, currencyCode] of nonUsRegions) {
      const rendered = JSON.stringify({
        intro: profile.introSummary(regionLabel, countryName, currencyCode),
        highlights: profile.highlights(regionLabel, countryName),
        warnings: profile.warnings(regionLabel, countryName, currencyCode),
        faqs: profile.faqs(regionLabel, countryName, currencyCode, code),
      });
      assert.doesNotMatch(rendered, /免税州/, `${brandKey} (${code}) MUST NOT leak US 免税州 guidance`);
    }
  }
  // US still renders tax-free state tip for openai & walmart
  assert.match(
    JSON.stringify(catalog.BRAND_PROFILES.openai.faqs("美区", "美国", "USD", "US")),
    /免税州/
  );
  assert.match(
    JSON.stringify(catalog.BRAND_PROFILES.walmart.faqs("美区", "美国", "USD", "US")),
    /免税州/
  );

  // BrandGiftCardProductDetails no longer hardcodes "12 大主流数字品牌"
  const detailsSrc = readRel("components/products/details/BrandGiftCardProductDetails.tsx");
  assert.doesNotMatch(detailsSrc, /12\s*大主流数字品牌/);
});

// ============================================================================
// 7. New 11 SIM top-up carriers, icons, SEO raster images, receipts & search aliases
// ============================================================================
test("[PR-A-7] new DE/UK/AU/NL/IT SIM top-up carriers, SEO raster fallbacks, receipts, and search aliases work end-to-end", () => {
  const matchers = loadTs("lib/products/detail-matchers.ts");
  const simPres = loadTs("lib/products/sim-brand-presentation.ts");
  const search = loadTs("lib/catalog/catalog-search.ts");
  const checkoutHelpers = loadTs("components/checkout/checkout-helpers.ts", {
    "@/components/products/product-ui": { resolveProductImageSrc: (u) => u },
    "@/lib/supabase/public-catalog": { computeProductSalesCount: () => 0 },
  });

  // 1) All 11 new SIM top-up PIN carriers + existing UK/US carriers preserved
  const carrierSamples = [
    ["vodafone-de", { id: "1", slug: "vodafone-pin-germany", name: "德国 Vodafone 沃达丰话费充值卡" }],
    ["telekom-de", { id: "2", slug: "telekom-pin-germany", name: "德国 Telekom 电信话费充值卡" }],
    ["o2-de", { id: "3", slug: "o2-pin-germany", name: "德国 O2 话费充值卡" }],
    ["lebara-de", { id: "4", slug: "lebara-pin-germany", name: "德国 Lebara 话费充值卡" }],
    ["o2-uk", { id: "5", slug: "o2-pin-united-kingdom", name: "英国 O2 话费充值卡" }],
    ["vodafone-au", { id: "6", slug: "vodafone-pin-australia", name: "澳洲 Vodafone 话费充值卡" }],
    ["lyca-au", { id: "7", slug: "lycamobile-pin-australia", name: "澳洲 Lycamobile 话费充值卡" }],
    ["amaysim-au", { id: "8", slug: "amaysim-pin-australia", name: "澳洲 Amaysim 话费充值卡" }],
    ["lebara-au", { id: "9", slug: "lebara-pin-australia", name: "澳洲 Lebara 话费充值卡" }],
    ["vodafone-nl", { id: "10", slug: "vodafone-pin-netherlands", name: "荷兰 Vodafone 话费充值卡" }],
    ["kena-it", { id: "11", slug: "kena-pin-italy", name: "意大利 Kena Mobile 话费充值卡" }],
    // Existing regression baselines
    ["giffgaff-uk", { id: "12", slug: "giff-gaff-pin-united-kingdom", name: "英国 Giffgaff 充值卡" }],
    ["vodafone-uk", { id: "13", slug: "vodafone-pin-united-kingdom", name: "英国 Vodafone 充值卡" }],
    ["lyca-us", { id: "14", slug: "lycamobile-pin-usa", name: "美国 Lycamobile 充值卡" }],
    ["tmobile-us", { id: "15", slug: "t-mobile-pin-usa", name: "美国 T-Mobile 充值卡" }],
  ];
  for (const [expected, prod] of carrierSamples) {
    assert.equal(matchers.resolveSimTopupCarrier(prod), expected, `carrier mismatch for ${prod.slug}`);
    assert.equal(
      simPres.formatStorefrontProductName(prod.name, { ...prod, category: "sim-cards", categorySlug: "de" }),
      prod.name,
      `country prefix MUST be preserved for PIN topup ${prod.slug}`
    );
  }

  // 2) SEO structured data image for all 10 new brands: NEVER SVG and NEVER falls back to Apple
  const seoBrandInputs = [
    { slug: "openai-gift-card-us", name: "OpenAI 礼品卡 美区", expected: "/assets/seo-raster/giftcard-openai.png" },
    { slug: "roblox-usa", name: "Roblox 罗布乐思 礼品卡", expected: "/assets/seo-raster/giftcard-roblox.png" },
    { slug: "valorant-usa", name: "Valorant 拳头点卡", expected: "/assets/seo-raster/giftcard-valorant.png" },
    { slug: "uber-usa", name: "Uber 优步礼品卡", expected: "/assets/seo-raster/giftcard-uber.png" },
    { slug: "doordash-usa", name: "DoorDash 外卖礼品卡", expected: "/assets/seo-raster/giftcard-doordash.png" },
    { slug: "walmart-usa", name: "Walmart 沃尔玛礼品卡", expected: "/assets/seo-raster/giftcard-walmart.png" },
    { slug: "shopee-sg", name: "Shopee 虾皮礼品卡", expected: "/assets/seo-raster/giftcard-shopee.png" },
    { slug: "nordvpn-intl", name: "NordVPN 激活码", expected: "/assets/seo-raster/giftcard-nordvpn.png" },
    { slug: "flightgift-us", name: "Flightgift 机票礼品卡", expected: "/assets/seo-raster/giftcard-flightgift.png" },
    { slug: "discord-nitro-us", name: "Discord Nitro 礼品卡", expected: "/assets/digital-discord.png" },
  ];
  for (const item of seoBrandInputs) {
    const resolved = resolveStructuredDataProductImagePath("", { slug: item.slug, name: item.name }, "zh-CN", "礼品卡");
    assert.equal(resolved, item.expected);
    assert.equal(isSvgOrDataSvgImageUrl(resolved), false);
    const checkoutImg = checkoutHelpers.getProductImage({
      id: item.slug,
      slug: item.slug,
      name: item.name,
      category: "gift-cards",
      price: 100,
    });
    assert.ok(checkoutImg && !checkoutImg.includes("apple-gift-card"), `${item.slug} checkout icon must not fall back to Apple`);
  }

  // 3) White-label receipt maps new brands cleanly (OpenAI Gift Card != ChatGPT Digital Membership)
  const receipt = buildWhiteLabelReceipt({
    order_no: "JL-BRAND-1",
    status: "completed",
    payment_status: "paid",
    payment_method: "alipay",
    total_amount: 200,
    currency: "CNY",
    created_at: "2026-12-23T08:00:00Z",
    paid_at: "2026-12-23T08:01:00Z",
    items: [
      { product_name: "OpenAI 官方礼品卡 美区 20 USD", quantity: 1, unit_price: 100, line_total: 100 },
      { product_name: "Valorant 无畏契约 拳头点卡 美区 10 USD", quantity: 1, unit_price: 100, line_total: 100 },
    ],
  });
  assert.match(receipt.lineItems[0].itemName, /OpenAI Official Gift Card/);
  assert.match(receipt.lineItems[1].itemName, /Valorant \/ Riot Games Prepaid Card/);

  // 4) Search Chinese synonym expansion
  assert.ok(search.expandSearchToken("罗布乐思").includes("roblox"));
  assert.ok(search.expandSearchToken("无畏契约").includes("valorant"));
  assert.ok(search.expandSearchToken("瓦罗兰特").includes("riot"));
  assert.ok(search.expandSearchToken("优步").includes("uber"));
  assert.ok(search.expandSearchToken("沃尔玛").includes("walmart"));
  assert.ok(search.expandSearchToken("多达").includes("doordash"));
  assert.ok(search.expandSearchToken("虾皮").includes("shopee"));
  assert.ok(search.expandSearchToken("德国电信").includes("telekom"));
});

// ============================================================================
// 8. Red-team adversarial hardening tests (P0 fail-closed recipient_type,
//    embedded URLs, isolated PIN block, qty>=2 partial link block,
//    reconcile retryable=false, OpenAI without category, P2 polish)
// ============================================================================
test("[PR-A-8] P0 adversarial: fail-closed recipient_type across MCP parser, admin product route, and binding API (ignores forged client input)", async () => {
  // (1) Missing recipient_type line in TOON -> returns "" (NEVER "none"), and pre-purchase gate fails closed
  const missingRecipToon = [
    "id: mystery-refill-us",
    "name: Mystery Refill US",
    "country_code: US",
    "currency: USD",
    "in_stock: true",
    "packages[1]{package_value,package_currency,payment_price,payment_currency}:",
    "  10,USD,10.5,USD",
  ].join("\n");
  const parsedMissing = parseBitrefillMcpProductDetail("mystery-refill-us", missingRecipToon);
  assert.equal(parsedMissing.recipientType, "");

  // P2: mismatched/unpaired quotes on currency MUST be rejected
  assert.equal(parseBitrefillToonPackageLine('  Basic,"USD,2.99,USD'), null);
  assert.equal(parseBitrefillToonPackageLine('  Basic,USD",2.99,USD'), null);
  assert.equal(parseBitrefillToonPackageLine('  Basic,USD,2.99,"USD'), null);
  assert.deepEqual(parseBitrefillToonPackageLine('  "Basic","USD","2.99","USD"'), {
    value: "Basic",
    currency: "USD",
    usd: 2.99,
    payCurrency: "USD",
  });

  // Live fulfillment rejects missing recipientType BEFORE claim or buy-products
  let buyCalls = 0;
  const liveFulfillment = loadTs("lib/providers/bitrefill/live-fulfillment.ts", {
    "./cost-sync-service": { notifyBitrefillCostAnomaly: async () => {} },
    "../core/supplier-balance-alert": { notifySupplierInsufficientBalance: async () => {} },
    "../../payments/storefront-usdt-rate": { resolveStorefrontUsdtRate: async () => ({ rate: 7.2 }) },
  });
  assert.throws(
    () => liveFulfillment.assertBitrefillRecipientTypeAllowed(parsedMissing),
    /BITREFILL_UNSUPPORTED_RECIPIENT_TYPE:unknown/
  );

  const mockOrderService = {
    from(table) {
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        order: () => chain,
        single: async () => {
          if (table === "orders") {
            return { data: { id: "ord-missing-rt", payment_status: "paid", status: "processing", currency: "CNY", total_amount: 90 }, error: null };
          }
          return { data: null, error: null };
        },
        maybeSingle: async () => ({ data: null, error: null }),
        then(resolve) {
          if (table === "order_items") {
            return resolve({
              data: [
                {
                  id: "oi-missing-rt",
                  order_id: "ord-missing-rt",
                  product_id: "prod-missing-rt",
                  sku_id: "sku-missing-rt",
                  quantity: 1,
                  line_total: 90,
                  delivery_type: "automatic",
                  delivery_status: "pending",
                  product_snapshot: {
                    supplier_binding: {
                      supplier: "bitrefill",
                      supplier_auto_purchase_enabled: true,
                      supplier_product_id: "mystery-refill-us",
                      supplier_sku: "10",
                      supplier_max_unit_cost: 20,
                    },
                  },
                },
              ],
              error: null,
            });
          }
          if (table === "products") return resolve({ data: [{ id: "prod-missing-rt", delivery_type: "automatic", metadata: {} }], error: null });
          if (table === "product_skus") return resolve({ data: [{ id: "sku-missing-rt", delivery_type: "automatic", metadata: {} }], error: null });
          return resolve({ data: [], error: null });
        },
      };
      return chain;
    },
    async rpc() {
      return { data: null, error: null };
    },
  };
  const missingSummary = await liveFulfillment.fulfillBitrefillLiveOrderWithSupabase(
    mockOrderService,
    "ord-missing-rt",
    "test",
    { BITREFILL_API_KEY: "k", SUPPLIER_AUTO_PURCHASE_ENABLED: "true", BITREFILL_REAL_PURCHASE_ENABLED: "true" },
    {
      client: {
        async getProductDetail() {
          return parsedMissing;
        },
        async purchaseWithUsdBalance() {
          buyCalls += 1;
          return { invoiceId: "11111111-1111-4111-8111-111111111111", uncertain: false };
        },
      },
    }
  );
  assert.equal(buyCalls, 0);
  assert.equal(missingSummary.failed, 1);
  assert.equal(missingSummary.lastErrorCode, "BITREFILL_UNSUPPORTED_RECIPIENT_TYPE:unknown");

  // (2) Binding evaluator & API route: NEVER trust forged client input.supplier_recipient_type="none";
  //     fail closed when REST + MCP both lack recipient_type; allow ONLY when server-authoritative MCP/REST confirms "none".
  const noRecipientProd = parseBitrefillProduct({
    id: "opaque-prod-us",
    name: "Opaque Product US",
    country_code: "US",
    currency: "USD",
    type: "gift_card",
    in_stock: true,
    packages: [{ package_id: "opaque-10", value: 10, price: 10000 }],
  });
  assert.equal(noRecipientProd.recipientType, undefined);

  const forgedRisk = evaluateBitrefillBindingRisk(catalogProduct(noRecipientProd), {
    supplier_recipient_type: "none",
  });
  assert.equal(forgedRisk.recipientType, "unknown");
  assert.equal(forgedRisk.recipientTypeUnsupported, true);

  const nowMs = Date.now();
  const opaqueCatalog = createBitrefillCatalogManager(
    {
      async getProduct(id) {
        if (id === "opaque-prod-us") return { product: noRecipientProd };
        throw new Error("NOT_FOUND");
      },
    },
    { now: () => nowMs }
  );
  const opaqueDetail = await opaqueCatalog.detail("opaque-prod-us");
  const baseProduct = { id: "prod-1", name: "Opaque Web Product", metadata: {}, delivery_type: "automatic" };
  const baseSku = {
    id: "sku-1",
    product_id: "prod-1",
    price: 100,
    metadata: {},
    updated_at: "2026-12-23T00:00:00.000Z",
  };

  // Forged client body supplier_recipient_type="none" MUST still fail closed (400) when MCP fails & REST omits recipient_type
  let mcpMode = "unavailable";
  let updatedMetadata = null;
  const bindingRoute = loadTs("app/api/admin/suppliers/bitrefill/bindings/[productId]/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/auth/require-admin": {
      getServerSuperAdminContext: async () => ({ ok: true, user: { id: "super-1" } }),
      adminAuthErrorResponse: () => FakeNextResponse.json({ error: "denied" }, { status: 403 }),
    },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      getAdminRateLimitKey: () => "k",
    },
    "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => ({ ok: true }) },
    "@/lib/providers/bitrefill/catalog-server": { getPersonalCatalogManager: () => opaqueCatalog },
    "@/lib/providers/bitrefill/mcp-readonly-client.mjs": {
      createBitrefillMcpReadonlyClient: () => ({
        async readProductDetails() {
          if (mcpMode === "phone") return { recipientType: "phone_number" };
          if (mcpMode === "none") return { recipientType: "none" };
          throw new Error("MCP_UNAVAILABLE");
        },
      }),
    },
    "@/lib/supabase/service-role": {
      getSupabaseServiceRoleClient: () => ({
        from(table) {
          let isUpdate = false;
          const chain = {
            select: () => chain,
            eq: () => chain,
            is: () => chain,
            update: (payload) => {
              isUpdate = true;
              updatedMetadata = payload.metadata;
              return chain;
            },
            maybeSingle: async () => ({
              data: isUpdate
                ? { ...baseSku, metadata: updatedMetadata }
                : table === "products"
                  ? baseProduct
                  : baseSku,
              error: null,
            }),
          };
          return chain;
        },
      }),
    },
  });

  const prevKey = process.env.BITREFILL_API_KEY;
  process.env.BITREFILL_API_KEY = "synthetic-test-key";
  try {
    const makeBindRequest = (extra = {}) =>
      bindingRoute.POST(
        new Request("https://www.jianlian.shop/api/admin/suppliers/bitrefill/bindings/prod-1", {
          method: "POST",
          headers: {
            origin: "https://www.jianlian.shop",
            host: "www.jianlian.shop",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            website_sku_id: "sku-1",
            expected_updated_at: baseSku.updated_at,
            expected_binding_version: 0,
            supplier_product_id: "opaque-prod-us",
            catalog_fingerprint: opaqueDetail.fingerprint,
            mode: "package",
            supplier_package_id: "opaque-10",
            range_value: null,
            sku_facts: { country: "US", currency: "USD", face_value: "10" },
            configured_cost: null,
            cost_currency: null,
            configured_fees: null,
            review_status: "draft",
            review_note: "Attempt forged bind",
            supplier_recipient_type: "none",
            ...extra,
          }),
        }),
        { params: Promise.resolve({ productId: "prod-1" }) }
      );

    // Case A: REST lacks recipientType & MCP fails -> 400 Fail-Closed despite client forging supplier_recipient_type="none"
    mcpMode = "unavailable";
    const resUnknown = await makeBindRequest();
    assert.equal(resUnknown.status, 400);
    assert.equal((await resUnknown.json()).code, "BINDING_RECIPIENT_TYPE_UNSUPPORTED");

    // Case B: Server MCP returns phone_number -> 400 Fail-Closed despite client forging supplier_recipient_type="none"
    mcpMode = "phone";
    const resPhone = await makeBindRequest();
    assert.equal(resPhone.status, 400);
    assert.equal((await resPhone.json()).code, "BINDING_RECIPIENT_TYPE_UNSUPPORTED");

    // Case C: Server MCP authoritatively confirms "none" -> 200 Allowed
    mcpMode = "none";
    const resAllowed = await makeBindRequest();
    assert.equal(resAllowed.status, 200);
    assert.equal((await resAllowed.json()).candidate.supplier_product_id, "opaque-prod-us");

    // (3) /api/admin/suppliers/bitrefill?resource=product returns "unknown" & supportsAutoPinFulfillment=false when both REST & MCP omit recipientType
    const supplierRoute = loadTs("app/api/admin/suppliers/bitrefill/route.ts", {
      "next/server": { NextResponse: FakeNextResponse },
      "@/lib/auth/require-admin": {
        getServerSuperAdminContext: async () => ({ ok: true, user: { id: "super-1" } }),
        adminAuthErrorResponse: () => FakeNextResponse.json({ error: "denied" }, { status: 403 }),
      },
      "@/lib/payments/storefront-usdt-rate": { resolveStorefrontUsdtRate: async () => ({ rate: 7.2 }) },
      "@/lib/providers/bitrefill/catalog-server": { getPersonalCatalogManager: () => opaqueCatalog },
      "@/lib/providers/bitrefill/mcp-readonly-client.mjs": {
        createBitrefillMcpReadonlyClient: () => ({
          async readProductDetails() {
            throw new Error("MCP_UNAVAILABLE");
          },
        }),
      },
    });
    const prodRes = await supplierRoute.GET(
      new Request("https://www.jianlian.shop/api/admin/suppliers/bitrefill?resource=product&id=opaque-prod-us")
    );
    assert.equal(prodRes.status, 200);
    const prodBody = await prodRes.json();
    assert.equal(prodBody.product.recipientType, "unknown");
    assert.equal(prodBody.product.supportsAutoPinFulfillment, false);
  } finally {
    if (prevKey === undefined) delete process.env.BITREFILL_API_KEY;
    else process.env.BITREFILL_API_KEY = prevKey;
  }
});

test("[PR-A-9] P0 adversarial: embedded URL strip, isolated PIN block, qty>=2 partial link block, reconcile retryable=false, and OpenAI without category", async () => {
  // (1) Embedded URLs (non-anchored https:// and www.) are stripped & flagged
  assert.equal(
    formatBitrefillRedemptionContent([
      { redemption_info: { code: "Claim here: https://evil.example/claim" } },
    ]),
    ""
  );
  assert.equal(
    formatBitrefillRedemptionContent([
      { redemption_info: { code: "Visit www.claimcard.io/123 to redeem" } },
    ]),
    ""
  );

  // (2) Link + PIN combo MUST NEVER emit isolated PIN; pure code + PIN + extra link emits code | PIN without link; pure PIN without link still works
  assert.equal(
    formatBitrefillRedemptionContent([
      { redemption_info: { link: "https://redeem.partner.example/claim/xyz", pin: "8848" } },
    ]),
    ""
  );
  assert.equal(
    formatBitrefillRedemptionContent([
      { redemption_info: { code: "Claim here: https://evil.example/claim", pin: "8848" } },
    ]),
    ""
  );
  assert.equal(
    formatBitrefillRedemptionContent([
      { redemption_info: { activation_url: "https://activate.partner.example/a", pin: "8848" } },
    ]),
    ""
  );
  assert.equal(
    formatBitrefillRedemptionContent([
      { redemption_info: { code: "ABCD-1234", pin: "8848", link: "https://www.bitrefill.com/order/abc" } },
    ]),
    "ABCD-1234 | PIN: 8848"
  );
  assert.equal(
    formatBitrefillRedemptionContent([
      { redemption_info: { pin: "99887766" } },
    ]),
    "PIN: 99887766"
  );

  // (3) quantity=2 with 1 pure code + 1 external link MUST abort whole invoice as link_only_redemption (zero silent short-delivery)
  const partialLinkClient = createBitrefillLiveClient({
    apiKey: "synthetic-key",
    fetchImpl: async (url) => {
      if (String(url).includes("/invoices/inv-qty2-mixed")) {
        return Response.json({
          data: {
            status: "all_delivered",
            payment: { price_usd: 50 },
            orders: [
              { id: "child-1", status: "delivered", redemption_info: { code: "PURE-CODE-0001" } },
              { id: "child-2", status: "delivered", redemption_info: { link: "https://evil.example/claim/2", pin: "7766" } },
            ],
          },
        });
      }
      if (String(url).includes("/orders/child-2")) {
        return Response.json({
          data: {
            id: "child-2",
            status: "delivered",
            redemption_info: { link: "https://evil.example/claim/2", pin: "7766" },
          },
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    },
  });
  const qty2Res = await partialLinkClient.fetchDeliverables("inv-qty2-mixed");
  assert.equal(qty2Res.delivered, false);
  assert.equal(qty2Res.status, "link_only_redemption");
  assert.equal(qty2Res.hasExternalLink, true);
  assert.equal(qty2Res.content, undefined);
  assert.doesNotMatch(JSON.stringify(qty2Res), /evil\.example|7766|PURE-CODE-0001|https?:\/\//i);

  // (4) reconcileBitrefillOrder on link_only_redemption MUST persist retryable=false, write delivery log, and trigger anomaly alert
  const rpcCalls = [];
  const anomalyCalls = [];
  const liveFulfillment = loadTs("lib/providers/bitrefill/live-fulfillment.ts", {
    "./cost-sync-service": {
      notifyBitrefillCostAnomaly: async (payload) => {
        anomalyCalls.push(payload);
      },
    },
    "../core/supplier-balance-alert": { notifySupplierInsufficientBalance: async () => {} },
    "../../payments/storefront-usdt-rate": { resolveStorefrontUsdtRate: async () => ({ rate: 7.2 }) },
  });

  const reconcileService = {
    from(table) {
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        order: () => chain,
        single: async () => {
          if (table === "orders") {
            return { data: { id: "ord-rec-1", payment_status: "paid", status: "processing", currency: "CNY", total_amount: 420 }, error: null };
          }
          return { data: null, error: null };
        },
        maybeSingle: async () => {
          if (table === "supplier_purchase_attempts") {
            return {
              data: {
                id: "att-1",
                status: "EXTERNAL_CREATED",
                external_invoice_id: "inv-qty2-mixed",
                logical_request_key: "jianlian:ord-rec-1:oi-rec-1",
              },
              error: null,
            };
          }
          if (table === "supplier_fulfillment_requests") {
            return {
              data: {
                id: "root-1",
                request_id: "req-1",
                attempt_token: "tok-1",
                status: "CLAIMED",
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        then(resolve) {
          if (table === "order_items") {
            return resolve({
              data: [
                {
                  id: "oi-rec-1",
                  order_id: "ord-rec-1",
                  product_id: "prod-rec-1",
                  sku_id: "sku-rec-1",
                  quantity: 2,
                  line_total: 420,
                  delivery_type: "automatic",
                  delivery_status: "pending",
                  product_snapshot: {
                    supplier_binding: {
                      supplier: "bitrefill",
                      supplier_auto_purchase_enabled: true,
                      supplier_product_id: "uber-canada",
                      supplier_sku: "25",
                      supplier_max_unit_cost: 30,
                    },
                  },
                },
              ],
              error: null,
            });
          }
          if (table === "products") return resolve({ data: [{ id: "prod-rec-1", delivery_type: "automatic", metadata: {} }], error: null });
          if (table === "product_skus") return resolve({ data: [{ id: "sku-rec-1", delivery_type: "automatic", metadata: {} }], error: null });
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
    reconcileService,
    "ord-rec-1",
    { BITREFILL_API_KEY: "synthetic-key" },
    { client: partialLinkClient, triggerSource: "cron_reconcile" }
  );
  assert.equal(recSummary.uncertain, 1);
  assert.equal(recSummary.lastErrorCode, liveFulfillment.BITREFILL_LINK_ONLY_ERROR_CODE);
  const outcomeRpc = rpcCalls.find((c) => c.fn === "record_supplier_fulfillment_outcome");
  assert.ok(outcomeRpc, "reconcileBitrefillOrder MUST persist record_supplier_fulfillment_outcome");
  assert.equal(outcomeRpc.args.p_status, "UNCERTAIN");
  assert.equal(outcomeRpc.args.p_retryable, false);
  assert.equal(outcomeRpc.args.p_error_code, liveFulfillment.BITREFILL_LINK_ONLY_ERROR_CODE);
  assert.equal(outcomeRpc.args.p_provider_order_code, "inv-qty2-mixed");
  const deliveryLogRpc = rpcCalls.find((c) => c.fn === "write_delivery_log");
  assert.ok(deliveryLogRpc, "reconcileBitrefillOrder MUST write delivery_log");
  assert.equal(deliveryLogRpc.args.p_detail.reason, liveFulfillment.BITREFILL_LINK_ONLY_ERROR_CODE);
  assert.equal(anomalyCalls.length, 1, "reconcileBitrefillOrder MUST trigger anomaly alert");
  assert.equal(anomalyCalls[0].anomalies[0].kind, "LINK_ONLY_REDEMPTION");

  // (5) OpenAI regex tightening: omitting category MUST NEVER misclassify openai-chatgpt-pro / plus / team as gift cards
  const catalog = loadTs("components/products/details/gift-card-brand-catalog.ts");
  const matchers = loadTs("lib/products/detail-matchers.ts");
  const noCatAiCases = [
    { slug: "openai-chatgpt-pro", name: "OpenAI ChatGPT Pro" },
    { slug: "openai-plus-1m", name: "OpenAI Plus 月卡" },
    { slug: "openai-team-annual", name: "OpenAI Team 订阅年卡" },
    { slug: "openai-api-credit", name: "OpenAI API Quota" },
  ];
  for (const prod of noCatAiCases) {
    assert.equal(catalog.resolveGiftCardBrand(prod), null, `catalog MUST NOT match ${prod.slug} without category`);
    assert.equal(matchers.resolveGiftCardBrand(prod), null, `matchers MUST NOT match ${prod.slug} without category`);
  }
  const explicitOpenAiGiftNoCat = [
    { slug: "bitrefill-openai-usa", name: "OpenAI US" },
    { slug: "openai-usa", name: "OpenAI USA" },
    { slug: "openai-gift-card-us", name: "OpenAI US" },
  ];
  for (const prod of explicitOpenAiGiftNoCat) {
    assert.equal(catalog.resolveGiftCardBrand(prod), "openai");
    assert.equal(matchers.resolveGiftCardBrand(prod), "openai");
  }

  // (6) P2 SEO image fallback: unknown gift card falls back to jianlian brand logo (NOT Apple), while Apple still uses Apple icon
  assert.equal(
    resolveStructuredDataProductImagePath("", { slug: "mystery-gift-card", name: "未知品牌礼品卡" }, "zh-CN", "礼品卡"),
    "/assets/jianlian-brand-logo-v2.png"
  );
  assert.equal(
    resolveStructuredDataProductImagePath("", { slug: "apple-usa", name: "美区 Apple 礼品卡" }, "zh-CN", "礼品卡"),
    "/assets/apple-gift-card-icon.jpg"
  );
});
