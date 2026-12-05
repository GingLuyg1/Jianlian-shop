import "server-only";

import { randomBytes } from "node:crypto";

import { writeAdminAuditLog } from "@/lib/admin/audit-log-service";
import { invalidateDashboardSummaryCache } from "@/lib/admin/dashboard-summary-cache";
import { deliverDigitalOrder, getDeliveryErrorMessage } from "@/lib/delivery/delivery-service";
import { invalidateTelegramNotificationConfigCache } from "@/lib/notifications/telegram";
import {
  diagnoseAnomalyWithAi,
  getResolvedTelegramAiConfig,
  getTelegramAiDailyUsageStats,
  invalidateTelegramAiKnowledgeCache,
  loadTelegramAiAndModSettings,
} from "@/lib/notifications/telegram-ai";
import {
  checkBscRpcStatus,
  checkTronRpcStatus,
  collectSupplierBalancesData,
  collectTodayBusinessMetrics,
} from "@/lib/notifications/telegram-bot-ops";
import {
  escapeTelegramHtml,
  sanitizeTelegramCustomerEmail,
  truncateTelegramText,
} from "@/lib/notifications/telegram-core.mjs";
import {
  buildControlToggleCallbackData,
  buildRetryCancelCallbackData,
  buildRetryConfirmCallbackData,
  buildRetryDeliveryCallbackData,
} from "@/lib/notifications/telegram-group-mod-core.mjs";
import {
  isAutoDeliveryFailed,
  isManualPendingDelivery,
  isOrderEligibleForDeliveryAttention,
} from "@/lib/orders/delivery-attention";
import { isClosedOrderStatus } from "@/lib/reports/order-revenue-metrics.mjs";
import { SITE_SETTING_DEFINITIONS, serializeSettingValue } from "@/lib/settings/types";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { listAdminServerTickets } from "@/lib/tickets/server";

