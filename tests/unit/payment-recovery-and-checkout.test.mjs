import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");

test("payment sessions stay scoped to the order and require manual retry after failure", () => {
  const hook = source("hooks/payment/useOrderPayment.ts");
  assert.match(source("app/payment/page.tsx"), /OrderPaymentPage key=\{orderNo\}/);
  assert.match(hook, /result\.order\.order_no !== orderNo/);
  assert.match(hook, /epoch !== orderSwitchEpochRef\.current[\s\S]*setSession\(result\)/);
  const failure = hook.split("catch (sessionError)")[1].split("finally")[0];
  assert.doesNotMatch(failure, /externalSessionStarted\.current\s*=/);
});

test("recharge cannot expose the old address while the new network is being read", () => {
  const hook = source("hooks/payment/useRechargePayment.ts");
  assert.match(hook, /record\?\.rechargeNo === rechargeNo \? record : null/);
  assert.match(hook, /oldRechargeClosed = true;\s*setRecharge\(null\)/);
  assert.match(hook, /freshPayload\?\.data\?\.rechargeNo === newRechargeNo &&\s*freshPayload.data.channelCode === targetChain/);
  assert.match(hook, /!switchedSuccessfully && !oldRechargeClosed[\s\S]+restartPoll/);
});

test("only verified coupons go into new orders and failed prior-order lookup stops rollback", () => {
  const checkout = source("hooks/checkout/useCheckoutState.ts");
  assert.match(checkout, /generation !== couponGeneration\.current\) return/);
  assert.match(checkout, /const activeCouponCode = appliedCoupon\?\.code \?\? "";/);
  const api = source("app/api/orders/route.ts");
  assert.match(api, /if \(lookupError\) \{\s*return NextResponse.json\(.*ORDER_LOOKUP_UNAVAILABLE/);
  assert.match(api, /notifyOnCreation && !existingOrderIdForReq && completedOrder.orderNo/);
});
