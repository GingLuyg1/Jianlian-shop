import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { sanitizeCustomerDeliveryText } from "../../lib/orders/sanitize-customer-delivery.ts";

// Extract sanitizeXingxuanDeliveryContent logic directly from source without server-only imports
function loadXingxuanSanitizer() {
  const src = fs.readFileSync(
    path.join(process.cwd(), "lib/providers/xingxuan/fulfillment.ts"),
    "utf8"
  );
  const mailboxRe = src.match(/const XINGXUAN_MAILBOX_URL_RE\s*=\s*(\/.+\/[gimsuy]*);/s)?.[1];
  const emailRe = src.match(/const XINGXUAN_DELIVERY_EMAIL_RE\s*=\s*(\/.+\/[gimsuy]*);/s)?.[1];
  const stripUrlRe = src.match(/const XINGXUAN_NON_MAILBOX_URL_RE\s*=\s*(\/.+\/[gimsuy]*);/s)?.[1];
  assert.ok(mailboxRe && emailRe && stripUrlRe, "xingxuan sanitizer regexes must exist");

  const XINGXUAN_MAILBOX_URL_RE = eval(mailboxRe);
  const XINGXUAN_DELIVERY_EMAIL_RE = eval(emailRe);
  const XINGXUAN_NON_MAILBOX_URL_RE = eval(stripUrlRe);

  return function sanitizeXingxuanDeliveryContent(raw) {
    const preserved = [];
    const stash = (match) => `__JL_XX_KEEP_${preserved.push(match) - 1}__`;
    const isInsideUrlSegment = (source, offset) => {
      const before = source.slice(0, offset);
      const segStart = Math.max(
        before.lastIndexOf(" "),
        before.lastIndexOf("\t"),
        before.lastIndexOf("----") >= 0 ? before.lastIndexOf("----") + 3 : -1,
        before.lastIndexOf("【"),
        before.lastIndexOf("】"),
        before.lastIndexOf("："),
        before.lastIndexOf("|"),
        before.lastIndexOf(",")
      );
      const segment = before.slice(segStart + 1);
      return /(?:https?:\/\/|\/\/|\bwww\.)/i.test(segment);
    };

    return raw
      .replace(/<[^>]+>/g, " ")
      .replace(XINGXUAN_MAILBOX_URL_RE, stash)
      .replace(XINGXUAN_DELIVERY_EMAIL_RE, (match, offset, source) =>
        isInsideUrlSegment(source, offset) ? match : stash(match)
      )
      .replace(XINGXUAN_NON_MAILBOX_URL_RE, "")
      .replace(/星选\s*AI|星选/gi, "")
      .replace(/__JL_XX_KEEP_(\d+)__/g, (_, i) => preserved[Number(i)] ?? "")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  };
}

test("[DELIVERY-SANITIZE-1] preserves full Xingxuan Muse email, /a/<email> mailbox URL, code, and https://muse.ai through both sanitizers", () => {
  const sanitizeXingxuan = loadXingxuanSanitizer();
  const raw =
    "m325284vkz8tr@xingxuan.si----https://xingxuanai.shop/a/m325284vkz8tr@xingxuan.si----76J5K8----【登录必看教程（免密邮箱接码直登）：【第一步】网络环境：梯子开 TUN模式 + 全局模式，选纯净日本或美国住宅IP。【第二步】浏览器登录：无痕模式打开 https://muse.ai 点 Continue with email 输入上方邮箱继续（无需密码）。【第三步】收取验证码：打开上方接码网址，等待或刷新取 6 位登录码填入即可进入。】";

  const afterIngest = sanitizeXingxuan(raw);
  const afterDisplay = sanitizeCustomerDeliveryText(afterIngest);

  assert.equal(afterIngest, raw, "ingest sanitizer should preserve full valid Muse delivery payload verbatim");
  assert.equal(afterDisplay, raw, "display/email sanitizer should preserve full valid Muse delivery payload verbatim");
  assert.ok(afterDisplay?.includes("m325284vkz8tr@xingxuan.si----https://xingxuanai.shop/a/m325284vkz8tr@xingxuan.si----76J5K8----"));
  assert.ok(afterDisplay?.includes("https://muse.ai"));
});

