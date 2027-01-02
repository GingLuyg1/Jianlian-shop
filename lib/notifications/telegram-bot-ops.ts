import "server-only";

import { createBitrefillMcpReadonlyClient } from "@/lib/providers/bitrefill/mcp-readonly-client.mjs";
import { createDidipifaClient } from "@/lib/providers/didipifa/client";
import { createEsimaccessClient, isEsimaccessConfigured } from "@/lib/providers/esimaccess/client";
import { parseEsimaccessLowBalanceThresholdUsd } from "@/lib/providers/esimaccess/protocol.mjs";
import { fetchFivemailBalance, isFivemailConfigured } from "@/lib/providers/fivemail/client";
import { fetchFivesimProfile, isFivesimConfigured } from "@/lib/providers/fivesim/client";
import { createTigeraccClient, isTigeraccConfigured } from "@/lib/providers/tigeracc/client";
import { createXingxuanClient } from "@/lib/providers/xingxuan/client";
import { createXiamuidClient, isXiamuidConfigured } from "@/lib/providers/xiamuid/client";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { listAdminServerTickets } from "@/lib/tickets/server";
import {
  escapeTelegramHtml,
  sanitizeTelegramCustomerEmail,
  truncateTelegramText,
} from "@/lib/notifications/telegram-core.mjs";
import {
  getResolvedTelegramAiConfig,
  getTelegramAiDailyUsageStats,
} from "@/lib/notifications/telegram-ai";
import {
  buildTelegramAiLogsCsv,
  readRecentTelegramAiLogs,
  sendTelegramDocumentBuffer,
} from "@/lib/notifications/telegram-ai-log";
import {
  DEFAULT_SUPPLIER_MAX_ATTEMPTS,
  DEFAULT_SUPPLIER_RETRY_DELAY_MS,
  DEFAULT_SUPPLIER_TIMEOUT_MS,
  runSupplierBalanceCheck,
} from "@/lib/notifications/supplier-balance-retry.mjs";
import {
  getEffectiveOrderNetAmount,
  isEffectivePaidOrder,
  summarizeSucceededRefundsByOrder,
} from "@/lib/reports/order-revenue-metrics.mjs";

const SUPPLIER_TIMEOUT_MS = DEFAULT_SUPPLIER_TIMEOUT_MS;
const SUPPLIER_MAX_ATTEMPTS = DEFAULT_SUPPLIER_MAX_ATTEMPTS;
const SUPPLIER_RETRY_DELAY_MS = DEFAULT_SUPPLIER_RETRY_DELAY_MS;
const RPC_TIMEOUT_MS = 6000;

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

export function buildTelegramMenuHtml() {
  return [
    "🤖 <b>Jianlian 运营管家已就绪</b>",
    "",
    "直接点底部 8 个快捷按钮，或发中文关键词即可：",
    "• <b>📋 待处理工单</b>（发「工单」）| <b>💰 上游余额</b>（发「余额」）",
    "• <b>⛓️ USDT 检查</b>（发「USDT」）| <b>🩺 异常体检</b>（发「体检」「巡检」）",
    "• <b>📊 今日概况</b>（发「今日」）| <b>⚡ AI 额度</b>（发「查额度」）",
    "• <b>⚙️ 功能开关</b>（手机一键开关 AI/群管/日报/巡检）| <b>📥 导出记录</b>",
    "• <b>🖥️ 服务器监控</b>（发「服务器」「VPS」实时查看阿里云服务器与商城探活面板）",
    "",
    "🔎 <b>秒查订单（纯只读）：</b>",
    "直接发订单号（如 <code>JL202612050001</code>）或「查单 订单号」，即可秒查支付与发货状态；如需发货/退款请登录网页后台安全操作。",
    "",
    "💬 <b>回复客户工单：</b>长按工单推送消息 → 点「回复」直接打字即可直达网站；回复 <b>结单</b> 标记完成。",
    "🤖 <b>AI 助理：</b>直接打字提问/写公告/翻译即可（发「清空记忆」开启新对话）。",
  ].join("\n");
}

