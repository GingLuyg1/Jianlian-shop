import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  UNIFIED_SUPPLIER_ORDER,
  buildUnifiedAuditTelegramAlert,
  deliverUnifiedAuditNotifications,
  parseSupplierOutputSummary,
  runUnifiedSupplierStockAudit,
} from "../../scripts/ops/run-unified-supplier-stock-audit.mjs";
import { resolveOnlineStockStatus } from "../../scripts/ops/sync-xingxuan-stock-snapshots.mjs";
import { formatTelegramNotificationMessage } from "../../lib/notifications/telegram-core.mjs";

test("Unified supplier stock audit runs active suppliers serially, excludes deprecated daju and retired kuajingzy, and isolates failures", async () => {
  const keys = UNIFIED_SUPPLIER_ORDER.map((s) => s.key);
  assert.deepEqual(keys, [
    "didipifa",
    "xingxuan",
    "xiamuid",
    "tigeracc",
    "fivemail",
    "simcardhome",
    "fivesim",
    "bitrefill",
  ]);
  assert.ok(!keys.includes("daju"), "Deprecated daju must not be scheduled");
  assert.ok(!keys.includes("kuajingzy"), "Retired kuajingzy must not be scheduled");

  const executed = [];
  let inFlight = 0;
  let maxConcurrent = 0;

  const summary = await runUnifiedSupplierStockAudit({
    suppliers: UNIFIED_SUPPLIER_ORDER.filter((s) => ["didipifa", "xingxuan", "fivemail"].includes(s.key)),
    delayMs: 0,
    retryFailed: false,
    executeSupplier: async (item) => {
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      executed.push(item.key);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;

      if (item.key === "xingxuan") {
        return { ok: false, exitCode: 1, stdout: "", stderr: "[xingxuan-sync] FAILED The operation was aborted due to timeout" };
      }
      if (item.key === "didipifa") {
        return {
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({ SKUS_UPDATED: 66, PRIMARY_ACTIVE: 55, FAILOVER_ACTIVE: 0, SOLD_OUT: 11 }),
          stderr: "",
        };
      }
      return {
        ok: true,
        exitCode: 0,
        stdout: "fivemail { checked: 134, updated: 12, markedSoldOut: 2, restoredActive: 1, missing: 0 }",
        stderr: "",
      };
    },
  });

  assert.equal(maxConcurrent, 1, "Must execute strictly serially to prevent thundering herd timeouts");
  assert.deepEqual(executed, ["didipifa", "xingxuan", "fivemail"]);
  assert.equal(summary.ok, false);
  assert.equal(summary.passedCount, 2);
  assert.equal(summary.failedCount, 1);

  const alertEvent = buildUnifiedAuditTelegramAlert(summary, new Date("2026-12-14T04:15:00Z"));
  const rendered = formatTelegramNotificationMessage(alertEvent);
  assert.match(rendered, /供应商库存 12:00 统一巡检异常（失败 1\/3）/);
  assert.match(rendered, /❌ 星选：上游接口超时/);
  assert.match(rendered, /✅ 滴滴批发网：更新 66 规格（在售 55 \/ 售罄 11）/);
  assert.match(rendered, /✅ 5mail 接码：检查 134 项，更新 12（售罄 2 \/ 恢复 1）/);
});

test("Unified supplier stock audit formats concise all-green Telegram summary when every supplier succeeds", async () => {
  const summary = await runUnifiedSupplierStockAudit({
    suppliers: UNIFIED_SUPPLIER_ORDER.slice(0, 2),
    delayMs: 0,
    executeSupplier: async (item) => ({
      ok: true,
      exitCode: 0,
      stdout:
        item.key === "didipifa"
          ? JSON.stringify({ SKUS_UPDATED: 66, PRIMARY_ACTIVE: 55, FAILOVER_ACTIVE: 0, SOLD_OUT: 11 })
          : '[xingxuan-sync] OK {"updatedSkus":3,"updatedProducts":1,"markedSoldOut":0,"restoredActive":0}',
      stderr: "",
    }),
  });

  assert.equal(summary.ok, true);
  const rendered = formatTelegramNotificationMessage(
    buildUnifiedAuditTelegramAlert(summary, new Date("2026-12-14T04:15:00Z"))
  );
  assert.match(rendered, /供应商库存 12:00 统一巡检完成（2\/2 正常）/);
  assert.doesNotMatch(rendered, /异常供应商未完成本次库存更新/);
});

