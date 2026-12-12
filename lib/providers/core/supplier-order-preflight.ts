import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { createDajuClient } from "@/lib/providers/daju/client";
import { resolveDajuEffectiveStock } from "@/lib/providers/daju/stock.mjs";
import { isAutoDeliveryType } from "@/lib/orders/delivery-attention";
import { isDidipifaAutoPurchaseEnabled } from "@/lib/providers/didipifa/client";
import { isXingxuanAutoPurchaseEnabled } from "@/lib/providers/xingxuan/client";
import { isFivemailAutoPurchaseEnabled } from "@/lib/providers/fivemail/client";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export type SupplierOrderPreflightResult =
  | { ok: true }
  | { ok: false; code: string; message: string; status: number };

/**
 * Prevents taking payment for supplier-bound automatic SKUs when the supplier
 * auto-purchase channel is disabled/misconfigured AND there is insufficient
 * local digital_inventory to fulfill the order.
 */
export async function verifySupplierOrderFulfillmentReadiness(
  trustedClient: SupabaseClient,
  input: {
    productId: string;
    skuId: string | null;
    quantity: number;
  },
): Promise<SupplierOrderPreflightResult> {
  const { data: product, error: productError } = await trustedClient
    .from("products")
    .select("id,delivery_type,metadata")
    .eq("id", input.productId)
    .maybeSingle();

  if (productError || !product) {
    return { ok: false, code: "PRODUCT_CHECK_UNAVAILABLE", message: "暂时无法核对商品，请稍后再试", status: 503 };
  }

  let skuMeta: Record<string, unknown> = {};
  let skuDeliveryType: unknown = null;
  if (input.skuId) {
    const { data: sku, error: skuError } = await trustedClient
      .from("product_skus")
      .select("id,delivery_type,metadata")
      .eq("id", input.skuId)
      .eq("product_id", input.productId)
      .maybeSingle();
    if (skuError || !sku) {
      return { ok: false, code: "SKU_CHECK_UNAVAILABLE", message: "暂时无法核对商品规格，请稍后再试", status: 503 };
    }
    skuMeta = asRecord(sku.metadata);
    skuDeliveryType = sku.delivery_type;
  }

  const prodMeta = asRecord(product.metadata);
  const effectiveDeliveryType = skuDeliveryType ?? product.delivery_type;
  if (!isAutoDeliveryType(effectiveDeliveryType)) {
    return { ok: true };
  }

  const fulfillmentSource = String(skuMeta.fulfillment_source ?? prodMeta.fulfillment_source ?? "").trim();
  const supplier = String(skuMeta.supplier ?? prodMeta.supplier ?? "").trim();
  if (fulfillmentSource !== "supplier" || !supplier) {
    return { ok: true };
  }

  // Dedicated preflight guards already exist for kuajingzy and bitrefill.
  if (supplier === "kuajingzy" || supplier === "bitrefill") {
    return { ok: true };
  }

  const globalEnabled = process.env.SUPPLIER_AUTO_PURCHASE_ENABLED === "true";
  const skuAutoFlag = (skuMeta.supplier_auto_purchase_enabled ?? prodMeta.supplier_auto_purchase_enabled) === true;
  const supplierProductId = String(skuMeta.supplier_product_id ?? prodMeta.supplier_product_id ?? "").trim();
  const supplierSku = String(
    skuMeta.supplier_sku ?? skuMeta.supplier_sku_id ?? prodMeta.supplier_sku ?? prodMeta.supplier_sku_id ?? "",
  ).trim();
  const inputsMapping = asRecord(skuMeta.supplier_inputs_mapping ?? prodMeta.supplier_inputs_mapping);

  // Muse invite boost has an upstream hard cap of 30 units per order.
  const isMuseInviteBoost =
    supplier === "xingxuan" &&
    (supplierProductId === "1537" || supplierSku === "2422" || "invite_code" in inputsMapping);
  if (isMuseInviteBoost && input.quantity > 30) {
    return {
      ok: false,
      code: "MUSE_BOOST_QUANTITY_LIMIT_EXCEEDED",
      message: "Muse 自动助力单笔上限 30 件，请调整数量或分批下单",
      status: 400,
    };
  }

  let supplierChannelReady = false;
  if (supplier === "xingxuan") {
    supplierChannelReady =
      globalEnabled &&
      skuAutoFlag &&
      isXingxuanAutoPurchaseEnabled() &&
      Boolean(process.env.XINGXUAN_API_KEY?.trim()) &&
      Boolean(process.env.XINGXUAN_API_SECRET?.trim()) &&
      Boolean(supplierProductId) &&
      Boolean(supplierSku);
  } else if (supplier === "didipifa") {
    supplierChannelReady =
      globalEnabled &&
      skuAutoFlag &&
      isDidipifaAutoPurchaseEnabled() &&
      Boolean(process.env.DIDIPIFA_API_TOKEN?.trim()) &&
      Boolean(supplierProductId);
  } else if (supplier === "daju") {
    supplierChannelReady =
      globalEnabled &&
      skuAutoFlag &&
      process.env.DAJU_AUTO_PURCHASE_MODE !== "disabled" &&
      Boolean(process.env.DAJU_API_KEY?.trim()) &&
      Boolean(supplierProductId);
    // A configured key is insufficient when the upstream has stopped accepting orders.
    // Use only product reads before checkout. Preserve the existing local stock fallback.
    if (supplierChannelReady) {
      try {
        const id = Number(supplierProductId);
        const detail = await createDajuClient({ timeoutMs: 5000 }).getProduct(id);
        const live = resolveDajuEffectiveStock(detail, supplierSku);
        supplierChannelReady = Number(detail.id) === id && live.ok && live.stock >= input.quantity;
      } catch {
        supplierChannelReady = false;
      }
    }
  } else if (supplier === "fivemail") {
    supplierChannelReady =
      globalEnabled &&
      skuAutoFlag &&
      isFivemailAutoPurchaseEnabled() &&
      Boolean(supplierProductId || supplierSku);
  }

  if (supplierChannelReady) {
    return { ok: true };
  }

  // Supplier channel is not ready; allow purchase only if sufficient local digital_inventory exists.
  let localQuery = trustedClient
    .from("digital_inventory")
    .select("id", { count: "exact", head: true })
    .eq("product_id", input.productId)
    .eq("status", "available")
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);

  if (input.skuId) {
    localQuery = localQuery.eq("sku_id", input.skuId);
  } else {
    localQuery = localQuery.is("sku_id", null);
  }

  const { count: localAvailable, error: localError } = await localQuery;
  if (!localError && (localAvailable ?? 0) >= input.quantity) {
    return { ok: true };
  }

  return {
    ok: false,
    code: "SUPPLIER_FULFILLMENT_UNAVAILABLE",
    message: "该商品当前暂不可自动发货或库存不足，请联系客服或稍后再试",
    status: 409,
  };
}
