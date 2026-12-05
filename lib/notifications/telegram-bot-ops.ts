import "server-only";

import { createBitrefillMcpReadonlyClient } from "@/lib/providers/bitrefill/mcp-readonly-client.mjs";
import { createDajuClient } from "@/lib/providers/daju/client";
import { createDidipifaClient } from "@/lib/providers/didipifa/client";
import { getKuajingZyReadonlyRuntime } from "@/lib/providers/kuajingzy/production-server";
import { createXingxuanClient } from "@/lib/providers/xingxuan/client";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { listAdminServerTickets } from "@/lib/tickets/server";
import {
  escapeTelegramHtml,
  sanitizeTelegramCustomerEmail,
  truncateTelegramText,
} from "@/lib/notifications/telegram-core.mjs";
import { getTelegramAiDailyUsageStats } from "@/lib/notifications/telegram-ai";
import {
  buildTelegramAiLogsCsv,
  readRecentTelegramAiLogs,
  sendTelegramDocumentBuffer,
} from "@/lib/notifications/telegram-ai-log";
import { resolveTelegramAiConfig } from "@/lib/notifications/telegram-ai-core.mjs";

const SUPPLIER_TIMEOUT_MS = 8000;
const RPC_TIMEOUT_MS = 6000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label}_TIMEOUT`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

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
    "直接点底部快捷按钮，或发中文关键词即可：",
    "• <b>待处理工单</b>（或发「工单」「查工单」）",
    "• <b>上游余额</b>（或发「余额」「查余额」）",
    "• <b>USDT 检查</b>（或发「USDT」「链上状态」）",
    "• <b>AI 额度</b>（或发「查额度」「AI额度」）",
    "• <b>今日概况</b>（或发「今日」「概况」）",
    "• <b>导出记录</b>（一键导出 AI 聊天与群客服 CSV 表格）",
    "",
    "💬 <b>回复客户工单（超简单）：</b>",
    "1️⃣ 客户发工单或追问时，我会立刻推送给你",
    "2️⃣ 长按/右键那条工单消息 → 点 <b>回复</b> → 直接打字发出去，客户在网站立刻能看到！",
    "3️⃣ 对工单消息回复 <b>结单</b>，可直接标记为已完成",
    "",
    "🤖 <b>AI 助理：</b>直接打字提问/写公告/翻译即可调用 AI（发「清空记忆」开启新对话）",
  ].join("\n");
}

export async function queryPendingTicketsForTelegram(): Promise<string> {
  try {
    const { tickets, counts } = await listAdminServerTickets();
    const pending = tickets.filter((t) => t.status === "processing");
    const lines = [
      `📋 <b>待处理工单（共 ${counts.processing} 条 / 7日总计 ${counts.total} 条）</b>`,
    ];

    if (pending.length === 0) {
      lines.push("✅ 当前没有待处理工单，全部已回复完成！");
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

type SupplierBalanceRow = {
  name: string;
  ok: boolean;
  display: string;
  low?: boolean;
};

async function fetchOneSupplierBalance(
  name: string,
  fn: () => Promise<{ amount: number | string | null; currency: string; lowThreshold?: number }>
): Promise<SupplierBalanceRow> {
  try {
    const res = await withTimeout(fn(), SUPPLIER_TIMEOUT_MS, name);
    const num = Number(res.amount);
    const currency = (res.currency || "CNY").toUpperCase();
    if (!Number.isFinite(num)) {
      return { name, ok: true, display: `${res.amount ?? "-"} ${currency}` };
    }
    const low = typeof res.lowThreshold === "number" && num < res.lowThreshold;
    const prefix = currency === "CNY" ? "¥" : currency === "USD" ? "$" : "";
    const suffix = prefix ? "" : ` ${currency}`;
    return {
      name,
      ok: true,
      low,
      display: `${prefix}${num.toFixed(2)}${suffix}${low ? " ⚠️ 偏低" : ""}`,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "查询失败";
    if (msg.includes("NOT_CONFIGURED") || msg.includes("MISSING") || msg.includes("未配置")) {
      return { name, ok: false, display: "未配置密钥" };
    }
    if (msg.includes("TIMEOUT")) {
      return { name, ok: false, display: "接口超时" };
    }
    return { name, ok: false, display: "暂不可达" };
  }
}

export async function queryAllSupplierBalancesForTelegram(): Promise<string> {
  const didipifaThreshold = Number(process.env.DIDIPIFA_LOW_BALANCE_THRESHOLD_CNY) || 20;

  const rows = await Promise.all([
    fetchOneSupplierBalance("大橘AI", async () => {
      const bal = await createDajuClient().getBalance();
      return { amount: bal?.balance ?? null, currency: "CNY", lowThreshold: 10 };
    }),
    fetchOneSupplierBalance("滴滴批发网", async () => {
      const bal = await createDidipifaClient().getBalance();
      return { amount: bal?.balance ?? null, currency: bal?.currency || "CNY", lowThreshold: didipifaThreshold };
    }),
    fetchOneSupplierBalance("星选AI", async () => {
      const bal = await createXingxuanClient().getBalance();
      return { amount: bal?.balance ?? null, currency: bal?.currency || "CNY", lowThreshold: 10 };
    }),
    fetchOneSupplierBalance("跨境资源网", async () => {
      const bal = await getKuajingZyReadonlyRuntime().readBalance();
      return { amount: bal?.availableBalance ?? null, currency: "CNY", lowThreshold: 10 };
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
  ]);

  const lines = ["💰 <b>上游供应商实时余额</b>", ""];
  for (const row of rows) {
    const icon = !row.ok ? "⚪" : row.low ? "🔴" : "🟢";
    lines.push(`${icon} <b>${escapeTelegramHtml(row.name)}</b>：${escapeTelegramHtml(row.display)}`);
  }
  lines.push("");
  lines.push(`• 查询时间：${nowBeijingStr()} (GMT+8)`);
  return lines.join("\n");
}

async function checkBscRpcHeight(): Promise<string> {
  const rpcUrl = (process.env.RECHARGE_BEP20_RPC_URL || process.env.BSC_RPC_URL || "").trim();
  if (!rpcUrl) return "未配置 BSC_RPC_URL";
  try {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
    if (!res.ok) return `HTTP ${res.status} ⚠️`;
    const data = (await res.json().catch(() => null)) as { result?: string } | null;
    if (!data?.result) return "返回异常 ⚠️";
    const height = BigInt(data.result).toString();
    return `正常（区块 #${height}）✅`;
  } catch {
    return "连接超时/异常 ⚠️";
  }
}

