import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "../helpers/payment-session-guard-harness.mjs";
import { resolveDajuEffectiveStock } from "../../lib/providers/daju/stock.mjs";

test("Daju retirement, SKU shortage, binding mismatch and local fallback before payment", async () => {
  let detail, local = 0;
  const { verifySupplierOrderFulfillmentReadiness: check } = loadTs("lib/providers/core/supplier-order-preflight.ts", {
    "@/lib/providers/daju/client": {createDajuClient: () => ({getProduct: async () => {
      if (!detail) throw Error("HTTP 409");
      return detail;
    }})},
    "@/lib/providers/daju/stock.mjs": {resolveDajuEffectiveStock},
    "@/lib/orders/delivery-attention": {isAutoDeliveryType: () => true},
    "@/lib/providers/didipifa/client": {},
    "@/lib/providers/xingxuan/client": {},
    "@/lib/providers/fivemail/client": {},
  }, undefined, {process:{env:{SUPPLIER_AUTO_PURCHASE_ENABLED:"true",DAJU_API_KEY:"test-only"}}});
  const metadata = { fulfillment_source:"supplier", supplier:"daju", supplier_product_id:"3", supplier_sku:"xx", supplier_auto_purchase_enabled:true };
  const db = {from(table) {
    return { select(){return this;}, eq(){return this;}, or(){return this;},
      get count(){assert.equal(table,"digital_inventory");return local;},
      maybeSingle:async()=>({data:{delivery_type:"automatic",metadata}}) };
  }};
  const run = async () => (await check(db,{productId:"a",skuId:"b",quantity:2})).ok;
  assert.equal(await run(),false);
  detail = {id:3,stock:99,isSku:true,skuVariants:[{sku:"xx",stock:1}]};
  assert.equal(await run(),false);
  detail.skuVariants[0].stock=2;
  assert.equal(await run(),true);
  detail.id=4;
  assert.equal(await run(),false);
  detail=null;local=2;
  assert.equal(await run(),true);
});
