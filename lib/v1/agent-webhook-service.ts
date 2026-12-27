import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { sanitizeCustomerDeliveryText } from "@/lib/orders/sanitize-customer-delivery";
import { applyTgCodeProxiesToDeliveries } from "@/lib/tg-code/proxy-service";
import { signDujiaoNextRequest } from "@/lib/providers/xingxuan/signing.mjs";
import {
  isMissingAgentCredentialsTableError,
  loadAgentHmacSecret,
} from "@/lib/v1/agent-credentials-store";
import {
  decryptAgentSecret,
  signAgentWebhookPayload,
} from "@/lib/v1/agent-secret-crypto.mjs";
import {
  normalizeB2bDeliveryType,
  sanitizeB2bDeliveryContent,
  sanitizeB2bLogistics,
  sanitizeB2bText,
} from "@/lib/v1/b2b-catalog-sanitizer.mjs";
import { assertPublicWebhookHost } from "@/lib/v1/webhook-ssrf-guard.mjs";

export const AGENT_WEBHOOK_EVENTS = ["order.delivered", "order.refunded"] as const;
export type AgentWebhookEventType = (typeof AGENT_WEBHOOK_EVENTS)[number] | "webhook.test";

const WEBHOOK_TIMEOUT_MS = 8_000;
const MAX_ERROR_TEXT_LEN = 240;
const MAX_RETRY_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [60_000, 5 * 60_000]; // after attempt 1: +1m, after attempt 2: +5m
const BLOCKED_ORDER_STATUSES = new Set(["cancelled", "expired", "failed", "refunded"]);

function truncateError(raw: unknown): string {
  const msg = raw instanceof Error ? raw.message : String(raw ?? "投递失败");
  return msg.replace(/[\r\n\t]+/g, " ").trim().slice(0, MAX_ERROR_TEXT_LEN) || "投递失败";
}

function toSafeMoney(value: unknown): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(2));
}

function nextRetryIso(attemptCount: number): string | null {
  if (attemptCount >= MAX_RETRY_ATTEMPTS) return null;
  const delay = RETRY_DELAYS_MS[Math.max(0, attemptCount - 1)] ?? RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1];
  return new Date(Date.now() + delay).toISOString();
}

