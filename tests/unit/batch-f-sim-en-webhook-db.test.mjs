import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";

import {
  createPinnedDnsLookup,
  postPinnedWebhookHttps,
} from "../../lib/v1/webhook-ssrf-guard.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "../..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function findDuplicateKeysInFile(relPath) {
  const src = read(relPath);
  const re = /^\s*"((?:\\.|[^"\\])+)"\s*:/gm;
  const seen = new Set();
  const dups = [];
  let match;
  while ((match = re.exec(src)) !== null) {
    const key = match[1];
    if (seen.has(key)) dups.push(key);
    seen.add(key);
  }
  return dups;
}

test("Batch F Part A: product-details.ts covers SIM FAQ & shipping badges with zero duplicates and preserves Order trailing space", () => {
  const rel = "lib/i18n/dictionaries/product-details.ts";
  const src = read(rel);
  assert.deepEqual(findDuplicateKeysInFile(rel), [], "product-details.ts must have zero duplicate keys");
  assert.ok(src.includes('"订单": "Order "'), "Must preserve intentional trailing space on Order");

  const requiredKeys = [
    "常见问题解答",
    "人工发货 · 包邮",
    "人工发货 · 快递到付",
    "人工发货 · 实体物流",
    "实体流量卡 · 包邮",
    "实体流量卡 · 快递到付",
    "实体流量卡 · 实体物流",
    "实体卡 · 包邮",
    "实体卡 · 快递到付",
    "实体卡 · 实体物流",
    "在国内漫游如何收短信和长期保号？",
    "卡内有初始余额吗？国内怎么充值续期？",
    "实名认证、证件要求与有效期怎么确认？",
    "能 100% 注册指定海外平台吗？收货后怎么核验？",
    "流量和有效期从什么时候开始计算？",
    "支持开热点共享、接打电话或收短信吗？",
    "实名认证与漫游使用有什么需要注意的？",
    "实体卡怎么发货、收到后如何核验？",
    "下单前怎么确认我的手机支持 eSIM？",
    "支付后多久发送二维码？扫码激活要注意什么？",
    "实名登记、初始余额与后续续期以什么为准？",
    "eSIM 发码后支持无理由退换吗？",
    "云号码/云接码需要实体卡槽或支持 eSIM 的手机吗？",
    "付款后如何交付？有效期与使用规则以什么为准？",
    "支持所有网站和 App 的验证码吗？",
    "虚拟云号码开通后支持退换吗？",
    "物联网纯流量卡能接打电话或收短信验证码吗？",
    "覆盖哪些地区？需要手动设置 APN 或开启漫游吗？",
    "实名登记与流量有效期怎么计算？",
    "实体卡发货与签收核验要注意什么？",
    "收到卡后如何插卡搜网、查号和接收短信？",
    "实名状态、有效期与保号续期以什么为准？",
    "支持注册所有海外网站和 App 吗？",
    "实体卡发货与签收售后边界是什么？",
  ];
  for (const key of requiredKeys) {
    assert.ok(src.includes(`${JSON.stringify(key)}:`), `product-details.ts missing key: ${key}`);
  }
});

