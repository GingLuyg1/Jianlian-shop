/**
 * 5mail.io 原生 Gmail API 接码项目基准目录（全量 134 项真实 g_api_* 产品代码）
 * - 所有 code 均与 5mail.io 上游 /api/code/email?productCode=... 严格一一对应
 * - 分类精简为 4 大业务类 + 全部项目（去除多余「万能通用/成品号」Tab）
 * - 内置行业黑话 / 小名 / 英文缩写 aliases，支持秒搜（如 哈基米 / Ins / fb / 纸飞机 / 奈飞 等）
 * - 所有售价统一由 `computeFivemailRetailPrice` 计算：Instagram (g_api_instagram) 维持原价（+0 U），其余 +0.01 U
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

const CURATED_ITEMS: ReadonlyArray<FivemailCatalogSeedItem> = [
  // ===== AI 人工智能（热门精选） =====
  { code: "g_api_chatgpt", name: "ChatGPT / OpenAI", category: "ai", badge: "热门", description: "支持 OpenAI / ChatGPT 注册与登录邮箱验证码", abbr: "GPT", color: "#10a37f", upstreamPriceUsd: 0.04, aliases: ["chatgpt", "gpt", "oai", "openai", "茶几", "绿茶", "人工智能", "ai"], isHot: true, sortOrder: 10 },
  { code: "g_api_claude", name: "Claude (Anthropic)", category: "ai", badge: "热门", description: "Anthropic Claude 账号验证专用原生 Gmail", abbr: "CL", color: "#d97706", upstreamPriceUsd: 0.04, aliases: ["claude", "cl", "克劳德", "小克", "anthropic", "c站", "ai"], isHot: true, sortOrder: 20 },
  { code: "g_api_cursor", name: "Cursor AI IDE", category: "ai", badge: "开发者", description: "Cursor 编程助手邮箱验证码极速直收", abbr: "CU", color: "#1e293b", upstreamPriceUsd: 0.04, aliases: ["cursor", "cu", "光标", "编程", "ide"], isHot: true, sortOrder: 30 },
  { code: "g_api_perplexity", name: "Perplexity AI", category: "ai", badge: "AI", description: "Perplexity 账号注册 / 登录验证", abbr: "PX", color: "#0284c7", upstreamPriceUsd: 0.04, aliases: ["perplexity", "px", "pplx", "p站ai", "ai搜索"], isHot: true, sortOrder: 40 },
  { code: "g_api_xai", name: "Grok / xAI", category: "ai", badge: "AI", description: "xAI / Grok 专用验证码收信", abbr: "GK", color: "#0f172a", upstreamPriceUsd: 0.04, aliases: ["grok", "gk", "xai", "马斯克", "老马"], isHot: true, sortOrder: 50 },
  { code: "g_api_openrouter", name: "OpenRouter", category: "ai", badge: "API", description: "OpenRouter 开发者账号验证", abbr: "OR", color: "#6366f1", upstreamPriceUsd: 0.04, aliases: ["openrouter", "or", "中转", "api聚合"], isHot: true, sortOrder: 60 },
  { code: "g_api_manus", name: "Manus.im", category: "ai", badge: "AI", description: "Manus AI 平台邮件验证码", abbr: "MN", color: "#4338ca", upstreamPriceUsd: 0.04, aliases: ["manus", "mn", "马努斯", "agent"], isHot: true, sortOrder: 70 },
  { code: "g_api_devin", name: "Devin / Windsurf", category: "ai", badge: "开发者", description: "Windsurf / Codeium / Devin AI 接码", abbr: "WS", color: "#0d9488", upstreamPriceUsd: 0.04, aliases: ["devin", "windsurf", "ws", "codeium", "冲浪"], isHot: true, sortOrder: 80 },
  { code: "g_api_klingai", name: "KlingAI 可灵", category: "ai", badge: "AI视频", description: "Kling AI 国际版账号注册邮箱验证", abbr: "KL", color: "#7c3aed", upstreamPriceUsd: 0.04, aliases: ["klingai", "kling", "可灵", "快手ai", "ai视频"], sortOrder: 90 },
  { code: "g_api_elevenlabs", name: "ElevenLabs", category: "ai", badge: "AI语音", description: "ElevenLabs AI 配音平台邮箱验证码", abbr: "11", color: "#111827", upstreamPriceUsd: 0.04, aliases: ["elevenlabs", "11labs", "语音", "配音"], sortOrder: 95 },
  { code: "g_api_lovabledev", name: "Lovable.dev", category: "ai", badge: "AI开发", description: "Lovable AI 全栈开发平台邮箱验证", abbr: "LV", color: "#ec4899", upstreamPriceUsd: 0.04, aliases: ["lovable", "lovable.dev", "ai建站"], sortOrder: 100 },
  { code: "g_api_genspark", name: "Genspark.ai", category: "ai", badge: "AI", description: "Genspark AI 搜索与 Agent 账号验证", abbr: "GS", color: "#2563eb", upstreamPriceUsd: 0.04, aliases: ["genspark", "ai搜索"], sortOrder: 105 },
  { code: "g_api_vidu", name: "Vidu.com", category: "ai", badge: "AI视频", description: "Vidu AI 视频生成平台邮箱验证", abbr: "VD", color: "#4f46e5", upstreamPriceUsd: 0.04, aliases: ["vidu", "ai视频"], sortOrder: 110 },
  { code: "g_api_pixverse", name: "PixVerse.ai", category: "ai", badge: "AI视频", description: "PixVerse AI 视频创作账号验证", abbr: "PV", color: "#9333ea", upstreamPriceUsd: 0.04, aliases: ["pixverse", "ai视频"], sortOrder: 115 },
  { code: "g_api_fireworks", name: "Fireworks.ai", category: "ai", badge: "API", description: "Fireworks AI 推理 API 平台邮箱验证", abbr: "FW", color: "#ea580c", upstreamPriceUsd: 0.04, aliases: ["fireworks", "fireworks.ai", "推理api"], sortOrder: 120 },

  // ===== 社媒 / 账号（热门精选） =====
  { code: "g_api_telegram", name: "Telegram", category: "social", badge: "热门", description: "Telegram 邮箱验证码与安全登录收信", abbr: "TG", color: "#229ed9", upstreamPriceUsd: 0.025, aliases: ["telegram", "tg", "电报", "纸飞机", "飞机", "小飞机"], isHot: true, sortOrder: 130 },
  { code: "g_api_instagram", name: "Instagram (Ins)", category: "social", badge: "原价精选", description: "Instagram 原生 Gmail 高通过率接码专用通道", abbr: "IG", color: "#e1306c", upstreamPriceUsd: 0.05, aliases: ["instagram", "ins", "ig", "照片墙", "因斯", "社媒"], isHot: true, sortOrder: 140 },
  { code: "g_api_x", name: "X (Twitter)", category: "social", badge: "社媒", description: "X / Twitter 注册与风控解封邮箱验证", abbr: "X", color: "#111827", upstreamPriceUsd: 0.04, aliases: ["x", "twitter", "tw", "推特", "蓝鸟", "小蓝鸟", "推"], isHot: true, sortOrder: 150 },
  { code: "g_api_tiktok", name: "TikTok", category: "social", badge: "社媒", description: "TikTok 国际版账号邮箱接码", abbr: "TK", color: "#111827", upstreamPriceUsd: 0.04, aliases: ["tiktok", "tk", "tt", "国际抖音", "海外抖音", "抖音国际"], isHot: true, sortOrder: 160 },
  { code: "g_api_discord", name: "Discord", category: "social", badge: "社媒", description: "Discord 社区账号注册邮箱验证", abbr: "DC", color: "#5865f2", upstreamPriceUsd: 0.04, aliases: ["discord", "dc", "迪斯科", "大c"], isHot: true, sortOrder: 170 },
  { code: "g_api_facebook", name: "Facebook / Meta", category: "social", badge: "社媒", description: "Facebook / Meta 账号邮件核验", abbr: "FB", color: "#1877f2", upstreamPriceUsd: 0.05, aliases: ["facebook", "fb", "脸书", "非死不可", "扎克伯格", "meta"], sortOrder: 180 },
  { code: "g_api_reddit", name: "Reddit", category: "social", badge: "社媒", description: "Reddit 论坛账号邮箱确认", abbr: "RD", color: "#ff4500", upstreamPriceUsd: 0.04, aliases: ["reddit", "rd", "红迪", "美国贴吧"], sortOrder: 190 },
  { code: "g_api_linkedin", name: "LinkedIn", category: "social", badge: "职场", description: "LinkedIn 国际版注册邮箱验证", abbr: "IN", color: "#0a66c2", upstreamPriceUsd: 0.04, aliases: ["linkedin", "领英", "职场"], sortOrder: 200 },
  { code: "g_api_snapchat", name: "Snapchat", category: "social", badge: "社媒", description: "Snapchat 邮箱验证通道", abbr: "SC", color: "#eab308", upstreamPriceUsd: 0.04, aliases: ["snapchat", "sc", "色拉布", "小幽灵"], sortOrder: 210 },
  { code: "g_api_whatsapp", name: "WhatsApp", category: "social", badge: "社媒", description: "WhatsApp 账号绑定与邮箱验证收信", abbr: "WA", color: "#16a34a", upstreamPriceUsd: 0.04, aliases: ["whatsapp", "wa", "绿泡泡海外", "瓦茨"], sortOrder: 215 },
  { code: "g_api_kakao", name: "KakaoTalk", category: "social", badge: "社媒", description: "Kakao 韩国账号注册邮箱验证", abbr: "KK", color: "#ca8a04", upstreamPriceUsd: 0.04, aliases: ["kakao", "kakaotalk", "韩国社交"], sortOrder: 220 },
  { code: "g_api_capcut", name: "CapCut", category: "social", badge: "创作", description: "CapCut 剪映国际版账号邮箱验证", abbr: "CC", color: "#18181b", upstreamPriceUsd: 0.04, aliases: ["capcut", "剪映国际", "海外剪映"], sortOrder: 225 },

  // ===== 电商 / 支付 / 流媒体（热门精选） =====
  { code: "g_api_apple", name: "Apple / iCloud", category: "commerce", badge: "热门", description: "Apple ID / App Store 邮箱验证专用", abbr: "AP", color: "#334155", upstreamPriceUsd: 0.06, aliases: ["apple", "苹果", "果子", "小火箭id", "美区id", "appleid", "ios", "icloud"], isHot: true, sortOrder: 230 },
  { code: "g_api_amazon", name: "Amazon", category: "commerce", badge: "电商", description: "Amazon 亚马逊各站点注册与验证", abbr: "AM", color: "#f59e0b", upstreamPriceUsd: 0.04, aliases: ["amazon", "amz", "亚马逊", "美亚", "日亚", "英亚"], isHot: true, sortOrder: 240 },
  { code: "g_api_netflix", name: "Netflix", category: "commerce", badge: "流媒体", description: "Netflix 账号验证与同户设备码收信", abbr: "NF", color: "#e50914", upstreamPriceUsd: 0.04, aliases: ["netflix", "nf", "奈飞", "网飞", "奶飞"], isHot: true, sortOrder: 250 },
  { code: "g_api_paypal", name: "PayPal", category: "commerce", badge: "支付", description: "PayPal 海外账号邮箱确认", abbr: "PP", color: "#003087", upstreamPriceUsd: 0.04, aliases: ["paypal", "pp", "贝宝", "美区pp"], sortOrder: 260 },
  { code: "g_api_bybit", name: "Bybit", category: "commerce", badge: "交易", description: "Bybit 国际站账号注册与安全验证", abbr: "BB", color: "#d97706", upstreamPriceUsd: 0.04, aliases: ["bybit", "交易所"], sortOrder: 265 },
  { code: "g_api_walmart", name: "Walmart", category: "commerce", badge: "电商", description: "Walmart 沃尔玛海外商城账号验证", abbr: "WM", color: "#0284c7", upstreamPriceUsd: 0.04, aliases: ["walmart", "沃尔玛", "海淘"], sortOrder: 270 },
  { code: "g_api_etsy", name: "Etsy", category: "commerce", badge: "电商", description: "Etsy 跨境手工艺电商平台注册验证", abbr: "ET", color: "#ea580c", upstreamPriceUsd: 0.04, aliases: ["etsy", "跨境电商"], sortOrder: 275 },
  { code: "g_api_uber", name: "Uber", category: "commerce", badge: "出行", description: "Uber 海外出行与 Uber Eats 邮箱验证", abbr: "UB", color: "#111827", upstreamPriceUsd: 0.04, aliases: ["uber", "优步"], sortOrder: 280 },
  { code: "g_api_mercari", name: "Mercari", category: "commerce", badge: "电商", description: "Mercari 煤炉日美二手电商邮箱验证", abbr: "MC", color: "#ef4444", upstreamPriceUsd: 0.04, aliases: ["mercari", "煤炉", "日淘"], sortOrder: 285 },
  { code: "g_api_vinted", name: "Vinted (Gmail+OTP+Login)", category: "commerce", badge: "电商专享", description: "Vinted 欧洲二手平台含登录 API 专用", abbr: "VT", color: "#0d9488", upstreamPriceUsd: 0.15, aliases: ["vinted", "欧洲二手"], sortOrder: 290 },

  // ===== 云服务 / 开发（热门精选） =====
  { code: "g_api_github", name: "GitHub", category: "cloud", badge: "开发者", description: "GitHub 开发者账号注册与设备验证", abbr: "GH", color: "#111827", upstreamPriceUsd: 0.04, aliases: ["github", "gh", "git", "代码托管", "开源"], isHot: true, sortOrder: 300 },
  { code: "g_api_microsoft", name: "Microsoft / Azure", category: "cloud", badge: "云服务", description: "微软账号与 Azure 邮箱验证", abbr: "MS", color: "#0078d4", upstreamPriceUsd: 0.04, aliases: ["microsoft", "azure", "微软", "巨硬", "ms", "az", "微云"], isHot: true, sortOrder: 310 },
  { code: "g_api_vercel", name: "Vercel", category: "cloud", badge: "开发者", description: "Vercel 托管平台登录验证", abbr: "VC", color: "#09090b", upstreamPriceUsd: 0.04, aliases: ["vercel", "vc", "前端部署", "nextjs"], sortOrder: 320 },
  { code: "g_api_aws", name: "AWS (Amazon Web Services)", category: "cloud", badge: "云服务", description: "AWS 云账号注册与根邮箱验证", abbr: "AW", color: "#ea580c", upstreamPriceUsd: 0.04, aliases: ["aws", "亚马逊云", "云计算", "vps", "服务器"], sortOrder: 330 },
  { code: "g_api_linode", name: "Linode (Akamai)", category: "cloud", badge: "云服务", description: "Linode / Akamai 云主机账号验证", abbr: "LN", color: "#16a34a", upstreamPriceUsd: 0.04, aliases: ["linode", "akamai", "vps", "云主机"], sortOrder: 340 },
  { code: "g_api_twilio", name: "Twilio", category: "cloud", badge: "开发者", description: "Twilio 云通信 API 平台邮箱验证", abbr: "TW", color: "#dc2626", upstreamPriceUsd: 0.04, aliases: ["twilio", "短信api", "云通信"], sortOrder: 345 },
  { code: "g_api_adobe", name: "Adobe", category: "cloud", badge: "设计", description: "Adobe Creative Cloud 账号邮箱验证", abbr: "AD", color: "#dc2626", upstreamPriceUsd: 0.04, aliases: ["adobe", "ps", "创意云"], sortOrder: 350 },
  { code: "g_api_zoomus", name: "Zoom.us", category: "cloud", badge: "办公", description: "Zoom 国际会议账号注册邮箱验证", abbr: "ZM", color: "#2563eb", upstreamPriceUsd: 0.04, aliases: ["zoom", "zoom.us", "会议"], sortOrder: 355 },

  // ===== 万能通用通道（支持不在独立列表中的平台，如 Gemini 等） =====
  { code: "g_api_mail", name: "AnyMail 通用任何邮件", category: "cloud", badge: "全平台通用", description: "不限平台（不含上方独立专属列表项目），支持接收 Gemini / Midjourney / DeepSeek 等任意网站验证码", abbr: "ALL", color: "#df7334", upstreamPriceUsd: 0.12, aliases: ["anymail", "哈基米", "哈吉米", "gemini", "双子座", "midjourney", "deepseek", "cloudflare", "supabase", "万能", "通用", "任意", "全平台", "all", "不限"], isHot: true, sortOrder: 360 },
  { code: "g_api_custom", name: "Custom Services 定制项目", category: "cloud", badge: "定制", description: "5mail 定制接码服务通道", abbr: "CS", color: "#64748b", upstreamPriceUsd: 0.04, aliases: ["custom", "定制", "定制服务"], sortOrder: 365 },
];

type RawLongTailTuple = readonly [
  code: string,
  name: string,
  category: FivemailServiceCategory,
  upstreamPriceUsd: number,
  badge?: string,
  aliases?: string[]
];

const LONG_TAIL_ITEMS: ReadonlyArray<RawLongTailTuple> = [
  // AI / 创作 / Agent 平台
  ["g_api_storvia", "Storvia.ai", "ai", 0.04, "AI", ["storvia"]],
  ["g_api_veryai", "Veryai", "ai", 0.04, "AI", ["veryai"]],
  ["g_api_flova", "Flova AI", "ai", 0.04, "AI", ["flova"]],
  ["g_api_hilight", "Hilight.ai", "ai", 0.04, "AI", ["hilight"]],
  ["g_api_runninghub", "RunningHub.ai", "ai", 0.04, "AI", ["runninghub"]],
  ["g_api_beeaicloud", "BeeAICloud", "ai", 0.04, "AI", ["beeaicloud"]],
  ["g_api_openart", "OpenArt", "ai", 0.04, "AI绘图", ["openart"]],
  ["g_api_onsoloai", "Onsolo.ai", "ai", 0.04, "AI", ["onsolo"]],
  ["g_api_rubiiai", "Rubii.ai", "ai", 0.04, "AI", ["rubii"]],
  ["g_api_youart", "YouArt", "ai", 0.04, "AI绘图", ["youart"]],
  ["g_api_museai", "Muse.ai", "ai", 0.04, "AI", ["muse"]],
  ["g_api_wizstar", "Wizstar.ai", "ai", 0.04, "AI", ["wizstar"]],
  ["g_api_lovart", "Lovart.ai", "ai", 0.04, "AI设计", ["lovart"]],
  ["g_api_scenario", "Scenario", "ai", 0.04, "AI", ["scenario"]],
  ["g_api_cheliz", "Cheliz.ai", "ai", 0.04, "AI", ["cheliz"]],
  ["g_api_vidmuse", "VidMuse.ai", "ai", 0.04, "AI视频", ["vidmuse"]],
  ["g_api_flowith", "Flowith.io", "ai", 0.04, "AI", ["flowith"]],
  ["g_api_pletorai", "Pletor.ai", "ai", 0.04, "AI", ["pletor"]],
  ["g_api_zai", "Z.ai", "ai", 0.04, "AI", ["zai", "智谱海外"]],
  ["g_api_qoder", "Qoder", "ai", 0.04, "AI开发", ["qoder"]],
  ["g_api_base44", "Base44", "ai", 0.04, "AI开发", ["base44"]],
  ["g_api_4router", "4Router", "ai", 0.04, "API", ["4router"]],

  // 社媒 / 通信 / 虚拟号 / 社区
  ["g_api_textnow", "TextNow", "social", 0.04, "虚拟号", ["textnow", "美区虚拟号"]],
  ["g_api_textfree", "TextFree", "social", 0.04, "虚拟号", ["textfree"]],
  ["g_api_textme", "TextMe", "social", 0.04, "虚拟号", ["textme"]],
  ["g_api_talkatone", "Talkatone", "social", 0.04, "虚拟号", ["talkatone", "tt虚拟号"]],
  ["g_api_textplus", "TextPlus", "social", 0.04, "虚拟号", ["textplus"]],
  ["g_api_badoo", "Badoo", "social", 0.04, "社媒", ["badoo"]],
  ["g_api_heesay", "Heesay", "social", 0.04, "社媒", ["heesay"]],
  ["g_api_band", "Band.us", "social", 0.04, "社媒", ["band"]],
  ["g_api_ashleymadison", "AshleyMadison", "social", 0.04, "社媒", ["ashleymadison"]],
  ["g_api_metahorizon", "MetaHorizon", "social", 0.04, "VR社媒", ["metahorizon", "quest", "meta"]],
  ["g_api_pornx", "PornX", "social", 0.04, "社区", ["pornx"]],
  ["g_api_miyu", "miyu.im", "social", 0.04, "社媒", ["miyu"]],
  ["g_api_newface", "NewFace", "social", 0.04, "社媒", ["newface"]],

  // 电商 / 支付 / 票务 / 游戏 / 生活
  ["g_api_carousell", "Carousell 旋转拍卖", "commerce", 0.04, "电商", ["carousell", "旋转拍卖"]],
  ["g_api_fiverr", "Fiverr", "commerce", 0.04, "接单", ["fiverr", "自由职业"]],
  ["g_api_nexon", "Nexon", "commerce", 0.04, "游戏", ["nexon", "冒险岛"]],
  ["g_api_plaync", "PlayNC", "commerce", 0.04, "游戏", ["plaync", "天堂"]],
  ["g_api_pokemon", "Pokemon", "commerce", 0.04, "游戏", ["pokemon", "宝可梦"]],
  ["g_api_levelinfinite", "Level Infinite", "commerce", 0.04, "游戏", ["levelinfinite", "腾讯海外"]],
  ["g_api_beanfun", "Beanfun 乐豆", "commerce", 0.04, "游戏", ["beanfun", "乐豆"]],
  ["g_api_teamobi", "Teamobi.vn", "commerce", 0.04, "游戏", ["teamobi"]],
  ["g_api_amdgaming", "AMD Gaming", "commerce", 0.04, "游戏", ["amdgaming", "amd"]],
  ["g_api_hkticketing", "HK Ticketing 快达票", "commerce", 0.04, "票务", ["hkticketing", "快达票", "香港票务"]],
  ["g_api_cityline", "Cityline 购票通", "commerce", 0.04, "票务", ["cityline", "购票通"]],
  ["g_api_kktix", "KKTIX", "commerce", 0.04, "票务", ["kktix", "台湾票务"]],
  ["g_api_khamtw", "Kham.com.tw 宽宏售票", "commerce", 0.04, "票务", ["kham", "宽宏"]],
  ["g_api_ticketplustw", "TicketPlus.tw 远大售票", "commerce", 0.04, "票务", ["ticketplus", "远大售票"]],
  ["g_api_fantopia", "Fantopia.io", "commerce", 0.04, "票务", ["fantopia"]],
  ["g_api_foodpanda", "foodpanda", "commerce", 0.04, "外卖", ["foodpanda", "熊猫外卖"]],
  ["g_api_noon", "Noon", "commerce", 0.04, "电商", ["noon", "中东电商"]],
  ["g_api_olx", "OLX.com.pk", "commerce", 0.04, "电商", ["olx"]],
  ["g_api_dubizzle", "Dubizzle", "commerce", 0.04, "电商", ["dubizzle"]],
  ["g_api_offerup", "OfferUp", "commerce", 0.04, "电商", ["offerup"]],
  ["g_api_bucketplace", "Bucketplace 今日之家", "commerce", 0.04, "电商", ["bucketplace"]],
  ["g_api_angegift", "Ange.gift", "commerce", 0.04, "礼品卡", ["angegift"]],
  ["g_api_tenpaygo", "TenPayGo", "commerce", 0.04, "支付", ["tenpaygo", "tpgo"]],
  ["g_api_hanpass", "Hanpass", "commerce", 0.04, "支付", ["hanpass", "韩国汇款"]],
  ["g_api_squareup", "SquareUp", "commerce", 0.04, "支付", ["squareup", "square"]],
  ["g_api_dollarfix", "Dollarfix", "commerce", 0.04, "金融", ["dollarfix"]],
  ["g_api_kalodata", "Kalodata", "commerce", 0.04, "跨境数据", ["kalodata", "tiktok数据"]],
  ["g_api_accio", "Accio", "commerce", 0.04, "跨境", ["accio", "阿里国际ai"]],
  ["g_api_cmoneytw", "CMoney.tw", "commerce", 0.04, "金融", ["cmoney"]],
  ["g_api_bravokorea", "BravoKorea", "commerce", 0.04, "生活", ["bravokorea"]],
  ["g_api_quantower", "Quantower", "commerce", 0.04, "交易", ["quantower"]],
  ["g_api_asmx", "SMX", "commerce", 0.4, "专项", ["smx", "asmx"]],

  // 云服务 / 开发 / SaaS / 工具
  ["g_api_prospeo", "Prospeo.io", "cloud", 0.04, "SaaS", ["prospeo"]],
  ["g_api_merge", "Merge.dev", "cloud", 0.04, "开发者", ["merge"]],
  ["g_api_nxotp", "NxOTP", "cloud", 0.04, "工具", ["nxotp"]],
  ["g_api_onebullex", "Onebullex", "cloud", 0.04, "平台", ["onebullex"]],
  ["g_api_foregate", "Foregate", "cloud", 0.04, "平台", ["foregate"]],
  ["g_api_melius", "Melius", "cloud", 0.04, "平台", ["melius"]],
  ["g_api_meitusafety", "MeituSafety", "cloud", 0.04, "安全", ["meitusafety"]],
  ["g_api_consoxyz", "Conso.xyz", "cloud", 0.04, "Web3", ["conso"]],
  ["g_api_vibbit", "Vibbit", "cloud", 0.04, "平台", ["vibbit"]],
  ["g_api_ptexj", "Ptexj", "cloud", 0.04, "平台", ["ptexj"]],
  ["g_api_pateway", "Pateway", "cloud", 0.04, "平台", ["pateway"]],
  ["g_api_dropshot", "Dropshot.io", "cloud", 0.04, "SaaS", ["dropshot"]],
  ["g_api_nygov", "NY.gov", "cloud", 0.04, "公共服务", ["nygov", "ny.gov"]],
  ["g_api_octopusx", "OctopusX", "cloud", 0.04, "平台", ["octopusx"]],
  ["g_api_solvercf", "SolverCF", "cloud", 0.04, "开发者", ["solvercf"]],
  ["g_api_oneupme", "OneUpMe", "cloud", 0.04, "平台", ["oneupme"]],
  ["g_api_codepass", "CodePass", "cloud", 0.04, "工具", ["codepass"]],
  ["g_api_wildmango", "WildMango", "cloud", 0.04, "平台", ["wildmango"]],
  ["g_api_peakfo", "Peak.fo", "cloud", 0.04, "平台", ["peak", "peak.fo"]],
  ["g_api_creaxene", "Creaxene", "cloud", 0.04, "平台", ["creaxene"]],
];

const CATEGORY_COLORS: Record<FivemailServiceCategory, string> = {
  ai: "#6366f1",
  social: "#0284c7",
  commerce: "#ea580c",
  cloud: "#334155",
};

function deriveAbbr(name: string, code: string): string {
  const clean = name.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (clean.length >= 2) return clean.slice(0, 2);
  return code.replace(/^g_api_/i, "").slice(0, 2).toUpperCase() || "GM";
}

export const FIVEMAIL_CATALOG_SEED: ReadonlyArray<FivemailCatalogSeedItem> = [
  ...CURATED_ITEMS,
  ...LONG_TAIL_ITEMS.map(
    ([code, name, category, upstreamPriceUsd, badge, aliases], idx): FivemailCatalogSeedItem => ({
      code,
      name,
      category,
      badge: badge ?? "Gmail API",
      description: `${name} 账号注册与登录专用原生 Gmail 接码`,
      abbr: deriveAbbr(name, code),
      color: CATEGORY_COLORS[category],
      upstreamPriceUsd,
      aliases: [code.replace(/^g_api_/, ""), ...(aliases ?? [])],
      sortOrder: 400 + idx * 5,
    })
  ),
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
