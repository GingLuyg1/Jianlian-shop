import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), "utf8");

test("order-queries separates authenticated userOrderSelect from adminOrderSelect to obey order_deliveries column ACL", () => {
  const src = read("lib/orders/order-queries.ts");

  const userSelectMatch = src.match(/const\s+userOrderSelect\s*=\s*`([\s\S]*?)`;/);
  assert.ok(userSelectMatch, "userOrderSelect must exist in lib/orders/order-queries.ts");
  const userSelect = userSelectMatch[1];

  // 20260720_digital_delivery_security_hardening.sql intentionally omits delivery_note from authenticated column grants.
  assert.match(userSelect, /order_deliveries\([^)]*\)/);
  assert.doesNotMatch(userSelect, /delivery_note/, "userOrderSelect must NOT request restricted column delivery_note");
  assert.doesNotMatch(userSelect, /failure_reason/, "userOrderSelect should NOT expose internal failure_reason to buyers");

  const adminSelectMatch = src.match(/const\s+adminOrderSelect\s*=\s*`([\s\S]*?)`;/);
  assert.ok(adminSelectMatch, "adminOrderSelect must exist for service-role admin queries");
  assert.match(adminSelectMatch[1], /delivery_note/);
  assert.match(adminSelectMatch[1], /failure_reason/);

  // Ensure listUserOrders and getUserOrderByNo strictly use userOrderSelect
  const listUserBlock = src.slice(src.indexOf("export async function listUserOrders"), src.indexOf("export async function getUserOrderByNo"));
  assert.match(listUserBlock, /\.select\(userOrderSelect/);
  assert.doesNotMatch(listUserBlock, /adminOrderSelect/);

  const getUserBlock = src.slice(src.indexOf("export async function getUserOrderByNo"), src.indexOf("export async function listAdminOrders"));
  assert.match(getUserBlock, /\.select\(userOrderSelect/);
  assert.doesNotMatch(getUserBlock, /adminOrderSelect/);

  const listAdminBlock = src.slice(src.indexOf("export async function listAdminOrders"));
  assert.match(listAdminBlock, /adminOrderSelect/);
});

test("USDT recharge & order chain-switching suppresses stale poll expired flashes and transitions cleanly", () => {
  const src = read("app/payment/page.tsx");

  // Recharge chain switch guards
  assert.match(src, /switchEpochRef/);
  assert.match(src, /activeRechargeNoRef/);
  assert.match(src, /if\s*\(\s*options\.silent\s*&&\s*switchRechargeInFlight\.current\s*\)/);
  assert.match(src, /正在切换至/);
  assert.match(src, /switchingChain\s*\?\s*"切换网络中…"/);

  // Order chain switch guards
  assert.match(src, /orderSwitchEpochRef/);
  assert.match(src, /if\s*\(\s*options\.silent\s*&&\s*switchChainInFlight\.current\s*\)/);
  assert.match(src, /正在切换转账网络并生成新的收款地址与金额/);
});
