import { identity } from "@/lib/analytics/identity";
import { verifySupplierOrderFulfillmentReadiness } from "@/lib/providers/core/supplier-order-preflight";
import { NextResponse } from "next/server";
import { authorizeBitrefillStorefrontOrder } from "@/lib/providers/bitrefill/production-server";
import {
  BITREFILL_MAX_ORDER_QUANTITY,
  isBitrefillMetadata,
} from "@/lib/providers/bitrefill/daily-spend-cap.mjs";
import { freezeBitrefillOrderBinding } from "@/lib/providers/bitrefill/live-fulfillment";

import { checkOrderProductAvailability } from "@/lib/catalog/order-product-visibility.mjs";
import { evaluateCouponCostFloor, extractKnownUnitCostCny } from "@/lib/coupons/coupon-cost-floor.mjs";
import { syncSharedSkuCodeInventory } from "@/lib/products/sku-summary";
import { getOrderErrorMessage, listUserOrders } from "@/lib/orders/order-queries";
import { loadAuthorizedOrderReceiptSplits } from "@/lib/orders/receipt-split-server";
import { classifyBalancePaymentFailure } from "@/lib/orders/balance-payment-failure.mjs";
import { payOrderWithBalance } from "@/lib/orders/balance-payment-service";
import { recordOrderAgreementAcceptances, verifyCheckoutAgreements, type AgreementInput } from "@/lib/legal/legal-service";
import { isDeprecatedPaymentMethod, isDeprecatedPaymentProvider, normalizePaymentMethod } from "@/lib/payments/payment-methods";
import { assertLiuhaoyiPaymentAmount, isLiuhaoyiPaymentMethod } from "@/lib/payments/liuhaoyi-limits.mjs";
import { createPaymentSession, PaymentSessionError } from "@/lib/payments/payment-session-service";
import { getPaymentProviderCapabilities } from "@/lib/payments/providers";
import { providerAmountWithinLimits, providerSupportsChannel } from "@/lib/payments/provider-contracts.mjs";
import {
  calculateSiteFeeBreakdown,
  expectedSiteFeeRateForChannel,
  formatOnlinePaymentLimitMessage,
  isOnlineCnyOverLimit,
  maxApiPayableForChannel,
  onlineOrderPrincipal,
  ONLINE_PAYMENT_LIMIT_MESSAGE,
} from "@/lib/payments/online-payment-policy.mjs";
import { normalizeChannelRow } from "@/lib/payments/recharge-utils";
import { getPaymentClientIp } from "@/lib/payments/request-client-ip";
import { derivePaymentClientDevice } from "@/lib/payments/request-client-device.mjs";
import { createBep20PaymentSession, getBep20ErrorMessage } from "@/lib/payments/bep20-chain-service";
import { createTrc20PaymentSession, getTrc20ErrorMessage } from "@/lib/payments/trc20-chain-service";
import { getUserBep20UnderpaymentWalletCredits } from "@/lib/payments/bep20-underpayment-user";
import { isSyntheticGuestEmail } from "@/lib/admin/guest-email";
import { isGuestAuthUser } from "@/lib/auth/guest-user";
import { appendGuestOrderCookie } from "@/lib/security/guest-order-cookie";
import { boundedListInteger } from "@/lib/security/postgrest-sanitize";
import { checkRateLimit, checkRequestSize, getRequestSourceKey, getUserRateLimitKey } from "@/lib/security/rate-limit";
import { checkSilentBotGuard } from "@/lib/security/cf-bot-guard";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { assertUserBusinessAllowed, isAccountRestrictionError } from "@/lib/users/account-guard";
import {
  buildRiskBlockPayload,
  evaluateOrderRisk,
  isActiveRiskWhitelistedAdmin,
  riskResponseMessage,
  shouldBlockRisk,
} from "@/lib/risk/risk-service";
import { resolveUserPaymentTrustProfile } from "@/lib/risk/customer-trust-service";
import { notifyWatchedAccountFiatActivityBestEffort } from "@/lib/risk/precision-fraud-alerts";
import { normalizeCouponCode, isValidCouponCodeFormat } from "@/lib/coupons/coupon-service";
import { notifyTelegramNewOrder } from "@/lib/notifications/telegram";
import {
  computeOrderAmountsWithAddons,
  isValueAddedServiceSchemaMissing,
  mapValueAddedServiceError,
  parseSubmittedAddonIds,
  validateAddonsForQuantity,
} from "@/lib/addons/value-added-service";

export const dynamic = "force-dynamic";

const ORDER_CREATE_ALLOWED_KEYS = new Set([
  "product_id",
  "productId",
  "sku_id",
  "skuId",
  "quantity",
  "client_request_id",
  "clientRequestId",
  "contact_email",
  "customer_email",
  "customer_name",
  "customer_phone",
  "shipping_address",
  "customer_note",
  "payment_method",
  "paymentMethod",
  "coupon_code",
  "couponCode",
  "agreement_version_ids",
  "agreements",
  "addon_ids",
  "addonIds",
]);

type SupabaseRpcError = {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
};

const LEGACY_CREATE_ORDER_RPC_ARGS = [
  "p_product_id",
  "p_quantity",
  "p_customer_email",
  "p_customer_name",
  "p_customer_phone",
  "p_customer_note",
  "p_shipping_address",
];

function getSafeRpcError(error: unknown): SupabaseRpcError {
  const value = (error ?? {}) as Record<string, unknown>;
  return {
    code: typeof value.code === "string" ? value.code : null,
    message: typeof value.message === "string" ? value.message : null,
    details: typeof value.details === "string" ? value.details : null,
    hint: typeof value.hint === "string" ? value.hint : null,
  };
}

function isCreateOrderRpcSignatureMismatch(error: unknown) {
  const safe = getSafeRpcError(error);
  const text = `${safe.message ?? ""} ${safe.details ?? ""} ${safe.hint ?? ""}`;
  return (
    safe.code === "PGRST202" ||
    safe.code === "42883" ||
    /function .*create_order_with_item.* does not exist/i.test(text) ||
    /Could not find the function .*create_order_with_item/i.test(text) ||
    /No function matches the given name and argument types/i.test(text)
  );
}

function isSchemaCacheMissing(error: unknown) {
  const safe = getSafeRpcError(error);
  const text = `${safe.message ?? ""} ${safe.details ?? ""} ${safe.hint ?? ""}`;
  return (
    safe.code === "PGRST205" ||
    safe.code === "42P01" ||
    /Could not find the table/i.test(text) ||
    /schema cache/i.test(text)
  );
}

function logCreateOrderRpcError(input: {
  requestId: string;
  phase: string;
  error: unknown;
  paramNames: string[];
}) {
  const safe = getSafeRpcError(input.error);
  console.error("[Orders] create_order_with_item rpc failed", {
    request_id: input.requestId,
    phase: input.phase,
    code: safe.code,
    message: safe.message,
    details: safe.details,
    hint: safe.hint,
    param_names: input.paramNames,
  });
}

function getCreateOrderRpcFailure(error: unknown) {
  if (isCreateOrderRpcSignatureMismatch(error)) {
    return {
      status: 500,
      code: "ORDER_RPC_SIGNATURE_MISMATCH",
      error: "create_order_with_item RPC signature is incompatible with the current API payload. Check the function arguments or apply the matching migration.",
    };
  }

  if (isSchemaCacheMissing(error)) {
    return {
      status: 503,
      code: "ORDER_SCHEMA_CACHE_UNAVAILABLE",
      error: "Order schema or PostgREST schema cache is unavailable. Confirm migrations are applied and reload the schema cache.",
    };
  }

  return {
    status: 400,
    code: "ORDER_CREATE_FAILED",
    error: getOrderErrorMessage(error, "Order creation failed. Please try again later."),
  };
}

