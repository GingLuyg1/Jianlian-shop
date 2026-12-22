/**
 * White-label Official Digital Receipt builder & plain-text formatter.
 *
 * Pure module consuming already-authorized order data (customer order detail,
 * verified order-query result, or admin order drawer). Never exposes upstream
 * supplier names, supplier order numbers, cost prices, or plaintext redemption
 * codes/PINs.
 */

import { toPublicMerchantSku } from "../products/public-slug.mjs";

export const RECEIPT_MERCHANT = Object.freeze({
  name: "Jianlian Digital",
  website: "https://www.jianlian.shop",
  supportEmail: "Xilu@jianlian.shop",
});

const UPSTREAM_LEAK_RE =
  /\b(?:bitrefill|5sim|fivesim|fivemail|5mail|kuajingzy|didipifa|xingxuan|hanfolk|daju|wesub|bfr)\b|星选(?:\s*AI)?|[滴嘀]{2}批发|跨境资源|大橘/gi;

const ELIGIBLE_PAYMENT_STATUSES = new Set(["paid", "partially_refunded", "refunded"]);
const INELIGIBLE_ORDER_STATUSES = new Set(["pending_payment", "cancelled", "expired"]);

const BRAND_RULES = [
  { re: /google\s*play|谷歌\s*play|google-play/i, label: "Google Play Gift Card", isGiftCard: true },
  {
    re: /(?:apple|itunes|app\s*store|苹果).*(?:礼品卡|充值卡|gift\s*card)|(?:itunes|apple-gift|app-store)/i,
    label: "Apple App Store & iTunes Gift Card",
    isGiftCard: true,
  },
  { re: /steam/i, label: "Steam Wallet Gift Card", isGiftCard: true },
  { re: /playstation|\bpsn\b/i, label: "PlayStation Store Gift Card", isGiftCard: true },
  { re: /xbox|game\s*pass/i, label: "Xbox / Microsoft Gift Card", isGiftCard: true },
  { re: /nintendo|任天堂|eshop/i, label: "Nintendo eShop Gift Card", isGiftCard: true },
  { re: /amazon|亚马逊/i, label: "Amazon Gift Card", isGiftCard: true },
  { re: /netflix|奈飞/i, label: "Netflix Gift Card", isGiftCard: true },
  { re: /airbnb|爱彼迎/i, label: "Airbnb Gift Card", isGiftCard: true },
  { re: /minecraft|我的世界|minecoin/i, label: "Minecraft Gift Card", isGiftCard: true },
  { re: /blizzard|battle\.?net|暴雪|战网/i, label: "Blizzard Battle.net Gift Card", isGiftCard: true },
  { re: /twitch/i, label: "Twitch Gift Card", isGiftCard: true },
  { re: /apple\s*id|苹果\s*id/i, label: "Apple ID Digital Account", isGiftCard: false },
  { re: /chatgpt|openai/i, label: "ChatGPT Digital Membership", isGiftCard: false },
  { re: /claude/i, label: "Claude Digital Membership", isGiftCard: false },
  { re: /gemini/i, label: "Google Gemini Digital Membership", isGiftCard: false },
  { re: /grok/i, label: "Grok Digital Membership", isGiftCard: false },
  { re: /global-sms-verification|temp-phone|全球接码|临时号码/i, label: "Global SMS Verification Service", isGiftCard: false },
  { re: /api-otp|接码邮箱/i, label: "API Email Verification Service", isGiftCard: false },
  { re: /giffgaff|sim\s*卡|esim|话费充值/i, label: "International SIM / Top-Up Service", isGiftCard: false },
];

