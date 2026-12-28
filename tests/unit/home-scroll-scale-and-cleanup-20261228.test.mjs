import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("homepage implements bidirectional scroll focus scaling with reduced-motion and lite-tier guards", () => {
  const css = read("components/home/FlagshipHomeExperience.module.css");
  const desktop = read("components/home/FlagshipHomeExperience.tsx");
  const mobile = read("components/home/FlagshipMobileHome.tsx");

  assert.match(css, /\.scrollFocusCard\s*\{/);
  assert.match(css, /--card-d:\s*0/);
  assert.match(css, /--card-ease:\s*0/);
  assert.match(css, /prefers-reduced-motion:\s*reduce[\s\S]*\.scrollFocusCard/);
  assert.match(css, /data-perf-tier="lite"[\s\S]*\.scrollFocusCard/);

  assert.match(desktop, /data-scroll-scale-card="true"/);
  assert.match(desktop, /storefrontNavigating\s*!==\s*"true"/);
  assert.match(desktop, /--scroll-scale-factor":\s*"0\.055"/);
  assert.doesNotMatch(desktop, /contentVisibility:\s*"auto"/);
  assert.match(desktop, /e\.stopPropagation\(\)/);
  assert.match(desktop, /replace\(\/\^\\\/en\(\?=\\\/\|\$\)\//);

  assert.match(mobile, /data-mobile-scroll-scale="true"/);
  assert.match(mobile, /prefers-reduced-motion:\s*reduce/);
});

test("homepage removes fake /v1/sms/order endpoints, SMS9184 and hardcoded Apple ID prices", () => {
  for (const rel of [
    "components/home/FlagshipHeroVariants.tsx",
    "components/home/FlagshipHomeExperience.tsx",
    "components/home/FlagshipMobileHome.tsx",
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /\/v1\/sms\/order/, `${rel} still contains fake /v1/sms/order`);
    assert.doesNotMatch(src, /SMS9184/, `${rel} still contains fake SMS9184`);
  }
  const desktop = read("components/home/FlagshipHomeExperience.tsx");
  assert.doesNotMatch(desktop, /¥7\.80|¥12\.68|¥68/);
});

test("legacy demo orders and dead show_original_price switch are removed cleanly", () => {
  assert.equal(fs.existsSync(path.join(root, "lib/orders/admin-demo-orders.ts")), false);
  assert.equal(fs.existsSync(path.join(root, "lib/orders/payment-method-label.ts")), true);
  assert.doesNotMatch(read("app/order-success/page.tsx"), /isAdminDemoOrderNo|admin-demo-orders/);
  assert.doesNotMatch(read("app/account/orders/page.tsx"), /isAdminDemoOrderNo|admin-demo-orders/);
  assert.doesNotMatch(read("components/account/orders/SecureOrderDelivery.tsx"), /isAdminDemoOrderNo|admin-demo-orders/);
  assert.doesNotMatch(read("app/admin/settings/page.tsx"), /展示商品划线原价|show_original_price/);
});

test("api-docs mobile TOC aligns to 53px header and missing EN dictionary keys are populated", () => {
  assert.match(read("components/docs/ApiDocsClient.tsx"), /sticky top-\[53px\]/);
  const dict = read("lib/i18n/dictionaries/catalog-products.ts");
  assert.match(dict, /"多区可选":\s*"Multi-Region"/);
  assert.match(dict, /"免绑外卡":\s*"No Foreign Card"/);
  assert.match(dict, /"三站余额转出":\s*"Cross-Site Transfer"/);
  assert.match(read("components/layout/MobileTopBarAuth.tsx"), /\/en\/products\/account-recharge/);
});