async function checkTronRpcHeight(): Promise<string> {
  const rpcUrl = (process.env.TRON_RPC_URL || "").trim().replace(/\/+$/, "");
  if (!rpcUrl) return "未配置 TRON_RPC_URL";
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
    if (!res.ok) return `HTTP ${res.status} ⚠️`;
    const data = (await res.json().catch(() => null)) as { block_header?: { raw_data?: { number?: number } } } | null;
    const num = data?.block_header?.raw_data?.number;
    return num ? `正常（区块 #${num}）✅` : "连通正常 ✅";
  } catch {
    return "连接超时/异常 ⚠️";
  }
}

export async function queryUsdtStatusForTelegram(): Promise<string> {
  const service = getSupabaseServiceRoleClient();
  const [bscStatus, tronStatus] = await Promise.all([checkBscRpcHeight(), checkTronRpcHeight()]);

  const lines = [
    "⛓️ <b>USDT 链上收款与扫描状态检查</b>",
    "",
    `• <b>BSC (BEP20) 节点</b>：${escapeTelegramHtml(bscStatus)}`,
    `• <b>TRON (TRC20) 节点</b>：${escapeTelegramHtml(tronStatus)}`,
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

export async function queryTodaySummaryForTelegram(): Promise<string> {
  const service = getSupabaseServiceRoleClient();
  const beijingDate = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
  const dayStartIso = `${beijingDate}T00:00:00+08:00`;

  const lines = [`📊 <b>今日经营概况（${beijingDate}）</b>`, ""];

  try {
    const ticketRes = await listAdminServerTickets().catch(() => null);
    if (service) {
      const [todayOrdersRes, pendingRefundsRes] = await Promise.all([
        service
          .from("orders")
          .select("id,status,payment_status,total_amount")
          .gte("created_at", dayStartIso)
          .limit(2000),
        service
          .from("refund_requests")
          .select("id", { count: "exact", head: true })
          .eq("status", "requested"),
      ]);

      const orders = (todayOrdersRes.data ?? []) as Array<{
        status?: string;
        payment_status?: string;
        total_amount?: number | string;
      }>;
      const paidOrders = orders.filter((o) => o.payment_status === "paid" || o.status === "paid" || o.status === "completed");
      const paidRevenue = paidOrders.reduce((sum, o) => {
        const n = Number(o.total_amount ?? 0);
        return sum + (Number.isFinite(n) ? n : 0);
      }, 0);

      lines.push(`• 今日总下单：<b>${orders.length}</b> 笔`);
      lines.push(`• 今日已支付：<b>${paidOrders.length}</b> 笔`);
      lines.push(`• 今日已支付金额：<b>¥${paidRevenue.toFixed(2)}</b>`);
      lines.push(`• 待审核退款申请：<b>${pendingRefundsRes.count ?? 0}</b> 笔`);
    }
    if (ticketRes) {
      lines.push(`• 待处理客户工单：<b>${ticketRes.counts.processing}</b> 条`);
    }
  } catch {
    lines.push("⚠️ 部分统计数据读取失败，请稍后重试。");
  }

  lines.push("");
  lines.push(`• 统计时间：${nowBeijingStr()} (GMT+8)`);
  return lines.join("\n");
}

export async function queryAiQuotaForTelegram(): Promise<string> {
  const cfg = resolveTelegramAiConfig(process.env);
  const stats = getTelegramAiDailyUsageStats();
  const logs = readRecentTelegramAiLogs(1000);

  const lines = [
    "⚡ <b>AI API 额度与使用统计</b>",
    "",
    `• <b>当前模型</b>：<code>${escapeTelegramHtml(cfg.model)}</code>`,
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
