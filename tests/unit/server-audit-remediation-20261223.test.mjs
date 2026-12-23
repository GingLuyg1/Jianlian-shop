import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import esbuild from "esbuild";

import {
  getDbProductSlugCandidates,
  sanitizePublicSkuCode,
  toPublicMerchantSku,
  toPublicProductSlug,
} from "../../lib/products/public-slug.mjs";
import {
  buildWhiteLabelReceipt,
  formatWhiteLabelReceiptPlainText,
  normalizeReceiptItemNameToEnglish,
} from "../../lib/orders/white-label-receipt.mjs";
import {
  hasUpstreamSlugPrefix,
  sanitizeB2bSkuCode,
  sanitizeB2bSlug,
  sanitizeB2bText,
} from "../../lib/v1/b2b-catalog-sanitizer.mjs";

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
// [P0-1] PATCH /api/admin/orders/[orderId] forbids manual refunded & payment_status
// ============================================================================
test("[P0-1] PATCH /api/admin/orders/[orderId] blocks refunded status & manual payment_status mutation and never forwards payment_status to RPC", async () => {
  const rpcCalls = [];
  const fakeSupabase = {
    from(table) {
      assert.equal(table, "orders");
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({
          data: { id: "ord-1", status: "processing", payment_status: "paid" },
          error: null,
        }),
      };
      return chain;
    },
    rpc: async (fn, args) => {
      rpcCalls.push({ fn, args });
      return { data: { id: "ord-1", order_no: "JL-1", status: args.p_to_status, payment_status: "paid" }, error: null };
    },
  };

  const route = loadTs("app/api/admin/orders/[orderId]/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => ({ ok: true }) },
    "@/lib/admin/dashboard-summary-cache": { invalidateDashboardSummaryCache: () => {} },
    "@/lib/auth/require-admin": {
      getServerAdminContext: async () => ({
        ok: true,
        user: { id: "admin-1", email: "admin@jianlian.shop" },
        adminAuthorization: { admin_level: "admin", status: "active", permissions: { "orders.status": true } },
        supabase: fakeSupabase,
      }),
      checkAdminModulePermission: () => ({ ok: true }),
      adminAuthErrorResponse: () => FakeNextResponse.json({ error: "denied" }, { status: 403 }),
    },
    "@/lib/delivery/delivery-service": {
      deliverDigitalOrder: async () => ({ ok: true, delivered_count: 0 }),
      getDeliveryErrorMessage: () => "err",
    },
    "@/lib/email/provider": { sendEmail: async () => ({ ok: true }) },
    "@/lib/orders/order-expiration": { expireUnpaidOrder: async () => ({ ok: true }) },
    "@/lib/orders/order-queries": { getOrderErrorMessage: (_e, fallback) => fallback },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      getAdminRateLimitKey: (id, scope) => `${scope}:${id}`,
    },
    "@/lib/settings/server": {
      getPromotionSettings: async () => ({ enabled: false, commissionRate: 0.05, minWithdrawAmount: 100 }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => null },
  });

  // 1) Ordinary admin attempts to manually set status="refunded" -> rejected 400, zero RPC calls
  const resRefunded = await route.PATCH(
    new Request("http://localhost/api/admin/orders/ord-1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "refunded" }),
    }),
    { params: Promise.resolve({ orderId: "ord-1" }) }
  );
  assert.equal(resRefunded.status, 400);
  const bodyRefunded = await resRefunded.json();
  assert.equal(bodyRefunded.code, "ORDER_REFUND_STATUS_REQUIRES_REFUND_FLOW");
  assert.equal(rpcCalls.length, 0);

  // 2) Attempts to overwrite payment_status to a different value -> rejected 400, zero RPC calls
  for (const attempted of ["refunded", "partially_refunded", "unpaid", "failed"]) {
    const resPay = await route.PATCH(
      new Request("http://localhost/api/admin/orders/ord-1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "completed", payment_status: attempted }),
      }),
      { params: Promise.resolve({ orderId: "ord-1" }) }
    );
    assert.equal(resPay.status, 400, `payment_status=${attempted} must be rejected with 400`);
    const bodyPay = await resPay.json();
    assert.equal(bodyPay.code, "ORDER_PAYMENT_STATUS_MANUAL_UPDATE_FORBIDDEN");
  }
  assert.equal(rpcCalls.length, 0);

  // 3) Legitimate status update (even if unchanged payment_status is echoed) -> RPC always receives p_payment_status: null
  const resOk = await route.PATCH(
    new Request("http://localhost/api/admin/orders/ord-1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "completed", payment_status: "paid", admin_note: "done" }),
    }),
    { params: Promise.resolve({ orderId: "ord-1" }) }
  );
  assert.equal(resOk.status, 200);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].fn, "admin_update_order_status");
  assert.equal(rpcCalls[0].args.p_payment_status, null);

  // 4) Migration contract verification
  const sql = readRel("supabase/migrations/20261223160000_harden_admin_update_order_status.sql");
  assert.match(sql, /set local lock_timeout = '5s'/);
  assert.match(sql, /set local statement_timeout = '30s'/);
  assert.match(sql, /security definer/);
  assert.match(sql, /set search_path = public, pg_temp/);
  assert.match(sql, /if v_to_status = 'refunded' then/);
  assert.match(sql, /ORDER_REFUND_STATUS_REQUIRES_REFUND_FLOW/);
  assert.match(sql, /ORDER_PAYMENT_STATUS_MANUAL_UPDATE_FORBIDDEN/);
  assert.match(sql, /revoke all on function public\.admin_update_order_status\(uuid, text, text, text\) from public, anon;/);
  assert.match(sql, /grant execute on function public\.admin_update_order_status\(uuid, text, text, text\) to authenticated, service_role;/);
});

