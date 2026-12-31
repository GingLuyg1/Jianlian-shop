import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  buildUnifiedAuditTelegramAlert,
  deliverUnifiedAuditNotifications,
  hasSupplierAuditNotableChanges,
} from "../../scripts/ops/run-unified-supplier-stock-audit.mjs";

test("hasSupplierAuditNotableChanges stays silent when all ok with zero changes", () => {
  const quiet = {
    ok: true,
    totalCount: 3,
    passedCount: 3,
    failedCount: 0,
    results: [
      { key: "didipifa", label: "滴滴批发网", ok: true, summary: "更新 53 规格（在售 51 / 售罄 0）" },
      { key: "xingxuan", label: "星选", ok: true, summary: "更新 3 规格、0 商品" },
      { key: "xiamuid", label: "下木", ok: true, summary: "更新 79 规格、79 商品" },
    ],
  };
  assert.equal(hasSupplierAuditNotableChanges(quiet), false);

  const soldOut = {
    ...quiet,
    results: [
      quiet.results[0],
      { key: "xingxuan", label: "星选", ok: true, summary: "更新 3 规格、0 商品（售罄 1 / 恢复 0）" },
      quiet.results[2],
    ],
  };
  assert.equal(hasSupplierAuditNotableChanges(soldOut), true);

  const priceChanged = {
    ...quiet,
    results: [
      quiet.results[0],
      quiet.results[1],
      { key: "xiamuid", label: "下木", ok: true, summary: "更新 79 规格（调价 2）" },
    ],
  };
  assert.equal(hasSupplierAuditNotableChanges(priceChanged), true);

  const failed = { ...quiet, ok: false, failedCount: 1 };
  assert.equal(hasSupplierAuditNotableChanges(failed), true);
});

test("buildUnifiedAuditTelegramAlert supports custom scheduleLabel while keeping default", () => {
  const base = {
    ok: true,
    totalCount: 3,
    passedCount: 3,
    failedCount: 0,
    durationMs: 12000,
    results: [{ key: "xingxuan", label: "星选", ok: true, summary: "更新 3 规格", durationMs: 5000 }],
  };
  assert.match(buildUnifiedAuditTelegramAlert(base).title, /12:00 统一巡检完成/);
  assert.match(
    buildUnifiedAuditTelegramAlert(base, new Date(), { scheduleLabel: "轻量发卡巡检" }).title,
    /轻量发卡巡检完成/
  );
});

test("deliverUnifiedAuditNotifications skips telegram when telegramOnChangeOnly and no changes", async () => {
  let sentCount = 0;
  const tmpState = path.join(os.tmpdir(), `jianlian-light-audit-test-${Date.now()}.json`);
  try {
    const summary = {
      ok: true,
      totalCount: 1,
      passedCount: 1,
      failedCount: 0,
      durationMs: 3000,
      results: [{ key: "xingxuan", label: "星选", ok: true, summary: "更新 3 规格、0 商品", durationMs: 3000 }],
    };
    await deliverUnifiedAuditNotifications({
      summary,
      env: { TELEGRAM_ADMIN_CHAT_ID: "123", TELEGRAM_BOT_TOKEN: "tok" },
      statePath: tmpState,
      scheduleLabel: "轻量发卡巡检",
      telegramOnChangeOnly: true,
      sendTelegramImpl: async () => {
        sentCount++;
        return { ok: true };
      },
    });
    assert.equal(sentCount, 0);
    assert.equal(summary.telegramSent, false);
    assert.equal(summary.telegramSkippedReason, "no_notable_changes");
    assert.equal(summary.stateSnapshotSaved, true);
    assert.ok(fs.existsSync(tmpState));
  } finally {
    fs.rmSync(tmpState, { force: true });
  }
});
