import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  extractAllowlistedTgCodeUrls,
  isAllowlistedTgCodeUrl,
  parseTgUpstreamResponse,
} from "../../lib/tg-code/upstream-parser.mjs";
import {
  isTgCodeDedicatedHost,
  isTgCodeDedicatedHostAllowedPath,
} from "../../lib/tg-code/whitelabel-host.mjs";

const REPO_ROOT = process.cwd();

function read(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

test("Batch 12B.1: migration SQL is transactional, fail-closed, deny-all RLS, and service_role only", () => {
  const sql = read("supabase/migrations/20261227200000_delivery_link_proxies.sql");
  assert.match(sql, /^begin;/im);
  assert.match(sql, /commit;\s*$/i);
  assert.match(sql, /lock_timeout\s*=\s*'5s'/i);
  assert.match(sql, /statement_timeout\s*=\s*'30s'/i);
  assert.match(sql, /to_regclass\('public\.orders'\)/i);
  assert.match(sql, /to_regclass\('public\.order_deliveries'\)/i);
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /force row level security/i);
  assert.match(sql, /revoke all on table public\.delivery_link_proxies from public, anon, authenticated/i);
  assert.match(sql, /grant select, insert, update, delete on table public\.delivery_link_proxies to service_role/i);
  assert.match(sql, /unique\s*\(order_delivery_id,\s*upstream_url_sha256\)/i);
  assert.match(sql, /POSTCHECK_FAILED/i);
});

test("Batch 12B.2: URL allowlist strictly rejects SSRF, non-HTTPS, credentials, unusual ports, and foreign hosts", () => {
  assert.equal(isAllowlistedTgCodeUrl("https://tgapi.tg10086.com/getcode?id=abc-123"), true);
  assert.equal(isAllowlistedTgCodeUrl("https://quka.tgsms.vip/code?k=1"), true);
  assert.equal(isAllowlistedTgCodeUrl("https://sms.linlinflow.ccwu.cc/api?token=x"), true);
  assert.equal(isAllowlistedTgCodeUrl("https://tgapi.tg10086.com:443/getcode?id=abc"), true);

  // Blocked
  assert.equal(isAllowlistedTgCodeUrl("http://tgapi.tg10086.com/getcode?id=abc"), false);
  assert.equal(isAllowlistedTgCodeUrl("https://tgapi.tg10086.com:8443/getcode?id=abc"), false);
  assert.equal(isAllowlistedTgCodeUrl("https://user:pass@tgapi.tg10086.com/getcode?id=abc"), false);
  assert.equal(isAllowlistedTgCodeUrl("https://evil.tgapi.tg10086.com/getcode?id=abc"), false);
  assert.equal(isAllowlistedTgCodeUrl("https://127.0.0.1/getcode?id=abc"), false);
  assert.equal(isAllowlistedTgCodeUrl("https://169.254.169.254/latest/meta-data"), false);
  assert.equal(isAllowlistedTgCodeUrl("https://bitrefill.com/redeem/xyz"), false);
  assert.equal(isAllowlistedTgCodeUrl("javascript:alert(1)"), false);

  const extracted = extractAllowlistedTgCodeUrls(
    "+15029123456----https://tgapi.tg10086.com/getcode?id=11111111-2222-3333-4444-555555555555\n" +
      "普通链接: https://example.com/other"
  );
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0].host, "tgapi.tg10086.com");
  assert.equal(extracted[0].phoneHint, "+15029123456");
});

