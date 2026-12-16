import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID, timingSafeEqual } from "node:crypto";
import path from "node:path";
import ts from "typescript";

import {
  ONLINE_CNY_ADMIN_OVERRIDE_MAXIMUM,
  ONLINE_CNY_MAXIMUM,
  calculateSiteFeeBreakdown,
  isOnlineCnyOverLimit,
  isStrictPositiveCny,
  maxApiPayableForChannel,
  onlineOrderPrincipal,
} from "../../lib/payments/online-payment-policy.mjs";
import {
  LIUHAOYI_MAX_PAYMENT_CENTS,
  assertLiuhaoyiPaymentAmount,
  cnyToMinorUnits,
} from "../../lib/payments/liuhaoyi-limits.mjs";
import {
  PAYMENT_CHANNEL_PROVIDER_CONTRACT,
  getAdminPaymentProviderOptions,
} from "../../lib/payments/manual-channel-readiness.mjs";
import { runSnpayReconciliationWatcher } from "../../lib/payments/snpay-reconciliation-watcher.mjs";

const ROOT = process.cwd();
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

function loadTs(relPath, imports = {}) {
  const compiled = ts.transpileModule(read(relPath), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", compiled)((name) => {
    if (name === "server-only") return {};
    if (name === "node:crypto") return { randomUUID, timingSafeEqual };
    if (Object.hasOwn(imports, name)) return imports[name];
    throw new Error(`UNEXPECTED_IMPORT:${name}`);
  }, mod, mod.exports);
  return mod.exports;
}

test("channels.ts aligns alipay/wechat static defaults to snpay, removes binance_pay placeholder, and keeps historical labels", () => {
  const channelsMod = loadTs("lib/payments/channels.ts", {
    "@/lib/i18n/money": { formatCurrency: String },
  });
  const list = channelsMod.getPublicPaymentChannels();
  const codes = list.map((c) => c.code);
  assert.equal(codes.includes("binance_pay"), false);
  assert.equal(channelsMod.getPaymentChannel("binance_pay"), null);

  const alipay = channelsMod.getPaymentChannel("alipay");
  const wechat = channelsMod.getPaymentChannel("wechat");
  assert.equal(alipay?.provider, "snpay");
  assert.equal(wechat?.provider, "snpay");
  assert.equal(wechat?.fee_rate, 0.015);
  assert.equal(wechat?.feeRate, 0.015);

  assert.equal(PAYMENT_CHANNEL_PROVIDER_CONTRACT.alipay, "snpay");
  assert.equal(PAYMENT_CHANNEL_PROVIDER_CONTRACT.wechat, "snpay");
  assert.deepEqual(getAdminPaymentProviderOptions("alipay"), ["snpay"]);
  assert.deepEqual(getAdminPaymentProviderOptions("wechat"), ["snpay"]);

  // Historical read-only mappings remain intact.
  const methodsSrc = read("lib/payments/payment-methods.ts");
  assert.match(methodsSrc, /DEPRECATED_PAYMENT_PROVIDERS = \["liuhaoyi", "binance"\]/);
  assert.match(methodsSrc, /code: "binance_pay"[\s\S]*label: "币安支付"/);
  assert.match(read("lib/payments/recharge-utils.ts"), /binance_pay:\s*"币安转账"/);
  assert.match(read("components/admin/reports/AdminReportsWorkspace.tsx"), /binance_pay:\s*"币安转账"/);
});