function nowBeijingStr() {
  return new Date().toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function getBeijingYesterdayDateKey(): string {
  const now = new Date();
  const shanghaiMs = now.getTime() + 8 * 3600_000;
  const yesterday = new Date(shanghaiMs - 24 * 3600_000);
  return yesterday.toISOString().slice(0, 10);
}

/**
 * Builds the 0-AI-cost Daily Business Report sent automatically at the configured Beijing time.
 * If triggered at 00:00..00:15, automatically summarizes yesterday's full day so the numbers aren't empty!
 */
export async function buildDailyBusinessReportForTelegram(targetDateBeijing?: string): Promise<string> {
  let reportDate = targetDateBeijing;
  if (!reportDate) {
    const hhmm = new Date().toLocaleTimeString("en-GB", {
      timeZone: "Asia/Shanghai",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const [hh, mm] = hhmm.split(":").map(Number);
    reportDate = hh === 0 && mm <= 15
      ? getBeijingYesterdayDateKey()
      : new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
  }

  const [metrics, suppliers, aiCfg] = await Promise.all([
    collectTodayBusinessMetrics(reportDate),
    collectSupplierBalancesData(),
    getResolvedTelegramAiConfig(),
  ]);
  const aiStats = getTelegramAiDailyUsageStats(aiCfg);

  const lines = [
    `🌙 <b>Jianlian 每日经营日报（${escapeTelegramHtml(metrics.beijingDate)}）</b>`,
    "",
    "<b>📈 销售与工单汇总</b>",
    `• 当日总下单：<b>${metrics.totalOrders}</b> 笔`,
    `• 当日有效成交：<b>${metrics.paidCount}</b> 笔`,
    `• 当日实收净额：<b>¥${metrics.paidNetRevenue.toFixed(2)}</b>`,
    `• 待审核退款：<b>${metrics.pendingRefunds}</b> 笔`,
    `• 待处理工单：<b>${metrics.pendingTickets}</b> 条`,
    "",
    "<b>💰 5 家上游供应商余额</b>",
  ];

  for (const row of suppliers) {
    const icon = !row.ok ? "⚪" : row.low ? "🔴" : "🟢";
    lines.push(`${icon} ${escapeTelegramHtml(row.name)}：${escapeTelegramHtml(row.display)}`);
  }

  lines.push("");
  lines.push("<b>⚡ AI 今日消耗</b>");
  lines.push(`• 当前模型：<code>${escapeTelegramHtml(aiCfg.model)}</code>`);
  lines.push(`• 今日调用：<b>${aiStats.todayCalls}</b> / ${aiStats.dailyMaxCalls} 次（本日报本身 0 消耗）`);
  lines.push("");
  lines.push(`• 生成时间：${nowBeijingStr()} (GMT+8)`);

  return lines.join("\n");
}

export type AnomalyCheckResult = {
  hasAnomaly: boolean;
  fingerprint: string;
  html: string;
  retryCandidates: Array<{ orderId: string; orderNo: string }>;
};

/**
 * Checks storefront & fulfillment health:
 * 1) Paid orders with auto-delivery failures or pending manual delivery
 * 2) USDT chain_payment_sessions in manual_review / payment_failed / underpaid
 * 3) Pending customer tickets
 * 4) Supplier low balances or unreachable APIs
 * 5) BSC / TRON RPC reachability
 *
 * Only invokes AI (`gpt-5.6-sol`) when real anomalies exist AND `withAiDiagnosis` is true (0 AI cost when healthy).
 */
export async function runSiteAnomalyCheckForTelegram(options?: {
  withAiDiagnosis?: boolean;
  includeHealthyAi?: boolean;
}): Promise<AnomalyCheckResult> {
  const withAi = options?.withAiDiagnosis !== false;
  const service = getSupabaseServiceRoleClient();

  const [suppliers, bscStatus, tronStatus, ticketRes] = await Promise.all([
    collectSupplierBalancesData(),
    checkBscRpcStatus(),
    checkTronRpcStatus(),
    listAdminServerTickets().catch(() => null),
  ]);

  const failedAutoOrders: Array<{ orderId: string; orderNo: string; reason: string }> = [];
  const manualPendingOrders: Array<{ orderId: string; orderNo: string }> = [];
  const usdtProblemSessions: Array<{ status: string; amount: string; method: string; businessNo: string }> = [];

  if (service) {
    try {
      const [deliveriesRes, usdtRes] = await Promise.all([
        service
          .from("order_deliveries")
          .select("id,order_id,delivery_status,delivery_type,failure_reason,orders(id,order_no,status,payment_status)")
          .in("delivery_status", ["failed", "pending"])
          .order("created_at", { ascending: false })
          .limit(40),
        service
          .from("chain_payment_sessions")
          .select("status,expected_amount,payment_method,business_no")
          .in("status", ["manual_review", "payment_failed", "underpaid"])
          .order("updated_at", { ascending: false })
          .limit(10),
      ]);

      const seenFailedOrderIds = new Set<string>();
      const seenManualOrderIds = new Set<string>();
      for (const row of (deliveriesRes.data ?? []) as Array<Record<string, unknown>>) {
        const parentRaw = Array.isArray(row.orders) ? row.orders[0] : row.orders;
        const parent = (parentRaw && typeof parentRaw === "object" ? parentRaw : null) as Record<string, unknown> | null;
        const orderId = String(parent?.id ?? row.order_id ?? "").trim();
        const orderNo = String(parent?.order_no ?? "").trim() || orderId.slice(0, 8);

        if (isAutoDeliveryFailed(row as Parameters<typeof isAutoDeliveryFailed>[0])) {
          if (orderId && !seenFailedOrderIds.has(orderId)) {
            seenFailedOrderIds.add(orderId);
            failedAutoOrders.push({
              orderId,
              orderNo,
              reason: truncateTelegramText(String(row.failure_reason ?? "自动发货失败"), 60),
            });
          }
        } else if (isManualPendingDelivery(row as Parameters<typeof isManualPendingDelivery>[0])) {
          if (orderId && !seenManualOrderIds.has(orderId)) {
            seenManualOrderIds.add(orderId);
            manualPendingOrders.push({ orderId, orderNo });
          }
        }
      }

      for (const s of (usdtRes.data ?? []) as Array<Record<string, unknown>>) {
        usdtProblemSessions.push({
          status: String(s.status ?? ""),
          amount: String(s.expected_amount ?? "-"),
          method: String(s.payment_method ?? "usdt"),
          businessNo: String(s.business_no ?? "-"),
        });
      }
    } catch {
      // Non-fatal fallback
    }
  }

  const lowOrBrokenSuppliers = suppliers.filter((s) => s.low || (!s.ok && s.display !== "未配置密钥"));
  const pendingTickets = ticketRes?.counts.processing ?? 0;

  const anomalies: string[] = [];
  const fpParts: string[] = [];

  if (failedAutoOrders.length > 0) {
    anomalies.push(
      `🔴 已支付自动发货失败：${failedAutoOrders.length} 单（${failedAutoOrders
        .slice(0, 3)
        .map((o) => `${o.orderNo}: ${o.reason}`)
        .join("；")}）`
    );
    fpParts.push(`fail:${failedAutoOrders.map((o) => o.orderNo).sort().join(",")}`);
  }
  if (manualPendingOrders.length > 0) {
    anomalies.push(
      `🟠 已支付待人工发货：${manualPendingOrders.length} 单（${manualPendingOrders
        .slice(0, 3)
        .map((o) => o.orderNo)
        .join(", ")}）`
    );
    fpParts.push(`manual:${manualPendingOrders.map((o) => o.orderNo).sort().join(",")}`);
  }
  if (usdtProblemSessions.length > 0) {
    anomalies.push(
      `🟠 USDT 异常/欠额/待复核会话：${usdtProblemSessions.length} 笔（${usdtProblemSessions
        .slice(0, 3)
        .map((u) => `${u.businessNo}[${u.status}/${u.amount}U]`)
        .join("；")}）`
    );
    fpParts.push(`usdt:${usdtProblemSessions.map((u) => `${u.businessNo}:${u.status}`).sort().join(",")}`);
  }
  if (!bscStatus.ok) {
    anomalies.push(`🔴 BSC (BEP20) 节点异常：${bscStatus.label}`);
    fpParts.push("rpc:bsc");
  }
  if (!tronStatus.ok) {
    anomalies.push(`🔴 TRON (TRC20) 节点异常：${tronStatus.label}`);
    fpParts.push("rpc:tron");
  }
  if (lowOrBrokenSuppliers.length > 0) {
    anomalies.push(
      `🟡 上游供应商余额偏低或异常：${lowOrBrokenSuppliers
        .map((s) => `${s.name}(${s.display})`)
        .join("、")}`
    );
    fpParts.push(`sup:${lowOrBrokenSuppliers.map((s) => `${s.name}:${s.low ? "low" : "err"}`).sort().join(",")}`);
  }

  const hasAnomaly = anomalies.length > 0;
  const fingerprint = fpParts.join("|") || "healthy";
  const retryCandidates = failedAutoOrders.slice(0, 3).map((o) => ({ orderId: o.orderId, orderNo: o.orderNo }));

  const lines: string[] = [
    hasAnomaly ? "🚨 <b>Jianlian 网站异常体检报告</b>" : "✅ <b>Jianlian 网站体检一切正常</b>",
    "",
  ];

  if (!hasAnomaly) {
    lines.push("• 已支付发货失败订单：<b>0</b> 单");
    lines.push("• USDT 异常/欠额/待复核会话：<b>0</b> 笔");
    lines.push(`• BSC / TRON 节点：${escapeTelegramHtml(bscStatus.label)} / ${escapeTelegramHtml(tronStatus.label)}`);
    lines.push(`• 上游供应商余额：全部正常`);
    lines.push(`• 待处理客户工单：<b>${pendingTickets}</b> 条`);
    lines.push("");
    lines.push("💡 <i>当前无异常，未调用 AI（本次体检 0 API 消耗）。</i>");
  } else {
    for (const item of anomalies) {
      lines.push(`• ${escapeTelegramHtml(item)}`);
    }
    if (pendingTickets > 0) {
      lines.push(`• 待处理客户工单：<b>${pendingTickets}</b> 条`);
    }

    if (withAi) {
      const aiDiagnosis = await diagnoseAnomalyWithAi(anomalies.join("\n"));
      if (aiDiagnosis) {
        lines.push("");
        lines.push("🤖 <b>AI 诊断与处理建议：</b>");
        lines.push(escapeTelegramHtml(aiDiagnosis));
      }
    }

    if (retryCandidates.length > 0) {
      lines.push("");
      lines.push("👇 <i>已严格校验为「已支付」的失败订单，可直接点击下方按钮安全重试自动发货：</i>");
    }
  }

  lines.push("");
  lines.push(`• 检查时间：${nowBeijingStr()} (GMT+8)`);

  return {
    hasAnomaly,
    fingerprint,
    html: lines.join("\n"),
    retryCandidates,
  };
}

export function buildRetryInlineKeyboard(candidates: Array<{ orderId: string; orderNo: string }>) {
  if (candidates.length === 0) return undefined;
  return {
    inline_keyboard: candidates.map((c) => [
      {
        text: `🔄 重试自动发货 (${c.orderNo})`,
        callback_data: buildRetryDeliveryCallbackData(c.orderId),
      },
    ]),
  };
}

/**
 * Looks up a single order by order_no for the admin in Telegram DM.
 * Strictly strips guest synthetic emails and never selects secret fulfillment payloads or internal notes.
 */
export async function queryOrderDetailForTelegram(orderNo: string): Promise<{
  html: string;
  retryOrderId: string | null;
  retryOrderNo: string | null;
}> {
  const cleanOrderNo = orderNo.trim().toUpperCase();
  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return { html: "⚠️ 数据库服务暂不可用。", retryOrderId: null, retryOrderNo: null };
  }

  const { data: order, error } = await service
    .from("orders")
    .select(
      "id,order_no,status,payment_status,total_amount,currency,payment_method,customer_email,created_at,paid_at,order_items(product_name,sku_title,quantity,delivery_type),order_deliveries(delivery_status,delivery_type,failure_reason,delivered_at)"
    )
    .eq("order_no", cleanOrderNo)
    .maybeSingle();

  if (error || !order || typeof order !== "object") {
    return {
      html: `🔎 未找到订单 <code>${escapeTelegramHtml(cleanOrderNo)}</code>，请核对订单号是否正确。`,
      retryOrderId: null,
      retryOrderNo: null,
    };
  }

  const rec = order as Record<string, unknown>;
  const orderId = String(rec.id ?? "");
  const status = String(rec.status ?? "-");
  const paymentStatus = String(rec.payment_status ?? "-");
  const totalAmount = Number(rec.total_amount ?? 0);
  const currency = String(rec.currency ?? "CNY");
  const paymentMethod = String(rec.payment_method ?? "-");
  const safeEmail = sanitizeTelegramCustomerEmail(String(rec.customer_email ?? ""));
  const createdAt = rec.created_at
    ? new Date(String(rec.created_at)).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })
    : "-";

  const items = Array.isArray(rec.order_items) ? (rec.order_items as Array<Record<string, unknown>>) : [];
  const deliveries = Array.isArray(rec.order_deliveries) ? (rec.order_deliveries as Array<Record<string, unknown>>) : [];

  const lines = [
    `🔎 <b>订单详情：<code>${escapeTelegramHtml(cleanOrderNo)}</code></b>`,
    "",
    `• <b>订单状态</b>：<code>${escapeTelegramHtml(status)}</code> ｜ <b>支付状态</b>：<code>${escapeTelegramHtml(paymentStatus)}</code>`,
    `• <b>订单金额</b>：<b>${escapeTelegramHtml(currency === "CNY" ? `¥${totalAmount.toFixed(2)}` : `${totalAmount.toFixed(2)} ${currency}`)}</b>（${escapeTelegramHtml(paymentMethod)}）`,
    `• <b>买家邮箱</b>：${escapeTelegramHtml(safeEmail)}`,
    `• <b>下单时间</b>：${escapeTelegramHtml(createdAt)}`,
  ];

  if (items.length > 0) {
    lines.push("");
    lines.push("<b>购买商品：</b>");
    for (const it of items.slice(0, 4)) {
      const pname = String(it.product_name ?? "-");
      const sku = String(it.sku_title ?? "");
      const qty = Number(it.quantity ?? 1);
      lines.push(`• ${escapeTelegramHtml(sku ? `${pname} / ${sku}` : pname)} × ${qty}`);
    }
  }

  if (deliveries.length > 0) {
    lines.push("");
    lines.push("<b>发货记录：</b>");
    for (const d of deliveries.slice(0, 4)) {
      const dStatus = String(d.delivery_status ?? "-");
      const reason = String(d.failure_reason ?? "").trim();
      lines.push(
        `• 状态：<code>${escapeTelegramHtml(dStatus)}</code>${reason ? `（原因：${escapeTelegramHtml(truncateTelegramText(reason, 90))}）` : ""}`
      );
    }
  } else {
    lines.push("• <b>发货记录</b>：暂无发货记录");
  }

  const canSafeRetry = isOrderEligibleForDeliveryAttention({ status, payment_status: paymentStatus });
  if (canSafeRetry && orderId) {
    lines.push("");
    lines.push("💡 <i>该订单已确认付款但尚未发货完成，可点击下方按钮安全重试自动发货：</i>");
  }

  return {
    html: lines.join("\n"),
    retryOrderId: canSafeRetry && orderId ? orderId : null,
    retryOrderNo: canSafeRetry && orderId ? cleanOrderNo : null,
  };
}

