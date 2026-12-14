/**
 * 旗舰首页 v14 核心专题配置（无冗余章节编号眉标与促销套话）。
 * 后续若需将任意大画幅展位替换为关联引流项目，仅需更新对应图片路径、标题与跳转链接即可。
 */

export interface ShowcaseMetric {
  value: string;
  label: string;
}

export interface ShowcaseSpecimenCard {
  id: string;
  eyebrow: string;
  name: string;
  subtitle: string;
  badge: string;
  specs: string[];
  href: string;
  finish: "obsidian" | "pearl" | "champagne";
  icons?: string[];
}

export interface ShowcaseInteractiveTab {
  id: string;
  index: string;
  label: string;
  badge: string;
  title: string;
  description: string;
  ctaLabel: string;
  href: string;
  secondaryLabel: string;
  secondaryHref: string;
  primaryCategoryHref: string;
  specimens: ShowcaseSpecimenCard[];
}

export interface HomeShowcaseProject {
  id: string;
  indexLabel: string;
  navLabel: string;
  eyebrow: string;
  title: string;
  description: string;
  highlights: string[];
  metrics: ShowcaseMetric[];
  ctaLabel: string;
  href: string;
  secondaryLabel?: string;
  secondaryHref?: string;
  external?: boolean;
  image: string;
  mobileImage?: string;
  theme: "warm" | "obsidian" | "amber";
}

/** 首页关联生态项目引流展位配置 */
export interface PartnerPromoSlot {
  id: "api-token-relay" | "global-network-node";
  slotTag: string;
  badge: string;
  title: string;
  tagline?: string;
  subtitle: string;
  highlights: string[];
  metrics?: ShowcaseMetric[];
  clients?: string[];
  domainLabel?: string;
  ctaLabel: string;
  /** 项目正式官网地址；留空则回退至客服咨询 */
  href?: string;
  /** 专属无字高定 3D 艺术视觉头图路径 */
  coverImage?: string;
  visualKind: "token-relay" | "network-node";
}

export const HOME_PARTNER_PROMO_SLOTS: PartnerPromoSlot[] = [
  {
    id: "api-token-relay",
    slotTag: "自研生态 · API Token 中转站",
    badge: "weavetok.com",
    title: "Weave Tok",
    tagline: "统一多模型 AI 中转网关",
    subtitle: "中立高可用多模型 AI 网关，透明倍率、多渠道自动容灾，主流开发与对话客户端一键接入。",
    highlights: ["OpenAI / Claude / Gemini 兼容", "多渠道自动容灾", "透明倍率按量计费"],
    metrics: [
      { value: "102+", label: "已启用模型" },
      { value: "99.95%", label: "服务可用率" },
      { value: "9+", label: "主流厂商" },
    ],
    clients: ["Cherry Studio", "Claude Code", "Cursor", "Cline", "Codex CLI", "ChatBox"],
    domainLabel: "weavetok.com",
    ctaLabel: "访问 Weave Tok",
    href: "https://weavetok.com/",
    coverImage: "/assets/showcase/partner-weavetok-banner.jpg?v=2",
    visualKind: "token-relay",
  },
  {
    id: "global-network-node",
    slotTag: "自研生态 · 全球高速网络",
    badge: "naifuair.com",
    title: "奶芙云",
    tagline: "全平台一键订阅 · 极速跨境网络",
    subtitle: "面向海外 AI 与跨境办公的高速纯净专线，全平台客户端一键导入订阅，多设备低延迟畅连。",
    highlights: ["iOS / Android / Win / macOS", "多地区原生纯净 IP", "客户端一键导入订阅"],
    metrics: [
      { value: "IEPL", label: "低延迟专线" },
      { value: "4 端", label: "全平台兼容" },
      { value: "一键", label: "导入订阅" },
    ],
    clients: ["Clash Verge", "v2rayN", "sing-box", "Hiddify"],
    domainLabel: "naifuair.com",
    ctaLabel: "前往奶芙云",
    href: "https://naifuair.com/",
    coverImage: "/assets/showcase/partner-naifucloud-banner.jpg",
    visualKind: "network-node",
  },
];

export const HOME_HERO_FEATURE_IMAGE = "/assets/showcase/hero-flagship.jpg";

