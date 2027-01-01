import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadTs } from "../helpers/payment-session-guard-harness.mjs";

const root = process.cwd();

function loadRefreshModule() {
  return loadTs("lib/providers/core/post-order-stock-refresh.ts", {
    "@/lib/providers/bitrefill/live-client.mjs": {
      createBitrefillLiveClient: () => { throw new Error("unexpected network"); },
      resolveBitrefillPackageUsdCost: () => ({ ok: true }),
    },
    "@/lib/providers/didipifa/client": { createDidipifaClient: () => { throw new Error("unexpected network"); } },
    "@/lib/providers/fivemail/client": { fetchFivemailShopProductInfo: async () => null },
    "@/lib/providers/kuajingzy/readonly-client.mjs": { createKuajingZyReadonlyClient: () => { throw new Error("unexpected network"); } },
    "@/lib/providers/xingxuan/client": { createXingxuanClient: () => { throw new Error("unexpected network"); } },
    "@/lib/providers/xiamuid/client": {
      createXiamuidClient: () => { throw new Error("unexpected network"); },
      isXiamuidConfigured: () => false,
    },
    "@/lib/providers/tigeracc/client": {
      createTigeraccClient: () => { throw new Error("unexpected network"); },
      isTigeraccConfigured: () => false,
    },
  });
}

test("computePostOrderStockTransition preserves draft/inactive and toggles active/sold_out", () => {
  const { computePostOrderStockTransition } = loadRefreshModule();

  assert.deepEqual(computePostOrderStockTransition("active", 99), {
    nextStock: 99,
    nextStatus: "active",
    stockStatus: "in_stock",
  });
  assert.deepEqual(computePostOrderStockTransition("active", 0), {
    nextStock: 0,
    nextStatus: "sold_out",
    stockStatus: "out_of_stock",
  });
  assert.deepEqual(computePostOrderStockTransition("sold_out", 15), {
    nextStock: 15,
    nextStatus: "active",
    stockStatus: "in_stock",
  });
  assert.deepEqual(computePostOrderStockTransition("inactive", 99), {
    nextStock: 99,
    nextStatus: "inactive",
    stockStatus: "in_stock",
  });
  assert.deepEqual(computePostOrderStockTransition("draft", 99), {
    nextStock: 99,
    nextStatus: "draft",
    stockStatus: "in_stock",
  });
});

test("refreshSupplierStockForOrder updates sold Bitrefill SKU back to 99 and aggregates parent stock", async () => {
  const { refreshSupplierStockForOrder } = loadRefreshModule();

  const updates = [];
  const skusInDb = [
    {
      id: "sku-20",
      product_id: "prod-it",
      status: "active",
      stock: 98,
      metadata: {
        fulfillment_source: "supplier",
        supplier: "bitrefill",
        supplier_product_id: "itunes-italy",
        supplier_package_id: "20",
      },
    },
    {
      id: "sku-50",
      product_id: "prod-it",
      status: "active",
      stock: 99,
      metadata: {},
    },
  ];
  const productRow = {
    id: "prod-it",
    status: "active",
    stock: 197,
    metadata: { fulfillment_source: "supplier", supplier: "bitrefill" },
  };

  const db = {
    from(table) {
      let filterId = null;
      let filterProductId = null;
      return {
        select() { return this; },
        eq(col, val) {
          if (col === "id") filterId = val;
          if (col === "product_id") filterProductId = val;
          return this;
        },
        async maybeSingle() {
          if (table === "products") return { data: productRow, error: null };
          if (table === "product_skus") {
            return { data: skusInDb.find((s) => s.id === filterId) ?? null, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve) {
          if (table === "order_items") {
            return resolve({ data: [{ product_id: "prod-it", sku_id: "sku-20" }], error: null });
          }
          if (table === "product_skus" && filterProductId) {
            return resolve({ data: skusInDb.filter((s) => s.product_id === filterProductId), error: null });
          }
          return resolve({ data: [], error: null });
        },
        update(patch) {
          return {
            eq(col, val) {
              updates.push({ table, col, val, patch });
              if (table === "product_skus") {
                const target = skusInDb.find((s) => s.id === val);
                if (target) Object.assign(target, patch);
              }
              return Promise.resolve({ error: null });
            },
          };
        },
      };
    },
  };

  const lookupCalls = [];
  const refreshed = await refreshSupplierStockForOrder(db, "order-1", {
    fetchLiveStock: async (input) => {
      lookupCalls.push(input);
      return 99;
    },
  });

  assert.equal(lookupCalls.length, 1);
  assert.deepEqual(lookupCalls[0], {
    supplier: "bitrefill",
    supplierProductId: "itunes-italy",
    supplierSku: "20",
  });
  assert.equal(refreshed.get("prod-it:sku-20"), 99);

  const skuUpdate = updates.find((u) => u.table === "product_skus" && u.val === "sku-20");
  assert.ok(skuUpdate);
  assert.equal(skuUpdate.patch.stock, 99);
  assert.equal(skuUpdate.patch.status, "active");

  const prodUpdate = updates.find((u) => u.table === "products" && u.val === "prod-it");
  assert.ok(prodUpdate);
  assert.equal(prodUpdate.patch.stock, 198);
  assert.equal(prodUpdate.patch.status, "active");
});

test("refreshSupplierStockForOrder fails softly on upstream errors without throwing", async () => {
  const { refreshSupplierStockForOrder } = loadRefreshModule();

  const db = {
    from(table) {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          return {
            data: {
              id: "x",
              status: "active",
              stock: 50,
              metadata: { fulfillment_source: "supplier", supplier: "didipifa", supplier_product_id: "123" },
            },
            error: null,
          };
        },
        then(resolve) {
          if (table === "order_items") {
            return resolve({ data: [{ product_id: "p1", sku_id: "s1" }], error: null });
          }
          return resolve({ data: [], error: null });
        },
      };
    },
  };

  const refreshed = await refreshSupplierStockForOrder(db, "order-err", {
    fetchLiveStock: async () => {
      throw new Error("UPSTREAM_TIMEOUT");
    },
  });
  assert.equal(refreshed.size, 0);
});