const RETRY_CONFIRM_TTL_MS = 60_000;
const DEFAULT_TELEGRAM_RETRY_MAX_CNY = 500;

const pendingRetryConfirmations = new Map<string, { nonce: string; expiresAt: number }>();
const inFlightRetryOrders = new Set<string>();

function getTelegramRetryMaxCny(): number {
  const raw = Number(process.env.TELEGRAM_RETRY_MAX_CNY ?? DEFAULT_TELEGRAM_RETRY_MAX_CNY);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_TELEGRAM_RETRY_MAX_CNY;
}

function toCnyEquivalent(amount: number, currency: string): number {
  const cur = currency.trim().toUpperCase();
  if (cur === "USDT" || cur === "USD") return Math.round(amount * 7.2 * 100) / 100;
  return Math.round(amount * 100) / 100;
}

type OrderRetryPrecheckResult =
  | {
      allowed: true;
      order: {
        id: string;
        orderNo: string;
        totalAmount: number;
        currency: string;
        paymentMethod: string;
        safeEmail: string;
      };
    }
  | {
      allowed: false;
      alreadyCompleted?: boolean;
      reasonCode: string;
      message: string;
      orderNo?: string;
    };

async function runOrderRetrySafetyPrecheck(orderId: string): Promise<OrderRetryPrecheckResult> {
  // Guard 1: Respect global emergency pause switch
  if (process.env.AUTO_DELIVERY_EMERGENCY_PAUSE === "true") {
    return {
      allowed: false,
      reasonCode: "emergency_paused",
      message: "🛡 安全拦截：当前已开启全局自动发货紧急熔断（AUTO_DELIVERY_EMERGENCY_PAUSE），手机端禁止重试，请登录后台核查。",
    };
  }

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return { allowed: false, reasonCode: "db_unavailable", message: "数据库服务不可用，请稍后重试。" };
  }

  const { data: order, error } = await service
    .from("orders")
    .select("id,order_no,status,payment_status,total_amount,currency,refunded_amount,payment_method,customer_email")
    .eq("id", orderId)
    .maybeSingle();

  if (error || !order) {
    return { allowed: false, reasonCode: "order_not_found", message: "未找到对应订单。" };
  }

  const rec = order as {
    id: string;
    order_no: string;
    status?: string;
    payment_status?: string;
    total_amount?: number | string;
    currency?: string;
    refunded_amount?: number | string;
    payment_method?: string;
    customer_email?: string;
  };
  const orderNo = String(rec.order_no ?? "").trim() || orderId.slice(0, 8);
  const status = String(rec.status ?? "").trim().toLowerCase();
  const paymentStatus = String(rec.payment_status ?? "").trim().toLowerCase();
  const totalAmount = Number(rec.total_amount ?? 0);
  const currency = String(rec.currency ?? "CNY").trim() || "CNY";
  const refundedAmount = Number(rec.refunded_amount ?? 0);

  // Guard 2: Strict payment & lifecycle verification
  if (paymentStatus !== "paid") {
    return {
      allowed: false,
      orderNo,
      reasonCode: "not_paid",
      message: `🛡 安全拦截：订单 ${orderNo} 支付状态为「${paymentStatus || "未支付"}」，严禁未全额支付发货！`,
    };
  }
  if (isClosedOrderStatus(status)) {
    return {
      allowed: false,
      orderNo,
      reasonCode: "order_closed",
      message: `🛡 安全拦截：订单 ${orderNo} 已关闭或退款（状态：${status}），无法发货。`,
    };
  }
  if (status === "completed" || status === "delivered") {
    return {
      allowed: false,
      alreadyCompleted: true,
      orderNo,
      reasonCode: "already_delivered",
      message: `✅ 订单 ${orderNo} 已经完成发货，无需重复操作。`,
    };
  }
  if (Number.isFinite(refundedAmount) && refundedAmount > 0) {
    return {
      allowed: false,
      orderNo,
      reasonCode: "has_refunded_amount",
      message: `🛡 安全拦截：订单 ${orderNo} 已有退款金额（¥${refundedAmount.toFixed(2)}），禁止重试发货！`,
    };
  }

  // Guard 3: High-value order cap on mobile Telegram (must use web admin console for large orders)
  const maxCny = getTelegramRetryMaxCny();
  const cnyEq = toCnyEquivalent(Number.isFinite(totalAmount) ? totalAmount : 0, currency);
  if (cnyEq > maxCny) {
    return {
      allowed: false,
      orderNo,
      reasonCode: "high_value_requires_web_admin",
      message: `🛡 高额订单保护：订单 ${orderNo} 约 ¥${cnyEq.toFixed(2)}，超过手机端快捷重试上限（¥${maxCny}），请登录网页后台仔细核对后再发货。`,
    };
  }

  // Guard 4: Block if any active/approved/succeeded refund request exists
  const [refundRes, supplierPoRes] = await Promise.all([
    service
      .from("refund_requests")
      .select("id", { count: "exact", head: true })
      .eq("order_id", rec.id)
      .in("status", ["requested", "approved", "processing", "succeeded"]),
    service
      .from("supplier_purchase_orders")
      .select("id,status", { count: "exact" })
      .eq("order_id", rec.id)
      .in("status", ["pending", "processing", "uncertain", "submitted"])
      .limit(1),
  ]);

  if ((refundRes.count ?? 0) > 0) {
    return {
      allowed: false,
      orderNo,
      reasonCode: "active_refund_request",
      message: `🛡 安全拦截：订单 ${orderNo} 存在待审核或已通过的退款申请，禁止在退款流程中重试发货！`,
    };
  }

  // Guard 5: Block if an in-flight or uncertain upstream supplier purchase already exists (prevents double upstream charge)
  if ((supplierPoRes.count ?? 0) > 0) {
    return {
      allowed: false,
      orderNo,
      reasonCode: "supplier_order_uncertain_or_inflight",
      message: `🛡 防重复扣款拦截：订单 ${orderNo} 存在进行中或结果不明的上游采购单，请先在网页后台「供应商对账」核实后再操作。`,
    };
  }

  return {
    allowed: true,
    order: {
      id: rec.id,
      orderNo,
      totalAmount: Number.isFinite(totalAmount) ? totalAmount : 0,
      currency,
      paymentMethod: String(rec.payment_method ?? "-"),
      safeEmail: sanitizeTelegramCustomerEmail(String(rec.customer_email ?? "")),
    },
  };
}

