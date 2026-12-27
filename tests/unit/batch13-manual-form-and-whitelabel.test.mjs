import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  MANUAL_FORM_MAX_ORDER_QUANTITY,
  extractAndValidateManualOrderForm,
  resolveManualOrderFormSpec,
  serializeB2bOrderForm,
} from "../../lib/v1/manual-order-form.mjs";
import { serializeB2bProduct } from "../../lib/v1/b2b-catalog-sanitizer.mjs";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Batch 13.1: resolveManualOrderFormSpec classifies shipping, phone_recharge, esim_manual and blocks custom/KYC", () => {
  assert.equal(MANUAL_FORM_MAX_ORDER_QUANTITY, 10);

  // Physical SIM shipping product
  const simSpec = resolveManualOrderFormSpec({
    name: "Giffgaff 白卡 · 包邮",
    slug: "giffgaff-sim-blank",
    delivery_type: "shipping",
    metadata: {},
  });
  assert.ok(simSpec);
  assert.equal(simSpec.formType, "shipping_address");
  assert.equal(simSpec.maxQuantity, 10);
  assert.equal(simSpec.acgWidgets.length, 4);

  // Airtime recharge product
  const rechargeSpec = resolveManualOrderFormSpec({
    name: "英国手机话费代充",
    slug: "uk-mobile-airtime",
    delivery_type: "manual",
    metadata: {},
  });
  assert.ok(rechargeSpec);
  assert.equal(rechargeSpec.formType, "phone_recharge");
  assert.equal(rechargeSpec.maxQuantity, 10);

  // Explicit metadata api_form_type override
  const explicitSpec = resolveManualOrderFormSpec({
    name: "国际卡充值服务",
    slug: "intl-card-service",
    delivery_type: "manual",
    metadata: { api_form_type: "phone_recharge" },
  });
  assert.ok(explicitSpec);
  assert.equal(explicitSpec.formType, "phone_recharge");

  // Manual eSIM product
  const esimSpec = resolveManualOrderFormSpec({
    name: "RedPocket 红包卡 eSIM",
    slug: "sch-146-esim",
    delivery_type: "manual",
    metadata: { subcategory: "Esim卡" },
  });
  assert.ok(esimSpec);
  assert.equal(esimSpec.formType, "esim_manual");

  // Blocked high-custom / KYC / support-required items MUST return null
  assert.equal(
    resolveManualOrderFormSpec({
      name: "【定制】Google Gmail 谷歌邮箱账号 | 按需定制 · 下单联系客服",
      slug: "dig-gmail-mail-custom",
      delivery_type: "manual",
      metadata: { custom_product: true },
    }),
    null
  );
  assert.equal(
    resolveManualOrderFormSpec({
      name: "Claude 韩国渠道 KYC",
      slug: "claude-kyc-kr",
      delivery_type: "manual",
      metadata: { manual_support_required: true },
    }),
    null
  );
  assert.equal(
    resolveManualOrderFormSpec({
      name: "3个月 Gemini Ai Pro会员代订阅代充值",
      slug: "gemini-ai-pro-3m-wesub",
      delivery_type: "manual",
      metadata: {},
    }),
    null
  );
  // Automatic items never produce a manual form spec
  assert.equal(
    resolveManualOrderFormSpec({
      name: "Giffgaff 英国话费充值卡（PIN 卡密）",
      slug: "bitrefill-giff-gaff-pin-united-kingdom",
      delivery_type: "automatic",
      metadata: {},
    }),
    null
  );
});

test("Batch 13.2: extractAndValidateManualOrderForm parses flat params, widget JSON, REST objects and fails closed", () => {
  const simSpec = resolveManualOrderFormSpec({
    name: "Giffgaff 白卡 · 包邮",
    slug: "giffgaff-sim-blank",
    delivery_type: "shipping",
  });

  // Missing required fields -> rejected
  assert.equal(extractAndValidateManualOrderForm(simSpec, {}).ok, false);
  assert.equal(
    extractAndValidateManualOrderForm(simSpec, {
      recipient: "张三",
      phone: "123",
      address: "北京市朝阳区建国路88号",
    }).ok,
    false
  );
  assert.equal(
    extractAndValidateManualOrderForm(simSpec, {
      recipient: "张三",
      phone: "13800138000",
      address: "短",
    }).ok,
    false
  );

  // ACG-Faka widget JSON string
  const viaWidget = extractAndValidateManualOrderForm(simSpec, {
    widget: JSON.stringify({
      recipient: "李四",
      phone: "+86 13800138000",
      address: "上海市浦东新区世纪大道100号",
      postal_code: "200120",
    }),
  });
  assert.equal(viaWidget.ok, true);
  assert.equal(viaWidget.shippingAddress.recipient, "李四");
  assert.equal(viaWidget.shippingAddress.postal_code, "200120");

  // REST shipping_address with province/city/district/detail
  const viaRest = extractAndValidateManualOrderForm(simSpec, {
    shipping_address: {
      recipient_name: "王五",
      phone: "13900139000",
      province: "广东省",
      city: "深圳市",
      district: "南山区",
      detail: "科技园科苑路1号",
    },
  });
  assert.equal(viaRest.ok, true);
  assert.match(viaRest.shippingAddress.address, /广东省 深圳市 南山区 科技园科苑路1号/);

  // Phone recharge validation
  const rechargeSpec = resolveManualOrderFormSpec({
    name: "英国话费代充",
    slug: "uk-phone-recharge",
    delivery_type: "manual",
  });
  assert.equal(extractAndValidateManualOrderForm(rechargeSpec, { recharge_phone: "abc" }).ok, false);
  const okRecharge = extractAndValidateManualOrderForm(rechargeSpec, {
    recharge_phone: "+447123456789",
    carrier_note: "Giffgaff £10",
  });
  assert.equal(okRecharge.ok, true);
  assert.equal(okRecharge.normalizedForm.recharge_phone, "+447123456789");

  // Manual eSIM validation with fallback contact
  const esimSpec = resolveManualOrderFormSpec({
    name: "CTExcel eSIM",
    slug: "sch-224-esim",
    delivery_type: "manual",
  });
  const okEsim = extractAndValidateManualOrderForm(esimSpec, {}, "buyer@example.com");
  assert.equal(okEsim.ok, true);
  assert.equal(okEsim.normalizedForm.delivery_email, "buyer@example.com");
});