async function buildLiveOrderWebhookPayload(
  service: SupabaseClient,
  orderId: string,
  orderNo: string,
  eventType: AgentWebhookEventType,
  extraMeta?: { refundAmount?: number; reason?: string }
): Promise<{
  payload: Record<string, unknown>;
  summary: Record<string, unknown>;
} | null> {
  if (eventType === "webhook.test") {
    const payload = {
      event: "webhook.test",
      timestamp: Date.now(),
      data: {
        order_no: orderNo || "JL_TEST_WEBHOOK",
        message: "Jianlian Webhook 连通性测试成功",
      },
    };
    return {
      payload,
      summary: {
        event: "webhook.test",
        order_no: orderNo || "JL_TEST_WEBHOOK",
        test: true,
      },
    };
  }

  const { data: order, error } = await service
    .from("orders")
    .select(
      "id,order_no,status,payment_status,fulfillment_status,total_amount,refunded_amount,currency,paid_at,created_at,updated_at,client_request_id,shipping_address,order_items(id,product_id,sku_id,product_name,sku_title,quantity,unit_price,line_total,delivery_type,delivery_status),order_deliveries(id,order_item_id,delivery_status,delivery_note,delivered_at)"
    )
    .eq("id", orderId)
    .maybeSingle();

  if (error || !order) return null;
  const row = order as Record<string, unknown>;
  const resolvedOrderNo = String(row.order_no ?? orderNo);
  const clientReq = String(row.client_request_id ?? "");
  const requestNo = clientReq.includes(":") ? clientReq.split(":").slice(2).join(":") : clientReq;

  const statusLower = String(row.status ?? "").toLowerCase();
  const paymentStatusLower = String(row.payment_status ?? "").toLowerCase();
  const isEffectivePaid =
    (paymentStatusLower === "paid" || paymentStatusLower === "partially_refunded") &&
    !BLOCKED_ORDER_STATUSES.has(statusLower);

  let cards: string[] = [];
  let deliveries: Array<Record<string, unknown>> = [];

  if (eventType === "order.delivered" && isEffectivePaid) {
    const rawDeliveries = Array.isArray(row.order_deliveries)
      ? (row.order_deliveries as Array<Record<string, unknown>>).filter(
          (d) => String(d.delivery_status ?? "").toLowerCase() === "delivered"
        )
      : [];
    const deliveryIds = rawDeliveries.map((d) => String(d.id ?? "").trim()).filter(Boolean);
    const secretById = new Map<string, string>();
    if (deliveryIds.length > 0) {
      const { data: secrets } = await service
        .from("digital_delivery_secrets")
        .select("delivery_id,content")
        .in("delivery_id", deliveryIds);
      const rawEntries: Array<{ deliveryId: string; content: string | null }> = [];
      for (const s of (secrets ?? []) as Array<{ delivery_id?: unknown; content?: unknown }>) {
        const did = String(s.delivery_id ?? "").trim();
        if (did) {
          rawEntries.push({
            deliveryId: did,
            content: typeof s.content === "string" ? s.content : null,
          });
        }
      }
      const proxiedMap = await applyTgCodeProxiesToDeliveries(service, rawEntries);
      for (const entry of rawEntries) {
        const proxied = proxiedMap.get(entry.deliveryId) ?? entry.content;
        const cleaned = sanitizeB2bDeliveryContent(sanitizeCustomerDeliveryText(proxied));
        if (cleaned) secretById.set(entry.deliveryId, cleaned);
      }
    }
    deliveries = rawDeliveries.map((d) => {
      const did = String(d.id ?? "");
      return {
        id: did,
        order_item_id: d.order_item_id ? String(d.order_item_id) : null,
        delivery_status: "delivered",
        content: secretById.get(did) ?? null,
        delivery_note: typeof d.delivery_note === "string" ? sanitizeB2bText(d.delivery_note) : null,
        delivered_at: d.delivered_at ? String(d.delivered_at) : null,
      };
    });
    cards = deliveries
      .map((d) => d.content)
      .filter((c): c is string => typeof c === "string" && c.length > 0);
  }

  const rawItems = Array.isArray(row.order_items)
    ? (row.order_items as Array<Record<string, unknown>>)
    : [];
  const items = rawItems.map((it) => ({
    id: String(it.id ?? ""),
    product_id: it.product_id ? String(it.product_id) : null,
    sku_id: it.sku_id ? String(it.sku_id) : null,
    product_name: sanitizeB2bText(String(it.product_name ?? "")) ?? "标准商品",
    sku_title: it.sku_title ? sanitizeB2bText(String(it.sku_title)) ?? "标准规格" : null,
    quantity: Math.max(1, Math.trunc(Number(it.quantity ?? 1) || 1)),
    unit_price: toSafeMoney(it.unit_price),
    line_total: toSafeMoney(it.line_total),
    delivery_type: normalizeB2bDeliveryType(it.delivery_type),
  }));

  const refundAmount = toSafeMoney(extraMeta?.refundAmount ?? row.refunded_amount ?? 0);
  const refundReason =
    eventType === "order.refunded"
      ? extraMeta?.reason
        ? sanitizeB2bText(extraMeta.reason)
        : "订单已退款"
      : null;
  const logistics =
    eventType === "order.delivered" && isEffectivePaid
      ? sanitizeB2bLogistics(row.shipping_address)
      : null;

  const payload = {
    event: eventType,
    timestamp: Date.now(),
    data: {
      order_no: resolvedOrderNo,
      request_no: requestNo || null,
      status: String(row.status ?? ""),
      payment_status: String(row.payment_status ?? ""),
      fulfillment_status: String(row.fulfillment_status ?? ""),
      total_amount: toSafeMoney(row.total_amount),
      refunded_amount: refundAmount,
      currency: String(row.currency ?? "CNY"),
      paid_at: row.paid_at ? String(row.paid_at) : null,
      updated_at: row.updated_at ? String(row.updated_at) : null,
      reason: refundReason,
      items,
      ...(eventType === "order.delivered" ? { cards, deliveries, logistics } : {}),
    },
  };

  // Summary NEVER stores plaintext card codes.
  const summary: Record<string, unknown> = {
    event: eventType,
    order_no: resolvedOrderNo,
    request_no: requestNo || null,
    status: String(row.status ?? ""),
    payment_status: String(row.payment_status ?? ""),
    total_amount: toSafeMoney(row.total_amount),
    refunded_amount: refundAmount,
    card_count: cards.length,
    item_count: items.length,
    has_logistics: Boolean(logistics),
    ...(refundReason ? { refund_reason: refundReason.slice(0, 200) } : {}),
  };

  return { payload, summary };
}

