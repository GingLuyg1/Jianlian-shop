import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  canSupplierAutoPurchase,
  discoverSupplierProvider,
  collectFrozenSupplierCodes,
} from "../../lib/providers/core/supplier-router-core.mjs";
import {
  sanitizeB2bSlug,
  sanitizeB2bSkuCode,
  hasUpstreamSlugPrefix,
} from "../../lib/v1/b2b-catalog-sanitizer.mjs";
import {
  toPublicProductSlug,
  sanitizePublicSkuCode,
} from "../../lib/products/public-slug.mjs";
import {
  buildXiamuidAppleIdTitle,
  buildXiamuidAppleIdShortDescription,
  buildXiamuidAppleIdEnMetadata,
  resolveXiamuidPricing,
  planXiamuidAppleIdCatalogDiff,
  buildPlan1XiamuidAppleIdCatalog,
  XIAMUID_PLAN1_ICLOUD_ITEMS,
  XIAMUID_PLAN1_COUNTRY_ITEMS,
} from "../../scripts/ops/sync-xiamuid-apple-id-catalog.mjs";
import { xiamuidStock, xiamuidUnitCost, resolveOnlineStockStatus } from "../../scripts/ops/sync-xiamuid-stock-snapshots.mjs";
import {
  extractXiamuidDeliveryContent,
  extractXiamuidOrderMeta,
  mergeXiamuidOrderMeta,
} from "../../lib/providers/xiamuid/order-meta.mjs";

const ROOT = path.resolve(process.cwd());

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("supplier-router-core registers xiamuid with full_production and webhook=false", () => {
  const discovered = discoverSupplierProvider("xiamuid");
  assert.equal(discovered.supplier, "xiamuid");
  assert.equal(discovered.capabilities.catalog, true);
  assert.equal(discovered.capabilities.purchase, true);
  assert.equal(discovered.capabilities.orderLookup, true);
  assert.equal(discovered.capabilities.delivery, true);
  assert.equal(discovered.capabilities.reconciliation, true);
  assert.equal(discovered.capabilities.webhook, false);
  assert.equal(discovered.capabilities.productionWiring, "full_production");
  assert.equal(canSupplierAutoPurchase("xiamuid"), true);

  const codes = collectFrozenSupplierCodes([
    {
      delivery_type: "automatic",
      delivery_status: "pending",
      product_snapshot: {
        supplier_binding: { supplier: "xiamuid", product_id: "2334", sku: "1001" },
      },
    },
  ]);
  assert.deepEqual(codes, ["xiamuid"]);
});

test("white-label sanitizers strip xiamuid domains, brands, and XM/xiamuid prefixes", () => {
  assert.equal(hasUpstreamSlugPrefix("xiamuid-appleid-us"), true);
  assert.equal(sanitizeB2bSlug("xiamuid-appleid-jp"), "appleid-jp");
  assert.equal(sanitizeB2bSkuCode("XM-US-01"), "JL-US-01");
  assert.equal(sanitizePublicSkuCode("XM-2334"), "JL-2334");
  assert.equal(sanitizePublicSkuCode("xiamuid-2334"), "JL-2334");
  assert.equal(toPublicProductSlug("xiamuid-appleid-jp"), "appleid-jp");

  const receiptSrc = readText("lib/orders/white-label-receipt.mjs");
  assert.match(receiptSrc, /xiamuid/);
  assert.match(receiptSrc, /下木/);

  const deliverySanitizerSrc = readText("lib/orders/sanitize-customer-delivery.ts");
  assert.match(deliverySanitizerSrc, /xiamuid\\\.com/);
  assert.match(deliverySanitizerSrc, /下木/);

  const deliveryServiceSrc = readText("lib/delivery/delivery-service.ts");
  assert.match(deliveryServiceSrc, /xiamuid/);
  assert.match(deliveryServiceSrc, /下木/);

  const tgParserSrc = readText("lib/tg-code/upstream-parser.mjs");
  assert.match(tgParserSrc, /xiamuid\\\.com/);
});

