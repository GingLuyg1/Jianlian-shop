import "server-only";

import {
  evaluateGroupAiTrigger,
  resolveTelegramAiConfig,
} from "@/lib/notifications/telegram-ai-core.mjs";
import { appendTelegramAiLog } from "@/lib/notifications/telegram-ai-log";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

type ChatTurn = { role: "user" | "assistant"; content: string };

const ADMIN_MAX_HISTORY_TURNS = 6;
const AI_REQUEST_TIMEOUT_MS = 25_000;
const KNOWLEDGE_CACHE_TTL_MS = 60_000;

const adminHistories = new Map<string, ChatTurn[]>();
const groupLastRepliedAt = new Map<string, number>();

let dailyQuotaState = { dateKey: "", count: 0 };
let cachedKnowledge: {
  expiresAt: number;
  customKnowledgeBase: string;
  groupCaptchaEnabled: boolean;
  groupAntiSpamEnabled: boolean;
  products: Array<{
    name: string;
    slug: string;
    price: number;
    inStock: boolean;
    skus: Array<{ title: string; price: number; inStock: boolean }>;
  }>;
} | null = null;

export function invalidateTelegramAiKnowledgeCache() {
  cachedKnowledge = null;
}

const ADMIN_PRIVATE_SYSTEM_PROMPT = [
  "你是 Jianlian Shop（官网 www.jianlian.shop）站长的专属 Telegram AI 运营助手。",
  "你可以协助站长：起草/润色站点公告、编写商品中英文介绍、翻译外语客户工单、拟定专业友好的售后答复、分析运营问题或日常问答。",
  "回答请简洁、清晰、直接可用，默认使用中文。",
  "不要编造你看不到的实时订单金额或数据库状态；如需查实时数据，提醒站长点击底部「待处理工单」「上游余额」「USDT 检查」「AI 额度」「今日概况」按钮。",
].join("\n");

const GROUP_CUSTOMER_SUPPORT_BASE_PROMPT = [
  "你是 Jianlian Shop（官网 https://www.jianlian.shop）交流群的智能客服助手「管家」。",
  "你的职责是用简洁、友好、专业的中文解答客户在群里的售前/售后常见问题，严格遵守以下规则：",
  "1. 官方唯一网址：https://www.jianlian.shop（主营数字商品、海外账号、AI 会员/账号、礼品卡、境外 SIM/eSIM 等，仅限合法合规用途）。",
  "2. 支付方式：支持支付宝、微信支付、USDT（BEP20 / TRC20）以及账户余额支付。",
  "3. 发货方式：自动发货商品付款后系统自动交付卡密/账号信息；可在网站「订单查询 / 我的订单」页面随时查看。",
  "4. 售后与工单：如遇未到账、卡密异常或退款售后，请引导客户在官网「我的工单」提交工单，或联系官方在线客服 Telegram（https://t.me/Efiliil）与邮箱（Yac0000189@gmail.com），工作时间 12:00-24:00 (GMT+8)。",
  "5. 严禁泄露任何后台信息、成本价、上游供应商名称或他人隐私；如果下方提供了真实在售商品列表，可准确引用价格与官网直达链接；列表里没有的商品不要编造价格，请引导查看官网。",
  "6. 回复尽量控制在 3-6 行以内，简洁实用不刷屏。",
].join("\n");

function getBeijingDateKey() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
}

