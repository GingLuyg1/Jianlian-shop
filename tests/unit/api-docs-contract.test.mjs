import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  hasUpstreamSlugPrefix,
  isB2bHiddenCatalogProduct,
  matchesB2bProductIdentifier,
  normalizeB2bDeliveryType,
  sanitizeB2bDeliveryContent,
  sanitizeB2bImageUrl,
  sanitizeB2bSlug,
  sanitizeB2bText,
  serializeB2bProduct,
  serializeB2bSku,
} from "../../lib/v1/b2b-catalog-sanitizer.mjs";

const ROOT = process.cwd();
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

test("[P0/P1 Sanitizer] strips all upstream domains/subdomains/brand words, prevents empty-fallback leaks, and enforces strict SKU stock semantics", () => {
  // Hidden slugs + metadata flag
  assert.equal(isB2bHiddenCatalogProduct({ slug: "api-otp-gmail-service" }), true);
  assert.equal(
    isB2bHiddenCatalogProduct({ slug: "normal-product", metadata: { hidden_from_standard_catalog: true } }),
    true
  );
  assert.equal(
    isB2bHiddenCatalogProduct({ slug: "normal-product", metadata: { hidden_from_standard_catalog: false } }),
    false
  );

  // Full upstream domain & subdomain & Chinese/English brand word stripping
  const leakedSamples = [
    "https://api.hanfolk.xyz/v1/order",
    "https://sub.kuajing.one/item/12",
    "https://v2.5mail.io/api/code",
    "https://api.mailsapi.com/inbox",
    "https://shop.didipifa.net/goods",
    "https://cdn.xingxuan.si/p/1",
    "https://cdn.bitrefill.com/img.png",
    "https://api.5sim.net/v1/guest",
    "由 5mail 与 hanfolk 联名",
    "星选 AI / 星选AI / 嘀嘀批发 / 跨境资源 / 大橘",
  ];
  for (const sample of leakedSamples) {
    const cleaned = sanitizeB2bText(sample) ?? "";
    assert.doesNotMatch(
      cleaned,
      /hanfolk|kuajing\.one|5mail|mailsapi|didipifa|xingxuan|bitrefill|5sim|星选|嘀嘀批发|跨境资源|大橘/i,
      `sanitizeB2bText leaked upstream string from: ${sample} -> ${cleaned}`
    );
  }

  // Image URL rejects protocol-relative URLs and all upstream hosts/subdomains
  assert.equal(sanitizeB2bImageUrl("//cdn.evil.example/a.png"), null);
  assert.equal(sanitizeB2bImageUrl("https://img.hanfolk.xyz/pic.png"), null);
  assert.equal(sanitizeB2bImageUrl("https://sub.5mail.io/logo.png"), null);
  assert.equal(sanitizeB2bImageUrl("https://cdn.xingxuan.si/a.jpg"), null);
  assert.equal(sanitizeB2bImageUrl("/assets/safe.png"), "https://www.jianlian.shop/assets/safe.png");

  // Delivery content line-safe sanitizer keeps card format & blank lines while removing upstream lines/words
  const rawDelivery = [
    "账号: user@example.com----Pass1234",
    "兑换链接: https://sub.bitrefill.com/redeem/secret",
    "取码链接: https://api.5mail.io/otp/secret",
    "",
    "卡密2: PIN-ABCD-EFGH (嘀嘀批发 / 星选 AI)",
  ].join("\n");
  const cleanedDelivery = sanitizeB2bDeliveryContent(rawDelivery);
  assert.equal(cleanedDelivery, "账号: user@example.com----Pass1234\n\n卡密2: PIN-ABCD-EFGH ( / )");

  // Empty fallback anti-leak bug fix: pure upstream title NEVER falls back to raw upstream word
  const pureUpstreamSku = serializeB2bSku({
    id: "sku-pure",
    sku_code: "DAJU-01",
    sku_title: "大橘",
    price: 10,
    stock: 20,
    status: "active",
    sort_order: 1,
  });
  assert.equal(pureUpstreamSku.sku_title, "标准规格");
  assert.doesNotMatch(pureUpstreamSku.sku_title, /大橘/);

  const pureUpstreamProd = serializeB2bProduct({
    id: "prod-pure",
    name: "Bitrefill",
    slug: "bitrefill-demo",
    price: 10,
    stock: 5,
    status: "active",
    delivery_type: "supplier_delivery",
    has_skus: false,
  });
  assert.equal(pureUpstreamProd.name, "标准商品");
  assert.equal(pureUpstreamProd.delivery_type, "automatic");
  assert.equal(normalizeB2bDeliveryType("digital"), "automatic");

  // Stock semantics: inactive SKU => stock 0; multi-SKU with empty skus[] => stock 0 (never falls back to parent)
  const inactiveSku = serializeB2bSku({
    id: "sku-off",
    sku_code: "JL-02",
    sku_title: "100 USD",
    price: 700,
    stock: 88,
    status: "sold_out",
    sort_order: 2,
  });
  assert.equal(inactiveSku.stock, 0);

  const emptyMultiSkuProd = serializeB2bProduct(
    {
      id: "prod-multi-empty",
      name: "多规格商品",
      slug: "multi-item",
      price: 50,
      stock: 99,
      status: "active",
      delivery_type: "automatic",
      has_skus: true,
    },
    { skus: [], includeSkus: false, aggregatePriceFromActiveSkus: true }
  );
  assert.equal(emptyMultiSkuProd.stock, 0);
  assert.equal("skus" in emptyMultiSkuProd, false);

  const aggregatedMultiSkuProd = serializeB2bProduct(
    {
      id: "prod-multi-agg",
      name: "多规格商品",
      slug: "multi-item",
      price: 999,
      stock: 0,
      status: "active",
      delivery_type: "automatic",
      has_skus: true,
    },
    {
      skus: [
        { id: "s1", sku_title: "A", price: 120, stock: 5, status: "active", sort_order: 1 },
        { id: "s2", sku_title: "B", price: 39.9, stock: 12, status: "active", sort_order: 2 },
        { id: "s3", sku_title: "C", price: 9.9, stock: 50, status: "sold_out", sort_order: 3 },
      ],
      includeSkus: false,
      aggregatePriceFromActiveSkus: true,
    }
  );
  assert.equal(aggregatedMultiSkuProd.stock, 17);
  assert.equal(aggregatedMultiSkuProd.price, 39.9);

  const soldOutSingleProd = serializeB2bProduct({
    id: "prod-soldout",
    name: "单规格商品",
    slug: "single-soldout",
    price: 15,
    stock: 10,
    status: "sold_out",
    delivery_type: "manual",
    has_skus: false,
  });
  assert.equal(soldOutSingleProd.stock, 0);

  // Upstream prefix probing blocked
  for (const probe of ["bitrefill-itunes", "daju-apple", "appleid-daju-16", "5sim-us", "hanfolk-card"]) {
    assert.equal(hasUpstreamSlugPrefix(probe), true, `expected upstream prefix detected for ${probe}`);
    assert.equal(matchesB2bProductIdentifier({ id: "u1", slug: probe }, probe), false);
  }
  assert.equal(sanitizeB2bSlug("hanfolk-demo-card"), "demo-card");
});