test("xiamuid client and fulfillment enforce default-off gate, cost caps, and safe retries", () => {
  const clientSrc = readText("lib/providers/xiamuid/client.ts");
  assert.match(clientSrc, /DEFAULT_XIAMUID_API_BASE_URL = "https:\/\/xiamuid\.com"/);
  assert.match(clientSrc, /signDujiaoNextRequest/);
  assert.match(clientSrc, /XIAMUID_AUTO_PURCHASE_ENABLED/);
  assert.match(clientSrc, /const canReplay =\s*method === "GET"/);
  assert.match(clientSrc, /XIAMUID_NOT_CONFIGURED/);

  const fulfillSrc = readText("lib/providers/xiamuid/fulfillment.ts");
  assert.match(fulfillSrc, /claim_supplier_fulfillment/);
  assert.match(fulfillSrc, /record_supplier_fulfillment_outcome/);
  assert.match(fulfillSrc, /XIAMUID_AUTO_PURCHASE_DISABLED/);
  assert.match(fulfillSrc, /XIAMUID_ITEM_AUTO_PURCHASE_DISABLED/);
  assert.match(fulfillSrc, /binding\.supplier_auto_purchase_enabled !== true/);
  assert.match(fulfillSrc, /error\.status === 408 \|\|\s*error\.status === 429/);
  assert.match(fulfillSrc, /XIAMUID_COST_CAP_UNAVAILABLE/);
  assert.match(fulfillSrc, /XIAMUID_UNIT_COST_EXCEEDED/);
  assert.match(fulfillSrc, /XIAMUID_OUT_OF_STOCK/);
  assert.match(fulfillSrc, /XIAMUID_DELIVERY_CONTENT_EMPTY_AFTER_SANITIZE/);
  assert.match(fulfillSrc, /autoRefundOrderToBalance/);
  assert.match(fulfillSrc, /sanitizeCustomerDeliveryText/);
  assert.match(fulfillSrc, /notifySupplierInsufficientBalance/);
  assert.match(fulfillSrc, /AUTO-COST-RF:/);
  assert.match(fulfillSrc, /AUTO-SUPPLIER-RF:/);
});

test("xiamuid admin API and UI binding sheet satisfy auth, audit, and default-off contracts", () => {
  const apiRouteSrc = readText("app/api/admin/suppliers/xiamuid/route.ts");
  assert.match(apiRouteSrc, /getServerSuperAdminContext/);
  assert.match(apiRouteSrc, /adminAuthErrorResponse/);
  assert.match(apiRouteSrc, /notifySupplierInsufficientBalance/);

  const bindRouteSrc = readText("app/api/admin/suppliers/xiamuid/bindings/[productId]/route.ts");
  assert.match(bindRouteSrc, /getServerSuperAdminContext/);
  assert.match(bindRouteSrc, /checkRateLimit/);
  assert.match(bindRouteSrc, /UUID_REGEX\.test\(productId\)/);
  assert.match(bindRouteSrc, /supplier_sku:\s*supplierSkuId \|\| null/);
  assert.match(bindRouteSrc, /supplier_sku_id:\s*supplierSkuId \|\| null/);
  assert.match(bindRouteSrc, /input\.supplier_auto_purchase_enabled === true/);
  assert.match(bindRouteSrc, /bind_xiamuid_supplier/);
  assert.match(bindRouteSrc, /unbind_xiamuid_supplier/);
  assert.match(bindRouteSrc, /XIAMUID_NOT_BOUND/);

  const sheetSrc = readText("components/admin/suppliers/AdminSupplierBindingSheet.tsx");
  assert.match(sheetSrc, /XiamuidSkuBindingFields/);
  assert.match(sheetSrc, /metadata\.supplier === "xiamuid"/);
  assert.match(sheetSrc, /下木供应链/);

  const fieldsSrc = readText("components/admin/suppliers/XiamuidSkuBindingFields.tsx");
  assert.match(fieldsSrc, /isCurrentXiamuid \? meta\.supplier_auto_purchase_enabled === true : false/);

  const registrySrc = readText("components/admin/suppliers/supplier-ui-registry.ts");
  assert.match(registrySrc, /code:\s*"xiamuid"/);
});

