import "server-only";

import { randomInt } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { autoRefundOrderToBalance } from "@/lib/orders/auto-refund-to-balance";
import { classifyBalancePaymentFailure } from "@/lib/orders/balance-payment-failure.mjs";
import { payOrderWithBalance } from "@/lib/orders/balance-payment-service";
import { sanitizeCustomerDeliveryText } from "@/lib/orders/sanitize-customer-delivery";
import {
  applyTgCodeProxiesToDeliveries,
  ensureTgCodeProxiesForOrder,
} from "@/lib/tg-code/proxy-service";
import { freezeBitrefillOrderBinding } from "@/lib/providers/bitrefill/live-fulfillment";
import { authorizeBitrefillStorefrontOrder } from "@/lib/providers/bitrefill/production-server";
import { verifySupplierOrderFulfillmentReadiness } from "@/lib/providers/core/supplier-order-preflight";
import { syncSharedSkuCodeInventory } from "@/lib/products/sku-summary";
import {
  sanitizeB2bDeliveryContent,
  sanitizeB2bLogistics,
} from "@/lib/v1/b2b-catalog-sanitizer.mjs";
import {
  extractAndValidateManualOrderForm,
  MANUAL_FORM_MAX_ORDER_QUANTITY,
} from "@/lib/v1/manual-order-form.mjs";
import {
  ACG_MAX_ORDER_QUANTITY,
  resolveAcgProductByCode,
  resolveSelectedSku,
} from "@/lib/shared-protocol/acg-faka-catalog";
import type { AgentPricingConfig } from "@/lib/v1/agent-pricing.mjs";

function roundMoney(value: number): number {
  return Number((Number.isFinite(value) ? value : 0).toFixed(2));
}

