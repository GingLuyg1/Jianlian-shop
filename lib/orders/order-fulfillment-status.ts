import type { OrderDeliveryRecord, OrderItemRecord } from "./order-types";

export const ORDER_ITEM_DELIVERY_TYPES = [
  "auto_delivery",
  "manual_delivery",
  "service",
  "physical",
] as const;

export const ORDER_ITEM_DELIVERY_STATUSES = [
  "pending",
  "processing",
  "delivered",
  "failed",
  "not_required",
  "cancelled",
] as const;

export const ORDER_FULFILLMENT_STATUSES = [
  "pending",
  "partially_delivered",
  "processing",
  "delivered",
  "delivery_failed",
] as const;

export type OrderItemDeliveryType = (typeof ORDER_ITEM_DELIVERY_TYPES)[number];
export type OrderItemDeliveryStatus = (typeof ORDER_ITEM_DELIVERY_STATUSES)[number];
export type OrderFulfillmentStatus = (typeof ORDER_FULFILLMENT_STATUSES)[number];

export type FulfillmentItemSummary = {
  itemId: string;
  productName: string;
  quantity: number;
  deliveryType: OrderItemDeliveryType;
  deliveryStatus: OrderItemDeliveryStatus;
  deliveredQuantity: number;
  pendingQuantity: number;
  deliveredAt: string | null;
  failureReason: string | null;
};

const legacyAutoTypes = new Set(["automatic", "auto", "card", "account", "digital", "auto_delivery"]);
const legacyManualTypes = new Set(["manual", "manual_delivery"]);
const legacyPhysicalTypes = new Set(["shipping", "physical"]);
const legacyServiceTypes = new Set(["service", "none", "not_required"]);

export function normalizeOrderItemDeliveryType(value: unknown): OrderItemDeliveryType {
  const text = typeof value === "string" ? value : "";
  if (legacyAutoTypes.has(text)) return "auto_delivery";
  if (legacyPhysicalTypes.has(text)) return "physical";
  if (legacyServiceTypes.has(text)) return "service";
  if (legacyManualTypes.has(text)) return "manual_delivery";
  return "manual_delivery";
}

export function normalizeOrderItemDeliveryStatus(value: unknown, deliveryType?: unknown): OrderItemDeliveryStatus {
  const text = typeof value === "string" ? value : "";
  if (ORDER_ITEM_DELIVERY_STATUSES.includes(text as OrderItemDeliveryStatus)) {
    return text as OrderItemDeliveryStatus;
  }
  const type = normalizeOrderItemDeliveryType(deliveryType);
  if (type === "service") return "not_required";
  if (type === "physical") return "processing";
  return "pending";
}

export function getOrderItemDeliveryTypeLabel(value: unknown) {
  const labels: Record<OrderItemDeliveryType, string> = {
    auto_delivery: "自动发货",
    manual_delivery: "人工交付",
    service: "无需交付",
    physical: "物流处理",
  };
  return labels[normalizeOrderItemDeliveryType(value)];
}

export function getOrderItemDeliveryStatusLabel(value: unknown, deliveryType?: unknown) {
  const labels: Record<OrderItemDeliveryStatus, string> = {
    pending: "处理中",
    processing: "处理中",
    delivered: "已完成",
    failed: "交付失败",
    not_required: "无需交付",
    cancelled: "已取消",
  };
  return labels[normalizeOrderItemDeliveryStatus(value, deliveryType)];
}

export function getOrderFulfillmentStatusLabel(value: unknown) {
  const labels: Record<OrderFulfillmentStatus, string> = {
    pending: "处理中",
    partially_delivered: "部分已完成",
    processing: "处理中",
    delivered: "已完成",
    delivery_failed: "交付异常",
  };
  return labels[ORDER_FULFILLMENT_STATUSES.includes(value as OrderFulfillmentStatus) ? value as OrderFulfillmentStatus : "pending"];
}

export function summarizeFulfillmentItems(
  items: OrderItemRecord[] = [],
  deliveries: OrderDeliveryRecord[] = []
): FulfillmentItemSummary[] {
  return items.map((item) => {
    const quantity = Math.max(1, Number(item.quantity || 1));
    const deliveryType = normalizeOrderItemDeliveryType(item.delivery_type);
    const itemDeliveries = deliveries.filter((delivery) => delivery.order_item_id === item.id);
    const deliveredRows = itemDeliveries.filter((delivery) => delivery.delivery_status === "delivered");
    const failedRow = itemDeliveries.find((delivery) => delivery.delivery_status === "failed");
    const fallbackStatus = normalizeOrderItemDeliveryStatus(item.delivery_status, deliveryType);
    const rawItemDelivered = Number(item.delivered_quantity ?? 0);
    const itemDeliveredQty = Number.isFinite(rawItemDelivered) && rawItemDelivered > 0 ? rawItemDelivered : 0;
    // A single merged supplier/manual delivery row can fulfill quantity > 1 (e.g. 30 cards in 1 row).
    // Never let deliveredRows.length === 1 override a larger order_items.delivered_quantity,
    // and only apply the legacy delivered fallback when at least one delivered row exists and none are pending/processing.
    const hasInProgressDelivery = itemDeliveries.some(
      (delivery) => delivery.delivery_status === "pending" || delivery.delivery_status === "processing"
    );
    const mergedDeliveredFallback =
      fallbackStatus === "delivered" &&
      !failedRow &&
      itemDeliveredQty === 0 &&
      deliveredRows.length > 0 &&
      !hasInProgressDelivery
        ? quantity
        : 0;
    const deliveredQuantity = deliveryType === "service"
      ? quantity
      : Math.min(quantity, Math.max(itemDeliveredQty, deliveredRows.length, mergedDeliveredFallback));
    const deliveryStatus = failedRow
      ? "failed"
      : deliveryType === "service"
        ? "not_required"
        : deliveredQuantity >= quantity
          ? "delivered"
          : fallbackStatus;
    const lastDelivery = deliveredRows[0] ?? itemDeliveries[0];

    return {
      itemId: item.id,
      productName: item.product_name,
      quantity,
      deliveryType,
      deliveryStatus,
      deliveredQuantity,
      pendingQuantity: Math.max(quantity - deliveredQuantity, 0),
      deliveredAt: item.delivery_completed_at ?? lastDelivery?.delivered_at ?? null,
      failureReason: item.delivery_failure_reason ?? failedRow?.failure_reason ?? null,
    };
  });
}

export function computeOrderFulfillmentStatus(summaries: FulfillmentItemSummary[]): OrderFulfillmentStatus {
  if (summaries.length === 0) return "pending";
  const complete = summaries.filter((item) => item.deliveryStatus === "delivered" || item.deliveryStatus === "not_required").length;
  const failed = summaries.some((item) => item.deliveryStatus === "failed");
  const processing = summaries.some((item) => item.deliveryStatus === "processing");
  const pending = summaries.some((item) => item.deliveryStatus === "pending");

  if (complete === summaries.length) return "delivered";
  if (failed && complete === 0 && !pending && !processing) return "delivery_failed";
  if (failed && complete > 0) return "partially_delivered";
  if (complete > 0) return "partially_delivered";
  if (processing || failed) return "processing";
  return "pending";
}