export async function queryPendingTicketsForTelegram(): Promise<string> {
  try {
    const { tickets, counts } = await listAdminServerTickets();
    const pending = tickets.filter((t) => t.status === "processing");
    const lines = [
      `📋 <b>待处理工单（共 ${counts.processing} 条 / 当前共保留 ${counts.total} 条）</b>`,
    ];

    if (pending.length === 0) {
      lines.push("✅ 当前没有待处理工单。");
    } else {
      for (const t of pending.slice(0, 8)) {
        const lastUserMsg = [...t.messages].reverse().find((m) => m.sender === "user");
        const snippet = truncateTelegramText(lastUserMsg?.content || t.description, 90);
        const priorityIcon = t.priority === "emergency" ? "🔴" : t.priority === "urgent" ? "🟠" : "🟢";
        lines.push("");
        lines.push(`${priorityIcon} <code>${escapeTelegramHtml(t.id)}</code> | ${escapeTelegramHtml(truncateTelegramText(t.title, 48))}`);
        lines.push(`• 客户：${escapeTelegramHtml(sanitizeTelegramCustomerEmail(t.email))}${t.orderNo ? ` | 订单：<code>${escapeTelegramHtml(t.orderNo)}</code>` : ""}`);
        if (snippet) {
          lines.push(`• 留言：${escapeTelegramHtml(snippet)}`);
        }
      }
      if (pending.length > 8) {
        lines.push("");
        lines.push(`… 另有 ${pending.length - 8} 条待处理工单，可登录后台查看全部。`);
      }
      lines.push("");
      lines.push("💬 <i>发 <code>回复 GD-xxx 你的内容</code> 或直接回复工单推送消息即可答复客户。</i>");
    }

    lines.push(`• 查询时间：${nowBeijingStr()} (GMT+8)`);
    return lines.join("\n");
  } catch (error) {
    return `⚠️ 读取工单列表失败：${escapeTelegramHtml(error instanceof Error ? error.message : "服务暂不可用")}`;
  }
}

export type SupplierBalanceRow = {
  name: string;
  ok: boolean;
  display: string;
  low?: boolean;
};

async function fetchOneSupplierBalance(
  name: string,
  fn: () => Promise<{ amount: number | string | null; currency: string; lowThreshold?: number }>
): Promise<SupplierBalanceRow> {
  return runSupplierBalanceCheck({
    name,
    fn,
    timeoutMs: SUPPLIER_TIMEOUT_MS,
    maxAttempts: SUPPLIER_MAX_ATTEMPTS,
    retryDelayMs: SUPPLIER_RETRY_DELAY_MS,
  });
}

