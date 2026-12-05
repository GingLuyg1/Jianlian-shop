import "server-only";

import {
  evaluateGroupAiTrigger,
  resolveTelegramAiConfig,
} from "@/lib/notifications/telegram-ai-core.mjs";

type ChatTurn = { role: "user" | "assistant"; content: string };

const ADMIN_MAX_HISTORY_TURNS = 6;
const AI_REQUEST_TIMEOUT_MS = 25_000;

const adminHistories = new Map<string, ChatTurn[]>();
const groupLastRepliedAt = new Map<string, number>();

let dailyQuotaState = { dateKey: "", count: 0 };

const ADMIN_PRIVATE_SYSTEM_PROMPT = [
  "你是 Jianlian Shop（官网 www.jianlian.shop）站长的专属 Telegram AI 运营助手。",
  "你可以协助站长：起草/润色站点公告、编写商品中英文介绍、翻译外语客户工单、拟定专业友好的售后答复、分析运营问题或日常问答。",
  "回答请简洁、清晰、直接可用，默认使用中文。",
  "不要编造你看不到的实时订单金额或数据库状态；如需查实时数据，提醒站长点击底部「待处理工单」「上游余额」「USDT 检查」「今日概况」按钮。",
].join("\n");

const GROUP_CUSTOMER_SUPPORT_SYSTEM_PROMPT = [
  "你是 Jianlian Shop（官网 https://www.jianlian.shop）交流群的智能客服助手「管家」。",
  "你的职责是用简洁、友好、专业的中文解答客户在群里的售前/售后常见问题，严格遵守以下规则：",
  "1. 官方唯一网址：https://www.jianlian.shop（主营数字商品、海外账号、AI 会员/账号、礼品卡、境外 SIM/eSIM 等，仅限合法合规用途）。",
  "2. 支付方式：支持支付宝、微信支付、USDT（BEP20 / TRC20）以及账户余额支付。",
  "3. 发货方式：自动发货商品付款后系统自动交付卡密/账号信息；可在网站「订单查询 / 我的订单」页面随时查看。",
  "4. 售后与工单：如遇未到账、卡密异常或退款售后，请引导客户在官网「我的工单」提交工单，或联系官方在线客服 Telegram（https://t.me/Efiliil）与邮箱（Yac0000189@gmail.com），工作时间 12:00-24:00 (GMT+8)。",
  "5. 严禁泄露任何后台信息、成本价、上游供应商名称或他人隐私；不确定具体库存、实时价格或具体订单状态时，请礼貌引导客户直接查看官网商品页或联系人工客服，不要编造。",
  "6. 回复尽量控制在 3-6 行以内，简洁实用不刷屏。",
].join("\n");

function getBeijingDateKey() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
}

function consumeDailyQuota(maxCalls: number): boolean {
  const today = getBeijingDateKey();
  if (dailyQuotaState.dateKey !== today) {
    dailyQuotaState = { dateKey: today, count: 0 };
  }
  if (dailyQuotaState.count >= maxCalls) {
    return false;
  }
  dailyQuotaState.count += 1;
  return true;
}

export function clearAdminAiHistory(chatId: string) {
  adminHistories.delete(chatId);
}

