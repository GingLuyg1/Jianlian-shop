import "server-only";

import { randomInt } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { classifyBalancePaymentFailure } from "@/lib/orders/balance-payment-failure.mjs";
import { payOrderWithBalance } from "@/lib/orders/balance-payment-service";
import { createPaymentExpiryWindow } from "@/lib/payments/payment-expiry.mjs";
import { fetchBinanceC2cUsdtCnyBuyRate } from "@/lib/providers/bitrefill/binance-c2c-rate.mjs";
import {
  cancelFivesimOrder,
  checkFivesimOrder,
  FivesimError,
  getCachedFivesimBalance,
  getCachedFivesimCountries,
  getCachedFivesimProductPrices,
  isFivesimAutoPurchaseEnabled,
  isFivesimConfigured,
} from "@/lib/providers/fivesim/client";
import {
  refundTempPhoneActivationIfEligible,
  sanitizeTempPhoneActivationForClient,
  syncTempPhoneActivationWithUpstream,
  TEMP_PHONE_PUBLIC_SELECT,
  type TempPhoneActivationRow,
  type TempPhonePublicActivation,
} from "@/lib/providers/fivesim/fulfillment";
import {
  computeFivesimRetailPrice,
  FIVESIM_DEFAULT_USDT_CNY_RATE,
  FIVESIM_POPULAR_PRODUCTS,
  getFivesimCountryLabel,
  getFivesimProductLabel,
  resolveFivesimPricingPolicy,
  sortTempPhoneCatalogOffers,
} from "@/lib/providers/fivesim/pricing.mjs";

export const V1_TEMP_PHONE_MAX_ACTIVE_CONCURRENT = 50;
const TEMP_PHONE_PARENT_SLUG = "temp-phone-5sim-service";
const SAFE_SEGMENT_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REFUNDABLE_TERMINAL_STATUSES = new Set(["canceled", "timeout", "banned"]);
const TERMINAL_STATUSES = new Set(["finished", "canceled", "timeout", "banned"]);
const TEMP_PHONE_POLL_SELECT =
  "id,order_id,order_item_id,order_no,user_id,provider,upstream_order_id,phone,country,country_label,operator,product_code,product_label,status,upstream_status,sell_price_cny,sms_messages,latest_code,received_at,expires_at,refunded,refund_reason,refunded_at,refund_transaction_no,last_polled_at,created_at,updated_at";

const pollCache = new Map<string, { activation: TempPhonePublicActivation | null; expiresAt: number }>();

function readPollCache(key: string) {
  const hit = pollCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    pollCache.delete(key);
    return null;
  }
  return hit;
}

function writePollCache(key: string, activation: TempPhonePublicActivation | null, ttlMs: number) {
  if (pollCache.size >= 2000 && !pollCache.has(key)) {
    const oldest = pollCache.keys().next().value;
    if (oldest !== undefined) pollCache.delete(oldest);
  }
  pollCache.delete(key);
  pollCache.set(key, { activation, expiresAt: Date.now() + ttlMs });
}

function toWhiteLabelActivation(raw: Partial<TempPhoneActivationRow> | Record<string, unknown>) {
  const sanitized = sanitizeTempPhoneActivationForClient(raw as Record<string, unknown>);
  if (!sanitized) return null;
  const obj = { ...sanitized } as Record<string, unknown>;
  // Never leak internal upstream provider identifiers or upstream status internals.
  delete obj.provider;
  delete obj.upstream_order_id;
  delete obj.upstream_status;
  return obj;
}

function sanitizeWhiteLabelErrorMessage(msg: string, fallback = "全球接码服务暂不可用，请稍后重试"): string {
  const cleaned = String(msg ?? "")
    .replace(/5sim\.net|5sim|fivesim/gi, "全球接码通道")
    .trim();
  return cleaned || fallback;
}

