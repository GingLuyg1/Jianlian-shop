import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = path.resolve(import.meta.dirname, "../..");

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("AdminSidebar removes bottom 'Jianlian 运营工作台' footer to reclaim vertical space", () => {
  const src = read("components/admin/AdminSidebar.tsx");
  assert.doesNotMatch(src, /运营工作台/);
  assert.match(src, /overflow-y-auto px-2 pb-4 pt-3/);
});

test("USD-denominated suppliers return authoritative FX rate and UI never hardcodes 7.0 or leaks rate across tabs", () => {
  const helper = read("lib/providers/core/supplier-usd-rate.ts");
  assert.match(helper, /resolveStorefrontUsdtRate/);
  assert.match(helper, /BITREFILL_USD_CNY_RATE/);
  assert.match(helper, /CNY_USDT_FIXED_RATE/);
  assert.match(helper, /DEFAULT_USD_CNY_RATE\s*=\s*7\.2/);

  for (const route of [
    "app/api/admin/suppliers/fivemail/route.ts",
    "app/api/admin/suppliers/fivesim/route.ts",
    "app/api/admin/suppliers/bitrefill/route.ts",
  ]) {
    assert.match(read(route), /resolveSupplierUsdCnyRate/, `${route} should reuse resolveSupplierUsdCnyRate`);
  }
  assert.match(read("app/api/admin/suppliers/fivemail/route.ts"), /usdtCnyRate:\s*fx\.rate/);
  assert.match(read("app/api/admin/suppliers/fivesim/route.ts"), /usdtCnyRate:\s*fx\.rate/);
  assert.match(read("app/api/admin/suppliers/esimaccess/route.ts"), /usdtCnyRate:\s*meta\.fxRate/);

  const workspace = read("components/admin/suppliers/AdminSuppliersWorkspace.tsx");
  assert.doesNotMatch(workspace, /useState<number>\(7\.0\)/);
  assert.match(workspace, /useState<number \| null>\(null\)/);
  assert.match(workspace, /setUsdtCnyRate\(null\)/);
  assert.match(workspace, /payload\.balance\?\.usdtCnyRate/);
  assert.match(workspace, /payload\.meta\?\.fxRate/);
});

test("ticket reply email notification enforces 10-minute delay, cooldown, and cancel-on-read", () => {
  const src = read("lib/tickets/server.ts");
  assert.match(src, /TICKET_REPLY_EMAIL_COOLDOWN_MS\s*=\s*10\s*\*\s*60\s*\*\s*1000/);
  assert.match(src, /\.eq\("template_code",\s*"ticket_reply_notification"\)/);
  assert.match(src, /\.eq\("business_id",\s*ticket\.id\)/);
  assert.match(src, /\.in\("status",\s*\["pending",\s*"processing",\s*"retrying",\s*"sent"\]\)/);
  assert.doesNotMatch(src, /"sending"/);
  assert.match(src, /\.gte\("created_at",\s*cooldownSinceIso\)/);
  assert.match(src, /next_retry_at:\s*sendAtIso/);
  assert.match(src, /recipient_encrypted_or_reference:\s*`profile:\$\{ticket\.userId\}`/);
  assert.match(src, /cancelPendingTicketReplyEmails/);
  assert.match(src, /hasUnreadSupportReplyForTicket/);
  assert.match(src, /TICKET_REPLY_ALREADY_READ/);
  assert.match(src, /10 分钟内多次回复仅发送一次邮件通知/);
  assert.doesNotMatch(src, /processEmailDeliveryJobWithClient\(service,\s*String\(inserted\.id\),\s*"ticket_reply"\)/);

  const jobs = read("lib/email/jobs.ts");
  assert.match(jobs, /shouldCancelBeforeSend/);
  assert.match(jobs, /cancelJob/);
  assert.match(jobs, /hasUnreadSupportReplyForTicket/);
  assert.match(jobs, /TICKET_REPLY_ALREADY_READ/);
});