export async function collectSupplierBalancesData(): Promise<SupplierBalanceRow[]> {
  const didipifaThreshold = Number(process.env.DIDIPIFA_LOW_BALANCE_THRESHOLD_CNY) || 20;
  const fivesimThresholdUsd = Number(process.env.FIVESIM_LOW_BALANCE_THRESHOLD_USD) || 2;
  const fivemailThresholdUsd = Number(process.env.FIVEMAIL_LOW_BALANCE_THRESHOLD_USD) || 2;

  return Promise.all([
    fetchOneSupplierBalance("滴滴批发网", async () => {
      const bal = await createDidipifaClient().getBalance();
      return { amount: bal?.balance ?? null, currency: bal?.currency || "CNY", lowThreshold: didipifaThreshold };
    }),
    fetchOneSupplierBalance("星选AI", async () => {
      const bal = await createXingxuanClient().getBalance();
      return { amount: bal?.balance ?? null, currency: bal?.currency || "CNY", lowThreshold: 10 };
    }),
    fetchOneSupplierBalance("下木供应链", async () => {
      if (!isXiamuidConfigured()) {
        throw new Error("NOT_CONFIGURED");
      }
      const xiamuidThreshold = Number(process.env.XIAMUID_LOW_BALANCE_THRESHOLD_CNY) || 20;
      const bal = await createXiamuidClient().getBalance();
      return { amount: bal?.balance ?? null, currency: bal?.currency || "CNY", lowThreshold: xiamuidThreshold };
    }),
    fetchOneSupplierBalance("Bitrefill", async () => {
      const apiKey = process.env.BITREFILL_API_KEY;
      if ((process.env.BITREFILL_AUTH_MODE && process.env.BITREFILL_AUTH_MODE !== "personal") || !apiKey) {
        throw new Error("NOT_CONFIGURED");
      }
      const client = createBitrefillMcpReadonlyClient({
        credentials: { authMode: "personal", apiKey },
        fetchImpl: fetch,
      });
      const result = await client.readBalances();
      const wallet =
        result.balances.find((entry: { paymentMethod: string; currency: string }) => entry.paymentMethod === "balance" && entry.currency === "USD") ??
        result.balances.find((entry: { paymentMethod: string }) => entry.paymentMethod === "balance");
      return { amount: wallet?.availableAmount ?? null, currency: wallet?.currency || "USD", lowThreshold: 20 };
    }),
    fetchOneSupplierBalance("5SIM 全球接码", async () => {
      if (!isFivesimConfigured()) {
        throw new Error("NOT_CONFIGURED");
      }
      const profile = await fetchFivesimProfile();
      return { amount: profile.balance, currency: "USD", lowThreshold: fivesimThresholdUsd };
    }),
    fetchOneSupplierBalance("5mail API 接码", async () => {
      if (!isFivemailConfigured()) {
        throw new Error("NOT_CONFIGURED");
      }
      const res = await fetchFivemailBalance();
      return { amount: res.balance ?? null, currency: "USD", lowThreshold: fivemailThresholdUsd };
    }),
    fetchOneSupplierBalance("老虎网", async () => {
      if (!isTigeraccConfigured()) {
        throw new Error("NOT_CONFIGURED");
      }
      const tigerThreshold = Number(process.env.TIGERACC_LOW_BALANCE_THRESHOLD_CNY) || 50;
      const bal = await createTigeraccClient().getBalance();
      return { amount: bal?.balance ?? null, currency: bal?.currency || "CNY", lowThreshold: tigerThreshold };
    }),
    fetchOneSupplierBalance("eSIM Access（红茶）", async () => {
      if (!isEsimaccessConfigured()) {
        throw new Error("NOT_CONFIGURED");
      }
      const esimThresholdUsd = parseEsimaccessLowBalanceThresholdUsd();
      const bal = await createEsimaccessClient().getBalance();
      return { amount: bal?.balance ?? null, currency: bal?.currency || "USD", lowThreshold: esimThresholdUsd };
    }),
  ]);
}

export async function queryAllSupplierBalancesForTelegram(): Promise<string> {
  const rows = await collectSupplierBalancesData();

  const lines = ["💰 <b>上游供应商实时余额</b>", ""];
  for (const row of rows) {
    const icon = !row.ok ? "⚪" : row.low ? "🔴" : "🟢";
    lines.push(`${icon} <b>${escapeTelegramHtml(row.name)}</b>：${escapeTelegramHtml(row.display)}`);
  }
  lines.push("");
  lines.push(`• 查询时间：${nowBeijingStr()} (GMT+8)`);
  return lines.join("\n");
}

export async function checkBscRpcStatus(): Promise<{ ok: boolean; label: string }> {
  const rpcUrl = (process.env.RECHARGE_BEP20_RPC_URL || process.env.BSC_RPC_URL || "").trim();
  if (!rpcUrl) return { ok: true, label: "未配置 BSC_RPC_URL" };
  try {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, label: `HTTP ${res.status} ⚠️` };
    const data = (await res.json().catch(() => null)) as { result?: string } | null;
    if (!data?.result) return { ok: false, label: "返回异常 ⚠️" };
    const height = BigInt(data.result).toString();
    return { ok: true, label: `正常（区块 #${height}）✅` };
  } catch {
    return { ok: false, label: "连接超时/异常 ⚠️" };
  }
}

