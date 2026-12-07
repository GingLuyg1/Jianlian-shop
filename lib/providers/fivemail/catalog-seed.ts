/**
 * 5mail.io 原生 Gmail API 接码项目基准目录
 * - 分类精简为 4 大业务类 + 全部项目（去除多余「万能通用/成品号」Tab）
 * - 内置行业黑话 / 小名 / 英文缩写 aliases，支持秒搜（如 哈基米 / Ins / fb / 纸飞机 / 奈飞 / 龟壳 等）
 * - 所有售价统一由 `computeFivemailRetailPrice` 计算：Instagram 维持原价（+0 U），其余 +0.01 U
 */

export type FivemailServiceCategory = "ai" | "social" | "commerce" | "cloud";

export type FivemailCatalogSeedItem = {
  code: string;
  name: string;
  category: FivemailServiceCategory;
  badge: string;
  description: string;
  abbr: string;
  color: string;
  upstreamPriceUsd: number;
  aliases: string[];
  isHot?: boolean;
  sortOrder: number;
};

export const FIVEMAIL_CATEGORIES: ReadonlyArray<{
  id: "all" | FivemailServiceCategory;
  label: string;
}> = [
  { id: "all", label: "全部项目" },
  { id: "ai", label: "AI 人工智能" },
  { id: "social", label: "社媒 / 账号" },
  { id: "commerce", label: "电商 / 支付 / 流媒体" },
  { id: "cloud", label: "云服务 / 开发" },
];