test("providers.ts blocks new payments for liuhaoyi/binance while preserving historical session lookup", () => {
  const fakeLiuhaoyi = { createPayment: async () => ({}), queryPayment: async () => ({ paid: true }) };
  const fakeSnpay = { createPayment: async () => ({}), queryPayment: async () => ({ paid: true }) };
  const providersMod = loadTs("lib/payments/providers.ts", {
    "@/lib/payments/providers/liuhaoyi": { liuhaoyiProvider: fakeLiuhaoyi },
    "@/lib/payments/providers/snpay": { snpayProvider: fakeSnpay },
  });

  assert.equal(providersMod.providerCapabilities.liuhaoyi.supportsCreate, false);
  assert.equal(providersMod.providerCapabilities.liuhaoyi.supportsQuery, true);
  assert.equal(providersMod.providerCapabilities.liuhaoyi.supportsCallback, true);
  assert.equal(providersMod.providerCapabilities.snpay.maximumAmount, 2100);

  assert.throws(
    () => providersMod.resolveProviderForNewPayment({ provider: "liuhaoyi" }),
    (err) => err?.code === "PROVIDER_DEPRECATED"
  );
  assert.throws(
    () => providersMod.resolveProviderForNewPayment({ provider: "binance" }),
    (err) => err?.code === "PROVIDER_DEPRECATED"
  );
  assert.equal(providersMod.resolveProviderForNewPayment({ provider: "snpay" }), fakeSnpay);
  // Historical sessions remain pinned to liuhaoyi for read-only/callback/reconciliation.
  assert.equal(providersMod.resolveProviderForExistingSession({ provider: "liuhaoyi" }), fakeLiuhaoyi);
});

test("online-payment-policy & liuhaoyi-limits reject numeric precision drift without regressing ¥1000/¥2000/¥2100 caps", () => {
  assert.equal(ONLINE_CNY_MAXIMUM, 1000);
  assert.equal(ONLINE_CNY_ADMIN_OVERRIDE_MAXIMUM, 2000);
  assert.equal(LIUHAOYI_MAX_PAYMENT_CENTS, 100000n);
  assert.equal(maxApiPayableForChannel("alipay_invoice", 2000), 2100);
  assert.equal(maxApiPayableForChannel("wechat", 1000), 1015);

  // Over-precision numbers must NEVER be silently rounded via toFixed(2).
  assert.equal(calculateSiteFeeBreakdown(1.001, 0.05), null);
  assert.equal(calculateSiteFeeBreakdown(1000.004, 0), null);
  assert.equal(isStrictPositiveCny(1.001), false);
  assert.equal(onlineOrderPrincipal(1.001, 2), null);
  assert.equal(onlineOrderPrincipal(" 10.50 ", 2), "21.00");
  assert.equal(cnyToMinorUnits(1.001), null);
  assert.throws(() => assertLiuhaoyiPaymentAmount(1.001), /两位小数/);

  // Valid boundary values stay accepted under current ¥1000/¥2000 policy.
  assert.equal(isOnlineCnyOverLimit(1000), false);
  assert.equal(isOnlineCnyOverLimit(1000.01), true);
  assert.equal(assertLiuhaoyiPaymentAmount(1000), "1000.00");
  assert.equal(calculateSiteFeeBreakdown(100, 0.015)?.apiPayable, "101.50");
});

test("SNPay reconciliation watcher queries and dispatches alipay_invoice sessions", async () => {
  const now = Date.parse("2026-12-16T04:00:00Z");
  const invoiceSession = {
    id: "10000000-0000-4000-8000-000000000099",
    session_no: "PS-INV-001",
    business_type: "order",
    channel_code: "alipay_invoice",
    provider: "snpay",
    provider_order_no: "SN-INV-001",
    currency: "CNY",
    payable_amount: 105,
    status: "pending",
    created_at: "2026-12-16T03:50:00Z",
    expires_at: "2026-12-16T04:15:00Z",
    last_synced_at: null,
  };
  let seenChannelFilter = null;
  let dispatchedSessionId = null;
  const env = {
    SNPAY_RECONCILIATION_ENABLED: "true",
    SNPAY_RECONCILIATION_EXECUTE_ENABLED: "true",
    NEXT_PUBLIC_SUPABASE_URL: "https://db.test",
    SUPABASE_SECRET_KEY: "CI-KEY-NOT-REAL",
    PAYMENT_RECONCILIATION_SECRET: "CI-INTERNAL-NOT-REAL",
    JIANLIAN_INTERNAL_BASE_URL: "http://127.0.0.1:3001",
  };
  const summary = await runSnpayReconciliationWatcher({
    env,
    args: ["--execute"],
    nowMs: now,
    fetchImpl: async (url, init) => {
      if (init?.method === "GET") return Response.json({ executeEnabled: true });
      const parsedUrl = new URL(url);
      if (parsedUrl.hostname === "db.test") {
        seenChannelFilter = parsedUrl.searchParams.get("channel_code");
        return Response.json([invoiceSession]);
      }
      const body = JSON.parse(init.body);
      dispatchedSessionId = body.sessionId;
      return Response.json({ kind: "unpaid", queried: true, paid: false });
    },
  });
  assert.equal(seenChannelFilter, "in.(alipay,alipay_invoice,wechat)");
  assert.equal(dispatchedSessionId, invoiceSession.id);
  assert.equal(summary.order_candidates, 1);
  assert.equal(summary.provider_queries, 1);
});