export async function checkTronRpcStatus(): Promise<{ ok: boolean; label: string }> {
  const rpcUrl = (process.env.TRON_RPC_URL || "").trim().replace(/\/+$/, "");
  if (!rpcUrl) return { ok: true, label: "未配置 TRON_RPC_URL" };
  try {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (process.env.TRON_GRID_API_KEY?.trim()) {
      headers["TRON-PRO-API-KEY"] = process.env.TRON_GRID_API_KEY.trim();
    }
    const res = await fetch(`${rpcUrl}/wallet/getnowblock`, {
      method: "POST",
      headers,
      body: "{}",
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, label: `HTTP ${res.status} ⚠️` };
    const data = (await res.json().catch(() => null)) as { block_header?: { raw_data?: { number?: number } } } | null;
    const num = data?.block_header?.raw_data?.number;
    return { ok: true, label: num ? `正常（区块 #${num}）✅` : "连通正常 ✅" };
  } catch {
    return { ok: false, label: "连接超时/异常 ⚠️" };
  }
}

export async function queryUsdtStatusForTelegram(): Promise<string> {
  const service = getSupabaseServiceRoleClient();
  const [bscStatus, tronStatus] = await Promise.all([checkBscRpcStatus(), checkTronRpcStatus()]);

  const lines = [
    "⛓️ <b>USDT 链上收款与扫描状态检查</b>",
    "",
    `• <b>BSC (BEP20) 节点</b>：${escapeTelegramHtml(bscStatus.label)}`,
    `• <b>TRON (TRC20) 节点</b>：${escapeTelegramHtml(tronStatus.label)}`,
    `• <b>扫描模式</b>：<code>${escapeTelegramHtml(process.env.RECHARGE_BEP20_SCANNER_MODE || "order_driven")}</code>`,
  ];

  if (service) {
    try {
      const [
        activeSessions,
        reviewSessions,
        underpaidSessions,
        pendingRecharges,
        recentPaid,
      ] = await Promise.all([
        service
          .from("chain_payment_sessions")
          .select("id", { count: "exact", head: true })
          .in("status", ["waiting_payment", "submitted", "confirming", "verified", "completing"]),
        service
          .from("chain_payment_sessions")
          .select("id", { count: "exact", head: true })
          .in("status", ["manual_review", "payment_failed"]),
        service
          .from("chain_payment_sessions")
          .select("id", { count: "exact", head: true })
          .eq("status", "underpaid"),
        service
          .from("account_recharges")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending")
          .in("payment_method", ["usdt_bep20", "usdt_trc20"]),
        service
          .from("chain_payment_sessions")
          .select("payment_method,expected_amount,updated_at")
          .eq("status", "paid")
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      lines.push("");
      lines.push("<b>链上会话统计：</b>");
      lines.push(`• 待付款 / 确认中订单：<b>${activeSessions.count ?? 0}</b>`);
      lines.push(`• 待入账 USDT 充值单：<b>${pendingRecharges.count ?? 0}</b>`);
      lines.push(`• 需人工复核 / 结算失败：<b>${reviewSessions.count ?? 0}</b>${(reviewSessions.count ?? 0) > 0 ? " ⚠️" : ""}`);
      lines.push(`• 欠额待处理会话：<b>${underpaidSessions.count ?? 0}</b>${(underpaidSessions.count ?? 0) > 0 ? " ⚠️" : ""}`);

      const latest = recentPaid.data as { payment_method?: string; expected_amount?: number | string; updated_at?: string } | null;
      if (latest?.updated_at) {
        const t = new Date(latest.updated_at).toLocaleString("zh-CN", {
          timeZone: "Asia/Shanghai",
          hour12: false,
        });
        lines.push(`• 最近一笔链上到账：${escapeTelegramHtml(latest.expected_amount ?? "-")} USDT (${escapeTelegramHtml(t)})`);
      }
    } catch {
      lines.push("• 数据库会话统计读取暂不可用");
    }
  }

  lines.push("");
  lines.push(`• 检查时间：${nowBeijingStr()} (GMT+8)`);
  return lines.join("\n");
}

export async function collectTodayBusinessMetrics(targetDateBeijing?: string) {
  const service = getSupabaseServiceRoleClient();
  const beijingDate = targetDateBeijing || new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
  const dayStartIso = `${beijingDate}T00:00:00+08:00`;
  const dayEndIso = `${beijingDate}T23:59:59.999+08:00`;

  let totalOrders = 0;
  let paidCount = 0;
  let paidNetRevenue = 0;
  let pendingRefunds = 0;
  let pendingTickets = 0;
  let partialError = false;

  try {
    const ticketRes = await listAdminServerTickets().catch(() => null);
    if (ticketRes) {
      pendingTickets = ticketRes.counts.processing;
    }

    if (service) {
      const [todayOrdersRes, pendingRefundsRes, succeededRefundsRes] = await Promise.all([
        service
          .from("orders")
          .select("id,status,payment_status,total_amount,refunded_amount")
          .gte("created_at", dayStartIso)
          .lte("created_at", dayEndIso)
          .limit(2000),
        service
          .from("refund_requests")
          .select("id", { count: "exact", head: true })
          .eq("status", "requested"),
        service
          .from("refund_requests")
          .select("order_id,status,approved_amount,requested_amount")
          .eq("status", "succeeded")
          .gte("created_at", dayStartIso)
          .limit(1000),
      ]);

      const refundMap = summarizeSucceededRefundsByOrder(succeededRefundsRes.data ?? []);
      const orders = (todayOrdersRes.data ?? []) as Array<{
        id?: string;
        status?: string;
        payment_status?: string;
        total_amount?: number | string;
        refunded_amount?: number | string;
      }>;

      totalOrders = orders.length;
      for (const order of orders) {
        const approvedRefund = order.id ? refundMap.get(order.id) ?? 0 : 0;
        if (isEffectivePaidOrder(order, approvedRefund)) {
          paidCount += 1;
          paidNetRevenue += getEffectiveOrderNetAmount(order, approvedRefund);
        }
      }
      pendingRefunds = pendingRefundsRes.count ?? 0;
    }
  } catch {
    partialError = true;
  }

  return {
    beijingDate,
    totalOrders,
    paidCount,
    paidNetRevenue: Math.round(paidNetRevenue * 100) / 100,
    pendingRefunds,
    pendingTickets,
    partialError,
  };
}

export async function queryTodaySummaryForTelegram(): Promise<string> {
  const metrics = await collectTodayBusinessMetrics();
  const lines = [`📊 <b>今日经营概况（${metrics.beijingDate}）</b>`, ""];

  if (metrics.partialError) {
    lines.push("⚠️ 部分统计数据读取失败，以下为已获取数据：");
  }
  lines.push(`• 今日总下单：<b>${metrics.totalOrders}</b> 笔`);
  lines.push(`• 今日有效已支付：<b>${metrics.paidCount}</b> 笔`);
  lines.push(`• 今日实收净额：<b>¥${metrics.paidNetRevenue.toFixed(2)}</b>`);
  lines.push(`• 待审核退款申请：<b>${metrics.pendingRefunds}</b> 笔`);
  lines.push(`• 待处理客户工单：<b>${metrics.pendingTickets}</b> 条`);
  lines.push("");
  lines.push(`• 统计时间：${nowBeijingStr()} (GMT+8)`);
  return lines.join("\n");
}

export async function queryAiQuotaForTelegram(): Promise<string> {
  const cfg = await getResolvedTelegramAiConfig();
  const stats = getTelegramAiDailyUsageStats(cfg);
  const logs = readRecentTelegramAiLogs(1000);

  const lines = [
    "⚡ <b>AI API 额度与使用统计</b>",
    "",
    `• <b>当前模型</b>：<code>${escapeTelegramHtml(cfg.model)}</code>`,
    `• <b>开关状态</b>：私聊 ${cfg.privateEnabled ? "✅" : "⏸"} ｜ 交流群 ${cfg.groupEnabled ? "✅" : "⏸"}`,
    `• <b>今日调用次数</b>：<b>${stats.todayCalls}</b> / ${stats.dailyMaxCalls} 次`,
    `• <b>群客服冷却</b>：每 ${cfg.groupCooldownMinutes} 分钟最多回复 1 次`,
    `• <b>已存档 AI 回复</b>：<b>${logs.length}</b> 条（点「📥 导出记录」可下载表格）`,
  ];

  if (cfg.apiKey && cfg.apiBaseUrl) {
    const origin = cfg.apiBaseUrl.replace(/\/v1$/i, "");
    try {
      const [subRes, usageRes] = await Promise.all([
        fetch(`${origin}/v1/dashboard/billing/subscription`, {
          headers: { authorization: `Bearer ${cfg.apiKey}` },
          signal: AbortSignal.timeout(8000),
        }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch(`${origin}/v1/dashboard/billing/usage`, {
          headers: { authorization: `Bearer ${cfg.apiKey}` },
          signal: AbortSignal.timeout(8000),
        }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);

      const hardLimit = Number((subRes as { hard_limit_usd?: unknown } | null)?.hard_limit_usd);
      const totalUsageCents = Number((usageRes as { total_usage?: unknown } | null)?.total_usage);
      const usedUsd = Number.isFinite(totalUsageCents) ? totalUsageCents / 100 : null;

      lines.push("");
      lines.push("<b>API 中转账单状态：</b>");
      if (usedUsd !== null) {
        lines.push(`• <b>密钥累计消耗</b>：<b>$${usedUsd.toFixed(4)}</b>`);
      }
      if (Number.isFinite(hardLimit)) {
        if (hardLimit >= 10_000_000) {
          lines.push("• <b>密钥单卡限额</b>：无限制（以中转账户实际余额为准）");
        } else {
          const remain = usedUsd !== null ? Math.max(0, hardLimit - usedUsd) : hardLimit;
          lines.push(`• <b>密钥限额 / 剩余</b>：$${hardLimit.toFixed(2)} / <b>$${remain.toFixed(4)}</b>`);
        }
      }
    } catch {
      lines.push("• 中转账单接口查询超时，请稍后再试。");
    }
  } else {
    lines.push("• 未配置 TELEGRAM_AI_API_KEY。");
  }

  lines.push("");
  lines.push(`• 查询时间：${nowBeijingStr()} (GMT+8)`);
  return lines.join("\n");
}

export async function exportTelegramAiLogsToAdmin(chatId: string): Promise<{ ok: boolean; message: string }> {
  const logs = readRecentTelegramAiLogs(1000);
  if (logs.length === 0) {
    return {
      ok: true,
      message: "📭 目前还没有存档的 AI 对话记录（有新对话后会自动记录，届时可一键导出 Excel/CSV）。",
    };
  }
  const csv = buildTelegramAiLogsCsv(logs);
  const dateTag = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
  const fileName = `jianlian-ai-logs-${dateTag}.csv`;
  const sent = await sendTelegramDocumentBuffer({
    chatId,
    fileName,
    content: csv,
    caption: `📥 Jianlian AI 回复记录导出（共 ${logs.length} 条，UTF-8 CSV，Excel 可直接打开）`,
  });
  if (!sent.ok) {
    return { ok: false, message: `⚠️ 导出文件发送失败：${sent.error || "未知错误"}` };
  }
  return { ok: true, message: "" };
}