test("parseSupplierOutputSummary formats bitrefill, kuajingzy, fivesim, and simcardhome outputs", () => {
  assert.equal(
    parseSupplierOutputSummary("bitrefill", "bitrefill { checked: 1607, changed: 77, missingPackages: 3 }", ""),
    "检查 1607 规格，变更 77，下架面值 3"
  );
  assert.equal(
    parseSupplierOutputSummary(
      "kuajingzy",
      JSON.stringify({ SKUS_UPDATED: 1117, PRODUCTS_RESTORED_ACTIVE: 12, PRODUCTS_MARKED_SOLD_OUT: 11, MISSING_IN_CATALOG: 1 }),
      ""
    ),
    "更新 1117 规格（恢复在售 12 / 售罄 11，上游缺失 1）"
  );
  assert.equal(
    parseSupplierOutputSummary("fivesim", "fivesim { checked: 94, available: 93, failures: 0 }", ""),
    "检查 94 应用，可用 93"
  );
  assert.equal(
    parseSupplierOutputSummary(
      "simcardhome",
      JSON.stringify({ scannedProductsCount: 148, appliedStockCount: 2, lowCount: 6 }),
      ""
    ),
    "检查 148 商品，状态更新 2，低库存 6"
  );
});

test("Xingxuan and Fivemail sync scripts auto-toggle active/sold_out while protecting inactive/draft", () => {
  assert.equal(resolveOnlineStockStatus("active", 0), "sold_out");
  assert.equal(resolveOnlineStockStatus("sold_out", 12), "active");
  assert.equal(resolveOnlineStockStatus("inactive", 100), "inactive");
  assert.equal(resolveOnlineStockStatus("draft", 0), "draft");

  const roundSrc = readFileSync(join(process.cwd(), "scripts/ops/supplier-stock-round.ts"), "utf8");
  assert.match(roundSrc, /product_skus!inner\(stock,status,metadata\)/);
  assert.match(roundSrc, /update\(\{\s*stock,\s*status:\s*nextStatus\s*\}\)/);

  const didiSrc = readFileSync(join(process.cwd(), "scripts/ops/sync-didipifa-stock-snapshots.mjs"), "utf8");
  assert.match(didiSrc, /async function fetchReadOnlyWithRetry/);

  const kjSrc = readFileSync(join(process.cwd(), "scripts/ops/sync-kuajingzy-stock-snapshots.mjs"), "utf8");
  assert.match(kjSrc, /supplier_stock_sync_status:\s*isUpstreamMissing \? "upstream_missing" : "synced"/);

  const bitrefillSyncSrc = readFileSync(join(process.cwd(), "lib/providers/bitrefill/cost-sync-service.ts"), "utf8");
  assert.match(bitrefillSyncSrc, /rateLimitedRetryIds/);
  assert.match(bitrefillSyncSrc, /consecutiveRateLimitedProducts/);
});

test("Unified supplier stock audit automatically cools down and retries only failed suppliers, marking recovered items cleanly", async () => {
  const attemptsByKey = new Map();
  const executed = [];

  const summary = await runUnifiedSupplierStockAudit({
    suppliers: UNIFIED_SUPPLIER_ORDER.filter((s) => ["didipifa", "xingxuan", "fivemail"].includes(s.key)),
    delayMs: 0,
    retryFailed: true,
    retryCooldownMs: 0,
    executeSupplier: async (item, attempt) => {
      executed.push(`${item.key}#${attempt}`);
      const count = (attemptsByKey.get(item.key) ?? 0) + 1;
      attemptsByKey.set(item.key, count);

      if (item.key === "didipifa" && count === 1) {
        return { ok: false, exitCode: 1, stdout: "", stderr: "The operation was aborted due to timeout" };
      }
      if (item.key === "didipifa") {
        return {
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({ SKUS_UPDATED: 66, PRIMARY_ACTIVE: 55, FAILOVER_ACTIVE: 0, SOLD_OUT: 11 }),
          stderr: "",
        };
      }
      return {
        ok: true,
        exitCode: 0,
        stdout:
          item.key === "xingxuan"
            ? '[xingxuan-sync] OK {"updatedSkus":3,"updatedProducts":0,"markedSoldOut":0,"restoredActive":0}'
            : "fivemail { checked: 134, updated: 12, markedSoldOut: 0, restoredActive: 0, missing: 0 }",
        stderr: "",
      };
    },
  });

  assert.deepEqual(executed, ["didipifa#1", "xingxuan#1", "fivemail#1", "didipifa#2"]);
  assert.equal(summary.ok, true);
  assert.equal(summary.retriedCount, 1);
  assert.equal(summary.recoveredCount, 1);
  assert.equal(summary.results[0].recoveredOnRetry, true);
  assert.equal(summary.results[0].attempts, 2);

  const rendered = formatTelegramNotificationMessage(
    buildUnifiedAuditTelegramAlert(summary, new Date("2026-12-15T04:15:00Z"))
  );
  assert.match(rendered, /含 1 家二次重试恢复/);
  assert.match(rendered, /二次重试恢复/);
  assert.match(rendered, /触发 1 家，自愈恢复 1 家/);
});