function generateOrderNo(): string {
  const now = new Date();
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  const stamp =
    `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}` +
    `${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
  return `JL${stamp}${pad(randomInt(0, 10000), 4)}`;
}

async function loadSanitizedSecretsForOrder(
  service: SupabaseClient,
  orderId: string
): Promise<{ deliveredCount: number; secretText: string }> {
  const { data: deliveries } = await service
    .from("order_deliveries")
    .select("id,delivered_at")
    .eq("order_id", orderId)
    .eq("delivery_status", "delivered")
    .order("delivered_at", { ascending: true })
    .order("id", { ascending: true });

  const deliveryIds = ((deliveries ?? []) as Array<{ id?: string }>)
    .map((d) => String(d.id ?? "").trim())
    .filter(Boolean);

  if (deliveryIds.length === 0) {
    return { deliveredCount: 0, secretText: "" };
  }

  const { data: secrets } = await service
    .from("digital_delivery_secrets")
    .select("delivery_id,content")
    .in("delivery_id", deliveryIds);

  const rawEntries: Array<{ deliveryId: string; content: string | null }> = [];
  for (const row of (secrets ?? []) as Array<{ delivery_id?: unknown; content?: unknown }>) {
    const did = String(row.delivery_id ?? "").trim();
    const raw = typeof row.content === "string" ? row.content : null;
    if (did) rawEntries.push({ deliveryId: did, content: raw });
  }
  const proxiedMap = await applyTgCodeProxiesToDeliveries(service, rawEntries);

  const byId = new Map<string, string>();
  for (const entry of rawEntries) {
    const proxied = proxiedMap.get(entry.deliveryId) ?? entry.content;
    const cleaned = sanitizeB2bDeliveryContent(sanitizeCustomerDeliveryText(proxied));
    if (cleaned) byId.set(entry.deliveryId, cleaned);
  }

  const contents = deliveryIds
    .map((id) => byId.get(id) ?? "")
    .filter((s) => s.length > 0);

  return {
    deliveredCount: deliveryIds.length,
    secretText: contents.join("\n"),
  };
}

async function reserveLocalInventoryCas(
  service: SupabaseClient,
  input: {
    productId: string;
    skuId: string | null;
    quantity: number;
    orderId: string;
    orderItemId: string;
    userId: string;
  }
): Promise<{ ok: true; reservedIds: string[] } | { ok: false; reservedIds: string[] }> {
  const reservedIds: string[] = [];
  const attemptedIds = new Set<string>();
  const nowIso = new Date().toISOString();

  for (let round = 0; round < 6 && reservedIds.length < input.quantity; round += 1) {
    const need = input.quantity - reservedIds.length;
    const fetchLimit = Math.min(100, Math.max(need * 3, 10));
    let pickQuery = service
      .from("digital_inventory")
      .select("id,expires_at")
      .eq("product_id", input.productId)
      .eq("status", "available")
      .is("order_id", null)
      .is("reserved_order_id", null)
      .order("created_at", { ascending: true })
      .limit(fetchLimit);

    pickQuery = input.skuId ? pickQuery.eq("sku_id", input.skuId) : pickQuery.is("sku_id", null);
    const { data: candidates, error: pickErr } = await pickQuery;
    if (pickErr || !Array.isArray(candidates) || candidates.length === 0) {
      break;
    }

    const validIds = candidates
      .filter((c) => {
        const cid = String((c as { id?: string }).id ?? "");
        if (!cid || attemptedIds.has(cid)) return false;
        const exp = (c as { expires_at?: string | null }).expires_at;
        return !exp || String(exp) > nowIso;
      })
      .slice(0, need)
      .map((c) => String((c as { id?: string }).id ?? ""))
      .filter(Boolean);

    if (validIds.length === 0) break;
    for (const vid of validIds) attemptedIds.add(vid);

    const { data: updated, error: updErr } = await service
      .from("digital_inventory")
      .update({
        status: "reserved",
        order_id: input.orderId,
        reserved_order_id: input.orderId,
        reserved_order_item_id: input.orderItemId,
        reserved_user_id: input.userId,
        reserved_at: nowIso,
      })
      .in("id", validIds)
      .eq("status", "available")
      .is("order_id", null)
      .is("reserved_order_id", null)
      .select("id");

    if (updErr) break;
    for (const row of (updated ?? []) as Array<{ id?: string }>) {
      if (row.id) reservedIds.push(String(row.id));
    }
  }

  if (reservedIds.length !== input.quantity) {
    return { ok: false, reservedIds };
  }
  return { ok: true, reservedIds };
}

async function releaseReservedInventory(
  service: SupabaseClient,
  orderId: string,
  inventoryIds?: string[]
): Promise<void> {
  try {
    let query = service
      .from("digital_inventory")
      .update({
        status: "available",
        order_id: null,
        reserved_order_id: null,
        reserved_order_item_id: null,
        reserved_user_id: null,
        reserved_at: null,
      })
      .eq("status", "reserved")
      .eq("reserved_order_id", orderId);

    if (inventoryIds && inventoryIds.length > 0) {
      query = query.in("id", inventoryIds);
    }
    await query;
  } catch {
    // Best-effort cleanup
  }
}

async function cancelUnpaidOrder(service: SupabaseClient, orderId: string, note: string): Promise<void> {
  try {
    await service
      .from("orders")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", orderId)
      .eq("payment_status", "unpaid");
    await service.from("order_status_logs").insert({
      order_id: orderId,
      from_status: "pending_payment",
      to_status: "cancelled",
      operator_type: "system",
      note,
    });
  } catch {
    // Best-effort cleanup
  }
}

async function decrementSupplierStockCas(
  service: SupabaseClient,
  productId: string,
  skuId: string | null,
  quantity: number
): Promise<boolean> {
  const table = skuId ? "product_skus" : "products";
  const targetId = skuId ?? productId;

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const { data: current, error: readErr } = await service
      .from(table)
      .select("stock,status")
      .eq("id", targetId)
      .maybeSingle();
    if (readErr || !current) return false;
    if (String((current as { status?: unknown }).status ?? "").trim() !== "active") return false;
    const curStock = Number((current as { stock?: unknown }).stock ?? 0);
    if (!Number.isFinite(curStock) || curStock < quantity) return false;
    const nextStock = Math.max(0, Math.trunc(curStock) - quantity);

    const { data: updated, error: updErr } = await service
      .from(table)
      .update({ stock: nextStock, updated_at: new Date().toISOString() })
      .eq("id", targetId)
      .eq("stock", curStock)
      .gte("stock", quantity)
      .select("id")
      .maybeSingle();

    if (!updErr && updated) return true;
  }
  return false;
}

async function restoreSupplierStockCas(
  service: SupabaseClient,
  productId: string,
  skuId: string | null,
  quantity: number
): Promise<boolean> {
  const table = skuId ? "product_skus" : "products";
  const targetId = skuId ?? productId;
  try {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const { data: current, error: readErr } = await service
        .from(table)
        .select("stock")
        .eq("id", targetId)
        .maybeSingle();
      if (readErr || !current) return false;
      const curStock = Number((current as { stock?: unknown }).stock ?? 0);
      if (!Number.isFinite(curStock)) return false;

      const { data: updated, error: updErr } = await service
        .from(table)
        .update({ stock: Math.trunc(curStock) + quantity, updated_at: new Date().toISOString() })
        .eq("id", targetId)
        .eq("stock", curStock)
        .select("id")
        .maybeSingle();

      if (!updErr && updated) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export type AcgTradeExecutionResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; msg: string; code?: number };

function formatLogisticsSecretText(logistics: {
  carrier: string | null;
  tracking_no: string | null;
  shipping_note: string | null;
} | null): string {
  if (!logistics) return "";
  const lines = [
    logistics.carrier ? `快递公司：${logistics.carrier}` : "",
    logistics.tracking_no ? `快递单号：${logistics.tracking_no}` : "",
    logistics.shipping_note ? `发货备注：${logistics.shipping_note}` : "",
  ].filter(Boolean);
  return lines.join("\n");
}

async function buildExistingOrderTradeResponse(
  service: SupabaseClient,
  order: Record<string, unknown>,
  productCode?: string
): Promise<AcgTradeExecutionResult> {
  const orderId = String(order.id ?? "");
  const orderNo = String(order.order_no ?? "");
  const status = String(order.status ?? "").toLowerCase();
  const paymentStatus = String(order.payment_status ?? "").toLowerCase();
  const deliveryType = String(order.delivery_type ?? "automatic").toLowerCase();
  const amount = roundMoney(Number(order.total_amount ?? 0));

  if (status === "refunded" || paymentStatus === "refunded") {
    return { ok: false, msg: `订单 ${orderNo} 已退款关闭，请勿重复提交原请求号`, code: 0 };
  }
  if (status === "cancelled" || status === "expired" || status === "failed") {
    return { ok: false, msg: `订单 ${orderNo} 已关闭（${status}），请更换请求号重新下单`, code: 0 };
  }

  if (paymentStatus === "paid" || paymentStatus === "partially_refunded") {
    await ensureTgCodeProxiesForOrder(service, orderId).catch(() => undefined);
    const { deliveredCount, secretText } = await loadSanitizedSecretsForOrder(service, orderId);
    const refreshed = productCode ? await resolveAcgProductByCode(service, productCode) : null;
    const isDelivered = deliveredCount > 0 || status === "delivered" || status === "completed";
    const logistics = isDelivered ? sanitizeB2bLogistics(order.shipping_address) : null;
    const effectiveSecret = secretText || formatLogisticsSecretText(logistics);
    return {
      ok: true,
      data: {
        tradeNo: orderNo,
        amount,
        secret: isDelivered
          ? effectiveSecret
          : deliveryType === "shipping"
            ? "订单已支付，已进入实体卡物流发货队列，发货后将通过查单与 Webhook 回传快递单号"
            : deliveryType === "manual"
              ? "订单已支付，已进入人工处理队列，完成后将通过查单与 Webhook 回传交付结果"
              : "订单正在处理中，请稍后刷新查单",
        url: null,
        stock: refreshed?.stock ?? 0,
        delivery_status: isDelivered ? 1 : 0,
        delivery_type: deliveryType,
        logistics,
        leave_message: "",
      },
    };
  }

  return { ok: false, msg: `订单 ${orderNo} 正在处理中，请稍后重试查询`, code: 0 };
}

export async function executeAcgSharedTrade(
  service: SupabaseClient,
  input: {
    userId: string;
    email: string | null;
    appId: string;
    balance: number;
    sharedCode: string;
    race: string;
    num: number;
    contact: string;
    requestNo: string;
    formInput?: Record<string, unknown> | null;
    allowManualAndShipping?: boolean;
    pricingConfig?: AgentPricingConfig | null;
    channelPrefix?: "acg_shared" | "v1_rest" | "dujiao_upstream";
    onDelivered?: (evt: { orderId: string; orderNo: string }) => void;
    onRefunded?: (evt: { orderId: string; orderNo: string; amount: number; reason: string }) => void;
  }
): Promise<AcgTradeExecutionResult> {
  const num = Math.trunc(Number(input.num));
  if (!Number.isFinite(num) || num < 1 || num > ACG_MAX_ORDER_QUANTITY) {
    return { ok: false, msg: `购买数量须在 1~${ACG_MAX_ORDER_QUANTITY} 之间`, code: 0 };
  }

  const cleanCode = input.sharedCode.trim();
  if (!cleanCode) {
    return { ok: false, msg: "商品代码不能为空", code: 0 };
  }

  const cleanRequestNo = input.requestNo.trim();
  if (cleanRequestNo && !/^[A-Za-z0-9._:-]{1,64}$/.test(cleanRequestNo)) {
    return { ok: false, msg: "请求号（request_no）格式不正确", code: 0 };
  }

  const channelPrefix = input.channelPrefix ?? "acg_shared";
  const clientRequestId = cleanRequestNo
    ? `${channelPrefix}:${input.appId}:${cleanRequestNo}`.slice(0, 120)
    : `${channelPrefix}:${input.appId}:${Date.now()}:${randomInt(100000, 999999)}`;

  // 1. Idempotency fast-path: never double-charge an existing request_no
  if (cleanRequestNo) {
    const { data: existingOrder } = await service
      .from("orders")
      .select("id,order_no,status,payment_status,delivery_type,shipping_address,total_amount")
      .eq("user_id", input.userId)
      .eq("client_request_id", clientRequestId)
      .maybeSingle();

    if (existingOrder) {
      return buildExistingOrderTradeResponse(
        service,
        existingOrder as Record<string, unknown>,
        cleanCode
      );
    }
  }

  // 2. Resolve eligible product & SKU (automatic + controlled shipping/manual forms)
  const allowManualAndShipping = input.allowManualAndShipping !== false;
  const product = await resolveAcgProductByCode(service, cleanCode, {
    includeManualAndShipping: allowManualAndShipping,
    pricingConfig: input.pricingConfig ?? null,
  });
  if (!product) {
    return { ok: false, msg: "商品不存在、已下架或未开放 API 对接", code: 0 };
  }

  const selected = resolveSelectedSku(product, input.race);
  if (!selected.ok) {
    return { ok: false, msg: selected.msg, code: 0 };
  }

  const isManualOrShipping = selected.normalizedDeliveryType !== "automatic";
  if (isManualOrShipping && (!allowManualAndShipping || !selected.manualFormSpec)) {
    return { ok: false, msg: "该商品当前暂未开放 API 下单对接", code: 0 };
  }

  if (isManualOrShipping && num > MANUAL_FORM_MAX_ORDER_QUANTITY) {
    return {
      ok: false,
      msg: `实体卡/人工代充商品单笔限购 ${MANUAL_FORM_MAX_ORDER_QUANTITY} 件`,
      code: 0,
    };
  }

  let validatedForm: ReturnType<typeof extractAndValidateManualOrderForm> | null = null;
  if (isManualOrShipping && selected.manualFormSpec) {
    validatedForm = extractAndValidateManualOrderForm(
      selected.manualFormSpec,
      input.formInput ?? null,
      input.contact
    );
    if (!validatedForm.ok) {
      return { ok: false, msg: validatedForm.error, code: 0 };
    }
  }

  const retailUnitPrice = roundMoney(selected.retailUnitPrice || selected.unitPrice);
  const finalUnitPrice = roundMoney(selected.unitPrice);
  const subtotalAmount = roundMoney(retailUnitPrice * num);
  const totalAmount = roundMoney(finalUnitPrice * num);
  const discountAmount = roundMoney(Math.max(0, subtotalAmount - totalAmount));
  if (totalAmount <= 0) {
    return { ok: false, msg: "商品价格配置异常", code: 0 };
  }

  if (input.balance < totalAmount) {
    return {
      ok: false,
      msg: `账户余额不足（需 ¥${totalAmount.toFixed(2)}，当前 ¥${input.balance.toFixed(2)}）`,
      code: 0,
    };
  }

  if (isManualOrShipping) {
    if (selected.stock < num) {
      return { ok: false, msg: `库存不足（当前可售 ${selected.stock} 件）`, code: 0 };
    }
  } else {
    if (!selected.isSupplierAuto && selected.localStock < num) {
      return { ok: false, msg: `库存不足（当前可售 ${selected.localStock} 件）`, code: 0 };
    }
    if (selected.isSupplierAuto && Math.max(selected.localStock, selected.stock) < num) {
      return { ok: false, msg: `库存不足（当前可售 ${Math.max(selected.localStock, selected.stock)} 件）`, code: 0 };
    }

    const supplierPreflight = await verifySupplierOrderFulfillmentReadiness(service, {
      productId: product.productId,
      skuId: selected.skuId,
      quantity: num,
    });
    if (!supplierPreflight.ok) {
      return { ok: false, msg: supplierPreflight.message, code: 0 };
    }

    try {
      await authorizeBitrefillStorefrontOrder({
        userId: input.userId,
        productId: product.productId,
        skuId: selected.skuId,
        quantity: num,
        clientRequestId,
      });
    } catch {
      return { ok: false, msg: "该商品当前暂不可对接购买", code: 0 };
    }
  }

  // 3. Create order (unique index on (user_id, client_request_id) prevents concurrent duplicates)
  let orderId = "";
  let orderNo = "";
  const expiresAtIso = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  const effDeliveryType = isManualOrShipping ? selected.normalizedDeliveryType : (selected.deliveryType || "automatic");
  const validFormData = validatedForm && validatedForm.ok ? validatedForm : null;
  const customerNote = validFormData
    ? `API_SHARED:${input.appId} | ${validFormData.noteSummary}`.slice(0, 400)
    : `API_SHARED:${input.appId}${input.contact ? ` | ${input.contact.slice(0, 80)}` : ""}`;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidateNo = generateOrderNo();
    const { data: insertedOrder, error: insertErr } = await service
      .from("orders")
      .insert({
        order_no: candidateNo,
        user_id: input.userId,
        status: "pending_payment",
        payment_status: "unpaid",
        subtotal: subtotalAmount,
        discount_amount: discountAmount,
        total_amount: totalAmount,
        currency: "CNY",
        customer_email: input.email,
        customer_name: validFormData?.customerName ?? null,
        customer_phone: validFormData?.customerPhone ?? null,
        shipping_address: validFormData?.shippingAddress ?? null,
        customer_note: customerNote,
        delivery_type: effDeliveryType,
        payment_method: "balance",
        client_request_id: clientRequestId,
        payment_expires_at: expiresAtIso,
      })
      .select("id,order_no")
      .single();

    if (!insertErr && insertedOrder) {
      orderId = String((insertedOrder as { id: string }).id);
      orderNo = String((insertedOrder as { order_no: string }).order_no);
      break;
    }

    if (String((insertErr as { code?: string })?.code ?? "") === "23505") {
      const { data: existing } = await service
        .from("orders")
        .select("id,order_no,status,payment_status,delivery_type,shipping_address,total_amount")
        .eq("user_id", input.userId)
        .eq("client_request_id", clientRequestId)
        .maybeSingle();
      if (existing) {
        return buildExistingOrderTradeResponse(
          service,
          existing as Record<string, unknown>,
          cleanCode
        );
      }
      continue;
    }

    return { ok: false, msg: "创建订单失败，请稍后重试", code: 0 };
  }

  if (!orderId) {
    return { ok: false, msg: "生成订单号失败，请稍后重试", code: 0 };
  }

  const productSnapshot: Record<string, unknown> = {
    id: product.productId,
    name: product.name,
    price: finalUnitPrice,
    retail_price: retailUnitPrice,
    agent_discount_applied: discountAmount > 0,
    currency: "CNY",
    delivery_type: effDeliveryType,
    sku_id: selected.skuId,
    sku_title: selected.raceName,
    source: "acg_shared_v3",
  };
  if (selected.supplierBinding) {
    productSnapshot.supplier_binding = selected.supplierBinding;
  }
  if (validFormData) {
    productSnapshot.buyer_form = validFormData.normalizedForm;
  }

  const { data: insertedItem, error: itemErr } = await service
    .from("order_items")
    .insert({
      order_id: orderId,
      product_id: product.productId,
      sku_id: selected.skuId,
      sku_title: selected.raceName,
      product_name: product.name,
      category_name: product.categoryName,
      unit_price: selected.unitPrice,
      quantity: num,
      line_total: totalAmount,
      delivery_type: effDeliveryType,
      product_snapshot: productSnapshot,
    })
    .select("id")
    .single();

  if (itemErr || !insertedItem) {
    await cancelUnpaidOrder(service, orderId, "acg_shared order_items insert failed");
    return { ok: false, msg: "订单明细写入失败，请稍后重试", code: 0 };
  }

  const orderItemId = String((insertedItem as { id: string }).id);
  await service.from("order_status_logs").insert({
    order_id: orderId,
    from_status: null,
    to_status: "pending_payment",
    operator_id: input.userId,
    operator_type: "user",
    note: `API shared order created (${input.appId})`,
  });

  if (selected.supplierBinding?.supplier === "bitrefill") {
    await freezeBitrefillOrderBinding(service, {
      orderId,
      productId: product.productId,
      skuId: selected.skuId,
    });
  }

  // 4. Reserve stock atomically BEFORE deducting balance
  let reservedInventoryIds: string[] = [];
  let supplierStockDecremented = false;

  if (isManualOrShipping) {
    const decOk = await decrementSupplierStockCas(service, product.productId, selected.skuId, num);
    if (!decOk) {
      await cancelUnpaidOrder(service, orderId, "acg_shared insufficient manual/shipping stock");
      return { ok: false, msg: "库存不足", code: 0 };
    }
    supplierStockDecremented = true;
  } else if (!selected.isSupplierAuto) {
    const resv = await reserveLocalInventoryCas(service, {
      productId: product.productId,
      skuId: selected.skuId,
      quantity: num,
      orderId,
      orderItemId,
      userId: input.userId,
    });
    reservedInventoryIds = resv.reservedIds;
    if (!resv.ok) {
      await releaseReservedInventory(service, orderId, reservedInventoryIds);
      await cancelUnpaidOrder(service, orderId, "acg_shared insufficient local inventory");
      return { ok: false, msg: "库存不足", code: 0 };
    }
  } else if (selected.localStock >= num) {
    // Prefer local inventory if fully available
    const resv = await reserveLocalInventoryCas(service, {
      productId: product.productId,
      skuId: selected.skuId,
      quantity: num,
      orderId,
      orderItemId,
      userId: input.userId,
    });
    reservedInventoryIds = resv.reservedIds;
    if (!resv.ok) {
      await releaseReservedInventory(service, orderId, reservedInventoryIds);
      reservedInventoryIds = [];
      const decOk = await decrementSupplierStockCas(service, product.productId, selected.skuId, num);
      if (!decOk) {
        await cancelUnpaidOrder(service, orderId, "acg_shared insufficient supplier stock");
        return { ok: false, msg: "库存不足", code: 0 };
      }
      supplierStockDecremented = true;
    }
  } else {
    const decOk = await decrementSupplierStockCas(service, product.productId, selected.skuId, num);
    if (!decOk) {
      await cancelUnpaidOrder(service, orderId, "acg_shared insufficient supplier stock");
      return { ok: false, msg: "库存不足", code: 0 };
    }
    supplierStockDecremented = true;
  }

  if (selected.skuId) {
    await syncSharedSkuCodeInventory(service, [selected.skuId]).catch(() => undefined);
  }

  // 5. Canonical balance payment + automatic delivery
  let deliveryError: string | undefined;
  try {
    const payResult = await payOrderWithBalance(
      { orderId, userId: input.userId, clientRequestId },
      service
    );
    deliveryError = payResult.deliveryError;
  } catch (paymentError) {
    if (reservedInventoryIds.length > 0) {
      await releaseReservedInventory(service, orderId, reservedInventoryIds);
    }
    if (supplierStockDecremented) {
      await restoreSupplierStockCas(service, product.productId, selected.skuId, num);
    }
    if (selected.skuId) {
      await syncSharedSkuCodeInventory(service, [selected.skuId]).catch(() => undefined);
    }
    await cancelUnpaidOrder(service, orderId, "acg_shared balance payment failed");
    const failure = classifyBalancePaymentFailure(paymentError);
    return { ok: false, msg: failure.message || "账户余额不足或扣款失败", code: 0 };
  }

  // 6. Inspect post-payment delivery outcome & auto-refund deterministic failures
  const { data: refreshedOrder } = await service
    .from("orders")
    .select("status,payment_status,refund_status,refunded_amount,total_amount")
    .eq("id", orderId)
    .maybeSingle();

  const finalStatus = String((refreshedOrder as { status?: string } | null)?.status ?? "").toLowerCase();
  const finalPayStatus = String((refreshedOrder as { payment_status?: string } | null)?.payment_status ?? "").toLowerCase();
  const alreadyRefunded =
    finalStatus === "refunded" ||
    finalPayStatus === "refunded" ||
    String((refreshedOrder as { refund_status?: string } | null)?.refund_status ?? "").toLowerCase() === "refunded";

  if (alreadyRefunded) {
    return {
      ok: false,
      msg: `当前商品暂时缺货，实付 ¥${totalAmount.toFixed(2)} 已自动全额退回您的站内余额`,
      code: 0,
    };
  }

  // Controlled shipping/manual orders MUST NOT enter automatic-delivery failure refund!
  // They stay paid and enter the admin manual/logistics fulfillment queue.
  if (isManualOrShipping) {
    const afterProduct = await resolveAcgProductByCode(service, cleanCode);
    const afterSel = afterProduct ? resolveSelectedSku(afterProduct, input.race) : null;
    const remainingStock = afterSel && afterSel.ok ? afterSel.stock : Math.max(0, selected.stock - num);
    const isShipping = selected.normalizedDeliveryType === "shipping";
    return {
      ok: true,
      data: {
        tradeNo: orderNo,
        amount: totalAmount,
        secret: isShipping
          ? "订单已支付，已进入实体卡物流发货队列，发货后将通过查单与 Webhook 回传快递单号"
          : "订单已支付，已进入人工处理队列，完成后将通过查单与 Webhook 回传交付结果",
        url: null,
        stock: remainingStock,
        delivery_status: 0,
        delivery_type: selected.normalizedDeliveryType,
        logistics: null,
        leave_message: isShipping
          ? "实体手机卡人工安排快递发出，请通过查单接口或 Webhook 获取物流单号。"
          : "人工处理完成后将通过查单接口与 Webhook 推送结果。",
      },
    };
  }

  await ensureTgCodeProxiesForOrder(service, orderId).catch(() => undefined);
  const { deliveredCount, secretText } = await loadSanitizedSecretsForOrder(service, orderId);
  const isDeliveredOrder =
    deliveredCount > 0 || finalStatus === "delivered" || finalStatus === "completed";
  if (isDeliveredOrder) {
    if (!secretText) {
      return {
        ok: false,
        msg: `订单 ${orderNo} 已发货，但交付内容暂无法自动展示，请勿重复下单并联系客服核实`,
        code: 0,
      };
    }

    const afterProduct = await resolveAcgProductByCode(service, cleanCode);
    const afterSel = afterProduct ? resolveSelectedSku(afterProduct, input.race) : null;
    const remainingStock = afterSel && afterSel.ok ? afterSel.stock : Math.max(0, selected.stock - num);

    if (input.onDelivered) {
      try {
        input.onDelivered({ orderId, orderNo });
      } catch {
        // Non-blocking notification hook
      }
    }

    return {
      ok: true,
      data: {
        tradeNo: orderNo,
        amount: totalAmount,
        secret: secretText,
        url: null,
        stock: remainingStock,
        delivery_status: 1,
        leave_message: "",
      },
    };
  }

  // Check for uncertain supplier procurement outcome — NEVER auto-refund uncertain orders!
  const { data: sfrRows } = await service
    .from("supplier_fulfillment_requests")
    .select("status")
    .eq("order_id", orderId);

  const hasUncertain = ((sfrRows ?? []) as Array<{ status?: string }>).some((r) => {
    const st = String(r.status ?? "").toLowerCase();
    return st === "uncertain" || st === "submitted" || st === "processing";
  });

  if (hasUncertain) {
    return {
      ok: false,
      msg: `订单 ${orderNo} 采购结果确认中，暂勿重复下单，请稍后使用查询接口核对状态或联系客服`,
      code: 0,
    };
  }

  // Deterministic delivery failure after charge -> auto-refund full amount to agent balance
  const refundRes = await autoRefundOrderToBalance(service, {
    orderId,
    amount: totalAmount,
    requestId: `acg-shared-fail:${orderId}`,
    reason: `异次元 API 自动发货失败自动全额退回余额（${deliveryError || "未能获取交付内容"}）`,
    userVisibleNote: `自动发货未完成，实付 ¥${totalAmount.toFixed(2)} 已自动全额退回您的站内余额`,
  });

  if (refundRes.ok) {
    if (reservedInventoryIds.length > 0) {
      await releaseReservedInventory(service, orderId, reservedInventoryIds);
    }
    if (supplierStockDecremented) {
      await restoreSupplierStockCas(service, product.productId, selected.skuId, num);
    }
    if (selected.skuId) {
      await syncSharedSkuCodeInventory(service, [selected.skuId]).catch(() => undefined);
    }
    if (input.onRefunded) {
      try {
        input.onRefunded({
          orderId,
          orderNo,
          amount: totalAmount,
          reason: `自动发货失败已全额退回余额（${deliveryError || "未能获取交付内容"}）`,
        });
      } catch {
        // Non-blocking notification hook
      }
    }
    return {
      ok: false,
      msg: `自动发货失败，实付 ¥${totalAmount.toFixed(2)} 已自动全额退回您的站内余额`,
      code: 0,
    };
  }

  return {
    ok: false,
    msg: deliveryError || `订单 ${orderNo} 自动发货暂未完成，已转人工处理，请联系客服`,
    code: 0,
  };
}

async function formatSharedOrderPayload(
  service: SupabaseClient,
  order: Record<string, unknown>,
  includeFound: boolean
): Promise<Record<string, unknown>> {
  const orderId = String(order.id ?? "");
  const orderNo = String(order.order_no ?? "");
  const paymentStatus = String(order.payment_status ?? "").toLowerCase();
  const statusStr = String(order.status ?? "").toLowerCase();
  const deliveryType = String(order.delivery_type ?? "automatic").toLowerCase();
  const isRefunded = statusStr === "refunded" || paymentStatus === "refunded";
  const isPaid = !isRefunded && (paymentStatus === "paid" || paymentStatus === "partially_refunded");
  const { deliveredCount, secretText } = isPaid
    ? await loadSanitizedSecretsForOrder(service, orderId)
    : { deliveredCount: 0, secretText: "" };

  const clientReq = String(order.client_request_id ?? "");
  const requestNo = clientReq.startsWith("acg_shared:")
    ? clientReq.split(":").slice(2).join(":")
    : clientReq;

  const isDelivered = !isRefunded && (deliveredCount > 0 || statusStr === "delivered" || statusStr === "completed");
  const logistics = isDelivered ? sanitizeB2bLogistics(order.shipping_address) : null;
  const effectiveSecret = secretText || formatLogisticsSecretText(logistics);
  const payload: Record<string, unknown> = {
    secret: isDelivered ? effectiveSecret || null : null,
    widget: null,
    status: isRefunded ? 2 : isPaid ? 1 : 0,
    delivery_status: isDelivered ? 1 : 0,
    delivery_type: deliveryType,
    refunded: isRefunded,
    logistics,
    request_no: requestNo,
    files: null,
  };

  if (includeFound) {
    return {
      found: true,
      trade_no: orderNo,
      ...payload,
    };
  }
  return payload;
}

export async function querySharedOrderByTradeNo(
  service: SupabaseClient,
  userId: string,
  tradeNo: string
): Promise<Record<string, unknown> | null> {
  const clean = tradeNo.trim();
  if (!clean || clean.length > 80 || !/^[A-Za-z0-9._:-]+$/.test(clean)) {
    return null;
  }

  let { data: order } = await service
    .from("orders")
    .select("id,order_no,status,payment_status,delivery_type,shipping_address,client_request_id")
    .eq("order_no", clean)
    .eq("user_id", userId)
    .maybeSingle();

  if (!order && clean.toUpperCase() !== clean) {
    const upperRes = await service
      .from("orders")
      .select("id,order_no,status,payment_status,delivery_type,shipping_address,client_request_id")
      .eq("order_no", clean.toUpperCase())
      .eq("user_id", userId)
      .maybeSingle();
    order = upperRes.data;
  }

  if (!order) return null;
  return formatSharedOrderPayload(service, order as Record<string, unknown>, false);
}

export async function querySharedOrderByRequestNo(
  service: SupabaseClient,
  userId: string,
  appId: string,
  requestNo: string
): Promise<Record<string, unknown>> {
  const clean = requestNo.trim();
  if (!clean || !/^[A-Za-z0-9._:-]{1,64}$/.test(clean)) {
    return { found: false };
  }

  const clientRequestId = `acg_shared:${appId}:${clean}`.slice(0, 120);
  const { data: order } = await service
    .from("orders")
    .select("id,order_no,status,payment_status,delivery_type,shipping_address,client_request_id")
    .eq("client_request_id", clientRequestId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!order) {
    return { found: false };
  }
  return formatSharedOrderPayload(service, order as Record<string, unknown>, true);
}