test("xiamuid migration supports all 3 baseline anchors and enforces ACL/SECDEF guards", () => {
  const sql = readText("supabase/migrations/20261230223000_xiamuid_order_binding_freeze.sql");
  assert.match(sql, /begin;/i);
  assert.match(sql, /set local lock_timeout = '5s'/i);
  assert.match(sql, /_create_order_with_item_core/);
  assert.match(sql, /not in \(''xingxuan'', ''xiamuid''\)/);
  assert.match(sql, /''xingxuan'', ''didipifa'', ''fivemail'', ''esimaccess''/);
  assert.match(sql, /''xingxuan'', ''didipifa'', ''fivemail''/);
  assert.match(sql, /''xingxuan'', ''didipifa''/);
  assert.match(sql, /XIAMUID_CREATE_ORDER_SECURITY_DRIFT/);
  assert.match(sql, /XIAMUID_RELEASE_INVENTORY_SECURITY_DRIFT/);
  assert.match(sql, /commit;/i);
});

test("xiamuid Apple ID catalog helpers match Fig-1 title format, pricing rules, EN zero-CJK, and Didipifa protection", () => {
  assert.equal(
    buildXiamuidAppleIdTitle({ countryZh: "日本", tier: "new" }),
    "日本Apple ID | 无密保可改密 | 独享 | 新号 (已养号一周以上)"
  );
  assert.equal(
    buildXiamuidAppleIdTitle({ countryZh: "日本", tier: "old", hasIcloud: true }),
    "日本Apple ID | 带密保可改密 | 独享 | 老号 (注册时间一年以上) 已开iCloud"
  );
  assert.equal(buildXiamuidAppleIdShortDescription("new"), "【新Apple ID】自动发货 · 独享账号");
  assert.equal(buildXiamuidAppleIdShortDescription("old"), "【老Apple ID】自动发货 · 独享账号");

  const enNew = buildXiamuidAppleIdEnMetadata({ countryEn: "Japan", tier: "new", hasIcloud: false });
  const enOld = buildXiamuidAppleIdEnMetadata({ countryEn: "Turkey", tier: "old", hasIcloud: true });
  assert.equal(/[\u4e00-\u9fff]/.test(enNew.name + enNew.short_description + enNew.description), false);
  assert.equal(/[\u4e00-\u9fff]/.test(enOld.name + enOld.short_description + enOld.description), false);

  assert.deepEqual(resolveXiamuidPricing("new", 4.75), { salePrice: 6.8, maxUnitCost: 5.2 });
  assert.deepEqual(resolveXiamuidPricing("old", 4.75), { salePrice: 9.8, maxUnitCost: 6.5 });
  assert.deepEqual(resolveXiamuidPricing("old", 4.5, { hasIcloud: true }), { salePrice: 12.9, maxUnitCost: 6.5 });
  assert.deepEqual(resolveXiamuidPricing("old", 15.0), { salePrice: 23.0, maxUnitCost: 16.5 });

  const plan = planXiamuidAppleIdCatalogDiff({
    existingProducts: [
      {
        slug: "appleid-new-us",
        name: "美区Apple ID | 无密保可改密 | 独享 | 新号 (已养号一周以上)",
        status: "active",
        metadata: { supplier: "didipifa" },
      },
      {
        slug: "appleid-old-jp-icloud",
        name: "日本Apple ID | 带密保可改密 | 独享 | 老号 (注册时间半年以上) 已开iCloud",
        status: "active",
        metadata: { supplier: "didipifa" },
      },
    ],
    upstreamProducts: [
      { id: "2380", skuId: "1", title: "美区Apple ID | 新号", price: 2.8, stock: 50, isAuto: true },
      { id: "158", skuId: "2", title: "日本 | 独享老号 已开iCloud", price: 4.5, stock: 20, isAuto: true },
      { id: "2339", skuId: "3", title: "土耳其 | 独享老号", price: 4.75, stock: 31, isAuto: true },
      { id: "2343", skuId: "4", title: "尼日利亚 | 独享老号", price: 4.75, stock: 0, isAuto: true },
      { id: "2361", skuId: "5", title: "印度 | 独享老号", price: 4.75, stock: 18, isAuto: false },
    ],
  });

  assert.equal(plan.toCreate.length, 1);
  assert.equal(plan.toCreate[0].slug, "appleid-old-tr");
  assert.equal(plan.toCreate[0].price, 9.8);
  assert.equal(plan.toCreate[0].supplier_max_unit_cost, 6.5);
  assert.equal(plan.toCreate[0].name, "土耳其Apple ID | 带密保可改密 | 独享 | 老号 (注册时间一年以上)");
  assert.equal(plan.skipped.some((s) => s.productId === "2380" && s.reason === "covered_by_existing_didipifa"), true);
  assert.equal(plan.skipped.some((s) => s.productId === "158" && s.reason === "covered_by_existing_didipifa"), true);
});