/**
 * Step 1 of Two-Step Safe Retry: runs full pre-checks and returns a 60-second confirmation card.
 * Never executes delivery on the first click (prevents accidental mobile taps).
 */
export async function prepareRetryOrderConfirmationForTelegram(orderId: string): Promise<{
  ok: boolean;
  html: string;
  replyMarkup?: Record<string, unknown>;
}> {
  if (inFlightRetryOrders.has(orderId)) {
    return { ok: false, html: "⏳ 该订单正在执行发货中，请勿重复点击。" };
  }

  const check = await runOrderRetrySafetyPrecheck(orderId);
  if (!check.allowed) {
    return { ok: false, html: escapeTelegramHtml(check.message) };
  }

  const nonce = randomBytes(6).toString("hex");
  pendingRetryConfirmations.set(orderId, {
    nonce,
    expiresAt: Date.now() + RETRY_CONFIRM_TTL_MS,
  });

  const o = check.order;
  const amountDisplay = o.currency === "CNY" ? `¥${o.totalAmount.toFixed(2)}` : `${o.totalAmount.toFixed(2)} ${o.currency}`;
  const html = [
    "⚠️ <b>二次确认：重试自动发货</b>",
    "",
    `• <b>订单号</b>：<code>${escapeTelegramHtml(o.orderNo)}</code>`,
    `• <b>已核验实付金额</b>：<b>${escapeTelegramHtml(amountDisplay)}</b>（${escapeTelegramHtml(o.paymentMethod)}）`,
    `• <b>买家邮箱</b>：${escapeTelegramHtml(o.safeEmail)}`,
    "• <b>安全预检</b>：已支付 ✅ ｜ 无退款申请 ✅ ｜ 无重复上游采购 ✅",
    "",
    "请在 <b>60 秒内</b> 点击下方「✅ 确认重试发货」执行，或点取消：",
  ].join("\n");

  return {
    ok: true,
    html,
    replyMarkup: {
      inline_keyboard: [
        [
          {
            text: `✅ 确认重试发货 (${o.orderNo})`,
            callback_data: buildRetryConfirmCallbackData(o.id, nonce),
          },
          {
            text: "❌ 取消",
            callback_data: buildRetryCancelCallbackData(o.id),
          },
        ],
      ],
    },
  };
}

