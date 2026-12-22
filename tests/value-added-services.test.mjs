import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

function loadTsModule(relPath) {
  const source = read(relPath);
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const mod = { exports: {} };
  const fn = new vm.Script(outputText, { filename: relPath });
  const ctx = vm.createContext({ exports: mod.exports, module: mod });
  fn.runInContext(ctx);
  return mod.exports;
}

const vas = loadTsModule("lib/addons/value-added-service.ts");

test("[VAS-UNIT-1] 精确整数分计价：无浮漂、支持多独立服务累加、优惠券仅抵扣商品售价", () => {
  // 浮点经典边界 0.1 + 0.2
  const r1 = vas.computeOrderAmountsWithAddons({
    unitPrice: 0.1,
    quantity: 1,
    addonUnitPrices: [0.2, 9.9],
  });
  assert.equal(r1.subtotal, 0.1);
  assert.equal(r1.addonAmount, 10.1);
  assert.equal(r1.totalAmount, 10.2);
  assert.equal(r1.refundableCap, 0.1);
  assert.equal(r1.commissionBasisCap, 0.1);

  // 优惠券仅抵扣商品售价 subtotal，不抵扣不可退 addon_amount
  const r2 = vas.computeOrderAmountsWithAddons({
    unitPrice: 4.9,
    quantity: 1,
    discountAmount: 2.0,
    addonUnitPrices: [9.9, 5.0],
  });
  assert.equal(r2.subtotal, 4.9);
  assert.equal(r2.discountAmount, 2.0);
  assert.equal(r2.productPayable, 2.9);
  assert.equal(r2.addonAmount, 14.9);
  assert.equal(r2.totalAmount, 17.8);
  assert.equal(r2.refundableCap, 2.9);
  assert.equal(r2.commissionBasisCap, 2.9);

  // 优惠券大于商品售价时商品实付保底 ¥0.01，不侵蚀增值服务费
  const r3 = vas.computeOrderAmountsWithAddons({
    unitPrice: 4.9,
    quantity: 1,
    discountAmount: 100,
    addonUnitPrices: [15],
  });
  assert.equal(r3.productPayable, 0.01);
  assert.equal(r3.addonAmount, 15);
  assert.equal(r3.totalAmount, 15.01);
  assert.equal(r3.refundableCap, 0.01);
});

const plain = (v) => JSON.parse(JSON.stringify(v));

test("[VAS-UNIT-2] 单件硬限制：quantity > 1 必须拒绝提交增值服务且计价不累加增值费", () => {
  const validId = "11111111-1111-4111-8111-111111111111";
  assert.deepEqual(plain(vas.validateAddonsForQuantity(1, [validId])), { ok: true });
  assert.deepEqual(plain(vas.validateAddonsForQuantity(5, [])), { ok: true });

  const rejected = vas.validateAddonsForQuantity(2, [validId]);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, "ADDON_SINGLE_QUANTITY_ONLY");

  const qtyTwoPricing = vas.computeOrderAmountsWithAddons({
    unitPrice: 6.9,
    quantity: 2,
    addonUnitPrices: [9.9],
  });
  assert.equal(qtyTwoPricing.subtotal, 13.8);
  assert.equal(qtyTwoPricing.addonAmount, 0);
  assert.equal(qtyTwoPricing.totalAmount, 13.8);
});

test("[VAS-UNIT-3] addon_ids 解析：去重、拒绝非 UUID、拒绝超上限数量", () => {
  assert.deepEqual(plain(vas.parseSubmittedAddonIds(undefined)), { ok: true, ids: [] });
  assert.deepEqual(plain(vas.parseSubmittedAddonIds(null)), { ok: true, ids: [] });
  assert.equal(vas.parseSubmittedAddonIds("not-array").ok, false);
  assert.equal(vas.parseSubmittedAddonIds(["not-a-uuid"]).ok, false);

  const id1 = "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA";
  const parsed = plain(vas.parseSubmittedAddonIds([id1, id1.toLowerCase()]));
  assert.deepEqual(parsed, { ok: true, ids: [id1.toLowerCase()] });

  const tooMany = Array.from({ length: 11 }, (_, i) => `11111111-1111-4111-8111-1111111111${String(i).padStart(2, "0")}`);
  const limitErr = vas.parseSubmittedAddonIds(tooMany);
  assert.equal(limitErr.ok, false);
  assert.equal(limitErr.code, "ADDON_SELECTION_LIMIT_EXCEEDED");
});