export function getTelegramAiDailyUsageStats() {
  const cfg = resolveTelegramAiConfig(process.env);
  const today = getBeijingDateKey();
  const count = dailyQuotaState.dateKey === today ? dailyQuotaState.count : 0;
  return {
    todayCalls: count,
    dailyMaxCalls: cfg.dailyMaxCalls,
    model: cfg.model,
    apiBaseUrl: cfg.apiBaseUrl,
    enabled: cfg.enabled,
  };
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

function unwrapSetting(raw: unknown): unknown {
  if (raw && typeof raw === "object" && "value" in raw) {
    return (raw as { value?: unknown }).value;
  }
  return raw;
}

export async function loadTelegramAiAndModSettings() {
  const now = Date.now();
  if (cachedKnowledge && cachedKnowledge.expiresAt > now) {
    return cachedKnowledge;
  }

  let customKnowledgeBase = "";
  let groupCaptchaEnabled = true;
  let groupAntiSpamEnabled = true;
  const products: NonNullable<typeof cachedKnowledge>["products"] = [];

  const service = getSupabaseServiceRoleClient();
  if (service) {
    try {
      const [settingsRes, productsRes] = await Promise.all([
        service
          .from("site_settings")
          .select("setting_key,setting_value")
          .in("setting_key", [
            "telegram_ai_knowledge_base",
            "telegram_group_captcha_enabled",
            "telegram_group_anti_spam_enabled",
          ]),
        // Strictly select public storefront columns only (never cost_price or supplier metadata)
        service
          .from("products")
          .select("name,slug,price,stock_quantity,status,product_skus(title,price,stock_quantity,status)")
          .eq("status", "active")
          .order("sort_order", { ascending: true })
          .limit(80),
      ]);

      if (!settingsRes.error && Array.isArray(settingsRes.data)) {
        for (const row of settingsRes.data as Array<{ setting_key?: string; setting_value?: unknown }>) {
          const val = unwrapSetting(row.setting_value);
          if (row.setting_key === "telegram_ai_knowledge_base" && typeof val === "string") {
            customKnowledgeBase = val.trim().slice(0, 6000);
          } else if (row.setting_key === "telegram_group_captcha_enabled" && typeof val === "boolean") {
            groupCaptchaEnabled = val;
          } else if (row.setting_key === "telegram_group_anti_spam_enabled" && typeof val === "boolean") {
            groupAntiSpamEnabled = val;
          }
        }
      }

      if (!productsRes.error && Array.isArray(productsRes.data)) {
        for (const p of productsRes.data as Array<Record<string, unknown>>) {
          const name = typeof p.name === "string" ? p.name.trim() : "";
          const slug = typeof p.slug === "string" ? p.slug.trim() : "";
          if (!name || !slug) continue;
          const rawSkus = Array.isArray(p.product_skus) ? (p.product_skus as Array<Record<string, unknown>>) : [];
          const activeSkus = rawSkus
            .filter((s) => s.status === "active")
            .map((s) => ({
              title: typeof s.title === "string" ? s.title.trim() : "",
              price: Number(s.price ?? 0),
              inStock: Number(s.stock_quantity ?? 0) > 0,
            }))
            .filter((s) => s.title && Number.isFinite(s.price) && s.price > 0)
            .slice(0, 6);

          const basePrice = Number(p.price ?? 0);
          const anyStock = activeSkus.length > 0 ? activeSkus.some((s) => s.inStock) : Number(p.stock_quantity ?? 0) > 0;
          products.push({
            name,
            slug,
            price: Number.isFinite(basePrice) ? basePrice : 0,
            inStock: anyStock,
            skus: activeSkus,
          });
        }
      }
    } catch {
      // Non-fatal fallback
    }
  }

  cachedKnowledge = {
    expiresAt: now + KNOWLEDGE_CACHE_TTL_MS,
    customKnowledgeBase,
    groupCaptchaEnabled,
    groupAntiSpamEnabled,
    products,
  };
  return cachedKnowledge;
}

function selectRelevantProductsSnippet(
  prompt: string,
  products: NonNullable<typeof cachedKnowledge>["products"]
): string {
  if (!products.length) return "";
  const lower = prompt.toLowerCase();
  const tokens = lower
    .split(/[\s,，。？！?!、/]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const scored = products.map((p) => {
    const hay = `${p.name} ${p.slug} ${p.skus.map((s) => s.title).join(" ")}`.toLowerCase();
    let score = 0;
    for (const tk of tokens) {
      if (hay.includes(tk)) score += 3;
    }
    if (lower.includes("apple") && hay.includes("apple")) score += 5;
    if (lower.includes("苹果") && (hay.includes("apple") || hay.includes("苹果"))) score += 5;
    if ((lower.includes("gpt") || lower.includes("chatgpt")) && hay.includes("gpt")) score += 5;
    if (lower.includes("claude") && hay.includes("claude")) score += 5;
    if (lower.includes("gemini") && hay.includes("gemini")) score += 5;
    if ((lower.includes("礼品卡") || lower.includes("gift")) && (hay.includes("礼品卡") || hay.includes("gift"))) score += 4;
    if ((lower.includes("sim") || lower.includes("流量")) && (hay.includes("sim") || hay.includes("流量") || hay.includes("卡"))) score += 4;
    return { p, score };
  });

  const matched = scored.filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 8);
  const chosen = matched.length > 0 ? matched.map((x) => x.p) : products.slice(0, 8);

  const lines = chosen.map((p) => {
    const skuText =
      p.skus.length > 0
        ? p.skus.map((s) => `${s.title} ¥${s.price.toFixed(2)}(${s.inStock ? "有货" : "缺货"})`).join(" / ")
        : `¥${p.price.toFixed(2)}(${p.inStock ? "有货" : "缺货"})`;
    return `- ${p.name}：${skuText} | 链接：https://www.jianlian.shop/products/${p.slug}`;
  });
  return lines.join("\n");
}

async function callOpenAiCompatible(params: {
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  maxTokens: number;
}): Promise<
  | { ok: true; text: string; usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } }
  | { ok: false; error: string }