async function performSignedHttpPost(input: {
  targetUrl: string;
  eventType: AgentWebhookEventType;
  deliveryId: string;
  rawBody: string;
  appId: string;
  webhookSecret?: string | null;
  dujiaoHmacSecret?: string | null;
}): Promise<{ ok: boolean; httpStatus: number | null; error: string | null }> {
  const ssrfCheck = await assertPublicWebhookHost(input.targetUrl);
  if (!ssrfCheck.ok) {
    return { ok: false, httpStatus: null, error: ssrfCheck.error };
  }

  const ts = String(Math.floor(Date.now() / 1000));
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "User-Agent": "Jianlian-Webhook/1.0",
    "X-Jianlian-Event": input.eventType,
    "X-Jianlian-Delivery": input.deliveryId,
    "X-Jianlian-Timestamp": ts,
    "X-Jianlian-Merchant-Id": input.appId,
  };

  if (input.webhookSecret) {
    headers["X-Jianlian-Signature"] = signAgentWebhookPayload(ts, input.rawBody, input.webhookSecret);
  }

  if (input.dujiaoHmacSecret) {
    let signPath = "/";
    try {
      signPath = ssrfCheck.url.pathname || "/";
    } catch {
      signPath = "/";
    }
    const { signature } = signDujiaoNextRequest({
      method: "POST",
      path: signPath,
      timestamp: ts,
      rawBody: input.rawBody,
      apiSecret: input.dujiaoHmacSecret,
    });
    headers["Dujiao-Next-Api-Key"] = input.appId;
    headers["Dujiao-Next-Timestamp"] = ts;
    headers["Dujiao-Next-Signature"] = signature;
  }

  try {
    const response = await fetch(ssrfCheck.normalizedUrl, {
      method: "POST",
      headers,
      body: input.rawBody,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });

    if (response.status >= 300 && response.status < 400) {
      return {
        ok: false,
        httpStatus: response.status,
        error: `目标地址返回重定向（HTTP ${response.status}），已拒绝跟随`,
      };
    }

    // Cancel response body stream without buffering arbitrarily large payloads into memory.
    await response.body?.cancel().catch(() => undefined);

    if (response.status >= 200 && response.status < 300) {
      return { ok: true, httpStatus: response.status, error: null };
    }
    return {
      ok: false,
      httpStatus: response.status,
      error: `目标接口返回非 2xx 状态（HTTP ${response.status}）`,
    };
  } catch (err) {
    const isTimeout =
      err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      ok: false,
      httpStatus: null,
      error: isTimeout ? "请求超时（8s）" : truncateError(err),
    };
  }
}

