import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadTs } from "../helpers/payment-session-guard-harness.mjs";

const root = process.cwd();

test("Supplier preflight never blocks checkout on upstream readiness, keeps Muse 30-unit cap, and drops Daju live probe", async () => {
  const preflightSrc = fs.readFileSync(
    path.join(root, "lib/providers/core/supplier-order-preflight.ts"),
    "utf8"
  );
  assert.doesNotMatch(preflightSrc, /providers\/daju/, "Daju live preflight must be removed");
  assert.doesNotMatch(preflightSrc, /SUPPLIER_FULFILLMENT_UNAVAILABLE/, "Must not block checkout with 409 supplier readiness error");

  const { verifySupplierOrderFulfillmentReadiness: check } = loadTs(
    "lib/providers/core/supplier-order-preflight.ts",
    {
      "@/lib/orders/delivery-attention": { isAutoDeliveryType: () => true },
    },
    undefined,
    { process: { env: { SUPPLIER_AUTO_PURCHASE_ENABLED: "false" } } }
  );

  const makeDb = (metadata) => ({
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        maybeSingle: async () => ({ data: { id: "p1", delivery_type: "automatic", metadata } }),
      };
    },
  });

  // Even when auto-purchase is disabled and no local stock exists, checkout must succeed
  // so payment can complete and post-payment delivery routes anomalies to manual handling.
  for (const supplier of ["kuajingzy", "didipifa", "xingxuan", "fivemail", "bitrefill", "daju"]) {
    const res = await check(
      makeDb({ fulfillment_source: "supplier", supplier, supplier_product_id: "999" }),
      { productId: "p1", skuId: "s1", quantity: 2 }
    );
    assert.deepEqual(res, { ok: true }, `${supplier} must not block storefront checkout`);
  }

  // Static business spec guard: Muse invite boost max 30 per order still enforced.
  const museDb = makeDb({
    fulfillment_source: "supplier",
    supplier: "xingxuan",
    supplier_product_id: "1537",
    supplier_sku: "2422",
  });
  assert.deepEqual(await check(museDb, { productId: "p1", skuId: "s1", quantity: 30 }), { ok: true });
  const museOver = await check(museDb, { productId: "p1", skuId: "s1", quantity: 31 });
  assert.equal(museOver.ok, false);
  assert.equal(museOver.status, 400);
  assert.equal(museOver.code, "MUSE_BOOST_QUANTITY_LIMIT_EXCEEDED");
});

test("Post-payment delivery escalates to manual review when supplier fallback produces zero handling", () => {
  const deliverySrc = fs.readFileSync(
    path.join(root, "lib/delivery/delivery-service.ts"),
    "utf8"
  );
  assert.match(
    deliverySrc,
    /priority\.reservation\.supplierFallbackCount > 0 &&[\s\S]*supplier\.handled === 0 &&[\s\S]*supplier\.fulfilled === 0/
  );
  assert.match(deliverySrc, /转入后台人工发货/);
});