test("xiamuid Plan 1 produces exact 79 items (5 iCloud ¥12.90 + 37 new ¥6.80 + 37 old ¥9.80), excludes CN, protects Didipifa", () => {
  assert.equal(XIAMUID_PLAN1_ICLOUD_ITEMS.length, 5);
  assert.equal(XIAMUID_PLAN1_COUNTRY_ITEMS.length, 37);

  const didipifaProducts = [
    { slug: "appleid-new-us", name: "美区Apple ID | 无密保可改密 | 独享 | 新号 (已养号一周以上)", status: "active", metadata: { supplier: "didipifa" } },
    { slug: "appleid-new-jp", name: "日本Apple ID | 无密保可改密 | 独享 | 新号 (已养号一周以上)", status: "active", metadata: { supplier: "didipifa" } },
    { slug: "appleid-new-hk", name: "香港Apple ID | 无密保可改密 | 独享 | 新号 (已养号一周以上)", status: "active", metadata: { supplier: "didipifa" } },
    { slug: "appleid-old-us", name: "美区Apple ID | 带密保可改密 | 独享 | 老号 (注册时间半年以上)", status: "active", metadata: { supplier: "didipifa" } },
    { slug: "appleid-old-hk", name: "香港Apple ID | 带密保可改密 | 独享 | 老号 (注册时间半年以上)", status: "active", metadata: { supplier: "didipifa" } },
    { slug: "appleid-old-jp-icloud", name: "日本Apple ID | 带密保可改密 | 独享 | 老号 (注册时间半年以上) 已开iCloud", status: "active", metadata: { supplier: "didipifa" } },
    { slug: "appleid-kr", name: "韩国Apple ID | 带密保可改密 | 独享 | 已过韩服19+年龄认证", status: "active", metadata: { supplier: "didipifa" } },
  ];

  const plan = buildPlan1XiamuidAppleIdCatalog({ existingProducts: didipifaProducts });
  assert.equal(plan.toCreate.length, 79);
  assert.equal(plan.skipped.length, 0);

  const icloudItems = plan.toCreate.filter((i) => i.has_icloud);
  const newItems = plan.toCreate.filter((i) => i.tier === "new");
  const oldStdItems = plan.toCreate.filter((i) => i.tier === "old" && !i.has_icloud);
  assert.equal(icloudItems.length, 5);
  assert.equal(newItems.length, 37);
  assert.equal(oldStdItems.length, 37);

  for (const item of icloudItems) {
    assert.equal(item.price, 12.9);
    assert.equal(item.supplier_max_unit_cost, 6.5);
    assert.match(item.name, /已开iCloud$/);
  }
  for (const item of newItems) {
    assert.equal(item.price, 6.8);
    assert.equal(item.supplier_max_unit_cost, 5.2);
    assert.equal(item.subcategory, "新Apple ID");
    assert.match(item.name, /无密保可改密 \| 独享 \| 新号 \(已养号一周以上\)$/);
  }
  for (const item of oldStdItems) {
    assert.equal(item.price, 9.8);
    assert.equal(item.supplier_max_unit_cost, 6.5);
    assert.equal(item.subcategory, "老Apple ID");
    assert.match(item.name, /带密保可改密 \| 独享 \| 老号 \(注册时间一年以上\)$/);
  }

  for (const item of plan.toCreate) {
    assert.equal(item.supplier_auto_purchase_enabled, false);
    assert.equal(item.image_url, "/assets/apple-id-icon.jpg");
    assert.ok(!["2344", "2381"].includes(item.supplier_product_id), "Mainland China must be excluded");
    assert.ok(!item.slug.includes("-cn"), "Mainland China slug must be excluded");
    assert.equal(/xiamuid|下木/i.test(item.sku_code), false, "sku_code must be white-label");
    assert.equal(
      /[\u4e00-\u9fff]/.test(item.metadata_en.name + item.metadata_en.short_description + item.metadata_en.description),
      false,
      `metadata_en must contain zero CJK for ${item.slug}`
    );
  }
});

