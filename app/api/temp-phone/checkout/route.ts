import crypto from "crypto";
import { NextResponse } from "next/server";

import { isGuestAuthUser } from "@/lib/auth/guest-user";
import {
  recordOrderAgreementAcceptances,
  verifyCheckoutAgreements,
  type AgreementInput,
} from "@/lib/legal/legal-service";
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
import { createPaymentExpiryWindow } from "@/lib/payments/payment-expiry.mjs";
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
import { fetchBinanceC2cUsdtCnyBuyRate } from "@/lib/providers/bitrefill/binance-c2c-rate.mjs";
import {
  getCachedFivesimBalance,
  getCachedFivesimCountries,
  getCachedFivesimProductPrices,
  isFivesimAutoPurchaseEnabled,
} from "@/lib/providers/fivesim/client";
import {
  computeFivesimRetailPrice,
  FIVESIM_DEFAULT_USDT_CNY_RATE,
  getFivesimCountryLabel,
  getFivesimProductLabel,
  resolveFivesimPricingPolicy,
} from "@/lib/providers/fivesim/pricing.mjs";
import { resolveUserPaymentTrustProfile } from "@/lib/risk/customer-trust-service";
import {
  buildRiskBlockPayload,
  evaluateOrderRisk,
  isActiveRiskWhitelistedAdmin,
  riskResponseMessage,
  shouldBlockRisk,
} from "@/lib/risk/risk-service";
import {
  sanitizeTempPhoneActivationForClient,
  TEMP_PHONE_PUBLIC_SELECT,
  type TempPhoneActivationRow,
} from "@/lib/providers/fivesim/fulfillment";
import {
  checkRateLimit,
  getRequestSourceKey,
  getUserRateLimitKey,
  readBoundedJsonBody,
} from "@/lib/security/rate-limit";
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

const TEMP_PHONE_PARENT_SLUG = "temp-phone-5sim-service";
const SAFE_SEGMENT_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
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

function generateTempPhoneOrderNo(): string {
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
  return `JL${stamp}${crypto.randomInt(1000, 10000)}`;
}

async function resolveUsdtCnyRate(): Promise<number> {
  const fixed = Number(process.env.CNY_USDT_FIXED_RATE ?? "");
  let fallback =
    Number.isFinite(fixed) && fixed >= 5 && fixed <= 12
      ? fixed
      : FIVESIM_DEFAULT_USDT_CNY_RATE;
  try {
    const live = await fetchBinanceC2cUsdtCnyBuyRate({ timeoutMs: 4000 });
    if (Number.isFinite(live.roundedRate) && live.roundedRate >= 5 && live.roundedRate <= 12) {
      fallback = live.roundedRate;
    }
  } catch {
    // Fallback rate
  }
  return fallback;
}