test("[VAS-UNIT-4] 退款上限计算严格扣除不可退的 addon_amount，支持部分退款和历史订单兼容", () => {
  // 含增值服务订单：总额 19.90 = 商品 10.00 + 增值服务 9.90
  const cap1 = vas.computeOrderRefundableProductCap({
    total_amount: 19.9,
    addon_amount: 9.9,
    refunded_amount: 0,
  });
  assert.equal(cap1.productCap, 10);
  assert.equal(cap1.remainingRefundable, 10);
  assert.equal(cap1.excludedAddonAmount, 9.9);

  // 已部分退 4.00 后，剩余仅可退 6.00
  const cap2 = vas.computeOrderRefundableProductCap({
    total_amount: 19.9,
    addon_amount: 9.9,
    refunded_amount: 4,
  });
  assert.equal(cap2.remainingRefundable, 6);

  // 历史无增值服务订单（addon_amount = 0 / null）保持 100% 原逻辑
  const capLegacy = vas.computeOrderRefundableProductCap({
    total_amount: 29.9,
    addon_amount: null,
    refunded_amount: 0,
  });
  assert.equal(capLegacy.productCap, 29.9);
  assert.equal(capLegacy.remainingRefundable, 29.9);
  assert.equal(capLegacy.excludedAddonAmount, 0);
});

test("[VAS-SQL] 数据库 Migration 遵循事务化、超时、安全边界、不污染 order_items 及全链路扣除 addon_amount", () => {
  const sql = read("supabase/migrations/20261208210000_product_value_added_services.sql");
  assert.match(sql, /^begin;/im);
  assert.match(sql, /^commit;/im);
  assert.match(sql, /set local lock_timeout = '5s'/i);
  assert.match(sql, /set local statement_timeout = '30s'/i);

  // 4 张核心结构 + 预留质保补发字段
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.value_added_services/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.product_value_added_services/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.order_addons/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS addon_amount numeric\(12,\s*2\) NOT NULL DEFAULT 0/i);
  assert.match(sql, /service_status text NOT NULL DEFAULT 'pending_payment'/i);
  assert.match(sql, /warranty_expires_at timestamptz/i);
  assert.match(sql, /replacement_limit integer/i);
  assert.match(sql, /replacement_used integer/i);
  assert.match(sql, /fulfillment_meta jsonb/i);

  // 安全边界：RLS + SECURITY DEFINER + 固定 search_path + 单一 11 参包装避免 PGRST203
  assert.match(sql, /ALTER TABLE public\.order_addons ENABLE ROW LEVEL SECURITY/i);
  assert.match(sql, /REVOKE ALL ON TABLE public\.order_addons FROM PUBLIC, anon, authenticated/i);
  assert.match(sql, /RENAME TO _create_order_with_item_core/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.create_order_with_item\([\s\S]*p_addon_ids uuid\[\] DEFAULT NULL/i);
  assert.match(sql, /ADDON_SINGLE_QUANTITY_ONLY/);
  assert.match(sql, /ADDON_SERVICE_UNAVAILABLE/);
  assert.match(sql, /SET search_path = (?:pg_catalog,\s*)?public/i);

  // 优惠券、返佣、5 个退款 RPC 全部扣除 addon_amount
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.apply_coupon_to_order[\s\S]*addon_amount/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.sync_referral_commission_for_order[\s\S]*addon_amount/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.get_order_refundable_amount[\s\S]*addon_amount/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.get_order_refundable_amount_excluding[\s\S]*addon_amount/i);
  assert.match(sql, /public\.admin_process_refund_request[\s\S]*addon_amount/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.super_admin_direct_order_refund[\s\S]*addon_amount/i);
  assert.match(sql, /public\.system_auto_refund_order_to_balance[\s\S]*addon_amount/i);
});

