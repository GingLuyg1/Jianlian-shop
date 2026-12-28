import crypto from "crypto";
import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import {
  recordOrderAgreementAcceptances,
  verifyCheckoutAgreements,
  type AgreementInput,
} from "@/lib/legal/legal-service";
import { notifyTelegramNewOrder } from "@/lib/notifications/telegram";
import { classifyBalancePaymentFailure } from "@/lib/orders/balance-payment-failure.mjs";
import { payOrderWithBalance } from "@/lib/orders/balance-payment-service";
import { getOrderErrorMessage } from "@/lib/orders/order-queries";
import {
  createBep20PaymentSession,
  getBep20ErrorMessage,
} from "@/lib/payments/bep20-chain-service";
import {
  assertLiuhaoyiPaymentAmount,
  isLiuhaoyiPaymentMethod,
} from "@/lib/payments/liuhaoyi-limits.mjs";
import { isDeprecatedPaymentProvider, normalizePaymentMethod } from "@/lib/payments/payment-methods";
import {
  createPaymentSession,
  PaymentSessionError,
} from "@/lib/payments/payment-session-service";
import { getPaymentClientIp } from "@/lib/payments/request-client-ip";
import { derivePaymentClientDevice } from "@/lib/payments/request-client-device.mjs";
import {
  createTrc20PaymentSession,
  getTrc20ErrorMessage,
} from "@/lib/payments/trc20-chain-service";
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
import { resolveUserPaymentTrustProfile } from "@/lib/risk/customer-trust-service";
import {
  buildRiskBlockPayload,
  evaluateOrderRisk,
  isActiveRiskWhitelistedAdmin,
  riskResponseMessage,
  shouldBlockRisk,
} from "@/lib/risk/risk-service";
import {
  checkRateLimit,
  checkRequestSize,
  getRequestSourceKey,
  getUserRateLimitKey,
} from "@/lib/security/rate-limit";
import { appendGuestOrderCookie } from "@/lib/security/guest-order-cookie";
import {
  getSupabaseServerClient,
  hasSupabaseServerConfig,
} from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import {
  assertUserBusinessAllowed,
  isAccountRestrictionError,
} from "@/lib/users/account-guard";

export const dynamic = "force-dynamic";

const MAX_DISTINCT_ITEMS = 20;
const MAX_TOTAL_QUANTITY = 200;
const TERMINAL_ORDER_STATUSES = new Set(["cancelled", "expired", "refunded", "failed"]);

function isOrderExpired(expiresAt: unknown): boolean {
  const ts = Date.parse(String(expiresAt ?? ""));
  return Number.isFinite(ts) && ts <= Date.now();
}