test("Batch 12B.3: upstream HTML and JSON parser extracts code/phone/2FA and strips ads, scripts, and upstream domains", () => {
  const readyHtml = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta name="ads-data" content='[{"text":"登录不上？点此查看使用教程！","url":"#tutorial"}]'>
        <script>gtag('config', 'G-9VRQHT9YPH');</script>
        <style>body { color: red; }</style>
      </head>
      <body>
        <h1>Telegram Login API</h1>
        <div>手机号：+15029123456</div>
        <div>验证码：84291</div>
        <div>二级密码：My2fa#2026</div>
        <div>tgapi.tg10086.com</div>
        <dialog id="tutorial-dialog"><iframe src="/tutorial"></iframe></dialog>
      </body>
    </html>
  `;
  const parsedReady = parseTgUpstreamResponse({
    status: 200,
    contentType: "text/html; charset=utf-8",
    body: readyHtml,
  });
  assert.equal(parsedReady.state, "ready");
  assert.equal(parsedReady.phone, "+15029123456");
  assert.equal(parsedReady.code, "84291");
  assert.equal(parsedReady.twoFaPassword, "My2fa#2026");
  assert.doesNotMatch(parsedReady.cleanLines.join("\n"), /tg10086|G-9VRQHT9YPH|ads-data|tutorial/i);

  const error404 = parseTgUpstreamResponse({
    status: 404,
    contentType: "text/html; charset=utf-8",
    body: "<html><body><h3>错误信息：账号不存在，请检测你输入是否正确。</h3></body></html>",
    fallbackPhone: "+15155197155",
  });
  assert.equal(error404.state, "error");
  assert.equal(error404.phone, "+15155197155");
  assert.match(error404.message, /账号不存在/);

  const parsedJson = parseTgUpstreamResponse({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ code: "123456", phone: "+14155550199", two_fa: "Abc12345" }),
  });
  assert.equal(parsedJson.state, "ready");
  assert.equal(parsedJson.code, "123456");
  assert.equal(parsedJson.twoFaPassword, "Abc12345");

  const waitingJson = parseTgUpstreamResponse({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ ok: true, message: "waiting for code" }),
    fallbackPhone: "+15029123456",
  });
  assert.equal(waitingJson.state, "waiting");
  assert.equal(waitingJson.code, null);
});

test("Batch 12B.4: API route, middleware rewrite, write/read wiring, and admin isolation", () => {
  const apiRoute = read("app/api/tg-code/[token]/route.ts");
  assert.match(apiRoute, /PUBLIC_TOKEN_PATTERN/);
  assert.match(apiRoute, /UPSTREAM_COOLDOWN_MS = 2500/);
  assert.match(apiRoute, /redirect:\s*"manual"/);
  assert.match(apiRoute, /isAllowlistedTgCodeUrl/);
  assert.match(apiRoute, /status:\s*410/);
  assert.match(apiRoute, /"Cache-Control":\s*"no-store, max-age=0"/);
  assert.match(apiRoute, /decryptAgentSecret/);

  const middlewareSrc = read("middleware.ts");
  assert.match(middlewareSrc, /pathname\.startsWith\("\/tg-code\/"\)/);
  assert.match(middlewareSrc, /rewriteUrl\.pathname = `\/api\$\{normalizedPathname\}`/);
  assert.match(middlewareSrc, /rewriteUrl\.hostname === "localhost"/);
  assert.match(middlewareSrc, /rewriteUrl\.hostname === "127\.0\.0\.1"/);
  assert.match(middlewareSrc, /rewriteUrl\.protocol = "http:"/);

  const deliverySvc = read("lib/delivery/delivery-service.ts");
  const ensureIdx = deliverySvc.indexOf("await ensureTgCodeProxiesForOrder(supabase, orderId)");
  const emailIdx = deliverySvc.indexOf("sendOrderDeliveryEmail(supabase, orderId)");
  assert.ok(ensureIdx !== -1 && emailIdx !== -1 && ensureIdx < emailIdx, "ensureTgCodeProxiesForOrder must run BEFORE sendOrderDeliveryEmail");

  const readPaths = [
    "app/api/orders/[orderNo]/delivery/route.ts",
    "lib/orders/order-token-delivery.ts",
    "lib/email/order-delivery-email.ts",
    "lib/v1/distribution-order-service.ts",
    "lib/shared-protocol/acg-faka-trade.ts",
    "lib/v1/agent-webhook-service.ts",
  ];
  for (const rel of readPaths) {
    assert.match(read(rel), /applyTgCodeProxiesToDeliveries/, `${rel} must apply TG code proxies`);
  }

  // Admin order inspection stays un-proxied for troubleshooting
  assert.doesNotMatch(read("lib/admin/order-relations.ts"), /applyTgCodeProxiesToDeliveries/);

  // UI page is polished warm-glass, noindex, completely brand-free, and zero upstream brand leaks
  const pageSrc = read("app/tg-code/[token]/page.tsx");
  assert.match(pageSrc, /index:\s*false/);
  assert.match(pageSrc, /absolute:\s*"Telegram 安全接码工作台"/);
  assert.doesNotMatch(pageSrc, /Jianlian|\/orders|\/support/i);
  const clientSrc = read("components/tg-code/TgCodeClient.tsx");
  assert.match(clientSrc, /Telegram 安全接码工作台/);
  assert.match(clientSrc, /立即刷新取码/);
  assert.match(clientSrc, /自动每 5 秒轮询/);
  assert.match(clientSrc, /3 步快速登录指引/);
  assert.match(clientSrc, /fetch\(`\/tg-code\/\$\{encodeURIComponent\(token\)\}\?format=json`/);
  assert.doesNotMatch(clientSrc, /fetch\(`\/api\/tg-code\//);
  assert.doesNotMatch(clientSrc, /Jianlian|\/orders|\/support/i);
  assert.doesNotMatch(clientSrc, /tg10086|tgsms\.vip|linlinflow|didipifa|5sim|5mail/i);
  const liveChatSrc = read("components/support/GlobalStorefrontLiveChat.tsx");
  assert.match(liveChatSrc, /"\/tg-code"/);
});