// ============================================================================
// [P0-2] Coupons mutations & Finance endpoints enforce requireApiSuperAdmin()
// ============================================================================
test("[P0-2] Coupons POST/PATCH/DELETE and finance product-cost/summary/cost-data reject regular admin with 403 and allow super_admin", async () => {
  const forbiddenSuperAdmin = async () => ({
    ok: false,
    response: FakeNextResponse.json({ error: "无超级管理员权限" }, { status: 403 }),
  });
  const okAdmin = async () => ({
    ok: true,
    user: { id: "admin-1", email: "admin@jianlian.shop" },
    supabase: { from: () => ({ select: () => ({}) }) },
  });
  const okSuperAdmin = async () => ({
    ok: true,
    user: { id: "super-1", email: "super@jianlian.shop" },
    supabase: { from: () => ({ select: () => ({}) }) },
  });

  // 1) /api/admin/coupons: GET allows regular admin, POST/PATCH/DELETE require super_admin
  const makeCouponsRoute = ({ allowSuper }) =>
    loadTs("app/api/admin/coupons/route.ts", {
      "next/server": { NextResponse: FakeNextResponse },
      "@/lib/admin/api-auth": {
        requireApiAdmin: okAdmin,
        requireApiSuperAdmin: allowSuper ? okSuperAdmin : forbiddenSuperAdmin,
      },
      "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => ({ ok: true }) },
      "@/lib/security/rate-limit": {
        checkRateLimit: () => ({ allowed: true }),
        getAdminRateLimitKey: (id, scope) => `${scope}:${id}`,
        readBoundedJsonBody: async () => ({ ok: true, data: {} }),
      },
      "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => null },
    });

  const couponsRegular = makeCouponsRoute({ allowSuper: false });
  assert.equal((await couponsRegular.POST(new Request("http://localhost/api/admin/coupons", { method: "POST" }))).status, 403);
  assert.equal((await couponsRegular.PATCH(new Request("http://localhost/api/admin/coupons", { method: "PATCH" }))).status, 403);
  assert.equal((await couponsRegular.DELETE(new Request("http://localhost/api/admin/coupons?id=1", { method: "DELETE" }))).status, 403);
  // GET still runs for regular admin (reaches service check -> 503 instead of 403)
  assert.equal((await couponsRegular.GET(new Request("http://localhost/api/admin/coupons"))).status, 503);

  const couponsSuper = makeCouponsRoute({ allowSuper: true });
  // Reaches service check -> 503 instead of 403
  assert.equal((await couponsSuper.POST(new Request("http://localhost/api/admin/coupons", { method: "POST" }))).status, 503);

  // 2) /api/admin/finance/product-cost: GET & POST require super_admin; POST enforces enforceAdminWriteGuard
  let writeGuardCalls = 0;
  const makeProductCostRoute = ({ allowSuper, guardReject = false }) =>
    loadTs("app/api/admin/finance/product-cost/route.ts", {
      "next/server": { NextResponse: FakeNextResponse },
      "@/lib/admin/api-auth": {
        requireApiSuperAdmin: allowSuper ? okSuperAdmin : forbiddenSuperAdmin,
      },
      "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => ({ ok: true }) },
      "@/lib/security/rate-limit": {
        enforceAdminWriteGuard: () => {
          writeGuardCalls += 1;
          return guardReject ? FakeNextResponse.json({ error: "rate limited" }, { status: 429 }) : null;
        },
      },
      "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => null },
    });

  const pcRegular = makeProductCostRoute({ allowSuper: false });
  assert.equal((await pcRegular.GET(new Request("http://localhost/api/admin/finance/product-cost?productId=p1"))).status, 403);
  assert.equal((await pcRegular.POST(new Request("http://localhost/api/admin/finance/product-cost", { method: "POST" }))).status, 403);
  assert.equal(writeGuardCalls, 0);

  const pcSuperRateLimited = makeProductCostRoute({ allowSuper: true, guardReject: true });
  assert.equal((await pcSuperRateLimited.POST(new Request("http://localhost/api/admin/finance/product-cost", { method: "POST" }))).status, 429);
  assert.equal(writeGuardCalls, 1);

  const pcSuperOk = makeProductCostRoute({ allowSuper: true });
  assert.equal((await pcSuperOk.GET(new Request("http://localhost/api/admin/finance/product-cost"))).status, 400);

  // 3) /api/admin/finance/summary & /api/admin/finance/cost-data: GET requires super_admin
  const summaryRegular = loadTs("app/api/admin/finance/summary/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/admin/api-auth": { requireApiSuperAdmin: forbiddenSuperAdmin },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => null },
    "@/lib/payments/storefront-usdt-rate": { resolveStorefrontUsdtRate: async () => ({ rate: 7.2 }) },
  });
  assert.equal((await summaryRegular.GET(new Request("http://localhost/api/admin/finance/summary"))).status, 403);

  const costDataRegular = loadTs("app/api/admin/finance/cost-data/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/admin/api-auth": { requireApiSuperAdmin: forbiddenSuperAdmin },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => null },
    "@/lib/payments/storefront-usdt-rate": { resolveStorefrontUsdtRate: async () => ({ rate: 7.2 }) },
  });
  assert.equal((await costDataRegular.GET(new Request("http://localhost/api/admin/finance/cost-data"))).status, 403);

  // 4) [R1-P1-1] /api/admin/finance/fee-config: GET also enforces requireApiSuperAdmin()
  const feeConfigRegular = loadTs("app/api/admin/finance/fee-config/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/admin/api-auth": { requireApiSuperAdmin: forbiddenSuperAdmin },
    "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => ({ ok: true }) },
    "@/lib/auth/require-admin": {
      getServerSuperAdminContext: async () => ({ ok: false }),
      adminAuthErrorResponse: () => FakeNextResponse.json({ error: "denied" }, { status: 403 }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => null },
  });
  assert.equal((await feeConfigRegular.GET()).status, 403);

  const feeConfigSuper = loadTs("app/api/admin/finance/fee-config/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/admin/api-auth": { requireApiSuperAdmin: okSuperAdmin },
    "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => ({ ok: true }) },
    "@/lib/auth/require-admin": {
      getServerSuperAdminContext: async () => ({ ok: true }),
      adminAuthErrorResponse: () => FakeNextResponse.json({ error: "denied" }, { status: 403 }),
    },
    "@/lib/finance/channel-fee-config": {
      DEFAULT_FINANCE_CHANNEL_RULES: {},
      FINANCE_CHANNEL_ORDER: [],
      loadFinanceChannelFeeConfig: async () => ({ version: 1, channels: {} }),
      saveFinanceChannelFeeConfig: async () => ({ version: 2, channels: {} }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => null },
  });
  assert.equal((await feeConfigSuper.GET()).status, 200);

  // [R1-P2-7] Dead refunded branch removed from PATCH /api/admin/orders/[orderId]
  const orderPatchSrc = readRel("app/api/admin/orders/[orderId]/route.ts");
  assert.doesNotMatch(orderPatchSrc, /if\s*\(toStatus === "cancelled" \|\| toStatus === "refunded"\)/);
});

// ============================================================================
// [P0-3] Agent v1 Fail-Closed IP Whitelist, Strict Public CIDR, Rollback & Last-IP Guard
// ============================================================================
test("[P0-3] isValidMerchantIpOrCidr enforces public IPv4 /24../32 & IPv6 /64../128 and rejects private/reserved ranges", () => {
  const auth = loadTs("lib/auth/agent-v1-auth.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/supabase/server": { getSupabaseServerClient: () => null },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => null },
  });

  // Valid public IPs & CIDRs
  for (const valid of [
    "8.8.8.8",
    "1.1.1.1/32",
    "45.33.32.0/24",
    "104.21.10.0/28",
    "2606:4700:4700::1111",
    "2606:4700:4700::/64",
    "2400:cb00:2048::1/128",
  ]) {
    assert.equal(auth.isValidMerchantIpOrCidr(valid), true, `expected valid public IP/CIDR: ${valid}`);
  }

  // Rejected overly broad CIDRs & private/loopback/link-local/CGNAT/reserved ranges
  for (const invalid of [
    "0.0.0.0",
    "0.0.0.0/24",
    "8.0.0.0/8",
    "8.8.0.0/16",
    "8.8.8.0/23",
    "10.0.0.1",
    "10.1.2.0/24",
    "172.16.0.1",
    "172.31.255.0/24",
    "192.168.1.1",
    "192.168.1.0/24",
    "127.0.0.1",
    "127.0.0.0/24",
    "169.254.1.1",
    "169.254.10.0/24",
    "100.64.0.1",
    "100.127.255.0/24",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "::ffff:127.0.0.1",
    "::ffff:10.0.0.1",
    "::ffff:192.168.1.1/128",
    "fe80::1",
    "fe80::/64",
    "fc00::1",
    "fd12:3456::/64",
    "ff02::1",
    "2606:4700::/48",
    "2606:4700::/63",
  ]) {
    assert.equal(auth.isValidMerchantIpOrCidr(invalid), false, `expected invalid/rejected IP/CIDR: ${invalid}`);
  }

  // Fail-closed whitelist matcher & IPv6 /64 matching
  assert.equal(auth.ipMatchesWhitelist("8.8.8.8", []), false);
  assert.equal(auth.ipMatchesCidr("45.33.32.42", "45.33.32.0/24"), true);
  assert.equal(auth.ipMatchesCidr("45.33.33.1", "45.33.32.0/24"), false);
  assert.equal(auth.ipMatchesCidr("2606:4700:4700::9999", "2606:4700:4700::/64"), true);
  assert.equal(auth.ipMatchesCidr("2606:4700:4701::1", "2606:4700:4700::/64"), false);
});

