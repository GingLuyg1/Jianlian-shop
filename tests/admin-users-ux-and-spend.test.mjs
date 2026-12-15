import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();
const readText = (relPath) => fs.readFileSync(path.join(ROOT, relPath), "utf8");

test("admin users list computes totalSpend & paidOrderCount across merged accounts and removes unnamed-user/empty activity columns", () => {
  const api = readText("app/api/admin/users/route.ts");
  assert.match(api, /loadAllPaidOrdersForSpend/);
  assert.match(api, /attachUserSpendMetrics/);
  assert.match(api, /"spend_desc"/);
  assert.match(api, /"spend_asc"/);

  const page = readText("app/admin/users/page.tsx");
  assert.match(page, /累计消费/);
  assert.match(page, /本页累计消费/);
  assert.match(page, /用户邮箱 \/ 账号/);
  assert.doesNotMatch(page, /未命名用户/);
  assert.doesNotMatch(page, /"最近活动"/);
});

test("admin user detail resolves real guest contact email, attaches recent order product names, uses human-readable related links, and localizes risk rules", () => {
  const api = readText("app/api/admin/users/[userId]/route.ts");
  assert.match(api, /resolveSingleGuestIdentity/);
  assert.match(api, /isGuest:\s*resolvedGuest\.isGuest/);
  assert.match(api, /orderCount:\s*orders\.length/);
  assert.match(api, /paidOrderCount:\s*paidOrders\.length/);
  assert.match(api, /loadOrderProductNamesByOrderId/);
  assert.match(api, /from\("order_items"\)/);
  assert.match(api, /productName:\s*productNameMap\?\.get\(id\)\s*\?\?\s*null/);
  // Must compute totalSpend from paid orders (all payment methods), never only balance ledger debits
  assert.doesNotMatch(api, /totalSpendFromLedger > 0/);

  const page = readText("app/admin/users/[userId]/page.tsx");
  assert.match(page, /关联业务直达/);
  assert.match(page, /该用户的订单记录/);
  assert.match(page, /\["productName",\s*"商品名称"\]/);
  assert.match(page, /PAYMENT_SESSION_BURST:\s*"频繁创建支付会话"/);
  assert.match(page, /RISK_LEVEL_LABELS/);
  assert.doesNotMatch(page, /deliveryNo/);
});