/**
 * 「全球接码」下单接口（5SIM）
 * - 支持余额 + 支付宝 + 微信支付 + USDT (BEP20 / TRC20)
 * - 服务端实时查询 5SIM 库存与成本并按统一规则计算 CNY 售价（严禁信任前端传入金额）
 * - 余额支付成功即秒取号返回；在线支付跳转收银台，支付成功后由统一供应商履约路由自动取号
 * - 若上游无号或有效期内未收码取消/超时，系统原子全额退回客户站内余额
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
      return NextResponse.json({ error: "请先登录后再购买全球接码" }, { status: 401 });
    }

    const isWhitelistedAdmin = await isActiveRiskWhitelistedAdmin(supabase, user.id);
    if (!isWhitelistedAdmin) {
      const rateLimit = checkRateLimit("order_create", getUserRateLimitKey(user.id, "temp_phone_checkout"));
      if (!rateLimit.allowed) return rateLimit.response!;
      const ipRateLimit = checkRateLimit("order_create_ip", `temp_phone_checkout:${getRequestSourceKey(request)}`);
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

    if (!isFivesimAutoPurchaseEnabled()) {
      return NextResponse.json(
        { error: "全球接码通道尚未启用，请稍后再试或联系客服", code: "FIVESIM_NOT_ENABLED" },
        { status: 503 }
      );
    }

    const readinessService = getSupabaseServiceRoleClient();
    if (!readinessService) {
      return NextResponse.json({ error: "服务端配置未就绪" }, { status: 503 });
    }
    const { error: schemaCheckErr } = await readinessService
      .from("temp_phone_activations")
      .select("id", { head: true, count: "exact" })
      .limit(1);
    if (schemaCheckErr) {
      return NextResponse.json(
        { error: "全球接码数据库表尚未就绪，请联系管理员初始化后再下单", code: "TEMP_PHONE_SCHEMA_UNAVAILABLE" },
        { status: 503 }
      );
    }

    const parsedBody = await readBoundedJsonBody<{
      country?: string;
      operator?: string;
      product?: string;
      contact_email?: string;
      customer_email?: string;
      payment_method?: string;
      client_request_id?: string;
      agreements?: AgreementInput[];
      agreement_version_ids?: AgreementInput[];
    }>(request, 16 * 1024);
    if (!parsedBody.ok) return parsedBody.response;
    const body = parsedBody.data;

    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "请求参数无效" }, { status: 400 });
    }

    const country = String(body.country ?? "").trim().toLowerCase();
    const operator = String(body.operator ?? "any").trim().toLowerCase() || "any";
    const product = String(body.product ?? "").trim().toLowerCase();
    if (!SAFE_SEGMENT_RE.test(country) || !SAFE_SEGMENT_RE.test(operator) || !SAFE_SEGMENT_RE.test(product)) {
      return NextResponse.json({ error: "请选择有效的国家、运营商与接码应用" }, { status: 400 });
    }

    const rawCustomerEmail = String(body.customer_email ?? body.contact_email ?? user.email ?? "").trim();
    const customerEmail = rawCustomerEmail.toLowerCase();
    if (!customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      return NextResponse.json({ error: "请填写有效的联系邮箱" }, { status: 400 });
    }

    const paymentMethod = normalizePaymentMethod(body.payment_method ?? "balance");
    if (
      !paymentMethod ||
      !["balance", "usdt_bep20", "usdt_trc20", "alipay", "alipay_invoice", "wechat_pay"].includes(paymentMethod)
    ) {
      return NextResponse.json({ error: "不支持的支付方式" }, { status: 400 });
    }

    if (isGuestAuthUser(user)) {
      return NextResponse.json(
        { error: "全球接码未收到短信时将自动全额退回站内余额，请先登录正式账号后再下单", code: "TEMP_PHONE_LOGIN_REQUIRED" },
        { status: 403 }
      );
    }

    const clientRequestId = String(body.client_request_id ?? "").trim();
    if (!clientRequestId || clientRequestId.length > 120) {
      return NextResponse.json({ error: "缺少有效请求幂等标识" }, { status: 400 });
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

    // Idempotency check
    const { data: existingOrder } = await service
      .from("orders")
      .select("id,order_no,status,payment_status,total_amount,payment_method,payment_expires_at")
      .eq("user_id", user.id)
      .eq("client_request_id", clientRequestId)
      .maybeSingle();

    if (existingOrder?.id && existingOrder.payment_status === "paid") {
      const { data: existingActivation } = await service
        .from("temp_phone_activations")
        .select(TEMP_PHONE_PUBLIC_SELECT)
        .eq("order_id", String(existingOrder.id))
        .maybeSingle();
      return NextResponse.json({
        request_id: clientRequestId,
        order: existingOrder,
        activation: existingActivation
          ? sanitizeTempPhoneActivationForClient(existingActivation as unknown as Record<string, unknown>)
          : null,
      });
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

    // 1. Live quote & stock & balance verification (authoritative server pricing)
    const [usdtCnyRate, countriesMap, quotes, upstreamBalance] = await Promise.all([
      resolveUsdtCnyRate(),
      getCachedFivesimCountries({ timeoutMs: 5000 }),
      getCachedFivesimProductPrices({ product, country, force: true, timeoutMs: 8000 }),
      getCachedFivesimBalance({ force: false, timeoutMs: 4000 }),
    ]);

    const matchedQuote =
      operator === "any"
        ? quotes
            .filter((q) => q.count > 0)
            .sort((a, b) => a.cost - b.cost)[0] ?? null
        : quotes.find((q) => q.operator === operator) ?? null;

    if (!matchedQuote || matchedQuote.count <= 0) {
      return NextResponse.json(
        { error: "当前所选国家/运营商暂无可用全球接码，请更换其他运营商或国家", code: "FIVESIM_NO_FREE_PHONES" },
        { status: 409 }
      );
    }

    if (upstreamBalance !== null && upstreamBalance + 1e-6 < matchedQuote.cost) {
      return NextResponse.json(
        { error: "当前全球接码号码池额度暂时紧张，请联系客服或稍后重试", code: "FIVESIM_INSUFFICIENT_BALANCE" },
        { status: 503 }
      );
    }

    const pricingPolicy = resolveFivesimPricingPolicy(process.env);
    const pricing = computeFivesimRetailPrice({
      upstreamCostUsd: matchedQuote.cost,
      usdtCnyRate,
      ...pricingPolicy,
    });
    const quotedTotalAmountCny = pricing.sellPriceCny;
    let effectiveTotalAmountCny =
      existingOrder?.id && Number.isFinite(Number(existingOrder.total_amount)) && Number(existingOrder.total_amount) > 0
        ? Number(Number(existingOrder.total_amount).toFixed(2))
        : quotedTotalAmountCny;
    const resolvedOperator = matchedQuote.operator || operator;
    const countryMeta = countriesMap.get(country);
    const countryLabel = getFivesimCountryLabel(country, countryMeta?.textEn ?? country);
    const productLabel = getFivesimProductLabel(product);

    // 2. Payment trust & risk evaluation
    const isUsdtChainOrder = paymentMethod === "usdt_bep20" || paymentMethod === "usdt_trc20";
    const isFiatOnlineOrder = isLiuhaoyiPaymentMethod(paymentMethod) && !isUsdtChainOrder;
    const persistedPaymentMethod = paymentMethod === "wechat_pay" ? "wechat" : paymentMethod;

    const trustProfile = await resolveUserPaymentTrustProfile(service, {
      userId: user.id,
      isGuest: false,
      accountCreatedAt: user.created_at ?? null,
    });

    if (isFiatOnlineOrder && trustProfile.blockFiatOrder) {
      return NextResponse.json(
        {
          error: "当前账号暂不支持微信/支付宝在线支付，请切换余额 / USDT 支付或联系客服",
          code: "ACCOUNT_FIAT_ORDER_BLOCKED",
          riskBlocked: true,
          contactSupport: true,
        },
        { status: 403 }
      );
    }

    if (isFiatOnlineOrder) {
      try {
        assertLiuhaoyiPaymentAmount(effectiveTotalAmountCny.toFixed(2), trustProfile.singleLimitCny);
      } catch (limitErr) {
        return NextResponse.json(
          {
            error: getOrderErrorMessage(limitErr, `单笔金额超过 ¥${trustProfile.singleLimitCny} 上限`),
            code: "ONLINE_PAYMENT_LIMIT_EXCEEDED",
          },
          { status: 400 }
        );
      }
    }

    const risk = await evaluateOrderRisk({
      supabase: service,
      request,
      userId: user.id,
      businessId: clientRequestId,
      requestId: clientRequestId,
      accountCreatedAt: user.created_at ?? null,
      orderAmount: effectiveTotalAmountCny,
      currency: "CNY",
      paymentChannel: persistedPaymentMethod,
      productId: `${country}:${resolvedOperator}:${product}`,
      skuId: null,
      quantity: 1,
      customerEmail,
      trustProfile,
      riskContext: {
        temp_phone: true,
        country,
        operator: resolvedOperator,
        product,
      },
    });

    if (shouldBlockRisk(risk)) {
      return NextResponse.json(
        {
          error: riskResponseMessage(risk),
          code: "ORDER_RISK_BLOCKED",
          ...buildRiskBlockPayload(risk, trustProfile),
        },
        { status: 403 }
      );
    }

    // 2.5 Precheck online payment channel availability BEFORE inserting a pending order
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
      if (!isUsdtChainOrder && (channelRow.provider === "liuhaoyi" || isDeprecatedPaymentProvider(channelRow.provider))) {
        return NextResponse.json(
          { error: "该支付通道已停用新下单，请切换德云付（支付宝/微信）或其他可用渠道。", code: "PAYMENT_PROVIDER_DEPRECATED" },
          { status: 400 }
        );
      }
    }

    // 3. Ensure canonical hidden parent product exists
    let { data: parentProduct } = await service
      .from("products")
      .select("id")
      .eq("slug", TEMP_PHONE_PARENT_SLUG)
      .maybeSingle();

    if (!parentProduct?.id) {
      const { data: createdParent, error: parentErr } = await service
        .from("products")
        .insert({
          name: "全球接码服务",
          slug: TEMP_PHONE_PARENT_SLUG,
          short_description: "全球 150+ 国家/地区实时全球接码，未收到短信取消或超时自动全额退回站内余额",
          price: 1.0,
          stock: 9999,
          status: "active",
          delivery_type: "automatic",
          has_skus: false,
          metadata: {
            supplier: "fivesim",
            fulfillment_source: "supplier",
            supplier_auto_purchase_enabled: true,
            temp_phone_catalog: true,
            hidden_from_standard_catalog: true,
          },
        })
        .select("id")
        .single();
      if (parentErr || !createdParent?.id) {
        return NextResponse.json({ error: "初始化全球接码商品档案失败" }, { status: 500 });
      }
      parentProduct = createdParent;
    }

    const parentProductId = String(parentProduct.id);

    // 4. Create or reuse pending order
    let orderId = existingOrder?.id ? String(existingOrder.id) : "";
    let orderNo = existingOrder?.order_no ? String(existingOrder.order_no) : "";

    if (!orderId) {
      orderNo = generateTempPhoneOrderNo();
      const { createdAt: nowIso, expiresAt: expiresAtIso } = createPaymentExpiryWindow(new Date());
      const { data: insertedOrder, error: insertOrderErr } = await service
        .from("orders")
        .insert({
          order_no: orderNo,
          user_id: user.id,
          status: "pending_payment",
          payment_status: "unpaid",
          payment_method: persistedPaymentMethod,
          subtotal: quotedTotalAmountCny,
          discount_amount: 0,
          total_amount: quotedTotalAmountCny,
          currency: "CNY",
          customer_email: customerEmail,
          customer_note: `全球接码：${countryLabel} · ${productLabel} (${resolvedOperator})`,
          delivery_type: "automatic",
          refund_status: "none",
          refunded_amount: 0,
          fulfillment_status: "pending",
          payment_expires_at: expiresAtIso,
          client_request_id: clientRequestId,
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select("id,order_no,total_amount")
        .single();

      if (insertOrderErr?.code === "23505") {
        const { data: conflictOrder } = await service
          .from("orders")
          .select("id,order_no,status,payment_status,total_amount,payment_method,payment_expires_at")
          .eq("user_id", user.id)
          .eq("client_request_id", clientRequestId)
          .maybeSingle();

        if (!conflictOrder?.id) {
          return NextResponse.json({ error: "全球接码订单创建冲突，请稍后重试", code: "ORDER_CONCURRENT_RETRY" }, { status: 409 });
        }

        if (conflictOrder.payment_status === "paid") {
          const { data: existingActivation } = await service
            .from("temp_phone_activations")
            .select(TEMP_PHONE_PUBLIC_SELECT)
            .eq("order_id", String(conflictOrder.id))
            .maybeSingle();
          return NextResponse.json({
            request_id: clientRequestId,
            order: conflictOrder,
            activation: existingActivation
              ? sanitizeTempPhoneActivationForClient(existingActivation as unknown as Record<string, unknown>)
              : null,
          });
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
          effectiveTotalAmountCny = Number(Number(conflictOrder.total_amount).toFixed(2));
        }
      } else if (insertOrderErr || !insertedOrder?.id) {
        return NextResponse.json({ error: "全球接码订单创建失败，请重试" }, { status: 500 });
      } else {
        orderId = String(insertedOrder.id);
        orderNo = String(insertedOrder.order_no);
        effectiveTotalAmountCny = quotedTotalAmountCny;

        const displayName = `${countryLabel} · ${productLabel} 全球接码`;
        const { error: itemInsertErr } = await service.from("order_items").insert({
          order_id: orderId,
          product_id: parentProductId,
          sku_id: null,
          sku_code: `fivesim:${country}:${resolvedOperator}:${product}`,
          sku_title: `${countryLabel} / ${resolvedOperator}`,
          product_name: displayName,
          product_slug: TEMP_PHONE_PARENT_SLUG,
          product_image_url: null,
          category_name: "全球接码",
          unit_price: quotedTotalAmountCny,
          quantity: 1,
          line_total: quotedTotalAmountCny,
          delivery_type: "automatic",
          option_snapshot: [],
          delivery_status: "pending",
          delivered_quantity: 0,
          product_snapshot: {
            id: parentProductId,
            name: displayName,
            slug: TEMP_PHONE_PARENT_SLUG,
            price: quotedTotalAmountCny,
            currency: "CNY",
            category_name: "全球接码",
            delivery_type: "automatic",
            supplier_binding: {
              supplier: "fivesim",
              fulfillment_source: "supplier",
              country,
              country_label: countryLabel,
              operator: resolvedOperator,
              product_code: product,
              product_label: productLabel,
              supplier_product_id: `${country}:${resolvedOperator}:${product}`,
              upstream_cost_usd: matchedQuote.cost,
              exchange_rate: usdtCnyRate,
              website_product_id: parentProductId,
            },
          },
        });

        if (itemInsertErr) {
          await service.from("orders").delete().eq("id", orderId);
          return NextResponse.json({ error: "订单明细写入失败，请重试" }, { status: 500 });
        }

        // Global temp-phone orders are high-frequency self-service micro-orders;
        // suppress routine new-order Telegram notifications to avoid admin alert spam.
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
      // Non-blocking audit evidence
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
        const [{ data: activation }, { data: refreshedOrder }] = await Promise.all([
          service
            .from("temp_phone_activations")
            .select(TEMP_PHONE_PUBLIC_SELECT)
            .eq("order_id", orderId)
            .maybeSingle(),
          service
            .from("orders")
            .select("status,payment_status,fulfillment_status,refund_status,refunded_amount")
            .eq("id", orderId)
            .maybeSingle(),
        ]);

        const finalStatus = String(refreshedOrder?.status ?? paymentResult.status ?? "");
        const finalPaymentStatus = String(refreshedOrder?.payment_status ?? paymentResult.paymentStatus ?? "");
        const finalFulfillmentStatus = String(refreshedOrder?.fulfillment_status ?? "");
        const finalRefundedAmount = Number(refreshedOrder?.refunded_amount ?? 0);
        const normalizedRefundedAmount = Number.isFinite(finalRefundedAmount) ? finalRefundedAmount : 0;
        const autoRefunded =
          !activation &&
          (finalStatus === "refunded" ||
            finalPaymentStatus === "refunded" ||
            String(refreshedOrder?.refund_status ?? "").toLowerCase() === "refunded" ||
            normalizedRefundedAmount > 0);
        const deliveryFailed =
          !activation &&
          (autoRefunded ||
            finalFulfillmentStatus === "delivery_failed" ||
            Boolean(paymentResult.deliveryError));
        const refundedAmountText =
          normalizedRefundedAmount > 0
            ? normalizedRefundedAmount.toFixed(2)
            : Number(effectiveTotalAmountCny || 0).toFixed(2);
        const deliveryError = autoRefunded
          ? `当前所选通道暂无可用号码，实付 ¥${refundedAmountText} 已自动全额退回您的站内余额，请更换其他国家或运营商重试`
          : paymentResult.deliveryError ||
            (deliveryFailed
              ? "当前所选通道取号失败，请稍后在订单记录中查看状态或更换其他通道重试"
              : undefined);

        return NextResponse.json({
          request_id: clientRequestId,
          order: {
            ...baseOrderPayload,
            order_no: paymentResult.orderNo ?? orderNo,
            status: finalStatus,
            payment_status: finalPaymentStatus,
            fulfillment_status: finalFulfillmentStatus || undefined,
            refunded_amount: normalizedRefundedAmount,
            balance_transaction_no: paymentResult.transactionNo,
            delivery_error: deliveryError,
            auto_refunded: autoRefunded,
          },
          activation: sanitizeTempPhoneActivationForClient(activation as Partial<TempPhoneActivationRow> | null),
        });
      } catch (paymentError) {
        const failure = classifyBalancePaymentFailure(paymentError);
        return NextResponse.json(
          {
            error: failure.message,
            code: failure.code,
            request_id: clientRequestId,
            order: baseOrderPayload,
          },
          { status: failure.status }
        );
      }
    }

    if (paymentMethod === "usdt_bep20") {
      try {
        const chainPayment = await createBep20PaymentSession(orderNo, user.id);
        return NextResponse.json({ request_id: clientRequestId, order: baseOrderPayload, chainPayment });
      } catch (chainError) {
        return NextResponse.json(
          { error: getBep20ErrorMessage(chainError), code: "BEP20_SESSION_FAILED", order: baseOrderPayload },
          { status: 503 }
        );
      }
    }

    if (paymentMethod === "usdt_trc20") {
      try {
        const chainPayment = await createTrc20PaymentSession(orderNo, user.id);
        return NextResponse.json({ request_id: clientRequestId, order: baseOrderPayload, chainPayment });
      } catch (chainError) {
        return NextResponse.json(
          { error: getTrc20ErrorMessage(chainError), code: "TRC20_SESSION_FAILED", order: baseOrderPayload },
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
          isGuest: false,
          userEmail: user.email ?? null,
          accountCreatedAt: user.created_at ?? null,
          clientIp: getPaymentClientIp(request),
          clientDevice: derivePaymentClientDevice(request.headers.get("user-agent")),
          singleLimitCny: trustProfile.singleLimitCny,
        });
        return NextResponse.json({ request_id: clientRequestId, order: baseOrderPayload, paymentSession });
      } catch (providerError) {
        const code =
          providerError instanceof PaymentSessionError
            ? providerError.code
            : "LIUHAOYI_SESSION_FAILED";
        return NextResponse.json(
          {
            error: getOrderErrorMessage(providerError, "支付宝/微信支付服务暂时不可用"),
            code,
            order: baseOrderPayload,
          },
          { status: code === "LIUHAOYI_AMOUNT_LIMIT_EXCEEDED" ? 400 : 503 }
        );
      }
    }

    return NextResponse.json({ request_id: clientRequestId, order: baseOrderPayload });
  } catch (error) {
    console.error("[TempPhone Checkout] unexpected error", error);
    return NextResponse.json(
      { error: getOrderErrorMessage(error, "全球接码下单失败，请稍后重试") },
      { status: 500 }
    );
  }
}