/** 第 2 屏黑金流光画廊 · 核心数字商品交互切换 */
export const CORE_THEATER_TABS: ShowcaseInteractiveTab[] = [
  {
    id: "ai-membership",
    index: "01",
    label: "AI 会员",
    badge: "AI 订阅",
    title: "前沿 AI 会员，付款即刻使用。",
    description: "涵盖 ChatGPT、Gemini、Claude 与 Grok，无需海外银行卡，下单即可开启。",
    ctaLabel: "进入 AI 会员专区",
    href: "/products/ai-membership",
    secondaryLabel: "查看使用指南",
    secondaryHref: "/tutorials",
    primaryCategoryHref: "/products/ai-membership",
    specimens: [
      {
        id: "chatgpt-plus",
        eyebrow: "OPENAI · PLUS / PRO",
        name: "ChatGPT Plus / Pro",
        subtitle: "独享成品号与官方直充可选，满足高频对话与创作",
        badge: "热选",
        specs: ["自动发货", "多规格可选"],
        href: "/products/ai-membership",
        finish: "obsidian",
        icons: ["/assets/ai-chatgpt-icon.jpg"],
      },
      {
        id: "gemini-pro",
        eyebrow: "GOOGLE AI",
        name: "Gemini Pro 会员",
        subtitle: "配套站内清晰图文指引，数分钟内顺畅启用",
        badge: "即买即用",
        specs: ["附图文指引"],
        href: "/products/ai-membership",
        finish: "pearl",
        icons: ["/assets/ai-gemini-icon.jpg"],
      },
      {
        id: "claude-grok",
        eyebrow: "ANTHROPIC · XAI",
        name: "Claude / Grok 等订阅",
        subtitle: "面向编程与深度分析的主流海外 AI 会员服务",
        badge: "精选",
        specs: ["多档期可选"],
        href: "/products/ai-membership",
        finish: "champagne",
        icons: ["/assets/ai-claude-icon.jpg", "/assets/ai-grok-icon.jpg"],
      },
    ],
  },
  {
    id: "digital-accounts",
    index: "02",
    label: "数字账号",
    badge: "数字账号",
    title: "多地区数字账号，纯净独立可用。",
    description: "覆盖美区 / 日区 / 港区 Apple ID、Gmail 邮箱与 Steam 等常用海外账号。",
    ctaLabel: "进入数字账号专区",
    href: "/products/digital-accounts",
    secondaryLabel: "直达 Apple ID",
    secondaryHref: "/products/digital-accounts?category=apple-id",
    primaryCategoryHref: "/products/digital-accounts",
    specimens: [
      {
        id: "apple-id-us",
        eyebrow: "APP STORE · US / JP / HK",
        name: "美区 / 多地区 Apple ID",
        subtitle: "独立专属、规格透明，轻松下载海外应用与游戏",
        badge: "独享",
        specs: ["自动发货", "独立归属"],
        href: "/products/digital-accounts?category=apple-id",
        finish: "obsidian",
        icons: ["/assets/apple-id-icon.jpg"],
      },
      {
        id: "gmail-outlook",
        eyebrow: "海外常用邮箱",
        name: "Gmail / Outlook 邮箱",
        subtitle: "稳定干净的海外邮箱账号，适合跨境办公与日常注册",
        badge: "现货",
        specs: ["自动发货"],
        href: "/products/digital-accounts?category=gmail",
        finish: "pearl",
        icons: ["/assets/digital-gmail.svg"],
      },
      {
        id: "steam-telegram",
        eyebrow: "游戏与社媒",
        name: "Steam / Telegram 账号",
        subtitle: "多区服游戏与常用海外社媒账号即买即用",
        badge: "精选",
        specs: ["多区可选"],
        href: "/products/digital-accounts",
        finish: "champagne",
        icons: ["/assets/digital-steam.png", "/assets/digital-telegram.svg"],
      },
    ],
  },
  {
    id: "gift-cards",
    index: "03",
    label: "全球礼品卡",
    badge: "官方礼品卡",
    title: "全球官方礼品卡，多面额即买即兑。",
    description: "覆盖美区 / 日区 Apple 礼品卡、Steam 钱包与主机流媒体官方储值卡。",
    ctaLabel: "进入礼品卡专区",
    href: "/products/gift-cards",
    secondaryLabel: "浏览全部商品",
    secondaryHref: "/products/all",
    primaryCategoryHref: "/products/gift-cards",
    specimens: [
      {
        id: "apple-gift-card",
        eyebrow: "APPLE 官方储值",
        name: "美区 / 日区 Apple 礼品卡",
        subtitle: "直接充值外区 App Store 余额，购买付费应用与订阅",
        badge: "官方卡密",
        specs: ["多面额可选", "付款秒发"],
        href: "/products/gift-cards",
        finish: "obsidian",
        icons: ["/assets/apple-gift-card-icon.jpg"],
      },
      {
        id: "steam-card",
        eyebrow: "STEAM 钱包",
        name: "Steam 全球钱包卡",
        subtitle: "多区服游戏商店储值，完成支付即刻展示兑换码",
        badge: "自动发货",
        specs: ["24 小时自动交付"],
        href: "/products/gift-cards",
        finish: "pearl",
        icons: ["/assets/digital-steam.png"],
      },
      {
        id: "psn-netflix",
        eyebrow: "主机与流媒体",
        name: "PSN / Nintendo / Netflix",
        subtitle: "PlayStation、Switch 与海外流媒体储值卡一站选购",
        badge: "多区可选",
        specs: ["附兑换步骤"],
        href: "/products/gift-cards",
        finish: "champagne",
        icons: ["/assets/giftcard-playstation.svg", "/assets/giftcard-nintendo.svg"],
      },
    ],
  },
];