test("[P0-3] authenticateAgentV1Request fails closed with 403 when whitelist rows are empty (deleted)", async () => {
  const rawSecret = "jl_live_test_secret_value_1234567890";
  const secretHash = createHash("sha256").update(rawSecret).digest("hex");

  const fakeService = {
    from(table) {
      const chain = {
        select: () => chain,
        eq: () => chain,
        or: async () => ({ data: [], error: null }),
        maybeSingle: async () => {
          if (table === "agent_applications") {
            return {
              data: {
                id: "app-1",
                user_id: "u-1",
                email: "merchant@example.com",
                app_id: "MCH_EMPTY_WL",
                app_secret_hash: secretHash,
                status: "approved",
              },
              error: null,
            };
          }
          return { data: { account_status: "active", risk_status: "normal" }, error: null };
        },
      };
      return chain;
    },
  };

  const auth = loadTs("lib/auth/agent-v1-auth.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/supabase/server": { getSupabaseServerClient: () => null },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
    "@/lib/security/client-ip": { getTrustedClientIp: () => "8.8.8.8" },
  });

  const res = await auth.authenticateAgentV1Request(
    new Request("http://localhost/api/v1/products", {
      headers: {
        authorization: `Bearer ${rawSecret}`,
        "x-merchant-id": "MCH_EMPTY_WL",
      },
    })
  );
  assert.equal(res.ok, false);
  assert.equal(res.response.status, 403);
  const body = await res.response.json();
  assert.match(body.message, /Merchant IP whitelist is required/);
});

test("[P0-3] admin/agents rolls back approval & suppresses email when whitelist insert fails, and blocks deleting last active whitelist IP", async () => {
  let emailSentCount = 0;
  const appUpdates = [];
  let deleteCalls = 0;

  const makeAgentsRoute = ({ failWhitelistInsert = false, remainingActiveSiblings = [] }) => {
    const fakeService = {
      from(table) {
        if (table === "agent_applications") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: "app-1",
                    user_id: "u-1",
                    email: "m@example.com",
                    merchant_name: "Demo Merchant",
                    server_ips: ["8.8.8.8"],
                    status: failWhitelistInsert ? "pending" : "approved",
                    app_id: failWhitelistInsert ? null : "MCH_ACTIVE",
                    app_secret_hash: failWhitelistInsert ? null : "hash123",
                    app_secret_prefix: null,
                    reviewed_by: null,
                    reviewed_at: null,
                  },
                  error: null,
                }),
                eq: () => ({
                  neq: () => ({
                    limit: async () => ({ data: [], error: null }),
                  }),
                }),
              }),
            }),
            update: (patch) => {
              appUpdates.push(patch);
              return {
                eq: () => ({
                  in: () => ({
                    select: async () => ({ data: [{ id: "app-1" }], error: null }),
                  }),
                  eq: async () => ({ data: [{ id: "app-1" }], error: null }),
                }),
              };
            },
          };
        }
        if (table === "agent_ip_whitelists") {
          return {
            select: () => ({
              eq: () => ({
                then: (resolve) => Promise.resolve({ data: [], error: null }).then(resolve),
                maybeSingle: async () => ({
                  data: { id: "wl-last", application_id: "app-1", app_id: "MCH_ACTIVE", ip: "8.8.8.8", status: "active" },
                  error: null,
                }),
              }),
              or: async () => ({
                data: [{ id: "wl-last", status: "active" }, ...remainingActiveSiblings],
                error: null,
              }),
            }),
            insert: async () => ({
              error: failWhitelistInsert ? { message: "unique constraint failed" } : null,
            }),
            delete: () => ({
              eq: async () => {
                deleteCalls += 1;
                return { error: null };
              },
            }),
          };
        }
        throw new Error(`unexpected table ${table}`);
      },
    };

    return loadTs("app/api/admin/agents/route.ts", {
      "next/server": { NextResponse: FakeNextResponse },
      "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => ({ ok: true }) },
      "@/lib/auth/require-admin": {
        getServerSuperAdminContext: async () => ({
          ok: true,
          user: { id: "super-1", email: "super@jianlian.shop" },
          supabase: fakeService,
        }),
        getServerAdminContext: async () => ({ ok: false }),
        adminAuthErrorResponse: () => FakeNextResponse.json({ error: "denied" }, { status: 403 }),
      },
      "@/lib/email/agent-approval-email": {
        sendAgentApprovalEmail: async () => {
          emailSentCount += 1;
          return { sent: true };
        },
      },
      "@/lib/security/rate-limit": { enforceAdminWriteGuard: () => null },
      "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
    });
  };

  // 1) Whitelist insert failure triggers rollback + 500 + zero approval email
  const approveFailRoute = makeAgentsRoute({ failWhitelistInsert: true });
  const approveRes = await approveFailRoute.POST(
    new Request("http://localhost/api/admin/agents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "approve", id: "app-1" }),
    })
  );
  assert.equal(approveRes.status, 500);
  assert.equal(emailSentCount, 0, "approval email MUST NOT be sent when whitelist creation fails");
  assert.equal(appUpdates.length, 2, "must roll back agent_applications after whitelist insert error");
  assert.equal(appUpdates[1].status, "pending");
  assert.equal(appUpdates[1].app_secret_hash, null);

  // 2) Deleting the last active whitelist entry for an approved merchant with active API key -> 400
  const lastWlRoute = makeAgentsRoute({ remainingActiveSiblings: [] });
  const delBlockedRes = await lastWlRoute.POST(
    new Request("http://localhost/api/admin/agents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "delete_whitelist", id: "wl-last" }),
    })
  );
  assert.equal(delBlockedRes.status, 400);
  const delBlockedBody = await delBlockedRes.json();
  assert.equal(delBlockedBody.code, "LAST_ACTIVE_WHITELIST_FORBIDDEN");
  assert.equal(deleteCalls, 0);

  // 3) Deleting when another active whitelist entry remains -> 200
  const hasOtherWlRoute = makeAgentsRoute({
    remainingActiveSiblings: [{ id: "wl-backup", status: "active" }],
  });
  const delOkRes = await hasOtherWlRoute.POST(
    new Request("http://localhost/api/admin/agents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "delete_whitelist", id: "wl-last" }),
    })
  );
  assert.equal(delOkRes.status, 200);
  assert.equal(deleteCalls, 1);
});

