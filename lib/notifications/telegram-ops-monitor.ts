import "server-only";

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
import { buildControlToggleCallbackData } from "@/lib/notifications/telegram-group-mod-core.mjs";
import {
  isAutoDeliveryFailed,
  isManualPendingDelivery,
  isOrderEligibleForDeliveryAttention,
} from "@/lib/orders/delivery-attention";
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
 * If triggered at 00:00..00:15, automatically summarizes yesterday's full day so the numbers aren't empty.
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
    `<b>💰 ${suppliers.length} 家上游供应商余额</b>`,
  ];

  for (const row of suppliers) {
    const icon = !row.ok ? "⚪" : row.low ? "🔴" : "🟢";
    lines.push(`${icon} ${escapeTelegramHtml(row.name)}：${escapeTelegramHtml(row.display)}`);
  }

  lines.push("");
  lines.push("<b>⚡ AI 今日消耗</b>");
  lines.push(`• 今日调用：<b>${aiStats.todayCalls}</b> / ${aiStats.dailyMaxCalls} 次（本日报本身 0 消耗）`);
  lines.push("");
  lines.push(`• 生成时间：${nowBeijingStr()} (GMT+8)`);

  return lines.join("\n");
}

export type AnomalyCheckResult = {
  hasAnomaly: boolean;
  fingerprint: string;
  html: string;
};

/**
 * Strictly READ-ONLY storefront & fulfillment anomaly patrol:
 * 1) Paid orders with auto-delivery failures or pending manual delivery
 * 2) USDT chain_payment_sessions in manual_review / payment_failed / underpaid
 * 3) Pending customer tickets
 * 4) Supplier low balances or unreachable APIs
 * 5) BSC / TRON RPC reachability
 *
 * Only invokes AI for plain-Chinese diagnosis when real anomalies exist (0 AI cost when healthy).
 * NEVER executes order delivery, balance changes, or refunds from Telegram.
 */
