import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("Batch 4 [图1/图2-4/图5]: checkout removes verbose fee breakdown, keeps wrapped limit banner, catalog H1 follows secondary category, no opacity-0 stagger", () => {
  const panel = read("components/checkout/CheckoutPurchasePanel.tsx");
  assert.doesNotMatch(panel, /data-testid="checkout-fee-breakdown"/);
  assert.match(panel, /data-testid="checkout-payment-limit-banner"/);
  assert.match(panel, /不含手续费/);
  assert.match(panel, /break-words/);
  assert.match(panel, /\{submitAmountLabel\}/);

  const mall = read("components/products/SupabaseMallContent.tsx");
  assert.match(mall, /: !resolvedCategory\?\.name && defaultHeadingOverride/);
  assert.doesNotMatch(mall, /catalog-enter-item/);

  const allProducts = read("components/products/AllProductsContent.tsx");
  assert.doesNotMatch(allProducts, /catalog-enter-item/);

  const seoCopy = read("lib/seo/catalog-seo-content.ts");
  assert.match(seoCopy, /"gift-cards":[\s\S]*?h1Zh:\s*"礼品卡 \/ 充值卡"/);
  assert.match(seoCopy, /"ai-membership":[\s\S]*?h1Zh:\s*"AI 会员充值"/);
  assert.match(seoCopy, /"digital-accounts":[\s\S]*?h1Zh:\s*"数字 \/ 社媒账号"/);
});

test("Batch 4 [图6/图7/图8 & B6]: AdminDateRangePicker & date-range helper wired across 7 admin list pages", () => {
  const helper = read("lib/admin/date-range.ts");
  assert.match(helper, /getShanghaiDayBoundsIso/);
  assert.match(helper, /resolveAdminDateRangeBounds/);

  const picker = read("components/admin/v2/AdminDateRangePicker.tsx");
  assert.match(picker, /react-day-picker/);
  assert.match(picker, /zhCN/);
  assert.match(picker, /numberOfMonths=\{2\}/);

  const refundsPage = read("app/admin/refunds/page.tsx");
  assert.match(refundsPage, /AdminDateRangePicker/);
  assert.doesNotMatch(refundsPage, /GlassOpsHintBanner/);
  assert.match(refundsPage, /xl:grid-cols-7/);

  const refundsApi = read("app/api/admin/refunds/route.ts");
  assert.match(refundsApi, /resolveAdminDateRangeBounds/);
  assert.match(refundsApi, /loadAllRefundSummaryRows\(supabase, \{ startIso: start, endIso: end \}\)/);

  const emailPage = read("app/admin/notifications/email-deliveries/page.tsx");
  assert.match(emailPage, /EmailDeliveriesFilterBar/);
  assert.match(emailPage, /resolveAdminDateRangeBounds/);
  assert.match(emailPage, /\/admin\/tickets\?q=/);

  const emailBar = read("components/admin/notifications/EmailDeliveriesFilterBar.tsx");
  assert.match(emailBar, /AdminDateRangePicker/);

  const riskPage = read("app/admin/risk/page.tsx");
  assert.doesNotMatch(riskPage, /GlassOpsHintBanner/);
  assert.doesNotMatch(riskPage, /type="datetime-local"/);
  assert.match(riskPage, /AdminDateRangePicker/);
  assert.match(riskPage, /const \[rulesExpanded, setRulesExpanded\] = useState\(false\)/);

  const riskApi = read("app/api/admin/risk/route.ts");
  assert.match(riskApi, /resolveAdminDateRangeBounds/);

  assert.match(read("app/admin/orders/page.tsx"), /AdminDateRangePicker/);
  assert.match(read("lib/orders/order-queries.ts"), /resolveAdminDateRangeBounds/);
  assert.match(read("components/admin/payments/AdminPaymentRecordsPage.tsx"), /AdminDateRangePicker/);
  assert.match(read("app/admin/referrals/page.tsx"), /AdminDateRangePicker/);
  assert.match(read("app/api/admin/referrals/route.ts"), /resolveAdminDateRangeBounds/);
});