const REGION_RULES = [
  { re: /美国|美区|\busa\b|\bunited[\s-]?states\b|(?:^|[\s(-])us(?:$|[\s)-])/i, label: "United States (US)" },
  { re: /日本|日区|\bjapan\b|(?:^|[\s(-])jp(?:$|[\s)-])/i, label: "Japan (JP)" },
  { re: /中国香港|香港|港区|\bhong[\s-]?kong\b|(?:^|[\s(-])hk(?:$|[\s)-])/i, label: "Hong Kong (HK)" },
  { re: /中国台湾|台湾|台区|\btaiwan\b|(?:^|[\s(-])tw(?:$|[\s)-])/i, label: "Taiwan (TW)" },
  { re: /英国|英区|\bunited[\s-]?kingdom\b|\buk\b|(?:^|[\s(-])gb(?:$|[\s)-])/i, label: "United Kingdom (UK)" },
  { re: /土耳其|土区|\bturkey\b|\bturkiye\b|(?:^|[\s(-])tr(?:$|[\s)-])/i, label: "Turkey (TR)" },
  { re: /新加坡|\bsingapore\b|(?:^|[\s(-])sg(?:$|[\s)-])/i, label: "Singapore (SG)" },
  { re: /韩国|韩区|\bkorea\b|(?:^|[\s(-])kr(?:$|[\s)-])/i, label: "South Korea (KR)" },
  { re: /德国|\bgermany\b|(?:^|[\s(-])de(?:$|[\s)-])/i, label: "Germany (DE)" },
  { re: /法国|\bfrance\b|(?:^|[\s(-])fr(?:$|[\s)-])/i, label: "France (FR)" },
  { re: /加拿大|\bcanada\b|(?:^|[\s(-])ca(?:$|[\s)-])/i, label: "Canada (CA)" },
  { re: /澳大利亚|澳洲|\baustralia\b|(?:^|[\s(-])au(?:$|[\s)-])/i, label: "Australia (AU)" },
  { re: /新西兰|\bnew[\s-]?zealand\b|(?:^|[\s(-])nz(?:$|[\s)-])/i, label: "New Zealand (NZ)" },
  { re: /巴西|\bbrazil\b|(?:^|[\s(-])br(?:$|[\s)-])/i, label: "Brazil (BR)" },
  { re: /墨西哥|\bmexico\b|(?:^|[\s(-])mx(?:$|[\s)-])/i, label: "Mexico (MX)" },
  { re: /印度尼西亚|印尼|\bindonesia\b|(?:^|[\s(-])id(?:$|[\s)-])/i, label: "Indonesia (ID)" },
  { re: /印度|\bindia\b|(?:^|[\s(-])in(?:$|[\s)-])/i, label: "India (IN)" },
  { re: /马来西亚|\bmalaysia\b|(?:^|[\s(-])my(?:$|[\s)-])/i, label: "Malaysia (MY)" },
  { re: /泰国|\bthailand\b|(?:^|[\s(-])th(?:$|[\s)-])/i, label: "Thailand (TH)" },
  { re: /越南|\bvietnam\b|(?:^|[\s(-])vn(?:$|[\s)-])/i, label: "Vietnam (VN)" },
  { re: /西班牙|\bspain\b|(?:^|[\s(-])es(?:$|[\s)-])/i, label: "Spain (ES)" },
  { re: /意大利|\bitaly\b|(?:^|[\s(-])it(?:$|[\s)-])/i, label: "Italy (IT)" },
  { re: /荷兰|\bnetherlands\b|(?:^|[\s(-])nl(?:$|[\s)-])/i, label: "Netherlands (NL)" },
  { re: /波兰|\bpoland\b|(?:^|[\s(-])pl(?:$|[\s)-])/i, label: "Poland (PL)" },
  { re: /瑞士|\bswitzerland\b|(?:^|[\s(-])ch(?:$|[\s)-])/i, label: "Switzerland (CH)" },
  { re: /欧洲|欧服|\beurope\b|(?:^|[\s(-])eu(?:$|[\s)-])/i, label: "Europe (EU)" },
  { re: /全球|国际|\bglobal\b|\binternational\b/i, label: "Global" },
];

const DENOMINATION_CODE_RE =
  /\b(\d+(?:,\d{3})*(?:\.\d+)?)\s*(USD|JPY|EUR|GBP|HKD|TWD|SGD|KRW|TRY|CAD|AUD|NZD|BRL|MXN|INR|IDR|THB|MYR|VND|PLN|CHF|AED|SAR|ZAR)\b/i;
const DENOMINATION_SYMBOL_RE = /([$€£¥₺₹])\s*(\d+(?:,\d{3})*(?:\.\d+)?)/;
const DENOMINATION_ZH_RE = /(\d+(?:,\d{3})*(?:\.\d+)?)\s*(美元|美金|日元|日圆|欧元|英镑|港币|港元|新台币|台币|新元|新加坡元|韩元|里拉|加元|澳元|卢比)/;

