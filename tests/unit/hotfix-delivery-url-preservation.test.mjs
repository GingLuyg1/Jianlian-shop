import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { sanitizeCustomerDeliveryText } from "../../lib/orders/sanitize-customer-delivery.ts";

const REPO_ROOT = process.cwd();

test("[HOTFIX-URL-1] preserves functional product delivery API links and own OTP links", () => {
  const cases = [
    "+15029123456----https://tgapi.tg10086.com/getcode?token=xyz_123",
    "+15155123456----https://quka.tgsms.vip/api/code?key=abc",
    "激活链接: https://api.activarpromo.com/claim/token-999",
    "取码链接: https://www.jianlian.shop/api/otp/abcdef0123456789abcdef0123456789",
  ];

  for (const input of cases) {
    const cleaned = sanitizeCustomerDeliveryText(input);
    assert.equal(cleaned, input, `expected delivery line to be preserved verbatim: ${input}`);
  }
});

test("[HOTFIX-URL-2] strips upstream supplier domains, bare domains, protocol-relative URLs, _href, and URLs on upstream-branded lines", () => {
  const upstreamUrls = [
    "https://didipifa.net/order/123",
    "https://www.bitrefill.com/redeem/secret",
    "https://5sim.net/v1/user/check/999",
    "https://xingxuan.si/orders/456",
    "https://kuajing.one/api/v1/get",
    "https://5mail.io/inbox/abc",
    "https://mailsapi.com/get?id=1",
    "https://simcardhome.com/items/2",
    "https://hanfolk.xyz/redeem/3",
    "https://dajuai.us/order/7",
    "https://fivemail.example.com/otp/8",
    "https://kuajingzy.example.com/order/9",
    "didipifa.net/order/1",
    "fivemail.example.com/inbox/2",
    "//evil.example.com/redeem",
  ];

  for (const url of upstreamUrls) {
    const cleaned = sanitizeCustomerDeliveryText(`卡密: CODE-123 ${url}`);
    assert.ok(cleaned && cleaned.includes("CODE-123"), `card code lost for ${url}`);
    assert.doesNotMatch(cleaned, /https?:\/\/|\/\/evil|didipifa|fivemail|kuajingzy/i, `upstream URL leaked: ${url}`);
  }

  const mixed = [
    "CODE-PURE-1",
    "兑换链接: https://evil.example.com/redeem?k=1",
    "兑换链接: didipifa.net/order/1",
    '_href: https://api.bitrefill.com/v2/orders/123',
    "Bitrefill support https://evil.example/claim www.thirdparty.io/qr",
    "来源: 5mail fivesim mailsapi dajuai.us 星选 滴滴批发 跨境之源 德云付 六号易",
    "+15029123456----https://tgapi.tg10086.com/getcode?token=keepme",
  ].join("\n");

  const sanitized = sanitizeCustomerDeliveryText(mixed);
  assert.ok(sanitized);
  assert.match(sanitized, /CODE-PURE-1/);
  assert.match(sanitized, /\+15029123456----https:\/\/tgapi\.tg10086\.com\/getcode\?token=keepme/);
  assert.doesNotMatch(
    sanitized,
    /evil\.example|thirdparty\.io|bitrefill|_href|5mail|fivesim|mailsapi|dajuai|didipifa|星选|滴滴批发|跨境之源|德云付|六号易/i
  );
  assert.doesNotMatch(sanitized, /\bsupport https\b/i);
  assert.doesNotMatch(sanitized, /^兑换链接[:：]\s*$/m);
});

test("[HOTFIX-API-COUNT] /account/api heading displays 29 live endpoints", () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, "app/account/api/page.tsx"), "utf8");
  assert.match(src, /已上线接口速查表（30 个生产接口）/);
  assert.doesNotMatch(src, /15 个生产接口/);
});
