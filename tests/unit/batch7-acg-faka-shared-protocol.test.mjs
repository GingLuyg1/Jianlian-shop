import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function phpStyleSignature(data, appKey) {
  const entries = Object.entries(data)
    .filter(([k, v]) => {
      if (k === "sign") return false;
      if (typeof v === "string") return v !== "";
      if (v && typeof v === "object") return Object.keys(v).length > 0;
      return false;
    })
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const segments = [];
  for (const [k, v] of entries) {
    if (typeof v === "string") {
      segments.push(`${k}=${v}`);
    } else {
      for (const [nk, nv] of Object.entries(v)) {
        if (nv === "") continue;
        segments.push(`${k}[${nk}]=${nv}`);
      }
    }
  }
  return crypto.createHash("md5").update(`${segments.join("&")}&key=${appKey}`, "utf8").digest("hex");
}

test("Batch 7: all 10 ACG-Faka V3.1.2 /shared/* route handlers exist and use POST + force-dynamic", () => {
  const routes = [
    "app/shared/authentication/connect/route.ts",
    "app/shared/commodity/items/route.ts",
    "app/shared/commodity/item/route.ts",
    "app/shared/commodity/inventoryState/route.ts",
    "app/shared/commodity/inventory/route.ts",
    "app/shared/commodity/stock/route.ts",
    "app/shared/commodity/valuation/route.ts",
    "app/shared/commodity/trade/route.ts",
    "app/shared/commodity/query/[tradeNo]/route.ts",
    "app/shared/commodity/queryByRequest/route.ts",
  ];
  for (const rel of routes) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), true, `Missing route: ${rel}`);
    const content = read(rel);
    assert.match(content, /export const dynamic = "force-dynamic";/, `${rel} must be force-dynamic`);
    assert.match(content, /export async function POST\(/, `${rel} must export POST`);
    assert.match(content, /authenticateAcgFakaRequest/, `${rel} must authenticate via ACG-Faka auth`);
  }
});

test("Batch 7: auth module enforces constant-time secret/sign check, IP whitelist, HTTP 200 error envelope, and PHP MD5 signature", () => {
  const auth = read("lib/shared-protocol/acg-faka-auth.ts");
  assert.match(auth, /ACG_MAX_BODY_BYTES = 64 \* 1024/);
  assert.match(auth, /timingSafeEqual/);
  assert.match(auth, /DUMMY_SECRET_HASH/);
  assert.match(auth, /ipMatchesWhitelist/);
  assert.match(auth, /checkRateLimit\("v1_auth_fail"/);
  assert.match(auth, /options\?\.rateLimitPolicy \?\? "v1_merchant_api"/);
  assert.match(auth, /checkRateLimit\(rateLimitPolicy, merchantLimitKey\)/);
  assert.match(auth, /status: 200/);
  assert.match(auth, /"Cache-Control": "no-store"/);
  assert.doesNotMatch(auth, /status:\s*(401|403|404|429|500)/);

  // Verify reference signature parity with PHP Str::generateSignature semantics
  const sig = phpStyleSignature(
    {
      app_id: "MCH_7034144F10",
      shared_code: "uuid-123",
      race: "月付 规格A",
      num: "0",
      empty_field: "",
      sku: { color: "red" },
      sign: "ignore-me",
    },
    "jl_live_testsecret"
  );
  const expected = crypto
    .createHash("md5")
    .update("app_id=MCH_7034144F10&num=0&race=月付 规格A&shared_code=uuid-123&sku[color]=red&key=jl_live_testsecret", "utf8")
    .digest("hex");
  assert.equal(sig, expected);
});

test("Batch 7: catalog supports automatic + controlled manual/shipping forms with INI category mapping", () => {
  const catalog = read("lib/shared-protocol/acg-faka-catalog.ts");
  assert.match(catalog, /ACG_MAX_ORDER_QUANTITY = 50/);
  assert.match(catalog, /MANUAL_FORM_MAX_ORDER_QUANTITY/);
  assert.match(catalog, /isB2bHiddenCatalogProduct/);
  assert.match(catalog, /resolveManualOrderFormSpec/);
  assert.match(catalog, /includeManualAndShipping/);
  assert.match(catalog, /requiresBuyerCustomInput/);
  assert.match(catalog, /supplier === "fivemail" \|\| supplier === "fivesim"/);
  assert.match(catalog, /sanitizeB2bText/);
  assert.match(catalog, /sanitizeB2bImageUrl/);
  assert.match(catalog, /\[category\]/);
  assert.match(catalog, /\[category_factory\]/);
});

test("Batch 7: trade engine enforces idempotency, CAS stock reservation, canonical balance pay, auto-refund on deterministic failure, and blocks uncertain auto-refund", () => {
  const trade = read("lib/shared-protocol/acg-faka-trade.ts");
  assert.match(trade, /client_request_id/);
  assert.match(trade, /acg_shared:/);
  assert.match(trade, /payOrderWithBalance/);
  assert.match(trade, /autoRefundOrderToBalance/);
  assert.match(trade, /hasUncertain/);
  assert.match(trade, /sanitizeB2bDeliveryContent/);
  assert.match(trade, /sanitizeCustomerDeliveryText/);
  assert.match(trade, /reserveLocalInventoryCas/);
  assert.match(trade, /decrementSupplierStockCas/);
  assert.match(trade, /\.eq\("user_id", userId\)/);
  assert.match(trade, /23505/);
  // Red-team regression guards:
  // 1) Already-delivered order must NEVER fall through to autoRefundOrderToBalance even if sanitized secretText is empty.
  assert.match(trade, /const isDeliveredOrder =/);
  assert.match(trade, /if \(isDeliveredOrder\) \{\s*if \(!secretText\)/);
  // 2) Reserved inventory must only be released after autoRefundOrderToBalance succeeds.
  assert.match(trade, /if \(refundRes\.ok\) \{\s*if \(reservedInventoryIds\.length > 0\)/);
});

test("Batch 7: middleware bypasses /shared/ after host isolation and /account/api documents V3.1.2 setup", () => {
  const mw = read("middleware.ts");
  assert.match(mw, /pathname\.startsWith\("\/shared\/"\)/);
  const hostIdx = mw.indexOf("evaluateAdminHostDecision");
  const sharedIdx = mw.indexOf('normalizedPathname.startsWith("/shared/")');
  assert.ok(hostIdx > 0 && sharedIdx > hostIdx, "/shared/ bypass must run strictly after evaluateAdminHostDecision");

  const apiPage = read("app/account/api/page.tsx");
  assert.match(apiPage, /异次元发卡 \(V3\.1\.2\) 零代码一键对接指南/);
  assert.match(apiPage, /异次元\(V3\.1\.2 重构后全新版\)/);
  assert.match(apiPage, /https:\/\/www\.jianlian\.shop/);
  assert.doesNotMatch(apiPage, /异次元网关属于预约定制能力，暂未公网开放/);
});