test("Unified supplier stock audit reports persistent failure transparently after automatic second attempt", async () => {
  const executed = [];
  const summary = await runUnifiedSupplierStockAudit({
    suppliers: UNIFIED_SUPPLIER_ORDER.slice(0, 2),
    delayMs: 0,
    retryFailed: true,
    retryCooldownMs: 0,
    executeSupplier: async (item, attempt) => {
      executed.push(`${item.key}#${attempt}`);
      if (item.key === "didipifa") {
        return { ok: false, exitCode: 1, stdout: "", stderr: "TIMEOUT" };
      }
      return {
        ok: true,
        exitCode: 0,
        stdout: '[xingxuan-sync] OK {"updatedSkus":3,"updatedProducts":0,"markedSoldOut":0,"restoredActive":0}',
        stderr: "",
      };
    },
  });

  assert.deepEqual(executed, ["didipifa#1", "xingxuan#1", "didipifa#2"]);
  assert.equal(summary.ok, false);
  assert.equal(summary.retriedCount, 1);
  assert.equal(summary.recoveredCount, 0);
  const rendered = formatTelegramNotificationMessage(
    buildUnifiedAuditTelegramAlert(summary, new Date("2026-12-15T04:15:00Z"))
  );
  assert.match(rendered, /已自动重试2次仍失败/);
  assert.match(rendered, /已自动冷却二次重试仍失败/);
});

test("Unified supplier stock audit accurately summarizes bitrefill failures and delivers Resend fallback email + snapshot when Telegram fails", async () => {
  const summary = await runUnifiedSupplierStockAudit({
    suppliers: [UNIFIED_SUPPLIER_ORDER.find((s) => s.key === "bitrefill")],
    delayMs: 0,
    retryFailed: false,
    executeSupplier: async () => ({
      ok: false,
      exitCode: 1,
      stdout: "bitrefill {\n  checked: 1607,\n  changed: 0,\n  failures: 1,\n  missingPackages: 1,\n  rateLimited: 0\n}",
      stderr: "",
    }),
  });
  assert.equal(summary.ok, false);
  assert.equal(summary.results[0].summary, "部分更新失败（1 项：下架面值 1）");

  const tempDir = mkdtempSync(join(tmpdir(), "jianlian-audit-state-"));
  const statePath = join(tempDir, "last-unified-stock-audit.json");
  const resendRequests = [];

  try {
    await deliverUnifiedAuditNotifications({
      summary,
      statePath,
      telegramMaxAttempts: 2,
      telegramRetryDelayMs: 0,
      sleepImpl: async () => {},
      env: {
        TELEGRAM_ADMIN_CHAT_ID: "-1001234567890",
        TELEGRAM_BOT_TOKEN: "123456:FAKE_TOKEN",
        RESEND_API_KEY: "re_test_123",
        EMAIL_FROM: "Jianlian <no-reply@jianlian.shop>",
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        SUPABASE_SECRET_KEY: "sb_secret_test",
      },
      fetchImpl: async (url, init) => {
        const s = String(url);
        if (s.includes("api.telegram.org")) {
          throw new Error("This operation was aborted");
        }
        if (s.includes("/rest/v1/site_settings")) {
          return new Response(
            JSON.stringify([{ setting_value: { value: "admin.ops@example.com" } }]),
            { status: 200, headers: { "content-type": "application/json" } }
          );
        }
        if (s.includes("api.resend.com/emails")) {
          resendRequests.push(JSON.parse(String(init?.body ?? "{}")));
          return new Response(JSON.stringify({ id: "email_123" }), { status: 200 });
        }
        return new Response("not found", { status: 404 });
      },
      ipv4FallbackImpl: async () => {
        throw new Error("IPv4 request timed out after 15000ms");
      },
    });

    assert.equal(summary.telegramSent, false);
    assert.equal(summary.fallbackEmailSent, true);
    assert.equal(summary.fallbackEmailRecipient, "ad***@example.com");
    assert.equal(summary.stateSnapshotSaved, true);
    assert.equal(resendRequests.length, 1);
    assert.deepEqual(resendRequests[0].to, ["admin.ops@example.com"]);
    assert.match(resendRequests[0].subject, /Telegram 推送异常备用通知/);

    const saved = JSON.parse(readFileSync(statePath, "utf8"));
    assert.equal(saved.fallbackEmailSent, true);
    assert.equal(saved.results[0].key, "bitrefill");
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});
