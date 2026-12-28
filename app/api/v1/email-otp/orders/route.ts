import { randomInt } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";

import {
  authenticateAgentV1Request,
  v1JsonError,
  v1RateLimitError,
  v1SuccessHeaders,
} from "@/lib/auth/agent-v1-auth";
import { autoRefundOrderToBalance } from "@/lib/orders/auto-refund-to-balance";
import { classifyBalancePaymentFailure } from "@/lib/orders/balance-payment-failure.mjs";
import { payOrderWithBalance } from "@/lib/orders/balance-payment-service";
import { sanitizeCustomerDeliveryText } from "@/lib/orders/sanitize-customer-delivery";
import {
  getCachedFivemailBalance,
  getCachedFivemailShopStockMap,
  isFivemailAutoPurchaseEnabled,
} from "@/lib/providers/fivemail/client";
import {
  evaluateFivemailProfitGuard,
  FIVEMAIL_DEFAULT_USDT_CNY_RATE,
  normalizeFivemailSeparator,
} from "@/lib/providers/fivemail/pricing.mjs";
import { checkRateLimit, getRequestSourceKey, readBoundedJsonBody } from "@/lib/security/rate-limit";
import { dispatchAgentWebhookForOrder } from "@/lib/v1/agent-webhook-service";
import { sanitizeB2bDeliveryContent, sanitizeB2bText } from "@/lib/v1/b2b-catalog-sanitizer.mjs";

export const dynamic = "force-dynamic";

function roundMoney(value: number): number {
  return Number((Number.isFinite(value) ? value : 0).toFixed(2));
}