/** 首页 3 个核心专题章节（按指令顺序：数字商品 -> 国际卡与接码 -> 倒数第二页生态三联） */
export const HOME_SHOWCASE_PROJECTS: HomeShowcaseProject[] = [
  {
    id: "showcase-core-digital",
    indexLabel: "02",
    navLabel: "数字商品",
    eyebrow: "",
    title: "AI 会员、数字账号与全球礼品卡。",
    description: "覆盖主流海外数字消费场景，规格清晰，支付后即刻交付。",
    highlights: ["主流海外 AI 会员", "多地区 Apple ID 与邮箱", "官方储值礼品卡"],
    metrics: [
      { value: "7×24h", label: "自动发货" },
      { value: "多地区", label: "海外账号与卡密" },
    ],
    ctaLabel: "进入 AI 会员专区",
    href: "/products/ai-membership",
    secondaryLabel: "进入数字账号专区",
    secondaryHref: "/products/digital-accounts",
    image: "/assets/showcase/project-01.jpg",
    theme: "obsidian",
  },
  {
    id: "showcase-sim-and-sms",
    indexLabel: "03",
    navLabel: "国际卡与接码",
    eyebrow: "",
    title: "海外实体 SIM 卡，与全球云端接码。",
    description: "英国 Giffgaff、香港 Haha SIM 等海外原生实体卡，搭配 180+ 国家实时云端接码。",
    highlights: ["海外原生实体卡", "180+ 国家实时收码", "网页与 API 双方式"],
    metrics: [
      { value: "£5 话费", label: "Giffgaff 激活即赠" },
      { value: "180+ 国家", label: "云端实时接码" },
      { value: "< 5 秒", label: "验证码平均到达" },
    ],
    ctaLabel: "选购国际 SIM 卡",
    href: "/products/sim-cards",
    secondaryLabel: "打开云端接码",
    secondaryHref: "/temp-phone",
    image: "/assets/showcase/project-02.jpg",
    theme: "warm",
  },
  {
    id: "showcase-partner-ecosystem",
    indexLabel: "04",
    navLabel: "生态与接口",
    eyebrow: "",
    title: "推广返佣、余额预存与 API 接口。",
    description: "邀请好友实时分成、支持多渠道账户充值与标准 REST API 开放对接。",
    highlights: ["3%+ 推广分成", "多渠道余额充值", "标准 REST API 开放对接"],
    metrics: [
      { value: "3%+", label: "推广分成" },
      { value: "多渠道", label: "余额充值" },
      { value: "REST API", label: "开放接口" },
    ],
    ctaLabel: "进入推广返佣中心",
    href: "/promotion",
    secondaryLabel: "查看 API 文档",
    secondaryHref: "/api-docs",
    image: "/assets/showcase/project-03.jpg",
    theme: "warm",
  },
];
