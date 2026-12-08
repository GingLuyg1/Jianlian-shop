import {
  DEFAULT_HOME_HERO_CAROUSEL_CONFIG,
  normalizeHomeHeroCarouselConfig,
  type HomeHeroCarouselConfig,
} from "@/lib/home-hero-carousel";

export type SettingType = "string" | "number" | "boolean" | "json";
export type SettingGroup = "basic" | "store" | "order" | "promotion" | "security";

export type SettingValue = string | number | boolean | Record<string, unknown> | null;

export type PublicAnnouncement = {
  id: string;
  title: string;
  content: string;
  announcement_type: "info" | "warning" | "success" | "important";
  placement: "global_top" | "home" | "checkout" | "account";
  starts_at: string | null;
  ends_at: string | null;
  sort_order: number;
};

export type PublicSiteSettings = {
  site_name: string;
  site_description: string;
  site_subtitle: string;
  site_status: string;
  support_telegram: string;
  support_email: string;
  support_hours: string;
  support_note: string;
  support_phone: string;
  support_contact: string;
  currency: string;
  timezone: string;
  default_language: string;
  default_locale: string;
  supported_locales: Record<string, unknown>;
  default_currency: string;
  currency_symbol: string;
  business_timezone: string;
  date_format: string;
  time_format: string;
  products_per_page: number;
  show_original_price: boolean;
  show_stock: boolean;
  show_sold_out_products: boolean;
  order_expire_minutes: number;
  default_order_note_hint: string;
  checkout_notice: string;
  maintenance_enabled: boolean;
  maintenance_message: string;
  top_announcement: string;
  promotion_enabled: boolean;
  promotion_commission_rate: number;
  promotion_min_withdraw_amount: number;
  home_hero_carousel_config: HomeHeroCarouselConfig;
};

export type PublicSettingsResponse = PublicSiteSettings & {
  announcements?: PublicAnnouncement[];
  usdt_display_rate?: number;
  usdt_rate_effective_date?: string;
  usdt_rate_source?: string;
};

export type AdminSiteSettings = PublicSiteSettings & {
  order_auto_cancel_minutes: number;
  allow_user_cancel_pending_order: boolean;
  order_no_prefix: string;
  promotion_available_order_status: string;
  require_email_verification: boolean;
  admin_action_confirm: boolean;
  login_failure_hint_strategy: string;
  telegram_notifications_enabled: boolean;
  telegram_chat_id: string;
  telegram_broadcast_chat_ids: string;
  telegram_low_stock_threshold: number;
  telegram_notify_new_order: boolean;
  telegram_notify_payment_success: boolean;
  telegram_notify_low_stock: boolean;
  telegram_notify_new_ticket: boolean;
  telegram_notify_refund: boolean;
  telegram_notify_admin_alerts: boolean;
  telegram_broadcast_announcements: boolean;
  telegram_ai_knowledge_base: string;
  telegram_group_captcha_enabled: boolean;
  telegram_group_anti_spam_enabled: boolean;
  telegram_ai_enabled: boolean;
  telegram_ai_private_enabled: boolean;
  telegram_ai_group_enabled: boolean;
  telegram_ai_model: string;
  telegram_ai_group_chat_ids: string;
  telegram_ai_group_cooldown_minutes: number;
  telegram_ai_daily_max_calls: number;
  telegram_group_call_admin_enabled: boolean;
  telegram_group_clean_service_msg_enabled: boolean;
  telegram_group_spam_keywords: string;
  telegram_group_fixed_replies: string;
  telegram_daily_report_enabled: boolean;
  telegram_daily_report_time: string;
  telegram_anomaly_monitor_enabled: boolean;
};

export type SiteSettingDefinition = {
  key: keyof AdminSiteSettings;
  type: SettingType;
  group: SettingGroup;
  isPublic: boolean;
  description: string;
  defaultValue: SettingValue;
};

export type SiteSettingLog = {
  id: string;
  setting_key: string;
  old_value: SettingValue;
  new_value: SettingValue;
  updated_by: string | null;
  updated_at: string;
};

export const DEFAULT_ANNOUNCEMENT =
  "请牢记域名 www.jianlian.shop，本站不提供任何中国大陆业务。网站出售的商品仅限个人或团体合法电商拓客使用，严禁用于违法犯罪活动。";