export async function dispatchAgentWebhookForOrder(
  service: SupabaseClient,
  input: {
    userId: string;
    orderId: string;
    orderNo: string;
    eventType: Exclude<AgentWebhookEventType, "webhook.test">;
    overrideCallbackUrl?: string | null;
    refundAmount?: number;
    reason?: string;
  }
): Promise<{ dispatched: boolean; deliveryId?: string; status?: string }> {
  try {
    const { data: appRow, error: appErr } = await service
      .from("agent_applications")
      .select("id,user_id,app_id,status")
      .eq("user_id", input.userId)
      .eq("status", "approved")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (appErr || !appRow?.id || !appRow?.app_id) {
      return { dispatched: false };
    }

    const { data: credRow, error: credErr } = await service
      .from("agent_api_credentials")
      .select("webhook_url,webhook_secret_enc,webhook_enabled,webhook_events,hmac_secret_enc")
      .eq("application_id", appRow.id)
      .maybeSingle();

    if (credErr) {
      if (isMissingAgentCredentialsTableError(credErr)) {
        return { dispatched: false };
      }
      return { dispatched: false };
    }

    const cred = (credRow ?? {}) as {
      webhook_url?: string | null;
      webhook_secret_enc?: string | null;
      webhook_enabled?: boolean | null;
      webhook_events?: string[] | null;
      hmac_secret_enc?: string | null;
    };

    const subscribedEvents = Array.isArray(cred.webhook_events)
      ? cred.webhook_events
      : [...AGENT_WEBHOOK_EVENTS];
    const overrideUrl = String(input.overrideCallbackUrl ?? "").trim();
    const useOverride = Boolean(overrideUrl);
    const targetUrl = useOverride
      ? overrideUrl
      : cred.webhook_enabled && cred.webhook_url && subscribedEvents.includes(input.eventType)
        ? String(cred.webhook_url).trim()
        : "";

    if (!targetUrl) {
      return { dispatched: false };
    }

    const built = await buildLiveOrderWebhookPayload(
      service,
      input.orderId,
      input.orderNo,
      input.eventType,
      { refundAmount: input.refundAmount, reason: input.reason }
    );
    if (!built) {
      return { dispatched: false };
    }

    const { data: inserted, error: insertErr } = await service
      .from("agent_webhook_deliveries")
      .insert({
        application_id: String(appRow.id),
        user_id: input.userId,
        app_id: String(appRow.app_id),
        order_id: input.orderId,
        order_no: input.orderNo,
        event_type: input.eventType,
        target_url: targetUrl,
        payload_summary: {
          ...built.summary,
          dujiao_signing: useOverride,
        },
        status: "pending",
        attempt_count: 0,
        max_attempts: MAX_RETRY_ATTEMPTS,
      })
      .select("id")
      .single();

    if (insertErr || !inserted?.id) {
      return { dispatched: false };
    }

    const deliveryId = String(inserted.id);
    let webhookSecret: string | null = null;
    if (cred.webhook_secret_enc) {
      try {
        webhookSecret = decryptAgentSecret(cred.webhook_secret_enc);
      } catch {
        webhookSecret = null;
      }
    }
    let dujiaoHmacSecret: string | null = null;
    if (useOverride && cred.hmac_secret_enc) {
      try {
        dujiaoHmacSecret = decryptAgentSecret(cred.hmac_secret_enc);
      } catch {
        dujiaoHmacSecret = null;
      }
    }

    const rawBody = JSON.stringify(built.payload);
    const sendRes = await performSignedHttpPost({
      targetUrl,
      eventType: input.eventType,
      deliveryId,
      rawBody,
      appId: String(appRow.app_id),
      webhookSecret,
      dujiaoHmacSecret,
    });

    const nowIso = new Date().toISOString();
    const attemptCount = 1;
    const finalStatus = sendRes.ok
      ? "succeeded"
      : attemptCount >= MAX_RETRY_ATTEMPTS
        ? "failed"
        : "pending";

    await service
      .from("agent_webhook_deliveries")
      .update({
        status: finalStatus,
        attempt_count: attemptCount,
        last_http_status: sendRes.httpStatus,
        last_error: sendRes.error,
        delivered_at: sendRes.ok ? nowIso : null,
        next_retry_at: sendRes.ok ? null : nextRetryIso(attemptCount),
        updated_at: nowIso,
      })
      .eq("id", deliveryId);

    return { dispatched: true, deliveryId, status: finalStatus };
  } catch (err) {
    console.warn("[AgentWebhook] dispatch error:", truncateError(err));
    return { dispatched: false };
  }
}

export async function sendTestAgentWebhook(
  service: SupabaseClient,
  input: {
    applicationId: string;
    userId: string;
    appId: string;
  }
): Promise<
  | { ok: true; deliveryId: string; status: "succeeded" | "pending" | "failed"; httpStatus: number | null; error: string | null }
  | { ok: false; status: number; error: string }