test("Batch 4 [B3]: no fake merged balance in users list/detail and safe super-admin merge_same_email_guests action", () => {
  const dedup = read("lib/admin/user-dedup.ts");
  assert.match(dedup, /const primaryBalance = Number\(\(Number\(primary\.balance\) \|\| 0\)\.toFixed\(6\)\)/);
  assert.match(dedup, /unmergedGuestBalance/);
  assert.doesNotMatch(dedup, /const mergedBalance = group\.reduce/);

  const detailApi = read("app/api/admin/users/[userId]/route.ts");
  assert.match(detailApi, /unmergedGuestBalance:/);
  assert.doesNotMatch(detailApi, /baseProfile\.balance \+ linkedScope\.extraBalance/);

  const actionsApi = read("app/api/admin/users/[userId]/actions/route.ts");
  assert.match(actionsApi, /if \(action === "merge_same_email_guests"\)/);
  assert.match(actionsApi, /getSupabaseServiceRoleClient\(\)/);
  assert.match(actionsApi, /email_confirmed_at/);
  assert.match(actionsApi, /merge_same_email_guests_into_registered/);
  assert.match(actionsApi, /user\.merge_same_email_guests/);

  const detailPage = read("app/admin/users/[userId]/page.tsx");
  assert.match(detailPage, /一键合并同邮箱游客/);
  assert.match(detailPage, /merge_same_email_guests/);
});

test("Batch 4 [B4]: 8 active suppliers registered (kuajingzy retired) with super-admin read-only APIs, workers multi-task observability, database live core tables", () => {
  const registry = read("components/admin/suppliers/supplier-ui-registry.ts");
  for (const code of ["didipifa", "tigeracc", "xingxuan", "xiamuid", "bitrefill", "fivemail", "fivesim", "esimaccess"]) {
    assert.match(registry, new RegExp(`code:\\s*"${code}"`));
  }
  assert.doesNotMatch(registry, /code:\s*"kuajingzy"/);
  for (const file of [
    "app/api/admin/suppliers/fivemail/route.ts",
    "app/api/admin/suppliers/fivesim/route.ts",
    "app/api/admin/suppliers/xiamuid/route.ts",
    "app/api/admin/suppliers/tigeracc/route.ts",
  ]) {
    const src = read(file);
    assert.match(src, /getServerSuperAdminContext/);
    assert.match(src, /Cache-Control.*no-store/);
  }

  const workersApi = read("app/api/admin/operations/[workspace]/route.ts");
  assert.match(workersApi, /loadWorkersSummary/);
  assert.match(workersApi, /email-delivery-worker/);
  assert.match(workersApi, /referral-commission-mature/);
  assert.match(workersApi, /orders-expire/);

  const dbPage = read("components/admin/system/DatabaseStatusClient.tsx");
  assert.match(dbPage, /现役核心业务表实时只读自检/);
  assert.doesNotMatch(dbPage, /应用升级登记表记录/);
  const dbApi = read("app/api/admin/system/database/route.ts");
  assert.match(dbApi, /CORE_DOMAIN_TABLE_GROUPS/);
  assert.match(dbApi, /legacyRegistryDeprecated:\s*true/);
});

test("Batch 4 [B5]: /en storefront navigation localized and fiat amounts guarded from currency conversion", () => {
  assert.match(read("components/layout/PublicSidebar.tsx"), /localizeStorefrontHref/);
  assert.match(read("components/layout/MobileMenu.tsx"), /localizeStorefrontHref/);
  assert.match(read("components/layout/PublicLayout.tsx"), /pathname\.startsWith\("\/en\/products\/account-recharge"\)/);
  assert.match(read("components/layout/PublicTopInfoBar.tsx"), /\/en\/products\/account-recharge/);
  assert.match(read("components/layout/LiquidGlobalSearchBar.tsx"), /\/en\/products\/all/);

  const seoShell = read("components/products/ProductSeoShell.tsx");
  assert.doesNotMatch(seoShell, /CNY`\} \(USDT\)/);

  assert.match(read("components/checkout/CheckoutDialogs.tsx"), /<DialogTitle data-no-currency-convert="true"/);
  assert.match(read("components/account/AccountRechargeContent.tsx"), /data-testid="recharge-summary"\s+data-no-currency-convert=\{isFiatOnlineChannel/);
  assert.match(read("components/payment/PaymentQrWidgets.tsx"), /data-no-currency-convert="true"/);
  assert.match(read("components/payment/OrderPaymentPage.tsx"), /data-no-currency-convert=\{fiatFeeEstimate/);

  for (const detailRel of [
    "components/products/details/AppleGiftCardProductDetails.tsx",
    "components/products/details/SimTopupServiceProductDetails.tsx",
    "components/products/details/BrandGiftCardProductDetails.tsx",
    "components/checkout/CheckoutInlineProductDetails.tsx",
    "components/products/details/GiffgaffSimProductDetails.tsx",
    "components/products/details/HahaSimProductDetails.tsx",
    "components/products/details/OneNzProductDetails.tsx",
    "components/products/details/RakutenMobileProductDetails.tsx",
    "components/checkout/CheckoutPaymentMethodSelect.tsx",
    "components/payment/PaymentQrWidgets.tsx",
  ]) {
    assert.match(read(detailRel), /useLocalizedStorefrontHref/);
  }
});
