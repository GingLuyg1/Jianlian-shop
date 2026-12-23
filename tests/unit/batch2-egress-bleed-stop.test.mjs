import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import esbuild from "esbuild";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function loadTs(relPath, mocks = {}, cache = new Map()) {
  const fullPath = path.join(ROOT, relPath);
  if (cache.has(fullPath)) return cache.get(fullPath).exports;
  const source = fs.readFileSync(fullPath, "utf8");
  const { code } = esbuild.transformSync(source, {
    loader: relPath.endsWith(".tsx") ? "tsx" : "ts",
    format: "cjs",
    target: "node20",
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
      const resolved = path.join(ROOT, specifier.slice(2));
      for (const ext of ["", ".ts", ".tsx", ".mjs", ".js"]) {
        const candidate = resolved + ext;
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          if (candidate.endsWith(".ts") || candidate.endsWith(".tsx")) {
            return loadTs(path.relative(ROOT, candidate).replaceAll("\\", "/"), mocks, cache);
          }
          return require(candidate);
        }
      }
    }
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      const baseDir = path.dirname(fullPath);
      const resolved = path.resolve(baseDir, specifier);
      for (const ext of ["", ".ts", ".tsx", ".mjs", ".js"]) {
        const candidate = resolved + ext;
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          if (candidate.endsWith(".ts") || candidate.endsWith(".tsx")) {
            return loadTs(path.relative(ROOT, candidate).replaceAll("\\", "/"), mocks, cache);
          }
          return require(candidate);
        }
      }
    }
    return require(specifier);
  };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", code);
  fn(mod.exports, localRequire, mod, fullPath, path.dirname(fullPath));
  return mod.exports;
}

class FakeNextResponse extends Response {
  static json(body, init) {
    return Response.json(body, init);
  }
}

// ============================================================================
// 1. Dashboard cache namespace isolation
// ============================================================================

test("[Batch2-Egress] invalidateDashboardSummaryCache isolates dashboard_series from frequent summary invalidations", async () => {
  const memCache = loadTs("lib/cache/server-memory-cache.ts");
  const summaryCache = loadTs("lib/admin/dashboard-summary-cache.ts", {
    "@/lib/cache/server-memory-cache": memCache,
  });

  let seriesLoads = 0;
  let dashboardLoads = 0;
  const seriesCache = memCache.createKeyedTtlCache({
    ttlMs: 300_000,
    maxEntries: 6,
    namespaces: ["dashboard_series"],
  });
  const dashCache = memCache.createSingletonTtlCache({
    ttlMs: 120_000,
    namespaces: ["dashboard"],
  });

  summaryCache.setDashboardSummaryCache({ cachedAt: "t1" });
  await seriesCache.getOrLoad("k1", async () => {
    seriesLoads += 1;
    return { v: seriesLoads };
  });
  await dashCache.getOrLoad(async () => {
    dashboardLoads += 1;
    return { v: dashboardLoads };
  });

  // Ordinary summary invalidation MUST NOT bust dashboard_series
  summaryCache.invalidateDashboardSummaryCache();
  assert.equal(summaryCache.getDashboardSummaryCache(), null);

  const seriesAfterSummaryInvalidate = await seriesCache.getOrLoad("k1", async () => {
    seriesLoads += 1;
    return { v: seriesLoads };
  });
  assert.equal(seriesLoads, 1, "dashboard_series cache must survive invalidateDashboardSummaryCache()");
  assert.equal(seriesAfterSummaryInvalidate.v, 1);

  const dashAfterInvalidate = await dashCache.getOrLoad(async () => {
    dashboardLoads += 1;
    return { v: dashboardLoads };
  });
  assert.equal(dashboardLoads, 2, "dashboard namespace must be invalidated");
  assert.equal(dashAfterInvalidate.v, 2);

  // Explicit full invalidation clears dashboard_series as well
  summaryCache.invalidateDashboardAllCaches();
  await seriesCache.getOrLoad("k1", async () => {
    seriesLoads += 1;
    return { v: seriesLoads };
  });
  assert.equal(seriesLoads, 2, "invalidateDashboardAllCaches() must clear dashboard_series");
});

// ============================================================================
// 2. Dashboard series & summary SQL aggregation RPC + 42883 fallback
// ============================================================================