test("xiamuid stock snapshot helpers handle active/out_of_stock/unlimited cleanly", () => {
  assert.equal(
    xiamuidStock({ skus: [{ id: 10, stock_quantity: 25, is_active: true }] }, "10"),
    25
  );
  assert.equal(
    xiamuidStock({ skus: [{ id: 10, stock_quantity: 25, stock_status: "out_of_stock", is_active: true }] }, "10"),
    0
  );
  assert.equal(
    xiamuidStock({ skus: [{ id: 10, stock_status: "unlimited", is_active: true }] }, "10"),
    999
  );
  assert.equal(resolveOnlineStockStatus("active", 0), "sold_out");
  assert.equal(resolveOnlineStockStatus("sold_out", 12), "active");
  assert.equal(resolveOnlineStockStatus("draft", 12), "draft");
});

test("xiamuid order-meta parses top-level amount, avoids empty-string zero coercion, and merges polled results", () => {
  const sample = {
    order_id: 5049,
    order_no: "DJ20261230162706654358",
    status: "delivered",
    amount: "4.75",
    fulfillment: {
      status: "delivered",
      payload: "user@example.com----pass----q1----a1",
    },
    items: [{ unit_price: "4.75", total_price: "4.75" }],
  };
  const meta = extractXiamuidOrderMeta(sample);
  assert.equal(meta.upstreamOrderId, "5049");
  assert.equal(meta.status, "delivered");
  assert.equal(meta.totalPrice, 4.75);
  assert.equal(meta.content, "user@example.com----pass----q1----a1");
  assert.equal(extractXiamuidDeliveryContent(sample), "user@example.com----pass----q1----a1");

  const emptyAmountMeta = extractXiamuidOrderMeta({
    order_id: 5050,
    status: "pending",
    amount: "",
    total_amount: "",
    total_price: null,
  });
  assert.equal(emptyAmountMeta.totalPrice, null);
  assert.equal(emptyAmountMeta.content, null);

  const itemFallbackMeta = extractXiamuidOrderMeta({
    order_id: 5051,
    status: "processing",
    items: [{ unit_price: "4.75", total_price: "4.75" }],
  });
  assert.equal(itemFallbackMeta.totalPrice, 4.75);

  const merged = mergeXiamuidOrderMeta(
    { upstreamOrderId: "5052", status: "processing", totalPrice: 4.75, content: null },
    { upstreamOrderId: null, status: "delivered", totalPrice: null, content: "acct----secret" }
  );
  assert.equal(merged.upstreamOrderId, "5052");
  assert.equal(merged.status, "delivered");
  assert.equal(merged.totalPrice, 4.75);
  assert.equal(merged.content, "acct----secret");
});