test("Batch F Part B: /en/* high-traffic routes exist with proper SEO noindex, locale toggle mapping, and maintenance bypass", () => {
  const ticketsSrc = read("app/en/tickets/page.tsx");
  assert.match(ticketsSrc, /TicketsPage/);
  assert.match(ticketsSrc, /\/en\/tickets/);

  const ordersSrc = read("app/en/orders/page.tsx");
  assert.match(ordersSrc, /AccountOrdersPage/);
  assert.match(ordersSrc, /index:\s*false,\s*follow:\s*false/);

  const orderQuerySrc = read("app/en/order-query/page.tsx");
  assert.match(orderQuerySrc, /redirect\(/);
  assert.match(orderQuerySrc, /\/en\/orders/);

  const loginSrc = read("app/en/login/page.tsx");
  assert.match(loginSrc, /force-dynamic/);
  assert.match(loginSrc, /LoginPage/);
  assert.match(loginSrc, /index:\s*false,\s*follow:\s*false/);

  const registerSrc = read("app/en/register/page.tsx");
  assert.match(registerSrc, /RegisterPage/);
  assert.match(registerSrc, /index:\s*false,\s*follow:\s*false/);

  const toggleSrc = read("components/i18n/StorefrontLocaleToggle.tsx");
  assert.match(toggleSrc, /stripped === "\/orders" \? "\/account\/orders" : stripped/);

  const middlewareSrc = read("middleware.ts");
  assert.match(middlewareSrc, /pathname === "\/en\/login"/);
  assert.match(middlewareSrc, /pathname === "\/en\/register"/);
});

test("Batch F Part C1: createPinnedDnsLookup rejects private/empty IPs and pins public IPv4/IPv6 records", async () => {
  assert.throws(() => createPinnedDnsLookup([]), /WEBHOOK_PINNED_IP_EMPTY/);
  assert.throws(() => createPinnedDnsLookup(["127.0.0.1"]), /WEBHOOK_PINNED_IP_INVALID/);
  assert.throws(() => createPinnedDnsLookup(["1.1.1.1", "10.0.0.5"]), /WEBHOOK_PINNED_IP_INVALID/);
  assert.throws(() => createPinnedDnsLookup(["not-an-ip"]), /WEBHOOK_PINNED_IP_INVALID/);

  const lookupFn = createPinnedDnsLookup(["1.1.1.1", "2606:4700:4700::1111"]);

  const single = await new Promise((resolve, reject) => {
    lookupFn("evil.example", (err, address, family) =>
      err ? reject(err) : resolve({ address, family })
    );
  });
  assert.deepEqual(single, { address: "1.1.1.1", family: 4 });

  const all = await new Promise((resolve, reject) => {
    lookupFn("evil.example", { all: true }, (err, records) =>
      err ? reject(err) : resolve(records)
    );
  });
  assert.deepEqual(all, [
    { address: "1.1.1.1", family: 4 },
    { address: "2606:4700:4700::1111", family: 6 },
  ]);

  const v6Only = await new Promise((resolve, reject) => {
    lookupFn("evil.example", { family: 6 }, (err, address, family) =>
      err ? reject(err) : resolve({ address, family })
    );
  });
  assert.deepEqual(v6Only, { address: "2606:4700:4700::1111", family: 6 });
});

test("Batch F Part C1: postPinnedWebhookHttps pins DNS, preserves SNI, disables pooling, drops body, refuses 3xx, and destroys on timeout", async () => {
  let capturedOptions = null;
  let capturedBody = "";
  let resumed = false;
  let destroyed = false;

  const res = await postPinnedWebhookHttps({
    url: "https://hooks.merchant.example:8443/cb?x=1",
    pinnedIps: ["1.1.1.1"],
    headers: { "Content-Type": "application/json" },
    body: '{"ok":true}',
    timeoutMs: 2000,
    requestImpl(options, onResponse) {
      capturedOptions = options;
      const req = new EventEmitter();
      req.write = (chunk) => {
        capturedBody += chunk.toString("utf8");
      };
      req.end = () => {
        const fakeRes = new EventEmitter();
        fakeRes.statusCode = 204;
        fakeRes.resume = () => { resumed = true; };
        fakeRes.destroy = () => { destroyed = true; };
        queueMicrotask(() => onResponse(fakeRes));
      };
      req.destroy = () => {};
      return req;
    },
  });

  assert.deepEqual(res, { status: 204 });
  assert.equal(capturedOptions.hostname, "hooks.merchant.example");
  assert.equal(capturedOptions.servername, "hooks.merchant.example");
  assert.equal(capturedOptions.port, 8443);
  assert.equal(capturedOptions.path, "/cb?x=1");
  assert.equal(capturedOptions.agent, false);
  assert.equal(capturedOptions.rejectUnauthorized, true);
  assert.equal(typeof capturedOptions.lookup, "function");
  assert.equal(capturedOptions.headers["Content-Length"], "11");
  assert.equal(capturedBody, '{"ok":true}');
  assert.equal(resumed, true);
  assert.equal(destroyed, true);

  // Timeout must destroy socket and reject with TimeoutError.
  let reqDestroyedOnTimeout = false;
  await assert.rejects(
    postPinnedWebhookHttps({
      url: "https://slow.merchant.example/cb",
      pinnedIps: ["1.1.1.1"],
      body: "{}",
      timeoutMs: 25,
      requestImpl() {
        const req = new EventEmitter();
        req.write = () => {};
        req.end = () => {};
        req.destroy = () => { reqDestroyedOnTimeout = true; };
        return req;
      },
    }),
    (err) => err && err.name === "TimeoutError"
  );
  assert.equal(reqDestroyedOnTimeout, true);

  // Agent webhook service must use postPinnedWebhookHttps instead of raw fetch.
  const whSvc = read("lib/v1/agent-webhook-service.ts");
  assert.match(whSvc, /postPinnedWebhookHttps\(/);
  assert.doesNotMatch(whSvc, /await fetch\(ssrfCheck\.normalizedUrl/);
});

test("Batch F Part C2: DB migration is transactional, idempotent, advisory-locked, and app maps cap error to 429", () => {
  const sql = read("supabase/migrations/20261228173000_temp_phone_concurrency_and_release_stock_sync.sql");
  assert.match(sql, /\bbegin;/i);
  assert.match(sql, /\bcommit;/i);
  assert.match(sql, /set local lock_timeout = '5s';/i);
  assert.match(sql, /set local statement_timeout = '30s';/i);
  assert.match(sql, /STOCK_SYNC_AFTER_DIGITAL_RELEASE_V1/);
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /TEMP_PHONE_CONCURRENCY_CAP_EXCEEDED/);
  assert.match(sql, /revoke all on function public\.enforce_temp_phone_order_concurrency_cap\(\) from public, anon, authenticated;/i);
  assert.match(sql, /trg_orders_temp_phone_concurrency_cap/i);

  const tpSvc = read("lib/v1/temp-phone-open-api-service.ts");
  assert.match(tpSvc, /TEMP_PHONE_CONCURRENCY_CAP_EXCEEDED/);
  assert.match(tpSvc, /status:\s*429/);
});