test("[DELIVERY-SANITIZE-2] strips upstream non-mailbox URLs and brand words without swallowing fields after ----", () => {
  const sanitizeXingxuan = loadXingxuanSanitizer();
  const cases = [
    {
      input: "https://xingxuan.si/orders/456----SECRET_PASS_99----星选AI",
      expectKeep: ["----SECRET_PASS_99----"],
      expectDrop: [/xingxuan\.si\/orders/i, /星选/i],
    },
    {
      input: "https://xingxuanai.shop/product/3274----KEEP_TOKEN_123",
      expectKeep: ["----KEEP_TOKEN_123"],
      expectDrop: [/xingxuanai\.shop\/product/i],
    },
    {
      input: "教程：https://xingxuan.si/tutorials.html?slug=muse-change-email 换绑说明",
      expectKeep: ["换绑说明"],
      expectDrop: [/xingxuan\.si\/tutorials/i],
    },
    {
      input: "https://xingxuan.si/2fa----2FA_KEY_XYZ",
      expectKeep: ["----2FA_KEY_XYZ"],
      expectDrop: [/xingxuan\.si\/2fa/i],
    },
    {
      input: "https://evil.com/x@xingxuan.si",
      expectKeep: [],
      expectDrop: [/evil\.com/i, /xingxuan\.si/i],
    },
  ];

  for (const c of cases) {
    const out1 = sanitizeXingxuan(c.input);
    const out2 = sanitizeCustomerDeliveryText(out1) ?? "";
    for (const k of c.expectKeep) {
      assert.ok(out2.includes(k), `expected "${k}" to be preserved in "${out2}" (from "${c.input}")`);
    }
    for (const re of c.expectDrop) {
      assert.doesNotMatch(out2, re, `expected ${re} to be stripped from "${out2}" (from "${c.input}")`);
    }
  }
});

test("[DELIVERY-SANITIZE-3] preserves mailbox URL on a labeled line while still stripping non-mailbox external link lines", () => {
  const kept = sanitizeCustomerDeliveryText(
    "取码链接: https://xingxuanai.shop/a/buyer123@xingxuan.si"
  );
  assert.equal(kept, "取码链接: https://xingxuanai.shop/a/buyer123@xingxuan.si");

  const dropped = sanitizeCustomerDeliveryText(
    "兑换链接: https://xingxuan.si/orders/999"
  );
  assert.equal(dropped, null);

  const emailOnly = sanitizeCustomerDeliveryText("user_01@xingxuan.si:pass1234");
  assert.equal(emailOnly, "user_01@xingxuan.si:pass1234");
});

test("[DELIVERY-SANITIZE-4] preserves real 40B (sku 4909) format verbatim through both sanitizers", () => {
  const sanitizeXingxuan = loadXingxuanSanitizer();
  const raw40b =
    "账号：buyer40b@dummyinbox.com----密码：ExamplePass#123!----备用验证码网址：https://xingxuanai.shop/a/buyer40b@dummyinbox.com----本号自带邀请码：KKF813----当前额度：40亿(10亿+30亿已到账)";

  const afterIngest = sanitizeXingxuan(raw40b);
  const afterDisplay = sanitizeCustomerDeliveryText(afterIngest);

  assert.equal(afterIngest, raw40b);
  assert.equal(afterDisplay, raw40b);
});

test("[DELIVERY-SANITIZE-5] blocks P1 bypass vectors (---- prefix smuggling & URL fragment/sub-delim smuggling) and preserves ASCII colon email", () => {
  const sanitizeXingxuan = loadXingxuanSanitizer();
  const bypassCases = [
    { input: "xingxuan.si----user@xingxuan.si", mustKeep: "----user@xingxuan.si", mustDrop: /^xingxuan\.si----/i },
    { input: "bfr----user@xingxuan.si", mustKeep: "----user@xingxuan.si", mustDrop: /^bfr----/i },
    { input: "xingxuanai.shop----user@xingxuan.si", mustKeep: "----user@xingxuan.si", mustDrop: /^xingxuanai\.shop----/i },
    { input: "https://evil.com/x#user@xingxuan.si", mustKeep: null, mustDrop: /evil\.com|xingxuan\.si/i },
    { input: "https://evil.com/x;user@xingxuan.si", mustKeep: null, mustDrop: /evil\.com|xingxuan\.si/i },
    { input: "https://evil.com/x!user@xingxuan.si", mustKeep: null, mustDrop: /evil\.com|xingxuan\.si/i },
  ];

  for (const c of bypassCases) {
    const out = sanitizeCustomerDeliveryText(sanitizeXingxuan(c.input)) ?? "";
    if (c.mustKeep) {
      assert.ok(out.includes(c.mustKeep), `expected ${c.mustKeep} in "${out}"`);
    }
    assert.doesNotMatch(out, c.mustDrop, `bypass leaked for "${c.input}" -> "${out}"`);
  }

  assert.equal(
    sanitizeCustomerDeliveryText("email:user@xingxuan.si"),
    "email:user@xingxuan.si"
  );
});