test("Telegram low-stock check uses real stock column for supplier SKUs and delivery-service refreshes stock before alerting", () => {
  const tgSrc = fs.readFileSync(path.join(root, "lib/notifications/telegram.ts"), "utf8");
  const deliverySrc = fs.readFileSync(path.join(root, "lib/delivery/delivery-service.ts"), "utf8");

  assert.doesNotMatch(tgSrc, /\.select\("stock_quantity"\)/, "Legacy non-existent stock_quantity column must be replaced with stock");
  assert.match(tgSrc, /const isSupplierManaged = fulfillmentSource === "supplier" && Boolean\(supplierCode\);/);
  assert.match(tgSrc, /refreshedStockByKey\?\.get\(dedupeKey\)/);
  assert.match(deliverySrc, /refreshSupplierStockForOrder\(supabase, orderId\)/);
  assert.match(deliverySrc, /checkAndNotifyTelegramLowStockForOrder\(supabase, orderId, null, refreshedStocks\)/);
});

test("Global temp-phone (5SIM) orders suppress noisy new_order, payment_success, low_stock, and auto-refund Telegram notifications while preserving supplier balance alert", () => {
  const checkoutSrc = fs.readFileSync(path.join(root, "app/api/temp-phone/checkout/route.ts"), "utf8");
  const tgSrc = fs.readFileSync(path.join(root, "lib/notifications/telegram.ts"), "utf8");
  const fivesimFulfillSrc = fs.readFileSync(path.join(root, "lib/providers/fivesim/fulfillment.ts"), "utf8");
  const autoRefundSrc = fs.readFileSync(path.join(root, "lib/orders/auto-refund-to-balance.ts"), "utf8");

  assert.doesNotMatch(checkoutSrc, /notifyTelegramNewOrder\(/, "temp-phone checkout must not spam new_order Telegram notifications");
  assert.match(tgSrc, /isTempPhoneSilentNotificationOrderItem/, "payment_success notification must detect global temp-phone orders");
  assert.match(tgSrc, /items\.every\(isTempPhoneSilentNotificationOrderItem\)/);
  assert.match(tgSrc, /if \(supplierCode\.toLowerCase\(\) === "fivesim"\) continue;/);
  assert.match(autoRefundSrc, /suppressTelegramNotify\?: boolean;/);
  assert.match(autoRefundSrc, /if \(!idempotent && !input\.suppressTelegramNotify\)/);
  assert.match(autoRefundSrc, /if \(!input\.suppressTelegramNotify\)/);

  const suppressMatches = fivesimFulfillSrc.match(/suppressTelegramNotify:\s*true/g) ?? [];
  assert.equal(suppressMatches.length, 2, "Both 5SIM auto-refund paths must suppress routine refund Telegram spam");
  assert.match(fivesimFulfillSrc, /notifySupplierInsufficientBalance\(/, "5SIM insufficient balance alert must remain enabled");
});