async function waitForOrderItemsReady(
  service: NonNullable<ReturnType<typeof getSupabaseServiceRoleClient>>,
  orderId: string,
  attempts = 4,
  delayMs = 120
): Promise<boolean> {
  for (let i = 0; i < attempts; i += 1) {
    const { data, error } = await service
      .from("order_items")
      .select("id")
      .eq("order_id", orderId)
      .limit(1);
    if (!error && Array.isArray(data) && data.length > 0) {
      return true;
    }
    if (i + 1 < attempts) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  return false;
}

type CartLineInput = {
  service_code?: string;
  code?: string;
  quantity?: number;
};

function generateApiOtpOrderNo(): string {
  const now = new Date();
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  const stamp = [
    now.getUTCFullYear(),
    pad(now.getUTCMonth() + 1),
    pad(now.getUTCDate()),
    pad(now.getUTCHours()),
    pad(now.getUTCMinutes()),
    pad(now.getUTCSeconds()),
  ].join("");
  const rand = crypto.randomInt(1000, 10000);
  return `JL${stamp}${rand}`;
}

function roundCny(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * API 接码购物车合并下单接口（支持单项目与多项目购物车一笔合并结算）
 * - 全部单价与库存均以数据库 `fivemail_services` + `product_skus` 为准（绝不信任前端传入金额）
 * - 下单前校验 5mail 实时上游余额与各项目在库数量，避免收款后发不出货
 * - 自动兼容余额支付、支付宝、微信支付、USDT (BEP20 / TRC20)
 */
export async function POST(request: Request) {
  try {
    if (!hasSupabaseServerConfig()) {
      return NextResponse.json({ error: "服务端配置未就绪" }, { status: 500 });
    }

    const supabase = getSupabaseServerClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.json({ error: "请先登录后再下单" }, { status: 401 });
    }

    const sizeError = checkRequestSize(request, 16 * 1024);
    if (sizeError) return sizeError;

    const isWhitelistedAdmin = await isActiveRiskWhitelistedAdmin(supabase, user.id);
    if (!isWhitelistedAdmin) {
      const rateLimit = checkRateLimit("order_create", getUserRateLimitKey(user.id, "api_otp_checkout"));
      if (!rateLimit.allowed) return rateLimit.response!;
      const ipRateLimit = checkRateLimit("order_create_ip", `api_otp_checkout:${getRequestSourceKey(request)}`);
      if (!ipRateLimit.allowed) return ipRateLimit.response!;
    }

    try {
      await assertUserBusinessAllowed(supabase, user.id, "create_order");
    } catch (guardError) {
      if (isAccountRestrictionError(guardError)) {
        return NextResponse.json(
          { error: guardError.message, code: guardError.code },
          { status: guardError.status }
        );
      }
      throw guardError;
    }

    const body = (await request.json().catch(() => null)) as {
      items?: CartLineInput[];
      separator?: string;
      contact_email?: string;
      customer_email?: string;
      payment_method?: string;
      client_request_id?: string;
      agreements?: AgreementInput[];
      agreement_version_ids?: AgreementInput[];
    } | null;

    if (!body || !Array.isArray(body.items) || body.items.length === 0) {
      return NextResponse.json({ error: "请先选择接码项目并加入购物车" }, { status: 400 });
    }

    // Merge duplicate service codes safely
    const mergedMap = new Map<string, number>();
    for (const raw of body.items) {
      const code = String(raw?.service_code ?? raw?.code ?? "").trim();
      const qty = Math.floor(Number(raw?.quantity ?? 0));
      if (!code || !Number.isFinite(qty) || qty <= 0) continue;
      mergedMap.set(code, (mergedMap.get(code) ?? 0) + qty);
    }

    if (mergedMap.size === 0) {
      return NextResponse.json({ error: "购物车中没有有效的接码项目" }, { status: 400 });
    }
    if (mergedMap.size > MAX_DISTINCT_ITEMS) {
      return NextResponse.json(
        { error: `单笔合并结算最多支持 ${MAX_DISTINCT_ITEMS} 个不同接码项目` },
        { status: 400 }
      );
    }

    const totalQuantity = Array.from(mergedMap.values()).reduce((sum, q) => sum + q, 0);
    if (totalQuantity <= 0 || totalQuantity > MAX_TOTAL_QUANTITY) {
      return NextResponse.json(
        { error: `单笔合并下单总数量需在 1 ~ ${MAX_TOTAL_QUANTITY} 之间` },
        { status: 400 }
      );
    }

    const rawCustomerEmail = String(body.customer_email ?? body.contact_email ?? "").trim();
    const customerEmail = rawCustomerEmail.toLowerCase();
    if (!customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      return NextResponse.json({ error: "请填写有效的收货与查单邮箱（必填）" }, { status: 400 });
    }

    const paymentMethod = normalizePaymentMethod(body.payment_method ?? "balance");
    if (
      !paymentMethod ||
      !["balance", "usdt_bep20", "usdt_trc20", "alipay", "alipay_invoice", "wechat_pay"].includes(
        paymentMethod
      )
    ) {
      return NextResponse.json({ error: "不支持的支付方式" }, { status: 400 });
    }

    if (isGuestAuthUser(user) && paymentMethod === "balance") {
      return NextResponse.json(
        { error: "游客下单暂不支持账户余额支付，请先登录正式账号或选择在线支付。" },
        { status: 403 }
      );
    }

    const clientRequestId = String(body.client_request_id ?? "").trim();
    if (!clientRequestId || clientRequestId.length > 120) {
      return NextResponse.json({ error: "缺少有效请求幂等标识" }, { status: 400 });
    }

    if (!isFivemailAutoPurchaseEnabled()) {
      return NextResponse.json(
        { error: "API 接码自动发号通道暂时维护中，请稍后再试" },
        { status: 503 }
      );
    }

    const agreementInputs = Array.isArray(body.agreements)
      ? body.agreements
      : body.agreement_version_ids;
    let verifiedAgreements;
    try {
      verifiedAgreements = await verifyCheckoutAgreements(supabase, agreementInputs);
    } catch (agreementError) {
      return NextResponse.json(
        { error: getOrderErrorMessage(agreementError, "请先同意最新用户协议与交付规则") },
        { status: 400 }
      );
    }

    const service = getSupabaseServiceRoleClient();
    if (!service) {
      return NextResponse.json({ error: "服务端配置未就绪" }, { status: 500 });
    }

    const buildOrderResponse = (
      responseBody: unknown,
      targetOrderNo?: string | null,
      init?: ResponseInit
    ) => {
      const response = NextResponse.json(responseBody, init);
      const effectiveOrderNo = String(targetOrderNo ?? "").trim();
      if (isGuestAuthUser(user) && effectiveOrderNo) {
        appendGuestOrderCookie(response, request, user.id, effectiveOrderNo);
      }
      return response;
    };

    // Idempotency check by (user_id, client_request_id)
    const { data: existingOrder } = await service
      .from("orders")
      .select("id,order_no,status,payment_status,total_amount,payment_method,payment_expires_at")
      .eq("user_id", user.id)
      .eq("client_request_id", clientRequestId)
      .maybeSingle();

    if (existingOrder?.id && existingOrder.payment_status === "paid") {
      return buildOrderResponse(
        {
          request_id: clientRequestId,
          order: existingOrder,
        },
        String(existingOrder.order_no ?? "")
      );
    }

    if (
      existingOrder?.id &&
      (TERMINAL_ORDER_STATUSES.has(String(existingOrder.status ?? "").trim().toLowerCase()) ||
        isOrderExpired(existingOrder.payment_expires_at))
    ) {
      return NextResponse.json(
        {
          error: "该下单请求对应的订单已取消、已退款或已过期，请刷新页面重新下单",
          code: "ORDER_IDEMPOTENCY_TERMINAL",
        },
        { status: 409 }
      );
    }

    const requestedCodes = Array.from(mergedMap.keys());
    const { data: serviceRows, error: serviceErr } = await service
      .from("fivemail_services")
      .select(
        "code,name,upstream_price_usd,exchange_rate,sell_price_cny,stock,enabled,product_id,sku_id"
      )
      .in("code", requestedCodes)
      .eq("enabled", true);

    if (serviceErr || !Array.isArray(serviceRows)) {
      return NextResponse.json({ error: "接码项目校验失败，请稍后重试" }, { status: 503 });
    }

    const [liveBalance, liveStockMap] = await Promise.all([
      getCachedFivemailBalance({ force: false, timeoutMs: 4000 }),
      getCachedFivemailShopStockMap({ force: false, timeoutMs: 3500 }),
    ]);

    const serviceByCode = new Map(serviceRows.map((r) => [String(r.code), r]));
    const resolvedLines: Array<{
      code: string;
      name: string;
      productId: string;
      skuId: string;
      quantity: number;
      unitPriceCny: number;
      lineTotalCny: number;
      upstreamPriceUsd: number;
    }> = [];

    let totalAmountCny = 0;
    let totalUpstreamUsd = 0;

    for (const [code, qty] of Array.from(mergedMap.entries())) {
      const row = serviceByCode.get(code);
      if (!row || !row.product_id || !row.sku_id) {
        return NextResponse.json(
          { error: `接码项目 ${code} 当前不可购买，请刷新列表后重试` },
          { status: 409 }
        );
      }
      const liveEntry = liveStockMap?.get(code);
      const stock = liveEntry
        ? Math.max(0, liveEntry.stock)
        : Math.max(0, Number(row.stock ?? 0));
      if (stock < qty) {
        return NextResponse.json(
          { error: `项目「${row.name}」当前实时库存不足（剩余 ${stock}），请调整数量后重试` },
          { status: 409 }
        );
      }
      const unitPriceCny = roundCny(Number(row.sell_price_cny ?? 0));
      if (!Number.isFinite(unitPriceCny) || unitPriceCny <= 0) {
        return NextResponse.json({ error: `项目「${row.name}」定价异常，请联系客服` }, { status: 500 });
      }
      const lineTotalCny = roundCny(unitPriceCny * qty);
      const upstreamUnitUsd = Math.max(
        0.01,
        Number(liveEntry?.price && liveEntry.price > 0 ? liveEntry.price : row.upstream_price_usd ?? 0.04)
      );
      const rawRate = Number((row as { exchange_rate?: unknown }).exchange_rate ?? 0);
      const usdtCnyRate = Number.isFinite(rawRate) && rawRate >= 5 && rawRate <= 12 ? rawRate : FIVEMAIL_DEFAULT_USDT_CNY_RATE;
      const profitGuard = evaluateFivemailProfitGuard({
        upstreamUnitUsd,
        usdtCnyRate,
        effectiveUnitPaidCny: unitPriceCny,
      });
      if (!profitGuard.allowed) {
        return NextResponse.json(
          {
            error: `项目「${row.name}」上游实时成本波动，暂不可购买，请稍后刷新重试`,
            code: "FIVEMAIL_PRICE_DRIFT_BLOCKED",
          },
          { status: 409 }
        );
      }

      totalAmountCny = roundCny(totalAmountCny + lineTotalCny);
      totalUpstreamUsd += upstreamUnitUsd * qty;

      resolvedLines.push({
        code,
        name: String(row.name),
        productId: String(row.product_id),
        skuId: String(row.sku_id),
        quantity: qty,
        unitPriceCny,
        lineTotalCny,
        upstreamPriceUsd: upstreamUnitUsd,
      });
    }

    // Live 5mail upstream balance check to guarantee fulfillment
    if (liveBalance !== null && liveBalance + 1e-6 < totalUpstreamUsd) {
      return NextResponse.json(
        {
          error: "当前实时库存暂不足以覆盖本次数量，请减少数量或稍后重试",
          code: "FIVEMAIL_UPSTREAM_BALANCE_LOW",
        },
        { status: 503 }
      );
    }

    // Trust profile & online payment limits
    const userIsGuest = isGuestAuthUser(user);
    const trustProfile = await resolveUserPaymentTrustProfile(service, {
      userId: user.id,
      isGuest: userIsGuest,
      email: user.email ?? null,
      accountCreatedAt: user.created_at ?? null,
    });
    if (isLiuhaoyiPaymentMethod(paymentMethod)) {
      if (trustProfile.blockFiatOrder) {
        return NextResponse.json(
          { error: "当前账号暂不支持法币在线支付，请使用站内余额或 USDT 支付" },
          { status: 403 }
        );
      }
      try {
        assertLiuhaoyiPaymentAmount(totalAmountCny, trustProfile.singleLimitCny);
      } catch (limitErr) {
        return NextResponse.json(
          { error: getOrderErrorMessage(limitErr, "当前订单金额超出在线支付通道限额，建议使用站内余额或 USDT 支付") },
          { status: 400 }
        );
      }
    }

    if (!isWhitelistedAdmin) {
      const riskDecision = await evaluateOrderRisk({
        supabase: service,
        request,
        userId: user.id,
        businessId: clientRequestId,
        requestId: clientRequestId,
        accountCreatedAt: user.created_at ?? null,
        orderAmount: totalAmountCny,
        currency: "CNY",
        paymentChannel: paymentMethod,
        productId: resolvedLines[0].productId,
        skuId: resolvedLines[0].skuId,
        quantity: totalQuantity,
        customerEmail,
        trustProfile,
      });
      if (shouldBlockRisk(riskDecision)) {
        return NextResponse.json(
          {
            error: riskResponseMessage(riskDecision),
            ...buildRiskBlockPayload(riskDecision, trustProfile),
          },
          { status: 403 }
        );
      }
    }

    // Precheck online payment channel availability BEFORE inserting a pending order
    if (paymentMethod !== "balance") {
      const channelCode =
        paymentMethod === "wechat_pay"
          ? "wechat"
          : paymentMethod === "usdt_bep20"
            ? "usdt_bep20"
            : paymentMethod === "usdt_trc20"
              ? "usdt_trc20"
              : paymentMethod === "alipay_invoice"
                ? "alipay_invoice"
                : "alipay";
      const { data: channelRow, error: channelErr } = await service
        .from("payment_channels")
        .select("code,channel,enabled,configured,provider")
        .or(`code.eq.${channelCode},channel.eq.${channelCode}`)
        .eq("enabled", true)
        .eq("configured", true)
        .maybeSingle();
      if (channelErr || !channelRow) {
        return NextResponse.json(
          { error: "所选支付渠道暂未开放，请切换余额或其他可用支付方式", code: "CHANNEL_UNAVAILABLE" },
          { status: 400 }
        );
      }
      const isUsdtOrder = paymentMethod === "usdt_bep20" || paymentMethod === "usdt_trc20";
      if (!isUsdtOrder && (channelRow.provider === "liuhaoyi" || isDeprecatedPaymentProvider(channelRow.provider))) {
        return NextResponse.json(
          { error: "该支付通道已停用新下单，请切换德云付（支付宝/微信）或其他可用渠道。", code: "PAYMENT_PROVIDER_DEPRECATED" },
          { status: 400 }
        );
      }
    }

    const separator = normalizeFivemailSeparator(body.separator);
    const persistedPaymentMethod = paymentMethod === "wechat_pay" ? "wechat" : paymentMethod;
    const now = new Date();
    const nowIso = now.toISOString();
    const expiresAtIso = new Date(now.getTime() + 15 * 60 * 1000).toISOString();

    let orderId = existingOrder?.id ? String(existingOrder.id) : "";
    let orderNo = existingOrder?.order_no ? String(existingOrder.order_no) : "";
    let effectiveTotalAmountCny =
      existingOrder?.id && Number.isFinite(Number(existingOrder.total_amount)) && Number(existingOrder.total_amount) > 0
        ? roundCny(Number(existingOrder.total_amount))
        : totalAmountCny;

    if (!orderId) {
      orderNo = generateApiOtpOrderNo();
      const { data: insertedOrder, error: insertOrderErr } = await service
        .from("orders")
        .insert({
          order_no: orderNo,
          user_id: user.id,
          status: "pending_payment",
          payment_status: "unpaid",
          payment_method: persistedPaymentMethod,
          subtotal: totalAmountCny,
          discount_amount: 0,
          total_amount: totalAmountCny,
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
        .select("id,order_no,status,payment_status,total_amount,payment_method")
        .single();

      if (insertOrderErr?.code === "23505") {
        const { data: conflictOrder } = await service
          .from("orders")
          .select("id,order_no,status,payment_status,total_amount,payment_method,payment_expires_at")
          .eq("user_id", user.id)
          .eq("client_request_id", clientRequestId)
          .maybeSingle();

        if (!conflictOrder?.id) {
          return NextResponse.json(
            { error: "订单创建冲突，请稍后重试", code: "ORDER_CONCURRENT_RETRY" },
            { status: 409 }
          );
        }

        if (conflictOrder.payment_status === "paid") {
          return buildOrderResponse(
            {
              request_id: clientRequestId,
              order: conflictOrder,
            },
            String(conflictOrder.order_no ?? "")
          );
        }

        if (
          TERMINAL_ORDER_STATUSES.has(String(conflictOrder.status ?? "").trim().toLowerCase()) ||
          isOrderExpired(conflictOrder.payment_expires_at)
        ) {
          return NextResponse.json(
            {
              error: "该下单请求对应的订单已取消、已退款或已过期，请刷新页面重新下单",
              code: "ORDER_IDEMPOTENCY_TERMINAL",
            },
            { status: 409 }
          );
        }

        const itemsReady = await waitForOrderItemsReady(service, String(conflictOrder.id));
        if (!itemsReady) {
          return NextResponse.json(
            { error: "并发下单仍在初始化，请稍后重试", code: "ORDER_CONCURRENT_RETRY" },
            { status: 409 }
          );
        }

        orderId = String(conflictOrder.id);
        orderNo = String(conflictOrder.order_no);
        if (Number.isFinite(Number(conflictOrder.total_amount)) && Number(conflictOrder.total_amount) > 0) {
          effectiveTotalAmountCny = roundCny(Number(conflictOrder.total_amount));
        }
      } else if (insertOrderErr || !insertedOrder?.id) {
        console.error("[ApiOtpCheckout] order insert failed", insertOrderErr?.message);
        return NextResponse.json({ error: "订单创建失败，请稍后重试" }, { status: 500 });
      } else {
        orderId = String(insertedOrder.id);
        orderNo = String(insertedOrder.order_no);
        effectiveTotalAmountCny = totalAmountCny;

        const orderItemPayloads = resolvedLines.map((line) => ({
          order_id: orderId,
          product_id: line.productId,
          sku_id: line.skuId,
          sku_code: `fivemail:${line.code}`,
          sku_title: line.name,
          product_name: `${line.name} · API 接码邮箱`,
          product_slug: "api-otp-gmail-service",
          product_image_url: null,
          category_name: "API 接码专区",
          unit_price: line.unitPriceCny,
          quantity: line.quantity,
          line_total: line.lineTotalCny,
          delivery_type: "automatic",
          option_snapshot: [],
          delivery_status: "pending",
          delivered_quantity: 0,
          product_snapshot: {
            id: line.productId,
            name: `${line.name} · API 接码邮箱`,
            slug: "api-otp-gmail-service",
            price: line.unitPriceCny,
            sku_id: line.skuId,
            currency: "CNY",
            sku_code: `fivemail:${line.code}`,
            image_url: null,
            sku_title: line.name,
            category_id: null,
            category_name: "API 接码专区",
            delivery_type: "automatic",
            original_price: null,
            option_snapshot: [],
            supplier_binding: {
              supplier: "fivemail",
              supplier_sku: line.code,
              website_sku_id: line.skuId,
              supplier_sku_id: null,
              supplier_currency: "CNY",
              fulfillment_source: "supplier",
              website_product_id: line.productId,
              supplier_product_id: line.code,
              supplier_max_unit_cost: null,
              supplier_inputs_mapping: {},
              supplier_auto_purchase_enabled: true,
            },
            sellable_cap_reservation: null,
          },
          created_at: nowIso,
        }));

        const { error: itemsInsertErr } = await service.from("order_items").insert(orderItemPayloads);
        if (itemsInsertErr) {
          console.error("[ApiOtpCheckout] order_items insert failed", itemsInsertErr.message);
          await service.from("orders").delete().eq("id", orderId);
          return NextResponse.json({ error: "订单明细写入失败，请稍后重试" }, { status: 500 });
        }

        void notifyTelegramNewOrder(
          {
            orderId,
            orderNo,
            quantity: totalQuantity,
            amount: totalAmountCny,
            currency: "CNY",
            paymentMethod,
            customerEmail,
            couponCode: null,
          },
          service
        ).catch(() => undefined);
      }
    }

    try {
      await recordOrderAgreementAcceptances({
        orderId,
        user,
        agreements: verifiedAgreements,
        request,
      });
    } catch {
      // Non-blocking agreement evidence audit write
    }

    const baseOrderPayload = {
      id: orderId,
      order_no: orderNo,
      total_amount: effectiveTotalAmountCny,
      payment_method: paymentMethod,
    };

    if (paymentMethod === "balance") {
      try {
        const paymentResult = await payOrderWithBalance({
          orderId,
          userId: user.id,
          clientRequestId,
        });
        const resolvedOrderNo = paymentResult.orderNo ?? orderNo;
        const { data: refreshedOrder } = await service
          .from("orders")
          .select("status,payment_status,fulfillment_status,refund_status,refunded_amount")
          .eq("id", orderId)
          .maybeSingle();
        const finalStatus = String(refreshedOrder?.status ?? paymentResult.status ?? "");
        const finalPaymentStatus = String(refreshedOrder?.payment_status ?? paymentResult.paymentStatus ?? "");
        const finalFulfillmentStatus = String(refreshedOrder?.fulfillment_status ?? "");
        const finalRefundedAmount = Number(refreshedOrder?.refunded_amount ?? 0);
        const normalizedRefundedAmount = Number.isFinite(finalRefundedAmount) ? finalRefundedAmount : 0;
        const autoRefunded =
          finalStatus === "refunded" ||
          finalPaymentStatus === "refunded" ||
          String(refreshedOrder?.refund_status ?? "").toLowerCase() === "refunded";
        const refundedAmountText =
          normalizedRefundedAmount > 0
            ? normalizedRefundedAmount.toFixed(2)
            : Number(effectiveTotalAmountCny || 0).toFixed(2);
        const deliveryError = autoRefunded
          ? `当前所选项目暂时缺货，实付 ¥${refundedAmountText} 已自动全额退回您的站内余额，请更换其他有货项目重试`
          : paymentResult.deliveryError;
        return buildOrderResponse(
          {
            request_id: clientRequestId,
            order: {
              ...baseOrderPayload,
              order_no: resolvedOrderNo,
              status: finalStatus,
              payment_status: finalPaymentStatus,
              fulfillment_status: finalFulfillmentStatus || undefined,
              refunded_amount: normalizedRefundedAmount,
              auto_refunded: autoRefunded,
              balance_transaction_no: paymentResult.transactionNo,
              delivery_error: deliveryError,
            },
          },
          resolvedOrderNo
        );
      } catch (paymentError) {
        const failure = classifyBalancePaymentFailure(paymentError);
        return buildOrderResponse(
          {
            error: failure.message,
            code: failure.code,
            request_id: clientRequestId,
            order: baseOrderPayload,
          },
          orderNo,
          { status: failure.status }
        );
      }
    }

    if (paymentMethod === "usdt_bep20") {
      try {
        const chainPayment = await createBep20PaymentSession(orderNo, user.id);
        return buildOrderResponse(
          {
            request_id: clientRequestId,
            order: baseOrderPayload,
            chainPayment,
          },
          orderNo
        );
      } catch (chainError) {
        return buildOrderResponse(
          {
            error: getBep20ErrorMessage(chainError),
            code: "BEP20_SESSION_FAILED",
            order: baseOrderPayload,
          },
          orderNo,
          { status: 503 }
        );
      }
    }

    if (paymentMethod === "usdt_trc20") {
      try {
        const chainPayment = await createTrc20PaymentSession(orderNo, user.id);
        return buildOrderResponse(
          {
            request_id: clientRequestId,
            order: baseOrderPayload,
            chainPayment,
          },
          orderNo
        );
      } catch (chainError) {
        return buildOrderResponse(
          {
            error: getTrc20ErrorMessage(chainError),
            code: "TRC20_SESSION_FAILED",
            order: baseOrderPayload,
          },
          orderNo,
          { status: 503 }
        );
      }
    }

    if (isLiuhaoyiPaymentMethod(paymentMethod)) {
      try {
        const paymentSession = await createPaymentSession({
          businessType: "order",
          businessNo: orderNo,
          channelCode:
            paymentMethod === "wechat_pay"
              ? "wechat"
              : paymentMethod === "alipay_invoice"
                ? "alipay_invoice"
                : "alipay",
          userId: user.id,
          isGuest: userIsGuest,
          userEmail: user.email ?? null,
          accountCreatedAt: user.created_at ?? null,
          clientIp: getPaymentClientIp(request),
          clientDevice: derivePaymentClientDevice(request.headers.get("user-agent")),
          singleLimitCny: trustProfile.singleLimitCny,
        });
        return buildOrderResponse(
          {
            request_id: clientRequestId,
            order: baseOrderPayload,
            paymentSession,
          },
          orderNo
        );
      } catch (providerError) {
        const code =
          providerError instanceof PaymentSessionError
            ? providerError.code
            : "LIUHAOYI_SESSION_FAILED";
        return buildOrderResponse(
          {
            error: getOrderErrorMessage(providerError, "支付宝/微信支付服务暂时不可用"),
            code,
            order: baseOrderPayload,
          },
          orderNo,
          { status: code === "LIUHAOYI_AMOUNT_LIMIT_EXCEEDED" ? 400 : 503 }
        );
      }
    }

    return buildOrderResponse({ request_id: clientRequestId, order: baseOrderPayload }, orderNo);
  } catch (error) {
    console.error("[ApiOtpCheckout] unexpected error", error);
    return NextResponse.json(
      { error: getOrderErrorMessage(error, "下单失败，请稍后重试") },
      { status: 500 }
    );
  }
}