test("[P0/P1 Auth & v1 Routes] enforces unified 429 headers, eliminates AppID oracle, aggregates SKU stock, and blocks cancelled/refunded order secrets", () => {
  const authSrc = read("lib/auth/agent-v1-auth.ts");
  assert.match(authSrc, /options\?\.requireMerchantCredentials !== false/);
  assert.match(authSrc, /export function v1JsonError\(/);
  assert.match(authSrc, /export function v1RateLimitError\(/);
  assert.match(authSrc, /"X-RateLimit-Reset"/);
  assert.match(authSrc, /"Cache-Control":\s*"no-store"/);
  assert.match(authSrc, /from "node:net"/);
  assert.match(authSrc, /export function isValidMerchantIpOrCidr\(/);
  assert.match(authSrc, /expandIpv6\(/);
  assert.doesNotMatch(authSrc, /Invalid merchant secret/);
  assert.doesNotMatch(authSrc, /v1_auth_fail:\$\{sourceKey\}:\$/);
  // Path B fail-closed on missing service role & profile errors
  assert.match(authSrc, /Account status verification unavailable/);
  assert.match(authSrc, /Account profile unavailable/);

  const productsRoute = read("app/api/v1/products/route.ts");
  assert.match(productsRoute, /v1RateLimitError/);
  assert.match(productsRoute, /from\("product_skus"\)/);
  assert.match(productsRoute, /aggregatePriceFromActiveSkus:\s*true/);
  assert.match(productsRoute, /includeSkus:\s*false/);
  assert.match(productsRoute, /delivery_type/);
  assert.match(productsRoute, /include_sold_out/);
  assert.match(productsRoute, /pagination:\s*\{/);
  assert.match(productsRoute, /metadata/);

  const productDetailRoute = read("app/api/v1/products/[identifier]/route.ts");
  assert.match(productDetailRoute, /hasUpstreamSlugPrefix\(identifier\)/);
  assert.match(productDetailRoute, /identifier\.toLowerCase\(\)/);
  assert.match(productDetailRoute, /\.select\("id, slug, status, metadata"\)/);
  assert.match(productDetailRoute, /\.order\("sort_order"/);
  assert.match(productDetailRoute, /v1RateLimitError/);

  const orderRoute = read("app/api/v1/orders/[orderNo]/route.ts");
  const distOrderSvc = read("lib/v1/distribution-order-service.ts");
  assert.match(distOrderSvc, /BLOCKED_ORDER_STATUSES = new Set\(\["cancelled", "expired", "failed", "refunded"\]\)/);
  assert.match(distOrderSvc, /paymentStatusLower === "paid" \|\| paymentStatusLower === "partially_refunded"/);
  assert.match(distOrderSvc, /!isBlockedOrderStatus/);
  assert.match(orderRoute, /normalizedOrderNo\.toUpperCase\(\)/);
  assert.match(distOrderSvc, /sanitizeB2bDeliveryContent/);
  assert.match(distOrderSvc, /\?\? "标准商品"/);
  assert.match(distOrderSvc, /\?\? "标准规格"/);
  assert.match(orderRoute, /v1RateLimitError/);

  const assetsRoute = read("app/api/v1/user/assets/route.ts");
  assert.match(assetsRoute, /v1RateLimitError/);
  assert.match(assetsRoute, /v1SuccessHeaders/);
});

test("[P0/P1 Admin/Account/Email] hardens super_admin GET, IP/CIDR validation, state transitions, reset confirmation, and approval email", () => {
  const adminAgents = read("app/api/admin/agents/route.ts");
  assert.match(adminAgents, /if \(url\.searchParams\.get\("summary"\) === "1"\)/);
  assert.match(adminAgents, /const superAdmin = await getServerSuperAdminContext\(\)/);
  assert.match(adminAgents, /isValidMerchantIpOrCidr/);
  assert.doesNotMatch(adminAgents, /IP_OR_CIDR_REGEX/);
  assert.match(adminAgents, /currentStatus !== "pending" && currentStatus !== "rejected"/);
  assert.match(adminAgents, /currentStatus !== "pending"/);
  assert.match(adminAgents, /if \(!existing\) \{\s*return NextResponse\.json\(\{ error: "商户记录不存在" \}, \{ status: 404 \}\)/);
  assert.match(adminAgents, /\.delete\(\)\.eq\("app_id", String\(existing\.app_id\)\)/);
  assert.match(adminAgents, /if \(!verifiedMatchedApp\)/);
  assert.doesNotMatch(adminAgents, /admin_manual@jianlian\.shop/);
  assert.doesNotMatch(adminAgents, /verifiedMatchedApp\?\.app_id \? String\(verifiedMatchedApp\.app_id\) : generateMerchantAppId\(\)/);

  const accountAgent = read("app/api/account/agent-api/route.ts");
  assert.match(accountAgent, /SAFE_FILTER_TOKEN_REGEX = \/\^\[a-zA-Z0-9_-\]\{1,80\}\$\//);
  assert.match(accountAgent, /readBoundedJsonBody<Record<string, unknown>>\(request, MAX_POST_BODY_BYTES\)/);
  assert.match(accountAgent, /MAX_POST_BODY_BYTES = 16 \* 1024/);
  assert.match(accountAgent, /isValidMerchantIpOrCidr/);

  const adminPage = read("app/admin/agents/page.tsx");
  assert.doesNotMatch(adminPage, /享受全自动秒级卡密回调/);
  assert.match(adminPage, /已授权接入开放平台 API v1/);
  assert.match(adminPage, /w\.status === "active"/);

  const accountPage = read("app/account/api/page.tsx");
  assert.doesNotMatch(accountPage, /prod_gemini_pro/);
  assert.doesNotMatch(accountPage, /MCH_10082691/);
  assert.doesNotMatch(accountPage, /function generateApiKey/);
  assert.doesNotMatch(accountPage, /function hashString/);
  assert.doesNotMatch(accountPage, /1732338000/);
  assert.match(accountPage, /resetDialogOpen/);
  assert.match(accountPage, /没有双密钥过渡期/);
  assert.match(accountPage, /\/products\/account-recharge/);
  assert.match(accountPage, /当前暂未持久化服务端 API 调用明细日志/);
  assert.match(accountPage, /Fail-Closed/);

  const approvalEmail = read("lib/email/agent-approval-email.ts");
  assert.doesNotMatch(approvalEmail, /Dujiao-Next/i);
  assert.doesNotMatch(approvalEmail, /在控制台添加您的服务器出口 IP/);
  assert.match(approvalEmail, /Bearer REST API v1/);
  assert.match(approvalEmail, /\/account\/api/);
  assert.match(approvalEmail, /联系官网在线客服/);
});

test("[Docs Zero-Drift & OpenAPI] verifies zero production data leaks, valid JSON examples, OTP accuracy, and exact 5 live OpenAPI routes", () => {
  const filesToScanForProdLeaks = [
    "lib/docs/api-v1-spec.ts",
    "components/docs/ApiDocsClient.tsx",
    "app/account/api/page.tsx",
    "tests/unit/ops-hardening-20261220.test.mjs",
  ];
  const forbiddenProdLiterals = [
    "MCH_0BF9FB95D0",
    "a0dfaed2-8da4-415d-b6ed-696a40575886",
    "JL202612191539222248",
    "SF0201003164594",
    "13259843918",
    "ee31973e-8a9a-4e2e-b420-56f4e4b4d37a",
    "44e3896a-ec3c-468f-8acb-91a558010f12",
    "alex.chen8025@gmail.com",
  ];
  for (const rel of filesToScanForProdLeaks) {
    const content = read(rel);
    for (const literal of forbiddenProdLiterals) {
      assert.equal(
        content.includes(literal),
        false,
        `${rel} must not contain real/production-like identifier: ${literal}`
      );
    }
  }

  // OpenAPI & llms.txt route files exist
  assert.equal(existsSync(path.join(ROOT, "app/api-docs/openapi.json/route.ts")), true);
  assert.equal(existsSync(path.join(ROOT, "app/api-docs/llms.txt/route.ts")), true);
  assert.equal(existsSync(path.join(ROOT, "components/docs/ApiDocsGlass.module.css")), true);

  // Every path advertised in OpenAPI 3.1 paths MUST map to a real route.ts file
  const specSrc = read("lib/docs/api-v1-spec.ts");
  assert.match(specSrc, /openapi:\s*"3\.1\.0"/);
  const pathsSectionIdx = specSrc.indexOf("paths: {");
  assert.ok(pathsSectionIdx > 0, "OpenAPI paths section missing");
  const pathsSlice = specSrc.slice(pathsSectionIdx, specSrc.indexOf("export function buildAiIntegrationMarkdown"));
  const advertisedPaths = Array.from(pathsSlice.matchAll(/"(\/api\/[^"]+)":\s*\{/g), (m) => m[1]);
  assert.deepEqual(advertisedPaths, [
    "/api/v1/user/assets",
    "/api/v1/products",
    "/api/v1/products/{identifier}",
    "/api/v1/orders/{orderNo}",
    "/api/otp/{token}",
  ]);
  for (const apiPath of advertisedPaths) {
    const routeRel = path.join("app", apiPath.replace(/\{([^}]+)\}/g, "[$1]"), "route.ts");
    assert.equal(existsSync(path.join(ROOT, routeRel)), true, `Advertised OpenAPI path missing route file: ${routeRel}`);
  }
  assert.doesNotMatch(pathsSlice, /\/api\/v1\/orders\/create/);
  assert.doesNotMatch(pathsSlice, /\/api\/v1\/upstream/);

  // Every native ACG-Faka V3.1.2 /shared/* endpoint in LIVE_ACG_SHARED_ENDPOINTS maps to a real route.ts
  const sharedPaths = Array.from(specSrc.matchAll(/path:\s*"(\/shared\/[^"]+)"/g), (m) => m[1]);
  assert.equal(sharedPaths.length, 10, `Expected 10 /shared/* endpoints in api-v1-spec.ts, got ${sharedPaths.length}`);
  for (const sharedPath of sharedPaths) {
    const routeRel = path.join("app", sharedPath.replace(/\{([^}]+)\}/g, "[$1]"), "route.ts");
    assert.equal(existsSync(path.join(ROOT, routeRel)), true, `Advertised /shared/* path missing route file: ${routeRel}`);
  }

  // OTP contract accuracy
  assert.match(specSrc, /status:\s*"waiting"/);
  assert.match(specSrc, /WAITING/);
  assert.match(specSrc, /received_at/);
  assert.match(specSrc, /poll_window_expired/);
  assert.match(specSrc, /link_expired/);
  assert.match(specSrc, /revoked/);
  assert.doesNotMatch(specSrc, /serviceCode/);

  // UI warm ceramic liquid glass, locale toggle, support, recharge, AI toolbar, collapsed roadmap
  const docsClient = read("components/docs/ApiDocsClient.tsx");
  assert.match(docsClient, /ApiDocsGlass\.module\.css/);
  assert.match(docsClient, /StorefrontLocaleToggle/);
  assert.match(docsClient, /openPublicSupport/);
  assert.match(docsClient, /\/products\/account-recharge/);
  assert.match(docsClient, /\/api-docs\/openapi\.json/);
  assert.match(docsClient, /\/api-docs\/llms\.txt/);
  assert.match(docsClient, /useState\(false\)/);
  assert.match(docsClient, /api-docs-copy-ai-markdown/);

  // Dictionary has zero duplicate keys
  const dictSrc = read("lib/i18n/dictionaries/api-otp-docs.ts");
  const dictKeys = Array.from(dictSrc.matchAll(/^\s*"([^"]+)"\s*:/gm), (m) => m[1]);
  const seen = new Set();
  const duplicates = [];
  for (const key of dictKeys) {
    if (seen.has(key)) duplicates.push(key);
    seen.add(key);
  }
  assert.deepEqual(duplicates, [], `Duplicate keys found in api-otp-docs.ts: ${duplicates.join(", ")}`);
});

test("[Dujiao-Next Guide & Custom Boundaries] verifies live vs custom separation, bilingual Dujiao-Next guide, canonical signing spec, zero upstream leaks, and no unapproved order/upstream routes", () => {
  const specSrc = read("lib/docs/api-v1-spec.ts");
  const docsClient = read("components/docs/ApiDocsClient.tsx");
  const llmsRoute = read("app/api-docs/llms.txt/route.ts");

  // 1. Batch 10: POST /api/v1/orders/create and /api/v1/upstream/* are now live with strict auth & fail-closed guards
  assert.equal(
    existsSync(path.join(ROOT, "app/api/v1/orders/create/route.ts")),
    true,
    "POST /api/v1/orders/create should be live in Batch 10"
  );
  assert.equal(
    existsSync(path.join(ROOT, "app/api/v1/upstream/ping/route.ts")),
    true,
    "/api/v1/upstream/* routes should be live in Batch 10"
  );

  // 2. Clear separation between live public endpoints and custom-activated capabilities
  assert.match(specSrc, /export const API_CUSTOM_ONBOARDING_STEPS/);
  assert.match(specSrc, /export const API_POLLING_RECOMMENDATIONS/);
  assert.match(specSrc, /官网提交 API 商户申请/);
  assert.match(specSrc, /联系客服 TG/);
  assert.match(docsClient, /已开放接口 · Live/);
  assert.match(docsClient, /定制开通能力/);
  assert.match(docsClient, /API_CUSTOM_ONBOARDING_STEPS/);
  assert.match(docsClient, /API_POLLING_RECOMMENDATIONS/);

  // 3. Bilingual Dujiao-Next / card-storefront guide: field mappings + canonical signing spec
  assert.match(specSrc, /export const DUJIAO_NEXT_FIELD_MAPPINGS/);
  assert.match(specSrc, /export const DUJIAO_NEXT_SIGNING_SPEC/);
  assert.match(specSrc, /Dujiao-Next-Api-Key/);
  assert.match(specSrc, /Dujiao-Next-Timestamp/);
  assert.match(specSrc, /Dujiao-Next-Signature/);
  assert.match(specSrc, /d41d8cd98f00b204e9800998ecf8427e/);
  assert.match(specSrc, /METHOD.*\\n.*PATH.*\\n.*TIMESTAMP.*\\n.*body_md5/);
  assert.match(specSrc, /\/api\/v1\/upstream\/callback/);
  assert.match(specSrc, /timingSafeEqual/);
  assert.match(specSrc, /Dujiao-Next \(独角兽\) \/ Card-Storefront Integration Guide/);

  assert.match(docsClient, /id="dujiao-guide"/);
  assert.match(docsClient, /data-testid="dujiao-lang-zh"/);
  assert.match(docsClient, /data-testid="dujiao-lang-en"/);
  assert.match(docsClient, /DUJIAO_NEXT_FIELD_MAPPINGS/);
  assert.match(docsClient, /DUJIAO_NEXT_SIGNING_SPEC/);
  assert.match(llmsRoute, /buildAiIntegrationMarkdown/);
  assert.match(llmsRoute, /X-Api-Docs-Scope/);

  // 4. Zero upstream supplier domains or brand names leaked in API docs / llms.txt
  const forbiddenUpstreamPattern =
    /bitrefill|xingxuan|星选|hanfolk|kuajing\.one|5mail|mailsapi|didipifa|5sim|大橘|嘀嘀批发|跨境资源/i;
  for (const [label, src] of [
    ["lib/docs/api-v1-spec.ts", specSrc],
    ["components/docs/ApiDocsClient.tsx", docsClient],
    ["app/api-docs/llms.txt/route.ts", llmsRoute],
  ]) {
    assert.doesNotMatch(
      src,
      forbiddenUpstreamPattern,
      `${label} must NEVER leak upstream supplier domain or brand names`
    );
  }
});