// ============================================================================
// [P1-1 & P1-2] 30d refund penalty ("succeeded"), guest self-check & merged age inheritance
// ============================================================================
test("[P1-1 & P1-2] resolveUserPaymentTrustProfile penalizes succeeded refunds, self-detects synthetic guest emails, and inherits earlier profiles.created_at", async () => {
  const now = Date.now();
  const recentAuthIso = new Date(now - 2 * 3600 * 1000).toISOString(); // 2h ago
  const backfilledProfileIso = new Date(now - 100 * 3600 * 1000).toISOString(); // 100h ago

  const runTrustCase = async ({ profileEmail, profileCreatedAt, refundStatusInDb, inputAccountCreatedAt, inputIsGuest }) => {
    let refundQueriedStatuses = null;
    const fakeService = {
      from(table) {
        const filters = [];
        const chain = {
          select: () => chain,
          eq: (c, v) => {
            filters.push(["eq", c, v]);
            return chain;
          },
          in: (c, v) => {
            filters.push(["in", c, v]);
            if (table === "refund_requests" && c === "status") refundQueriedStatuses = v;
            return chain;
          },
          gte: () => chain,
          limit: async () => {
            if (table === "orders") {
              return {
                data: Array.from({ length: 6 }, (_, i) => ({
                  id: `ord-${i}`,
                  total_amount: 150,
                  status: "completed",
                  payment_status: "paid",
                })),
                error: null,
              };
            }
            return { data: [], error: null };
          },
          maybeSingle: async () => {
            if (table === "site_settings" || table === "admin_users") return { data: null, error: null };
            if (table === "profiles") {
              return {
                data: {
                  id: "00000000-0000-4000-8000-000000000111",
                  email: profileEmail,
                  created_at: profileCreatedAt,
                  risk_status: "normal",
                },
                error: null,
              };
            }
            return { data: null, error: null };
          },
          then: (resolve) => {
            if (table === "refund_requests") {
              const matched = refundStatusInDb && Array.isArray(refundQueriedStatuses) && refundQueriedStatuses.includes(refundStatusInDb);
              return Promise.resolve({ count: matched ? 1 : 0, error: null }).then(resolve);
            }
            return Promise.resolve({ count: 0, error: null }).then(resolve);
          },
        };
        return chain;
      },
    };

    const trustSvc = loadTs("lib/risk/customer-trust-service.ts", {
      "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
    });

    const profile = await trustSvc.resolveUserPaymentTrustProfile(fakeService, {
      userId: "00000000-0000-4000-8000-000000000111",
      isGuest: inputIsGuest,
      accountCreatedAt: inputAccountCreatedAt,
      bypassOverrideCache: true,
    });
    return { profile, refundQueriedStatuses, REFUND_PENALTY_STATUSES: trustSvc.REFUND_PENALTY_STATUSES };
  };

  // Case 1 [P1-1]: status = "succeeded" in refund_requests counts toward recentRefundCount30d & downgrades L2 -> risk_downgraded
  const refundedRes = await runTrustCase({
    profileEmail: "vip@example.com",
    profileCreatedAt: backfilledProfileIso,
    refundStatusInDb: "succeeded",
    inputAccountCreatedAt: backfilledProfileIso,
    inputIsGuest: false,
  });
  assert.ok(refundedRes.REFUND_PENALTY_STATUSES.includes("succeeded"));
  assert.equal(refundedRes.profile.recentRefundCount30d, 1);
  assert.equal(refundedRes.profile.tierCode, "risk_downgraded");
  assert.equal(refundedRes.profile.singleLimitCny, 500);

  // Case 2 [P1-2]: Synthetic guest email in profiles forces isGuest=true even when caller omits isGuest
  const guestSelfCheck = await runTrustCase({
    profileEmail: "guest_0123456789abcdef@guest.jianlian.shop",
    profileCreatedAt: backfilledProfileIso,
    refundStatusInDb: null,
    inputAccountCreatedAt: backfilledProfileIso,
    inputIsGuest: undefined,
  });
  assert.equal(guestSelfCheck.profile.isGuest, true);
  assert.equal(guestSelfCheck.profile.tierCode, "guest");
  assert.equal(guestSelfCheck.profile.singleLimitCny, 300);

  // Case 3 [P1-2]: Newly registered user (auth 2h ago) with merged guest backfilled profiles.created_at (100h ago) inherits old age -> L2 VIP
  const mergedAgeRes = await runTrustCase({
    profileEmail: "converted@example.com",
    profileCreatedAt: backfilledProfileIso,
    refundStatusInDb: null,
    inputAccountCreatedAt: recentAuthIso,
    inputIsGuest: false,
  });
  assert.equal(mergedAgeRes.profile.isNewAccount, false);
  assert.equal(mergedAgeRes.profile.tierCode, "l2_vip");
  assert.equal(mergedAgeRes.profile.singleLimitCny, 1000);

  // Source contract: api-otp checkout forwards trustProfile & customerEmail; payment-session-service forwards isGuest & userEmail
  const apiOtpSrc = readRel("app/api/api-otp/checkout/route.ts");
  assert.match(apiOtpSrc, /evaluateOrderRisk\(\{[\s\S]*?customerEmail,[\s\S]*?trustProfile,/);
  const psSrc = readRel("lib/payments/payment-session-service.ts");
  assert.match(psSrc, /resolveUserPaymentTrustProfile\(service,\s*\{[\s\S]*?isGuest:\s*input\.isGuest,[\s\S]*?email:\s*input\.userEmail/);
});

// ============================================================================
// [P1-3] Refund concurrency CAS over-refund re-validation & CAS-guarded rollback
// ============================================================================
test("[P1-3] refund route re-validates productCap inside applyOrderRefundWithCas and guards external rollback with .eq(refunded_amount, newRefunded)", async () => {
  const src = readRel("app/api/admin/orders/[orderId]/refund/route.ts");
  assert.match(src, /newRefunded > freshCap\.productCap \+ 0\.0001[\s\S]*?REFUND_AMOUNT_EXCEEDS_REFUNDABLE/);
  assert.match(src, /REFUND_ORDER_ALREADY_REFUNDED/);
  // External rollback branch must include CAS guard .eq("refunded_amount", newRefunded)
  assert.match(
    src,
    /if \(insertRefundErr \|\| !insertedRefund\)[\s\S]*?\.eq\("id", orderId\)\s*\.eq\("refunded_amount", newRefunded\)/
  );

  // Runtime test of external rollback CAS guard
  const eqCallsOnOrderRollback = [];
  let orderUpdateCount = 0;
  const fakeService = {
    from(table) {
      if (table === "orders") {
        let isUpdate = false;
        const currentEqs = [];
        const chain = {
          select: () => chain,
          eq: (c, v) => {
            currentEqs.push([c, v]);
            return chain;
          },
          update: () => {
            isUpdate = true;
            orderUpdateCount += 1;
            return chain;
          },
          maybeSingle: async () => {
            if (!isUpdate) {
              return {
                data: {
                  id: "00000000-0000-4000-8000-000000000222",
                  order_no: "JL-EXT-1",
                  user_id: "u-1",
                  status: "delivered",
                  payment_status: "paid",
                  payment_method: "alipay",
                  total_amount: 100,
                  addon_amount: 0,
                  refunded_amount: 0,
                  refund_status: "none",
                  currency: "CNY",
                },
                error: null,
              };
            }
            if (orderUpdateCount === 2) {
              eqCallsOnOrderRollback.push(...currentEqs);
            }
            return { data: { id: "00000000-0000-4000-8000-000000000222" }, error: null };
          },
        };
        return chain;
      }
      if (table === "refund_requests") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          limit: async () => ({ data: [], error: null }),
          maybeSingle: async () => ({ data: null, error: null }),
          insert: () => ({
            select: () => ({
              single: async () => ({ data: null, error: { message: "simulated insert failure" } }),
            }),
          }),
        };
        return chain;
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
      };
    },
  };

  const refundRoute = loadTs("app/api/admin/orders/[orderId]/refund/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/admin/api-auth": {
      requireApiSuperAdmin: async () => ({
        ok: true,
        user: { id: "super-1", email: "super@jianlian.shop" },
        supabase: fakeService,
      }),
    },
    "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => ({ ok: true }) },
    "@/lib/admin/dashboard-summary-cache": { invalidateDashboardSummaryCache: () => {} },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      getAdminRateLimitKey: (id, scope) => `${scope}:${id}`,
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
  });

  const res = await refundRoute.POST(
    new Request("http://localhost/api/admin/orders/00000000-0000-4000-8000-000000000222/refund", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        refundMethod: "external",
        amount: 40,
        reason: "manual external refund test",
        requestId: "req-ext-rollback-1",
      }),
    }),
    { params: Promise.resolve({ orderId: "00000000-0000-4000-8000-000000000222" }) }
  );
  assert.equal(res.status, 500);
  assert.ok(
    eqCallsOnOrderRollback.some(([c, v]) => c === "refunded_amount" && v === 40),
    "external rollback must guard orders update with .eq('refunded_amount', newRefunded)"
  );
});