test("xiamuid fulfillment polls pending orders safely and ops scripts enforce 429 pacing/backoff", () => {
  const fulfillSrc = readText("lib/providers/xiamuid/fulfillment.ts");
  assert.match(fulfillSrc, /XIAMUID_PENDING_POLL_DELAYS_MS\s*=\s*\[1500,\s*2000,\s*2500,\s*3000,\s*3500\]/);
  assert.match(fulfillSrc, /claim\.action === "PURCHASE"/);
  assert.match(fulfillSrc, /mergeXiamuidOrderMeta/);
  assert.match(fulfillSrc, /extractXiamuidOrderMeta/);
  assert.match(fulfillSrc, /client\.getOrder\(pollOrderId\)/);

  const stockSyncSrc = readText("scripts/ops/sync-xiamuid-stock-snapshots.mjs");
  assert.match(stockSyncSrc, /res\.status === 429/);
  assert.match(stockSyncSrc, /XIAMUID_STOCK_SYNC_DELAY_MS/);
  assert.match(stockSyncSrc, /parseRetryAfterMs/);

  const catalogSyncSrc = readText("scripts/ops/sync-xiamuid-apple-id-catalog.mjs");
  assert.match(catalogSyncSrc, /slug=eq\.apple-id/);
  assert.match(catalogSyncSrc, /res\.status === 429/);
  assert.match(catalogSyncSrc, /parseRetryAfterMs/);
});

test("xiamuid unit cost audit and SEO canonical/hreflang fixes match contracts", () => {
  assert.equal(
    xiamuidUnitCost({ skus: [{ id: 2671, price: "4.75" }, { id: 9999, price: "5.94" }] }, "2671"),
    4.75
  );
  assert.equal(xiamuidUnitCost({ skus: [{ id: 2671, price: "" }] }, "2671"), null);
  assert.equal(xiamuidUnitCost({ price: 4.5 }, null), 4.5);

  const enLayout = readText("app/en/layout.tsx");
  assert.match(enLayout, /canonical:\s*"\.\/"/);
  assert.equal(/alternatePaths:\s*\{\s*zhPath:\s*"\/",\s*enPath:\s*"\/en"\s*\}/.test(enLayout), false);

  const enTempPhoneLayout = readText("app/en/temp-phone/layout.tsx");
  assert.match(enTempPhoneLayout, /path:\s*"\/en\/temp-phone"/);
  assert.match(enTempPhoneLayout, /zhPath:\s*"\/temp-phone",\s*enPath:\s*"\/en\/temp-phone"/);

  const zhTempPhoneLayout = readText("app/temp-phone/layout.tsx");
  assert.match(zhTempPhoneLayout, /path:\s*"\/temp-phone"/);
  assert.match(zhTempPhoneLayout, /zhPath:\s*"\/temp-phone",\s*enPath:\s*"\/en\/temp-phone"/);

  const apiOtpLayout = readText("app/api-otp/layout.tsx");
  assert.match(apiOtpLayout, /path:\s*"\/api-otp"/);
  assert.match(apiOtpLayout, /zhPath:\s*"\/api-otp",\s*enPath:\s*"\/en\/api-otp"/);

  const apiDocsPage = readText("app/api-docs/page.tsx");
  assert.match(apiDocsPage, /buildPageMetadata/);
  assert.match(apiDocsPage, /zhPath:\s*"\/api-docs",\s*enPath:\s*"\/en\/api-docs"/);

  const enTicketsPage = readText("app/en/tickets/page.tsx");
  assert.match(enTicketsPage, /noIndex:\s*true/);
  assert.equal(/alternatePaths/.test(enTicketsPage), false);

  const helpers = readText("lib/seo/catalog-page-helpers.ts");
  assert.match(helpers, /hasFilterParam\?:\s*boolean/);
  assert.match(readText("app/products/all/page.tsx"), /hasFilterParam/);
  assert.match(readText("app/en/products/all/page.tsx"), /hasFilterParam/);
});
