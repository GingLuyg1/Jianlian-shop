import type { SupabaseClient } from "@supabase/supabase-js";

import { createSingletonTtlCache } from "@/lib/cache/server-memory-cache";
import { getSupabasePublicAnonClient } from "@/lib/supabase/server";
import {
  isValidTelegramChatId,
  isValidTelegramChatIdList,
  normalizeTelegramChatId,
  parseTelegramChatIdList,
} from "@/lib/notifications/telegram-core.mjs";
import {
  DEFAULT_ADMIN_SETTINGS,
  DEFAULT_PUBLIC_SETTINGS,
  SITE_SETTING_DEFINITIONS,
  SITE_SETTING_KEYS,
  parseSettingValue,
  parseSettings,
  serializeSettingValue,
  type AdminSiteSettings,
  type PublicSiteSettings,
  type SettingValue,
  type SiteSettingLog,
} from "@/lib/settings/types";

export type SettingsReadResult<T> = {
  settings: T;
  logs?: SiteSettingLog[];
  needsMigration: boolean;
  error?: string;
};

function getErrorMessage(error: unknown) {
  return error && typeof error === "object" && "message" in error
    ? String((error as { message?: unknown }).message ?? "")
    : String(error ?? "");
}

function isMissingSettingsTable(error: unknown) {
  const message = getErrorMessage(error).toLowerCase();
  return (
    message.includes("site_settings") ||
    message.includes("site_setting_logs") ||
    message.includes("could not find the table") ||
    message.includes("schema cache") ||
    message.includes("42p01") ||
    message.includes("pgrst205")
  );
}

function normalizeRows(rows: Array<{ setting_key: string; setting_value: unknown }> | null) {
  const values: Partial<Record<keyof AdminSiteSettings, unknown>> = {};
  (rows ?? []).forEach((row) => {
    if (row.setting_key in SITE_SETTING_DEFINITIONS) {
      values[row.setting_key as keyof AdminSiteSettings] = row.setting_value;
    }
  });
  return values;
}

class PublicSettingsDegradedError extends Error {
  readonly degradedPayload: SettingsReadResult<PublicSiteSettings>;

  constructor(degradedPayload: SettingsReadResult<PublicSiteSettings>, cause?: unknown) {
    super(degradedPayload.error || "SETTINGS_DEGRADED");
    this.name = "PublicSettingsDegradedError";
    this.degradedPayload = degradedPayload;
    if (cause !== undefined) {
      (this as { cause?: unknown }).cause = cause;
    }
  }
}

const publicSettingsCache = createSingletonTtlCache<SettingsReadResult<PublicSiteSettings>>({
  ttlMs: 90_000,
  staleWhileRevalidateMs: 30_000,
  namespaces: ["settings"],
});

export async function readPublicSettings(
  _requestSupabase?: SupabaseClient
): Promise<SettingsReadResult<PublicSiteSettings>> {
  try {
    return await publicSettingsCache.getOrLoad(async () => {
      // Never capture a request-scoped cookie Supabase client inside SWR cache closures:
      // background refreshes can execute after the Next.js request scope ends.
      const publicSupabase = getSupabasePublicAnonClient();
      const { data, error } = await publicSupabase
        .from("site_settings")
        .select("setting_key,setting_value")
        .eq("is_public", true);

      if (error) {
        throw new PublicSettingsDegradedError(
          {
            settings: DEFAULT_PUBLIC_SETTINGS,
            needsMigration: isMissingSettingsTable(error),
            error: "公开配置读取失败，已使用安全默认配置。",
          },
          error
        );
      }

      return {
        settings: parseSettings(normalizeRows(data), false) as PublicSiteSettings,
        needsMigration: false,
      };
    });
  } catch (err) {
    if (err instanceof PublicSettingsDegradedError) {
      return err.degradedPayload;
    }
    return {
      settings: DEFAULT_PUBLIC_SETTINGS,
      needsMigration: false,
      error: "公开配置读取失败，已使用安全默认配置。",
    };
  }
}

