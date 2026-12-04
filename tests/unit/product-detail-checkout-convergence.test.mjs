import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("P0-1: product detail page converges on unified checkout hook & components without parallel checkout bridge", () => {
  const detailPage = read("app/products/[id]/page.tsx");
  const checkoutHook = read("hooks/checkout/useCheckoutState.ts");
  const purchasePanel = read("components/checkout/CheckoutPurchasePanel.tsx");
  const skuWidgets = read("components/checkout/CheckoutProductWidgets.tsx");

  // 1. 商品详情页必须复用统一结账桥梁与全部子组件
  assert.match(detailPage, /import \{ useCheckoutState \} from "@\/hooks\/checkout\/useCheckoutState"/);
  assert.match(detailPage, /import \{ CheckoutPurchasePanel \} from "@\/components\/checkout\/CheckoutPurchasePanel"/);
  assert.match(detailPage, /import \{ CheckoutMobileDrawer \} from "@\/components\/checkout\/CheckoutMobileDrawer"/);
  assert.match(detailPage, /import \{ CheckoutDialogs \} from "@\/components\/checkout\/CheckoutDialogs"/);
  assert.match(detailPage, /<CheckoutPurchasePanel/);
  assert.match(detailPage, /<CheckoutMobileDrawer/);
  assert.match(detailPage, /<CheckoutDialogs/);

  // 2. 禁止在商品详情页保留第二套平行下单 / 优惠券 / 游客会话提交桥
  assert.doesNotMatch(detailPage, /fetchWithTimeout\("\/api\/orders"/);
  assert.doesNotMatch(detailPage, /fetchWithTimeout\("\/api\/coupons\/validate"/);
  assert.doesNotMatch(detailPage, /fetchWithTimeout\("\/api\/auth\/guest-session"/);

  // 3. 保留 SSR SEO 首屏水合与 Suspense 边界
  assert.match(detailPage, /useInitialSeoProduct\(\)/);
  assert.match(detailPage, /initialSeo\.product \? "ready" : "loading"/);
  assert.match(detailPage, /<Suspense/);

  // 4. 统一结账桥梁必须覆盖完整下单能力（预订商品 0 库存、余额通知、幂等留单弹窗、Muse 邀请码、实体物流地址）
  assert.match(checkoutHook, /isPreorderDeliveryMode\(/);
  assert.match(checkoutHook, /notifyAccountBalanceUpdated\(\)/);
  assert.match(checkoutHook, /balance_insufficient_existing_order/);
  assert.match(checkoutHook, /shipping_address/);
  assert.match(checkoutHook, /checkoutPath/);
  assert.match(purchasePanel, /MuseInviteCodeInput/);
  assert.match(skuWidgets, /!sku\.isPreorder && Number\(sku\.stock \?\? 0\) <= 0/);
});