> {
  const { data: cred, error: credErr } = await service
    .from("agent_api_credentials")
    .select("webhook_url,webhook_secret_enc")
    .eq("application_id", input.applicationId)
    .maybeSingle();

  if (credErr) {
    if (isMissingAgentCredentialsTableError(credErr)) {
      return { ok: false, status: 503, error: "Webhook 数据库表尚未初始化，请联系管理员执行迁移" };
    }
    return { ok: false, status: 500, error: "读取 Webhook 配置失败" };
  }

  const targetUrl = String((cred as { webhook_url?: string | null } | null)?.webhook_url ?? "").trim();
  const encSecret = String((cred as { webhook_secret_enc?: string | null } | null)?.webhook_secret_enc ?? "").trim();
  if (!targetUrl) {
    return { ok: false, status: 400, error: "请先保存有效的 HTTPS Webhook 回调地址" };
  }

  let webhookSecret: string | null = null;
  if (encSecret) {
    try {
      webhookSecret = decryptAgentSecret(encSecret);
    } catch {
      return { ok: false, status: 500, error: "Webhook 签名密钥解密失败，请重新轮换密钥" };
    }
  }

  const built = await buildLiveOrderWebhookPayload(
    service,
    "",
    "JL_TEST_WEBHOOK",
    "webhook.test"
  );
  if (!built) {
    return { ok: false, status: 500, error: "构建测试事件失败" };
  }

  const { data: inserted, error: insertErr } = await service
    .from("agent_webhook_deliveries")
    .insert({
      application_id: input.applicationId,
      user_id: input.userId,
      app_id: input.appId,
      order_id: null,
      order_no: "JL_TEST_WEBHOOK",
      event_type: "webhook.test",
      target_url: targetUrl,
      payload_summary: built.summary,
      status: "pending",
      attempt_count: 0,
      max_attempts: 1,
    })
    .select("id")
    .single();

  if (insertErr || !inserted?.id) {
    return { ok: false, status: 500, error: "写入测试投递日志失败" };
  }

  const deliveryId = String(inserted.id);
  const sendRes = await performSignedHttpPost({
    targetUrl,
    eventType: "webhook.test",
    deliveryId,
    rawBody: JSON.stringify(built.payload),
    appId: input.appId,
    webhookSecret,
  });

  const nowIso = new Date().toISOString();
  const finalStatus = sendRes.ok ? "succeeded" : "failed";

  await service
    .from("agent_webhook_deliveries")
    .update({
      status: finalStatus,
      attempt_count: 1,
      last_http_status: sendRes.httpStatus,
      last_error: sendRes.error,
      delivered_at: sendRes.ok ? nowIso : null,
      next_retry_at: null,
      updated_at: nowIso,
    })
    .eq("id", deliveryId);

  return {
    ok: true,
    deliveryId,
    status: finalStatus,
    httpStatus: sendRes.httpStatus,
    error: sendRes.error,
  };
}

export async function redeliverAgentWebhookById(
  service: SupabaseClient,
  input: {
    deliveryId: string;
    userId?: string;
    manual?: boolean;
  }
): Promise<
  | { ok: true; deliveryId: string; status: "succeeded" | "pending" | "failed"; httpStatus: number | null; error: string | null }
  | { ok: false; status: number; error: string }