test("[Batch2-Egress] /api/admin/dashboard/series uses admin_dashboard_series_agg RPC with zero raw-table scans and falls back on 42883", async () => {
  const fromCalls = [];
  const rpcCalls = [];
  let rpcMode = "ok";

  const fakeService = {
    async rpc(name, args) {
      rpcCalls.push({ name, args });
      if (rpcMode === "missing") {
        return { data: null, error: { code: "42883", message: "function public.admin_dashboard_series_agg does not exist" } };
      }
      return {
        data: {
          query_start_iso: args.p_since,
          daily_visits: [{ day: "2026-12-17", pv: 120, uv: 45 }],
          visit_totals: { today_pv: 120, today_uv: 45, yesterday_pv: 100, yesterday_uv: 40, week_pv: 700, week_uv: 210, month_pv: 3000, month_uv: 900 },
          product_page_visits: [],
          daily_orders: [{ day: "2026-12-17", order_count: 10, paid_count: 8, pay_amount: 420.5, balance_consume_amount: 50, buyers_count: 6 }],
          daily_recharges: [{ day: "2026-12-17", total_count: 3, succeeded_count: 2, succeeded_amount: 200 }],
          daily_users: [{ day: "2026-12-17", new_users: 5 }],
          user_totals: { total_users: 1500, admin_users: 2, today_new_users: 5, yesterday_new_users: 4, week_new_users: 30, paying_buyers_count: 180 },
          daily_referrals: [{ day: "2026-12-17", invited_count: 2 }],
          total_referrals: 88,
          daily_refunds: [{ day: "2026-12-17", refund_count: 1, refund_amount: 12.5, balance_amount: 12.5, external_amount: 0 }],
          channel_stats: [{ channel_code: "alipay", initiated: 10, successful: 8, amount: 420.5, exceptions: 2 }],
          product_ranks: [{ id: "p-1", product_name: "Test Prod", sales: 5, amount: 250 }],
          todos: { pending_orders: 1, manual_delivery: 0, auto_delivery_failed: 0, inventory_shortage: 0, callback_failed: 0, reconciliation_failed: 0, pending_recharges: 0 },
          recent_recharges: [{ id: "rc-1", recharge_no: "RC1", amount: 100, status: "paid", created_at: "2026-12-17T01:00:00Z" }],
          channels: [{ code: "alipay", display_name: "支付宝", enabled: true, configured: true }],
        },
        error: null,
      };
    },
    from(table) {
      const filters = [];
      const chain = {
        select(cols, opts) {
          fromCalls.push({ table, cols, opts, filters });
          return chain;
        },
        gte(col, val) { filters.push(["gte", col, val]); return chain; },
        lt(col, val) { filters.push(["lt", col, val]); return chain; },
        eq(col, val) { filters.push(["eq", col, val]); return chain; },
        in(col, vals) { filters.push(["in", col, vals]); return chain; },
        not(col, op, val) { filters.push(["not", col, op, val]); return chain; },
        order() { return chain; },
        limit() { return chain; },
        range() { return Promise.resolve({ data: [], error: null }); },
        then(resolve, reject) {
          return Promise.resolve({ data: [], count: 0, error: null }).then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const route = loadTs("app/api/admin/dashboard/series/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/admin/api-auth": {
      requireApiAdmin: async () => ({
        ok: true,
        supabase: fakeService,
        adminAuthorization: { admin_level: "super_admin" },
      }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
  });

  // Case 1: RPC succeeds -> zero raw table scans (only super_admin audit probe on admin_audit_logs)
  const res1 = await route.GET(new Request("http://localhost/api/admin/dashboard/series"));
  const body1 = await res1.json();
  assert.equal(res1.status, 200);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].name, "admin_dashboard_series_agg");
  assert.equal(body1.agg.user_totals.total_users, 1500);
  assert.equal(body1.channels.data.length, 1);
  assert.equal(body1.recentRecharges.data.length, 1);
  assert.equal(body1.truncated, false);
  const nonAuditTables = fromCalls.filter((c) => c.table !== "admin_audit_logs");
  assert.equal(nonAuditTables.length, 0, "RPC path must not scan orders/visits/profiles tables");

  // Case 2: RPC returns 42883 -> falls back smoothly with gte on profiles/referrals & 'succeeded' in refund_requests
  rpcMode = "missing";
  fromCalls.length = 0;
  const res2 = await route.GET(new Request("http://localhost/api/admin/dashboard/series?refresh=1"));
  assert.equal(res2.status, 200);
  const body2 = await res2.json();
  assert.equal(body2.agg, undefined);
  const refundCall = fromCalls.find((c) => c.table === "refund_requests");
  assert.ok(refundCall, "fallback must query refund_requests");
  const statusFilter = refundCall.filters.find((f) => f[0] === "in" && f[1] === "status");
  assert.ok(statusFilter && statusFilter[2].includes("succeeded"), "fallback refund_requests must include 'succeeded'");
  const profileDataCall = fromCalls.find((c) => c.table === "profiles" && !c.opts?.head);
  assert.ok(profileDataCall?.filters.some((f) => f[0] === "gte" && f[1] === "created_at"), "fallback profiles must bound created_at >= queryStartIso");
  const referralDataCall = fromCalls.find((c) => c.table === "referrals" && !c.opts?.head);
  assert.ok(referralDataCall?.filters.some((f) => f[0] === "gte" && f[1] === "created_at"), "fallback referrals must bound created_at >= queryStartIso");
});

test("[Batch2-Egress] /api/admin/dashboard/summary uses admin_dashboard_summary_agg RPC + ticket counts and falls back on PGRST202", async () => {
  const fromCalls = [];
  let rpcMode = "ok";

  const fakeService = {
    async rpc(name) {
      assert.equal(name, "admin_dashboard_summary_agg");
      if (rpcMode === "missing") {
        return { data: null, error: { code: "PGRST202", message: "Could not find the function public.admin_dashboard_summary_agg" } };
      }
      return {
        data: {
          today: {
            payAmount: 520.5,
            yesterdayPayAmount: 310,
            refundAmount: 10,
            refundBalanceAmount: 10,
            refundExternalAmount: 0,
            rechargeAmount: 100,
            yesterdayRechargeAmount: 50,
            balanceConsumeAmount: 40,
            orderCount: 12,
            yesterdayOrderCount: 8,
            paidOrderCount: 10,
            yesterdayPaidOrderCount: 7,
            buyersCount: 9,
            uv: 80,
            yesterdayUv: 70,
            pv: 240,
            yesterdayPv: 200,
            newUsers: 6,
            yesterdayNewUsers: 5,
            invitedNewUsers: 2,
            totalInvitedUsers: 99,
            totalUsers: 2000,
          },
          todos: {
            pendingOrders: 3,
            manualDelivery: 1,
            autoDeliveryFailed: 0,
            inventoryShortage: 0,
            paymentExceptionSessions: 2,
            callbackFailed: 0,
            reconciliationFailed: 1,
            pendingRecharges: 1,
            lowStockProducts: 4,
            activeProducts: 50,
            totalProducts: 60,
            soldOutProducts: 2,
          },
          catalog: {
            totalProducts: 60,
            activeProducts: 50,
            lowStockProducts: 4,
            soldOutProducts: 2,
            lowStock: [],
            soldOut: [],
            recentProducts: [],
            staleProducts: [],
          },
        },
        error: null,
      };
    },
    from(table) {
      fromCalls.push(table);
      const chain = {
        select() { return chain; },
        gte() { return chain; },
        lt() { return chain; },
        eq() { return chain; },
        in() { return chain; },
        not() { return chain; },
        order() { return chain; },
        range() { return Promise.resolve({ data: [], error: null }); },
        then(resolve, reject) {
          return Promise.resolve({ data: [], count: 0, error: null }).then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const route = loadTs("app/api/admin/dashboard/summary/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/admin/api-auth": {
      requireApiAdmin: async () => ({ ok: true, supabase: fakeService }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
    "@/lib/payments/expire-stale-records": { expireOverduePaymentsAndRecharges: async () => null },
    "@/lib/tickets/server": {
      getAdminTicketCountsFast: async () => ({ total: 15, processing: 4, completed: 11, flagged: 0, unread: 2 }),
    },
  });

  const res1 = await route.GET(new Request("http://localhost/api/admin/dashboard/summary?refresh=1"));
  const body1 = await res1.json();
  assert.equal(res1.status, 200);
  assert.equal(body1.today.payAmount, 520.5);
  assert.equal(body1.todos.pendingTickets, 4);
  assert.equal(body1.todos.resolvedTickets, 11);
  assert.equal(body1.catalog.activeProducts, 50);
  assert.equal(fromCalls.length, 0, "RPC path must not run 18 fallback table queries");

  // Cache HIT on second call
  const resCached = await route.GET(new Request("http://localhost/api/admin/dashboard/summary"));
  assert.equal(resCached.headers.get("X-Dashboard-Cache"), "HIT");

  // Fallback on PGRST202
  rpcMode = "missing";
  const res2 = await route.GET(new Request("http://localhost/api/admin/dashboard/summary?refresh=1"));
  assert.equal(res2.status, 200);
  assert.ok(fromCalls.length > 0, "PGRST202 must fall back to legacy queries");
});

// ============================================================================
// 3. OTP / 5SIM polling DB-write hemostasis + ?format=text 60s isolated cache
// ============================================================================

test("[Batch2-Egress] /api/otp/[token] stops DB writes on waiting/transient errors, enforces in-process cooldown, and caches ?format=text vs JSON separately for 60s", async () => {
  const tokenWaiting = "a".repeat(32);
  const tokenDone = "b".repeat(32);
  let dbSelects = 0;
  let dbUpdates = 0;
  let upstreamCodeCalls = 0;
  let mailSummaryCalls = 0;
  let upstreamResult = { status: "waiting", message: "waiting" };

  const fakeService = {
    from(table) {
      assert.equal(table, "api_otp_mailboxes");
      let mode = "select";
      const filters = {};
      const chain = {
        select() { mode = "select"; return chain; },
        update() { mode = "update"; return chain; },
        eq(k, v) { filters[k] = v; return chain; },
        async maybeSingle() {
          dbSelects += 1;
          if (filters.public_token === tokenWaiting) {
            return {
              data: {
                id: "mb-wait-1",
                email: "wait@mail.test",
                service_code: "openai",
                service_name: "OpenAI",
                upstream_uid: "u-wait",
                upstream_url: null,
                otp_code: null,
                otp_status: "waiting",
                last_fetched_at: null,
                received_at: null,
                fetch_count: 0,
                created_at: new Date().toISOString(),
                order: { status: "delivered", payment_status: "paid" },
              },
              error: null,
            };
          }
          return {
            data: {
              id: "mb-done-1",
              email: "done@mail.test",
              service_code: "g_api_mail",
              service_name: "AnyMail",
              upstream_uid: "u-done",
              upstream_url: "https://shop.5mail.io/inbox/list?uid=u-done",
              otp_code: "884812",
              otp_status: "done",
              last_fetched_at: new Date().toISOString(),
              received_at: new Date().toISOString(),
              fetch_count: 2,
              created_at: new Date().toISOString(),
              order: { status: "delivered", payment_status: "paid" },
            },
            error: null,
          };
        },
        then(resolve, reject) {
          if (mode === "update") dbUpdates += 1;
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const otpRoute = loadTs("app/api/otp/[token]/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      getRequestSourceKey: () => "127.0.0.1",
    },
    "@/lib/providers/fivemail/client": {
      cacheFivemailLatestMailForMailbox: () => {},
      fetchFivemailLatestMailSummary: async () => {
        mailSummaryCalls += 1;
        return { subject: "Verify your login", from: "no-reply@test.com", snippet: "Code 884812", verifyUrl: null, date: 1 };
      },
      fetchFivemailOtpCode: async () => {
        upstreamCodeCalls += 1;
        return upstreamResult;
      },
    },
  });

  // 1. Waiting poll -> ZERO DB UPDATE; immediate second poll -> in-process cooldown skips upstream too
  const rWait1 = await otpRoute.GET(new Request(`http://localhost/api/otp/${tokenWaiting}`), {
    params: Promise.resolve({ token: tokenWaiting }),
  });
  assert.equal((await rWait1.json()).status, "waiting");
  assert.equal(dbUpdates, 0, "waiting poll must NOT write DB");
  assert.equal(upstreamCodeCalls, 1);

  const rWait2 = await otpRoute.GET(new Request(`http://localhost/api/otp/${tokenWaiting}`), {
    params: Promise.resolve({ token: tokenWaiting }),
  });
  assert.equal((await rWait2.json()).status, "waiting");
  assert.equal(upstreamCodeCalls, 1, "in-process 2.5s cooldown must throttle repeat waiting poll");
  assert.equal(dbUpdates, 0);

  // 2. Done token: ?format=text caches under "text:" key (60s), zero DB on repeat text poll,
  //    AND does NOT pollute "json:" cache so JSON mode still fetches & returns full mail summary!
  dbSelects = 0;
  const rText1 = await otpRoute.GET(new Request(`http://localhost/api/otp/${tokenDone}?format=text`), {
    params: Promise.resolve({ token: tokenDone }),
  });
  assert.equal(await rText1.text(), "884812");
  assert.equal(dbSelects, 1);
  assert.equal(mailSummaryCalls, 0);

  const rText2 = await otpRoute.GET(new Request(`http://localhost/api/otp/${tokenDone}?format=text`), {
    params: Promise.resolve({ token: tokenDone }),
  });
  assert.equal(await rText2.text(), "884812");
  assert.equal(dbSelects, 1, "second ?format=text request within 60s must hit terminal memory cache (0 DB reads)");

  // JSON mode for the SAME token must NOT be polluted by the text cache entry
  const rJson1 = await otpRoute.GET(new Request(`http://localhost/api/otp/${tokenDone}`), {
    params: Promise.resolve({ token: tokenDone }),
  });
  const json1 = await rJson1.json();
  assert.equal(json1.code, "884812");
  assert.equal(json1.subject, "Verify your login", "JSON cache must remain isolated from text cache");
  assert.equal(mailSummaryCalls, 1);
  assert.equal(dbSelects, 2);

  // Second JSON request hits json: cache (0 DB reads, 0 mailSummary calls)
  const rJson2 = await otpRoute.GET(new Request(`http://localhost/api/otp/${tokenDone}`), {
    params: Promise.resolve({ token: tokenDone }),
  });
  assert.equal((await rJson2.json()).subject, "Verify your login");
  assert.equal(dbSelects, 2);
  assert.equal(mailSummaryCalls, 1);
});

test("[Batch2-Egress] /api/api-otp/orders/[orderNo]/poll skips DB UPDATE on waiting & transient errors, writes only on done/expired transition", async () => {
  const updates = [];
  const rows = [
    {
      id: "mb-1",
      email: "1@test.com",
      service_code: "openai",
      upstream_uid: "uid-wait",
      upstream_url: null,
      otp_code: null,
      otp_status: "waiting",
      fetch_count: 0,
      received_at: null,
      created_at: new Date().toISOString(),
      order: { status: "delivered", payment_status: "paid" },
    },
    {
      id: "mb-2",
      email: "2@test.com",
      service_code: "openai",
      upstream_uid: "uid-transient",
      upstream_url: null,
      otp_code: null,
      otp_status: "waiting",
      fetch_count: 0,
      received_at: null,
      created_at: new Date().toISOString(),
      order: { status: "delivered", payment_status: "paid" },
    },
    {
      id: "mb-3",
      email: "3@test.com",
      service_code: "openai",
      upstream_uid: "uid-done",
      upstream_url: null,
      otp_code: null,
      otp_status: "waiting",
      fetch_count: 0,
      received_at: null,
      created_at: new Date().toISOString(),
      order: { status: "delivered", payment_status: "paid" },
    },
  ];

  const fakeService = {
    from() {
      let mode = "select";
      let patch = null;
      const filters = {};
      const chain = {
        select() { mode = "select"; return chain; },
        update(p) { mode = "update"; patch = p; return chain; },
        eq(k, v) { filters[k] = v; return chain; },
        order() { return chain; },
        limit() { return chain; },
        then(resolve, reject) {
          if (mode === "update") {
            updates.push({ id: filters.id, patch });
            return Promise.resolve({ data: [], error: null }).then(resolve, reject);
          }
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const pollRoute = loadTs("app/api/api-otp/orders/[orderNo]/poll/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/auth/guest-user": { isGuestAuthUser: () => false },
    "@/lib/security/guest-order-cookie": { hasGuestOrderAccess: () => true },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      getUserRateLimitKey: () => "k",
    },
    "@/lib/supabase/server": {
      hasSupabaseServerConfig: () => true,
      getSupabaseServerClient: () => ({
        auth: { getUser: async () => ({ data: { user: { id: "u-1" } }, error: null }) },
      }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
    "@/lib/providers/fivemail/client": {
      cacheFivemailLatestMailForMailbox: () => {},
      peekCachedFivemailLatestMailByMailboxId: () => null,
      isInboxStyleFivemailMailbox: () => false,
      fetchFivemailOtpCode: async ({ uid }) => {
        if (uid === "uid-wait") return { status: "waiting", message: "still waiting" };
        if (uid === "uid-transient") return { status: "error", errorCode: "FIVEMAIL_TIMEOUT", message: "timeout" };
        return { status: "done", code: "777888" };
      },
    },
  });

  const res = await pollRoute.POST(
    new Request("http://localhost/api/api-otp/orders/ORD-1/poll", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    }),
    { params: Promise.resolve({ orderNo: "ORD-1" }) }
  );
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.newlyReceived, 1);
  assert.equal(updates.length, 1, "Only the mailbox transitioning to done should trigger DB UPDATE");
  assert.equal(updates[0].id, "mb-3");
  assert.equal(updates[0].patch.otp_status, "done");
});

test("[Batch2-Egress] /api/temp-phone/activations/[id]/poll selects explicit columns (no SELECT *) and enforces in-process cooldown", async () => {
  const selectArgs = [];
  let syncCalls = 0;
  const activationId = "11111111-1111-4111-8111-111111111111";

  const fakeService = {
    from() {
      const chain = {
        select(cols) {
          selectArgs.push(cols);
          return chain;
        },
        eq() { return chain; },
        async maybeSingle() {
          return {
            data: {
              id: activationId,
              order_id: "ord-1",
              order_no: "ORD-1",
              user_id: "user-1",
              provider: "fivesim",
              upstream_order_id: "999",
              phone: "+123456789",
              country: "usa",
              country_label: "美国",
              operator: "any",
              product_code: "telegram",
              product_label: "Telegram",
              status: "pending",
              upstream_status: "PENDING",
              sell_price_cny: 10,
              sms_messages: [],
              latest_code: null,
              received_at: null,
              expires_at: new Date(Date.now() + 600_000).toISOString(),
              refunded: false,
              refund_reason: null,
              refunded_at: null,
              refund_transaction_no: null,
              last_polled_at: null,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            error: null,
          };
        },
      };
      return chain;
    },
  };

  const pollRoute = loadTs("app/api/temp-phone/activations/[id]/poll/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      getUserRateLimitKey: () => "k",
    },
    "@/lib/supabase/server": {
      hasSupabaseServerConfig: () => true,
      getSupabaseServerClient: () => ({
        auth: { getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }) },
      }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
    "@/lib/providers/fivesim/client": { FivesimError: class FivesimError extends Error {} },
    "@/lib/providers/fivesim/fulfillment": {
      sanitizeTempPhoneActivationForClient: (row) => ({ id: row.id, status: row.status }),
      syncTempPhoneActivationWithUpstream: async (_svc, act) => {
        syncCalls += 1;
        return { activation: act, autoRefunded: false, dbUpdated: false };
      },
    },
  });

  const res1 = await pollRoute.POST(new Request("http://localhost/api/temp-phone/activations/x/poll", { method: "POST" }), {
    params: Promise.resolve({ id: activationId }),
  });
  assert.equal(res1.status, 200);
  assert.equal(selectArgs.length, 1);
  assert.doesNotMatch(selectArgs[0], /\*/, "temp-phone poll must not use SELECT *");
  assert.equal(syncCalls, 1);

  // Immediate second poll hits in-process 2.5s cooldown -> 0 DB reads & 0 upstream syncs
  const res2 = await pollRoute.POST(new Request("http://localhost/api/temp-phone/activations/x/poll", { method: "POST" }), {
    params: Promise.resolve({ id: activationId }),
  });
  assert.equal(res2.status, 200);
  assert.equal(selectArgs.length, 1, "cooldown must skip redundant DB select");
  assert.equal(syncCalls, 1, "cooldown must skip redundant upstream sync");
});

// ============================================================================
// 4. Admin 5 heavy routes: DB-level pagination, pushdown, enrichment scoping, finance cache
// ============================================================================

test("[Batch2-Egress] /api/admin/users uses DB-level .range() + count:exact and queries orders/auth ONLY for page userIds", async () => {
  const queries = [];
  const authLookups = [];

  const fakeService = {
    auth: {
      admin: {
        async getUserById(id) {
          authLookups.push(id);
          return { data: { user: null }, error: null };
        },
      },
    },
    async rpc() {
      return { data: { schemaReady: true, blockerCount: 0 }, error: null };
    },
    from(table) {
      const record = { table, filters: [], range: null, opts: null };
      queries.push(record);
      const chain = {
        select(cols, opts) { record.cols = cols; record.opts = opts; return chain; },
        eq(col, val) { record.filters.push(["eq", col, val]); return chain; },
        in(col, vals) { record.filters.push(["in", col, vals]); return chain; },
        gte(col, val) { record.filters.push(["gte", col, val]); return chain; },
        lte(col, val) { record.filters.push(["lte", col, val]); return chain; },
        or(expr) { record.filters.push(["or", expr]); return chain; },
        order() { return chain; },
        range(from, to) {
          record.range = [from, to];
          return Promise.resolve({
            data: [
              { id: "u-page-1", email: "alice@example.com", role: "user", balance: 10, account_status: "active", risk_status: "normal", created_at: "2026-12-17T00:00:00Z" },
              { id: "u-page-2", email: "guest_abc@guest.jianlian.shop", role: "user", balance: 0, account_status: "active", risk_status: "normal", created_at: "2026-12-16T00:00:00Z" },
            ],
            count: 25000,
            error: null,
          });
        },
        then(resolve, reject) {
          if (table === "orders") {
            return Promise.resolve({
              data: [{ id: "o-1", user_id: "u-page-1", customer_email: "alice@example.com", total_amount: 88, status: "delivered", payment_status: "paid" }],
              error: null,
            }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const usersRoute = loadTs("app/api/admin/users/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/admin/api-auth": {
      requireApiSuperAdmin: async () => ({ ok: true, supabase: fakeService }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
    "@/lib/risk/customer-trust-service": { loadAllUserPaymentRiskOverrides: async () => ({}) },
  });

  const res = await usersRoute.GET(
    new Request("http://localhost/api/admin/users?page=2&pageSize=20&role=user&status=active&risk=normal&search=alice")
  );
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.count, 25000);
  assert.equal(body.users.length, 2);
  assert.equal(body.users[0].totalSpend, 88);

  const profileQ = queries.find((q) => q.table === "profiles");
  assert.deepEqual(profileQ.range, [20, 39], "profiles must use DB-level .range(from, to)");
  assert.equal(profileQ.opts?.count, "exact");
  assert.ok(profileQ.filters.some((f) => f[0] === "eq" && f[1] === "role" && f[2] === "user"));
  assert.ok(profileQ.filters.some((f) => f[0] === "eq" && f[1] === "account_status" && f[2] === "active"));
  assert.ok(profileQ.filters.some((f) => f[0] === "eq" && f[1] === "risk_status" && f[2] === "normal"));

  const ordersQ = queries.find((q) => q.table === "orders" && q.filters.some((f) => f[0] === "in" && f[1] === "user_id"));
  assert.ok(ordersQ, "orders query must be scoped via .in('user_id', pageUserIds)");
  assert.deepEqual(authLookups, ["u-page-2"], "auth.admin.getUserById must only run for guest users on the current page");
});

test("[Batch2-Egress] /api/admin/payments & /api/admin/recharges push filters to DB, paginate at DB level, and enrich only page rows", async () => {
  const attachedBatchSizes = [];
  const paymentQueries = [];

  const fakeClient = {
    from(table) {
      const rec = { table, filters: [], range: null, opts: null };
      paymentQueries.push(rec);
      const chain = {
        select(cols, opts) { rec.cols = cols; rec.opts = opts; return chain; },
        eq(c, v) { rec.filters.push(["eq", c, v]); return chain; },
        in(c, v) { rec.filters.push(["in", c, v]); return chain; },
        gte(c, v) { rec.filters.push(["gte", c, v]); return chain; },
        lte(c, v) { rec.filters.push(["lte", c, v]); return chain; },
        not(c, op, v) { rec.filters.push(["not", c, op, v]); return chain; },
        or(expr) { rec.filters.push(["or", expr]); return chain; },
        order() { return chain; },
        limit() { return Promise.resolve({ data: [], error: null }); },
        range(from, to) {
          rec.range = [from, to];
          return Promise.resolve({
            data: [
              {
                id: `${table}-1`,
                recharge_no: "RC1",
                payment_no: "PAY1",
                order_id: "ord-1",
                channel_code: "alipay",
                channel: "alipay",
                status: "paid",
                amount: 100,
                created_at: "2026-12-17T00:00:00Z",
              },
            ],
            count: 5000,
            error: null,
          });
        },
      };
      return chain;
    },
  };

  const paymentsRoute = loadTs("app/api/admin/payments/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/auth/require-admin": {
      getServerAdminContext: async () => ({ ok: true, supabase: fakeClient }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeClient },
    "@/lib/payments/expire-stale-records": {
      expireOverduePaymentsAndRecharges: async () => new Promise(() => {}), // would hang if awaited!
    },
    "@/lib/payments/admin-payment-queries": {
      ...loadTs("lib/payments/admin-payment-queries.ts"),
      attachPaymentSessionRefs: async (_client, rows) => {
        attachedBatchSizes.push(rows.length);
        return rows;
      },
    },
  });

  const pRes = await paymentsRoute.GET(
    new Request("http://localhost/api/admin/payments?businessType=order&channel=alipay&status=paid&page=2&pageSize=20")
  );
  const pBody = await pRes.json();
  assert.equal(pRes.status, 200);
  assert.equal(pBody.count, 5000);
  assert.deepEqual(attachedBatchSizes, [1], "attachPaymentSessionRefs must only receive page rows");
  const opQ = paymentQueries.find((q) => q.table === "order_payments");
  assert.deepEqual(opQ.range, [20, 39]);
  assert.equal(opQ.opts?.count, "exact");
  assert.ok(opQ.filters.some((f) => f[0] === "or" && f[1].includes("alipay")));
  assert.ok(opQ.filters.some((f) => f[0] === "in" && f[1] === "status" && f[2].includes("paid")));

  // Recharges route
  paymentQueries.length = 0;
  attachedBatchSizes.length = 0;
  const rechargesRoute = loadTs("app/api/admin/recharges/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/auth/require-admin": {
      getServerAdminContext: async () => ({ ok: true, supabase: fakeClient }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeClient },
    "@/lib/payments/expire-stale-records": {
      expireOverduePaymentsAndRecharges: async () => new Promise(() => {}), // would hang if awaited!
    },
    "@/lib/payments/admin-payment-queries": {
      ...loadTs("lib/payments/admin-payment-queries.ts"),
      attachPaymentSessionRefs: async (_client, rows) => {
        attachedBatchSizes.push(rows.length);
        return rows;
      },
    },
  });

  const rRes = await rechargesRoute.GET(
    new Request("http://localhost/api/admin/recharges?channel=alipay&status=paid&page=3&pageSize=20")
  );
  const rBody = await rRes.json();
  assert.equal(rRes.status, 200);
  assert.equal(rBody.count, 5000);
  assert.deepEqual(attachedBatchSizes, [1]);
  const rcQ = paymentQueries.find((q) => q.table === "account_recharges");
  assert.deepEqual(rcQ.range, [40, 59]);
  assert.equal(rcQ.opts?.count, "exact");
});

test("[Batch2-Egress] /api/admin/payments/reconciliations dedupe mode pushes time window, scans lean columns, and enriches ONLY page rows", async () => {
  const enrichedSizes = [];
  const reconQueries = [];

  // 45 distinct payment_sessions -> pageSize=20 must enrich ONLY 20 rows, NOT 45!
  const fakeRows = Array.from({ length: 45 }, (_, i) => ({
    id: `rec-${i + 1}`,
    reconciliation_no: `RN-${i + 1}`,
    payment_session_id: `sess-${i + 1}`,
    business_type: "order",
    business_id: `ord-${i + 1}`,
    channel_code: "alipay",
    provider: "snpay",
    local_status: "paid",
    provider_status: "paid",
    local_amount: 10,
    provider_amount: 10,
    currency: "CNY",
    result: "matched",
    difference_type: null,
    checked_at: "2026-12-17T01:00:00Z",
    created_at: "2026-12-17T01:00:00Z",
    updated_at: "2026-12-17T01:00:00Z",
  }));

  const fakeReader = {
    from(table) {
      const rec = { table, filters: [], cols: "" };
      reconQueries.push(rec);
      const chain = {
        select(cols) { rec.cols = cols; return chain; },
        gte(c, v) { rec.filters.push(["gte", c, v]); return chain; },
        eq(c, v) { rec.filters.push(["eq", c, v]); return chain; },
        in(c, vals) { rec.filters.push(["in", c, vals]); return chain; },
        or(expr) { rec.filters.push(["or", expr]); return chain; },
        order() { return chain; },
        range(from, to) {
          return Promise.resolve({ data: fakeRows.slice(from, to + 1), error: null });
        },
        then(resolve, reject) {
          const inFilter = rec.filters.find((f) => f[0] === "in" && f[1] === "id");
          if (inFilter) {
            const idSet = new Set(inFilter[2]);
            return Promise.resolve({ data: fakeRows.filter((r) => idSet.has(r.id)), error: null }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const reconRoute = loadTs("app/api/admin/payments/reconciliations/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/auth/require-admin": {
      getServerAdminContext: async () => ({ ok: true, supabase: fakeReader }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeReader },
    "@/lib/payments/reconciliation-account-enrichment": {
      enrichReconciliationRows: async (_reader, rows) => {
        enrichedSizes.push(rows.length);
        return rows;
      },
    },
  });

  const res = await reconRoute.GET(new Request("http://localhost/api/admin/payments/reconciliations?page=1&pageSize=20"));
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.deduped, true);
  assert.equal(body.count, 45);
  assert.equal(body.reconciliations.length, 20);
  assert.deepEqual(enrichedSizes, [20], "enrichReconciliationRows must ONLY be called for the 20 page rows");

  const scanQ = reconQueries[0];
  assert.ok(scanQ.filters.some((f) => f[0] === "gte" && f[1] === "created_at"), "dedupe scan must push time window");
  assert.doesNotMatch(scanQ.cols, /\bprovider_summary\b/, "dedupe scan must exclude large provider_summary JSONB");
});

test("[Batch2-Egress] /api/admin/finance/summary enforces 366d span limit, 60s dashboard_series cache, lean metadata projection, and avoids duplicate refund_requests query", async () => {
  const tableQueries = [];
  const fakeService = {
    from(table) {
      const rec = { table, cols: "", filters: [] };
      tableQueries.push(rec);
      const chain = {
        select(cols) { rec.cols = cols; return chain; },
        eq(c, v) { rec.filters.push(["eq", c, v]); return chain; },
        in(c, v) { rec.filters.push(["in", c, v]); return chain; },
        not(c, op, v) { rec.filters.push(["not", c, op, v]); return chain; },
        gte(c, v) { rec.filters.push(["gte", c, v]); return chain; },
        lte(c, v) { rec.filters.push(["lte", c, v]); return chain; },
        or(expr) { rec.filters.push(["or", expr]); return chain; },
        order() { return chain; },
        range() {
          if (table === "orders") {
            return Promise.resolve({
              data: [{ id: "ord-1", total_amount: 100, refunded_amount: 0, payment_method: "alipay", payment_status: "paid", status: "delivered", created_at: "2026-12-17T01:00:00Z" }],
              error: null,
            });
          }
          return Promise.resolve({ data: [], error: null });
        },
        then(resolve, reject) {
          if (table === "order_items") {
            return Promise.resolve({
              data: [{ id: "oi-1", order_id: "ord-1", product_id: "prod-1", sku_id: "sku-1", product_name: "P1", sku_title: "S1", quantity: 1, unit_price: 100, line_total: 100, created_at: "2026-12-17T01:00:00Z" }],
              error: null,
            }).then(resolve, reject);
          }
          if (table === "product_skus") {
            return Promise.resolve({
              data: [{ id: "sku-1", product_id: "prod-1", price: 100, cost_price_cny: "35" }],
              error: null,
            }).then(resolve, reject);
          }
          if (table === "products") {
            return Promise.resolve({
              data: [{ id: "prod-1", name: "P1", price: 100, cost_price_cny: "40" }],
              error: null,
            }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const financeRoute = loadTs("app/api/admin/finance/summary/route.ts", {
    "next/server": { NextResponse: FakeNextResponse },
    "@/lib/admin/api-auth": {
      requireApiSuperAdmin: async () => ({ ok: true, supabase: fakeService }),
    },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
    "@/lib/payments/storefront-usdt-rate": {
      resolveStorefrontUsdtRate: async () => ({ rate: 7.2 }),
    },
    "@/lib/finance/channel-fee-config": {
      ...loadTs("lib/finance/channel-fee-config.ts"),
      loadFinanceChannelFeeConfig: async () => ({
        version: 1,
        updatedAt: "2026-12-17T00:00:00Z",
        channels: {
          alipay: { code: "alipay", label: "支付宝", gatewayRate: 0.03, invoiceRate: 0, withdrawalRate: 0.01, buyerRate: 0.03, merchantSubsidyRate: 0, effectiveLossRate: 0.01 },
          alipay_invoice: { code: "alipay_invoice", label: "支付宝开票", gatewayRate: 0.03, invoiceRate: 0.05, withdrawalRate: 0.01, buyerRate: 0.08, merchantSubsidyRate: 0, effectiveLossRate: 0.01 },
          wechat: { code: "wechat", label: "微信支付", gatewayRate: 0.045, invoiceRate: 0, withdrawalRate: 0.01, buyerRate: 0.045, merchantSubsidyRate: 0, effectiveLossRate: 0.01 },
          usdt_trc20: { code: "usdt_trc20", label: "USDT-TRC20", gatewayRate: 0, invoiceRate: 0, withdrawalRate: 0, buyerRate: 0, merchantSubsidyRate: 0, effectiveLossRate: 0 },
          usdt_bep20: { code: "usdt_bep20", label: "USDT-BEP20", gatewayRate: 0, invoiceRate: 0, withdrawalRate: 0, buyerRate: 0, merchantSubsidyRate: 0, effectiveLossRate: 0 },
        },
        history: [],
      }),
    },
  });

  // 1. Span > 366 days rejected with 400
  const spanRes = await financeRoute.GET(new Request("http://localhost/api/admin/finance/summary?from=2025-01-01&to=2026-12-17"));
  assert.equal(spanRes.status, 400);

  // 2. Normal request: queries refund_requests only ONCE, projects JSON sub-keys instead of raw metadata column, computes SKU cost 35
  const okRes1 = await financeRoute.GET(new Request("http://localhost/api/admin/finance/summary?from=2026-12-17&to=2026-12-17"));
  const okBody1 = await okRes1.json();
  assert.equal(okRes1.status, 200);
  assert.equal(okBody1.metrics.rangeGmv, 100);
  assert.equal(okBody1.metrics.totalCost, 35);

  const refundQueries = tableQueries.filter((q) => q.table === "refund_requests");
  assert.equal(refundQueries.length, 1, "finance summary must reuse rangeRefundsRes and avoid duplicate refund_requests query");

  const sessionQ = tableQueries.find((q) => q.table === "payment_sessions");
  assert.match(sessionQ.cols, /fee_snapshot:metadata->fee_snapshot/);
  assert.doesNotMatch(sessionQ.cols, /(?:^|,)metadata(?:,|$)/, "payment_sessions must not select full metadata JSONB");

  const skuQ = tableQueries.find((q) => q.table === "product_skus");
  assert.doesNotMatch(skuQ.cols, /(?:^|,)metadata(?:,|$)/, "product_skus must not select full metadata JSONB");

  // 3. Cached within 60s -> zero additional DB queries
  const queryCountAfterFirst = tableQueries.length;
  const okRes2 = await financeRoute.GET(new Request("http://localhost/api/admin/finance/summary?from=2026-12-17&to=2026-12-17"));
  assert.equal(okRes2.status, 200);
  assert.equal(tableQueries.length, queryCountAfterFirst, "second request within 60s must hit financeSummaryCache");

  // 4. ?refresh=1 bypasses cache
  const okRes3 = await financeRoute.GET(new Request("http://localhost/api/admin/finance/summary?from=2026-12-17&to=2026-12-17&refresh=1"));
  assert.equal(okRes3.status, 200);
  assert.ok(tableQueries.length > queryCountAfterFirst, "?refresh=1 must bypass financeSummaryCache");

  // Source contract: financeSummaryCache uses dashboard_series namespace
  const financeSrc = readRel("app/api/admin/finance/summary/route.ts");
  assert.match(financeSrc, /namespaces:\s*\["dashboard_series"\]/);
});