function generateOrderNo(): string {
  const now = new Date();
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  const stamp =
    `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}` +
    `${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
  return `JL${stamp}${randomInt(1000, 10000)}`;
}

async function loadDeliveredLines(
  service: SupabaseClient,
  orderId: string
): Promise<string[]> {
  const { data: deliveries } = await service
    .from("order_deliveries")
    .select("id")
    .eq("order_id", orderId)
    .eq("delivery_status", "delivered");

  const ids = ((deliveries ?? []) as Array<{ id?: string }>).map((d) => String(d.id ?? "")).filter(Boolean);
  if (ids.length === 0) return [];

  const { data: secrets } = await service
    .from("digital_delivery_secrets")
    .select("delivery_id,content")
    .in("delivery_id", ids);

  const lines: string[] = [];
  for (const row of (secrets ?? []) as Array<{ content?: unknown }>) {
    const cleaned = sanitizeB2bDeliveryContent(
      sanitizeCustomerDeliveryText(typeof row.content === "string" ? row.content : null)
    );
    if (!cleaned) continue;
    for (const ln of cleaned.split(/\r?\n/)) {
      const t = ln.trim();
      if (t) lines.push(t);
    }
  }
  return lines;
}

export async function POST(request: NextRequest) {
  const ipLimit = checkRateLimit("v1_order_create_ip", `v1_email_otp_create:${getRequestSourceKey(request)}`);
  if (!ipLimit.allowed) {
    return v1RateLimitError(ipLimit, "Too many requests from this IP. Please retry later.");
  }

  const auth = await authenticateAgentV1Request(request, { requireMerchantCredentials: true });
  if (!auth.ok) return auth.response;

  if (!isFivemailAutoPurchaseEnabled()) {
    return v1JsonError(503, "邮箱接码通道暂未开启，请稍后重试", v1SuccessHeaders(auth.rateLimit));
  }

  const parsed = await readBoundedJsonBody<{
    service_code?: string;
    quantity?: number;
    request_no?: string;
    separator?: string;
  }>(request, 16 * 1024);
  if (!parsed.ok) return parsed.response;

  const body = parsed.data ?? {};
  const serviceCode = String(body.service_code ?? "").trim();
  const rawQuantity = Number(body.quantity ?? 1);
  const requestNo = String(body.request_no ?? "").trim();
  const separator = normalizeFivemailSeparator(body.separator);

  if (!serviceCode || !/^[a-zA-Z0-9_-]{1,64}$/.test(serviceCode)) {
    return v1JsonError(400, "service_code 格式无效", v1SuccessHeaders(auth.rateLimit));
  }
  if (!Number.isInteger(rawQuantity) || rawQuantity < 1 || rawQuantity > 50) {
    return v1JsonError(400, "quantity 必须为 1~50 之间的整数", v1SuccessHeaders(auth.rateLimit));
  }
  if (!requestNo || !/^[A-Za-z0-9._:-]{1,64}$/.test(requestNo)) {
    return v1JsonError(400, "request_no 必填且仅支持字母/数字/._:-（最长 64 位）", v1SuccessHeaders(auth.rateLimit));
  }
  const quantity = rawQuantity;
  const clientRequestId = `v1_email_otp:${auth.appId ?? "UNKNOWN"}:${requestNo}`.slice(0, 120);

  // Idempotency fast-path
  const { data: existingOrder } = await auth.reader
    .from("orders")
    .select("id,order_no,status,payment_status,total_amount")
    .eq("user_id", auth.userId)
    .eq("client_request_id", clientRequestId)
    .maybeSingle();

  if (existingOrder?.id && existingOrder.payment_status === "paid") {
    const lines = await loadDeliveredLines(auth.reader, String(existingOrder.id));
    return NextResponse.json(
      {
        code: 200,
        message: "success",
        timestamp: Date.now(),
        data: {
          order_no: String(existingOrder.order_no ?? ""),
          request_no: requestNo,
          status: String(existingOrder.status ?? ""),
          payment_status: "paid",
          total_amount: roundMoney(Number(existingOrder.total_amount ?? 0)),
          currency: "CNY",
          lines,
        },
      },
      { headers: { "Cache-Control": "no-store", ...v1SuccessHeaders(auth.rateLimit) } }
    );
  }
  if (existingOrder?.id && ["cancelled", "expired", "refunded", "failed"].includes(String(existingOrder.status ?? "").toLowerCase())) {
    return v1JsonError(409, "原 request_no 对应的订单已关闭或退款，请更换新的 request_no", v1SuccessHeaders(auth.rateLimit));
  }

  // Load authoritative service row, live stock & balance
  const [svcRes, liveBalance, liveStockMap, profileRes] = await Promise.all([
    auth.reader
      .from("fivemail_services")
      .select("code,name,upstream_price_usd,exchange_rate,sell_price_cny,stock,product_id,sku_id,enabled")
      .eq("code", serviceCode)
      .eq("enabled", true)
      .maybeSingle(),
    getCachedFivemailBalance({ timeoutMs: 3000 }),
    getCachedFivemailShopStockMap({ timeoutMs: 3500 }),
    auth.reader.from("profiles").select("balance,email").eq("id", auth.userId).maybeSingle(),
  ]);

  const svc = svcRes.data as Record<string, unknown> | null;
  if (!svc || !svc.product_id) {
    return v1JsonError(404, "未找到该邮箱接码服务或已下架", v1SuccessHeaders(auth.rateLimit));
  }

  const liveEntry = liveStockMap?.get(serviceCode);
  const availStock = liveEntry ? Math.max(0, liveEntry.stock) : Math.max(0, Number(svc.stock ?? 0));
  if (availStock < quantity) {
    return v1JsonError(409, `库存不足（当前可售 ${availStock} 个）`, v1SuccessHeaders(auth.rateLimit));
  }

  const unitUsd = Math.max(
    0.01,
    Number(liveEntry?.price && liveEntry.price > 0 ? liveEntry.price : svc.upstream_price_usd ?? 0.04)
  );
  if (liveBalance !== null && liveBalance + 1e-9 < unitUsd * quantity) {
    return v1JsonError(503, "当前邮箱接码号码池额度暂时紧张，请稍后重试", v1SuccessHeaders(auth.rateLimit));
  }

  const unitPrice = roundMoney(Number(svc.sell_price_cny ?? 0));
  const totalAmount = roundMoney(unitPrice * quantity);
  if (totalAmount <= 0) {
    return v1JsonError(500, "服务售价配置异常", v1SuccessHeaders(auth.rateLimit));
  }
  const rawRate = Number(svc.exchange_rate ?? 0);
  const usdtCnyRate = Number.isFinite(rawRate) && rawRate >= 5 && rawRate <= 12 ? rawRate : FIVEMAIL_DEFAULT_USDT_CNY_RATE;
  const profitGuard = evaluateFivemailProfitGuard({
    upstreamUnitUsd: unitUsd,
    usdtCnyRate,
    effectiveUnitPaidCny: unitPrice,
  });
  if (!profitGuard.allowed) {
    return v1JsonError(
      409,
      "当前邮箱接码服务上游实时成本波动，暂不可下单，请刷新目录后重试",
      v1SuccessHeaders(auth.rateLimit)
    );
  }

  const userBalance = Number(profileRes.data?.balance ?? 0);
  if (!Number.isFinite(userBalance) || userBalance < totalAmount) {
    return v1JsonError(
      422,
      `账户余额不足（需 ¥${totalAmount.toFixed(2)}，当前 ¥${Math.max(0, userBalance).toFixed(2)}）`,
      v1SuccessHeaders(auth.rateLimit)
    );
  }

  const customerEmail = (
    typeof profileRes.data?.email === "string" && profileRes.data.email
      ? profileRes.data.email
      : auth.email || "merchant@jianlian.shop"
  ).trim().toLowerCase();

  const nowIso = new Date().toISOString();
  const expiresAtIso = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const orderNo = generateOrderNo();
  const svcName = String(svc.name ?? serviceCode);
  const productId = String(svc.product_id);
  const skuId = svc.sku_id ? String(svc.sku_id) : null;

  const { data: insertedOrder, error: orderErr } = await auth.reader
    .from("orders")
    .insert({
      order_no: orderNo,
      user_id: auth.userId,
      status: "pending_payment",
      payment_status: "unpaid",
      payment_method: "balance",
      subtotal: totalAmount,
      discount_amount: 0,
      total_amount: totalAmount,
      currency: "CNY",
      customer_email: customerEmail,
      customer_note: `分隔符: ${separator}`,
      delivery_type: "automatic",
      refund_status: "none",
      refunded_amount: 0,
      fulfillment_status: "pending",
      payment_expires_at: expiresAtIso,
      client_request_id: clientRequestId,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("id,order_no")
    .single();

  if (orderErr?.code === "23505") {
    return v1JsonError(409, "相同 request_no 正在并发处理中，请稍后查询", v1SuccessHeaders(auth.rateLimit));
  }
  if (orderErr || !insertedOrder?.id) {
    return v1JsonError(500, "创建邮箱接码订单失败", v1SuccessHeaders(auth.rateLimit));
  }

  const orderId = String(insertedOrder.id);
  const { error: itemErr } = await auth.reader.from("order_items").insert({
    order_id: orderId,
    product_id: productId,
    sku_id: skuId,
    sku_code: `fivemail:${serviceCode}`,
    sku_title: svcName,
    product_name: `${svcName} · API 接码邮箱`,
    product_slug: "api-otp-gmail-service",
    product_image_url: null,
    category_name: "API 接码专区",
    unit_price: unitPrice,
    quantity,
    line_total: totalAmount,
    delivery_type: "automatic",
    option_snapshot: [],
    delivery_status: "pending",
    delivered_quantity: 0,
    product_snapshot: {
      id: productId,
      name: `${svcName} · API 接码邮箱`,
      slug: "api-otp-gmail-service",
      price: unitPrice,
      sku_id: skuId,
      currency: "CNY",
      sku_code: `fivemail:${serviceCode}`,
      image_url: null,
      sku_title: svcName,
      category_id: null,
      category_name: "API 接码专区",
      delivery_type: "automatic",
      original_price: null,
      option_snapshot: [],
      supplier_binding: {
        supplier: "fivemail",
        supplier_sku: serviceCode,
        website_sku_id: skuId,
        supplier_sku_id: null,
        supplier_currency: "CNY",
        fulfillment_source: "supplier",
        website_product_id: productId,
        supplier_product_id: serviceCode,
        supplier_max_unit_cost: null,
        supplier_inputs_mapping: {},
        supplier_auto_purchase_enabled: true,
      },
    },
  });

  if (itemErr) {
    await auth.reader.from("orders").delete().eq("id", orderId);
    return v1JsonError(500, "写入邮箱接码订单明细失败", v1SuccessHeaders(auth.rateLimit));
  }

  let deliveryError: string | undefined;
  try {
    const payRes = await payOrderWithBalance(
      { orderId, userId: auth.userId, clientRequestId },
      auth.reader
    );
    deliveryError = payRes.deliveryError;
  } catch (payErr) {
    await auth.reader
      .from("orders")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", orderId)
      .eq("payment_status", "unpaid");
    const failure = classifyBalancePaymentFailure(payErr);
    const safeFailMsg = sanitizeB2bText(failure.message || "") || "账户余额不足或扣款失败";
    return v1JsonError(422, safeFailMsg, v1SuccessHeaders(auth.rateLimit));
  }

  const lines = await loadDeliveredLines(auth.reader, orderId);
  if (lines.length > 0) {
    void dispatchAgentWebhookForOrder(auth.reader, {
      userId: auth.userId,
      orderId,
      orderNo: String(insertedOrder.order_no),
      eventType: "order.delivered",
    }).catch(() => undefined);

    return NextResponse.json(
      {
        code: 200,
        message: "success",
        timestamp: Date.now(),
        data: {
          order_no: String(insertedOrder.order_no),
          request_no: requestNo,
          status: "delivered",
          payment_status: "paid",
          total_amount: totalAmount,
          currency: "CNY",
          lines,
        },
      },
      { headers: { "Cache-Control": "no-store", ...v1SuccessHeaders(auth.rateLimit) } }
    );
  }

  // Never auto-refund uncertain supplier requests or when status query fails (fail-closed)
  const { data: sfrRows, error: sfrErr } = await auth.reader
    .from("supplier_fulfillment_requests")
    .select("status")
    .eq("order_id", orderId);
  if (sfrErr) {
    return v1JsonError(409, `订单 ${insertedOrder.order_no} 履约状态核验中，暂勿重复下单，请稍后查询`, v1SuccessHeaders(auth.rateLimit));
  }
  const hasUncertain = ((sfrRows ?? []) as Array<{ status?: string }>).some((r) =>
    ["uncertain", "submitted", "processing"].includes(String(r.status ?? "").toLowerCase())
  );
  if (hasUncertain) {
    return v1JsonError(409, `订单 ${insertedOrder.order_no} 采购确认中，暂勿重复下单，请稍后查询`, v1SuccessHeaders(auth.rateLimit));
  }

  const safeDeliveryReason = sanitizeB2bText(deliveryError || "") || "未能获取交付内容";
  const refundRes = await autoRefundOrderToBalance(auth.reader, {
    orderId,
    amount: totalAmount,
    requestId: `v1-email-otp-fail:${orderId}`,
    reason: `邮箱接码 API 发货失败自动全额退回余额（${safeDeliveryReason}）`,
    userVisibleNote: `邮箱接码未完成，实付 ¥${totalAmount.toFixed(2)} 已自动全额退回站内余额`,
  });

  if (refundRes.ok) {
    void dispatchAgentWebhookForOrder(auth.reader, {
      userId: auth.userId,
      orderId,
      orderNo: String(insertedOrder.order_no),
      eventType: "order.refunded",
      refundAmount: totalAmount,
      reason: "邮箱接码发货失败已自动全额退回余额",
    }).catch(() => undefined);
    return v1JsonError(422, `邮箱接码发货失败，实付 ¥${totalAmount.toFixed(2)} 已自动全额退回您的站内余额`, v1SuccessHeaders(auth.rateLimit));
  }

  return v1JsonError(502, `订单 ${insertedOrder.order_no} 暂未完成交付，已转人工处理，请联系客服`, v1SuccessHeaders(auth.rateLimit));
}