export function cancelPendingRetryConfirmation(orderId: string) {
  pendingRetryConfirmations.delete(orderId);
}

/**
 * Step 2 of Two-Step Safe Retry: validates the single-use 60s confirmation nonce,
 * acquires an in-flight concurrency lock, re-runs all 5 server-side safety guards,
 * calls `deliverDigitalOrder`, cleans payment_sessions.last_error, invalidates dashboard cache,
 * and writes a permanent high-risk record to `admin_audit_logs`.
 */
export async function safeRetryOrderDeliveryFromTelegram(
  orderId: string,
  options: { nonce: string; adminTelegramId?: string }
): Promise<{
  ok: boolean;
  message: string;
}> {
  const pending = pendingRetryConfirmations.get(orderId);
  if (!pending || pending.nonce !== options.nonce || Date.now() > pending.expiresAt) {
    pendingRetryConfirmations.delete(orderId);
    return {
      ok: false,
      message: "⏱ 确认已过期或已被使用，请重新查询订单再发起重试。",
    };
  }
  // Consume single-use nonce immediately
  pendingRetryConfirmations.delete(orderId);

  if (inFlightRetryOrders.has(orderId)) {
    return { ok: false, message: "⏳ 该订单正在执行发货中，请勿重复操作。" };
  }
  inFlightRetryOrders.add(orderId);

  try {
    const check = await runOrderRetrySafetyPrecheck(orderId);
    if (!check.allowed) {
      await writeAdminAuditLog({
        action: "retry_digital_delivery",
        module: "delivery",
        targetType: "order",
        targetId: orderId,
        targetLabel: check.orderNo ?? null,
        result: check.alreadyCompleted ? "success" : "denied",
        errorCode: check.reasonCode,
        errorMessage: check.message,
        metadata: { channel: "telegram_dm", adminTelegramId: options.adminTelegramId ?? null },
      });
      return { ok: Boolean(check.alreadyCompleted), message: check.message };
    }

    const service = getSupabaseServiceRoleClient();
    if (!service) {
      return { ok: false, message: "数据库服务不可用，请稍后重试。" };
    }

    try {
      const result = await deliverDigitalOrder(service, check.order.id, "admin_telegram_retry");
      if (result.ok) {
        await service
          .from("payment_sessions")
          .update({ last_error: null })
          .eq("business_type", "order")
          .eq("business_id", check.order.id)
          .eq("status", "paid");
        invalidateDashboardSummaryCache();
        await writeAdminAuditLog({
          action: "retry_digital_delivery",
          module: "delivery",
          targetType: "order",
          targetId: check.order.id,
          targetLabel: check.order.orderNo,
          result: "success",
          afterSummary: { delivered_count: result.delivered_count ?? 1 },
          metadata: { channel: "telegram_dm", adminTelegramId: options.adminTelegramId ?? null },
        });
        return {
          ok: true,
          message: `✅ 订单 ${check.order.orderNo} 自动发货重试成功（已交付 ${result.delivered_count ?? 1} 项），并已写入后台审计日志！`,
        };
      }
      const failMsg = `⚠️ 订单 ${check.order.orderNo} 重试发货未成功：${result.message || "请检查库存或登录后台处理"}`;
      await writeAdminAuditLog({
        action: "retry_digital_delivery",
        module: "delivery",
        targetType: "order",
        targetId: check.order.id,
        targetLabel: check.order.orderNo,
        result: "failed",
        errorMessage: failMsg,
        metadata: { channel: "telegram_dm", adminTelegramId: options.adminTelegramId ?? null },
      });
      return { ok: false, message: failMsg };
    } catch (err) {
      const errText = getDeliveryErrorMessage(err);
      await writeAdminAuditLog({
        action: "retry_digital_delivery",
        module: "delivery",
        targetType: "order",
        targetId: check.order.id,
        targetLabel: check.order.orderNo,
        result: "failed",
        errorMessage: errText,
        metadata: { channel: "telegram_dm", adminTelegramId: options.adminTelegramId ?? null },
      });
      return {
        ok: false,
        message: `⚠️ 订单 ${check.order.orderNo} 重试发货失败：${errText}`,
      };
    }
  } finally {
    inFlightRetryOrders.delete(orderId);
  }
}