export async function runSiteAnomalyCheckForTelegram(options?: {
  withAiDiagnosis?: boolean;
}): Promise<AnomalyCheckResult> {
  const withAi = options?.withAiDiagnosis !== false;
  const service = getSupabaseServiceRoleClient();

  const [suppliers, bscStatus, tronStatus, ticketRes] = await Promise.all([
    collectSupplierBalancesData(),
    checkBscRpcStatus(),
    checkTronRpcStatus(),
    listAdminServerTickets().catch(() => null),
  ]);

  const failedAutoOrders: Array<{ orderNo: string; reason: string }> = [];
  const manualPendingOrders: Array<{ orderNo: string }> = [];
  const usdtProblemSessions: Array<{ status: string; amount: string; method: string; businessNo: string }> = [];
  const supplierProblemRequests: Array<{ supplier: string; status: string; orderNo: string; errorCode: string }> = [];
  const deadEmailJobs: Array<{ templateCode: string; businessNo: string; errorCode: string }> = [];

  if (service) {
    try {
      const sinceIso = new Date(Date.now() - 72 * 3600_000).toISOString();
      const [deliveriesRes, usdtRes, supplierReqRes, emailJobsRes] = await Promise.all([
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
        service
          .from("supplier_fulfillment_requests")
          .select("supplier,status,last_error_code,order_id,orders(order_no,status,payment_status,refund_status)")
          .in("status", ["FAILED", "UNCERTAIN"])
          .gte("updated_at", sinceIso)
          .order("updated_at", { ascending: false })
          .limit(20),
        service
          .from("email_delivery_jobs")
          .select("id,template_code,business_no,last_error_code")
          .eq("status", "failed")
          .gte("updated_at", sinceIso)
          .order("updated_at", { ascending: false })
          .limit(20),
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
              orderNo,
              reason: truncateTelegramText(String(row.failure_reason ?? "自动发货失败"), 60),
            });
          }
        } else if (isManualPendingDelivery(row as Parameters<typeof isManualPendingDelivery>[0])) {
          if (orderId && !seenManualOrderIds.has(orderId)) {
            seenManualOrderIds.add(orderId);
            manualPendingOrders.push({ orderNo });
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

      if (supplierReqRes.error) {
        supplierProblemRequests.push({
          supplier: "monitor",
          status: "QUERY_ERROR",
          orderNo: "-",
          errorCode: truncateTelegramText(String(supplierReqRes.error.message ?? "采购异常表查询失败"), 40),
        });
      } else {
        for (const req of (supplierReqRes.data ?? []) as Array<Record<string, unknown>>) {
          const parentRaw = Array.isArray(req.orders) ? req.orders[0] : req.orders;
          const parent = (parentRaw && typeof parentRaw === "object" ? parentRaw : null) as Record<string, unknown> | null;
          const parentPay = String(parent?.payment_status ?? "").toLowerCase();
          const parentStatus = String(parent?.status ?? "").toLowerCase();
          const parentRefund = String(parent?.refund_status ?? "none").toLowerCase();
          if (
            parentPay !== "paid" ||
            ["cancelled", "expired", "refunded", "failed"].includes(parentStatus) ||
            (parentRefund && parentRefund !== "none")
          ) {
            continue;
          }
          supplierProblemRequests.push({
            supplier: String(req.supplier ?? "unknown"),
            status: String(req.status ?? ""),
            orderNo: String(parent?.order_no ?? req.order_id ?? "-").slice(0, 24),
            errorCode: truncateTelegramText(String(req.last_error_code ?? "异常"), 40),
          });
        }
      }

      if (emailJobsRes.error) {
        deadEmailJobs.push({
          templateCode: "monitor",
          businessNo: "-",
          errorCode: truncateTelegramText(String(emailJobsRes.error.message ?? "邮件任务表查询失败"), 40),
        });
      } else {
        for (const job of (emailJobsRes.data ?? []) as Array<Record<string, unknown>>) {
          deadEmailJobs.push({
            templateCode: String(job.template_code ?? "unknown"),
            businessNo: String(job.business_no ?? "-").slice(0, 24),
            errorCode: truncateTelegramText(String(job.last_error_code ?? "发送失败"), 40),
          });
        }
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
  if (supplierProblemRequests.length > 0) {
    anomalies.push(
      `🔴 上游自动采购异常/待核实（近72h）：${supplierProblemRequests.length} 单（${supplierProblemRequests
        .slice(0, 3)
        .map((r) => `${r.supplier}/${r.orderNo}[${r.status}:${r.errorCode}]`)
        .join("；")}）`
    );
    fpParts.push(`supreq:${supplierProblemRequests.map((r) => `${r.supplier}:${r.orderNo}:${r.status}`).sort().join(",")}`);
  }
  if (deadEmailJobs.length > 0) {
    anomalies.push(
      `🟡 邮件发送失败死信（近72h）：${deadEmailJobs.length} 条（${deadEmailJobs
        .slice(0, 3)
        .map((j) => `${j.templateCode}/${j.businessNo}[${j.errorCode}]`)
        .join("；")}）`
    );
    fpParts.push(`emailfail:${deadEmailJobs.map((j) => `${j.templateCode}:${j.businessNo}`).sort().join(",")}`);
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

  const lines: string[] = [
    hasAnomaly ? "🚨 <b>Jianlian 网站异常体检报告</b>" : "✅ <b>Jianlian 网站体检一切正常</b>",
    "",
  ];

  if (!hasAnomaly) {
    lines.push("• 已支付发货失败订单：<b>0</b> 单");
    lines.push("• 上游采购异常：<b>0</b> 单 / 邮件失败死信：<b>0</b> 条");
    lines.push("• USDT 异常/欠额/待复核会话：<b>0</b> 笔");
    lines.push(`• BSC / TRON 节点：${escapeTelegramHtml(bscStatus.label)} / ${escapeTelegramHtml(tronStatus.label)}`);
    lines.push("• 上游供应商余额：全部正常");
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
        lines.push("🤖 <b>AI 诊断建议：</b>");
        lines.push(escapeTelegramHtml(aiDiagnosis));
      }
    }

    lines.push("");
    lines.push("🛡 <i>为保障资金安全，TG 机器人仅做只读监控提醒；请登录官网后台处理异常订单：https://www.jianlian.shop/admin/orders</i>");
  }

  lines.push("");
  lines.push(`• 检查时间：${nowBeijingStr()} (GMT+8)`);

  return {
    hasAnomaly,
    fingerprint,
    html: lines.join("\n"),
  };
}

/**
 * Strictly READ-ONLY order lookup by order_no for the admin in Telegram DM.
 * Strips guest synthetic emails and never selects secret fulfillment payloads or internal notes.
 */
export async function queryOrderDetailForTelegram(orderNo: string): Promise<{ html: string }> {
  const cleanOrderNo = orderNo.trim().toUpperCase();
  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return { html: "⚠️ 数据库服务暂不可用。" };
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
    };
  }

  const rec = order as Record<string, unknown>;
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
    `🔎 <b>订单详情（只读）：<code>${escapeTelegramHtml(cleanOrderNo)}</code></b>`,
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

  if (isOrderEligibleForDeliveryAttention({ status, payment_status: paymentStatus })) {
    lines.push("");
    lines.push("🛡 <i>该订单已付款但尚未发货完成，请登录网页后台安全核对后处理：https://www.jianlian.shop/admin/orders</i>");
  }

  return { html: lines.join("\n") };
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
    `• <b>交流群冷却</b>：${aiCfg.cooldown} 分钟`,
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
  const cooldown =
    typeof raw.telegram_ai_group_cooldown_minutes === "number" && Number.isFinite(raw.telegram_ai_group_cooldown_minutes)
      ? raw.telegram_ai_group_cooldown_minutes
      : Number(process.env.TELEGRAM_AI_GROUP_COOLDOWN_MINUTES ?? 10) || 10;
  return { privateFlag, groupFlag, cooldown };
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