const ZH_CURRENCY_MAP = Object.freeze({
  美元: "USD",
  美金: "USD",
  日元: "JPY",
  日圆: "JPY",
  欧元: "EUR",
  英镑: "GBP",
  港币: "HKD",
  港元: "HKD",
  新台币: "TWD",
  台币: "TWD",
  新元: "SGD",
  新加坡元: "SGD",
  韩元: "KRW",
  里拉: "TRY",
  加元: "CAD",
  澳元: "AUD",
  卢比: "INR",
});

const SYMBOL_CURRENCY_MAP = Object.freeze({
  $: "USD",
  "€": "EUR",
  "£": "GBP",
  "₺": "TRY",
  "₹": "INR",
});

/**
 * Escapes HTML special characters so untrusted strings can never inject markup.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function escapeReceiptHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripUpstreamMentions(text) {
  return String(text ?? "")
    .replace(UPSTREAM_LEAK_RE, "")
    .replace(/\s*[（(]\s*g_(?:api|account)_[a-z0-9_-]+\s*[)）]\s*/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function toMoneyNumber(value) {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100) / 100;
}

/**
 * Formats an ISO or Date timestamp into `YYYY-MM-DD HH:mm:ss UTC`.
 *
 * @param {string | Date | null | undefined} value
 * @returns {string}
 */
