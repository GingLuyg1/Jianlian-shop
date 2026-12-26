import "server-only";

import http from "node:http";
import https from "node:https";
import type { SupabaseClient } from "@supabase/supabase-js";

import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import {
  formatTelegramNotificationMessage,
  maskTelegramChatId,
  normalizeTelegramChatId,
  parseTelegramChatIdList,
  resolveTelegramNotificationConfig,
  sendTelegramHtmlMessage,
  type ResolvedTelegramNotificationConfig,
  type TelegramBusinessEventType,
  type TelegramNotificationEvent,
  type TelegramSendResult,
} from "@/lib/notifications/telegram-core.mjs";

const TELEGRAM_SETTING_KEYS = [
  "site_name",
  "telegram_notifications_enabled",
  "telegram_chat_id",
  "telegram_broadcast_chat_ids",
  "telegram_low_stock_threshold",
  "telegram_notify_new_order",
  "telegram_notify_payment_success",
  "telegram_notify_low_stock",
  "telegram_notify_new_ticket",
  "telegram_notify_refund",
  "telegram_notify_admin_alerts",
  "telegram_broadcast_announcements",
] as const;

const CONFIG_CACHE_TTL_MS = 15_000;

type CachedTelegramConfig = {
  expiresAt: number;
  siteName: string;
  config: ResolvedTelegramNotificationConfig;
};

let cachedConfig: CachedTelegramConfig | null = null;

export function invalidateTelegramNotificationConfigCache() {
  cachedConfig = null;
}

export type TelegramBotRuntimeStatus = {
  hasBotToken: boolean;
  hasEnvChatId: boolean;
  envChatIdMasked: string;
  hasEnvBroadcastChatIds: boolean;
  envBroadcastCount: number;
  hasRelayUrl: boolean;
  hasRelaySecret: boolean;
  transportMode: "relay" | "direct";
  customApiBaseConfigured: boolean;
};

export function getTelegramBotRuntimeStatus(): TelegramBotRuntimeStatus {
  const envChatId = normalizeTelegramChatId(String(process.env.TELEGRAM_ADMIN_CHAT_ID ?? ""));
  const envBroadcastIds = parseTelegramChatIdList(String(process.env.TELEGRAM_PUBLIC_BROADCAST_CHAT_IDS ?? ""));
  const relayUrl = String(process.env.TELEGRAM_BOT_RELAY_URL ?? "").trim();
  const apiBase = String(process.env.TELEGRAM_API_BASE_URL ?? "").trim();
  return {
    hasBotToken: Boolean(String(process.env.TELEGRAM_BOT_TOKEN ?? "").trim()),
    hasEnvChatId: Boolean(envChatId),
    envChatIdMasked: maskTelegramChatId(envChatId),
    hasEnvBroadcastChatIds: envBroadcastIds.length > 0,
    envBroadcastCount: envBroadcastIds.length,
    hasRelayUrl: Boolean(relayUrl),
    hasRelaySecret: Boolean(String(process.env.TELEGRAM_BOT_RELAY_SECRET ?? "").trim()),
    transportMode: relayUrl ? "relay" : "direct",
    customApiBaseConfigured: Boolean(apiBase && apiBase !== "https://api.telegram.org"),
  };
}

function postJsonOverIpv4(
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; timeoutMs: number }
): Promise<{ status: number; bodyText: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const transport = parsed.protocol === "http:" ? http : https;
    const payloadBuffer = Buffer.from(init.body, "utf8");
    let settled = false;
    const finish = (err: Error | null, res?: { status: number; bodyText: string }) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(res!);
    };
    const req = transport.request(
      parsed,
      {
        method: init.method,
        family: 4,
        headers: {
          ...init.headers,
          "content-length": String(payloadBuffer.byteLength),
        },
        timeout: init.timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        res.on("data", (chunk: Buffer) => {
          totalBytes += chunk.byteLength;
          if (totalBytes <= 64 * 1024) {
            chunks.push(chunk);
          }
        });
        res.on("end", () => {
          finish(null, {
            status: res.statusCode ?? 0,
            bodyText: Buffer.concat(chunks).toString("utf8"),
          });
        });
        res.on("error", (err) => finish(err));
      }
    );
    req.on("timeout", () => {
      req.destroy(new Error(`IPv4 request timed out after ${init.timeoutMs}ms`));
    });
    req.on("error", (err) => finish(err));
    req.write(payloadBuffer);
    req.end();
  });
}