test("[VAS-API] 下单 API 拒绝前端传价、单件硬拦截、计入法币限额预检，后台 API 具备服务端管理员鉴权与审计", () => {
  const ordersRoute = read("app/api/orders/route.ts");
  const allowedKeysBlock = ordersRoute.match(/const ORDER_CREATE_ALLOWED_KEYS = new Set\(\[[\s\S]*?\]\);/)?.[0] ?? "";
  assert.match(allowedKeysBlock, /"addon_ids"/);
  assert.doesNotMatch(allowedKeysBlock, /"addon_price"|"addon_amount"|"addonPrice"|"addonAmount"/);
  assert.match(ordersRoute, /validateAddonsForQuantity\(quantity,\s*submittedAddonIds\)/);
  assert.match(ordersRoute, /computeOrderAmountsWithAddons\(/);
  assert.match(ordersRoute, /orderPayload\.p_addon_ids\s*=\s*submittedAddonIds/);
  assert.match(ordersRoute, /ORDER_RPC_ADDON_SIGNATURE_UNSUPPORTED/);

  for (const adminFile of [
    "app/api/admin/value-added-services/route.ts",
    "app/api/admin/value-added-services/[id]/route.ts",
    "app/api/admin/products/[id]/addons/route.ts",
  ]) {
    const src = read(adminFile);
    assert.match(src, /requireApiAdmin\(\)/, `${adminFile} must require admin auth`);
    assert.match(src, /writeAdminAuditLog\(/, `${adminFile} must record admin audit log`);
  }

  const refundRoute = read("app/api/admin/orders/[orderId]/refund/route.ts");
  assert.match(refundRoute, /computeOrderRefundableProductCap/);
  assert.match(refundRoute, /REFUND_AMOUNT_EXCEEDS_PRODUCT_CAP/);
});

test("[VAS-UI] 结算页默认关闭 Opt-in、单件自动清空禁用、展示不可退说明，详情/支付/后台全部联动", () => {
  const hook = read("hooks/checkout/useCheckoutState.ts");
  assert.match(hook, /useState<string\[\]>\(\[\]\)/);
  assert.match(hook, /if \(quantity > 1\)/);
  assert.match(hook, /setSelectedAddonIds\(\(current\) => \(current\.length > 0 \? \[\] : current\)\)/);
  assert.match(hook, /addon_ids:\s*activeAddonIds/);

  const card = read("components/checkout/CheckoutAddonsCard.tsx");
  assert.match(card, /from "@\/components\/ui\/switch"/);
  assert.match(card, /if \(!services \|\| services\.length === 0\) return null/);
  assert.match(card, /仅对单品进行增值服务/);
  assert.match(card, /如需批量联系客服/);
  assert.match(card, /openPublicSupport/);
  assert.match(card, /增值服务费不包含在退款范围内，退款仅退还商品本身售价至账户余额/);

  const panel = read("components/checkout/CheckoutPurchasePanel.tsx");
  assert.match(panel, /<CheckoutAddonsCard/);

  const summary = read("components/orders/OrderAddonsSummaryCard.tsx");
  assert.match(summary, /增值保障服务已生效/);
  assert.match(summary, /openPublicSupport/);
  assert.match(summary, /增值服务费不包含在退款范围内，退款仅退还商品本身售价至账户余额/);

  assert.match(read("components/payment/OrderPaymentPage.tsx"), /<OrderAddonsSummaryCard/);
  assert.match(read("app/order-success/page.tsx"), /<OrderAddonsSummaryCard/);
  assert.match(read("app/account/orders/[orderNo]/page.tsx"), /<OrderAddonsSummaryCard/);
  assert.match(read("app/account/orders/page.tsx"), /<OrderAddonsSummaryCard/);
  assert.match(
    [read("app/admin/orders/page.tsx"), read("components/admin/orders/AdminOrderDetailDrawer.tsx")].join("\n"),
    /computeOrderRefundableProductCap/
  );
  assert.match(read("app/admin/products/page.tsx"), /AdminValueAddedServicesDialog/);
  assert.match(read("components/admin/products/AdminProductDialogs.tsx"), /AdminProductAddonsBindingSection/);
});

test("[GMAIL-DETAIL] 谷歌邮箱富样式详情页包含卡片布局与邮箱大师免验证超链接", () => {
  const gmailDetail = read("components/products/details/GmailAccountProductDetails.tsx");
  assert.match(gmailDetail, /https:\/\/dashi\.163\.com/);
  assert.match(gmailDetail, /新号登录\s*gmail\s*可能需要手机验证，使用邮箱大师可免验证/i);
  assert.match(gmailDetail, /openPublicSupport/);

  const registry = read("components/checkout/checkout-detail-registry.tsx");
  assert.match(registry, /GmailAccountProductDetails/);

  const detailCard = read("components/checkout/CheckoutProductDetailCard.tsx");
  assert.match(detailCard, /GmailAccountProductDetails/);
});

test("[5MAIL-LIVE-STOCK] API 接码接入 shop.5mail.io 实时真实库存并在前端显示具体数量", () => {
  const client = read("lib/providers/fivemail/client.ts");
  assert.match(client, /https:\/\/shop\.5mail\.io/);
  assert.match(client, /\/shop\/product\/list/);
  assert.match(client, /\/shop\/product\/info/);
  assert.match(client, /getCachedFivemailShopStockMap/);

  const catalog = read("app/api/api-otp/catalog/route.ts");
  assert.match(catalog, /getCachedFivemailShopStockMap/);
  assert.match(catalog, /liveStockSynced/);

  const checkout = read("app/api/api-otp/checkout/route.ts");
  assert.match(checkout, /getCachedFivemailShopStockMap/);

  const sync = read("app/api/internal/fivemail/sync/route.ts");
  assert.match(sync, /fetchFivemailShopProductList/);

  const ui = read("components/api-otp/ApiOtpWorkspaceClient.tsx");
  assert.match(ui, /库存 \$\{item\.stock\.toLocaleString\("zh-CN"\)\}/);
  assert.doesNotMatch(ui, /"库存充足"/);
  assert.doesNotMatch(read("app/api/api-otp/checkout/route.ts"), /sku_title:\s*`\$\{line\.name\} \(\$\{line\.code\}\)`/);
  assert.doesNotMatch(read("app/api/internal/fivemail/sync/route.ts"), /sku_title:\s*`\$\{item\.name\} \(\$\{item\.code\}\)`/);
  assert.match(read("app/api/api-otp/orders/route.ts"), /cleanPublicServiceName/);
});
