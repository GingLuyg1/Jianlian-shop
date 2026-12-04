import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  CHANNEL_PATHS,
  parseRelayTarget,
} from "../../infra/payment-callback-relay/src/relay.mjs";
import {
  TRC20_SCANNER_URL,
  createOrderDrivenMonitor,
  runTrc20RechargeScan,
} from "../../scripts/ops/recharge-order-scan-monitor.mjs";
import { initialMonitorState } from "../../scripts/ops/recharge-order-scan-alert-state.mjs";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("P1-3: /api/internal/recharges/trc20/scan & scanner enforce internal auth, rate-limits, fail-closed matching, and canonical credit RPCs", () => {
  const route = read("app/api/internal/recharges/trc20/scan/route.ts");
  const scanner = read("lib/recharges/trc20-recharge-scanner.ts");

  // 路由必须与 BEP20 扫描端点保持同等预鉴权 IP 限流 + verifyInternalSecret + 任务级限流
  assert.match(route, /checkRateLimit\(\s*"internal_task_ip"/);
  assert.match(route, /assertRechargeTrc20ScannerAuthorized\(request\)/);
  assert.match(route, /checkRateLimit\("internal_task",\s*"internal:recharge_trc20_scan"\)/);
  assert.match(route, /scanRechargeTrc20Transfers\(\{\s*dryRun:\s*true\s*\}\)/);
  assert.match(route, /scanRechargeTrc20Transfers\(\{\s*dryRun:\s*false\s*\}\)/);

  // 扫描服务必须复用现有 TRC20 链上核验 + 权威幂等 RPC + 通知与返佣
  assert.match(scanner, /verifyInternalSecret\(provided,\s*expected\)/);
  assert.match(scanner, /findMatchingTrc20IncomingTxHashes\(/);
  assert.match(scanner, /inspectAccountRechargeTrc20Transfer\(/);
  assert.match(scanner, /if \(candidates\.length > 1\)/);
  assert.match(scanner, /claim_account_recharge_trc20_transfer/);
  assert.match(scanner, /complete_account_recharge_usdt_cny_v1/);
  assert.match(scanner, /queueRechargeSuccessEmailBestEffort\(recharge\.id,\s*"trc20_scanner"\)/);
  assert.match(scanner, /syncRechargeReferralCommissionSafe\(service,\s*recharge\.id\)/);
});

test("P1-3: recharge-order-scan-monitor supports TRC20 fallback scan without breaking BEP20 single-call default", async () => {
  assert.equal(TRC20_SCANNER_URL, "http://127.0.0.1:3001/api/internal/recharges/trc20/scan");

  // 独立调用 runTrc20RechargeScan
  const logs = [];
  const calls = [];
  const res = await runTrc20RechargeScan({
    headers: { "x-internal-job-secret": "synthetic-secret" },
    write: (line) => logs.push(line),
    fetchImpl: async (url, options) => {
      calls.push([url, options]);
      return Response.json({ success: true, credited: 2, scannedRecharges: 3 });
    },
  });
  assert.equal(res.ok, true);
  assert.equal(res.credited, 2);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], TRC20_SCANNER_URL);
  assert.equal(calls[0][1].method, "POST");
  assert.ok(logs.some((l) => l.includes("TRC20_RECHARGE_SCAN=OK") && l.includes("CREDITED=2")));

  // 启用 trc20Scan=true 时，在 BEP20 监控完成后自动触发 TRC20 扫链且不影响 BEP20 返回值
  let state = initialMonitorState();
  const monitorCalls = [];
  const bep20Url = "http://127.0.0.1:3001/api/internal/recharges/bep20/scan";
  const bep20Body = {
    success: true,
    mode: "order_driven",
    dryRun: false,
    headBlock: "1000000",
    finalizedBlock: "999988",
    fromBlock: "100",
    toBlock: "200",
  };
  const monitor = createOrderDrivenMonitor({
    mode: "order_driven",
    providerHost: "bsc-rpc.publicnode.com",
    readSnapshot: {
      before: async () => ({
        windows: [{ id: "w1", last_scanned_block: "100", complete: false }],
        leasePresent: false,
        leaseUntil: null,
      }),
      after: async () => ({ progressAdvanced: true, leasePresent: false, leaseUntil: null }),
    },
    store: {
      transact: async (task) => task(state, async (next) => { state = structuredClone(next); }),
    },
    send: async () => {},
    trc20Scan: true,
    write: () => {},
    fetchImpl: async (url, options) => {
      monitorCalls.push([url, options]);
      if (url === TRC20_SCANNER_URL) {
        return Response.json({ success: true, credited: 1 });
      }
      return Response.json(bep20Body);
    },
  });

  const bep20Response = await monitor.fetchScanner(bep20Url, {
    method: "POST",
    headers: { "x-internal-job-secret": "synthetic-secret" },
  });
  assert.deepEqual(await bep20Response.json(), bep20Body);
  assert.equal(monitorCalls.length, 2);
  assert.equal(monitorCalls[0][0], bep20Url);
  assert.equal(monitorCalls[1][0], TRC20_SCANNER_URL);
});

test("P1-3: payment-callback-relay explicitly maps alipay_invoice and rejects unlisted paths", () => {
  assert.deepEqual(CHANNEL_PATHS, {
    "/callback/wechat": "/api/payments/callback/wechat",
    "/callback/alipay": "/api/payments/callback/alipay",
    "/callback/alipay_invoice": "/api/payments/callback/alipay_invoice",
  });
  const invoiceTarget = parseRelayTarget("/callback/alipay_invoice?trade_no=123&sign=abc");
  assert.deepEqual(invoiceTarget, {
    channel: "alipay_invoice",
    originPath: "/api/payments/callback/alipay_invoice",
    queryPresent: true,
    rawQuery: "trade_no=123&sign=abc",
  });
  assert.equal(parseRelayTarget("/callback/unknown?x=1"), null);
});

test("P1-5: cleaned .d.mts bridges have zero `any` and stay export-aligned with their .mjs sources", () => {
  const zeroAnyFiles = [
    "lib/providers/bitrefill/provider-core.d.mts",
    "lib/payments/snpay-reconciliation-policy.d.mts",
    "lib/products/admin-sku-bulk-operations.d.mts",
    "lib/providers/bitrefill/transport.d.mts",
  ];
  for (const rel of zeroAnyFiles) {
    const src = read(rel);
    assert.doesNotMatch(src, /\bany\b/, `${rel} must not contain any`);
  }

  const alignedPairs = [
    ["lib/catalog/effective-category-visibility", ["isRetiredStorefrontCategory"]],
    ["lib/payments/liuhaoyi-recovery-policy", ["createdAt?: unknown"]],
    ["lib/providers/daju/protocol", ["DAJU_PROVIDER", "DAJU_TERMINAL_FAILURE_CODES", "DAJU_UNCERTAIN_CODES"]],
    ["lib/providers/bitrefill/catalog-management", ["catalogQuery", "catalogProduct"]],
    ["lib/providers/bitrefill/local-mapping", ["initialLocalSkus", "mappingPreview"]],
  ];
  for (const [base, expectedTokens] of alignedPairs) {
    const dmts = read(`${base}.d.mts`);
    for (const token of expectedTokens) {
      assert.ok(dmts.includes(token), `${base}.d.mts must declare ${token}`);
    }
  }
});