function unwrapSettingValue(raw: unknown): unknown {
  if (raw && typeof raw === "object" && "value" in raw) {
    return (raw as { value?: unknown }).value;
  }
  return raw;
}

async function loadTelegramRuntimeConfig(
  client?: SupabaseClient | null,
  bypassCache = false
): Promise<{ siteName: string; config: ResolvedTelegramNotificationConfig }> {
  const now = Date.now();
  if (!bypassCache && cachedConfig && cachedConfig.expiresAt > now) {
    return { siteName: cachedConfig.siteName, config: cachedConfig.config };
  }

  const settingsMap: Record<string, unknown> = {};
  const supabase = client ?? getSupabaseServiceRoleClient();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from("site_settings")
        .select("setting_key,setting_value")
        .in("setting_key", [...TELEGRAM_SETTING_KEYS]);
      if (!error && Array.isArray(data)) {
        for (const row of data as Array<{ setting_key?: unknown; setting_value?: unknown }>) {
          const key = typeof row.setting_key === "string" ? row.setting_key : "";
          if (key) {
            settingsMap[key] = unwrapSettingValue(row.setting_value);
          }
        }
      }
    } catch {
      // Fall back to environment defaults if settings table cannot be read.
    }
  }

  const siteName =
    typeof settingsMap.site_name === "string" && settingsMap.site_name.trim()
      ? settingsMap.site_name.trim()
      : "Jianlian";
  const config = resolveTelegramNotificationConfig({
    settings: settingsMap,
    env: process.env,
  });

  cachedConfig = {
    expiresAt: now + CONFIG_CACHE_TTL_MS,
    siteName,
    config,
  };
  return { siteName, config };
}

async function dispatchBusinessEvent(
  eventType: TelegramBusinessEventType,
  event: TelegramNotificationEvent,
  client?: SupabaseClient | null
): Promise<TelegramSendResult> {
  try {
    const { siteName, config } = await loadTelegramRuntimeConfig(client);
    if (!config.enabled || !config.events[eventType]) {
      return { ok: false, skipped: true };
    }
    if (!config.chatId || (!config.botToken && !config.relayUrl)) {
      return { ok: false, skipped: true };
    }
    const html = formatTelegramNotificationMessage({
      ...event,
      siteName: event.siteName || siteName,
    });
    const result = await sendTelegramHtmlMessage({
      botToken: config.botToken,
      chatId: config.chatId,
      html,
      apiBaseUrl: config.apiBaseUrl,
      relayUrl: config.relayUrl,
      relaySecret: config.relaySecret,
      ipv4FallbackImpl: postJsonOverIpv4,
    });
    if (!result.ok && !result.skipped) {
      console.warn(`[Telegram Notify] ${eventType} send failed:`, result.error ?? "unknown");
    }
    return result;
  } catch (error) {
    console.warn(`[Telegram Notify] ${eventType} unexpected error:`, error instanceof Error ? error.message : String(error));
    return { ok: false, skipped: false, error: "Telegram 推送异常" };
  }
}