// ============================================================================
// [P1-4] White-label leakage seals (4 holes)
// ============================================================================
test("[P1-4] seals delivery_error customer leakage, colon SKU prefixes, hidden catalog carriers, and receipt upstream terms", async () => {
  // 1) Customer delivery_error sanitization preserves internal TG message but scrubs buyer response
  let capturedTelegramDeliveryError = null;
  const fakeService = {
    rpc: async (fn) => {
      if (fn === "pay_order_with_balance") {
        return {
          data: { ok: true, idempotent: false, orderId: "ord-b1", orderNo: "JL-B1", paymentStatus: "paid", status: "paid", transactionNo: "TX-1" },
          error: null,
        };
      }
      return { data: null, error: null };
    },
  };
  const deliverySvc = loadTs("lib/delivery/delivery-service.ts", {
    "@/lib/providers/core/supplier-router": { fulfillSupplierOrderWithSupabase: async () => ({}) },
    "@/lib/providers/core/post-order-stock-refresh": { refreshSupplierStockForOrder: async () => [] },
    "@/lib/email/order-delivery-email": { sendOrderDeliveryEmail: async () => {} },
    "@/lib/notifications/telegram": { checkAndNotifyTelegramLowStockForOrder: async () => {} },
    "@/lib/security/auto-delivery-circuit-breaker": { enforceAutoDeliveryCircuitBreaker: async () => ({ allowed: true }) },
  });

  const bitrefillErr = new Error("Bitrefill 上游账户余额不足，请补充余额后重试自动发货");
  const customerSafe = deliverySvc.sanitizeDeliveryErrorForCustomer(bitrefillErr);
  assert.doesNotMatch(customerSafe, /bitrefill|上游|余额不足|供应商|后台/i);
  assert.match(customerSafe, /人工|客服/);

  const balanceSvc = loadTs("lib/orders/balance-payment-service.ts", {
    "@/lib/delivery/delivery-service": {
      deliverDigitalOrder: async () => {
        throw bitrefillErr;
      },
      getDeliveryErrorMessage: deliverySvc.getDeliveryErrorMessage,
      sanitizeDeliveryErrorForCustomer: deliverySvc.sanitizeDeliveryErrorForCustomer,
    },
    "@/lib/promotion/referral-commission-service": { syncOrderReferralCommissionSafe: async () => {} },
    "@/lib/notifications/telegram": {
      notifyTelegramPaymentSuccessByBusiness: async (evt) => {
        capturedTelegramDeliveryError = evt.deliveryError;
      },
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
  });

  const payRes = await balanceSvc.payOrderWithBalance({ orderId: "ord-b1", userId: "u-1" }, fakeService);
  assert.match(capturedTelegramDeliveryError, /Bitrefill 上游账户余额不足/);
  assert.doesNotMatch(payRes.deliveryError ?? "", /bitrefill|上游|余额不足|供应商|后台/i);

  // 2) public-slug.mjs colon boundaries + daju/fivemail/5mail/simcardhome/sch prefixes
  assert.equal(sanitizePublicSkuCode("fivemail:openai"), "JL-openai");
  assert.equal(sanitizePublicSkuCode("5mail:google"), "JL-google");
  assert.equal(sanitizePublicSkuCode("daju:netflix-1m"), "JL-netflix-1m");
  assert.equal(sanitizePublicSkuCode("simcardhome:181"), "JL-181");
  assert.equal(sanitizePublicSkuCode("sch-41-sim"), "JL-41-sim");
  assert.equal(sanitizePublicSkuCode("prod:fivemail:gmail"), "prod-gmail");
  assert.equal(toPublicProductSlug("daju-apple-us"), "apple-us");
  assert.equal(toPublicProductSlug("fivemail-gmail"), "gmail");
  assert.equal(toPublicProductSlug("5mail-outlook"), "outlook");
  assert.equal(toPublicProductSlug("simcardhome-uk"), "uk");
  assert.equal(toPublicProductSlug("sch-181-sim"), "181-sim");
  assert.ok(getDbProductSlugCandidates("181-sim").includes("sch-181-sim"));
  assert.doesNotMatch(toPublicMerchantSku("fivemail:openai", "id"), /fivemail/i);

  // 3) /api/catalog/products/[identifier] hides internal carrier slugs & hidden_from_standard_catalog metadata -> 404
  const makeCatalogDetailRoute = ({ slug, metadata }) => {
    const fakeSb = {
      from(table) {
        const chain = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          limit: () => chain,
          order: () => chain,
          maybeSingle: async () => {
            if (table === "products") {
              return {
                data: {
                  id: "00000000-0000-4000-8000-000000000333",
                  category_id: "cat-1",
                  name: "Internal Carrier",
                  slug,
                  status: "active",
                  price: 1,
                  stock: 10,
                  metadata,
                },
                error: null,
              };
            }
            return { data: null, error: null };
          },
          then: (resolve) => {
            if (table === "categories") {
              return Promise.resolve({
                data: [{ id: "cat-1", parent_id: null, level: 1, is_active: true, name: "Tools", slug: "tools" }],
                error: null,
              }).then(resolve);
            }
            return Promise.resolve({ data: [], error: null }).then(resolve);
          },
        };
        return chain;
      },
    };
    return loadTs("app/api/catalog/products/[identifier]/route.ts", {
      "next/server": { NextResponse: FakeNextResponse },
      "@/lib/supabase/server": { getSupabaseServerClient: () => fakeSb },
      "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeSb },
      "@/lib/dev/public-storefront-mirror": { isDevPublicMirrorEnabled: () => false },
      "@/lib/security/rate-limit": {
        checkRateLimit: () => ({ allowed: true }),
        getRequestSourceKey: () => "src:test",
      },
    });
  };

  const carrierSlugRes = await makeCatalogDetailRoute({ slug: "api-otp-gmail-service", metadata: {} }).GET(
    new Request("http://localhost/api/catalog/products/api-otp-gmail-service"),
    { params: Promise.resolve({ identifier: "api-otp-gmail-service" }) }
  );
  assert.equal(carrierSlugRes.status, 404);

  const hiddenMetaRes = await makeCatalogDetailRoute({
    slug: "custom-hidden-carrier",
    metadata: { hidden_from_standard_catalog: true },
  }).GET(
    new Request("http://localhost/api/catalog/products/custom-hidden-carrier"),
    { params: Promise.resolve({ identifier: "custom-hidden-carrier" }) }
  );
  assert.equal(hiddenMetaRes.status, 404);

  // 4) white-label-receipt.mjs strips 跨境之源, simcardhome, SIM卡之家, sch-, snpay, 德云付, liuhaoyi, 六号易 & underscore-joined tokens
  const dirtyName = normalizeReceiptItemNameToEnglish(
    "跨境之源 SIM 卡之家 simcardhome simcardhome_hk Bitrefill_US sch-41-sim snpay 德云付 liuhaoyi 六号易 专属数字包",
    "标准版",
    "sch-41-sim"
  );
  assert.doesNotMatch(dirtyName, /跨境之源|simcardhome|bitrefill|SIM\s*卡之家|sch-|snpay|德云付|liuhaoyi|六号易/i);
  const receipt = buildWhiteLabelReceipt({
    order_no: "JL-WL-99",
    status: "delivered",
    payment_status: "paid",
    payment_method: "alipay",
    total_amount: 99,
    currency: "CNY",
    customer_email: "buyer@example.com",
    order_items: [
      {
        product_name: "跨境之源 SIM卡之家 德云付 六号易 simcardhome_hk Bitrefill_US 香港流量卡",
        product_slug: "sch-41-sim",
        sku_title: "simcardhome snpay liuhaoyi 30天",
        quantity: 1,
        unit_price: 99,
        line_total: 99,
      },
    ],
  });
  const text = formatWhiteLabelReceiptPlainText(receipt);
  assert.doesNotMatch(text, /跨境之源|simcardhome|bitrefill|SIM\s*卡之家|sch-|snpay|德云付|liuhaoyi|六号易/i);

  // 5) [R1-P1-4] B2B catalog sanitizer scrubs sch/simcardhome/FVM/fivemail/5mail/daju/SIM卡之家/跨境之源/snpay/德云付/liuhaoyi/六号易
  assert.equal(hasUpstreamSlugPrefix("sch-181-sim"), true);
  assert.equal(hasUpstreamSlugPrefix("fvm-openai"), true);
  assert.equal(hasUpstreamSlugPrefix("simcardhome-hk"), true);
  assert.equal(sanitizeB2bSlug("sch-181-sim"), "181-sim");
  assert.equal(sanitizeB2bSlug("fvm-openai"), "openai");
  assert.equal(sanitizeB2bSlug("simcardhome-hk-esim"), "hk-esim");
  assert.equal(sanitizeB2bSkuCode("SCH-181-SIM"), "JL-181-SIM");
  assert.equal(sanitizeB2bSkuCode("FVM-OPENAI"), "JL-OPENAI");
  assert.equal(sanitizeB2bSkuCode("PROD-SCH_181"), "PROD-JL181");
  assert.equal(sanitizeB2bSkuCode("fivemail:openai"), "JL-openai");
  assert.equal(sanitizeB2bSkuCode("simcardhome_hk"), "JL-hk");
  const cleanB2bDesc = sanitizeB2bText(
    "SIM卡之家 跨境之源 snpay 德云付 liuhaoyi 六号易 simcardhome_hk Bitrefill_US BFR_001 sch-181-sim SCH_181 FVM-OPENAI FVM_OPENAI 全球流量卡"
  );
  assert.doesNotMatch(
    cleanB2bDesc ?? "",
    /simcardhome|SIM\s*卡之家|跨境之源|snpay|德云付|liuhaoyi|六号易|bitrefill|bfr|sch[-_:]|fvm[-_:]/i
  );
  assert.doesNotMatch(cleanB2bDesc ?? "", /(?:^|\s)_(?:hk|US|001)\b/, "must strip stray leading underscores after prefix removal");
  assert.match(cleanB2bDesc ?? "", /\bhk\b/);
  assert.match(cleanB2bDesc ?? "", /全球流量卡/);
});