export function formatUtcTimestamp(value) {
  if (!value) return "N/A";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "N/A";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} UTC`;
}

function extractDenomination(text, regionLabel = "") {
  const codeMatch = text.match(DENOMINATION_CODE_RE);
  if (codeMatch) {
    return `${codeMatch[1]} ${codeMatch[2].toUpperCase()}`;
  }
  const zhMatch = text.match(DENOMINATION_ZH_RE);
  if (zhMatch) {
    const code = ZH_CURRENCY_MAP[zhMatch[2]] || "";
    return code ? `${zhMatch[1]} ${code}` : zhMatch[1];
  }
  const symMatch = text.match(DENOMINATION_SYMBOL_RE);
  if (symMatch) {
    const sym = symMatch[1];
    if (sym === "¥") {
      if (regionLabel.includes("Japan")) return `${symMatch[2]} JPY`;
      return "";
    }
    const code = SYMBOL_CURRENCY_MAP[sym] || "";
    return code ? `${symMatch[2]} ${code}` : `${sym}${symMatch[2]}`;
  }
  return "";
}

/**
 * Normalizes a Chinese or mixed product title + SKU title into a clean English
 * white-label line-item description suitable for official risk/appeal review.
 *
 * @param {string | null | undefined} productName
 * @param {string | null | undefined} [skuTitle]
 * @param {string | null | undefined} [productSlug]
 * @returns {string}
 */
export function normalizeReceiptItemNameToEnglish(productName, skuTitle = "", productSlug = "") {
  const cleanName = stripUpstreamMentions(productName);
  const cleanSku = stripUpstreamMentions(skuTitle);
  const cleanSlug = stripUpstreamMentions(productSlug);
  const combined = `${cleanName} ${cleanSku} ${cleanSlug}`.trim();

  if (!combined) return "Digital Product";

  const matchedBrand = BRAND_RULES.find((rule) => rule.re.test(combined)) ?? null;
  const matchedRegion = REGION_RULES.find((rule) => rule.re.test(combined)) ?? null;
  const denomination = extractDenomination(`${cleanSku} ${cleanName}`, matchedRegion?.label ?? "");

  if (matchedBrand) {
    const parts = [matchedBrand.label];
    if (matchedRegion) parts.push(matchedRegion.label);
    if (denomination) {
      parts.push(denomination);
    } else if (cleanSku && /^[A-Za-z0-9\s.,/+()-]{1,48}$/.test(cleanSku)) {
      parts.push(cleanSku);
    }
    return parts.join(" - ");
  }

  const baseTitle = [cleanName, cleanSku && !cleanName.includes(cleanSku) ? cleanSku : ""]
    .filter(Boolean)
    .join(" / ");
  const hasCjk = /[\u4e00-\u9fff]/.test(baseTitle);
  const suffixParts = [];
  if (matchedRegion && !baseTitle.toLowerCase().includes(matchedRegion.label.toLowerCase())) {
    suffixParts.push(matchedRegion.label);
  }
  if (denomination && !baseTitle.toUpperCase().includes(denomination.toUpperCase())) {
    suffixParts.push(denomination);
  }
  if (hasCjk) {
    suffixParts.push("Digital Product");
  }
  return suffixParts.length > 0 ? `${baseTitle} (${suffixParts.join(" · ")})` : baseTitle;
}

/**
 * Checks whether an order (either `OrderRecord` or `GuestLookupOrder`) is paid
 * and eligible to generate an Official Digital Receipt.
 *
 * @param {Record<string, any> | null | undefined} order
 * @returns {boolean}
 */
export function isOrderEligibleForWhiteLabelReceipt(order) {
  if (!order || typeof order !== "object") return false;
  const paymentStatus = String(order.payment_status ?? order.paymentStatus ?? "").trim().toLowerCase();
  const orderStatus = String(order.status ?? "").trim().toLowerCase();
  if (ELIGIBLE_PAYMENT_STATUSES.has(paymentStatus)) return true;
  if (order.paid_at && !INELIGIBLE_ORDER_STATUSES.has(orderStatus)) return true;
  return false;
}

function normalizePaymentStatusLabel(paymentStatusRaw, orderStatusRaw, refundedAmount) {
  const ps = String(paymentStatusRaw ?? "").trim().toLowerCase();
  const os = String(orderStatusRaw ?? "").trim().toLowerCase();
  if (ps === "refunded" || os === "refunded") {
    return { code: "refunded", label: "Refunded" };
  }
  if (ps === "partially_refunded" || refundedAmount > 0) {
    return { code: "partially_refunded", label: "Partially Refunded" };
  }
  return { code: "paid", label: "Paid" };
}

function normalizePaymentMethodLabel(methodRaw) {
  const m = String(methodRaw ?? "").trim().toLowerCase();
  if (!m) return "Online Payment";
  if (m.includes("alipay")) return "Alipay";
  if (m.includes("wechat") || m.includes("wxpay")) return "WeChat Pay";
  if (m === "usdt_bep20") return "USDT (BEP20)";
  if (m === "usdt_trc20") return "USDT (TRC20)";
  if (m.includes("usdt")) return "USDT";
  if (m === "balance") return "Account Balance";
  return "Online Payment";
}

function normalizeCustomerEmail(rawEmail) {
  const email = String(rawEmail ?? "").trim();
  if (!email) return "Verified Customer";
  if (/@guest\.jianlian\.shop$/i.test(email)) return "Verified Guest Customer";
  return stripUpstreamMentions(email) || "Verified Customer";
}

function normalizeDeliveryStatusInfo(order) {
  const orderStatus = String(order.status ?? "").trim().toLowerCase();
  const rawDeliveryType = String(order.delivery_type ?? order.deliveryType ?? "").trim().toLowerCase();
  const rawDeliveryStatus = String(
    order.deliveryStatus ??
      order.fulfillment_status ??
      order.order_deliveries?.find?.((d) => d?.delivery_status === "delivered")?.delivery_status ??
      order.order_deliveries?.[0]?.delivery_status ??
      order.order_items?.[0]?.delivery_status ??
      ""
  )
    .trim()
    .toLowerCase();

  const deliveredAtRaw =
    order.order_deliveries?.find?.((d) => d?.delivered_at)?.delivered_at ??
    order.deliveries?.find?.((d) => d?.deliveredAt)?.deliveredAt ??
    order.deliveredAt ??
    order.delivered_at ??
    order.completed_at ??
    order.processed_at ??
    (orderStatus === "delivered" || orderStatus === "completed" ? order.updated_at ?? order.updatedAt : null);

  const isDelivered =
    rawDeliveryStatus === "delivered" ||
    rawDeliveryStatus === "completed" ||
    orderStatus === "delivered" ||
    orderStatus === "completed";

  if (rawDeliveryType === "shipping") {
    return {
      status: isDelivered ? "Shipped" : "Processing",
      deliveredAtUtc: deliveredAtRaw ? formatUtcTimestamp(deliveredAtRaw) : null,
      notice: isDelivered
        ? "Physical item shipment has been dispatched to the customer's shipping address."
        : "Order payment is confirmed and the shipment is being prepared.",
    };
  }

  if (isDelivered) {
    return {
      status: "Delivered",
      deliveredAtUtc: deliveredAtRaw ? formatUtcTimestamp(deliveredAtRaw) : null,
      notice:
        "Digital item(s) have been delivered to the customer's Jianlian Digital order center and registered email address. Redemption codes/PINs are intentionally omitted from this receipt for account security.",
    };
  }

  return {
    status: "Processing",
    deliveredAtUtc: null,
    notice:
      "Payment is confirmed. Digital item delivery is in progress and will be available in the customer's Jianlian Digital order center and registered email address.",
  };
}

/**
 * Builds a structured white-label Official Digital Receipt from an authorized
 * `OrderRecord` or `GuestLookupOrder`. Throws if the order is not paid.
 *
 * @param {Record<string, any>} order
 * @param {{ now?: Date | string }} [options]
 */
export function buildWhiteLabelReceipt(order, options = {}) {
  if (!isOrderEligibleForWhiteLabelReceipt(order)) {
    throw new Error("RECEIPT_ONLY_AVAILABLE_FOR_PAID_ORDERS");
  }

  const orderNo = stripUpstreamMentions(order.order_no ?? order.orderNo ?? "") || "N/A";
  const currency = String(order.currency ?? "CNY").trim().toUpperCase() || "CNY";
  const rawItems = Array.isArray(order.order_items)
    ? order.order_items
    : Array.isArray(order.items)
      ? order.items
      : [];

  const lineItems = rawItems.map((item, idx) => {
    const rawProductName = item.product_name ?? item.productName ?? "Digital Product";
    const rawSkuTitle = item.sku_title ?? item.skuTitle ?? "";
    const rawProductSlug = item.product_slug ?? item.productSlug ?? "";
    const rawSkuCode = item.sku_code ?? item.skuCode ?? "";
    const quantity = Math.max(1, Math.trunc(Number(item.quantity ?? 1) || 1));
    const unitPrice = toMoneyNumber(item.unit_price ?? item.unitPrice ?? 0);
    const lineTotal = toMoneyNumber(
      item.line_total ?? item.lineTotal ?? Number((unitPrice * quantity).toFixed(2))
    );

    const productCode = toPublicMerchantSku(
      rawProductSlug || rawSkuCode,
      String(item.product_id ?? item.sku_id ?? `ITEM-${idx + 1}`)
    );

    return {
      itemName: normalizeReceiptItemNameToEnglish(rawProductName, rawSkuTitle, rawProductSlug),
      productCode,
      quantity,
      unitPrice: unitPrice.toFixed(2),
      lineTotal: lineTotal.toFixed(2),
    };
  });

  if (lineItems.length === 0) {
    const fallbackTotal = toMoneyNumber(order.total_amount ?? order.totalAmount ?? 0);
    lineItems.push({
      itemName: "Digital Product Order",
      productCode: toPublicMerchantSku(orderNo, "DIGITAL-ORDER"),
      quantity: 1,
      unitPrice: fallbackTotal.toFixed(2),
      lineTotal: fallbackTotal.toFixed(2),
    });
  }

  const computedItemsSubtotal = lineItems.reduce((sum, item) => sum + Number(item.lineTotal), 0);
  const rawAddonAmount = toMoneyNumber(order.addon_amount ?? order.addonAmount ?? 0);
  const rawSubtotal = toMoneyNumber(order.subtotal);
  const subtotalNum = rawSubtotal > 0 ? rawSubtotal : toMoneyNumber(computedItemsSubtotal);
  const discountNum = toMoneyNumber(order.discount_amount ?? order.discountAmount ?? 0);
  const refundedNum = toMoneyNumber(order.refunded_amount ?? order.refundedAmount ?? 0);
  const totalPaidNum = toMoneyNumber(order.total_amount ?? order.totalAmount ?? subtotalNum + rawAddonAmount - discountNum);

  const paymentStatusInfo = normalizePaymentStatusLabel(
    order.payment_status ?? order.paymentStatus,
    order.status,
    refundedNum
  );
  const deliveryInfo = normalizeDeliveryStatusInfo(order);

  const createdAt = order.created_at ?? order.createdAt ?? null;
  const paidAt = order.paid_at ?? order.paidAt ?? order.updated_at ?? order.updatedAt ?? createdAt;
  const issuedDate = options.now ?? new Date();

  return {
    merchant: { ...RECEIPT_MERCHANT },
    receiptNo: orderNo,
    orderNo,
    orderDateUtc: formatUtcTimestamp(createdAt),
    paymentDateUtc: formatUtcTimestamp(paidAt),
    issuedAtUtc: formatUtcTimestamp(issuedDate),
    paymentStatus: paymentStatusInfo.label,
    paymentStatusCode: paymentStatusInfo.code,
    paymentMethod: normalizePaymentMethodLabel(order.payment_method ?? order.paymentMethod),
    customerEmail: normalizeCustomerEmail(order.customer_email ?? order.customerEmail),
    currency,
    lineItems,
    subtotal: subtotalNum.toFixed(2),
    addonAmount: rawAddonAmount > 0 ? rawAddonAmount.toFixed(2) : null,
    discount: discountNum > 0 ? discountNum.toFixed(2) : null,
    refunded: refundedNum > 0 ? refundedNum.toFixed(2) : null,
    totalPaid: totalPaidNum.toFixed(2),
    deliveryStatus: deliveryInfo.status,
    deliveredAtUtc: deliveryInfo.deliveredAtUtc,
    deliveryNotice: deliveryInfo.notice,
  };
}

/**
 * Formats a `WhiteLabelReceipt` into clean, well-aligned plain English text ready
 * to paste into Google Play / Apple / Steam official support appeal forms.
 *
 * @param {ReturnType<typeof buildWhiteLabelReceipt>} receipt
 * @returns {string}
 */
export function formatWhiteLabelReceiptPlainText(receipt) {
  const divider = "------------------------------------------------------------";
  const lines = [
    "OFFICIAL DIGITAL RECEIPT",
    divider,
    `Merchant:          ${receipt.merchant.name}`,
    `Website:           ${receipt.merchant.website}`,
    `Support Email:     ${receipt.merchant.supportEmail}`,
    divider,
    `Receipt / Order No: ${receipt.orderNo}`,
    `Order Date (UTC):   ${receipt.orderDateUtc}`,
    `Payment Date (UTC): ${receipt.paymentDateUtc}`,
    `Payment Status:     ${receipt.paymentStatus}`,
    `Payment Method:     ${receipt.paymentMethod}`,
    `Customer Email:     ${receipt.customerEmail}`,
    divider,
    "ITEMS PURCHASED",
    ...receipt.lineItems.flatMap((item, idx) => [
      `${idx + 1}. ${item.itemName}`,
      `   Product Code: ${item.productCode} | Qty: ${item.quantity} | Unit: ${item.unitPrice} ${receipt.currency} | Total: ${item.lineTotal} ${receipt.currency}`,
    ]),
    divider,
    `Subtotal:          ${receipt.subtotal} ${receipt.currency}`,
  ];

  if (receipt.addonAmount) {
    lines.push(`Protection Add-on: ${receipt.addonAmount} ${receipt.currency}`);
  }
  if (receipt.discount) {
    lines.push(`Discount:          -${receipt.discount} ${receipt.currency}`);
  }
  if (receipt.refunded) {
    lines.push(`Refunded Amount:   ${receipt.refunded} ${receipt.currency}`);
  }

  lines.push(
    `Total Paid:        ${receipt.totalPaid} ${receipt.currency}`,
    divider,
    `Delivery Status:   ${receipt.deliveryStatus}${receipt.deliveredAtUtc ? ` (${receipt.deliveredAtUtc})` : ""}`,
    `Delivery Note:     ${receipt.deliveryNotice}`,
    divider,
    "This official digital receipt confirms genuine retail purchase from Jianlian Digital.",
    "For verification inquiries, please contact Xilu@jianlian.shop with the Order No above."
  );

  return lines.join("\n");
}