test("PR #175: internal bitrefill-cost-sync blocks GET writes (405) and enforces POST + bearer + rate limit + bounded body", async () => {
  const prevSecret = process.env.INTERNAL_CRON_SECRET;
  process.env.INTERNAL_CRON_SECRET = "test-internal-cron-secret";
  const syncCalls = [];
  let rateLimitCalls = 0;
  let boundedBodyCalls = 0;

  const route = loadTs("app/api/internal/bitrefill-cost-sync/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/providers/bitrefill/cost-sync-service": {
      syncBitrefillCostsAndRates: async (_svc, opts) => {
        syncCalls.push(opts);
        return { mode: opts.mode, updated: 0 };
      },
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => ({}) },
    "@/lib/security/rate-limit": {
      checkRateLimit: (bucket, key) => {
        rateLimitCalls += 1;
        assert.equal(bucket, "internal_task");
        assert.ok(key.includes("bitrefill_cost_sync"));
        return { allowed: true };
      },
      getInternalTaskRateLimitKey: (_secret, scope) => `internal:${scope}`,
      readBoundedJsonBody: async (req, maxBytes) => {
        boundedBodyCalls += 1;
        assert.equal(maxBytes, 8 * 1024);
        const raw = await req.text();
        if (raw.length > maxBytes) {
          return { ok: false, response: Response.json({ error: "too large" }, { status: 413 }) };
        }
        return { ok: true, data: raw ? JSON.parse(raw) : {} };
      },
    },
  });

  try {
    const getApply = await route.GET(
      new Request("https://site.test/api/internal/bitrefill-cost-sync?mode=apply", {
        headers: { authorization: "Bearer test-internal-cron-secret" },
      })
    );
    assert.equal(getApply.status, 405);
    assert.equal((await getApply.json()).code, "BITREFILL_WRITE_REQUIRES_POST");
    assert.equal(syncCalls.length, 0);

    const getUpdateRetail = await route.GET(
      new Request("https://site.test/api/internal/bitrefill-cost-sync?updateRetailPrice=1", {
        headers: { authorization: "Bearer test-internal-cron-secret" },
      })
    );
    assert.equal(getUpdateRetail.status, 405);
    assert.equal(syncCalls.length, 0);

    const postUnauthorized = await route.POST(
      new Request("https://site.test/api/internal/bitrefill-cost-sync", {
        method: "POST",
        body: JSON.stringify({ mode: "apply" }),
      })
    );
    assert.equal(postUnauthorized.status, 401);
    assert.equal(syncCalls.length, 0);

    const postApply = await route.POST(
      new Request("https://site.test/api/internal/bitrefill-cost-sync", {
        method: "POST",
        headers: { authorization: "Bearer test-internal-cron-secret", "content-type": "application/json" },
        body: JSON.stringify({ mode: "apply", updateRetailPrice: true, markupPercent: 12 }),
      })
    );
    assert.equal(postApply.status, 200);
    assert.equal(rateLimitCalls, 1);
    assert.equal(boundedBodyCalls, 1);
    assert.equal(syncCalls.length, 1);
    assert.equal(syncCalls[0].mode, "apply");
    assert.equal(syncCalls[0].updateRetailPrice, true);
    assert.equal(syncCalls[0].markupPercent, 12);
  } finally {
    if (prevSecret === undefined) delete process.env.INTERNAL_CRON_SECRET;
    else process.env.INTERNAL_CRON_SECRET = prevSecret;
  }
});