// ============================================================================
// [P1-5] /api/order-query/bind enforces paid-only, blocks in-flight sessions, & migrates all asset tables
// ============================================================================
test("[P1-5] /api/order-query/bind rejects unpaid/in-flight orders and migrates all 10 asset tables with NULL-owner compat when RPC is not yet deployed", async () => {
  const token = "secret-query-token-2026";
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const guestUuid = "00000000-0000-4000-8000-000000000999";

  const makeBindScenario = ({
    orderOverrides = {},
    inFlightPayment = false,
    inFlightRefund = false,
    rpcAvailable = false,
    ownerUser = { id: guestUuid, email: "guest_0123456789abcdef@guest.jianlian.shop", app_metadata: { is_guest: true } },
    ownerProfile = { role: "user", email: "guest_0123456789abcdef@guest.jianlian.shop" },
    targetProfile = { id: "formal-user-1", account_status: "active" },
  }) => {
    const updatedTables = [];
    const fakeService = {
      auth: {
        admin: {
          getUserById: async () => ({
            data: { user: ownerUser },
          }),
        },
      },
      rpc: async (fn, args) => {
        if (fn === "atomic_bind_guest_order") {
          if (rpcAvailable) {
            return { data: { ok: true, order_no: "JL-BIND-1", migrated_from_guest: true }, error: null };
          }
          return { data: null, error: { code: "PGRST202", message: "Could not find the function public.atomic_bind_guest_order" } };
        }
        throw new Error(`unexpected rpc ${fn} ${JSON.stringify(args)}`);
      },
      from(table) {
        let mode = "select";
        const eqs = [];
        const chain = {
          select: () => chain,
          update: (patch) => {
            mode = "update";
            updatedTables.push({ table, patch, eqs });
            return chain;
          },
          eq: (c, v) => {
            eqs.push([c, v]);
            return chain;
          },
          or: (expr) => {
            eqs.push(["or", expr]);
            return chain;
          },
          is: (c, v) => {
            eqs.push(["is", c, v]);
            return chain;
          },
          in: () => chain,
          limit: async () => {
            if (table === "payment_sessions") return { data: inFlightPayment ? [{ id: "ps-1" }] : [], error: null };
            if (table === "refund_requests") return { data: inFlightRefund ? [{ id: "rr-1" }] : [], error: null };
            return { data: [], error: null };
          },
          maybeSingle: async () => {
            if (table === "profiles" && mode === "select") {
              const idFilter = eqs.find(([c]) => c === "id")?.[1];
              if (idFilter === "formal-user-1") {
                return { data: targetProfile, error: null };
              }
              return { data: ownerProfile, error: null };
            }
            if (table === "orders" && mode === "select") {
              return {
                data: {
                  id: "ord-bind-1",
                  user_id: guestUuid,
                  order_no: "JL-BIND-1",
                  status: "delivered",
                  payment_status: "paid",
                  paid_at: "2026-12-23T01:00:00Z",
                  order_query_token_hash: tokenHash,
                  order_query_token_expires_at: "2099-01-01T00:00:00Z",
                  order_query_token_revoked_at: null,
                  ...orderOverrides,
                },
                error: null,
              };
            }
            return { data: { id: "ord-bind-1" }, error: null };
          },
          then: (resolve) => Promise.resolve({ error: null }).then(resolve),
        };
        return chain;
      },
    };

    const route = loadTs("app/api/order-query/bind/route.ts", {
      "next/server": { NextResponse: FakeNextResponse },
      "@/lib/supabase/server": {
        hasSupabaseServerConfig: () => true,
        getSupabaseServerClient: () => ({
          auth: {
            getUser: async () => ({
              data: { user: { id: "formal-user-1", email: "buyer@example.com" } },
              error: null,
            }),
          },
        }),
      },
      "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
      "@/lib/security/rate-limit": {
        checkRateLimit: () => ({ allowed: true }),
        getUserRateLimitKey: (id, scope) => `${scope}:${id}`,
        readBoundedJsonBody: async (req) => ({ ok: true, data: await req.json() }),
      },
    });
    return { route, updatedTables };
  };

  const makeReq = () =>
    new Request("http://localhost/api/order-query/bind", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ orderNo: "JL-BIND-1", queryToken: token, confirm: true }),
    });

  // 1) Unpaid order rejected with 409
  const unpaid = makeBindScenario({ orderOverrides: { status: "pending_payment", payment_status: "unpaid", paid_at: null } });
  assert.equal((await unpaid.route.POST(makeReq())).status, 409);

  // 2) Order with in-flight payment session rejected with 409
  const activePay = makeBindScenario({ inFlightPayment: true });
  assert.equal((await activePay.route.POST(makeReq())).status, 409);

  // 3) Order with in-flight refund request rejected with 409
  const activeRefund = makeBindScenario({ inFlightRefund: true });
  assert.equal((await activeRefund.route.POST(makeReq())).status, 409);

  // 3b) [R1-P1-3] Reject forged client-mutable user_metadata.is_guest, non-user source role, and inactive target account even in fallback mode
  const forgedUserMeta = makeBindScenario({
    ownerUser: { id: guestUuid, email: "victim@example.com", app_metadata: {}, user_metadata: { is_guest: true } },
    ownerProfile: { role: "user", email: "victim@example.com" },
  });
  assert.equal((await forgedUserMeta.route.POST(makeReq())).status, 403);

  const adminSource = makeBindScenario({
    ownerProfile: { role: "admin", email: "guest_0123456789abcdef@guest.jianlian.shop" },
  });
  assert.equal((await adminSource.route.POST(makeReq())).status, 403);

  const disabledTarget = makeBindScenario({
    targetProfile: { id: "formal-user-1", account_status: "disabled" },
  });
  const disabledTargetRes = await disabledTarget.route.POST(makeReq());
  assert.equal(disabledTargetRes.status, 403);
  assert.equal((await disabledTargetRes.json()).code, "ACCOUNT_INACTIVE");

  // 4) Fallback multi-table migration updates orders + all 10 dependent tables scoped strictly to guestUuid or NULL
  const fallback = makeBindScenario({ rpcAvailable: false });
  const okRes = await fallback.route.POST(makeReq());
  assert.equal(okRes.status, 200);
  const migratedSet = new Set(fallback.updatedTables.map((u) => u.table));
  for (const requiredTable of [
    "orders",
    "order_deliveries",
    "order_payments",
    "payment_sessions",
    "refund_requests",
    "api_otp_mailboxes",
    "temp_phone_activations",
    "coupon_redemptions",
    "support_tickets",
    "order_agreement_acceptances",
    "order_evidence_events",
  ]) {
    assert.ok(migratedSet.has(requiredTable), `fallback bind must migrate ${requiredTable}`);
  }
  for (const entry of fallback.updatedTables) {
    if (entry.table === "orders") {
      assert.ok(entry.eqs.some(([c, v]) => c === "user_id" && v === guestUuid));
    } else {
      assert.ok(
        entry.eqs.some(([c, v]) => c === "or" && v === `user_id.eq.${guestUuid},user_id.is.null`),
        `migration on ${entry.table} must scope to original guest or NULL`
      );
    }
  }

  // 5) [R1-P1-3] Migration SQL OWASP contract check
  const bindSql = readRel("supabase/migrations/20261223160500_atomic_bind_guest_order.sql");
  assert.match(bindSql, /set local lock_timeout = '5s'/);
  assert.match(bindSql, /set local statement_timeout = '30s'/);
  assert.match(bindSql, /create or replace function public\.atomic_bind_guest_order/);
  assert.match(bindSql, /security definer/);
  assert.match(bindSql, /set search_path = pg_catalog, public/);
  assert.match(bindSql, /coalesce\(p\.role, 'user'\) = 'user'/);
  assert.match(bindSql, /public\.admin_users/);
  assert.match(bindSql, /BIND_GUEST_ORDER_TARGET_INACTIVE/);
  assert.match(bindSql, /%@guest\.jianlian\.shop/);
  assert.doesNotMatch(bindSql, /%@guest\.%/, "must restrict synthetic email suffix strictly to @guest.jianlian.shop");
  const bindSqlWithoutComments = bindSql.replace(/--[^\n]*/g, "");
  assert.doesNotMatch(
    bindSqlWithoutComments,
    /raw_user_meta_data/,
    "entire atomic_bind_guest_order migration SQL (excluding comments) must NEVER trust client-mutable raw_user_meta_data"
  );
  assert.match(bindSql, /revoke all on function public\.atomic_bind_guest_order\(uuid, uuid, text, uuid\)\s*from public, anon, authenticated;/);
  assert.match(bindSql, /grant execute on function public\.atomic_bind_guest_order\(uuid, uuid, text, uuid\)\s*to service_role;/);
});