const MOBILE_TOGGLE_ITEMS = [
  { key: "telegram_notifications_enabled", label: "通知推送总开关" },
  { key: "telegram_ai_private_enabled", label: "私聊 AI 助理" },
  { key: "telegram_ai_group_enabled", label: "交流群 AI 客服" },
  { key: "telegram_group_captcha_enabled", label: "入群算术验证" },
  { key: "telegram_group_anti_spam_enabled", label: "防外链/垃圾广告" },
  { key: "telegram_daily_report_enabled", label: "每日经营日报" },
  { key: "telegram_anomaly_monitor_enabled", label: "网站异常自动巡检" },
] as const;

export type MobileToggleSettingKey = (typeof MOBILE_TOGGLE_ITEMS)[number]["key"];

const ALLOWED_TOGGLE_KEY_SET = new Set<string>(MOBILE_TOGGLE_ITEMS.map((i) => i.key));

export async function buildTelegramControlPanelPayload(bypassCache = false) {
  const settings = await loadTelegramAiAndModSettings(bypassCache);
  const aiCfg = resolveToggleAiSummary(settings.rawDbSettings);

  const currentMap: Record<MobileToggleSettingKey, boolean> = {
    telegram_notifications_enabled: settings.notificationsEnabled,
    telegram_ai_private_enabled: aiCfg.privateFlag,
    telegram_ai_group_enabled: aiCfg.groupFlag,
    telegram_group_captcha_enabled: settings.groupCaptchaEnabled,
    telegram_group_anti_spam_enabled: settings.groupAntiSpamEnabled,
    telegram_daily_report_enabled: settings.dailyReportEnabled,
    telegram_anomaly_monitor_enabled: settings.anomalyMonitorEnabled,
  };

  const inline_keyboard = MOBILE_TOGGLE_ITEMS.map((item) => {
    const isOn = currentMap[item.key];
    return [
      {
        text: `${isOn ? "✅" : "⭕"} ${item.label}：${isOn ? "已开启" : "已关闭"}`,
        callback_data: buildControlToggleCallbackData(item.key),
      },
    ];
  });

  const html = [
    "⚙️ <b>Jianlian Bot 自助控制面板</b>",
    "",
    "点击下方任意按钮，即可实时切换对应功能的开/关（无需重启，立即生效）：",
    `• <b>AI 模型</b>：<code>${escapeTelegramHtml(aiCfg.model)}</code> ｜ 冷却 ${aiCfg.cooldown} 分钟`,
    `• <b>每日日报时间</b>：每天 <b>${escapeTelegramHtml(settings.dailyReportTime)}</b> (北京时间，0 消耗)`,
    "• <b>进阶设置</b>（修改日报时间、知识库、0 消耗关键词回复、违禁词）：前往官网后台 → 系统设置 → TG 机器人通知",
  ].join("\n");

  return {
    html,
    replyMarkup: { inline_keyboard },
  };
}