export async function notifyTelegramNewOrder(
  input: Omit<Extract<TelegramNotificationEvent, { type: "new_order" }>, "type"> & { orderId?: string | null },
  client?: SupabaseClient | null
) {
  let productName = input.productName ?? null;
  let skuTitle = input.skuTitle ?? null;
  const supabase = client ?? getSupabaseServiceRoleClient();
  if (!productName && input.orderId && supabase) {
    try {
      const { data: itemRow } = await supabase
        .from("order_items")
        .select("product_name,sku_title")
        .eq("order_id", input.orderId)
        .limit(1)
        .maybeSingle();
      if (itemRow && typeof itemRow === "object") {
        const rec = itemRow as Record<string, unknown>;
        if (typeof rec.product_name === "string" && rec.product_name.trim()) productName = rec.product_name.trim();
        if (typeof rec.sku_title === "string" && rec.sku_title.trim()) skuTitle = rec.sku_title.trim();
      }
    } catch {
      // Best-effort enrichment only.
    }
  }
  const { orderId: _orderId, ...eventPayload } = input;
  return dispatchBusinessEvent(
    "new_order",
    { type: "new_order", ...eventPayload, productName, skuTitle },
    supabase
  );
}

export async function notifyTelegramPaymentSuccess(
  input: Omit<Extract<TelegramNotificationEvent, { type: "payment_success" }>, "type">,
  client?: SupabaseClient | null
) {
  return dispatchBusinessEvent("payment_success", { type: "payment_success", ...input }, client);
}

function isTempPhoneSilentNotificationOrderItem(item: Record<string, unknown>): boolean {
  const slug = String(item.product_slug ?? "").trim().toLowerCase();
  if (slug === "fivesim-global-temp-phone") return true;
  const categoryName = String(item.category_name ?? "").trim();
  if (categoryName === "全球接码") return true;
  const snap =
    item.product_snapshot && typeof item.product_snapshot === "object" && !Array.isArray(item.product_snapshot)
      ? (item.product_snapshot as Record<string, unknown>)
      : null;
  if (!snap) return false;
  if (String(snap.slug ?? "").trim().toLowerCase() === "fivesim-global-temp-phone") return true;
  if (String(snap.category_name ?? "").trim() === "全球接码") return true;
  const binding =
    snap.supplier_binding && typeof snap.supplier_binding === "object" && !Array.isArray(snap.supplier_binding)
      ? (snap.supplier_binding as Record<string, unknown>)
      : null;
  return String(binding?.supplier ?? "").trim().toLowerCase() === "fivesim";
}

export async function notifyTelegramPaymentSuccessByBusiness(
  params: {
    businessType: "order" | "recharge";
    businessId: string;
    businessNo?: string | null;
    amount?: number | string | null;
    currency?: string;
    paymentMethod?: string | null;
    source?: string | null;
    deliveryError?: string | null;
  },
  client?: SupabaseClient | null
) {
  const supabase = client ?? getSupabaseServiceRoleClient();
  let businessNo = params.businessNo ?? null;
  let amount = params.amount;
  let currency = params.currency ?? "CNY";
  let paymentMethod = params.paymentMethod ?? null;
  let customerEmail: string | null = null;
  let productName: string | null = null;

  if (supabase && params.businessId) {
    try {
      if (params.businessType === "order") {
        const { data: orderRow } = await supabase
          .from("orders")
          .select("order_no,total_amount,currency,payment_method,customer_email,order_items(product_name,sku_title,product_slug,category_name,product_snapshot)")
          .eq("id", params.businessId)
          .maybeSingle();
        if (orderRow && typeof orderRow === "object") {
          const rec = orderRow as Record<string, unknown>;
          businessNo = businessNo || (typeof rec.order_no === "string" ? rec.order_no : null);
          if (amount === undefined || amount === null) amount = rec.total_amount as number | string | null;
          if (typeof rec.currency === "string" && rec.currency.trim()) currency = rec.currency.trim();
          paymentMethod = paymentMethod || (typeof rec.payment_method === "string" ? rec.payment_method : null);
          customerEmail = typeof rec.customer_email === "string" ? rec.customer_email : null;
          const items = Array.isArray(rec.order_items) ? (rec.order_items as Array<Record<string, unknown>>) : [];
          if (items.length > 0 && items.every(isTempPhoneSilentNotificationOrderItem)) {
            return { ok: true, skipped: true };
          }
          if (items.length > 0) {
            const first = items[0];
            const name = typeof first.product_name === "string" ? first.product_name : "";
            const sku = typeof first.sku_title === "string" ? first.sku_title : "";
            productName = sku ? `${name} / ${sku}` : name || null;
          }
        }
      } else {
        const { data: rechargeRow } = await supabase
          .from("account_recharges")
          .select("recharge_no,amount,currency,payment_method")
          .eq("id", params.businessId)
          .maybeSingle();
        if (rechargeRow && typeof rechargeRow === "object") {
          const rec = rechargeRow as Record<string, unknown>;
          businessNo = businessNo || (typeof rec.recharge_no === "string" ? rec.recharge_no : null);
          if (amount === undefined || amount === null) amount = rec.amount as number | string | null;
          if (typeof rec.currency === "string" && rec.currency.trim()) currency = rec.currency.trim();
          paymentMethod = paymentMethod || (typeof rec.payment_method === "string" ? rec.payment_method : null);
        }
      }
    } catch {
      // Best-effort enrichment only; never block notification.
    }
  }

  return notifyTelegramPaymentSuccess(
    {
      businessType: params.businessType,
      businessNo,
      amount,
      currency,
      paymentMethod,
      source: params.source,
      customerEmail,
      productName,
      deliveryError: params.deliveryError,
    },
    supabase
  );
}