export const DEFAULT_SUPPORT_TELEGRAM = "https://t.me/Efiliil";
export const DEFAULT_SUPPORT_EMAIL = "Yac0000189@gmail.com";
export const DEFAULT_SUPPORT_HOURS = "12:00 - 24:00 (GMT+8)";
export const DEFAULT_SUPPORT_NOTE = "有问题均可留言，客服会在24小时内处理并留言。";

export const DEFAULT_SUPPORT_CONTACT =
  "Telegram：https://t.me/Efiliil\nEmail：Yac0000189@gmail.com\n工作时间：12:00 - 24:00 (GMT+8)\n有问题均可留言";

export const DEFAULT_MAINTENANCE_MESSAGE =
  "网站正在维护升级，请稍后再访问。管理员后台和健康检查保持可用。";

export const DEFAULT_CHECKOUT_NOTICE =
  "所有账号/卡密类商品请仔细核对说明，非商品问题不支持退换。售后期通常为商品发货后 24 小时内，请收到后第一时间检查。";

export const SITE_SETTING_DEFINITIONS = {
  site_name: { key: "site_name", type: "string", group: "basic", isPublic: true, description: "站点名称", defaultValue: "Jianlian" },
  site_description: { key: "site_description", type: "string", group: "basic", isPublic: true, description: "站点副标题与描述", defaultValue: "数字商品服务" },
  site_subtitle: { key: "site_subtitle", type: "string", group: "basic", isPublic: true, description: "站点副标题（兼容旧字段）", defaultValue: "数字商品服务" },
  site_status: { key: "site_status", type: "string", group: "basic", isPublic: true, description: "站点运行状态", defaultValue: "open" },
  support_telegram: { key: "support_telegram", type: "string", group: "basic", isPublic: true, description: "在线客服 Telegram 链接", defaultValue: DEFAULT_SUPPORT_TELEGRAM },
  support_email: { key: "support_email", type: "string", group: "basic", isPublic: true, description: "在线客服邮箱", defaultValue: DEFAULT_SUPPORT_EMAIL },
  support_hours: { key: "support_hours", type: "string", group: "basic", isPublic: true, description: "客服上班时间", defaultValue: DEFAULT_SUPPORT_HOURS },
  support_note: { key: "support_note", type: "string", group: "basic", isPublic: true, description: "客服弹窗底部说明", defaultValue: DEFAULT_SUPPORT_NOTE },
  support_phone: { key: "support_phone", type: "string", group: "basic", isPublic: true, description: "公开客服电话（已弃用）", defaultValue: "" },
  support_contact: { key: "support_contact", type: "string", group: "basic", isPublic: true, description: "客服联系方式（已弃用）", defaultValue: DEFAULT_SUPPORT_CONTACT },
  top_announcement: { key: "top_announcement", type: "string", group: "basic", isPublic: true, description: "全站顶部公告", defaultValue: DEFAULT_ANNOUNCEMENT },
  checkout_notice: { key: "checkout_notice", type: "string", group: "basic", isPublic: true, description: "Checkout 购买提醒", defaultValue: DEFAULT_CHECKOUT_NOTICE },
  maintenance_enabled: { key: "maintenance_enabled", type: "boolean", group: "basic", isPublic: true, description: "维护模式开关", defaultValue: false },
  maintenance_message: { key: "maintenance_message", type: "string", group: "basic", isPublic: true, description: "维护模式提示", defaultValue: DEFAULT_MAINTENANCE_MESSAGE },
  currency: { key: "currency", type: "string", group: "store", isPublic: true, description: "币种（兼容新字段）", defaultValue: "CNY" },
  default_currency: { key: "default_currency", type: "string", group: "store", isPublic: true, description: "默认币种", defaultValue: "CNY" },
  currency_symbol: { key: "currency_symbol", type: "string", group: "store", isPublic: true, description: "货币符号", defaultValue: "¥" },
  timezone: { key: "timezone", type: "string", group: "store", isPublic: true, description: "时区（兼容新字段）", defaultValue: "Asia/Shanghai" },
  business_timezone: { key: "business_timezone", type: "string", group: "store", isPublic: true, description: "业务时区", defaultValue: "Asia/Shanghai" },
  default_language: { key: "default_language", type: "string", group: "store", isPublic: true, description: "默认语言（兼容新字段）", defaultValue: "zh-CN" },
  default_locale: { key: "default_locale", type: "string", group: "store", isPublic: true, description: "默认语言", defaultValue: "zh-CN" },
  supported_locales: { key: "supported_locales", type: "json", group: "store", isPublic: true, description: "支持的语言", defaultValue: { values: ["zh-CN"] } },
  date_format: { key: "date_format", type: "string", group: "store", isPublic: true, description: "日期格式", defaultValue: "yyyy-MM-dd" },
  time_format: { key: "time_format", type: "string", group: "store", isPublic: true, description: "时间格式", defaultValue: "HH:mm:ss" },
  products_per_page: { key: "products_per_page", type: "number", group: "store", isPublic: true, description: "商品默认每页数量", defaultValue: 20 },
  show_original_price: { key: "show_original_price", type: "boolean", group: "store", isPublic: true, description: "是否显示原价", defaultValue: true },
  show_stock: { key: "show_stock", type: "boolean", group: "store", isPublic: true, description: "是否显示库存", defaultValue: true },
  show_sold_out_products: { key: "show_sold_out_products", type: "boolean", group: "store", isPublic: true, description: "是否展示售罄商品", defaultValue: true },
  home_hero_carousel_config: {
    key: "home_hero_carousel_config",
    type: "json",
    group: "store",
    isPublic: true,
    description: "首页顶部轮播图与展示比例配置",
    defaultValue: DEFAULT_HOME_HERO_CAROUSEL_CONFIG,
  },
  order_expire_minutes: { key: "order_expire_minutes", type: "number", group: "order", isPublic: true, description: "订单支付有效期（分钟）", defaultValue: 30 },
  order_auto_cancel_minutes: { key: "order_auto_cancel_minutes", type: "number", group: "order", isPublic: false, description: "订单自动取消时间（分钟）", defaultValue: 30 },
  allow_user_cancel_pending_order: { key: "allow_user_cancel_pending_order", type: "boolean", group: "order", isPublic: false, description: "是否允许用户取消待支付订单", defaultValue: true },
  order_no_prefix: { key: "order_no_prefix", type: "string", group: "order", isPublic: false, description: "订单编号前缀", defaultValue: "JL" },
  default_order_note_hint: { key: "default_order_note_hint", type: "string", group: "order", isPublic: true, description: "默认订单备注提示", defaultValue: "请填写必要的订单备注。" },
  promotion_enabled: { key: "promotion_enabled", type: "boolean", group: "promotion", isPublic: true, description: "推广功能是否启用", defaultValue: true },
  promotion_commission_rate: { key: "promotion_commission_rate", type: "number", group: "promotion", isPublic: true, description: "默认佣金比例", defaultValue: 0.03 },
  promotion_min_withdraw_amount: { key: "promotion_min_withdraw_amount", type: "number", group: "promotion", isPublic: true, description: "最低提现金额", defaultValue: 100 },
  promotion_available_order_status: { key: "promotion_available_order_status", type: "string", group: "promotion", isPublic: false, description: "佣金变为可用的订单状态", defaultValue: "completed" },
  require_email_verification: { key: "require_email_verification", type: "boolean", group: "security", isPublic: false, description: "是否要求邮箱验证", defaultValue: false },
  admin_action_confirm: { key: "admin_action_confirm", type: "boolean", group: "security", isPublic: false, description: "管理员危险操作二次确认", defaultValue: true },
  login_failure_hint_strategy: { key: "login_failure_hint_strategy", type: "string", group: "security", isPublic: false, description: "登录失败提示策略", defaultValue: "generic" },
  telegram_notifications_enabled: { key: "telegram_notifications_enabled", type: "boolean", group: "security", isPublic: false, description: "Telegram 机器人通知总开关", defaultValue: false },
  telegram_chat_id: { key: "telegram_chat_id", type: "string", group: "security", isPublic: false, description: "Telegram 管理员私密接收 Chat ID（个人号）", defaultValue: "" },
  telegram_broadcast_chat_ids: { key: "telegram_broadcast_chat_ids", type: "string", group: "security", isPublic: false, description: "Telegram 客户群组/频道公告广播目标 ID（逗号分隔）", defaultValue: "" },
  telegram_low_stock_threshold: { key: "telegram_low_stock_threshold", type: "number", group: "security", isPublic: false, description: "Telegram 库存不足告警阈值", defaultValue: 5 },
  telegram_notify_new_order: { key: "telegram_notify_new_order", type: "boolean", group: "security", isPublic: false, description: "Telegram 推送：新订单提醒", defaultValue: true },
  telegram_notify_payment_success: { key: "telegram_notify_payment_success", type: "boolean", group: "security", isPublic: false, description: "Telegram 推送：支付成功提醒", defaultValue: true },
  telegram_notify_low_stock: { key: "telegram_notify_low_stock", type: "boolean", group: "security", isPublic: false, description: "Telegram 推送：库存不足告警", defaultValue: true },
  telegram_notify_new_ticket: { key: "telegram_notify_new_ticket", type: "boolean", group: "security", isPublic: false, description: "Telegram 推送：新工单提醒", defaultValue: true },
  telegram_notify_refund: { key: "telegram_notify_refund", type: "boolean", group: "security", isPublic: false, description: "Telegram 推送：退款动态通知", defaultValue: true },
  telegram_notify_admin_alerts: { key: "telegram_notify_admin_alerts", type: "boolean", group: "security", isPublic: false, description: "Telegram 推送：管理员系统与安全告警（替代原管理员邮件）", defaultValue: true },
  telegram_broadcast_announcements: { key: "telegram_broadcast_announcements", type: "boolean", group: "security", isPublic: false, description: "Telegram 广播：公告变动自动发到客户群组/频道", defaultValue: true },
  telegram_ai_knowledge_base: { key: "telegram_ai_knowledge_base", type: "string", group: "security", isPublic: false, description: "Telegram AI 智能客服知识库与话术规则", defaultValue: "" },
  telegram_group_captcha_enabled: { key: "telegram_group_captcha_enabled", type: "boolean", group: "security", isPublic: false, description: "Telegram 交流群入群算术验证开关", defaultValue: true },
  telegram_group_anti_spam_enabled: { key: "telegram_group_anti_spam_enabled", type: "boolean", group: "security", isPublic: false, description: "Telegram 交流群防外链与垃圾广告拦截开关", defaultValue: true },
  telegram_ai_enabled: { key: "telegram_ai_enabled", type: "boolean", group: "security", isPublic: false, description: "Telegram AI 总开关", defaultValue: true },
  telegram_ai_private_enabled: { key: "telegram_ai_private_enabled", type: "boolean", group: "security", isPublic: false, description: "Telegram 站长私聊 AI 助理开关", defaultValue: true },
  telegram_ai_group_enabled: { key: "telegram_ai_group_enabled", type: "boolean", group: "security", isPublic: false, description: "Telegram 交流群智能客服开关", defaultValue: true },
  telegram_ai_model: { key: "telegram_ai_model", type: "string", group: "security", isPublic: false, description: "Telegram AI 使用模型名称", defaultValue: "gpt-5.6-sol" },
  telegram_ai_group_chat_ids: { key: "telegram_ai_group_chat_ids", type: "string", group: "security", isPublic: false, description: "Telegram 交流群启用智能客服与群管的群 ID 列表", defaultValue: "" },
  telegram_ai_group_cooldown_minutes: { key: "telegram_ai_group_cooldown_minutes", type: "number", group: "security", isPublic: false, description: "Telegram 交流群 AI 客服回复冷却时间（分钟）", defaultValue: 10 },
  telegram_ai_daily_max_calls: { key: "telegram_ai_daily_max_calls", type: "number", group: "security", isPublic: false, description: "Telegram AI 每日最大调用次数上限", defaultValue: 200 },
  telegram_group_call_admin_enabled: { key: "telegram_group_call_admin_enabled", type: "boolean", group: "security", isPublic: false, description: "Telegram 交流群呼叫管理员私信提醒开关", defaultValue: true },
  telegram_group_clean_service_msg_enabled: { key: "telegram_group_clean_service_msg_enabled", type: "boolean", group: "security", isPublic: false, description: "Telegram 交流群自动清理进退群系统提示开关", defaultValue: true },
  telegram_group_spam_keywords: { key: "telegram_group_spam_keywords", type: "string", group: "security", isPublic: false, description: "Telegram 交流群自定义广告违禁词（换行或逗号分隔）", defaultValue: "" },
  telegram_group_fixed_replies: { key: "telegram_group_fixed_replies", type: "string", group: "security", isPublic: false, description: "Telegram 交流群 0 消耗固定关键词自动回复规则", defaultValue: "" },
  telegram_daily_report_enabled: { key: "telegram_daily_report_enabled", type: "boolean", group: "security", isPublic: false, description: "Telegram 每日经营日报自动推送开关（0 AI 消耗）", defaultValue: true },
  telegram_daily_report_time: { key: "telegram_daily_report_time", type: "string", group: "security", isPublic: false, description: "Telegram 每日经营日报推送时间（北京时间 HH:mm）", defaultValue: "23:55" },
  telegram_anomaly_monitor_enabled: { key: "telegram_anomaly_monitor_enabled", type: "boolean", group: "security", isPublic: false, description: "Telegram 网站异常定时巡检与 AI 诊断提醒开关", defaultValue: true },
} as const satisfies Record<keyof AdminSiteSettings, SiteSettingDefinition>;