export async function readAdminSettings(supabase: SupabaseClient): Promise<SettingsReadResult<AdminSiteSettings>> {
  const { data, error } = await supabase.from("site_settings").select("setting_key,setting_value");

  if (error) {
    return {
      settings: DEFAULT_ADMIN_SETTINGS,
      logs: [],
      needsMigration: isMissingSettingsTable(error),
      error: "系统配置读取失败，已使用默认配置。",
    };
  }

  const { data: logs, error: logsError } = await supabase
    .from("site_setting_logs")
    .select("id,setting_key,old_value,new_value,updated_by,updated_at")
    .order("updated_at", { ascending: false })
    .limit(20);

  return {
    settings: parseSettings(normalizeRows(data), true),
    logs: logsError ? [] : ((logs ?? []) as SiteSettingLog[]),
    needsMigration: false,
    error: logsError ? "配置审计记录读取失败。" : undefined,
  };
}

function isReasonableEmail(value: string) {
  if (!value) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function validateSettingsPatch(values: Partial<AdminSiteSettings>) {
  const normalized: Partial<AdminSiteSettings> = {};

  Object.entries(values).forEach(([rawKey, rawValue]) => {
    if (!(rawKey in SITE_SETTING_DEFINITIONS)) return;
    const key = rawKey as keyof AdminSiteSettings;
    const definition = SITE_SETTING_DEFINITIONS[key];
    normalized[key] = parseSettingValue(rawValue, definition.type, definition.defaultValue) as never;
  });

  if ("site_name" in normalized && !String(normalized.site_name ?? "").trim()) {
    return { ok: false as const, error: "站点名称不能为空" };
  }
  if ("support_telegram" in normalized) {
    const tg = String(normalized.support_telegram ?? "").trim();
    if (tg && (!/^https:\/\/[^\s]+$/i.test(tg) || tg.length > 240)) {
      return { ok: false as const, error: "Telegram 客服链接必须以 https:// 开头且不超过 240 个字符" };
    }
    normalized.support_telegram = tg;
  }
  if ("support_email" in normalized && !isReasonableEmail(String(normalized.support_email ?? "").trim())) {
    return { ok: false as const, error: "公开邮箱格式不正确" };
  }
  if ("support_hours" in normalized && String(normalized.support_hours ?? "").length > 100) {
    return { ok: false as const, error: "客服上班时间说明不能超过 100 个字符" };
  }
  if ("support_note" in normalized && String(normalized.support_note ?? "").length > 300) {
    return { ok: false as const, error: "客服底部留言说明不能超过 300 个字符" };
  }
  if ("support_phone" in normalized && String(normalized.support_phone ?? "").length > 40) {
    return { ok: false as const, error: "公开电话长度不能超过 40 个字符" };
  }
  const expire = Number(normalized.order_expire_minutes ?? normalized.order_auto_cancel_minutes ?? NaN);
  if (("order_expire_minutes" in normalized || "order_auto_cancel_minutes" in normalized) && (!Number.isFinite(expire) || expire < 5 || expire > 1440)) {
    return { ok: false as const, error: "订单有效期必须在 5 到 1440 分钟之间" };
  }
  if ("products_per_page" in normalized && ![20, 40, 60].includes(Number(normalized.products_per_page))) {
    return { ok: false as const, error: "商品默认每页数量只能选择 20、40 或 60" };
  }
  if ("promotion_commission_rate" in normalized && (Number(normalized.promotion_commission_rate) < 0 || Number(normalized.promotion_commission_rate) > 1)) {
    return { ok: false as const, error: "推广佣金比例必须在 0 到 100% 之间" };
  }
  if ("promotion_min_withdraw_amount" in normalized && Number(normalized.promotion_min_withdraw_amount) < 0) {
    return { ok: false as const, error: "最低提现金额不能小于 0" };
  }
  if ("maintenance_message" in normalized && String(normalized.maintenance_message ?? "").length > 500) {
    return { ok: false as const, error: "维护模式提示不能超过 500 个字符" };
  }
  if ("top_announcement" in normalized && String(normalized.top_announcement ?? "").length > 1200) {
    return { ok: false as const, error: "顶部公告不能超过 1200 个字符" };
  }
  if ("checkout_notice" in normalized && String(normalized.checkout_notice ?? "").length > 1200) {
    return { ok: false as const, error: "购买提醒不能超过 1200 个字符" };
  }
  if ("telegram_chat_id" in normalized) {
    const rawChatId = String(normalized.telegram_chat_id ?? "").trim();
    const chatId = normalizeTelegramChatId(rawChatId);
    if (!isValidTelegramChatId(chatId)) {
      return { ok: false as const, error: "Telegram Chat ID 格式不正确（请填写数字 ID、@公开群/频道名，或 https://t.me/公开名；私密群邀请链接需改填 -100 开头的数字 ID）" };
    }
    normalized.telegram_chat_id = chatId;
  }
  if ("telegram_broadcast_chat_ids" in normalized) {
    const rawBroadcast = String(normalized.telegram_broadcast_chat_ids ?? "").trim();
    if (!isValidTelegramChatIdList(rawBroadcast)) {
      return { ok: false as const, error: "客户群组/频道广播 ID 列表格式不正确（请用逗号或换行分隔多个 -100... 数字 ID 或 @公开群/频道名）" };
    }
    normalized.telegram_broadcast_chat_ids = parseTelegramChatIdList(rawBroadcast).join(", ");
  }
  if ("telegram_low_stock_threshold" in normalized) {
    const threshold = Number(normalized.telegram_low_stock_threshold);
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 9999) {
      return { ok: false as const, error: "Telegram 库存不足告警阈值必须在 0 到 9999 之间" };
    }
    normalized.telegram_low_stock_threshold = Math.floor(threshold);
  }
  if ("telegram_ai_knowledge_base" in normalized) {
    const kb = String(normalized.telegram_ai_knowledge_base ?? "").trim();
    if (kb.length > 12000) {
      return { ok: false as const, error: "AI 客服知识库长度不能超过 12000 个字符" };
    }
    normalized.telegram_ai_knowledge_base = kb;
  }
  if ("telegram_ai_model" in normalized) {
    const model = String(normalized.telegram_ai_model ?? "").trim();
    if (model && !/^[a-zA-Z0-9._:/-]{1,80}$/.test(model)) {
      return { ok: false as const, error: "AI 模型名称只能包含字母、数字与 . _ : / - 且不超过 80 个字符" };
    }
    normalized.telegram_ai_model = model || "gpt-5.6-sol";
  }
  if ("telegram_ai_group_chat_ids" in normalized) {
    const rawGroupIds = String(normalized.telegram_ai_group_chat_ids ?? "").trim();
    if (!isValidTelegramChatIdList(rawGroupIds)) {
      return { ok: false as const, error: "交流群 AI/群管 ID 列表格式不正确（请填写 -100... 数字 ID，支持逗号或换行分隔）" };
    }
    normalized.telegram_ai_group_chat_ids = parseTelegramChatIdList(rawGroupIds).join(", ");
  }
  if ("telegram_ai_group_cooldown_minutes" in normalized) {
    const cooldown = Number(normalized.telegram_ai_group_cooldown_minutes);
    if (!Number.isFinite(cooldown) || cooldown < 1 || cooldown > 1440) {
      return { ok: false as const, error: "交流群 AI 冷却时间必须在 1 到 1440 分钟之间" };
    }
    normalized.telegram_ai_group_cooldown_minutes = Math.floor(cooldown);
  }
  if ("telegram_ai_daily_max_calls" in normalized) {
    const maxCalls = Number(normalized.telegram_ai_daily_max_calls);
    if (!Number.isFinite(maxCalls) || maxCalls < 10 || maxCalls > 5000) {
      return { ok: false as const, error: "AI 每日最大调用次数上限必须在 10 到 5000 之间" };
    }
    normalized.telegram_ai_daily_max_calls = Math.floor(maxCalls);
  }
  if ("telegram_group_spam_keywords" in normalized) {
    const spamWords = String(normalized.telegram_group_spam_keywords ?? "").trim();
    if (spamWords.length > 2000) {
      return { ok: false as const, error: "自定义广告违禁词总长度不能超过 2000 个字符" };
    }
    normalized.telegram_group_spam_keywords = spamWords;
  }
  if ("telegram_group_fixed_replies" in normalized) {
    const fixedReplies = String(normalized.telegram_group_fixed_replies ?? "").trim();
    if (fixedReplies.length > 6000) {
      return { ok: false as const, error: "0 消耗固定关键词回复规则不能超过 6000 个字符" };
    }
    normalized.telegram_group_fixed_replies = fixedReplies;
  }
  if ("telegram_daily_report_time" in normalized) {
    let timeStr = String(normalized.telegram_daily_report_time ?? "").trim();
    if (timeStr === "24:00") timeStr = "00:00";
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(timeStr)) {
      return { ok: false as const, error: "每日经营日报时间格式必须为 HH:mm（例如 23:55 或 00:00，北京时间）" };
    }
    normalized.telegram_daily_report_time = timeStr;
  }

  if ("maintenance_enabled" in normalized) {
    normalized.site_status = normalized.maintenance_enabled ? "maintenance" : "open";
  }
  if ("site_status" in normalized) {
    normalized.maintenance_enabled = normalized.site_status === "maintenance";
  }
  if ("order_expire_minutes" in normalized) {
    normalized.order_auto_cancel_minutes = Number(normalized.order_expire_minutes);
  }
  if ("order_auto_cancel_minutes" in normalized) {
    normalized.order_expire_minutes = Number(normalized.order_auto_cancel_minutes);
  }
  if ("currency" in normalized) normalized.default_currency = String(normalized.currency ?? "CNY").toUpperCase();
  if ("default_currency" in normalized) normalized.currency = String(normalized.default_currency ?? "CNY").toUpperCase();
  if ("timezone" in normalized) normalized.business_timezone = String(normalized.timezone ?? "Asia/Shanghai");
  if ("business_timezone" in normalized) normalized.timezone = String(normalized.business_timezone ?? "Asia/Shanghai");
  if ("default_language" in normalized) normalized.default_locale = String(normalized.default_language ?? "zh-CN");
  if ("default_locale" in normalized) normalized.default_language = String(normalized.default_locale ?? "zh-CN");

  return { ok: true as const, values: normalized };
}