test("PR #173: legal publish route & forward-only migration enforce is_super_admin identity guard", () => {
  const route = read("app/api/admin/legal/route.ts");
  const migration = read("supabase/migrations/20261216120000_legal_publish_super_admin_guard.sql");
  const publishStart = route.indexOf('if (action === "publish")');
  const archiveStart = route.indexOf('if (action === "archive")');
  const publishBlock = route.slice(publishStart, archiveStart);

  assert.match(route, /export async function POST[\s\S]*getServerSuperAdminContext\(\)/);
  assert.match(publishBlock, /\.rpc\("publish_legal_document_atomic"/);
  assert.match(publishBlock, /LEGAL_PUBLISH_SUPER_ADMIN_REQUIRED/);
  assert.match(migration, /set local lock_timeout = '5s'/i);
  assert.match(migration, /set local statement_timeout = '30s'/i);
  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path = pg_catalog, public/i);
  assert.match(migration, /not public\.is_super_admin\(p_published_by\)/);
  assert.match(migration, /revoke all on function public\.publish_legal_document_atomic\(uuid, uuid, text\) from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.publish_legal_document_atomic\(uuid, uuid, text\) to service_role/i);
  assert.doesNotMatch(migration, /settle_bep20_automatic_overpayment|settle_bep20_underpayment_to_wallet/i);
});

test("xingxuan-status queries real table supplier_fulfillment_requests instead of non-existent supplier_fulfillment_jobs", async () => {
  const src = read("app/api/orders/[orderNo]/xingxuan-status/route.ts");
  assert.match(src, /\.from\("supplier_fulfillment_requests"\)/);
  assert.doesNotMatch(src, /supplier_fulfillment_jobs/);

  const queriedTables = [];
  const route = loadTs("app/api/orders/[orderNo]/xingxuan-status/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/auth/guest-user": { isGuestAuthUser: () => false },
    "@/lib/providers/xingxuan/client": {
      createXingxuanClient: () => ({
        getOrder: async (code) => {
          assert.equal(code, "123456");
          return { order: { status: "completed" } };
        },
      }),
    },
    "@/lib/security/guest-order-cookie": { hasGuestOrderAccess: () => true },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      getUserRateLimitKey: () => "u-key",
    },
    "@/lib/supabase/server": {
      hasSupabaseServerConfig: () => true,
      getSupabaseServerClient: () => ({
        auth: { getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }) },
      }),
    },
    "@/lib/supabase/service-role": {
      getSupabaseServiceRoleClient: () => ({
        from(table) {
          queriedTables.push(table);
          const q = {
            select: () => q,
            eq: () => q,
            order: () => q,
            limit: () => q,
            maybeSingle: async () => {
              if (table === "orders") {
                return {
                  data: {
                    id: "ord-1",
                    order_no: "JL202612160001",
                    user_id: "user-1",
                    payment_status: "paid",
                    status: "paid",
                    customer_note: "Muse 邀请码: AB12CD",
                  },
                  error: null,
                };
              }
              if (table === "supplier_fulfillment_requests") {
                return {
                  data: {
                    status: "FULFILLED",
                    provider_order_code: "123456",
                    updated_at: "2026-12-16T04:00:00Z",
                    completed_at: "2026-12-16T04:00:00Z",
                  },
                  error: null,
                };
              }
              throw new Error(`UNEXPECTED_TABLE:${table}`);
            },
            then: (resolve) => {
              if (table === "order_items") {
                return Promise.resolve({
                  data: [
                    {
                      id: "item-1",
                      quantity: 2,
                      product_name: "Muse 邀请码自动助力",
                      product_snapshot: { supplier_binding: { supplier: "xingxuan" } },
                    },
                  ],
                  error: null,
                }).then(resolve);
              }
              return Promise.resolve({ data: [], error: null }).then(resolve);
            },
          };
          return q;
        },
      }),
    },
  });

  const res = await route.GET(
    new Request("https://site.test/api/orders/JL202612160001/xingxuan-status"),
    { params: Promise.resolve({ orderNo: "JL202612160001" }) }
  );
  assert.equal(res.status, 200);
  const payload = await res.json();
  assert.equal(payload.supported, true);
  assert.equal(payload.liveChecked, true);
  assert.equal(payload.stage, "completed");
  assert.equal(payload.inviteCode, "AB12CD");
  assert.ok(queriedTables.includes("supplier_fulfillment_requests"));
  assert.equal(queriedTables.includes("supplier_fulfillment_jobs"), false);
});