async function callOpenAiCompatible(params: {
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  maxTokens: number;
}): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  try {
    const response = await fetch(`${params.apiBaseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify({
        model: params.model,
        messages: params.messages,
        max_tokens: params.maxTokens,
      }),
      signal: AbortSignal.timeout(AI_REQUEST_TIMEOUT_MS),
    });

    const payload = (await response.json().catch(() => null)) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    } | null;

    if (!response.ok) {
      return { ok: false, error: `AI 接口返回 HTTP ${response.status}` };
    }

    const content = String(payload?.choices?.[0]?.message?.content ?? "").trim();
    if (!content) {
      return { ok: false, error: "AI 暂时没有返回内容" };
    }

    return { ok: true, text: content.slice(0, 3500) };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "AI 请求超时";
    return { ok: false, error: msg.slice(0, 120) };
  }
}

/**
 * Private AI assistant for the site admin (with per-chat memory, no 10-minute wait).
 */
export async function replyAdminPrivateAi(chatId: string, prompt: string): Promise<{ ok: boolean; reply: string }> {
  const cfg = resolveTelegramAiConfig(process.env);
  if (!cfg.enabled) {
    return { ok: false, reply: "AI 助理暂未开启，请检查服务端 TELEGRAM_AI_ENABLED 与 TELEGRAM_AI_API_KEY 配置。" };
  }
  if (!consumeDailyQuota(cfg.dailyMaxCalls)) {
    return { ok: false, reply: `今日 AI 调用次数已达到安全上限（${cfg.dailyMaxCalls} 次），明天自动重置。` };
  }

  const history = adminHistories.get(chatId) ?? [];
  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: ADMIN_PRIVATE_SYSTEM_PROMPT },
    ...history,
    { role: "user", content: prompt.slice(0, 2000) },
  ];

  const result = await callOpenAiCompatible({
    apiBaseUrl: cfg.apiBaseUrl,
    apiKey: cfg.apiKey,
    model: cfg.model,
    messages,
    maxTokens: 900,
  });

  if (!result.ok) {
    return { ok: false, reply: `⚠️ AI 暂时开小差了（${result.error}），请稍后再试。` };
  }

  const nextHistory: ChatTurn[] = [
    ...history,
    { role: "user" as const, content: prompt.slice(0, 2000) },
    { role: "assistant" as const, content: result.text },
  ].slice(-(ADMIN_MAX_HISTORY_TURNS * 2));
  adminHistories.set(chatId, nextHistory);

  return { ok: true, reply: result.text };
}

/**
 * Evaluates and replies to customer-support keywords in allowed Telegram groups.
 * Strictly enforces the 10-minute cooldown AFTER the last reply in that group.
 */
export async function maybeReplyGroupCustomerSupportAi(input: {
  chatType: string;
  chatId: string;
  text: string;
  senderName?: string;
  replyToBot?: boolean;
}): Promise<{ handled: boolean; reason: string; reply?: string }> {
  const cfg = resolveTelegramAiConfig(process.env);
  if (!cfg.enabled || cfg.allowedGroupIds.length === 0) {
    return { handled: false, reason: "ai_group_disabled" };
  }

  const nowMs = Date.now();
  const lastRepliedAtMs = groupLastRepliedAt.get(input.chatId) ?? 0;
  const decision = evaluateGroupAiTrigger({
    chatType: input.chatType,
    chatId: input.chatId,
    allowedGroupIds: cfg.allowedGroupIds,
    text: input.text,
    botUsername: cfg.botUsername,
    replyToBot: input.replyToBot,
    lastRepliedAtMs,
    cooldownMs: cfg.groupCooldownMs,
    nowMs,
  });

  if (!decision.shouldReply || !decision.cleanedPrompt) {
    return { handled: false, reason: decision.reason };
  }

  if (!consumeDailyQuota(cfg.dailyMaxCalls)) {
    return { handled: false, reason: "daily_quota_exceeded" };
  }

  // Reserve cooldown slot immediately to prevent concurrent bursts from firing multiple replies.
  groupLastRepliedAt.set(input.chatId, nowMs);

  const userContent = input.senderName
    ? `群友「${input.senderName}」提问：${decision.cleanedPrompt}`
    : decision.cleanedPrompt;

  const result = await callOpenAiCompatible({
    apiBaseUrl: cfg.apiBaseUrl,
    apiKey: cfg.apiKey,
    model: cfg.model,
    messages: [
      { role: "system", content: GROUP_CUSTOMER_SUPPORT_SYSTEM_PROMPT },
      { role: "user", content: userContent.slice(0, 1000) },
    ],
    maxTokens: 450,
  });

  if (!result.ok) {
    // Release cooldown lock if upstream failed so a valid question can be answered later.
    groupLastRepliedAt.set(input.chatId, lastRepliedAtMs);
    return { handled: false, reason: "ai_call_failed" };
  }

  // Stamp exact completion time so next keyword capture starts strictly 10 minutes after this reply.
  groupLastRepliedAt.set(input.chatId, Date.now());
  return { handled: true, reason: decision.reason, reply: result.text };
}