export const FIVEMAIL_CATALOG_SEED: ReadonlyArray<FivemailCatalogSeedItem> = [
  { code: "chatgpt", name: "ChatGPT / OpenAI", category: "ai", badge: "热门", description: "支持 OpenAI / ChatGPT 注册与登录邮箱验证码", abbr: "GPT", color: "#10a37f", upstreamPriceUsd: 0.045, aliases: ["gpt", "oai", "openai", "茶几", "绿茶", "人工智能", "ai"], isHot: true, sortOrder: 10 },
  { code: "claude", name: "Claude (Anthropic)", category: "ai", badge: "热门", description: "Anthropic Claude 账号验证专用原生 Gmail", abbr: "CL", color: "#d97706", upstreamPriceUsd: 0.045, aliases: ["cl", "克劳德", "小克", "anthropic", "c站", "ai"], isHot: true, sortOrder: 20 },
  { code: "gemini", name: "Gemini / Google AI", category: "ai", badge: "热门", description: "Google Gemini / AI Studio 邮箱验证码直收", abbr: "GM", color: "#2563eb", upstreamPriceUsd: 0.045, aliases: ["哈基米", "哈吉米", "双子座", "谷歌", "google", "aistudio", "ai"], isHot: true, sortOrder: 25 },
  { code: "cursor", name: "Cursor AI IDE", category: "ai", badge: "开发者", description: "Cursor 编程助手邮箱验证码极速直收", abbr: "CU", color: "#1e293b", upstreamPriceUsd: 0.045, aliases: ["cu", "光标", "编程", "ide"], isHot: true, sortOrder: 30 },
  { code: "perplexity", name: "Perplexity AI", category: "ai", badge: "AI", description: "Perplexity 账号注册 / 登录验证", abbr: "PX", color: "#0284c7", upstreamPriceUsd: 0.045, aliases: ["px", "pplx", "p站ai", "ai搜索"], isHot: true, sortOrder: 40 },
  { code: "grok", name: "Grok / xAI", category: "ai", badge: "AI", description: "xAI / Grok 专用验证码收信", abbr: "GK", color: "#0f172a", upstreamPriceUsd: 0.045, aliases: ["gk", "xai", "马斯克", "老马"], isHot: true, sortOrder: 50 },
  { code: "openrouter", name: "OpenRouter", category: "ai", badge: "API", description: "OpenRouter 开发者账号验证", abbr: "OR", color: "#6366f1", upstreamPriceUsd: 0.045, aliases: ["or", "中转", "api聚合"], sortOrder: 60 },
  { code: "manus", name: "Manus.im", category: "ai", badge: "AI", description: "Manus AI 平台邮件验证码", abbr: "MN", color: "#4338ca", upstreamPriceUsd: 0.045, aliases: ["mn", "马努斯", "agent"], sortOrder: 70 },
  { code: "windsurf", name: "Devin / Windsurf", category: "ai", badge: "开发者", description: "Windsurf / Codeium / Devin AI 接码", abbr: "WS", color: "#0d9488", upstreamPriceUsd: 0.045, aliases: ["ws", "codeium", "devin", "冲浪"], sortOrder: 80 },
  { code: "midjourney", name: "Midjourney", category: "ai", badge: "AI", description: "Midjourney 绘图账号邮箱验证", abbr: "MJ", color: "#1d4ed8", upstreamPriceUsd: 0.045, aliases: ["mj", "画图", "ai绘画"], sortOrder: 90 },
  { code: "poe", name: "Poe.com (Quora)", category: "ai", badge: "AI", description: "Poe AI 聚合平台邮箱验证", abbr: "PO", color: "#7c3aed", upstreamPriceUsd: 0.045, aliases: ["poe", "quora"], sortOrder: 100 },
  { code: "huggingface", name: "Hugging Face", category: "ai", badge: "开发者", description: "Hugging Face 开源模型平台验证", abbr: "HF", color: "#ca8a04", upstreamPriceUsd: 0.045, aliases: ["hf", "抱脸", "抱脸网"], sortOrder: 110 },
  { code: "deepseek", name: "DeepSeek", category: "ai", badge: "AI", description: "DeepSeek 国际版邮箱验证码", abbr: "DS", color: "#2563eb", upstreamPriceUsd: 0.045, aliases: ["ds", "深度求索", "鲸鱼"], sortOrder: 120 },

  { code: "instagram", name: "Instagram (Ins)", category: "social", badge: "精选", description: "Instagram 原生 Gmail 高通过率接码专用通道", abbr: "IG", color: "#e1306c", upstreamPriceUsd: 0.05, aliases: ["ins", "ig", "照片墙", "因斯", "社媒"], isHot: true, sortOrder: 130 },
  { code: "telegram", name: "Telegram", category: "social", badge: "热门", description: "Telegram 邮箱验证码与安全登录收信", abbr: "TG", color: "#229ed9", upstreamPriceUsd: 0.045, aliases: ["tg", "电报", "纸飞机", "飞机", "小飞机"], isHot: true, sortOrder: 140 },
  { code: "twitter", name: "X (Twitter)", category: "social", badge: "社媒", description: "X / Twitter 注册与风控解封邮箱验证", abbr: "X", color: "#111827", upstreamPriceUsd: 0.045, aliases: ["x", "tw", "推特", "蓝鸟", "小蓝鸟", "推"], isHot: true, sortOrder: 150 },
  { code: "tiktok", name: "TikTok", category: "social", badge: "社媒", description: "TikTok 国际版账号邮箱接码", abbr: "TK", color: "#111827", upstreamPriceUsd: 0.045, aliases: ["tk", "tt", "国际抖音", "海外抖音", "抖音国际"], isHot: true, sortOrder: 160 },
  { code: "discord", name: "Discord", category: "social", badge: "社媒", description: "Discord 社区账号注册邮箱验证", abbr: "DC", color: "#5865f2", upstreamPriceUsd: 0.045, aliases: ["dc", "迪斯科", "大c"], sortOrder: 170 },
  { code: "facebook", name: "Facebook / Meta", category: "social", badge: "社媒", description: "Facebook / Meta 账号邮件核验", abbr: "FB", color: "#1877f2", upstreamPriceUsd: 0.045, aliases: ["fb", "脸书", "非死不可", "扎克伯格", "meta"], sortOrder: 180 },
  { code: "reddit", name: "Reddit", category: "social", badge: "社媒", description: "Reddit 论坛账号邮箱确认", abbr: "RD", color: "#ff4500", upstreamPriceUsd: 0.045, aliases: ["rd", "红迪", "美国贴吧"], sortOrder: 190 },
  { code: "linkedin", name: "LinkedIn", category: "social", badge: "职场", description: "LinkedIn 国际版注册邮箱验证", abbr: "IN", color: "#0a66c2", upstreamPriceUsd: 0.045, aliases: ["领英", "职场"], sortOrder: 200 },
  { code: "snapchat", name: "Snapchat", category: "social", badge: "社媒", description: "Snapchat 邮箱验证通道", abbr: "SC", color: "#eab308", upstreamPriceUsd: 0.045, aliases: ["sc", "色拉布", "小幽灵"], sortOrder: 210 },
  { code: "threads", name: "Threads", category: "social", badge: "社媒", description: "Meta Threads 邮箱验证收信", abbr: "TH", color: "#18181b", upstreamPriceUsd: 0.045, aliases: ["th", "串", "脆", "meta"], sortOrder: 220 },

  { code: "apple", name: "Apple / iCloud", category: "commerce", badge: "热门", description: "Apple ID / App Store 邮箱验证专用", abbr: "AP", color: "#334155", upstreamPriceUsd: 0.045, aliases: ["苹果", "果子", "小火箭id", "美区id", "appleid", "ios", "icloud"], isHot: true, sortOrder: 230 },
  { code: "amazon", name: "Amazon", category: "commerce", badge: "电商", description: "Amazon 亚马逊各站点注册与验证", abbr: "AM", color: "#f59e0b", upstreamPriceUsd: 0.045, aliases: ["amz", "亚马逊", "美亚", "日亚", "英亚"], sortOrder: 240 },
  { code: "ebay", name: "eBay", category: "commerce", badge: "电商", description: "eBay 账号注册与安全验证", abbr: "EB", color: "#dc2626", upstreamPriceUsd: 0.045, aliases: ["易贝", "海淘"], sortOrder: 250 },
  { code: "netflix", name: "Netflix", category: "commerce", badge: "流媒体", description: "Netflix 账号验证与同户设备码收信", abbr: "NF", color: "#e50914", upstreamPriceUsd: 0.045, aliases: ["nf", "奈飞", "网飞", "奶飞"], sortOrder: 260 },
  { code: "spotify", name: "Spotify", category: "commerce", badge: "流媒体", description: "Spotify 国际区账号邮箱验证", abbr: "SP", color: "#1db954", upstreamPriceUsd: 0.045, aliases: ["sp", "声田", "绿标音乐"], sortOrder: 270 },
  { code: "steam", name: "Steam", category: "commerce", badge: "游戏", description: "Steam 令牌与新账号邮箱验证", abbr: "ST", color: "#1e3a5f", upstreamPriceUsd: 0.045, aliases: ["st", "蒸汽", "g胖", "游戏"], sortOrder: 280 },
  { code: "paypal", name: "PayPal", category: "commerce", badge: "支付", description: "PayPal 海外账号邮箱确认", abbr: "PP", color: "#003087", upstreamPriceUsd: 0.045, aliases: ["pp", "贝宝", "美区pp"], sortOrder: 290 },
  { code: "shopify", name: "Shopify", category: "commerce", badge: "电商", description: "Shopify 独立站与开发者邮箱验证", abbr: "SH", color: "#16a34a", upstreamPriceUsd: 0.045, aliases: ["独立站", "虾皮飞"], sortOrder: 300 },
  { code: "temu", name: "Temu", category: "commerce", badge: "电商", description: "Temu 海外买家/卖家邮箱验证", abbr: "TM", color: "#ea580c", upstreamPriceUsd: 0.045, aliases: ["拼多多海外", "海外拼多多", "跨境"], sortOrder: 310 },
  { code: "shein", name: "SHEIN", category: "commerce", badge: "电商", description: "SHEIN 国际站注册验证", abbr: "SN", color: "#18181b", upstreamPriceUsd: 0.045, aliases: ["希音", "跨境"], sortOrder: 320 },

  { code: "aws", name: "AWS (Amazon Web Services)", category: "cloud", badge: "云服务", description: "AWS 云账号注册与根邮箱验证", abbr: "AW", color: "#ea580c", upstreamPriceUsd: 0.045, aliases: ["亚马逊云", "云计算", "vps", "服务器"], sortOrder: 330 },
  { code: "github", name: "GitHub", category: "cloud", badge: "开发者", description: "GitHub 开发者账号注册与设备验证", abbr: "GH", color: "#111827", upstreamPriceUsd: 0.045, aliases: ["gh", "git", "代码托管", "开源"], sortOrder: 340 },
  { code: "cloudflare", name: "Cloudflare", category: "cloud", badge: "云服务", description: "Cloudflare 账号邮箱验证", abbr: "CF", color: "#f97316", upstreamPriceUsd: 0.045, aliases: ["cf", "大善人", "赛博菩萨", "cdn"], sortOrder: 350 },
  { code: "vercel", name: "Vercel", category: "cloud", badge: "开发者", description: "Vercel 托管平台登录验证", abbr: "VC", color: "#09090b", upstreamPriceUsd: 0.045, aliases: ["vc", "前端部署", "nextjs"], sortOrder: 360 },
  { code: "supabase", name: "Supabase", category: "cloud", badge: "开发者", description: "Supabase 账号注册邮箱验证", abbr: "SB", color: "#10b981", upstreamPriceUsd: 0.045, aliases: ["sb", "数据库", "pg"], sortOrder: 370 },
  { code: "digitalocean", name: "DigitalOcean", category: "cloud", badge: "云服务", description: "DigitalOcean 云主机注册验证", abbr: "DO", color: "#0080ff", upstreamPriceUsd: 0.045, aliases: ["do", "数字海洋", "vps"], sortOrder: 380 },
  { code: "oracle", name: "Oracle Cloud", category: "cloud", badge: "云服务", description: "甲骨文云注册邮箱验证", abbr: "OC", color: "#dc2626", upstreamPriceUsd: 0.045, aliases: ["甲骨文", "龟壳", "免费vps", "oci"], sortOrder: 390 },
  { code: "azure", name: "Microsoft / Azure", category: "cloud", badge: "云服务", description: "微软账号与 Azure 邮箱验证", abbr: "AZ", color: "#0078d4", upstreamPriceUsd: 0.045, aliases: ["微软", "巨硬", "ms", "az", "微云"], sortOrder: 400 },
  { code: "notion", name: "Notion", category: "cloud", badge: "办公", description: "Notion 团队/个人工作区登录码", abbr: "NT", color: "#18181b", upstreamPriceUsd: 0.045, aliases: ["笔记", "文档"], sortOrder: 410 },
  { code: "figma", name: "Figma", category: "cloud", badge: "设计", description: "Figma 设计平台注册验证", abbr: "FG", color: "#9333ea", upstreamPriceUsd: 0.045, aliases: ["ui设计", "原型"], sortOrder: 420 },

  { code: "anymail", name: "AnyMail 通用任何邮件", category: "cloud", badge: "全平台通用", description: "不限平台，支持接收任意网站发往该原生 Gmail 的验证码邮件", abbr: "ALL", color: "#df7334", upstreamPriceUsd: 0.14, aliases: ["万能", "通用", "任意", "全平台", "all", "不限"], isHot: true, sortOrder: 500 },
];

export function matchesFivemailSearch(
  item: { code: string; name: string; description?: string; aliases?: string[] },
  rawQuery: string
): boolean {
  const q = String(rawQuery ?? "").trim().toLowerCase();
  if (!q) return true;
  const tokens = q.split(/\s+/).filter(Boolean);
  const haystack = [
    item.code,
    item.name,
    item.description ?? "",
    ...(item.aliases ?? []),
  ]
    .join(" ")
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}