test("Batch 13.3: serializeB2bProduct exposes order_form only for eligible manual/shipping items", () => {
  const autoProd = serializeB2bProduct({
    id: "p1",
    name: "Apple 礼品卡",
    slug: "apple-gift-card",
    price: 100,
    stock: 10,
    status: "active",
    delivery_type: "automatic",
    has_skus: false,
  });
  assert.equal(autoProd.order_form, null);

  const simProd = serializeB2bProduct({
    id: "p2",
    name: "Giffgaff 白卡 · 包邮",
    slug: "giffgaff-sim-blank",
    price: 29,
    stock: 20,
    status: "active",
    delivery_type: "shipping",
    has_skus: false,
  });
  assert.ok(simProd.order_form);
  assert.equal(simProd.order_form.form_type, "shipping_address");
  assert.equal(simProd.order_form.max_quantity, 10);
  assert.equal(serializeB2bOrderForm(null), null);
});

test("Batch 13.4: source contracts for trade, Dujiao boundary, webhook logistics, and brand-free /tg-code", () => {
  const catalog = read("lib/shared-protocol/acg-faka-catalog.ts");
  assert.match(catalog, /delivery_way:\s*isManualOrShipping\s*\?\s*1\s*:\s*0/);
  assert.match(catalog, /maximum:\s*isManualOrShipping\s*\?\s*MANUAL_FORM_MAX_ORDER_QUANTITY\s*:\s*ACG_MAX_ORDER_QUANTITY/);
  assert.match(catalog, /JSON\.stringify\(product\.manualFormSpec\.acgWidgets\)/);

  const dujiaoCatalog = read("lib/v1/dujiao-upstream-catalog.ts");
  assert.match(dujiaoCatalog, /loadAcgCatalogTree\(service,\s*\{\s*includeManualAndShipping:\s*false\s*\}\)/);

  const trade = read("lib/shared-protocol/acg-faka-trade.ts");
  assert.match(trade, /extractAndValidateManualOrderForm/);
  assert.match(trade, /if \(isManualOrShipping\)\s*\{[\s\S]*?delivery_status:\s*0/);
  assert.match(trade, /formatLogisticsSecretText/);

  const dist = read("lib/v1/distribution-order-service.ts");
  assert.match(dist, /allowManualAndShipping:\s*input\.channel\s*!==\s*"dujiao_upstream"/);

  const webhookSvc = read("lib/v1/agent-webhook-service.ts");
  assert.match(webhookSvc, /sanitizeB2bLogistics\(row\.shipping_address\)/);
  assert.match(webhookSvc, /has_logistics:\s*Boolean\(logistics\)/);

  const adminOrderRoute = read("app/api/admin/orders/[orderId]/route.ts");
  const matches = adminOrderRoute.match(/dispatchAgentWebhookForOrder/g) ?? [];
  assert.ok(matches.length >= 2, "both ship_logistics and manual_content must dispatch order.delivered webhook");

  const pageSrc = read("app/tg-code/[token]/page.tsx");
  assert.match(pageSrc, /absolute:\s*"Telegram 安全接码工作台"/);
  assert.doesNotMatch(pageSrc, /Jianlian|\/orders|\/support/i);
  const clientSrc = read("components/tg-code/TgCodeClient.tsx");
  assert.doesNotMatch(clientSrc, /Jianlian|\/orders|\/support/i);
  const liveChatSrc = read("components/support/GlobalStorefrontLiveChat.tsx");
  assert.match(liveChatSrc, /"\/tg-code"/);
});
