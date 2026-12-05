import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  DEFAULT_SUPPLIER_MAX_ATTEMPTS,
  runSupplierBalanceCheck,
} from "../../lib/notifications/supplier-balance-retry.mjs";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("default supplier balance check confirms twice (maxAttempts = 2)", () => {
  assert.equal(DEFAULT_SUPPLIER_MAX_ATTEMPTS, 2);
});

test("transient single timeout recovers on 2nd attempt without triggering false alert", async () => {
  let calls = 0;
  const res = await runSupplierBalanceCheck({
    name: "星选AI",
    timeoutMs: 40,
    retryDelayMs: 10,
    fn: async () => {
      calls += 1;
      if (calls === 1) {
        await new Promise((r) => setTimeout(r, 120));
      }
      return { amount: 88.5, currency: "CNY", lowThreshold: 10 };
    },
  });

  assert.equal(calls, 2);
  assert.equal(res.ok, true);
  assert.equal(res.low, false);
  assert.equal(res.display, "¥88.50");
});

test("transient network error recovers on 2nd attempt", async () => {
  let calls = 0;
  const res = await runSupplierBalanceCheck({
    name: "滴滴批发网",
    timeoutMs: 200,
    retryDelayMs: 10,
    fn: async () => {
      calls += 1;
      if (calls === 1) throw new Error("fetch failed");
      return { amount: 15.2, currency: "CNY", lowThreshold: 20 };
    },
  });

  assert.equal(calls, 2);
  assert.equal(res.ok, true);
  assert.equal(res.low, true);
  assert.equal(res.display, "¥15.20 ⚠️ 偏低");
});

test("two consecutive timeouts report 接口超时", async () => {
  let calls = 0;
  const res = await runSupplierBalanceCheck({
    name: "星选AI",
    timeoutMs: 25,
    retryDelayMs: 5,
    fn: async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 80));
      return { amount: 10, currency: "CNY" };
    },
  });

  assert.equal(calls, 2);
  assert.equal(res.ok, false);
  assert.equal(res.display, "接口超时");
});

test("missing API credentials fail fast on 1st attempt without useless retry", async () => {
  let calls = 0;
  const res = await runSupplierBalanceCheck({
    name: "Bitrefill",
    timeoutMs: 200,
    retryDelayMs: 50,
    fn: async () => {
      calls += 1;
      throw new Error("NOT_CONFIGURED");
    },
  });

  assert.equal(calls, 1);
  assert.equal(res.ok, false);
  assert.equal(res.display, "未配置密钥");
});

test("telegram-bot-ops wires all 5 suppliers through runSupplierBalanceCheck", () => {
  const src = read("lib/notifications/telegram-bot-ops.ts");
  assert.match(src, /runSupplierBalanceCheck/);
  for (const label of ["大橘AI", "滴滴批发网", "星选AI", "跨境资源网", "Bitrefill"]) {
    assert.match(src, new RegExp(`fetchOneSupplierBalance\\("${label}"`));
  }
});