// ============================================================================
// [P2-1] behavior_events buffered, deduplicated, and strictly rate-limited
// ============================================================================
test("[P2-1] behavior_events uses bounded in-memory dedup/batch buffer and tightened rate limit", async () => {
  const { createBehaviorEventBuffer } = loadTs("lib/analytics/page-view-buffer.ts");
  const batches = [];
  const buf = createBehaviorEventBuffer({
    duplicateWindowMs: 5000,
    flushBatchSize: 3,
    flushIntervalMs: 12_000,
    writeBatch: async (rows) => {
      batches.push(rows);
      return { error: null };
    },
  });

  const t0 = 1_700_000_000_000;
  const ev = {
    visitor_key: "anon:" + "a".repeat(64),
    session_key: "b".repeat(64),
    kind: "click",
    product_id: "00000000-0000-4000-8000-000000000444",
    sku_id: null,
  };

  assert.equal(buf.enqueue(ev, t0).duplicate, false);
  assert.equal(buf.enqueue(ev, t0 + 1000).duplicate, true, "duplicate within 5s window must be suppressed");
  assert.equal(buf.enqueue({ ...ev, kind: "detail" }, t0 + 1500).duplicate, false);
  assert.equal(buf.enqueue({ ...ev, kind: "buy" }, t0 + 2000).flushed, true, "batch size 3 triggers flush");
  await buf.flush();
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 3);

  const pvRouteSrc = readRel("app/api/analytics/page-view/route.ts");
  assert.match(pvRouteSrc, /analytics_behavior_event/);
  assert.match(pvRouteSrc, /behaviorEventBuffer\.enqueue/);
  assert.doesNotMatch(pvRouteSrc, /await service\s*\.from\("behavior_events"\)\s*\.insert\(/);
});

// ============================================================================
// [P2-2] Coupons summary reports truncation & caches stats to avoid redundant scans
// ============================================================================
test("[P2-2] GET /api/admin/coupons reports exact total & truncated flag and caches global stats across page requests", async () => {
  let couponStatsScans = 0;
  const fakeService = {
    from(table) {
      let selectOpts = null;
      let selectCols = "";
      const chain = {
        select(cols, opts) {
          selectCols = cols;
          selectOpts = opts ?? null;
          return chain;
        },
        eq: () => chain,
        in: () => chain,
        or: () => chain,
        order: () => chain,
        range: async () => ({ data: [], count: 6000, error: null }),
        limit: async () => {
          if (table === "coupons" && selectCols.includes("used_count")) {
            couponStatsScans += 1;
            return {
              data: [{ status: "active", discount_amount: 10, used_count: 1, batch_label: "B1" }],
              count: 6000,
              error: null,
            };
          }
          if (table === "coupon_redemptions") {
            return {
              data: [{ discount_amount: 10 }],
              count: 1,
              error: null,
            };
          }
          return { data: [], count: 0, error: null };
        },
      };
      return chain;
    },
  };

  const couponsRoute = loadTs("app/api/admin/coupons/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/admin/api-auth": {
      requireApiAdmin: async () => ({ ok: true, user: { id: "admin-1" }, supabase: fakeService }),
      requireApiSuperAdmin: async () => ({ ok: true, user: { id: "super-1" }, supabase: fakeService }),
    },
    "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => ({ ok: true }) },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
  });

  const res1 = await couponsRoute.GET(new Request("http://localhost/api/admin/coupons?page=1"));
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assert.equal(body1.truncated, true);
  assert.equal(body1.summary.truncated, true);
  assert.equal(body1.summary.couponsTruncated, true);
  assert.equal(body1.summary.total, 6000);
  assert.equal(couponStatsScans, 1);

  // Page 2 reuses cached stats snapshot -> zero extra full-table stats scans
  const res2 = await couponsRoute.GET(new Request("http://localhost/api/admin/coupons?page=2"));
  assert.equal(res2.status, 200);
  assert.equal(couponStatsScans, 1);
});