function generateOrderNo(): string {
  const now = new Date();
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  const stamp =
    `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}` +
    `${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
  return `JL${stamp}${randomInt(1000, 10000)}`;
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

export async function loadMerchantTempPhoneCatalog(input: {
  product: string;
  country?: string;
  inStockOnly: boolean;
}) {
  const configured = isFivesimConfigured();
  const autoPurchaseReady = isFivesimAutoPurchaseEnabled();
  const pricingPolicy = resolveFivesimPricingPolicy(process.env);
  const [usdtCnyRate, countriesMap, quotes, upstreamBalance] = await Promise.all([
    resolveUsdtCnyRate(),
    getCachedFivesimCountries({ timeoutMs: 6000 }),
    getCachedFivesimProductPrices({
      product: input.product,
      country: input.country || undefined,
      timeoutMs: 8000,
    }),
    autoPurchaseReady
      ? getCachedFivesimBalance({ timeoutMs: 3500 })
      : Promise.resolve(null),
  ]);

  const upstreamBalanceKnown = upstreamBalance !== null;
  const offers = sortTempPhoneCatalogOffers(
    quotes
      .filter((q) => (!input.inStockOnly ? true : q.count > 0))
      .map((q) => {
        const pricing = computeFivesimRetailPrice({
          upstreamCostUsd: q.cost,
          usdtCnyRate,
          ...pricingPolicy,
        });
        const countryMeta = countriesMap.get(q.country);
        const affordable = !upstreamBalanceKnown || upstreamBalance + 1e-6 >= q.cost;
        return {
          country: q.country,
          countryLabel: getFivesimCountryLabel(q.country, countryMeta?.textEn ?? q.country),
          countryEn: countryMeta?.textEn ?? q.country,
          iso: countryMeta?.iso ?? "",
          prefix: countryMeta?.prefix ?? "",
          operator: q.operator,
          product: q.product,
          productLabel: getFivesimProductLabel(q.product),
          stock: affordable ? q.count : 0,
          rate: q.rate,
          sellPriceCny: pricing.sellPriceCny,
        };
      })
      .filter((o) => (!input.inStockOnly ? true : o.stock > 0))
  ).map((o) => ({
    country: o.country,
    country_label: o.countryLabel,
    country_en: o.countryEn,
    iso: o.iso,
    prefix: o.prefix,
    operator: o.operator,
    product: o.product,
    product_label: o.productLabel,
    stock: o.stock,
    success_rate: o.rate,
    sell_price_cny: o.sellPriceCny,
  }));

  return {
    available: configured && autoPurchaseReady,
    product: input.product,
    product_label: getFivesimProductLabel(input.product),
    popular_products: FIVESIM_POPULAR_PRODUCTS,
    max_active_concurrent: V1_TEMP_PHONE_MAX_ACTIVE_CONCURRENT,
    total_offers: offers.length,
    offers: offers.slice(0, 300),
    updated_at: new Date().toISOString(),
  };
}

export async function createMerchantTempPhoneOrder(
  service: SupabaseClient,
  input: {
    userId: string;
    email: string | null;
    appId: string;
    country: string;
    operator: string;
    product: string;
    requestNo: string;
  }
) {
  if (!isFivesimAutoPurchaseEnabled()) {
    return {
      ok: false as const,
      status: 503,
      error: "全球接码通道暂未开启，请稍后重试",
    };
  }

  const country = input.country.trim().toLowerCase();
  const operator = (input.operator.trim() || "any").toLowerCase();
  const product = input.product.trim().toLowerCase();
  const requestNo = input.requestNo.trim();

  if (!SAFE_SEGMENT_RE.test(country) || !SAFE_SEGMENT_RE.test(operator) || !SAFE_SEGMENT_RE.test(product)) {
    return { ok: false as const, status: 400, error: "请选择有效的国家、运营商与接码应用代码" };
  }
  if (!requestNo || !/^[A-Za-z0-9._:-]{1,64}$/.test(requestNo)) {
    return { ok: false as const, status: 400, error: "request_no 必填且仅支持字母/数字/._:-（最长 64 位）" };
  }

  const clientRequestId = `v1_temp_phone:${input.appId}:${requestNo}`.slice(0, 120);

  // 1. Idempotency fast-path
  const { data: existingOrder } = await service
    .from("orders")
    .select("id,order_no,status,payment_status,total_amount")
    .eq("user_id", input.userId)
    .eq("client_request_id", clientRequestId)
    .maybeSingle();

  if (existingOrder?.id && existingOrder.payment_status === "paid") {
    const { data: existingAct } = await service
      .from("temp_phone_activations")
      .select(TEMP_PHONE_PUBLIC_SELECT)
      .eq("order_id", String(existingOrder.id))
      .maybeSingle();
    return {
      ok: true as const,
      data: {
        order_no: String(existingOrder.order_no ?? ""),
        request_no: requestNo,
        status: String(existingOrder.status ?? ""),
        payment_status: "paid",
        total_amount: Number(existingOrder.total_amount ?? 0),
        currency: "CNY",
        activation: existingAct ? toWhiteLabelActivation(existingAct as unknown as Record<string, unknown>) : null,
      },
    };
  }

  if (existingOrder?.id && ["cancelled", "expired", "refunded", "failed"].includes(String(existingOrder.status ?? "").toLowerCase())) {
    return {
      ok: false as const,
      status: 409,
      error: "原 request_no 对应的订单已关闭或退款，请更换新的 request_no 重新下单",
    };
  }

  // 2. Enforce active concurrent cap (50 active activations per merchant)
  const nowIso = new Date().toISOString();
  const { count: activeCount, error: countErr } = await service
    .from("temp_phone_activations")
    .select("id", { head: true, count: "exact" })
    .eq("user_id", input.userId)
    .in("status", ["pending", "received"])
    .eq("refunded", false)
    .gt("expires_at", nowIso);

  if (countErr) {
    return { ok: false as const, status: 503, error: "全球接码并发配额校验失败，请稍后重试" };
  }
  if ((activeCount ?? 0) >= V1_TEMP_PHONE_MAX_ACTIVE_CONCURRENT) {
    return {
      ok: false as const,
      status: 429,
      error: `当前并发进行中的接码订单已达上限（${V1_TEMP_PHONE_MAX_ACTIVE_CONCURRENT} 个），请先等待完结或取消空闲号码后再下单`,
    };
  }

  // 3. Live quote, stock & upstream balance check
  const [usdtCnyRate, countriesMap, quotes, upstreamBalance, profileRes] = await Promise.all([
    resolveUsdtCnyRate(),
    getCachedFivesimCountries({ timeoutMs: 5000 }),
    getCachedFivesimProductPrices({ product, country, force: true, timeoutMs: 8000 }),
    getCachedFivesimBalance({ force: false, timeoutMs: 4000 }),
    service.from("profiles").select("balance,email").eq("id", input.userId).maybeSingle(),
  ]);

  const matchedQuote =
    operator === "any"
      ? quotes.filter((q) => q.count > 0).sort((a, b) => a.cost - b.cost)[0] ?? null
      : quotes.find((q) => q.operator === operator) ?? null;

  if (!matchedQuote || matchedQuote.count <= 0) {
    return { ok: false as const, status: 409, error: "当前所选国家/运营商暂无可用全球接码库存" };
  }

  if (upstreamBalance !== null && upstreamBalance + 1e-6 < matchedQuote.cost) {
    return { ok: false as const, status: 503, error: "当前全球接码号码池额度暂时紧张，请稍后重试" };
  }

  const pricingPolicy = resolveFivesimPricingPolicy(process.env);
  const pricing = computeFivesimRetailPrice({
    upstreamCostUsd: matchedQuote.cost,
    usdtCnyRate,
    ...pricingPolicy,
  });
  const totalAmount = pricing.sellPriceCny;
  const userBalance = Number(profileRes.data?.balance ?? 0);
  if (!Number.isFinite(userBalance) || userBalance < totalAmount) {
    return {
      ok: false as const,
      status: 422,
      error: `账户余额不足（需 ¥${totalAmount.toFixed(2)}，当前 ¥${Math.max(0, userBalance).toFixed(2)}）`,
    };
  }

  // 4. Resolve canonical parent product
  const { data: parentProduct } = await service
    .from("products")
    .select("id")
    .eq("slug", TEMP_PHONE_PARENT_SLUG)
    .maybeSingle();

  if (!parentProduct?.id) {
    return { ok: false as const, status: 503, error: "全球接码商品档案未就绪，请联系管理员" };
  }
  const parentProductId = String(parentProduct.id);
  const resolvedOperator = matchedQuote.operator;
  const countryMeta = countriesMap.get(country);
  const countryLabel = getFivesimCountryLabel(country, countryMeta?.textEn ?? country);
  const productLabel = getFivesimProductLabel(product);
  const customerEmail = (
    typeof profileRes.data?.email === "string" && profileRes.data.email
      ? profileRes.data.email
      : input.email || "merchant@jianlian.shop"
  ).trim().toLowerCase();

  const orderNo = generateOrderNo();
  const { createdAt, expiresAt } = createPaymentExpiryWindow(new Date());

  const { data: insertedOrder, error: insertErr } = await service
    .from("orders")
    .insert({
      order_no: orderNo,
      user_id: input.userId,
      status: "pending_payment",
      payment_status: "unpaid",
      payment_method: "balance",
      subtotal: totalAmount,
      discount_amount: 0,
      total_amount: totalAmount,
      currency: "CNY",
      customer_email: customerEmail,
      customer_note: `API_TEMP_PHONE:${input.appId} | ${countryLabel} · ${productLabel} (${resolvedOperator})`,
      delivery_type: "automatic",
      refund_status: "none",
      refunded_amount: 0,
      fulfillment_status: "pending",
      payment_expires_at: expiresAt,
      client_request_id: clientRequestId,
      created_at: createdAt,
      updated_at: createdAt,
    })
    .select("id,order_no")
    .single();

  if (insertErr?.code === "23505") {
    return { ok: false as const, status: 409, error: "相同 request_no 正在并发处理中，请稍后查询" };
  }
  if (
    insertErr?.code === "P0001" &&
    String(insertErr?.message ?? "").includes("TEMP_PHONE_CONCURRENCY_CAP_EXCEEDED")
  ) {
    return {
      ok: false as const,
      status: 429,
      error: `当前并发进行中的接码订单已达上限（${V1_TEMP_PHONE_MAX_ACTIVE_CONCURRENT} 个），请先等待完结或取消空闲号码后再下单`,
    };
  }
  if (insertErr || !insertedOrder?.id) {
    return { ok: false as const, status: 500, error: "创建全球接码订单失败，请稍后重试" };
  }

  const orderId = String(insertedOrder.id);
  const displayName = `${countryLabel} · ${productLabel} 全球接码`;

  const { error: itemErr } = await service.from("order_items").insert({
    order_id: orderId,
    product_id: parentProductId,
    sku_id: null,
    sku_code: `fivesim:${country}:${resolvedOperator}:${product}`,
    sku_title: `${countryLabel} / ${resolvedOperator}`,
    product_name: displayName,
    product_slug: TEMP_PHONE_PARENT_SLUG,
    product_image_url: null,
    category_name: "全球接码",
    unit_price: totalAmount,
    quantity: 1,
    line_total: totalAmount,
    delivery_type: "automatic",
    option_snapshot: [],
    delivery_status: "pending",
    delivered_quantity: 0,
    product_snapshot: {
      id: parentProductId,
      name: displayName,
      slug: TEMP_PHONE_PARENT_SLUG,
      price: totalAmount,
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

  if (itemErr) {
    await service.from("orders").delete().eq("id", orderId);
    return { ok: false as const, status: 500, error: "写入全球接码订单明细失败" };
  }

  // 5. Canonical balance payment + automatic provisioning
  try {
    const payRes = await payOrderWithBalance(
      { orderId, userId: input.userId, clientRequestId },
      service
    );
    const { data: activationRow } = await service
      .from("temp_phone_activations")
      .select(TEMP_PHONE_PUBLIC_SELECT)
      .eq("order_id", orderId)
      .maybeSingle();

    if (!activationRow && payRes.deliveryError) {
      return {
        ok: false as const,
        status: 409,
        error: sanitizeWhiteLabelErrorMessage(payRes.deliveryError, "当前暂无可用号码，请稍后刷新订单与余额状态"),
      };
    }

    return {
      ok: true as const,
      data: {
        order_no: String(insertedOrder.order_no),
        request_no: requestNo,
        status: payRes.status,
        payment_status: payRes.paymentStatus,
        total_amount: totalAmount,
        currency: "CNY",
        activation: activationRow
          ? toWhiteLabelActivation(activationRow as unknown as Record<string, unknown>)
          : null,
      },
    };
  } catch (payErr) {
    await service
      .from("orders")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", orderId)
      .eq("payment_status", "unpaid");
    const failure = classifyBalancePaymentFailure(payErr);
    return {
      ok: false as const,
      status: 422,
      error: sanitizeWhiteLabelErrorMessage(failure.message || "账户余额不足或扣款失败"),
    };
  }
}

export async function listMerchantTempPhoneOrders(
  service: SupabaseClient,
  input: {
    userId: string;
    page: number;
    pageSize: number;
    status?: string;
  }
) {
  const from = (input.page - 1) * input.pageSize;
  const to = from + input.pageSize - 1;
  let query = service
    .from("temp_phone_activations")
    .select(TEMP_PHONE_PUBLIC_SELECT, { count: "exact" })
    .eq("user_id", input.userId)
    .order("created_at", { ascending: false })
    .range(from, to);

  if (input.status) {
    query = query.eq("status", input.status);
  }

  const { data, error, count } = await query;
  if (error) {
    return { ok: false as const, status: 500, error: "读取全球接码订单列表失败" };
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const total = Math.max(0, Number(count ?? rows.length) || 0);
  return {
    ok: true as const,
    data: {
      page: input.page,
      page_size: input.pageSize,
      total,
      has_more: input.page * input.pageSize < total,
      items: rows.map((r) => toWhiteLabelActivation(r)).filter(Boolean),
    },
  };
}

export async function pollMerchantTempPhoneOrder(
  service: SupabaseClient,
  input: { userId: string; idOrOrderNo: string }
) {
  const cleanId = input.idOrOrderNo.trim();
  const isUuid = UUID_RE.test(cleanId);
  const cacheKey = `${input.userId}:${cleanId}`;
  const cached = readPollCache(cacheKey);
  if (cached) {
    return {
      ok: true as const,
      data: {
        activation: cached.activation ? toWhiteLabelActivation(cached.activation) : null,
        auto_refunded: false,
      },
    };
  }

  const { data: row, error } = await service
    .from("temp_phone_activations")
    .select(TEMP_PHONE_POLL_SELECT)
    .eq("user_id", input.userId)
    .eq(isUuid ? "id" : "order_no", cleanId)
    .maybeSingle();

  if (error || !row) {
    return { ok: false as const, status: 404, error: "未找到对应的全球接码订单" };
  }

  const activation = row as TempPhoneActivationRow;
  const isSettled =
    TERMINAL_STATUSES.has(String(activation.status ?? "")) &&
    Boolean(activation.refunded || activation.latest_code);

  if (isSettled) {
    const pub = sanitizeTempPhoneActivationForClient(activation);
    writePollCache(cacheKey, pub, 30_000);
    return {
      ok: true as const,
      data: {
        activation: toWhiteLabelActivation(activation),
        auto_refunded: false,
      },
    };
  }

  try {
    const synced = await syncTempPhoneActivationWithUpstream(service, activation);
    const pub = sanitizeTempPhoneActivationForClient(synced.activation);
    const settledNow =
      TERMINAL_STATUSES.has(String(synced.activation.status ?? "")) &&
      Boolean(synced.activation.refunded || synced.activation.latest_code);
    writePollCache(cacheKey, pub, settledNow ? 30_000 : 2500);
    return {
      ok: true as const,
      data: {
        activation: toWhiteLabelActivation(synced.activation),
        auto_refunded: synced.autoRefunded,
      },
    };
  } catch (err) {
    if (err instanceof FivesimError) {
      return { ok: false as const, status: err.status, error: sanitizeWhiteLabelErrorMessage(err.message) };
    }
    return { ok: false as const, status: 502, error: "同步短信验证码失败，请稍后重试" };
  }
}

export async function cancelMerchantTempPhoneOrder(
  service: SupabaseClient,
  input: { userId: string; idOrOrderNo: string }
) {
  const cleanId = input.idOrOrderNo.trim();
  const isUuid = UUID_RE.test(cleanId);
  const { data: row, error } = await service
    .from("temp_phone_activations")
    .select(TEMP_PHONE_POLL_SELECT)
    .eq("user_id", input.userId)
    .eq(isUuid ? "id" : "order_no", cleanId)
    .maybeSingle();

  if (error || !row) {
    return { ok: false as const, status: 404, error: "未找到对应的全球接码订单" };
  }

  const activation = row as TempPhoneActivationRow;
  if (activation.refunded) {
    return { ok: false as const, status: 409, error: "该号码已取消并退回站内余额，请勿重复操作" };
  }
  if (activation.status === "finished") {
    return { ok: false as const, status: 409, error: "该号码已完结，不支持取消退款" };
  }
  const hasLocalSms =
    (Array.isArray(activation.sms_messages) && activation.sms_messages.length > 0) ||
    Boolean(activation.latest_code);
  if (hasLocalSms) {
    return { ok: false as const, status: 409, error: "该号码已收到短信验证码，不支持取消退款" };
  }

  try {
    const latestCheck = await checkFivesimOrder(activation.upstream_order_id);
    if (latestCheck.sms.length > 0 || latestCheck.latestCode || latestCheck.status === "received") {
      const synced = await syncTempPhoneActivationWithUpstream(service, activation, latestCheck);
      return {
        ok: false as const,
        status: 409,
        error: "该号码已收到短信验证码，无法取消退款",
        activation: toWhiteLabelActivation(synced.activation),
      };
    }
    if (latestCheck.status === "finished") {
      await syncTempPhoneActivationWithUpstream(service, activation, latestCheck);
      return { ok: false as const, status: 409, error: "该号码已完结，不支持取消退款" };
    }

    let finalSnapshot = latestCheck;
    if (latestCheck.status === "pending") {
      try {
        finalSnapshot = await cancelFivesimOrder(activation.upstream_order_id);
      } catch (cancelErr) {
        if (cancelErr instanceof FivesimError && cancelErr.code === "FIVESIM_ORDER_HAS_SMS") {
          const synced = await syncTempPhoneActivationWithUpstream(service, activation);
          return {
            ok: false as const,
            status: 409,
            error: "该号码刚刚收到短信验证码，无法取消退款",
            activation: toWhiteLabelActivation(synced.activation),
          };
        }
        const recheck = await checkFivesimOrder(activation.upstream_order_id);
        if (recheck.sms.length === 0 && !recheck.latestCode && REFUNDABLE_TERMINAL_STATUSES.has(recheck.status)) {
          finalSnapshot = recheck;
        } else {
          throw cancelErr;
        }
      }
    }

    if (finalSnapshot.sms.length > 0 || finalSnapshot.latestCode || finalSnapshot.status === "received") {
      const synced = await syncTempPhoneActivationWithUpstream(service, activation, finalSnapshot);
      return {
        ok: false as const,
        status: 409,
        error: "该号码已收到短信验证码，无法取消退款",
        activation: toWhiteLabelActivation(synced.activation),
      };
    }
    if (!REFUNDABLE_TERMINAL_STATUSES.has(finalSnapshot.status)) {
      return { ok: false as const, status: 409, error: "通道尚未确认取消该号码，暂无法触发退款" };
    }

    const nowIso = new Date().toISOString();
    const { data: updatedRow } = await service
      .from("temp_phone_activations")
      .update({
        status: finalSnapshot.status,
        upstream_status: finalSnapshot.upstreamStatus || finalSnapshot.status.toUpperCase(),
        last_polled_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", activation.id)
      .eq("refunded", false)
      .is("latest_code", null)
      .in("status", ["pending", "canceled", "timeout", "banned"])
      .select(TEMP_PHONE_POLL_SELECT)
      .maybeSingle();

    const current = (updatedRow as TempPhoneActivationRow | null) ?? activation;
    const refundRes = await refundTempPhoneActivationIfEligible(service, current, {
      reason: `API 商户取消未收码全球接码（${current.phone}），自动全额退回站内余额`,
      userVisibleNote: `已取消未收码全球接码（${current.phone}），实付金额 ¥${Number(current.sell_price_cny).toFixed(2)} 已全额退回站内余额`,
    });

    const { data: finalRow } = await service
      .from("temp_phone_activations")
      .select(TEMP_PHONE_PUBLIC_SELECT)
      .eq("id", activation.id)
      .maybeSingle();

    return {
      ok: true as const,
      data: {
        refunded: refundRes.refunded,
        refund_amount: refundRes.amount ?? Number(current.sell_price_cny),
        activation: toWhiteLabelActivation((finalRow as Partial<TempPhoneActivationRow> | null) ?? current),
      },
    };
  } catch (err) {
    if (err instanceof FivesimError) {
      return { ok: false as const, status: err.status, error: sanitizeWhiteLabelErrorMessage(err.message) };
    }
    return { ok: false as const, status: 502, error: "取消全球接码失败，请稍后重试" };
  }
}
