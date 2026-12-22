import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import esbuild from "esbuild";

const root = process.cwd();
const require = createRequire(import.meta.url);

function readRel(relPath) {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

function loadTs(relPath, mocks = {}) {
  const fullPath = path.join(root, relPath);
  const source = fs.readFileSync(fullPath, "utf8");
  const { code } = esbuild.transformSync(source, {
    loader: relPath.endsWith(".tsx") ? "tsx" : "ts",
    format: "cjs",
    target: "node20",
    sourcefile: fullPath,
  });
  const mod = { exports: {} };
  const localRequire = (specifier) => {
    if (specifier === "server-only") return {};
    if (Object.prototype.hasOwnProperty.call(mocks, specifier)) {
      return mocks[specifier];
    }
    if (specifier.startsWith("@/")) {
      const resolved = path.join(root, specifier.slice(2));
      for (const ext of ["", ".ts", ".tsx", ".mjs", ".js"]) {
        const candidate = resolved + ext;
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          if (candidate.endsWith(".ts") || candidate.endsWith(".tsx")) {
            return loadTs(path.relative(root, candidate).replaceAll("\\", "/"), mocks);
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
            return loadTs(path.relative(root, candidate).replaceAll("\\", "/"), mocks);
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

// ============================================================================
// 1. P0-10A: Auto-refund fallback CAS failure, 23505 check, ledger error check, guest block
// ============================================================================

function makeAutoRefundMocks(state) {
  const ops = [];
  const adminAlerts = [];
  const service = {
    async rpc(name) {
      ops.push({ type: "rpc", name });
      if (state.rpcResult) {
        return state.rpcResult;
      }
      return { data: null, error: { code: "42883", message: "function public.system_auto_refund_order_to_balance does not exist" } };
    },
    from(table) {
      let mode = "select";
      let payload = null;
      const filters = {};
      const builder = {
        select(cols) {
          if (mode === "select") builder._select = cols;
          return builder;
        },
        insert(row) {
          mode = "insert";
          payload = row;
          return builder;
        },
        update(patch) {
          mode = "update";
          payload = patch;
          return builder;
        },
        eq(col, val) {
          filters[col] = val;
          return builder;
        },
        in(col, vals) {
          filters[col] = vals;
          return builder;
        },
        async maybeSingle() {
          ops.push({ type: mode, table, filters: { ...filters }, payload });
          if (table === "orders") return { data: state.order, error: null };
          if (table === "profiles") return { data: state.profile, error: null };
          if (table === "balance_transactions") {
            return { data: state.existingTx ?? null, error: null };
          }
          if (table === "refund_requests") {
            return { data: state.existingRefundReq ?? null, error: null };
          }
          return { data: null, error: null };
        },
        async single() {
          ops.push({ type: mode, table, filters: { ...filters }, payload });
          if (table === "refund_requests" && mode === "insert") {
            state.insertedRefundPayload = payload;
            if (state.refundInsertError) {
              return { data: null, error: state.refundInsertError };
            }
            return { data: { id: "rf-uuid-1", refund_no: payload.refund_no }, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve, reject) {
          const run = async () => {
            ops.push({ type: mode, table, filters: { ...filters }, payload });
            if (table === "profiles" && mode === "update") {
              if (state.casAlwaysFail) {
                return { data: [], error: null };
              }
              state.profile = { ...state.profile, balance: payload.balance };
              return { data: [{ id: state.profile.id }], error: null };
            }
            if (table === "balance_transactions" && mode === "insert") {
              if (state.txInsertError) {
                return { data: null, error: state.txInsertError };
              }
              state.insertedTxPayload = payload;
              return { data: [payload], error: null };
            }
            if (table === "refund_requests" && mode === "update") {
              state.refundUpdates.push({ filters: { ...filters }, payload });
              return { data: [{ id: filters.id }], error: null };
            }
            if (table === "refund_status_logs" && mode === "insert") {
              state.statusLogs.push(payload);
              return { data: [payload], error: null };
            }
            if (table === "orders" && mode === "update") {
              state.orderUpdates.push(payload);
              return { data: [{ id: state.order.id }], error: null };
            }
            return { data: [], error: null };
          };
          return run().then(resolve, reject);
        },
      };
      return builder;
    },
  };
  const mod = loadTs("lib/orders/auto-refund-to-balance.ts", {
    "@/lib/orders/refund-closure": { closeUndeliveredRecordsForRefundedOrder: async () => {} },
    "@/lib/notifications/telegram": {
      notifyTelegramRefund: async () => {},
      notifyTelegramAdminAlert: async (payload) => {
        adminAlerts.push(payload);
        return { ok: true };
      },
    },
  });
  return { autoRefundOrderToBalance: mod.autoRefundOrderToBalance, service, ops, adminAlerts };
}

test("[P0-10A] fallback inserts status='processing' first and explicitly flips to 'failed' after 5 CAS failures", async () => {
  const state = {
    order: {
      id: "ord-1",
      order_no: "JL202612170001",
      user_id: "usr-1",
      status: "paid",
      payment_status: "paid",
      total_amount: 100,
      addon_amount: 10,
      refunded_amount: 0,
      refund_status: "none",
      currency: "CNY",
      admin_note: "",
    },
    profile: { id: "usr-1", email: "buyer@example.com", balance: 50 },
    casAlwaysFail: true,
    refundUpdates: [],
    statusLogs: [],
    orderUpdates: [],
  };
  const { autoRefundOrderToBalance, service } = makeAutoRefundMocks(state);

  const res = await autoRefundOrderToBalance(service, {
    orderId: "ord-1",
    amount: 90,
    requestId: "req-cas-fail-1",
    reason: "stockout",
  });

  assert.equal(res.ok, false);
  assert.equal(res.error, "BALANCE_CAS_FAILED");
  assert.equal(state.insertedRefundPayload.status, "processing");
  assert.equal(state.insertedRefundPayload.completed_at, null);
  assert.equal(state.refundUpdates.length, 1);
  assert.equal(state.refundUpdates[0].payload.status, "failed");
  assert.equal(state.refundUpdates[0].payload.provider_status, "balance_cas_failed");
  assert.equal(state.statusLogs.some((l) => l.to_status === "failed"), true);
  assert.equal(state.orderUpdates.length, 0);
});

test("[P0-10A] fallback 23505 conflict MUST verify balance_transactions before allowing idempotent:true", async () => {
  const baseOrder = {
    id: "ord-2",
    order_no: "JL202612170002",
    user_id: "usr-2",
    status: "paid",
    payment_status: "paid",
    total_amount: 80,
    addon_amount: 0,
    refunded_amount: 0,
    refund_status: "none",
    currency: "CNY",
    admin_note: "",
  };

  // Case A: 23505 conflict with NO balance_transactions row (previous attempt failed CAS) -> MUST NOT return idempotent:true
  const stateNoLedger = {
    order: baseOrder,
    profile: { id: "usr-2", email: "buyer2@example.com", balance: 20 },
    refundInsertError: { code: "23505", message: "duplicate key" },
    existingTx: null,
    existingRefundReq: { refund_no: "RF_OLD_FAILED", status: "failed" },
    refundUpdates: [],
    statusLogs: [],
    orderUpdates: [],
  };
  const runA = makeAutoRefundMocks(stateNoLedger);
  const resA = await runA.autoRefundOrderToBalance(runA.service, {
    orderId: "ord-2",
    amount: 80,
    requestId: "req-23505-failed",
    reason: "stockout",
  });
  assert.equal(resA.ok, false);
  assert.equal(resA.idempotent, false);
  assert.equal(resA.error, "REFUND_PREVIOUSLY_FAILED");

  // Case B: 23505 conflict where balance_transactions DOES appear on re-check -> allowed to return idempotent:true
  let txSelectCount = 0;
  const stateWithLedger = {
    order: baseOrder,
    profile: { id: "usr-2", email: "buyer2@example.com", balance: 100 },
    refundInsertError: { code: "23505", message: "duplicate key" },
    existingTx: null,
    refundUpdates: [],
    statusLogs: [],
    orderUpdates: [],
  };
  const runB = makeAutoRefundMocks(stateWithLedger);
  const origFrom = runB.service.from.bind(runB.service);
  runB.service.from = (table) => {
    const q = origFrom(table);
    if (table === "balance_transactions") {
      const origMaybe = q.maybeSingle.bind(q);
      q.maybeSingle = async () => {
        txSelectCount += 1;
        if (txSelectCount === 1) return { data: null, error: null };
        return {
          data: {
            user_id: "usr-2",
            transaction_no: "BT_VERIFIED_1",
            amount: 80,
            metadata: { order_id: "ord-2", refund_no: "RF_VERIFIED_1" },
          },
          error: null,
        };
      };
    }
    return q;
  };
  const resB = await runB.autoRefundOrderToBalance(runB.service, {
    orderId: "ord-2",
    amount: 80,
    requestId: "req-23505-credited",
    reason: "stockout",
  });
  assert.equal(resB.ok, true);
  assert.equal(resB.idempotent, true);
  assert.equal(resB.transactionNo, "BT_VERIFIED_1");
  assert.equal(resB.refundNo, "RF_VERIFIED_1");
});

test("[P0-10A / JL-4] fallback keeps status='processing' with provider_status='balance_credited_ledger_pending' + P0 alert on ledger insert failure, blocks @guest with alert, and narrows isMissingRpcError", async () => {
  // 1. Ledger insert error AFTER CAS balance credit MUST NOT set status='failed' (prevents double refund)
  //    Must mark provider_status='balance_credited_ledger_pending' and emit a P0 critical Telegram alert.
  const stateLedgerErr = {
    order: {
      id: "ord-3",
      order_no: "JL202612170003",
      user_id: "usr-3",
      status: "paid",
      payment_status: "paid",
      total_amount: 50,
      addon_amount: 0,
      refunded_amount: 0,
      refund_status: "none",
      currency: "CNY",
      admin_note: "",
    },
    profile: { id: "usr-3", email: "user3@example.com", balance: 10 },
    txInsertError: { code: "23514", message: "check violation" },
    refundUpdates: [],
    statusLogs: [],
    orderUpdates: [],
  };
  const runErr = makeAutoRefundMocks(stateLedgerErr);
  const resErr = await runErr.autoRefundOrderToBalance(runErr.service, {
    orderId: "ord-3",
    amount: 50,
    requestId: "req-ledger-err",
    reason: "stockout",
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(resErr.ok, false);
  assert.equal(resErr.error, "BALANCE_CREDITED_LEDGER_PENDING");
  const lastRefundPatch = stateLedgerErr.refundUpdates.at(-1).payload;
  assert.notEqual(lastRefundPatch.status, "failed", "MUST NOT flip status to failed after CAS balance credit");
  assert.equal(lastRefundPatch.provider_status, "balance_credited_ledger_pending");
  assert.equal(runErr.adminAlerts.length, 1);
  assert.equal(runErr.adminAlerts[0].severity, "critical");
  assert.match(runErr.adminAlerts[0].category, /BALANCE_CREDITED_LEDGER_PENDING/);

  // 2. Guest pool account blocked before inserting refund_requests AND emits sanitized Telegram alert
  const stateGuest = {
    order: {
      id: "ord-guest",
      order_no: "JL202612170004",
      user_id: "usr-guest",
      status: "paid",
      payment_status: "paid",
      total_amount: 50,
      addon_amount: 0,
      refunded_amount: 0,
      refund_status: "none",
      currency: "CNY",
      admin_note: "",
    },
    profile: { id: "usr-guest", email: "pool01@guest.jianlian.shop", balance: 0 },
    refundUpdates: [],
    statusLogs: [],
    orderUpdates: [],
  };
  const runGuest = makeAutoRefundMocks(stateGuest);
  const resGuest = await runGuest.autoRefundOrderToBalance(runGuest.service, {
    orderId: "ord-guest",
    amount: 50,
    requestId: "req-guest-block",
    reason: "stockout",
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(resGuest.ok, false);
  assert.equal(resGuest.error, "REFUND_GUEST_USER_NOT_ALLOWED");
  assert.equal(stateGuest.insertedRefundPayload, undefined);
  assert.equal(runGuest.adminAlerts.length, 1);
  assert.match(JSON.stringify(runGuest.adminAlerts[0]), /JL202612170004/);
  assert.match(JSON.stringify(runGuest.adminAlerts[0]), /50\.00/);
  assert.match(JSON.stringify(runGuest.adminAlerts[0]), /REFUND_GUEST_USER_NOT_ALLOWED/);
  assert.doesNotMatch(JSON.stringify(runGuest.adminAlerts[0]), /pool01@guest\.jianlian\.shop/);

  // 3. RPC error containing function name (NOT 42883/PGRST202) MUST NOT fall back to CAS flow,
  //    and RPC REFUND_GUEST_USER_NOT_ALLOWED must also emit Telegram alert.
  const stateRpcBizErr = {
    rpcResult: {
      data: null,
      error: { code: "P0001", message: "system_auto_refund_order_to_balance: REFUND_GUEST_USER_NOT_ALLOWED" },
    },
    order: { id: "ord-rpc-guest", order_no: "JL202612170005", currency: "CNY" },
    profile: { id: "usr-g2", email: "pool02@guest.jianlian.shop", balance: 0 },
    refundUpdates: [],
    statusLogs: [],
    orderUpdates: [],
  };
  const runRpcErr = makeAutoRefundMocks(stateRpcBizErr);
  const resRpcErr = await runRpcErr.autoRefundOrderToBalance(runRpcErr.service, {
    orderId: "ord-rpc-guest",
    amount: 30,
    requestId: "req-rpc-biz-err",
    reason: "stockout",
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(resRpcErr.ok, false);
  assert.match(resRpcErr.error, /REFUND_GUEST_USER_NOT_ALLOWED/);
  assert.equal(stateRpcBizErr.insertedRefundPayload, undefined, "Non-missing RPC error must NOT enter fallback");
  assert.equal(runRpcErr.adminAlerts.length, 1);
  assert.match(JSON.stringify(runRpcErr.adminAlerts[0]), /JL202612170005/);
});

// ============================================================================
// 2. P0-10B: Migration contract check for 3 RPCs (sb_secret_, addon_amount, guest guard)
// ============================================================================

test("[P0-10B] forward-only RPC migration upgrades all 3 RPCs to 3-source sb_secret_ check without touching BEP20 auto-settlement", () => {
  const sql = readRel("supabase/migrations/20261217140000_rpc_sb_secret_and_auto_refund_hardening.sql");
  assert.match(sql, /DO NOT EXECUTE WITHOUT SEPARATE PRODUCTION AUTHORIZATION/);
  assert.match(sql, /set local lock_timeout = '5s';/i);
  assert.match(sql, /set local statement_timeout = '60s';/i);

  // All 3 RPCs present and upgraded with 3-source service_role check
  const threeSourceMatches = sql.match(/v_session_role = 'service_role' or v_auth_role = 'service_role' or v_jwt_role = 'service_role'/g) ?? [];
  assert.equal(threeSourceMatches.length, 3, "All 3 RPCs must use 3-source service_role detection");

  assert.match(sql, /create or replace function public\.system_auto_refund_order_to_balance/);
  assert.match(sql, /coalesce\(v_order\.addon_amount,\s*0\)/);
  assert.match(sql, /%@guest\.jianlian\.shop/);
  assert.match(sql, /REFUND_GUEST_USER_NOT_ALLOWED/);

  assert.match(sql, /create or replace function public\.publish_legal_document_atomic/);
  assert.match(sql, /not public\.is_super_admin\(p_published_by\)/);

  assert.match(sql, /create or replace function public\.complete_account_recharge_late_payment_manual_v1/);
  assert.match(sql, /not public\.is_admin\(p_admin_id\)/);

  // Must NEVER touch BEP20 automatic settlement
  assert.doesNotMatch(sql, /settle_bep20_automatic_overpayment|settle_bep20_underpayment_to_wallet/i);
});

// ============================================================================
// 3. P0-4 & P2-3: Eco transfer orphan sweeper, refund error checks, OTP CAS loop,
//    streaming 32KB raw-byte reader, source check, isolated rate limit
// ============================================================================

test("[P0-4] retryPendingEcoTransfersBatch re-submits orphans, refunds AUDIT_ORDER_EXPIRED with error check, never self-refunds on 5xx", async () => {
  const rows = [
    {
      transfer_id: "eco_jl_wt_11111111111111111111",
      target_site: "weavetok",
      normalized_email: "a@example.com",
      email_sha256: "a".repeat(64),
      amount_cents: 1000,
      fund_source: "paid_balance",
      frozen_at_unix: 1797400000,
      expires_at_unix: 1797486400,
      source_freeze_proof: "A".repeat(86) + "==",
      hub_submit_attempts: 1,
      metadata: {},
    },
    {
      transfer_id: "eco_jl_nf_22222222222222222222",
      target_site: "naifuair",
      normalized_email: "b@example.com",
      email_sha256: "b".repeat(64),
      amount_cents: 2000,
      fund_source: "paid_balance",
      frozen_at_unix: 1797300000,
      expires_at_unix: 1797386400,
      source_freeze_proof: "B".repeat(86) + "==",
      hub_submit_attempts: 2,
      metadata: {},
    },
    {
      transfer_id: "eco_jl_wt_33333333333333333333",
      target_site: "weavetok",
      normalized_email: "c@example.com",
      email_sha256: "c".repeat(64),
      amount_cents: 3000,
      fund_source: "paid_balance",
      frozen_at_unix: 1797410000,
      expires_at_unix: 1797496400,
      source_freeze_proof: "C".repeat(86) + "==",
      hub_submit_attempts: 1,
      metadata: {},
    },
    {
      transfer_id: "eco_jl_nf_44444444444444444444",
      target_site: "naifuair",
      normalized_email: "d@example.com",
      email_sha256: "d".repeat(64),
      amount_cents: 4000,
      fund_source: "paid_balance",
      frozen_at_unix: 1797415000,
      expires_at_unix: 1797501400,
      source_freeze_proof: "D".repeat(86) + "==",
      hub_submit_attempts: 1,
      metadata: {},
    },
  ];

  const rpcCalls = [];
  const updates = [];
  const fakeService = {
    async rpc(name, args) {
      rpcCalls.push({ name, args });
      if (args.p_transfer_id === "eco_jl_nf_44444444444444444444") {
        return { data: null, error: { message: "DB_LOCK_TIMEOUT" } };
      }
      return { data: { ok: true }, error: null };
    },
    from(table) {
      let op = "select";
      let patch = null;
      const filters = {};
      const chain = {
        select() { return chain; },
        update(p) { op = "update"; patch = p; return chain; },
        eq(k, v) { filters[k] = v; return chain; },
        is(k, v) { filters[k] = v; return chain; },
        order() { return chain; },
        limit() { return chain; },
        then(resolve, reject) {
          const run = async () => {
            if (table === "eco_transfer_out" && op === "select") {
              return { data: rows, error: null };
            }
            if (table === "eco_transfer_out" && op === "update") {
              updates.push({ filters: { ...filters }, patch });
              return { data: [], error: null };
            }
            return { data: [], error: null };
          };
          return run().then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const svc = loadTs("lib/eco-transfer/service.ts", {
    "@/lib/auth/guest-user": { isGuestAuthUser: () => false },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
    "./config": {
      getEcoTransferConfig: () => ({
        enabled: true,
        configured: true,
        hubBaseUrl: "http://127.0.0.1:7010",
        jianlianKeyId: "jianlian-v1",
        jianlianPrivateKeyPem: "",
        hubPublicKeyPem: "",
        auditExpireSeconds: 86400,
        missing: [],
      }),
    },
    "./hub-client": {
      lookupEcoTargetAccount: async () => ({ ok: true }),
      submitEcoAuditToHub: async (payload) => {
        if (payload.transfer_id.includes("1111")) {
          return { ok: true, status: 200, alreadySubmitted: true };
        }
        if (payload.transfer_id.includes("2222")) {
          return { ok: false, kind: "deterministic_reject", status: 410, code: "AUDIT_ORDER_EXPIRED", message: "expired" };
        }
        if (payload.transfer_id.includes("3333")) {
          return { ok: false, kind: "retryable_failure", status: 504, code: "HUB_SUBMIT_FAILED", message: "timeout" };
        }
        return { ok: false, kind: "deterministic_reject", status: 422, code: "TARGET_REJECTED", message: "rejected" };
      },
    },
    "./otp-service": { sendEcoTransferEmailOtp: async () => ({}), verifyAndConsumeEcoTransferOtp: async () => ({}) },
  });

  const result = await svc.retryPendingEcoTransfersBatch({ limit: 20, dryRun: false, service: fakeService });
  assert.equal(result.scanned, 4);
  assert.equal(result.submitted, 1);
  assert.equal(result.refunded, 1);
  assert.equal(result.retryable, 1);
  assert.equal(result.failed, 1);
  assert.equal(result.ok, false); // Because the 4th item's refund RPC returned an error!

  // Only 2 deterministic rejects triggered refund RPC; timeout item (3333) NEVER self-refunded
  assert.equal(rpcCalls.length, 2);
  assert.equal(rpcCalls[0].args.p_transfer_id, "eco_jl_nf_22222222222222222222");
  assert.equal(rpcCalls[0].args.p_reason, "audit_expired");
  assert.equal(rpcCalls[1].args.p_transfer_id, "eco_jl_nf_44444444444444444444");
  assert.equal(rpcCalls[1].args.p_reason, "hub_rejected_4xx");
});

test("[P0-4] internal retry-pending route enforces verifyInternalSecret + POST-only writes & systemd templates exist", async () => {
  const prevSecret = process.env.ECO_TRANSFER_RETRY_SECRET;
  process.env.ECO_TRANSFER_RETRY_SECRET = "test-eco-retry-secret-999";
  try {
    const batchCalls = [];
    const route = loadTs("app/api/internal/eco-transfer/retry-pending/route.ts", {
      "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
      "@/lib/eco-transfer/service": {
        retryPendingEcoTransfersBatch: async (opts) => {
          batchCalls.push(opts);
          return { ok: true, dryRun: Boolean(opts.dryRun), scanned: 0, submitted: 0, refunded: 0, retryable: 0, failed: 0, items: [] };
        },
      },
      "@/lib/security/rate-limit": {
        checkRateLimit: () => ({ allowed: true }),
        getInternalTaskRateLimitKey: () => "k",
        getRequestSourceKey: () => "src",
        readBoundedRawBytes: async (req) => ({ ok: true, bytes: Buffer.from(await req.arrayBuffer()) }),
      },
    });

    const getMutate = await route.GET(new Request("http://127.0.0.1:3001/api/internal/eco-transfer/retry-pending"));
    assert.equal(getMutate.status, 405);

    const postBad = await route.POST(
      new Request("http://127.0.0.1:3001/api/internal/eco-transfer/retry-pending", {
        method: "POST",
        headers: { "x-internal-job-secret": "wrong" },
      }),
    );
    assert.equal(postBad.status, 401);

    const postOk = await route.POST(
      new Request("http://127.0.0.1:3001/api/internal/eco-transfer/retry-pending", {
        method: "POST",
        headers: { "x-internal-job-secret": "test-eco-retry-secret-999", "content-type": "application/json" },
        body: JSON.stringify({ limit: 15 }),
      }),
    );
    assert.equal(postOk.status, 200);
    assert.equal(batchCalls.length, 1);
    assert.equal(batchCalls[0].limit, 15);
    assert.equal(batchCalls[0].dryRun, false);
  } finally {
    if (prevSecret === undefined) delete process.env.ECO_TRANSFER_RETRY_SECRET;
    else process.env.ECO_TRANSFER_RETRY_SECRET = prevSecret;
  }

  const svcUnit = readRel("ops/systemd/jianlian-eco-transfer-retry-pending.service");
  const timerUnit = readRel("ops/systemd/jianlian-eco-transfer-retry-pending.timer");
  assert.match(svcUnit, /\/api\/internal\/eco-transfer\/retry-pending/);
  assert.match(svcUnit, /EnvironmentFile=\/etc\/jianlian\/eco-transfer-retry\.env/);
  assert.match(svcUnit, /flock/);
  // JL-1: No backslash escapes, no unescaped systemd % specifiers (e.g. %s),
  // no secret in curl cmdline (-H "X-Internal-Job-Secret..."), must pipe secret via stdin into curl -K -
  const execStartLine = svcUnit.split(/\r?\n/).find((l) => l.startsWith("ExecStart=")) || "";
  assert.doesNotMatch(execStartLine, /\\/, "systemd ExecStart must not rely on C-unescaped backslashes inside single quotes");
  assert.doesNotMatch(execStartLine, /(?<!%)%[a-zA-Z]/, "systemd ExecStart must not contain unescaped systemd % specifiers like %s");
  assert.doesNotMatch(execStartLine, /-H\s+"X-Internal-Job-Secret/, "secret must never be passed on curl cmdline");
  assert.match(execStartLine, /(?:echo|printf)[\s\S]*X-Internal-Job-Secret[\s\S]*\|\s*\/usr\/bin\/curl[\s\S]*-K\s+-/);
  assert.match(timerUnit, /OnUnitInactiveSec=5min/);
});

test("[P2-3] OTP wrong-code CAS retry loop never loses concurrent attempt increments", async () => {
  let dbAttempts = 3;
  let dbInvalidatedAt = null;
  let simulatedContentionOnce = true;

  const fakeService = {
    from(table) {
      assert.equal(table, "eco_transfer_otps");
      let op = "select";
      let patch = null;
      const filters = {};
      const chain = {
        select() { return chain; },
        update(p) { op = "update"; patch = p; return chain; },
        eq(k, v) { filters[k] = v; return chain; },
        is(k, v) { filters[k] = v; return chain; },
        lt() { return chain; },
        async maybeSingle() {
          return {
            data: {
              otp_id: "11111111-1111-4111-8111-111111111111",
              user_id: "user-1",
              target_site: "weavetok",
              fund_source: "paid_balance",
              amount_cents: 500,
              code_sha256: "0".repeat(64),
              attempts: dbAttempts,
              expires_at: new Date(Date.now() + 120_000).toISOString(),
              consumed_at: null,
              invalidated_at: dbInvalidatedAt,
            },
            error: null,
          };
        },
        then(resolve, reject) {
          const run = async () => {
            if (op === "update") {
              // Simulate a concurrent wrong submission incrementing 3 -> 4 before our first CAS lands
              if (simulatedContentionOnce) {
                simulatedContentionOnce = false;
                dbAttempts = 4;
                return { data: [], error: null };
              }
              if (filters.attempts === dbAttempts && !dbInvalidatedAt) {
                dbAttempts = patch.attempts;
                if (patch.invalidated_at) dbInvalidatedAt = patch.invalidated_at;
                return { data: [{ attempts: dbAttempts, invalidated_at: dbInvalidatedAt }], error: null };
              }
              return { data: [], error: null };
            }
            return { data: [], error: null };
          };
          return run().then(resolve, reject);
        },
      };
      return chain;
    },
  };

  const otpSvc = loadTs("lib/eco-transfer/otp-service.ts", {
    "@/lib/email/provider": { sendEmail: async () => ({ status: "sent" }) },
  });

  const res = await otpSvc.verifyAndConsumeEcoTransferOtp({
    service: fakeService,
    userId: "user-1",
    otpId: "11111111-1111-4111-8111-111111111111",
    code: "999999",
    targetSite: "weavetok",
    fundSource: "paid_balance",
    amountCents: 500,
  });

  assert.equal(res.ok, false);
  assert.equal(dbAttempts, 5, "CAS retry must re-read 4 and atomically increment to 5");
  assert.ok(dbInvalidatedAt, "OTP must be invalidated on 5th failed attempt");
  assert.equal(res.remainingAttempts, 0);
});

test("[P2-3] internal finalize/refund enforce loopback source check, streaming 32KB ceiling, and isolated rate limit policy", async () => {
  const { assertEcoInternalCallbackSource } = loadTs("lib/eco-transfer/internal-source.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
  });

  // Public Cloudflare header -> 403
  const cfBlocked = assertEcoInternalCallbackSource(
    new Request("http://127.0.0.1:3001/api/internal/eco-transfer/finalize", {
      method: "POST",
      headers: { "cf-connecting-ip": "203.0.113.10" },
    }),
  );
  assert.equal(cfBlocked.ok, false);
  assert.equal(cfBlocked.response.status, 403);

  // Public X-Forwarded-For -> 403
  const xffBlocked = assertEcoInternalCallbackSource(
    new Request("http://127.0.0.1:3001/api/internal/eco-transfer/refund", {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.7" },
    }),
  );
  assert.equal(xffBlocked.ok, false);
  assert.equal(xffBlocked.response.status, 403);

  // Direct loopback Hub request -> allowed
  const loopbackOk = assertEcoInternalCallbackSource(
    new Request("http://127.0.0.1:3001/api/internal/eco-transfer/finalize", {
      method: "POST",
      headers: { "x-eco-caller": "hub", "x-eco-key-id": "hub-v1" },
    }),
  );
  assert.equal(loopbackOk.ok, true);

  // Streaming 32KB ceiling rejects oversized chunked body without Content-Length
  const { readBoundedRawBytes } = loadTs("lib/security/rate-limit.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
  });
  const bigStream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(20 * 1024));
      controller.enqueue(new Uint8Array(20 * 1024));
      controller.close();
    },
  });
  const chunkedReq = new Request("http://127.0.0.1:3001/api/internal/eco-transfer/finalize", {
    method: "POST",
    body: bigStream,
    duplex: "half",
  });
  const readRes = await readBoundedRawBytes(chunkedReq, 32 * 1024);
  assert.equal(readRes.ok, false);
  assert.equal(readRes.response.status, 413);

  // Finalize & refund routes do NOT use shared public payment_callback policy,
  // and JL-5: caller rate limiting MUST execute AFTER Ed25519 verification (pre-verify only limits by IP).
  for (const rel of [
    "app/api/internal/eco-transfer/finalize/route.ts",
    "app/api/internal/eco-transfer/refund/route.ts",
  ]) {
    const src = readRel(rel);
    assert.doesNotMatch(src, /"payment_callback"/);
    assert.match(src, /"eco_internal_callback"/);
    const ipRlIdx = src.indexOf(":ip:");
    const verifyIdx = src.indexOf("verifyIncomingEcoHttpRequest(");
    const callerRlIdx = src.indexOf(":caller:${verified.caller}");
    assert.ok(ipRlIdx > 0 && verifyIdx > ipRlIdx, `${rel}: IP flood limit must run before Ed25519 verification`);
    assert.ok(callerRlIdx > verifyIdx, `${rel}: caller rate limit must run AFTER Ed25519 verification`);
  }
  const internalSourceSrc = readRel("lib/eco-transfer/internal-source.ts");
  assert.doesNotMatch(
    internalSourceSrc,
    /headers\.get\(["']x-eco-(caller|key-id)["']\)/i,
    "internal-source must not read unverified caller headers",
  );

  // Runtime check: forged unsigned X-Eco-Caller: hub must return 401 and NEVER touch caller rate-limit bucket
  const rlCalls = [];
  const finalizeRoute = loadTs("app/api/internal/eco-transfer/finalize/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/eco-transfer/config": {
      getEcoTransferConfig: () => ({ hubPublicKeyPem: "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa=\n-----END PUBLIC KEY-----" }),
    },
    "@/lib/eco-transfer/service": {
      consumePersistentInternalNonce: async () => true,
      finalizeEcoTransferOutFromHub: async () => ({ ok: true, data: {} }),
    },
    "@/lib/security/rate-limit": {
      checkRateLimit: (policy, key) => {
        rlCalls.push({ policy, key });
        return { allowed: true };
      },
      hashRateLimitValue: (v) => `h_${v}`,
      readBoundedRawBytes: async (req) => ({ ok: true, bytes: Buffer.from(await req.arrayBuffer()) }),
    },
  });
  const forgedRes = await finalizeRoute.POST(
    new Request("http://127.0.0.1:3001/api/internal/eco-transfer/finalize", {
      method: "POST",
      headers: {
        "x-eco-caller": "hub",
        "x-eco-key-id": "hub-v1",
        "x-eco-timestamp": String(Math.floor(Date.now() / 1000)),
        "x-eco-nonce": "0".repeat(32),
        "x-eco-signature": "A".repeat(86) + "==",
      },
      body: JSON.stringify({ transfer_id: "eco_jl_wt_0123456789abcdef0123" }),
    }),
  );
  assert.equal(forgedRes.status, 401);
  assert.equal(rlCalls.length, 1);
  assert.match(rlCalls[0].key, /^eco_internal_finalize:ip:/);
  assert.equal(rlCalls.some((c) => c.key.includes(":caller:")), false, "Forged unsigned header must not consume caller bucket");
});

test("[JL-5] hub-client submitEcoAuditToHub narrows deterministic_reject strictly to safe business-reject allowlist", async () => {
  const { generateKeyPairSync } = await import("node:crypto");
  const keys = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const hubClient = loadTs("lib/eco-transfer/hub-client.ts", {
    "./config": {
      getEcoTransferConfig: () => ({
        enabled: true,
        configured: true,
        hubBaseUrl: "http://127.0.0.1:7010",
        jianlianKeyId: "jianlian-v1",
        jianlianPrivateKeyPem: keys.privateKey,
        hubPublicKeyPem: keys.publicKey,
        auditExpireSeconds: 86400,
        missing: [],
      }),
    },
  });

  const samplePayload = {
    transfer_id: "eco_jl_wt_0123456789abcdef0123",
    source_site: "jianlian",
    target_site: "weavetok",
    email: "u@example.com",
    email_sha256: "a".repeat(64),
    amount_cents: 1000,
    fund_source: "paid_balance",
    source_account_summary: { registered_days: 10, total_paid_cents: 5000, recent_order_summary: "1 order" },
    frozen_at: 1797400000,
    expires_at: 1797486400,
    source_freeze_proof: "A".repeat(86) + "==",
  };

  const origFetch = globalThis.fetch;
  try {
    // Allowlisted codes on 4xx => deterministic_reject
    for (const [status, code] of [
      [403, "ONE_WAY_VALVE_BLOCKED"],
      [422, "TARGET_ACCOUNT_NOT_FOUND"],
      [403, "TARGET_ACCOUNT_DISABLED"],
      [403, "EMAIL_NOT_VERIFIED"],
      [410, "AUDIT_ORDER_EXPIRED"],
    ]) {
      globalThis.fetch = async () =>
        new Response(JSON.stringify({ code, message: "biz reject" }), { status });
      const res = await hubClient.submitEcoAuditToHub(samplePayload);
      assert.equal(res.ok, false);
      assert.equal(res.kind, "deterministic_reject", `${status} ${code} must be deterministic_reject`);
      assert.equal(res.code, code);
    }

    // Non-allowlisted 400 / 403 / 422 (e.g. WAF 403, unknown 422, malformed 400) => MUST be retryable_failure
    for (const [status, code] of [
      [403, "WAF_BLOCKED"],
      [422, "TARGET_REJECTED"],
      [400, "INVALID_PAYLOAD"],
      [403, ""],
      [500, "TARGET_ACCOUNT_NOT_FOUND"],
    ]) {
      globalThis.fetch = async () =>
        new Response(JSON.stringify({ code, message: "unexpected" }), { status });
      const res = await hubClient.submitEcoAuditToHub(samplePayload);
      assert.equal(res.ok, false);
      assert.equal(res.kind, "retryable_failure", `${status} ${code || "<empty>"} must stay retryable_failure`);
    }
  } finally {
    globalThis.fetch = origFetch;
  }
});

// ============================================================================
// 4. Supabase 90% Egress / Log Ingestion Hemostasis + 2 Small High-Value Fixes
// ============================================================================

test("[Egress] page-view avoids auth and IP collection, deduplicates in bounded LRU, and flushes in batches of 50", async () => {
  const { createPageViewBuffer, hasSupabaseAuthCookie } = loadTs("lib/analytics/page-view-buffer.ts");

  assert.equal(hasSupabaseAuthCookie(new Request("https://www.jianlian.shop/api/analytics/page-view")), false);
  assert.equal(
    hasSupabaseAuthCookie(
      new Request("https://www.jianlian.shop/api/analytics/page-view", {
        headers: { cookie: "theme=light; locale=zh" },
      }),
    ),
    false,
  );
  assert.equal(
    hasSupabaseAuthCookie(
      new Request("https://www.jianlian.shop/api/analytics/page-view", {
        headers: { cookie: "locale=zh; sb-qvbovrvybirscaurwuov-auth-token=abc" },
      }),
    ),
    true,
  );

  const batches = [];
  const buf = createPageViewBuffer({
    duplicateWindowMs: 2500,
    maxDedupEntries: 100,
    flushIntervalMs: 12_000,
    flushBatchSize: 50,
    writeBatch: async (rows) => {
      batches.push(rows);
      return { error: null };
    },
  });

  const makeRow = (i) => ({
    page_path: `/products/p-${i}`,
    referrer_path: null,
    visitor_key: `anon:v-${i}`,
    user_id: null,
    session_key: null,
    user_agent_hash: null,
    ip_hash: null,
    metadata: { source: "frontend_page_view", version: 2, page_type: "product_detail", environment: "test" },
  });

  // 2.5s duplicate suppressed in-memory with zero DB calls
  const t0 = 1_700_000_000_000;
  assert.equal(buf.enqueue(makeRow(0), t0).duplicate, false);
  assert.equal(buf.enqueue(makeRow(0), t0 + 1000).duplicate, true);
  assert.equal(buf.enqueue(makeRow(0), t0 + 3000).duplicate, false);

  // Fill up to 50 total entries -> triggers single batch write of 50 rows
  for (let i = 1; i <= 48; i += 1) {
    buf.enqueue(makeRow(i), t0 + 3000);
  }
  await buf.flush();
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 50);

  // Verify route source uses only anonymous keys & pageViewBuffer and no DB duplicate SELECT
  const pvRoute = readRel("app/api/analytics/page-view/route.ts");
  assert.doesNotMatch(pvRoute, /getUser|hasSupabaseAuthCookie|getTrustedClientIp/);
  assert.match(pvRoute, /pageViewBuffer\.enqueue/);
  assert.doesNotMatch(pvRoute, /\.from\("page_visit_events"\)\s*\.select/);
});

test("[Egress / JL-3] settings/public & lib/settings/server use cookie-free static anon client, consistent concurrent degraded payloads, and active admin_badges invalidation", async () => {
  const supabaseServer = readRel("lib/supabase/server.ts");
  const settingsServer = readRel("lib/settings/server.ts");
  const settingsPublicRoute = readRel("app/api/settings/public/route.ts");
  const cacheTags = readRel("lib/cache/cache-tags.ts");

  assert.match(supabaseServer, /export function getSupabasePublicAnonClient\(/);
  assert.match(supabaseServer, /persistSession:\s*false/);
  assert.match(supabaseServer, /autoRefreshToken:\s*false/);

  assert.match(settingsServer, /createSingletonTtlCache/);
  assert.match(settingsServer, /namespaces:\s*\["settings"\]/);
  assert.match(settingsServer, /getSupabasePublicAnonClient\(\)/);
  assert.match(settingsPublicRoute, /createSingletonTtlCache/);
  assert.match(settingsPublicRoute, /namespaces:\s*\["settings"\]/);
  assert.match(settingsPublicRoute, /getSupabasePublicAnonClient\(\)/);
  assert.doesNotMatch(settingsPublicRoute, /getSupabaseServerClient/);
  assert.match(settingsPublicRoute, /public,\s*max-age=30,\s*s-maxage=60,\s*stale-while-revalidate=120/);
  assert.match(cacheTags, /export function revalidateSiteSettingsCache\(\)[\s\S]*invalidateServerCache\("settings"\)/);

  // Runtime test: concurrent degraded /api/settings/public requests sharing inFlight MUST both get identical degradedPayload
  let releaseQuery;
  const gate = new Promise((resolve) => {
    releaseQuery = resolve;
  });
  const routeMod = loadTs("app/api/settings/public/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/dev/public-storefront-mirror": { tryProxyDevPublicMirrorJson: async () => null },
    "@/lib/payments/storefront-usdt-rate": {
      resolveStorefrontUsdtRate: async () => ({ rate: 7.25, effectiveDate: "2026-12-17" }),
    },
    "@/lib/supabase/server": {
      hasSupabaseServerConfig: () => true,
      getSupabaseServerClient: () => {
        throw new Error("cookies() client must NEVER be called by /api/settings/public");
      },
      getSupabasePublicAnonClient: () => ({
        from(table) {
          const chain = {
            select() { return chain; },
            eq() { return chain; },
            or() { return chain; },
            order() { return chain; },
            then(resolve, reject) {
              const run = async () => {
                await gate;
                if (table === "announcements") {
                  return { data: [{ id: "ann-1", title: "Notice" }], error: null };
                }
                return { data: null, error: { message: 'relation "site_settings" does not exist', code: "42P01" } };
              };
              return run().then(resolve, reject);
            },
          };
          return chain;
        },
      }),
    },
  });

  const p1 = routeMod.GET();
  const p2 = routeMod.GET();
  releaseQuery();
  const [r1, r2] = await Promise.all([p1, p2]);
  const [b1, b2] = await Promise.all([r1.json(), r2.json()]);
  assert.equal(b1.needsMigration, true);
  assert.equal(b2.needsMigration, true, "Concurrent inFlight waiter must receive identical needsMigration degradedPayload");
  assert.equal(b1.settings.usdt_display_rate, 7.25);
  assert.equal(b2.settings.usdt_display_rate, 7.25);
  assert.equal(r1.headers.get("cache-control"), "no-store");
  assert.equal(r2.headers.get("cache-control"), "no-store");

  // admin_badges namespace is actively invalidated across ticket / refund / agent / privacy write routes
  for (const routePath of [
    "app/api/tickets/route.ts",
    "app/api/admin/tickets/route.ts",
    "app/api/admin/orders/[orderId]/refund/route.ts",
    "app/api/account/agent-api/route.ts",
    "app/api/admin/agents/route.ts",
    "app/api/account/privacy/route.ts",
    "app/api/admin/privacy-requests/route.ts",
  ]) {
    assert.match(readRel(routePath), /invalidateServerCache\("admin_badges"\)/, `${routePath} must invalidate admin_badges`);
  }
  assert.match(readRel("app/api/admin/refunds/[refundId]/route.ts"), /LEGACY_REFUND_REVIEW_DISABLED/);
});

test("[Egress] admin pending-badges caches 30s server-side and AdminSidebar pauses in background + throttles focus 30s", () => {
  const badgesRoute = readRel("app/api/admin/pending-badges/route.ts");
  const sidebar = readRel("components/admin/AdminSidebar.tsx");

  assert.match(badgesRoute, /PENDING_BADGES_CACHE_TTL_MS\s*=\s*30_000/);
  assert.match(badgesRoute, /createSingletonTtlCache/);
  assert.match(sidebar, /document\.visibilityState === "hidden"/);
  assert.match(sidebar, /FOCUS_THROTTLE_MS\s*=\s*30_000/);
  assert.match(sidebar, /visibilitychange/);
});

test("[Egress / JL-2] consistency scanner uses explicit allowlists (incl. OP-005 columns) and deterministic .order('id') pagination", async () => {
  const scannerSrc = readRel("lib/consistency/scanner.ts");
  const orderCalls = [];
  const fakeService = {
    from(table) {
      let orderedBy = null;
      const chain = {
        select() { return chain; },
        order(col, opts) {
          orderedBy = { table, col, ascending: opts?.ascending };
          orderCalls.push(orderedBy);
          return chain;
        },
        range() {
          if (table === "order_payments") {
            return Promise.resolve({
              data: [
                {
                  id: "p-1",
                  payment_no: "PAY1",
                  order_id: "ord-a",
                  amount: 10,
                  payable_amount: 10,
                  business_type: "order",
                  currency: "CNY",
                  status: "paid",
                  provider_trade_no: "TRADE_DUP_999",
                  transaction_reference: null,
                },
                {
                  id: "p-2",
                  payment_no: "PAY2",
                  order_id: "ord-b",
                  amount: 10,
                  payable_amount: 10,
                  business_type: "order",
                  currency: "CNY",
                  status: "paid",
                  provider_trade_no: "TRADE_DUP_999",
                  transaction_reference: null,
                },
              ],
              error: null,
            });
          }
          return Promise.resolve({ data: [], error: null });
        },
      };
      return chain;
    },
  };

  const { CONSISTENCY_SCAN_TABLE_COLUMNS, runDataConsistencyScan } = loadTs("lib/consistency/scanner.ts", {
    "@/lib/admin/audit-log-service": { writeAdminAuditLog: async () => {} },
    "@/lib/supabase/service-role": { getSupabaseServiceRoleClient: () => fakeService },
  });

  const expectedTables = [
    "orders",
    "order_items",
    "order_payments",
    "payment_sessions",
    "account_recharges",
    "balance_transactions",
    "refund_requests",
    "digital_inventory",
    "order_deliveries",
  ];
  assert.deepEqual(Object.keys(CONSISTENCY_SCAN_TABLE_COLUMNS).sort(), [...expectedTables].sort());
  for (const [table, cols] of Object.entries(CONSISTENCY_SCAN_TABLE_COLUMNS)) {
    assert.doesNotMatch(cols, /\*/, `${table} must not use SELECT *`);
    assert.doesNotMatch(cols, /\b(metadata|product_snapshot|content|encrypted_content|delivery_status_snapshot|proof_urls)\b/, `${table} must exclude large JSONB/secret columns`);
  }
  assert.match(CONSISTENCY_SCAN_TABLE_COLUMNS.order_payments, /\bprovider_trade_no\b/);
  assert.match(CONSISTENCY_SCAN_TABLE_COLUMNS.order_payments, /\bbusiness_type\b/);
  assert.match(CONSISTENCY_SCAN_TABLE_COLUMNS.order_payments, /\bpayable_amount\b/);

  // safeSelect uses columns + deterministic id ordering
  const safeSelectBlock = scannerSrc.slice(scannerSrc.indexOf("async function safeSelect"), scannerSrc.indexOf("export async function runDataConsistencyScan"));
  assert.doesNotMatch(safeSelectBlock, /\.select\("\*"\)/);
  assert.match(safeSelectBlock, /\.select\(columns\)/);
  assert.match(safeSelectBlock, /\.order\("id",\s*\{\s*ascending:\s*true\s*\}\)/);

  // Runtime scan detects OP-005 duplicate provider_trade_no and orders all 9 tables by id asc
  const scanRes = await runDataConsistencyScan({ persist: false });
  assert.equal(orderCalls.length, 9);
  for (const call of orderCalls) {
    assert.equal(call.col, "id");
    assert.equal(call.ascending, true);
  }
  assert.equal(scanRes.issues.some((i) => i.ruleCode === "OP-005" && i.entityId === "TRADE_DUP_999"), true);
});

test("[Bonus fixes] /api/otp/[token] enforces IP-only rate limit before per-token limit & reconciliation maps alipay_invoice", () => {
  const otpRoute = readRel("app/api/otp/[token]/route.ts");
  const ipLimitIdx = otpRoute.indexOf('checkRateLimit("otp_proxy_ip"');
  const tokenLimitIdx = otpRoute.indexOf('checkRateLimit("catalog_read"');
  assert.ok(ipLimitIdx > 0, "IP-only rate limit must exist in /api/otp/[token]");
  assert.ok(tokenLimitIdx > ipLimitIdx, "IP-only rate limit must execute before per-token rate limit");

  const reconSrc = readRel("lib/payments/reconciliation-service.ts");
  assert.match(reconSrc, /session\.channelCode === "alipay_invoice"\s*\?\s*"alipay_invoice"/);
});