> {
  let query = service
    .from("agent_webhook_deliveries")
    .select("id,application_id,user_id,app_id,order_id,order_no,event_type,target_url,payload_summary,attempt_count,max_attempts")
    .eq("id", input.deliveryId);

  if (input.userId) {
    query = query.eq("user_id", input.userId);
  }

  const { data: row, error: fetchErr } = await query.maybeSingle();
  if (fetchErr) {
    if (isMissingAgentCredentialsTableError(fetchErr)) {
      return { ok: false, status: 503, error: "Webhook 数据库表尚未初始化" };
    }
    return { ok: false, status: 500, error: "读取投递记录失败" };
  }
  if (!row) {
    return { ok: false, status: 404, error: "未找到对应的 Webhook 投递记录" };
  }

  const rec = row as {
    id: string;
    application_id: string;
    user_id: string;
    app_id: string;
    order_id: string | null;
    order_no: string;
    event_type: AgentWebhookEventType;
    target_url: string;
    payload_summary?: Record<string, unknown> | null;
    attempt_count: number;
    max_attempts: number;
  };

  const summaryObj =
    rec.payload_summary && typeof rec.payload_summary === "object"
      ? rec.payload_summary
      : {};
  const useDujiaoSigning = summaryObj.dujiao_signing === true;
  const savedRefundReason =
    typeof summaryObj.refund_reason === "string" ? summaryObj.refund_reason : undefined;
  const savedRefundAmount =
    typeof summaryObj.refunded_amount === "number" && Number.isFinite(summaryObj.refunded_amount)
      ? summaryObj.refunded_amount
      : undefined;

  const { data: cred } = await service
    .from("agent_api_credentials")
    .select("webhook_secret_enc")
    .eq("application_id", rec.application_id)
    .maybeSingle();

  let webhookSecret: string | null = null;
  const encSecret = String((cred as { webhook_secret_enc?: string | null } | null)?.webhook_secret_enc ?? "").trim();
  if (encSecret) {
    try {
      webhookSecret = decryptAgentSecret(encSecret);
    } catch {
      webhookSecret = null;
    }
  }

  const built = await buildLiveOrderWebhookPayload(
    service,
    rec.order_id ?? "",
    rec.order_no,
    rec.event_type,
    { refundAmount: savedRefundAmount, reason: savedRefundReason }
  );
  if (!built) {
    return { ok: false, status: 404, error: "关联订单不存在，无法重建推送内容" };
  }

  const hmacLoaded = useDujiaoSigning ? await loadAgentHmacSecret(service, rec.application_id) : null;
  const sendRes = await performSignedHttpPost({
    targetUrl: rec.target_url,
    eventType: rec.event_type,
    deliveryId: rec.id,
    rawBody: JSON.stringify(built.payload),
    appId: rec.app_id,
    webhookSecret,
    dujiaoHmacSecret: hmacLoaded && hmacLoaded.ok ? hmacLoaded.secret : null,
  });

  const nowIso = new Date().toISOString();
  const nextAttempt = (Number(rec.attempt_count) || 0) + 1;
  const maxAttempts = Math.max(1, Number(rec.max_attempts) || MAX_RETRY_ATTEMPTS);
  const finalStatus = sendRes.ok
    ? "succeeded"
    : input.manual
      ? "failed"
      : nextAttempt >= maxAttempts
        ? "failed"
        : "pending";

  await service
    .from("agent_webhook_deliveries")
    .update({
      status: finalStatus,
      attempt_count: nextAttempt,
      last_http_status: sendRes.httpStatus,
      last_error: sendRes.error,
      delivered_at: sendRes.ok ? nowIso : null,
      next_retry_at: sendRes.ok || input.manual ? null : nextRetryIso(nextAttempt),
      updated_at: nowIso,
    })
    .eq("id", rec.id);

  return {
    ok: true,
    deliveryId: rec.id,
    status: finalStatus,
    httpStatus: sendRes.httpStatus,
    error: sendRes.error,
  };
}

export async function processPendingAgentWebhookRetries(
  service: SupabaseClient,
  limit = 30
): Promise<{ scanned: number; succeeded: number; failed: number; rescheduled: number }> {
  const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit)));
  const nowIso = new Date().toISOString();

  const { data: rows, error } = await service
    .from("agent_webhook_deliveries")
    .select("id")
    .eq("status", "pending")
    .not("next_retry_at", "is", null)
    .lte("next_retry_at", nowIso)
    .order("next_retry_at", { ascending: true })
    .limit(safeLimit);

  if (error || !Array.isArray(rows) || rows.length === 0) {
    return { scanned: 0, succeeded: 0, failed: 0, rescheduled: 0 };
  }

  let succeeded = 0;
  let failed = 0;
  let rescheduled = 0;

  for (const r of rows) {
    const res = await redeliverAgentWebhookById(service, {
      deliveryId: String((r as { id: string }).id),
      manual: false,
    });
    if (res.ok) {
      if (res.status === "succeeded") succeeded += 1;
      else if (res.status === "pending") rescheduled += 1;
      else failed += 1;
    } else {
      failed += 1;
    }
  }

  return { scanned: rows.length, succeeded, failed, rescheduled };
}
