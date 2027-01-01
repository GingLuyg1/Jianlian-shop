function asRecord(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function parseNonNegativeMoney(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Number(n.toFixed(4)) : null;
}

export function extractTigeraccDeliveryContent(raw) {
  const root = asRecord(raw);
  const order = Object.keys(asRecord(root.order)).length > 0 ? asRecord(root.order) : root;
  const fulfillment = asRecord(order.fulfillment ?? root.fulfillment);

  const directTexts = [
    fulfillment.payload,
    fulfillment.delivery_content,
    fulfillment.content,
    order.delivery_content,
    order.fulfillment_payload,
  ];
  for (const val of directTexts) {
    if (typeof val === "string" && val.trim()) return val.trim();
  }

  const listCandidates = [
    fulfillment.cards,
    fulfillment.codes,
    fulfillment.items,
    order.cards,
    order.codes,
    root.cards,
  ];
  for (const list of listCandidates) {
    if (Array.isArray(list)) {
      const lines = list
        .map((entry) => {
          if (typeof entry === "string") return entry.trim();
          const obj = asRecord(entry);
          const candidate = obj.content ?? obj.card ?? obj.code ?? obj.payload ?? obj.value ?? obj.secret;
          return typeof candidate === "string" ? candidate.trim() : "";
        })
        .filter(Boolean);
      if (lines.length > 0) return lines.join("\n");
    }
  }

  const deliveryData = asRecord(fulfillment.delivery_data ?? order.delivery_data);
  if (Object.keys(deliveryData).length > 0) {
    const lines = Object.entries(deliveryData)
      .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "")
      .map(([k, v]) => `${k}: ${String(v).trim()}`);
    if (lines.length > 0) return lines.join("\n");
  }

  return null;
}

export function extractTigeraccOrderMeta(raw) {
  const root = asRecord(raw);
  const order = Object.keys(asRecord(root.order)).length > 0 ? asRecord(root.order) : root;
  const orderId = order.order_id ?? order.id ?? root.order_id ?? root.id;
  const status = String(order.status ?? root.status ?? "").trim().toLowerCase();

  const orderItems = Array.isArray(order.items) ? order.items : Array.isArray(root.items) ? root.items : [];
  const firstItem = asRecord(orderItems[0]);

  const priceCandidates = [
    order.total_amount,
    order.total_price,
    order.paid_amount,
    order.amount,
    root.total_amount,
    root.total_price,
    root.amount,
    firstItem.total_price,
    firstItem.unit_price,
  ];

  let totalPrice = null;
  for (const candidate of priceCandidates) {
    const parsed = parseNonNegativeMoney(candidate);
    if (parsed !== null) {
      totalPrice = parsed;
      break;
    }
  }

  return {
    upstreamOrderId:
      orderId !== null && orderId !== undefined && String(orderId).trim() ? String(orderId).trim() : null,
    status,
    totalPrice,
    content: extractTigeraccDeliveryContent(root),
  };
}

export function mergeTigeraccOrderMeta(previous, polled) {
  return {
    upstreamOrderId: polled.upstreamOrderId ?? previous.upstreamOrderId ?? null,
    status: polled.status || previous.status || "",
    totalPrice: polled.totalPrice !== null ? polled.totalPrice : previous.totalPrice,
    content: polled.content ?? previous.content ?? null,
  };
}