export async function notifyTelegramLowStock(
  input: Omit<Extract<TelegramNotificationEvent, { type: "low_stock" }>, "type">,
  client?: SupabaseClient | null
) {
  return dispatchBusinessEvent("low_stock", { type: "low_stock", ...input }, client);
}

export async function checkAndNotifyTelegramLowStockForOrder(
  supabase: SupabaseClient,
  orderId: string,
  failureReason?: string | null,
  refreshedStockByKey?: ReadonlyMap<string, number>
) {
  try {
    const { config } = await loadTelegramRuntimeConfig(supabase);
    if (!config.enabled || !config.events.low_stock) return;
    if (!config.chatId || (!config.botToken && !config.relayUrl)) return;

    const { data: orderData } = await supabase
      .from("orders")
      .select("order_no,order_items(product_id,sku_id,product_name,sku_title,delivery_type)")
      .eq("id", orderId)
      .maybeSingle();

    if (!orderData || typeof orderData !== "object") return;
    const orderRec = orderData as {
      order_no?: unknown;
      order_items?: Array<{
        product_id?: unknown;
        sku_id?: unknown;
        product_name?: unknown;
        sku_title?: unknown;
        delivery_type?: unknown;
      }>;
    };
    const orderNo = typeof orderRec.order_no === "string" ? orderRec.order_no : null;
    const items = Array.isArray(orderRec.order_items) ? orderRec.order_items : [];

    const checkedKeys = new Set<string>();
    for (const item of items) {
      const productId = typeof item.product_id === "string" ? item.product_id : "";
      const skuId = typeof item.sku_id === "string" ? item.sku_id : "";
      const dedupeKey = `${productId}:${skuId}`;
      if (!productId || checkedKeys.has(dedupeKey)) continue;
      checkedKeys.add(dedupeKey);

      const productName = typeof item.product_name === "string" && item.product_name.trim()
        ? item.product_name.trim()
        : productId;
      const skuTitle = typeof item.sku_title === "string" && item.sku_title.trim()
        ? item.sku_title.trim()
        : null;

      const [{ data: prodRow }, skuRes] = await Promise.all([
        supabase
          .from("products")
          .select("stock,metadata")
          .eq("id", productId)
          .maybeSingle(),
        skuId
          ? supabase
              .from("product_skus")
              .select("stock,metadata")
              .eq("id", skuId)
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      const prodMeta =
        prodRow && typeof prodRow === "object" && (prodRow as { metadata?: unknown }).metadata && typeof (prodRow as { metadata?: unknown }).metadata === "object"
          ? ((prodRow as { metadata: Record<string, unknown> }).metadata)
          : {};
      const skuRow = skuRes.data as { stock?: unknown; metadata?: unknown } | null;
      const skuMeta =
        skuRow && skuRow.metadata && typeof skuRow.metadata === "object"
          ? (skuRow.metadata as Record<string, unknown>)
          : {};

      const fulfillmentSource = String(skuMeta.fulfillment_source ?? prodMeta.fulfillment_source ?? "").trim();
      const supplierCode = String(skuMeta.supplier ?? prodMeta.supplier ?? "").trim();
      if (supplierCode.toLowerCase() === "fivesim") continue;
      const isSupplierManaged = fulfillmentSource === "supplier" && Boolean(supplierCode);

      let remainingStock: number | null = null;
      if (isSupplierManaged) {
        // Supplier auto-purchase items are not backed by local digital_inventory.
        // Use freshly synced live stock when available, otherwise authoritative DB stock.
        const freshlySynced = refreshedStockByKey?.get(dedupeKey);
        if (typeof freshlySynced === "number" && Number.isFinite(freshlySynced)) {
          remainingStock = freshlySynced;
        } else if (skuRow) {
          const qty = Number(skuRow.stock);
          if (Number.isFinite(qty)) remainingStock = qty;
        } else if (prodRow) {
          const qty = Number((prodRow as { stock?: unknown }).stock);
          if (Number.isFinite(qty)) remainingStock = qty;
        }
      } else if (skuId) {
        const { count: invCount, error: invErr } = await supabase
          .from("digital_inventory")
          .select("id", { count: "exact", head: true })
          .eq("sku_id", skuId)
          .eq("status", "available");
        if (!invErr && typeof invCount === "number") {
          remainingStock = invCount;
        } else if (skuRow) {
          const qty = Number(skuRow.stock);
          if (Number.isFinite(qty)) remainingStock = qty;
        }
      } else {
        const { count: invCount, error: invErr } = await supabase
          .from("digital_inventory")
          .select("id", { count: "exact", head: true })
          .eq("product_id", productId)
          .eq("status", "available");
        if (!invErr && typeof invCount === "number") {
          remainingStock = invCount;
        } else if (prodRow) {
          const qty = Number((prodRow as { stock?: unknown }).stock);
          if (Number.isFinite(qty)) remainingStock = qty;
        }
      }

      if (failureReason || (remainingStock !== null && remainingStock <= config.lowStockThreshold)) {
        const defaultReason = isSupplierManaged
          ? remainingStock === 0
            ? "实时库存已耗尽，商品已同步缺货，请核查补货"
            : "实时库存低于告警阈值，请关注补货"
          : remainingStock === 0
            ? "本地库存已耗尽，请及时补货"
            : "本地库存低于告警阈值，请准备补货";

        await notifyTelegramLowStock(
          {
            productName,
            skuTitle,
            remainingStock: remainingStock ?? 0,
            threshold: config.lowStockThreshold,
            orderNo,
            reason: failureReason || defaultReason,
          },
          supabase
        );
      }
    }
  } catch (error) {
    console.warn("[Telegram Notify] low_stock check failed:", error instanceof Error ? error.message : String(error));
  }
}

export async function notifyTelegramNewTicket(
  input: Omit<Extract<TelegramNotificationEvent, { type: "new_ticket" }>, "type">,
  client?: SupabaseClient | null
) {
  return dispatchBusinessEvent("new_ticket", { type: "new_ticket", ...input }, client);
}

export async function notifyTelegramTicketReply(
  input: Omit<Extract<TelegramNotificationEvent, { type: "ticket_reply" }>, "type">,
  client?: SupabaseClient | null
) {
  return dispatchBusinessEvent("new_ticket", { type: "ticket_reply", ...input }, client);
}

export async function getAuthorizedTelegramAdminIds(client?: SupabaseClient | null): Promise<string[]> {
  const ids = new Set<string>();
  const envChat = normalizeTelegramChatId(String(process.env.TELEGRAM_ADMIN_CHAT_ID ?? ""));
  if (/^\d{5,20}$/.test(envChat)) ids.add(envChat);
  for (const extra of parseTelegramChatIdList(String(process.env.TELEGRAM_ADMIN_USER_IDS ?? ""))) {
    if (/^\d{5,20}$/.test(extra)) ids.add(extra);
  }
  const { config } = await loadTelegramRuntimeConfig(client);
  if (/^\d{5,20}$/.test(config.chatId)) ids.add(config.chatId);
  return Array.from(ids);
}

export async function sendTelegramDirectReply(params: {
  chatId: string;
  html: string;
  replyMarkup?: Record<string, unknown>;
  replyToMessageId?: number;
  client?: SupabaseClient | null;
}) {
  const { config } = await loadTelegramRuntimeConfig(params.client);
  return sendTelegramHtmlMessage({
    botToken: config.botToken,
    chatId: params.chatId,
    html: params.html,
    apiBaseUrl: config.apiBaseUrl,
    relayUrl: config.relayUrl,
    relaySecret: config.relaySecret,
    replyMarkup: params.replyMarkup,
    replyToMessageId: params.replyToMessageId,
    timeoutMs: 12000,
    ipv4FallbackImpl: postJsonOverIpv4,
  });
}

export async function notifyTelegramRefund(
  input: Omit<Extract<TelegramNotificationEvent, { type: "refund" }>, "type">,
  client?: SupabaseClient | null
) {
  return dispatchBusinessEvent("refund", { type: "refund", ...input }, client);
}

export async function notifyTelegramAdminAlert(
  input: Omit<Extract<TelegramNotificationEvent, { type: "admin_alert" }>, "type">,
  client?: SupabaseClient | null
) {
  return dispatchBusinessEvent("admin_alert", { type: "admin_alert", ...input }, client);
}

/**
 * Broadcasts a public site announcement to configured customer Telegram groups/channels.
 * Strictly isolated from private admin alerts/order details.
 */
export async function broadcastTelegramAnnouncement(
  input: Omit<Extract<TelegramNotificationEvent, { type: "announcement_broadcast" }>, "type">,
  client?: SupabaseClient | null
) {
  try {
    const { siteName, config } = await loadTelegramRuntimeConfig(client);
    if (!config.enabled || !config.events.announcement_broadcast) {
      return { ok: false, skipped: true, sentCount: 0, totalTargets: 0 };
    }
    const targets = config.broadcastChatIds;
    if (!targets.length || (!config.botToken && !config.relayUrl)) {
      return { ok: false, skipped: true, sentCount: 0, totalTargets: targets.length };
    }

    const html = formatTelegramNotificationMessage({
      type: "announcement_broadcast",
      siteName: input.siteName || siteName,
      title: input.title,
      content: input.content,
      announcementType: input.announcementType ?? "info",
      siteUrl: input.siteUrl ?? (process.env.NEXT_PUBLIC_SITE_URL || "https://www.jianlian.shop"),
      timestamp: input.timestamp,
    });

    const results = await Promise.all(
      targets.map((targetChatId) =>
        sendTelegramHtmlMessage({
          botToken: config.botToken,
          chatId: targetChatId,
          html,
          apiBaseUrl: config.apiBaseUrl,
          relayUrl: config.relayUrl,
          relaySecret: config.relaySecret,
          ipv4FallbackImpl: postJsonOverIpv4,
        })
      )
    );
    const sentCount = results.filter((r) => r.ok).length;
    if (sentCount < targets.length) {
      console.warn(`[Telegram Broadcast] sent ${sentCount}/${targets.length} announcement targets`);
    }
    return { ok: sentCount > 0, skipped: false, sentCount, totalTargets: targets.length };
  } catch (error) {
    console.warn("[Telegram Broadcast] unexpected error:", error instanceof Error ? error.message : String(error));
    return { ok: false, skipped: false, sentCount: 0, totalTargets: 0 };
  }
}

export async function sendTelegramAdminHtmlAlert(
  html: string,
  client?: SupabaseClient | null
): Promise<TelegramSendResult> {
  try {
    const { config } = await loadTelegramRuntimeConfig(client);
    if (!config.enabled || !config.events.admin_alert) {
      return { ok: false, skipped: true };
    }
    if (!config.chatId || (!config.botToken && !config.relayUrl)) {
      return { ok: false, skipped: true };
    }
    const result = await sendTelegramHtmlMessage({
      botToken: config.botToken,
      chatId: config.chatId,
      html,
      apiBaseUrl: config.apiBaseUrl,
      relayUrl: config.relayUrl,
      relaySecret: config.relaySecret,
      ipv4FallbackImpl: postJsonOverIpv4,
    });
    if (!result.ok && !result.skipped) {
      console.warn("[Telegram Notify] admin_html_alert send failed:", result.error ?? "unknown");
    }
    return result;
  } catch (error) {
    console.warn(
      "[Telegram Notify] admin_html_alert unexpected error:",
      error instanceof Error ? error.message : String(error)
    );
    return { ok: false, skipped: false, error: "Telegram 推送异常" };
  }
}

export async function sendTelegramTestNotification(params: {
  target?: "admin" | "broadcast";
  chatIdOverride?: string | null;
  broadcastChatIdsOverride?: string | null;
  operatorEmail?: string | null;
  client?: SupabaseClient | null;
}) {
  const { siteName, config } = await loadTelegramRuntimeConfig(params.client, true);
  const target = params.target === "broadcast" ? "broadcast" : "admin";

  if (target === "broadcast") {
    const overrideTargets = parseTelegramChatIdList(String(params.broadcastChatIdsOverride ?? ""));
    const targets = overrideTargets.length > 0 ? overrideTargets : config.broadcastChatIds;
    if (!targets.length) {
      return {
        ok: false,
        skipped: true,
        error: "未配置客户群组/频道 Chat ID（请填写至少一个群组或频道 ID）",
        chatIdMasked: "",
        transportMode: config.transportMode,
      };
    }
    const html = formatTelegramNotificationMessage({
      type: "announcement_broadcast",
      siteName,
      title: "公告广播通道测试",
      content: "这是一条公开公告广播测试消息。后续网站公告有新增或更新时，将自动同步到此群组/频道。",
      announcementType: "info",
      siteUrl: process.env.NEXT_PUBLIC_SITE_URL || "https://www.jianlian.shop",
    });
    const results = await Promise.all(
      targets.map((id) =>
        sendTelegramHtmlMessage({
          botToken: config.botToken,
          chatId: id,
          html,
          apiBaseUrl: config.apiBaseUrl,
          relayUrl: config.relayUrl,
          relaySecret: config.relaySecret,
          ipv4FallbackImpl: postJsonOverIpv4,
        })
      )
    );
    const okCount = results.filter((r) => r.ok).length;
    const firstErr = results.find((r) => !r.ok)?.error;
    return {
      ok: okCount === targets.length,
      skipped: false,
      error: okCount === targets.length ? undefined : (firstErr || `部分目标发送失败（成功 ${okCount}/${targets.length}）`),
      chatIdMasked: targets.map((id) => maskTelegramChatId(id)).join(", "),
      transportMode: config.transportMode,
    };
  }

  const targetChatId = normalizeTelegramChatId(String(params.chatIdOverride ?? "")) || config.chatId;
  const html = formatTelegramNotificationMessage({
    type: "test",
    siteName,
    operatorEmail: params.operatorEmail ?? null,
  });

  const result = await sendTelegramHtmlMessage({
    botToken: config.botToken,
    chatId: targetChatId,
    html,
    apiBaseUrl: config.apiBaseUrl,
    relayUrl: config.relayUrl,
    relaySecret: config.relaySecret,
    ipv4FallbackImpl: postJsonOverIpv4,
  });

  return {
    ...result,
    chatIdMasked: maskTelegramChatId(targetChatId),
    transportMode: config.transportMode,
  };
}