type OrderPostProcessStage =
  | "RPC_COMPLETED"
  | "ORDER_READ_STARTED"
  | "ORDER_READ_COMPLETED"
  | "ORDER_READ_FAILED"
  | "AGREEMENT_EVIDENCE_STARTED"
  | "AGREEMENT_EVIDENCE_COMPLETED"
  | "AGREEMENT_EVIDENCE_FAILED"
  | "BALANCE_PAYMENT_STARTED"
  | "BALANCE_PAYMENT_COMPLETED"
  | "BALANCE_PAYMENT_FAILED"
  | "AUTO_DELIVERY_STARTED"
  | "AUTO_DELIVERY_COMPLETED"
  | "AUTO_DELIVERY_FAILED"
  | "LOCAL_RESERVATION_STARTED"
  | "LOCAL_RESERVATION_COMPLETED"
  | "LOCAL_RESERVATION_RPC_FAILED"
  | "LOCAL_RESERVATION_RESULT_INVALID"
  | "LOCAL_PRIORITY_BLOCKED"
  | "LOCAL_DELIVERY_STARTED"
  | "LOCAL_DELIVERY_COMPLETED"
  | "LOCAL_DELIVERY_RPC_FAILED"
  | "DAJU_FALLBACK_STARTED"
  | "DAJU_FALLBACK_COMPLETED"
  | "DAJU_FALLBACK_FAILED"
  | "AUTO_DELIVERY_CIRCUIT_BREAKER"
  | "BEP20_SESSION_STARTED"
  | "BEP20_SESSION_COMPLETED"
  | "BEP20_SESSION_FAILED"
  | "TRC20_SESSION_STARTED"
  | "TRC20_SESSION_COMPLETED"
  | "TRC20_SESSION_FAILED"
  | "LIUHAOYI_SESSION_STARTED"
  | "LIUHAOYI_SESSION_COMPLETED"
  | "LIUHAOYI_SESSION_FAILED"
  | "RESPONSE_BUILD_COMPLETED"
  | "UNHANDLED_POSTPROCESSING_FAILED";

