import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { isAutoDeliveryType } from "@/lib/orders/delivery-attention";
import { isFivemailAutoPurchaseEnabled } from "@/lib/providers/fivemail/client";
import { parseEsimaccessMaxOrderQuantity } from "@/lib/providers/esimaccess/protocol.mjs";
import { parseXiamuidMaxOrderQuantity } from "@/lib/providers/xiamuid/client";
import { parseTigeraccMaxOrderQuantity } from "@/lib/providers/tigeracc/client";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export type SupplierOrderPreflightResult =
  | { ok: true }
  | { ok: false; code: string; message: string; status: number };

/**
 * Validates static order specification constraints before creating an order.
 *
 * Storefront policy: never reject customer checkout because of upstream supplier
 * network status, stock drift, or auto-purchase toggle state. All procurement
 * safety checks (cost caps, balance alerts, idempotency, fail-closed guards)
 * execute strictly post-payment during fulfillment and fall back to manual
 * processing + Telegram alert if automatic delivery cannot complete.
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

  if (supplier === "fivemail") {
    if (input.quantity > 200) {
      return {
        ok: false,
        code: "FIVEMAIL_QUANTITY_LIMIT_EXCEEDED",
        message: "API 接码邮箱单笔上限 200 个，请调整数量或分批下单",
        status: 400,
      };
    }
    if (!isFivemailAutoPurchaseEnabled()) {
      return {
        ok: false,
        code: "FIVEMAIL_AUTO_PURCHASE_DISABLED",
        message: "当前接码邮箱自动出号通道暂未开启，请稍后再试",
        status: 503,
      };
    }
  }

  if (supplier === "esimaccess") {
    const maxQty = parseEsimaccessMaxOrderQuantity();
    if (input.quantity > maxQty) {
      return {
        ok: false,
        code: "ESIMACCESS_QUANTITY_LIMIT_EXCEEDED",
        message: `eSIM 单笔最多购买 ${maxQty} 张，请调整数量或分批下单`,
        status: 400,
      };
    }
  }

  if (supplier === "xiamuid") {
    const maxQty = parseXiamuidMaxOrderQuantity();
    if (input.quantity > maxQty) {
      return {
        ok: false,
        code: "XIAMUID_QUANTITY_LIMIT_EXCEEDED",
        message: `该商品单笔最多购买 ${maxQty} 件，请调整数量或分批下单`,
        status: 400,
      };
    }
  }

  // Never block checkout on upstream supplier readiness; post-payment fulfillment
  // enforces all procurement safety rails and escalates failures to manual handling.
  if (supplier === "tigeracc") {
    const maxQty = parseTigeraccMaxOrderQuantity();
    if (input.quantity > maxQty) {
      return {
        ok: false,
        code: "TIGERACC_QUANTITY_LIMIT_EXCEEDED",
        message: `该商品单笔最多购买 ${maxQty} 件，请调整数量或分批下单`,
        status: 400,
      };
    }
  }

  return { ok: true };
}
