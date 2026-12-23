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
  const src = [
    read("app/payment/page.tsx"),
    read("hooks/payment/useRechargePayment.ts"),
    read("hooks/payment/useOrderPayment.ts"),
    read("components/payment/RechargePaymentPage.tsx"),
    read("components/payment/OrderPaymentPage.tsx"),
    read("components/payment/Bep20PaymentPanel.tsx"),
  ].join("\n");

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

  // No CSS transform scale zoom jump on USDT payment container
  assert.doesNotMatch(src, /xl:scale-\[|2xl:scale-\[/, "USDT payment container must not apply CSS scale magnification");
  // Dismiss stale previous chain-switch toast before starting a new switch
  assert.match(src, /toast\.dismiss\(USDT_SWITCH_TOAST_ID\)/);
});

test("order switch-usdt-chain closes previous payment_sessions before target creation and rolls back on failure", () => {
  const routeSrc = read("app/api/orders/[orderNo]/switch-usdt-chain/route.ts");
  const closePos = routeSrc.indexOf("closedOldPaymentSessionIds =");
  const createPos = routeSrc.indexOf("createTrc20PaymentSession(orderNo");
  assert.ok(closePos > 0 && createPos > closePos, "previous payment_sessions must be closed BEFORE creating target chain session to satisfy payment_sessions_active_business_unique");
  assert.match(routeSrc, /closedOldPaymentSessionIds\.length > 0[\s\S]*status:\s*"pending",\s*closed_at:\s*null/);
});

test("admin orders API uses service-role client so order_deliveries.delivery_note never hits permission denied", () => {
  const routeSrc = read("app/api/admin/orders/route.ts");
  assert.match(routeSrc, /getSupabaseServiceRoleClient/);
  assert.match(routeSrc, /listAdminOrders\(serviceClient \?\? admin\.supabase/);
  assert.match(routeSrc, /includeRestrictedDeliveryColumns:\s*Boolean\(serviceClient\)/);

  const queriesSrc = read("lib/orders/order-queries.ts");
  assert.match(queriesSrc, /const\s+adminAuthenticatedOrderSelect\s*=/);
  const authSelectMatch = queriesSrc.match(/const\s+adminAuthenticatedOrderSelect\s*=\s*`([\s\S]*?)`;/);
  assert.ok(authSelectMatch);
  assert.doesNotMatch(authSelectMatch[1], /delivery_note/, "fallback authenticated admin select must omit delivery_note");
});

test("homepage visibleHotLinks stays populated before categories snapshot confirms", () => {
  const homeSrc = read("components/home/HomePageClient.tsx");
  const hotLinksBlock = homeSrc.slice(homeSrc.indexOf("const visibleHotLinks ="), homeSrc.indexOf("const mobileCategoryTree ="));
  assert.match(
    hotLinksBlock,
    /!categoriesConfirmed\s*\|\|\s*visibleCategoryHrefs\.has\(categoryHref\)/,
    "visibleHotLinks must keep default links visible while categoriesConfirmed is false"
  );
});
