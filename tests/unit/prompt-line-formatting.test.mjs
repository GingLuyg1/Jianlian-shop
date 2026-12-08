import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { formatPromptMessageLines } from "../../lib/ui/format-prompt-lines.mjs";
import { ONLINE_PAYMENT_LIMIT_MESSAGE } from "../../lib/payments/online-payment-policy.mjs";

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");

test("ONLINE_PAYMENT_LIMIT_MESSAGE and formatPromptMessageLines format multi-clause prompts cleanly into semantic lines", () => {
  assert.equal(
    ONLINE_PAYMENT_LIMIT_MESSAGE,
    "单笔支付金额上限为 ¥1000（不含手续费）\n请拆单支付或切换余额 / USDT 支付"
  );

  // Splits Chinese comma clauses cleanly while keeping parenthesized content intact
  assert.equal(
    formatPromptMessageLines("单笔支付金额上限为 ¥500（不含手续费），请拆单支付或切换余额 / USDT 支付。"),
    "单笔支付金额上限为 ¥500（不含手续费）\n请拆单支付或切换余额 / USDT 支付"
  );

  // Splits spaced dash and Chinese semicolon/period clauses cleanly
  assert.equal(
    formatPromptMessageLines("余额支付需先登录；游客可直接选择支付宝 / 微信支付 / USDT 下单"),
    "余额支付需先登录\n游客可直接选择支付宝 / 微信支付 / USDT 下单"
  );
  assert.equal(
    formatPromptMessageLines("当前订单状态异常 - 请刷新页面后重新确认支付结果"),
    "当前订单状态异常\n请刷新页面后重新确认支付结果"
  );

  // Preserves short messages, numeric thousands commas, parenthesized commas, and hyphenated IDs
  assert.equal(formatPromptMessageLines("请填写联系邮箱"), "请填写联系邮箱");
  assert.equal(formatPromptMessageLines("订单 JL2026-1206-001 金额 1,000 元"), "订单 JL2026-1206-001 金额 1,000 元");
  assert.equal(
    formatPromptMessageLines("微信、支付宝单笔充值上限为 ¥500（不含手续费）。请拆笔充值，或切换 USDT（无上限、免手续费）。"),
    "微信、支付宝单笔充值上限为 ¥500（不含手续费）\n请拆笔充值，或切换 USDT（无上限、免手续费）"
  );

  // Preserves explicit newlines without altering them
  assert.equal(
    formatPromptMessageLines("第一行提示\n第二行提示"),
    "第一行提示\n第二行提示"
  );
});

test("Toaster and DialogDescription support whitespace-pre-line for multi-line prompts", () => {
  const sonner = read("components/ui/sonner.tsx");
  assert.match(sonner, /title:.*whitespace-pre-line/);
  assert.match(sonner, /description:.*whitespace-pre-line/);

  const dialog = read("components/ui/dialog.tsx");
  assert.match(dialog, /DialogDescription[\s\S]*whitespace-pre-line/);
});