export async function saveAdminSettings(supabase: SupabaseClient, userId: string, values: Partial<AdminSiteSettings>) {
  const validation = validateSettingsPatch(values);
  if (!validation.ok) return validation;

  const keys = Object.keys(validation.values) as Array<keyof AdminSiteSettings>;
  if (keys.length === 0) return { ok: true as const };

  const { data: existingRows, error: existingError } = await supabase
    .from("site_settings")
    .select("setting_key,setting_value")
    .in("setting_key", keys);

  if (existingError) {
    return {
      ok: false as const,
      error: isMissingSettingsTable(existingError)
        ? "系统设置数据表尚未初始化，请先执行 settings migration。"
        : "读取旧配置失败",
    };
  }

  const existing = normalizeRows(existingRows);
  const upsertRows = keys.map((key) => {
    const definition = SITE_SETTING_DEFINITIONS[key];
    return {
      setting_key: key,
      setting_value: serializeSettingValue(validation.values[key] as SettingValue),
      setting_type: definition.type,
      setting_group: definition.group,
      is_public: definition.isPublic,
      description: definition.description,
      updated_by: userId,
    };
  });

  const { error: upsertError } = await supabase.from("site_settings").upsert(upsertRows, { onConflict: "setting_key" });
  if (upsertError) return { ok: false as const, error: "保存系统设置失败" };

  const logRows = keys.map((key) => ({
    setting_key: key,
    old_value: serializeSettingValue(parseSettingValue(existing[key], SITE_SETTING_DEFINITIONS[key].type, SITE_SETTING_DEFINITIONS[key].defaultValue)),
    new_value: serializeSettingValue(validation.values[key] as SettingValue),
    updated_by: userId,
  }));

  const { error: logError } = await supabase.from("site_setting_logs").insert(logRows);
  if (logError) return { ok: false as const, error: "配置已保存，但审计记录写入失败" };

  return { ok: true as const };
}

export async function getPromotionSettings(_supabase?: SupabaseClient) {
  const result = await readPublicSettings();
  return {
    enabled: result.settings.promotion_enabled,
    commissionRate: result.settings.promotion_commission_rate,
    minWithdrawAmount: result.settings.promotion_min_withdraw_amount,
  };
}

export function getSettingDefinitionRows() {
  return SITE_SETTING_KEYS.map((key) => SITE_SETTING_DEFINITIONS[key]);
}