test("Batch 12B.5: dedicated white-label domain 点击这里.store / xn--89q526e9kvbyb.store isolation & origin config", () => {
  // Default origin & env override contract
  const proxySvc = read("lib/tg-code/proxy-service.ts");
  assert.match(proxySvc, /DEFAULT_TG_CODE_PUBLIC_ORIGIN = "https:\/\/xn--89q526e9kvbyb\.store"/);
  assert.match(proxySvc, /resolveTgCodePublicOrigin/);
  assert.match(proxySvc, /TG_CODE_PUBLIC_ORIGIN/);

  // Delivery sanitizer preserves new Chinese & Punycode TG code links
  const sanitizerSrc = read("lib/orders/sanitize-customer-delivery.ts");
  assert.match(sanitizerSrc, /点击这里\\\.store\|xn--89q526e9kvbyb\\\.store/);

  // Dedicated host guard: accepts both Chinese and Punycode, strictly rejects main/admin/foreign hosts
  assert.equal(isTgCodeDedicatedHost("点击这里.store"), true);
  assert.equal(isTgCodeDedicatedHost("www.点击这里.store"), true);
  assert.equal(isTgCodeDedicatedHost("xn--89q526e9kvbyb.store"), true);
  assert.equal(isTgCodeDedicatedHost("XN--89Q526E9KVBYB.STORE:443"), true);
  assert.equal(isTgCodeDedicatedHost("www.jianlian.shop"), false);
  assert.equal(isTgCodeDedicatedHost("admin.jianlian.shop"), false);
  assert.equal(isTgCodeDedicatedHost("evil.com"), false);
  assert.equal(isTgCodeDedicatedHost("xn--89q526e9kvbyb.store, evil.com"), false);

  // Path allowlist: strictly /tg-code/*, /api/tg-code/*, /_next/* only
  assert.equal(isTgCodeDedicatedHostAllowedPath("/tg-code/00000000000000000000000000000000"), true);
  assert.equal(isTgCodeDedicatedHostAllowedPath("/api/tg-code/00000000000000000000000000000000"), true);
  assert.equal(isTgCodeDedicatedHostAllowedPath("/_next/static/chunks/app.js"), true);
  assert.equal(isTgCodeDedicatedHostAllowedPath("/"), false);
  assert.equal(isTgCodeDedicatedHostAllowedPath("/orders"), false);
  assert.equal(isTgCodeDedicatedHostAllowedPath("/support"), false);
  assert.equal(isTgCodeDedicatedHostAllowedPath("/admin"), false);
  assert.equal(isTgCodeDedicatedHostAllowedPath("/api/v1/products"), false);
  assert.equal(isTgCodeDedicatedHostAllowedPath("/shared/commodity/items"), false);

  // Middleware invokes host isolation after evaluateAdminHostDecision and before /tg-code/ rewrite
  const mw = read("middleware.ts");
  const adminIdx = mw.indexOf("evaluateAdminHostDecision");
  const tgHostIdx = mw.indexOf("isTgCodeDedicatedHost(");
  const rewriteIdx = mw.indexOf('normalizedPathname.startsWith("/tg-code/")');
  assert.ok(adminIdx > 0 && tgHostIdx > adminIdx && rewriteIdx > tgHostIdx);
});