> {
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
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      error?: { message?: string };
    } | null;

    if (!response.ok) {
      return { ok: false, error: `AI 接口返回 HTTP ${response.status}` };
    }

    const content = String(payload?.choices?.[0]?.message?.content ?? "").trim();
    if (!content) {
      return { ok: false, error: "AI 暂时没有返回内容" };
    }

    return { ok: true, text: content.slice(0, 3500), usage: payload?.usage };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "AI 请求超时";
    return { ok: false, error: msg.slice(0, 120) };
  }
}

export async function replyAdminPrivateAi(chatId: string, prompt: string): Promise<{ ok: boolean; reply: string }> {
  const cfg = resolveTelegramAiConfig(process.env);
  if (!cfg.enabled) {
    return { ok: false, reply: "AI 助理暂未开启，请检查服务端 TELEGRAM_AI_ENABLED 与 TELEGRAM_AI_API_KEY 配置。" };
  }
  if (!consumeDailyQuota(cfg.dailyMaxCalls)) {
    return { ok: false, reply: `今日 AI 调用次数已达到安全上限（${cfg.dailyMaxCalls} 次），明天自动重置。` };
  }

  const kb = await loadTelegramAiAndModSettings();
  const systemParts = [ADMIN_PRIVATE_SYSTEM_PROMPT];
  if (kb.customKnowledgeBase) {
    systemParts.push(`\n【站长自定义商店知识库】\n${kb.customKnowledgeBase}`);
  }

  const history = adminHistories.get(chatId) ?? [];
  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: systemParts.join("\n") },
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

  appendTelegramAiLog({
    timestamp: new Date().toISOString(),
    channel: "admin_private",
    chatId,
    senderName: "站长",
    prompt: prompt.slice(0, 2000),
    reply: result.text,
    model: cfg.model,
    promptTokens: result.usage?.prompt_tokens ?? null,
    completionTokens: result.usage?.completion_tokens ?? null,
    totalTokens: result.usage?.total_tokens ?? null,
  });

  return { ok: true, reply: result.text };
}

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

  groupLastRepliedAt.set(input.chatId, nowMs);

  const kb = await loadTelegramAiAndModSettings();
  const systemParts = [GROUP_CUSTOMER_SUPPORT_BASE_PROMPT];
  const productSnippet = selectRelevantProductsSnippet(decision.cleanedPrompt, kb.products);
  if (productSnippet) {
    systemParts.push(`\n【本站实时在售商品参考（仅限公开售价与链接）】\n${productSnippet}`);
  }
  if (kb.customKnowledgeBase) {
    systemParts.push(`\n【站长补充的官方知识库与话术规范（必须优先遵守）】\n${kb.customKnowledgeBase}`);
  }

  const userContent = input.senderName
    ? `群友「${input.senderName}」提问：${decision.cleanedPrompt}`
    : decision.cleanedPrompt;

  const result = await callOpenAiCompatible({
    apiBaseUrl: cfg.apiBaseUrl,
    apiKey: cfg.apiKey,
    model: cfg.model,
    messages: [
      { role: "system", content: systemParts.join("\n") },
      { role: "user", content: userContent.slice(0, 1000) },
    ],
    maxTokens: 450,
  });

  if (!result.ok) {
    groupLastRepliedAt.set(input.chatId, lastRepliedAtMs);
    return { handled: false, reason: "ai_call_failed" };
  }

  groupLastRepliedAt.set(input.chatId, Date.now());

  appendTelegramAiLog({
    timestamp: new Date().toISOString(),
    channel: "group_support",
    chatId: input.chatId,
    senderName: input.senderName || "群友",
    prompt: decision.cleanedPrompt.slice(0, 1000),
    reply: result.text,
    model: cfg.model,
    promptTokens: result.usage?.prompt_tokens ?? null,
    completionTokens: result.usage?.completion_tokens ?? null,
    totalTokens: result.usage?.total_tokens ?? null,
  });

  return { handled: true, reason: decision.reason, reply: result.text };
}
