import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = process.cwd();

function readRel(relPath) {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

function loadTs(relPath, mocks = {}) {
  const fullPath = path.join(root, relPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });
  const mod = { exports: {} };
  const fn = new Function("exports", "require", "module", outputText);
  fn(mod.exports, (id) => {
    if (Object.prototype.hasOwnProperty.call(mocks, id)) return mocks[id];
    if (id.startsWith("@/")) {
      const target = path.join(root, id.slice(2));
      for (const ext of [".ts", ".tsx", ".mjs", ".js"]) {
        if (fs.existsSync(target + ext)) {
          return loadTs(path.relative(root, target + ext), mocks);
        }
      }
    }
    return require(id);
  }, mod);
  return mod.exports;
}

const REFUND_ID = "7a8785fa-7fc6-4af9-846e-7cb9150c1ae2";
const ORDER_ID = "3dbd4876-5d0b-44ba-8ad2-8611c5829b64";

function makeHarness(overrides = {}) {
  const calls = {
    rpc: [],
    updates: [],
    inserts: [],
    audits: [],
    invalidated: [],
    telegram: [],
    touchedBalanceTables: [],
  };

  const refundRow = overrides.refundRow === undefined
    ? {
        id: REFUND_ID,
        refund_no: "RF20261227141445CC6322",
        order_id: ORDER_ID,
        status: "processing",
        refund_method: "external",
        provider_status: "snpay_uncertain_query_required",
        provider_refund_id: null,
        requested_amount: 50,
        approved_amount: 50,
        currency: "CNY",
        review_note: "德云付 API 退款结果未确认",
      }
    : overrides.refundRow;

  const orderRow = overrides.orderRow === undefined
    ? {
        id: ORDER_ID,
        order_no: "JL202612240537228415",
        status: "delivered",
        payment_status: "paid",
        payment_method: "alipay",
        currency: "CNY",
        total_amount: 68,
        addon_amount: 0,
        refunded_amount: 0,
        refund_status: "none",
      }
    : overrides.orderRow;

  const fakeService = {
    async rpc(fnName, params) {
      calls.rpc.push({ fnName, params });
      if (overrides.rpcHandler) return overrides.rpcHandler(fnName, params);
      if (fnName === "finalize_order_refund_atomic") {
        return {
          data: {
            ok: true,
            idempotent: false,
            refund_id: REFUND_ID,
            order_id: ORDER_ID,
            refunded_amount: 50,
            full_refund: false,
          },
          error: null,
        };
      }
      return { data: null, error: null };
    },
    from(table) {
      if (table === "profiles" || table === "balance_transactions") {
        calls.touchedBalanceTables.push(table);
      }
      const state = { table, op: "select", payload: null, filters: [] };
      const chain = {
        select() { return chain; },
        update(payload) {
          state.op = "update";
          state.payload = payload;
          calls.updates.push({ table, payload, filters: state.filters });
          return chain;
        },
        insert(payload) {
          state.op = "insert";
          state.payload = payload;
          calls.inserts.push({ table, payload });
          return Promise.resolve({ data: payload, error: null });
        },
        eq(k, v) { state.filters.push(["eq", k, v]); return chain; },
        neq(k, v) { state.filters.push(["neq", k, v]); return chain; },
        or(expr) { state.filters.push(["or", expr]); return chain; },
        limit() {
          if (table === "order_deliveries" || table === "order_items") {
            return Promise.resolve({
              data: overrides.hasAnyDelivered ? [{ id: "deliv-1" }] : [],
              error: null,
            });
          }
          return Promise.resolve({ data: [], error: null });
        },
        maybeSingle() {
          if (table === "refund_requests") {
            const hasNeq = state.filters.some(([op]) => op === "neq");
            if (hasNeq) {
              return Promise.resolve({ data: overrides.dupProviderRow ?? null, error: null });
            }
            return Promise.resolve({ data: refundRow, error: null });
          }
          if (table === "orders") {
            return Promise.resolve({ data: orderRow, error: null });
          }
          return Promise.resolve({ data: null, error: null });
        },
        then(resolve, reject) {
          if (state.op === "update" && table === "refund_requests") {
            const rows = overrides.updateReturnRows ?? [{ id: REFUND_ID, refund_no: "RF20261227141445CC6322" }];
            return Promise.resolve({ data: rows, error: overrides.updateError ?? null }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const route = loadTs("app/api/admin/refunds/[refundId]/reconcile/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/admin/api-auth": {
      requireApiSuperAdmin: async () =>
        overrides.authResult ?? {
          ok: true,
          user: { id: "super-admin-1", email: "owner@example.com" },
          supabase: {},
        },
    },
    "@/lib/admin/audit-log-service": {
      writeAdminAuditLog: async (entry) => {
        calls.audits.push(entry);
        return { ok: true };
      },
    },
    "@/lib/admin/dashboard-summary-cache": {
      invalidateDashboardSummaryCache: () => { calls.invalidated.push("dashboard"); },
    },
    "@/lib/cache/server-memory-cache": {
      invalidateServerCache: (ns) => { calls.invalidated.push(ns); },
    },
    "@/lib/notifications/telegram": {
      notifyTelegramRefund: async (payload) => { calls.telegram.push(payload); },
    },
    "@/lib/orders/refund-closure": {
      closeUndeliveredRecordsForRefundedOrder: async () => undefined,
    },
    "@/lib/security/rate-limit": {
      checkRateLimit: () => ({ allowed: true }),
      getAdminRateLimitKey: () => "rl-key",
    },
    "@/lib/supabase/service-role": {
      getSupabaseServiceRoleClient: () => (overrides.noServiceRole ? null : fakeService),
    },
  });

  return { route, calls };
}

function makeReq(body) {
  return new Request(`http://127.0.0.1/api/admin/refunds/${REFUND_ID}/reconcile`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("rejects non-super-admin, invalid UUID, missing CONFIRM, and short note", async () => {
  const unauth = makeHarness({
    authResult: { ok: false, response: Response.json({ error: "forbidden" }, { status: 403 }) },
  });
  const r1 = await unauth.route.POST(makeReq({ action: "confirm_external_succeeded", confirmText: "CONFIRM", note: "ok" }), {
    params: Promise.resolve({ refundId: REFUND_ID }),
  });
  assert.equal(r1.status, 403);

  const { route } = makeHarness();
  const r2 = await route.POST(makeReq({ action: "confirm_external_succeeded", confirmText: "CONFIRM", note: "ok" }), {
    params: Promise.resolve({ refundId: "not-a-uuid" }),
  });
  assert.equal(r2.status, 400);

  const r3 = await route.POST(makeReq({ action: "confirm_external_succeeded", confirmText: "confirm", note: "已核实退回" }), {
    params: Promise.resolve({ refundId: REFUND_ID }),
  });
  assert.equal(r3.status, 400);

  const r4 = await route.POST(makeReq({ action: "confirm_external_succeeded", confirmText: "CONFIRM", note: "a" }), {
    params: Promise.resolve({ refundId: REFUND_ID }),
  });
  assert.equal(r4.status, 400);
});

test("blocks non-processing, balance refund, and balance_credited_ledger_pending records", async () => {
  const nonProc = makeHarness({
    refundRow: {
      id: REFUND_ID,
      refund_no: "RF1",
      order_id: ORDER_ID,
      status: "succeeded",
      refund_method: "external",
      provider_status: "external_alipay_refunded",
      approved_amount: 50,
    },
  });
  assert.equal(
    (await nonProc.route.POST(makeReq({ action: "confirm_external_succeeded", confirmText: "CONFIRM", note: "核销" }), {
      params: Promise.resolve({ refundId: REFUND_ID }),
    })).status,
    409
  );

  const bal = makeHarness({
    refundRow: {
      id: REFUND_ID,
      refund_no: "RF2",
      order_id: ORDER_ID,
      status: "processing",
      refund_method: "balance",
      provider_status: null,
      approved_amount: 50,
    },
  });
  assert.equal(
    (await bal.route.POST(makeReq({ action: "confirm_external_succeeded", confirmText: "CONFIRM", note: "核销" }), {
      params: Promise.resolve({ refundId: REFUND_ID }),
    })).status,
    409
  );

  const ledgerPending = makeHarness({
    refundRow: {
      id: REFUND_ID,
      refund_no: "RF3",
      order_id: ORDER_ID,
      status: "processing",
      refund_method: "external",
      provider_status: "balance_credited_ledger_pending",
      approved_amount: 50,
    },
  });
  assert.equal(
    (await ledgerPending.route.POST(makeReq({ action: "mark_external_failed", confirmText: "CONFIRM", note: "核销" }), {
      params: Promise.resolve({ refundId: REFUND_ID }),
    })).status,
    409
  );
});

test("confirm_external_succeeded enforces non-refundable addon cap and unique providerRefundId", async () => {
  const overCap = makeHarness({
    hasAnyDelivered: true,
    refundRow: {
      id: REFUND_ID,
      refund_no: "RF_CAP",
      order_id: ORDER_ID,
      status: "processing",
      refund_method: "external",
      provider_status: "snpay_uncertain_query_required",
      approved_amount: 65,
      requested_amount: 65,
    },
    orderRow: {
      id: ORDER_ID,
      order_no: "JL_CAP",
      status: "delivered",
      payment_status: "paid",
      payment_method: "alipay",
      total_amount: 68,
      addon_amount: 10,
      refunded_amount: 0,
      refund_status: "none",
    },
  });
  const capRes = await overCap.route.POST(
    makeReq({ action: "confirm_external_succeeded", confirmText: "CONFIRM", note: "测试超额" }),
    { params: Promise.resolve({ refundId: REFUND_ID }) }
  );
  assert.equal(capRes.status, 400);
  const capBody = await capRes.json();
  assert.equal(capBody.code, "REFUND_AMOUNT_EXCEEDS_PRODUCT_CAP");
  assert.equal(overCap.calls.rpc.length, 0);

  const dup = makeHarness({ dupProviderRow: { id: "other-id", refund_no: "RF_OTHER" } });
  const dupRes = await dup.route.POST(
    makeReq({
      action: "confirm_external_succeeded",
      confirmText: "CONFIRM",
      note: "测试重复参考号",
      providerRefundId: "ALI-REF-999",
    }),
    { params: Promise.resolve({ refundId: REFUND_ID }) }
  );
  assert.equal(dupRes.status, 409);
  assert.equal(dup.calls.rpc.length, 0);
});

test("confirm_external_succeeded finalizes via atomic RPC without touching balance tables", async () => {
  const { route, calls } = makeHarness();
  const res = await route.POST(
    makeReq({
      action: "confirm_external_succeeded",
      confirmText: "CONFIRM",
      note: "已通过支付宝手工原路退回 ¥50.00",
      providerRefundId: "ALI-MANUAL-001",
    }),
    { params: Promise.resolve({ refundId: REFUND_ID }) }
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.result.status, "succeeded");
  assert.equal(body.result.provider_status, "external_alipay_refunded");
  assert.equal(body.result.provider_refund_id, "ALI-MANUAL-001");

  const finalizeCall = calls.rpc.find((c) => c.fnName === "finalize_order_refund_atomic");
  assert.ok(finalizeCall, "must invoke finalize_order_refund_atomic");
  assert.equal(finalizeCall.params.p_confirmed_amount, 50);
  assert.equal(finalizeCall.params.p_full_refund, false);
  assert.ok(calls.rpc.some((c) => c.fnName === "sync_referral_commission_for_order"));
  assert.ok(calls.inserts.some((i) => i.table === "refund_status_logs" && i.payload.to_status === "succeeded"));
  assert.ok(calls.invalidated.includes("admin_badges"));
  assert.ok(calls.invalidated.includes("dashboard"));
  assert.equal(calls.audits.length, 1);
  assert.equal(calls.audits[0].action, "refund_manual_reconcile_succeeded");
  assert.equal(calls.touchedBalanceTables.length, 0, "must never touch profiles or balance_transactions");
});

test("confirm_external_succeeded fails closed when atomic RPC rejects or is missing", async () => {
  const rejected = makeHarness({
    rpcHandler: async () => ({ data: null, error: { message: "ORDER_NOT_REFUNDABLE" } }),
  });
  const r1 = await rejected.route.POST(
    makeReq({ action: "confirm_external_succeeded", confirmText: "CONFIRM", note: "测试拒绝" }),
    { params: Promise.resolve({ refundId: REFUND_ID }) }
  );
  assert.equal(r1.status, 409);
  assert.equal(rejected.calls.updates.some((u) => u.table === "orders"), false);

  const missing = makeHarness({
    rpcHandler: async () => ({ data: null, error: { code: "42883", message: "function does not exist" } }),
  });
  const r2 = await missing.route.POST(
    makeReq({ action: "confirm_external_succeeded", confirmText: "CONFIRM", note: "测试缺失" }),
    { params: Promise.resolve({ refundId: REFUND_ID }) }
  );
  assert.equal(r2.status, 503);
  assert.equal(missing.calls.updates.some((u) => u.table === "orders"), false);
});

test("mark_external_failed transitions processing -> failed atomically and rejects concurrent conflict", async () => {
  const ok = makeHarness();
  const r1 = await ok.route.POST(
    makeReq({ action: "mark_external_failed", confirmText: "CONFIRM", note: "德云付未扣款，解锁" }),
    { params: Promise.resolve({ refundId: REFUND_ID }) }
  );
  assert.equal(r1.status, 200);
  const b1 = await r1.json();
  assert.equal(b1.result.status, "failed");
  assert.equal(ok.calls.rpc.length, 0);
  assert.ok(ok.calls.inserts.some((i) => i.table === "refund_status_logs" && i.payload.to_status === "failed"));
  assert.ok(ok.calls.invalidated.includes("admin_badges"));
  assert.equal(ok.calls.audits[0].action, "refund_manual_reconcile_failed");

  const conflict = makeHarness({ updateReturnRows: [] });
  const r2 = await conflict.route.POST(
    makeReq({ action: "mark_external_failed", confirmText: "CONFIRM", note: "并发测试" }),
    { params: Promise.resolve({ refundId: REFUND_ID }) }
  );
  assert.equal(r2.status, 409);
});

test("refunds page integrates reconcile panel while preserving legacy read-only contracts and PATCH 410", () => {
  const pageSrc = readRel("app/admin/refunds/page.tsx");
  assert.match(pageSrc, /\/api\/admin\/refunds\/\$\{encodeURIComponent\(selected\.id\)\}\/reconcile/);
  assert.match(pageSrc, /selected\.status === "processing" &&\s*selected\.refundMethod === "external"/);
  assert.match(pageSrc, /confirm_external_succeeded/);
  assert.match(pageSrc, /mark_external_failed/);
  assert.match(pageSrc, /CONFIRM/);
  assert.match(pageSrc, /jianlian-admin-badges-updated/);
  assert.doesNotMatch(pageSrc, /method:\s*["']PATCH["']/);
  assert.doesNotMatch(pageSrc, /approve_balance|complete_external|mark_processing/);

  const legacyRoute = readRel("app/api/admin/refunds/[refundId]/route.ts");
  assert.match(legacyRoute, /LEGACY_REFUND_REVIEW_DISABLED/);
  assert.match(legacyRoute, /status:\s*410/);
});