// ============================================================================
// [R1-P1-2 & R1-P2-5 & R1-P2-6] Red-team R1 follow-up hardening tests
// ============================================================================
test("[R1-P1-2] POST /api/analytics/page-view prevents empty-string & NULL payment_error batch poisoning", async () => {
  const enqueuedRows = [];
  const pvRoute = loadTs("app/api/analytics/page-view/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/analytics/page-view-buffer": {
      createPageViewBuffer: () => ({ enqueue: () => ({ duplicate: false, flushed: false }) }),
      createBehaviorEventBuffer: () => ({
        enqueue: (row) => {
          enqueuedRows.push(row);
          return { duplicate: false, flushed: false };
        },
      }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => ({}) },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      getRequestSourceKey: () => "src:test",
    },
  });

  const makePost = (payload) => {
    const raw = JSON.stringify({
      visitorKey: "00000000-0000-4000-8000-000000000111",
      sessionKey: "00000000-0000-4000-8000-000000000222",
      path: "/products/all",
      ...payload,
    });
    return pvRoute.POST(
      new Request("http://localhost/api/analytics/page-view", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(raw)),
          "sec-fetch-site": "same-origin",
          "user-agent": "Mozilla/5.0 Chrome/125.0",
        },
        body: raw,
      })
    );
  };

  // 1) payment_error without product (null or "") MUST NOT enqueue into batch (prevents 23514 poison)
  const peNull = await makePost({ kind: "payment_error", product: null, sku: "" });
  assert.equal(peNull.status, 202);
  assert.equal((await peNull.json()).reason, "missing_product_id");

  const peEmpty = await makePost({ kind: "payment_error", product: "   ", sku: "" });
  assert.equal(peEmpty.status, 202);
  assert.equal(enqueuedRows.length, 0);

  // 2) click with empty string product/sku rejected with 400 and never enqueued
  assert.equal((await makePost({ kind: "click", product: "", sku: "" })).status, 400);
  assert.equal((await makePost({ kind: "click", product: 12345 })).status, 400);
  assert.equal((await makePost({ kind: "search", product: "00000000-0000-4000-8000-000000000444" })).status, 400);
  assert.equal(enqueuedRows.length, 0);

  // 3) Valid search with "" normalized to null, and valid payment_error with UUID + "" sku normalized to null (zero "" ever queued)
  assert.equal((await makePost({ kind: "search", product: "", sku: "" })).status, 202);
  assert.equal(
    (await makePost({ kind: "payment_error", product: "00000000-0000-4000-8000-000000000444", sku: "   " })).status,
    202
  );
  assert.equal(enqueuedRows.length, 2);
  assert.equal(enqueuedRows[0].product_id, null);
  assert.equal(enqueuedRows[0].sku_id, null);
  assert.equal(enqueuedRows[1].product_id, "00000000-0000-4000-8000-000000000444");
  assert.equal(enqueuedRows[1].sku_id, null);
});

test("[R1-P2-5 & R1-P2-6] agents approval reactivates disabled matching whitelist rows, and coupons cache does not poison transient DB errors", async () => {
  // 1) [R1-P2-5] Re-approving a rejected application reactivates existing disabled IP whitelist row
  const reactivatedIds = [];
  let approvalEmailArgs = null;
  const fakeAgentService = {
    from(table) {
      if (table === "agent_applications") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: "app-reapprove",
                  user_id: "u-reapprove",
                  email: "reapprove@example.com",
                  merchant_name: "Reapprove Co",
                  server_ips: ["8.8.8.8"],
                  status: "rejected",
                  app_id: "MCH_REAPPROVE",
                  app_secret_hash: null,
                  app_secret_prefix: null,
                  reviewed_by: null,
                  reviewed_at: null,
                },
                error: null,
              }),
              eq: () => ({
                neq: () => ({
                  limit: async () => ({ data: [], error: null }),
                }),
              }),
            }),
          }),
          update: () => ({
            eq: () => ({
              in: () => ({
                select: async () => ({ data: [{ id: "app-reapprove" }], error: null }),
              }),
              eq: async () => ({ error: null }),
            }),
          }),
        };
      }
      if (table === "agent_ip_whitelists") {
        return {
          select: () => ({
            eq: async () => ({
              data: [{ id: "wl-disabled-1", ip: "8.8.8.8", status: "disabled" }],
              error: null,
            }),
          }),
          update: () => ({
            in: async (_col, ids) => {
              reactivatedIds.push(...ids);
              return { error: null };
            },
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  };

  const agentsRoute = loadTs("app/api/admin/agents/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => ({ ok: true }) },
    "@/lib/auth/require-admin": {
      getServerSuperAdminContext: async () => ({
        ok: true,
        user: { id: "super-1", email: "super@jianlian.shop" },
        supabase: fakeAgentService,
      }),
      getServerAdminContext: async () => ({ ok: false }),
      adminAuthErrorResponse: () => FakeNextResponse.json({ error: "denied" }, { status: 403 }),
    },
    "@/lib/email/agent-approval-email": {
      sendAgentApprovalEmail: async (args) => {
        approvalEmailArgs = args;
        return { sent: true };
      },
    },
    "@/lib/security/rate-limit": { enforceAdminWriteGuard: () => null },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeAgentService },
  });

  const reapproveRes = await agentsRoute.POST(
    new Request("http://localhost/api/admin/agents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "approve", id: "app-reapprove" }),
    })
  );
  assert.equal(reapproveRes.status, 200);
  assert.deepEqual(reactivatedIds, ["wl-disabled-1"]);
  assert.equal(approvalEmailArgs?.whitelistedIpCount, 1);

  // 2) [R1-P2-6] Transient DB error during coupon stats fetch returns 500 and is NOT cached
  let statsAttempt = 0;
  const flakyCouponsService = {
    from(table) {
      let cols = "";
      const chain = {
        select(c) {
          cols = c;
          return chain;
        },
        eq: () => chain,
        order: () => chain,
        range: async () => ({ data: [], count: 5, error: null }),
        limit: async () => {
          if (table === "coupons" && cols.includes("used_count")) {
            statsAttempt += 1;
            if (statsAttempt === 1) {
              return { data: null, count: null, error: { code: "57014", message: "statement timeout" } };
            }
            return {
              data: [{ status: "active", discount_amount: 20, used_count: 2, batch_label: "B2" }],
              count: 5,
              error: null,
            };
          }
          return { data: [{ discount_amount: 40 }], count: 2, error: null };
        },
      };
      return chain;
    },
  };

  const flakyCouponsRoute = loadTs("app/api/admin/coupons/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/admin/api-auth": {
      requireApiAdmin: async () => ({ ok: true, user: { id: "admin-1" }, supabase: flakyCouponsService }),
      requireApiSuperAdmin: async () => ({ ok: true, user: { id: "super-1" }, supabase: flakyCouponsService }),
    },
    "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => ({ ok: true }) },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => flakyCouponsService },
  });

  const firstRes = await flakyCouponsRoute.GET(new Request("http://localhost/api/admin/coupons"));
  assert.equal(firstRes.status, 500);
  const secondRes = await flakyCouponsRoute.GET(new Request("http://localhost/api/admin/coupons"));
  assert.equal(secondRes.status, 200);
  const secondBody = await secondRes.json();
  assert.equal(secondBody.summary.total, 5);
  assert.equal(secondBody.summary.totalDiscountGranted, 40);
  assert.equal(statsAttempt, 2, "failed stats read must not be cached");
});