function logOrderPostProcess(input: {
  level?: "info" | "warn" | "error";
  requestId: string;
  stage: OrderPostProcessStage;
  orderId?: string | null;
  orderNo?: string | null;
  error?: unknown;
}) {
  const safe = input.error ? getSafeRpcError(input.error) : null;
  const safeMessage = safe?.code
    ? `Supabase operation failed (${safe.code})`
    : input.error
      ? "Application post-processing operation failed"
      : null;
  const payload = {
    request_id: input.requestId,
    stage: input.stage,
    order_id: input.orderId ?? null,
    order_no: input.orderNo ?? null,
    supabase_error_code: safe?.code ?? null,
    safe_error_message: safeMessage,
  };

  if (input.level === "error") {
    console.error("[Orders] create post-processing", payload);
  } else if (input.level === "warn") {
    console.warn("[Orders] create post-processing", payload);
  } else if (process.env.NODE_ENV !== "production") {
    console.info("[Orders] create post-processing", payload);
  }
}
export async function GET(request: Request) {
  try {
    if (!hasSupabaseServerConfig()) {
      return NextResponse.json({ error: "Supabase server configuration is missing." }, { status: 500 });
    }

    const supabase = getSupabaseServerClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
    }

    // Prevent unverified guest sessions from listing historical orders tied to a reused guest contact email.
    if (isGuestAuthUser(user)) {
      return NextResponse.json({ orders: [], count: 0, page: 1, pageSize: 10 });
    }

    const url = new URL(request.url);
    const page = boundedListInteger(url.searchParams.get("page"), 1, 1, 10000);
    const pageSize = boundedListInteger(url.searchParams.get("pageSize"), 20, 1, 100);
    const status = url.searchParams.get("status") ?? "all";
    const paymentStatus = url.searchParams.get("paymentStatus") ?? "all";
    const search = url.searchParams.get("search") ?? "";
    const customerEmail = url.searchParams.get("email") ?? "";
    const deliveryStatus = url.searchParams.get("deliveryStatus") ?? "all";
    const startDate = url.searchParams.get("startDate") ?? "";
    const endDate = url.searchParams.get("endDate") ?? "";
    const productSearch = url.searchParams.get("productSearch") ?? "";
    const skuSearch = url.searchParams.get("skuSearch") ?? "";

    const rawScope = (url.searchParams.get("scope") ?? "all").trim().toLowerCase();
    const orderScope: "all" | "mall" | "otp" =
      rawScope === "mall" || rawScope === "otp" ? rawScope : "all";

    const result = await listUserOrders(supabase, user.id, {
      page,
      pageSize,
      orderScope,
      status: status as never,
      paymentStatus: paymentStatus as never,
      search,
      customerEmail,
      deliveryStatus,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      productSearch,
      skuSearch,
    });

    const [walletCredits, splitFulfillments] = await Promise.all([
      getUserBep20UnderpaymentWalletCredits(
        result.orders.map((order) => String(order.id)),
        user.id,
      ),
      loadAuthorizedOrderReceiptSplits(result.orders),
    ]);
    const orders = result.orders.map((order) => ({
      ...order,
      bep20_underpayment_wallet_credit: walletCredits.get(String(order.id)) ?? null,
      receipt_split_fulfillment: splitFulfillments.get(String(order.id)) ?? null,
    }));

    return NextResponse.json({ ...result, orders });
  } catch (error) {
    console.error("[Orders] list failed", getOrderErrorMessage(error, "Order list failed"));
    return NextResponse.json(
      { error: getOrderErrorMessage(error, "Order list failed. Please try again later.") },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  let completedOrder: { requestId: string; orderId: string; orderNo: string | null } | null = null;

  try {
    if (!hasSupabaseServerConfig()) {
      return NextResponse.json({ error: "Supabase server configuration is missing." }, { status: 500 });
    }

    const supabase = getSupabaseServerClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.json({ error: "Please sign in before creating an order." }, { status: 401 });
    }

    const sizeError = checkRequestSize(request, 16 * 1024);
    if (sizeError) return sizeError;
    const isWhitelistedAdmin = await isActiveRiskWhitelistedAdmin(supabase, user.id);
    if (!isWhitelistedAdmin) {
      const botBlocked = checkSilentBotGuard(request, "orders.create");
      if (botBlocked) return botBlocked;
      const rateLimit = checkRateLimit("order_create", getUserRateLimitKey(user.id, "order_create"));
      if (!rateLimit.allowed) return rateLimit.response!;
      const ipRateLimit = checkRateLimit("order_create_ip", `order_create:${getRequestSourceKey(request)}`);
      if (!ipRateLimit.allowed) return ipRateLimit.response!;
    }

    try {
      await assertUserBusinessAllowed(supabase, user.id, "create_order");
    } catch (guardError) {
      if (isAccountRestrictionError(guardError)) {
        return NextResponse.json({ error: guardError.message, code: guardError.code }, { status: guardError.status });
      }
      throw guardError;
    }

    const body = (await request.json().catch(() => null)) as
      | {
          product_id?: string;
          productId?: string;
          sku_id?: string;
          skuId?: string;
          quantity?: number;
          client_request_id?: string;
          clientRequestId?: string;
          contact_email?: string;
          customer_email?: string;
          customer_name?: string;
          customer_phone?: string;
          shipping_address?: Record<string, unknown> | null;
          customer_note?: string;
          payment_method?: string;
          paymentMethod?: string;
          coupon_code?: string;
          couponCode?: string;
          agreement_version_ids?: AgreementInput[];
          agreements?: AgreementInput[];
          addon_ids?: unknown;
          addonIds?: unknown;
        }
      | null;

    if (!body || Object.keys(body).some((key) => !ORDER_CREATE_ALLOWED_KEYS.has(key))) {
      return NextResponse.json({ error: "Invalid order parameters." }, { status: 400 });
    }

    const productId = String(body.product_id ?? body.productId ?? "").trim();
    const skuId = String(body.sku_id ?? body.skuId ?? "").trim() || null;
    const clientRequestId = String(body.client_request_id ?? body.clientRequestId ?? "").trim();
    const quantityValue = Number(body.quantity ?? 1);
    const quantity = Math.floor(quantityValue);
    const rawCustomerEmail = body.customer_email?.trim() || body.contact_email?.trim() || user.email || null;
    const customerEmail = rawCustomerEmail ? rawCustomerEmail.toLowerCase() : null;
    const customerName = body.customer_name?.trim() || null;
    const customerPhone = body.customer_phone?.trim() || null;
    const customerNote = body.customer_note?.trim() || null;
    const paymentMethod = normalizePaymentMethod(body.payment_method ?? body.paymentMethod ?? "balance");
    const persistedPaymentMethod = paymentMethod === "wechat_pay" ? "wechat" : paymentMethod;
    const agreementInputs = Array.isArray(body.agreements) ? body.agreements : body.agreement_version_ids;

    if (!productId) {
      return NextResponse.json({ error: "Please select a product." }, { status: 400 });
    }

    if (!Number.isInteger(quantityValue) || quantity <= 0 || quantity > 999) {
      return NextResponse.json({ error: "Invalid quantity." }, { status: 400 });
    }

    const parsedAddons = parseSubmittedAddonIds(body.addon_ids ?? body.addonIds);
    if (!parsedAddons.ok) {
      return NextResponse.json({ error: parsedAddons.error, code: parsedAddons.code }, { status: 400 });
    }
    const submittedAddonIds = parsedAddons.ids;
    const addonQtyCheck = validateAddonsForQuantity(quantity, submittedAddonIds);
    if (!addonQtyCheck.ok) {
      return NextResponse.json({ error: addonQtyCheck.error, code: addonQtyCheck.code }, { status: 400 });
    }

    if (!clientRequestId || clientRequestId.length > 120) {
      return NextResponse.json({ error: "Missing valid client request id." }, { status: 400 });
    }

    if (!customerEmail) {
      return NextResponse.json({ error: "Please enter a contact email." }, { status: 400 });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      return NextResponse.json({ error: "Invalid contact email format." }, { status: 400 });
    }

    if (isSyntheticGuestEmail(customerEmail)) {
      return NextResponse.json(
        { error: "请填写您的真实接收邮箱，不能使用系统临时游客邮箱。", code: "SYNTHETIC_GUEST_EMAIL_FORBIDDEN" },
        { status: 400 }
      );
    }

    if (!paymentMethod) {
      return NextResponse.json({ error: "Unsupported payment method." }, { status: 400 });
    }

    if (isDeprecatedPaymentMethod(paymentMethod)) {
      return NextResponse.json(
        { error: "该支付渠道已停用，不再支持新下单，请选择其他支付方式。", code: "CHANNEL_DEPRECATED" },
        { status: 400 }
      );
    }

    if (!["balance", "usdt_bep20", "usdt_trc20", "alipay", "alipay_invoice", "wechat_pay"].includes(paymentMethod)) {
      return NextResponse.json({ error: "This payment method is not available yet." }, { status: 400 });
    }

    if (isGuestAuthUser(user) && paymentMethod === "balance") {
      return NextResponse.json(
        { error: "游客下单暂不支持账户余额支付，请先登录正式账号或选择在线支付。", code: "GUEST_BALANCE_PAYMENT_FORBIDDEN" },
        { status: 403 }
      );
    }

    const availability = await checkOrderProductAvailability(supabase, productId);
    if (!availability.available) {
      if (availability.reason === "check_failed") {
        return NextResponse.json(
          { error: "商品可用性检查失败，请稍后重试", code: "PRODUCT_AVAILABILITY_CHECK_FAILED" },
          { status: 503 },
        );
      }
      return NextResponse.json(
        { error: "商品当前不可购买", code: "PRODUCT_UNAVAILABLE" },
        { status: 404 },
      );
    }

    let verifiedAgreements;
    try {
      verifiedAgreements = await verifyCheckoutAgreements(supabase, agreementInputs);
    } catch (agreementError) {
      return NextResponse.json(
        { error: getOrderErrorMessage(agreementError, "Please confirm current order agreements.") },
        { status: 400 }
      );
    }

    const trustedReader = getSupabaseServiceRoleClient() ?? supabase;

    const { count: activeSkuCount, error: skuCountError } = await trustedReader
      .from("product_skus")
      .select("id", { count: "exact", head: true })
      .eq("product_id", productId);

    if (skuCountError) {
      return NextResponse.json(
        { error: getOrderErrorMessage(skuCountError, "SKU information could not be loaded. Please try again later.") },
        { status: 400 }
      );
    }

    const { data: skuMode, error: skuModeError } = await trustedReader
      .from("products")
      .select("has_skus,delivery_type,slug,metadata")
      .eq("id", productId)
      .maybeSingle();
    if (skuModeError) return NextResponse.json({ error: "商品规格校验失败" }, { status: 503 });
    let resolvedSkuId = skuId;
    if (((activeSkuCount ?? 0) > 0 || skuMode?.has_skus === true) && !resolvedSkuId) {
      if ((activeSkuCount ?? 0) === 1) {
        const { data: onlyActiveSku } = await trustedReader
          .from("product_skus")
          .select("id")
          .eq("product_id", productId)
          .eq("status", "active")
          .limit(1)
          .maybeSingle();
        if (onlyActiveSku?.id) {
          resolvedSkuId = String(onlyActiveSku.id);
        }
      }
      if (!resolvedSkuId) {
        return NextResponse.json({ error: "请选择商品规格后再提交订单" }, { status: 400 });
      }
    }

    // Storefront policy: never block customer checkout on upstream supplier availability.
    // Upstream stock/cost/balance guards run strictly after payment in canonical fulfillment,
    // routing any fulfillment anomaly to manual review + Telegram alert.

    // Server-side enforcement for physical shipping address and Muse invite boost inputs (P0-07).
    const selectedSkuMeta = resolvedSkuId
      ? (
          await trustedReader
            .from("product_skus")
            .select("delivery_type,metadata")
            .eq("id", resolvedSkuId)
            .eq("product_id", productId)
            .maybeSingle()
        ).data
      : null;
    const effectiveDeliveryType = String(selectedSkuMeta?.delivery_type ?? skuMode?.delivery_type ?? "").trim().toLowerCase();
    if (effectiveDeliveryType === "shipping") {
      const addr =
        body.shipping_address && typeof body.shipping_address === "object" && !Array.isArray(body.shipping_address)
          ? (body.shipping_address as Record<string, unknown>)
          : null;
      const recipientName = String(addr?.recipient ?? addr?.recipient_name ?? addr?.name ?? customerName ?? "").trim();
      const recipientPhone = String(addr?.phone ?? customerPhone ?? "").trim();
      const addressLine = String(addr?.address_line1 ?? addr?.address ?? addr?.detail ?? addr?.street ?? "").trim();
      if (!addr || !recipientName || !recipientPhone || !addressLine) {
        return NextResponse.json(
          { error: "实物配送商品必须填写完整的收件人、联系电话与收货地址", code: "SHIPPING_ADDRESS_REQUIRED" },
          { status: 400 }
        );
      }
    }

    const productMetaRec =
      skuMode?.metadata && typeof skuMode.metadata === "object" && !Array.isArray(skuMode.metadata)
        ? (skuMode.metadata as Record<string, unknown>)
        : {};
    const skuMetaRec =
      selectedSkuMeta?.metadata && typeof selectedSkuMeta.metadata === "object" && !Array.isArray(selectedSkuMeta.metadata)
        ? (selectedSkuMeta.metadata as Record<string, unknown>)
        : {};
    const bindingRec = (
      (skuMetaRec.supplier_binding && typeof skuMetaRec.supplier_binding === "object" ? skuMetaRec.supplier_binding : null) ??
      (productMetaRec.supplier_binding && typeof productMetaRec.supplier_binding === "object" ? productMetaRec.supplier_binding : null) ??
      {}
    ) as Record<string, unknown>;
    const inputsMappingRec = (
      bindingRec.inputs_mapping && typeof bindingRec.inputs_mapping === "object"
        ? bindingRec.inputs_mapping
        : bindingRec.supplier_inputs_mapping && typeof bindingRec.supplier_inputs_mapping === "object"
          ? bindingRec.supplier_inputs_mapping
          : {}
    ) as Record<string, unknown>;
    const bindingSkuStr = String(bindingRec.supplier_sku ?? bindingRec.supplier_sku_id ?? bindingRec.sku ?? "").trim();
    const productSlugLower = String(skuMode?.slug ?? "").trim().toLowerCase();
    const requiresMuseInviteCode =
      "invite_code" in inputsMappingRec ||
      bindingSkuStr === "2422" ||
      productSlugLower.includes("muse-invite-boost");
    if (requiresMuseInviteCode) {
      const noteStr = String(customerNote ?? "").trim();
      const matchedInvite =
        noteStr.match(/(?:邀请码|invite[_\s-]?code)\s*[:：=]?\s*([A-Za-z0-9]{6})\b/i)?.[1] ??
        (/^[A-Za-z0-9]{6}$/.test(noteStr) ? noteStr : null);
      if (!matchedInvite) {
        return NextResponse.json(
          { error: "该助力商品需要填写正确的 6 位字母/数字 Muse 邀请码后才能下单", code: "MUSE_INVITE_CODE_REQUIRED" },
          { status: 400 }
        );
      }
      if (quantity > 30) {
        return NextResponse.json(
          { error: "单次最多支持 30 次助力，请调整购买数量", code: "MUSE_INVITE_QUANTITY_EXCEEDED" },
          { status: 400 }
        );
      }
    }

    const isBitrefillOrder =
      isBitrefillMetadata(skuMetaRec, productSlugLower) ||
      isBitrefillMetadata(productMetaRec, productSlugLower) ||
      isBitrefillMetadata(bindingRec);
    if (isBitrefillOrder && quantity > BITREFILL_MAX_ORDER_QUANTITY) {
      return NextResponse.json(
        {
          error: `该商品单笔最多支持购买 ${BITREFILL_MAX_ORDER_QUANTITY} 张，超过 ${BITREFILL_MAX_ORDER_QUANTITY} 张请联系客服人工处理`,
          code: "BITREFILL_QUANTITY_EXCEEDED",
        },
        { status: 400 }
      );
    }

    const normalizedCouponCode = normalizeCouponCode(body.coupon_code ?? body.couponCode);
    let precheckedCouponDiscount = 0;
    let precheckedCouponMinOrder = 0;
    let couponAlreadyAppliedOnExistingOrder = false;
    let existingOrderIdForReq: string | null = null;

    // The order RPC can return an existing order on a retry, including orders without coupons.
    let notifyOnCreation = true;
    if (!normalizedCouponCode && clientRequestId) {
      const { data, error } = await trustedReader.from("orders").select("id")
        .eq("user_id", user.id).eq("client_request_id", clientRequestId).maybeSingle();
      notifyOnCreation = !error && !data;
    }
    if (normalizedCouponCode) {
      if (!isValidCouponCodeFormat(normalizedCouponCode)) {
        return NextResponse.json({ error: "优惠券码格式无效", code: "COUPON_INVALID_FORMAT" }, { status: 400 });
      }
      const precheckService = getSupabaseServiceRoleClient();
      if (!precheckService) {
        return NextResponse.json({ error: "优惠券服务暂不可用", code: "COUPON_SERVICE_UNAVAILABLE" }, { status: 503 });
      }

      // If retrying an existing unpaid order with the same client_request_id + same coupon,
      // do not block with COUPON_EXHAUSTED (e.g. balance insufficient retry on a single-use coupon).
      const { data: existingOrderByReq, error: lookupError } = await precheckService
        .from("orders")
        .select("id,coupon_code,discount_amount")
        .eq("user_id", user.id)
        .eq("client_request_id", clientRequestId)
        .maybeSingle();

      if (lookupError) {
        return NextResponse.json({ error: "暂时无法核对原订单，请稍后重试", code: "ORDER_LOOKUP_UNAVAILABLE" }, { status: 503 });
      }
      if (existingOrderByReq?.id) {
        existingOrderIdForReq = String(existingOrderByReq.id);
      }

      if (
        existingOrderByReq &&
        String(existingOrderByReq.coupon_code ?? "").trim().toUpperCase() === normalizedCouponCode
      ) {
        couponAlreadyAppliedOnExistingOrder = true;
        precheckedCouponDiscount = Math.max(0, Number(existingOrderByReq.discount_amount ?? 0));
      } else {
        if (existingOrderIdForReq) {
          const [psRes, chainRes] = await Promise.all([
            precheckService.from("payment_sessions").select("id").eq("business_type", "order").eq("business_id", existingOrderIdForReq).limit(1),
            precheckService.from("chain_payment_sessions").select("id").eq("order_id", existingOrderIdForReq).limit(1),
          ]);
          if ((psRes.data?.length ?? 0) > 0 || (chainRes.data?.length ?? 0) > 0) {
            return NextResponse.json(
              { error: "该订单已创建支付会话，不支持追加或修改优惠券，请重新下单", code: "ORDER_PAYMENT_SESSION_ALREADY_CREATED" },
              { status: 409 }
            );
          }
        }
        const { data: couponRow, error: couponErr } = await precheckService
          .from("coupons")
          .select("id,status,used_count,max_uses,starts_at,expires_at,discount_amount,min_order_amount")
          .eq("code", normalizedCouponCode)
          .maybeSingle();
        if (couponErr) {
          return NextResponse.json({ error: "优惠券服务暂不可用，请稍后重试", code: "COUPON_CHECK_FAILED" }, { status: 503 });
        }
        if (!couponRow) {
          return NextResponse.json({ error: "优惠券不存在或无效", code: "COUPON_NOT_FOUND" }, { status: 400 });
        }
        if (couponRow.status === "disabled") {
          return NextResponse.json({ error: "该优惠券已停用", code: "COUPON_DISABLED" }, { status: 400 });
        }
        if (couponRow.status === "exhausted" || Number(couponRow.used_count ?? 0) >= Number(couponRow.max_uses ?? 1)) {
          return NextResponse.json({ error: "该优惠券已被使用完", code: "COUPON_EXHAUSTED" }, { status: 400 });
        }
        const nowMs = Date.now();
        if (couponRow.starts_at && Date.parse(String(couponRow.starts_at)) > nowMs) {
          return NextResponse.json({ error: "该优惠券尚未到生效时间", code: "COUPON_NOT_STARTED" }, { status: 400 });
        }
        if (couponRow.expires_at && Date.parse(String(couponRow.expires_at)) < nowMs) {
          return NextResponse.json({ error: "该优惠券已过期", code: "COUPON_EXPIRED" }, { status: 400 });
        }
        precheckedCouponDiscount = Math.max(0, Number(couponRow.discount_amount ?? 0));
        precheckedCouponMinOrder = Math.max(0, Number(couponRow.min_order_amount ?? 0));
      }
    }

    const isUsdtChainOrder = paymentMethod === "usdt_bep20" || paymentMethod === "usdt_trc20";
    let riskOrderAmount: number | null = null;
    let riskPaymentChannel: string = persistedPaymentMethod ?? "balance";

    const isFiatOnlineOrder = isLiuhaoyiPaymentMethod(paymentMethod) && !isUsdtChainOrder;
    const trustProfile = await resolveUserPaymentTrustProfile(trustedReader, {
      userId: user.id,
      isGuest: isGuestAuthUser(user),
      accountCreatedAt: user.created_at ?? null,
    });

    if (isFiatOnlineOrder && trustProfile.blockFiatOrder) {
      void notifyWatchedAccountFiatActivityBestEffort({
        userId: user.id,
        email: customerEmail || user.email || null,
        riskStatus: trustProfile.riskStatus,
        blockFiatOrder: trustProfile.blockFiatOrder,
        blockFiatRecharge: trustProfile.blockFiatRecharge,
        actionType: "order",
        blocked: true,
        channelCode: paymentMethod,
      }).catch(() => undefined);
      return NextResponse.json(
        {
          error: "当前账号暂不支持微信/支付宝在线支付，请联系客服解除风控或切换余额 / USDT 支付",
          code: "ACCOUNT_FIAT_ORDER_BLOCKED",
          riskBlocked: true,
          contactSupport: true,
          isNewAccountRisk: trustProfile.newAccountRestricted,
          limitCny: trustProfile.singleLimitCny,
          tierCode: trustProfile.tierCode,
          tierLabel: trustProfile.tierLabel,
          nextTierHint: trustProfile.nextTierHint,
        },
        { status: 403 }
      );
    }

    const precheckedAddonUnitPrices: number[] = [];
    if (submittedAddonIds.length > 0) {
      const { data: boundAddons, error: boundAddonsError } = await trustedReader
        .from("product_value_added_services")
        .select("service_id,override_price,value_added_services!inner(id,default_price,is_active)")
        .eq("product_id", productId)
        .eq("enabled", true)
        .in("service_id", submittedAddonIds)
        .eq("value_added_services.is_active", true);

      if (boundAddonsError) {
        if (isValueAddedServiceSchemaMissing(boundAddonsError)) {
          return NextResponse.json(
            { error: "增值服务功能尚未完成数据库初始化，请暂不勾选增值服务或稍后重试", code: "ADDON_SCHEMA_UNAVAILABLE" },
            { status: 503 }
          );
        }
        return NextResponse.json(
          { error: "增值服务校验失败，请稍后重试", code: "ADDON_CHECK_FAILED" },
          { status: 503 }
        );
      }

      const validAddonRows = (boundAddons ?? []) as Array<Record<string, unknown>>;
      if (validAddonRows.length !== submittedAddonIds.length) {
        return NextResponse.json(
          { error: "所选增值服务已停用或未绑定当前商品，请刷新页面后重试", code: "ADDON_SERVICE_UNAVAILABLE" },
          { status: 400 }
        );
      }

      for (const row of validAddonRows) {
        const svcRaw = Array.isArray(row.value_added_services)
          ? row.value_added_services[0]
          : row.value_added_services;
        const svc = (svcRaw && typeof svcRaw === "object" ? svcRaw : {}) as Record<string, unknown>;
        const overridePrice = row.override_price === null || row.override_price === undefined ? null : Number(row.override_price);
        const defaultPrice = Number(svc.default_price ?? 0);
        const unitPrice = overridePrice !== null && Number.isFinite(overridePrice) ? overridePrice : defaultPrice;
        if (!Number.isFinite(unitPrice) || unitPrice < 0) {
          return NextResponse.json(
            { error: "增值服务定价异常，请联系客服处理", code: "ADDON_PRICE_INVALID" },
            { status: 400 }
          );
        }
        precheckedAddonUnitPrices.push(Number(unitPrice.toFixed(2)));
      }
    }

    const priceResultForPreflight = resolvedSkuId
      ? await trustedReader.from("product_skus").select("price,metadata").eq("id", resolvedSkuId).eq("product_id", productId).eq("status", "active").maybeSingle()
      : await trustedReader.from("products").select("price,metadata").eq("id", productId).eq("status", "active").maybeSingle();

    const eligiblePreflightDiscount = (rawPrincipal: number) =>
      rawPrincipal >= precheckedCouponMinOrder ? precheckedCouponDiscount : 0;

    if (priceResultForPreflight.data) {
      const rawPrincipal = Number(onlineOrderPrincipal(priceResultForPreflight.data.price, quantity));
      const appliedDiscount = eligiblePreflightDiscount(rawPrincipal);
      if (appliedDiscount > 0) {
        const unitCostCny = extractKnownUnitCostCny((priceResultForPreflight.data as { metadata?: unknown }).metadata);
        const costFloor = evaluateCouponCostFloor({
          unitPriceCny: priceResultForPreflight.data.price,
          quantity,
          couponDiscountCny: appliedDiscount,
          unitCostCny,
        });
        if (!costFloor.allowed) {
          return NextResponse.json(
            {
              error: "该优惠券折后价低于商品成本底线，暂不可用于此商品，请取消用券或更换商品",
              code: "COUPON_BELOW_COST_FLOOR",
            },
            { status: 400 }
          );
        }
      }
      if (Number.isFinite(rawPrincipal) && rawPrincipal > 0) {
        const computed = computeOrderAmountsWithAddons({
          unitPrice: priceResultForPreflight.data.price,
          quantity,
          discountAmount: appliedDiscount,
          addonUnitPrices: precheckedAddonUnitPrices,
        });
        riskOrderAmount = computed.totalAmount;
      }
    }

    if (isLiuhaoyiPaymentMethod(paymentMethod) || isUsdtChainOrder) {
      const channelCode = isUsdtChainOrder
        ? paymentMethod
        : paymentMethod === "wechat_pay"
          ? "wechat"
          : paymentMethod === "alipay_invoice"
            ? "alipay_invoice"
            : "alipay";
      riskPaymentChannel = channelCode;
      const { data: channelData, error: channelError } = await trustedReader
        .from("payment_channels")
        .select("channel,code,enabled,configured,display_name,currency,network,min_amount,minimum_amount,fee_rate,provider,provider_name,public_config,sort_order")
        .or(`code.eq.${channelCode},channel.eq.${channelCode}`)
        .eq("enabled", true)
        .eq("configured", true)
        .maybeSingle();
      const channel = channelData ? normalizeChannelRow(channelData as Record<string, unknown>) : null;
      if (channelError || !channel?.enabled) {
        return NextResponse.json({ error: "支付渠道当前不可用", code: "CHANNEL_UNAVAILABLE" }, { status: 503 });
      }
      if (!isUsdtChainOrder && (channel.provider === "liuhaoyi" || isDeprecatedPaymentProvider(channel.provider))) {
        return NextResponse.json(
          { error: "该支付通道（含六号易/币安占位）已停用新下单，请切换德云付（支付宝/微信）或其他可用渠道。", code: "PAYMENT_PROVIDER_DEPRECATED" },
          { status: 400 }
        );
      }
      if (priceResultForPreflight.error || !priceResultForPreflight.data) {
        return NextResponse.json({ error: "无法确认商品支付金额，请刷新页面后重试", code: "LIUHAOYI_AMOUNT_UNAVAILABLE" }, { status: 503 });
      }
      const rawPrincipalStr = onlineOrderPrincipal(priceResultForPreflight.data.price, quantity);
      const rawPrincipalNum = Number(rawPrincipalStr);
      if (!rawPrincipalStr || !Number.isFinite(rawPrincipalNum) || rawPrincipalNum <= 0) {
        return NextResponse.json({ error: "商品金额格式无效", code: "ORDER_AMOUNT_INVALID" }, { status: 400 });
      }
      const computedForPayment = computeOrderAmountsWithAddons({
        unitPrice: priceResultForPreflight.data.price,
        quantity,
        discountAmount: eligiblePreflightDiscount(rawPrincipalNum),
        addonUnitPrices: precheckedAddonUnitPrices,
      });
      const principalAmount = computedForPayment.totalAmount.toFixed(2);
      const feeBreakdown = !isUsdtChainOrder
        ? calculateSiteFeeBreakdown(principalAmount, channel.feeRate)
        : null;
      const apiPayableAmount = feeBreakdown ? feeBreakdown.apiPayable : principalAmount;
      // Evaluate fiat order risk using order principal (excluding site/cashier fees) to stay
      // consistent with the single-order principal limit.
      riskOrderAmount = Number(principalAmount);

      const effectiveSingleLimitCny = trustProfile.singleLimitCny;
      const limitMessage = formatOnlinePaymentLimitMessage(effectiveSingleLimitCny, {
        isNewAccountRestricted: trustProfile.newAccountRestricted,
        tierLabel: trustProfile.tierLabel,
      });
      if (!isUsdtChainOrder && isOnlineCnyOverLimit(principalAmount, effectiveSingleLimitCny)) {
        return NextResponse.json(
          {
            error: limitMessage,
            code: "ONLINE_PAYMENT_LIMIT_EXCEEDED",
            riskBlocked: true,
            contactSupport: true,
            isNewAccountRisk: trustProfile.newAccountRestricted,
            limitCny: effectiveSingleLimitCny,
            tierCode: trustProfile.tierCode,
            tierLabel: trustProfile.tierLabel,
            nextTierHint: trustProfile.nextTierHint,
          },
          { status: 400 }
        );
      }
      if (channel.provider === "snpay") {
        const expectedFeeRate = expectedSiteFeeRateForChannel(channel.code);
        if (Math.abs(channel.feeRate - expectedFeeRate) > 0.000001) {
          return NextResponse.json(
            { error: expectedFeeRate > 0 ? "支付渠道手续费配置异常" : "支付平台手续费由收银台收取，本站不得重复加费", code: "SNPAY_FEE_CONFIGURATION_INVALID" },
            { status: 503 }
          );
        }
      }
      if (channel.provider === "liuhaoyi") {
        try {
          assertLiuhaoyiPaymentAmount(apiPayableAmount, effectiveSingleLimitCny);
        } catch (amountError) {
          return NextResponse.json(
            {
              error: getOrderErrorMessage(amountError, limitMessage),
              code: "LIUHAOYI_AMOUNT_LIMIT_EXCEEDED",
              riskBlocked: true,
              contactSupport: true,
              isNewAccountRisk: trustProfile.newAccountRestricted,
              limitCny: effectiveSingleLimitCny,
              tierCode: trustProfile.tierCode,
              tierLabel: trustProfile.tierLabel,
              nextTierHint: trustProfile.nextTierHint,
            },
            { status: 400 }
          );
        }
      }
      const capability = getPaymentProviderCapabilities(channel.provider);
      const effectiveChannel = {
        ...channel,
        minimumAmount: 0.01,
        maximumAmount: !isUsdtChainOrder
          ? maxApiPayableForChannel(channel.code, effectiveSingleLimitCny)
          : Math.max(channel.maximumAmount ?? 1000000, capability.maximumAmount ?? 1000000),
      };
      if (!isUsdtChainOrder && (!providerSupportsChannel(capability, channel.code, "CNY")
        || !providerAmountWithinLimits(capability, effectiveChannel, Number(apiPayableAmount)))) {
        return NextResponse.json(
          {
            error: limitMessage,
            code: "PROVIDER_AMOUNT_OR_CHANNEL_UNSUPPORTED",
            riskBlocked: true,
            contactSupport: true,
            isNewAccountRisk: trustProfile.newAccountRestricted,
            limitCny: effectiveSingleLimitCny,
            tierCode: trustProfile.tierCode,
            tierLabel: trustProfile.tierLabel,
            nextTierHint: trustProfile.nextTierHint,
          },
          { status: 400 }
        );
      }
    }

    const risk = await evaluateOrderRisk({
      supabase: trustedReader,
      request,
      userId: user.id,
      businessId: clientRequestId,
      requestId: clientRequestId,
      accountCreatedAt: user.created_at ?? null,
      orderAmount: riskOrderAmount,
      currency: "CNY",
      paymentChannel: riskPaymentChannel,
      productId,
      skuId: resolvedSkuId,
      quantity,
      customerEmail,
      trustProfile,
      riskContext: {
        has_sku: Boolean(resolvedSkuId),
        has_shipping_address: Boolean(body.shipping_address),
        payment_method: riskPaymentChannel,
        trust_tier: trustProfile.tierCode,
        trust_single_limit: trustProfile.singleLimitCny,
      },
    });

    if (shouldBlockRisk(risk)) {
      return NextResponse.json(
        {
          error: riskResponseMessage(risk),
          code: "ORDER_RISK_BLOCKED",
          ...buildRiskBlockPayload(risk, trustProfile),
          risk: {
            level: risk.risk_level,
            score: risk.risk_score,
            action: risk.recommended_action,
            requestId: risk.request_id,
          },
        },
        { status: 403 }
      );
    }

    const orderPayload: Record<string, unknown> = {
      p_product_id: productId,
      p_quantity: quantity,
      p_customer_email: customerEmail,
      p_customer_name: customerName,
      p_customer_phone: customerPhone,
      p_customer_note: customerNote,
      p_shipping_address: body.shipping_address ?? null,
      p_payment_method: persistedPaymentMethod,
      p_client_request_id: clientRequestId,
    };

    if (resolvedSkuId) {
      orderPayload.p_sku_id = resolvedSkuId;
    }

    if (submittedAddonIds.length > 0) {
      orderPayload.p_addon_ids = submittedAddonIds;
    }

    // Narrow PIN-only preflight. Existing Daju/payment branches are unchanged.
    try {
      await authorizeBitrefillStorefrontOrder({ userId:user.id, productId, skuId: resolvedSkuId, quantity, clientRequestId });
    } catch {
      return NextResponse.json({ error:"This PIN product is not currently available for purchase.", code:"BITREFILL_PIN_ORDER_UNAVAILABLE" }, { status:503 });
    }

    const supplierPreflight = await verifySupplierOrderFulfillmentReadiness(trustedReader, {
      productId,
      skuId: resolvedSkuId,
      quantity,
    });
    if (!supplierPreflight.ok) {
      return NextResponse.json(
        { error: supplierPreflight.message, code: supplierPreflight.code },
        { status: supplierPreflight.status }
      );
    }

    let { data, error } = await supabase.rpc("create_order_with_item", orderPayload);

    if (error?.message === "KUAJINGZY_SELLABLE_CAP_EXHAUSTED") {
      return NextResponse.json(
        { error: "商品当前不可购买，请刷新后重试", code: "KUAJINGZY_ORDER_UNAVAILABLE" },
        { status: 409 }
      );
    }

    if (error) {
      const addonRpcError = mapValueAddedServiceError(String(error.message ?? ""));
      if (addonRpcError) {
        return NextResponse.json(
          { error: addonRpcError.error, code: addonRpcError.code },
          { status: addonRpcError.status }
        );
      }

      logCreateOrderRpcError({
        requestId: clientRequestId,
        phase: "extended_signature",
        error,
        paramNames: Object.keys(orderPayload),
      });

      if (isCreateOrderRpcSignatureMismatch(error)) {
        if (submittedAddonIds.length > 0) {
          return NextResponse.json(
            {
              error: "增值服务下单函数尚未完成数据库迁移，请暂不勾选增值服务或稍后重试。",
              code: "ORDER_RPC_ADDON_SIGNATURE_UNSUPPORTED",
            },
            { status: 503 }
          );
        }
        if (skuId) {
          return NextResponse.json(
            {
              error: "Current create_order_with_item RPC does not support SKU parameters. Apply the multi-SKU order migration and retry.",
              code: "ORDER_RPC_SKU_SIGNATURE_UNSUPPORTED",
            },
            { status: 500 }
          );
        }

        const legacyOrderPayload: Record<string, unknown> = {
          p_product_id: productId,
          p_quantity: quantity,
          p_customer_email: customerEmail,
          p_customer_name: customerName,
          p_customer_phone: customerPhone,
          p_customer_note: customerNote,
          p_shipping_address: body.shipping_address ?? null,
        };

        const legacyResult = await supabase.rpc("create_order_with_item", legacyOrderPayload);
        data = legacyResult.data;
        error = legacyResult.error;

        if (error) {
          logCreateOrderRpcError({
            requestId: clientRequestId,
            phase: "legacy_signature",
            error,
            paramNames: LEGACY_CREATE_ORDER_RPC_ARGS,
          });
        }
      }
    }

    if (error) {
      const failure = getCreateOrderRpcFailure(error);
      return NextResponse.json(
        { error: failure.error, code: failure.code },
        { status: failure.status }
      );
    }

    // PostgreSQL TABLE-returning RPCs are represented by PostgREST as an array.
    const created = Array.isArray(data) ? data[0] : data;
    const orderId = String((created as { id?: unknown; order_id?: unknown } | null)?.id ?? (created as { order_id?: unknown } | null)?.order_id ?? "");
    const rpcOrderNo = String((created as { order_no?: unknown } | null)?.order_no ?? "").trim() || null;
    if (!orderId) {
      return NextResponse.json(
        {
          error: "Order creation returned an invalid result. Please contact support with the request id.",
          code: "ORDER_CREATED_RESULT_INVALID",
          request_id: clientRequestId,
          order_no: rpcOrderNo,
        },
        { status: 500 }
      );
    }

    completedOrder = { requestId: clientRequestId, orderId, orderNo: rpcOrderNo };
    // Optional attribution must never reject or roll back a completed checkout.
    try {
      const [visitor, session] = (request.headers.get("x-visit") ?? "").split(".");
      const keys = identity(visitor, session);
      if (keys) await getSupabaseServiceRoleClient()?.from("behavior_events")
        .upsert({ ...keys, kind: "order", order_id: orderId, product_id: productId, sku_id: resolvedSkuId || null },
          { onConflict: "order_id", ignoreDuplicates: true }).abortSignal(AbortSignal.timeout(600));
    } catch { /* fail open */ }
    logOrderPostProcess({ requestId: clientRequestId, stage: "RPC_COMPLETED", orderId, orderNo: rpcOrderNo });

    await freezeBitrefillOrderBinding(getSupabaseServiceRoleClient(), {
      orderId,
      productId,
      skuId: resolvedSkuId,
    });

    if (resolvedSkuId) {
      const serviceForSync = getSupabaseServiceRoleClient();
      if (serviceForSync) {
        await syncSharedSkuCodeInventory(serviceForSync, [resolvedSkuId]);
      }
    }

    if (normalizedCouponCode && !couponAlreadyAppliedOnExistingOrder) {
      const couponService = getSupabaseServiceRoleClient();
      if (!couponService) {
        if (existingOrderIdForReq) {
          return NextResponse.json({ error: "优惠券核销服务暂不可用", code: "COUPON_SERVICE_UNAVAILABLE" }, { status: 503 });
        }
        try {
          await supabase.rpc("cancel_unpaid_order", {
            p_order_id: orderId,
            p_reason: "coupon_service_unavailable",
          });
        } catch {
          // Best-effort rollback when service role is unavailable
        }
        return NextResponse.json({ error: "优惠券核销服务暂不可用", code: "COUPON_SERVICE_UNAVAILABLE" }, { status: 503 });
      }
      const { data: couponApplyRaw, error: couponApplyErr } = await couponService.rpc("apply_coupon_to_order", {
        p_order_id: orderId,
        p_user_id: user.id,
        p_coupon_code: normalizedCouponCode,
      });
      const couponApply = (couponApplyRaw ?? null) as { ok?: boolean; code?: string; error?: string; final_amount?: number } | null;
      if (couponApplyErr || !couponApply?.ok) {
        // Never cancel an already-existing order on an idempotent retry or when another coupon was already applied.
        if (!existingOrderIdForReq && couponApply?.code !== "ORDER_COUPON_ALREADY_APPLIED") {
          try {
            const { error: cancelErr } = await supabase.rpc("cancel_unpaid_order", {
              p_order_id: orderId,
              p_reason: "coupon_apply_failed",
            });
            if (cancelErr) {
              console.error("[Orders] coupon rollback cancel_unpaid_order failed", {
                orderId,
                message: cancelErr.message,
              });
            } else if (resolvedSkuId) {
              await syncSharedSkuCodeInventory(couponService, [resolvedSkuId]);
            }
          } catch (cancelErr) {
            console.error("[Orders] coupon rollback cancel_unpaid_order threw", {
              orderId,
              message: cancelErr instanceof Error ? cancelErr.message : String(cancelErr),
            });
          }
        }
        return NextResponse.json(
          {
            error: couponApply?.error || "优惠券核销失败，请更换或取消优惠券后重试",
            code: couponApply?.code || "COUPON_APPLY_FAILED",
          },
          { status: 409 }
        );
      }
    }

    // The controlled RPC already persists payment_method. A second user-scoped
    // UPDATE would require a broad orders UPDATE policy and can leave a hidden
    // order behind when RLS rejects the redundant write.
    logOrderPostProcess({ requestId: clientRequestId, stage: "ORDER_READ_STARTED", orderId, orderNo: rpcOrderNo });
    let { data: savedOrder, error: orderReadError } = await trustedReader
      .from("orders")
      .select("id,order_no,status,payment_status,subtotal,addon_amount,total_amount,discount_amount,original_total_amount,coupon_code,payment_method")
      .eq("id", orderId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (orderReadError && isValueAddedServiceSchemaMissing(orderReadError)) {
      const fallbackRead = await trustedReader
        .from("orders")
        .select("id,order_no,status,payment_status,subtotal,total_amount,discount_amount,original_total_amount,coupon_code,payment_method")
        .eq("id", orderId)
        .eq("user_id", user.id)
        .maybeSingle();
      savedOrder = fallbackRead.data ? { ...fallbackRead.data, addon_amount: 0 } : null;
      orderReadError = fallbackRead.error;
    }

    if (orderReadError || !savedOrder) {
      logOrderPostProcess({
        level: "error",
        requestId: clientRequestId,
        stage: "ORDER_READ_FAILED",
        orderId,
        orderNo: rpcOrderNo,
        error: orderReadError ?? new Error("Created order was not returned by the ownership-scoped read"),
      });
      return NextResponse.json(
        {
          error: "Order was created but could not be loaded. Please contact support with the request id.",
          code: "ORDER_CREATED_READ_FAILED",
          request_id: clientRequestId,
          order_no: rpcOrderNo,
        },
        { status: 500 }
      );
    }

    completedOrder.orderNo = String(savedOrder.order_no ?? rpcOrderNo ?? "").trim() || null;
    logOrderPostProcess({
      requestId: clientRequestId,
      stage: "ORDER_READ_COMPLETED",
      orderId,
      orderNo: completedOrder.orderNo,
    });

    if (notifyOnCreation && !existingOrderIdForReq && completedOrder.orderNo) {
      void notifyTelegramNewOrder(
        {
          orderId,
          orderNo: completedOrder.orderNo,
          quantity,
          amount: savedOrder.total_amount as number | string | null,
          currency: "CNY",
          paymentMethod,
          customerEmail,
          couponCode: typeof savedOrder.coupon_code === "string" ? savedOrder.coupon_code : null,
        },
        getSupabaseServiceRoleClient()
      ).catch(() => undefined);
      if (isFiatOnlineOrder) {
        void notifyWatchedAccountFiatActivityBestEffort({
          userId: user.id,
          email: customerEmail || user.email || null,
          riskStatus: trustProfile.riskStatus,
          blockFiatOrder: trustProfile.blockFiatOrder,
          blockFiatRecharge: trustProfile.blockFiatRecharge,
          actionType: "order",
          blocked: false,
          businessNo: completedOrder.orderNo,
          amountCny: savedOrder.total_amount as number | string | null,
          channelCode: paymentMethod,
        }).catch(() => undefined);
      }
    }

    let warningCode: "ORDER_AGREEMENT_EVIDENCE_PENDING" | undefined;

    logOrderPostProcess({
      requestId: clientRequestId,
      stage: "AGREEMENT_EVIDENCE_STARTED",
      orderId,
      orderNo: completedOrder.orderNo,
    });
    try {
      await recordOrderAgreementAcceptances({
        orderId,
        user,
        agreements: verifiedAgreements,
        request,
      });
      logOrderPostProcess({
        requestId: clientRequestId,
        stage: "AGREEMENT_EVIDENCE_COMPLETED",
        orderId,
        orderNo: completedOrder.orderNo,
      });
    } catch (agreementError) {
      warningCode = "ORDER_AGREEMENT_EVIDENCE_PENDING";
      logOrderPostProcess({
        level: "warn",
        requestId: clientRequestId,
        stage: "AGREEMENT_EVIDENCE_FAILED",
        orderId,
        orderNo: completedOrder.orderNo,
        error: agreementError,
      });
    }

    const buildOrderResponse = (body: unknown, init?: ResponseInit) => {
      const response = NextResponse.json(body, init);
      if (isGuestAuthUser(user) && completedOrder?.orderNo) {
        appendGuestOrderCookie(response, request, user.id, completedOrder.orderNo);
      }
      return response;
    };

    if (paymentMethod === "balance") {
      const completedOrderNo = completedOrder.orderNo;
      logOrderPostProcess({ requestId: clientRequestId, stage: "BALANCE_PAYMENT_STARTED", orderId, orderNo: completedOrderNo });
      try {
        const paymentResult = await payOrderWithBalance({
          orderId,
          userId: user.id,
          clientRequestId,
          onLifecycleStage: ({ stage, error }) => {
            logOrderPostProcess({
              level: stage.endsWith("_FAILED") || stage === "LOCAL_RESERVATION_RESULT_INVALID" || stage === "LOCAL_PRIORITY_BLOCKED" || stage === "AUTO_DELIVERY_CIRCUIT_BREAKER"
                ? "warn"
                : "info",
              requestId: clientRequestId,
              stage,
              orderId,
              orderNo: completedOrderNo,
              error,
            });
          },
        });

        const postPayService = getSupabaseServiceRoleClient();
        const { data: refreshedOrder } = postPayService
          ? await postPayService
              .from("orders")
              .select("status,payment_status,fulfillment_status,refund_status,refunded_amount,total_amount")
              .eq("id", orderId)
              .maybeSingle()
          : { data: null };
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
            : Number(refreshedOrder?.total_amount ?? (savedOrder as Record<string, unknown>).total_amount ?? 0).toFixed(2);
        const deliveryError = autoRefunded
          ? `当前商品暂时缺货，实付 ¥${refundedAmountText} 已自动全额退回您的站内余额，请更换其他有货商品重试`
          : paymentResult.deliveryError;

        logOrderPostProcess({ requestId: clientRequestId, stage: "RESPONSE_BUILD_COMPLETED", orderId, orderNo: completedOrder.orderNo });
        return buildOrderResponse({
          request_id: clientRequestId,
          warning_code: warningCode,
          order: {
            ...(created as Record<string, unknown>),
            ...(savedOrder as Record<string, unknown>),
            id: orderId,
            order_no: paymentResult.orderNo ?? (savedOrder as Record<string, unknown>).order_no,
            status: finalStatus,
            payment_status: finalPaymentStatus,
            fulfillment_status: finalFulfillmentStatus || undefined,
            refunded_amount: normalizedRefundedAmount,
            auto_refunded: autoRefunded,
            payment_method: paymentMethod,
            balance_transaction_no: paymentResult.transactionNo,
            delivery_error: deliveryError,
          },
        });
      } catch (paymentError) {
        const paymentFailure = classifyBalancePaymentFailure(paymentError);
        logOrderPostProcess({ level: "warn", requestId: clientRequestId, stage: "BALANCE_PAYMENT_FAILED", orderId, orderNo: completedOrder.orderNo, error: paymentError });
        logOrderPostProcess({ requestId: clientRequestId, stage: "RESPONSE_BUILD_COMPLETED", orderId, orderNo: completedOrder.orderNo });
        return buildOrderResponse(
          {
            error: paymentFailure.message,
            code: paymentFailure.code,
            request_id: clientRequestId,
            warning_code: warningCode,
            order: { id: orderId, ...(savedOrder as Record<string, unknown>) },
          },
          { status: paymentFailure.status }
        );
      }
    }

    if (paymentMethod === "usdt_bep20") {
      logOrderPostProcess({ requestId: clientRequestId, stage: "BEP20_SESSION_STARTED", orderId, orderNo: completedOrder.orderNo });
      try {
        const chainPayment = await createBep20PaymentSession(String(savedOrder.order_no), user.id);
        logOrderPostProcess({ requestId: clientRequestId, stage: "BEP20_SESSION_COMPLETED", orderId, orderNo: completedOrder.orderNo });
        logOrderPostProcess({ requestId: clientRequestId, stage: "RESPONSE_BUILD_COMPLETED", orderId, orderNo: completedOrder.orderNo });
        return buildOrderResponse({
          request_id: clientRequestId,
          warning_code: warningCode,
          order: { ...(created as Record<string, unknown>), ...(savedOrder as Record<string, unknown>), payment_method: paymentMethod },
          chainPayment,
        });
      } catch (chainError) {
        logOrderPostProcess({ level: "warn", requestId: clientRequestId, stage: "BEP20_SESSION_FAILED", orderId, orderNo: completedOrder.orderNo, error: chainError });
        logOrderPostProcess({ requestId: clientRequestId, stage: "RESPONSE_BUILD_COMPLETED", orderId, orderNo: completedOrder.orderNo });
        return buildOrderResponse(
          {
            error: getBep20ErrorMessage(chainError),
            code: "BEP20_SESSION_FAILED",
            request_id: clientRequestId,
            warning_code: warningCode,
            order: { id: orderId, ...(savedOrder as Record<string, unknown>) },
          },
          { status: typeof (chainError as { status?: unknown })?.status === "number" ? Number((chainError as { status: number }).status) : 503 }
        );
      }
    }

    if (paymentMethod === "usdt_trc20") {
      logOrderPostProcess({ requestId: clientRequestId, stage: "TRC20_SESSION_STARTED", orderId, orderNo: completedOrder.orderNo });
      try {
        const chainPayment = await createTrc20PaymentSession(String(savedOrder.order_no), user.id);
        logOrderPostProcess({ requestId: clientRequestId, stage: "TRC20_SESSION_COMPLETED", orderId, orderNo: completedOrder.orderNo });
        logOrderPostProcess({ requestId: clientRequestId, stage: "RESPONSE_BUILD_COMPLETED", orderId, orderNo: completedOrder.orderNo });
        return buildOrderResponse({
          request_id: clientRequestId,
          warning_code: warningCode,
          order: { ...(created as Record<string, unknown>), ...(savedOrder as Record<string, unknown>), payment_method: paymentMethod },
          chainPayment,
        });
      } catch (chainError) {
        logOrderPostProcess({ level: "warn", requestId: clientRequestId, stage: "TRC20_SESSION_FAILED", orderId, orderNo: completedOrder.orderNo, error: chainError });
        logOrderPostProcess({ requestId: clientRequestId, stage: "RESPONSE_BUILD_COMPLETED", orderId, orderNo: completedOrder.orderNo });
        return buildOrderResponse(
          {
            error: getTrc20ErrorMessage(chainError),
            code: "TRC20_SESSION_FAILED",
            request_id: clientRequestId,
            warning_code: warningCode,
            order: { id: orderId, ...(savedOrder as Record<string, unknown>) },
          },
          { status: typeof (chainError as { status?: unknown })?.status === "number" ? Number((chainError as { status: number }).status) : 503 }
        );
      }
    }

    if (isLiuhaoyiPaymentMethod(paymentMethod)) {
      logOrderPostProcess({ requestId: clientRequestId, stage: "LIUHAOYI_SESSION_STARTED", orderId, orderNo: completedOrder.orderNo });
      try {
        const paymentSession = await createPaymentSession({
          businessType: "order",
          businessNo: String(savedOrder.order_no),
          channelCode: paymentMethod === "wechat_pay" ? "wechat" : paymentMethod === "alipay_invoice" ? "alipay_invoice" : "alipay",
          userId: user.id,
          isGuest: isGuestAuthUser(user),
          userEmail: user.email ?? null,
          accountCreatedAt: user.created_at ?? null,
          clientIp: getPaymentClientIp(request),
          clientDevice: derivePaymentClientDevice(request.headers.get("user-agent")),
          singleLimitCny: trustProfile.singleLimitCny,
        });
        logOrderPostProcess({ requestId: clientRequestId, stage: "LIUHAOYI_SESSION_COMPLETED", orderId, orderNo: completedOrder.orderNo });
        return buildOrderResponse({
          request_id: clientRequestId,
          warning_code: warningCode,
          order: { ...(created as Record<string, unknown>), ...(savedOrder as Record<string, unknown>), payment_method: paymentMethod },
          paymentSession,
        });
      } catch (providerError) {
        const code = providerError instanceof PaymentSessionError ? providerError.code : "LIUHAOYI_SESSION_FAILED";
        logOrderPostProcess({ level: "warn", requestId: clientRequestId, stage: "LIUHAOYI_SESSION_FAILED", orderId, orderNo: completedOrder.orderNo, error: providerError });
        return buildOrderResponse(
          {
            error: getOrderErrorMessage(providerError, "支付宝/微信支付服务暂时不可用"),
            code,
            request_id: clientRequestId,
            warning_code: warningCode,
            order: { id: orderId, ...(savedOrder as Record<string, unknown>) },
          },
          { status: code === "LIUHAOYI_AMOUNT_LIMIT_EXCEEDED" ? 400 : 503 }
        );
      }
    }

    logOrderPostProcess({ requestId: clientRequestId, stage: "RESPONSE_BUILD_COMPLETED", orderId, orderNo: completedOrder.orderNo });
    return buildOrderResponse({
      request_id: clientRequestId,
      warning_code: warningCode,
      order: { ...(created as Record<string, unknown>), payment_method: paymentMethod },
    });

  } catch (error) {
    if (completedOrder) {
      logOrderPostProcess({
        level: "error",
        requestId: completedOrder.requestId,
        stage: "UNHANDLED_POSTPROCESSING_FAILED",
        orderId: completedOrder.orderId,
        orderNo: completedOrder.orderNo,
        error,
      });
      return NextResponse.json(
        {
          error: "Order was created, but follow-up processing failed. Open your orders before retrying.",
          code: "ORDER_CREATED_POSTPROCESSING_FAILED",
          request_id: completedOrder.requestId,
          order_no: completedOrder.orderNo,
        },
        { status: 500 }
      );
    }
    console.error("[Orders] create failed", getOrderErrorMessage(error, "Order creation failed"));
    return NextResponse.json(
      { error: getOrderErrorMessage(error, "Order creation failed. Please try again later.") },
      { status: 500 }
    );
  }
}