export const SITE_SETTING_KEYS = Object.keys(SITE_SETTING_DEFINITIONS) as Array<keyof AdminSiteSettings>;

export function parseSettingValue(value: unknown, type: SettingType, fallback: SettingValue) {
  const raw = value && typeof value === "object" && "value" in value ? (value as { value?: unknown }).value : value;
  if (raw === null || raw === undefined) return fallback;
  if (type === "number") {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  if (type === "boolean") {
    if (typeof raw === "boolean") return raw;
    if (raw === "true" || raw === "1") return true;
    if (raw === "false" || raw === "0") return false;
    return fallback;
  }
  if (type === "json") {
    if (typeof raw === "object") return raw as Record<string, unknown>;
    try {
      return JSON.parse(String(raw)) as Record<string, unknown>;
    } catch {
      return fallback;
    }
  }
  return String(raw);
}

export function serializeSettingValue(value: SettingValue) {
  return { value };
}

function applyAliases(parsed: Record<string, SettingValue>) {
  parsed.site_description = parsed.site_description || parsed.site_subtitle;
  parsed.site_subtitle = parsed.site_subtitle || parsed.site_description;
  parsed.support_telegram = parsed.support_telegram || DEFAULT_SUPPORT_TELEGRAM;
  parsed.support_email = parsed.support_email || DEFAULT_SUPPORT_EMAIL;
  parsed.support_hours = parsed.support_hours || DEFAULT_SUPPORT_HOURS;
  parsed.support_note = parsed.support_note || DEFAULT_SUPPORT_NOTE;
  parsed.currency = parsed.currency || parsed.default_currency;
  parsed.default_currency = parsed.default_currency || parsed.currency;
  parsed.timezone = parsed.timezone || parsed.business_timezone;
  parsed.business_timezone = parsed.business_timezone || parsed.timezone;
  parsed.default_language = parsed.default_language || parsed.default_locale;
  parsed.default_locale = parsed.default_locale || parsed.default_language;
  parsed.order_expire_minutes = Number(parsed.order_expire_minutes || parsed.order_auto_cancel_minutes || 30);
  parsed.order_auto_cancel_minutes = Number(parsed.order_auto_cancel_minutes || parsed.order_expire_minutes || 30);
  parsed.maintenance_enabled = Boolean(parsed.maintenance_enabled) || parsed.site_status === "maintenance";
  parsed.home_hero_carousel_config = normalizeHomeHeroCarouselConfig(parsed.home_hero_carousel_config);
  return parsed;
}

export function parseSettings(values: Partial<Record<keyof AdminSiteSettings, unknown>>, includePrivate = true) {
  const parsed: Record<string, SettingValue> = {};
  SITE_SETTING_KEYS.forEach((key) => {
    const definition = SITE_SETTING_DEFINITIONS[key];
    if (!includePrivate && !definition.isPublic) return;
    parsed[key] = parseSettingValue(values[key], definition.type, definition.defaultValue);
  });
  return applyAliases(parsed) as AdminSiteSettings;
}

export const DEFAULT_PUBLIC_SETTINGS = parseSettings({}, false) as PublicSiteSettings;
export const DEFAULT_ADMIN_SETTINGS = parseSettings({}, true);