function resolveToggleAiSummary(raw: Record<string, unknown>) {
  const privateFlag = typeof raw.telegram_ai_private_enabled === "boolean" ? raw.telegram_ai_private_enabled : true;
  const groupFlag = typeof raw.telegram_ai_group_enabled === "boolean" ? raw.telegram_ai_group_enabled : true;
  const model =
    (typeof raw.telegram_ai_model === "string" && raw.telegram_ai_model.trim()) ||
    String(process.env.TELEGRAM_AI_MODEL ?? "gpt-5.6-sol").trim() ||
    "gpt-5.6-sol";
  const cooldown =
    typeof raw.telegram_ai_group_cooldown_minutes === "number" && Number.isFinite(raw.telegram_ai_group_cooldown_minutes)
      ? raw.telegram_ai_group_cooldown_minutes
      : Number(process.env.TELEGRAM_AI_GROUP_COOLDOWN_MINUTES ?? 10) || 10;
  return { privateFlag, groupFlag, model, cooldown };
}

export async function toggleTelegramBooleanSetting(settingKey: string): Promise<{
  ok: boolean;
  label: string;
  nextValue?: boolean;
  error?: string;
}> {
  if (!ALLOWED_TOGGLE_KEY_SET.has(settingKey)) {
    return { ok: false, label: settingKey, error: "不支持切换该设置项" };
  }
  const key = settingKey as MobileToggleSettingKey;
  const meta = MOBILE_TOGGLE_ITEMS.find((i) => i.key === key)!;
  const definition = SITE_SETTING_DEFINITIONS[key];

  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return { ok: false, label: meta.label, error: "数据库暂不可用" };
  }

  const currentSettings = await loadTelegramAiAndModSettings(true);
  let currentVal = Boolean(definition.defaultValue);
  if (key === "telegram_notifications_enabled") currentVal = currentSettings.notificationsEnabled;
  else if (key === "telegram_ai_private_enabled") {
    currentVal = typeof currentSettings.rawDbSettings[key] === "boolean" ? Boolean(currentSettings.rawDbSettings[key]) : true;
  } else if (key === "telegram_ai_group_enabled") {
    currentVal = typeof currentSettings.rawDbSettings[key] === "boolean" ? Boolean(currentSettings.rawDbSettings[key]) : true;
  } else if (key === "telegram_group_captcha_enabled") currentVal = currentSettings.groupCaptchaEnabled;
  else if (key === "telegram_group_anti_spam_enabled") currentVal = currentSettings.groupAntiSpamEnabled;
  else if (key === "telegram_daily_report_enabled") currentVal = currentSettings.dailyReportEnabled;
  else if (key === "telegram_anomaly_monitor_enabled") currentVal = currentSettings.anomalyMonitorEnabled;

  const nextVal = !currentVal;

  const { error } = await service.from("site_settings").upsert(
    {
      setting_key: key,
      setting_value: serializeSettingValue(nextVal),
      setting_type: definition.type,
      setting_group: definition.group,
      is_public: definition.isPublic,
      description: definition.description,
      updated_by: null,
    },
    { onConflict: "setting_key" }
  );

  if (error) {
    return { ok: false, label: meta.label, error: "保存开关失败" };
  }

  invalidateTelegramNotificationConfigCache();
  invalidateTelegramAiKnowledgeCache();

  return { ok: true, label: meta.label, nextValue: nextVal };
}
