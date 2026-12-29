"use client";

import {
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardList,
  Code2,
  Copy,
  Gift,
  Globe,
  Headphones,
  KeyRound,
  Layers,
  Radio,
  Server,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Terminal,
  Timer,
  Wallet,
  Zap,
  type LucideIcon,
} from "lucide-react";

import {
  HOME_PARTNER_PROMO_SLOTS,
  HOME_SHOWCASE_PROJECTS,
  type PartnerPromoSlot,
} from "@/lib/home-showcase-projects";
import { openPublicSupport } from "@/lib/support/open-public-support";
import { toPublicProductSlug } from "@/lib/products/public-slug.mjs";
import { localizeStorefrontHref, type CatalogSeoLocale } from "@/lib/seo/catalog-seo-content";
import { cn } from "@/lib/utils";
import FlagshipHeroVariants from "./FlagshipHeroVariants";
import FlagshipMobileHome from "./FlagshipMobileHome";
import styles from "./FlagshipHomeExperience.module.css";

export interface FlagshipCategoryItem {
  primaryCategoryId?: string;
  title: string;
  desc: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
  tags?: string[];
}

export interface FlagshipHotLinkItem {
  key: string;
  title: string;
  desc: string;
  tag: string;
  href: string;
}

export interface FlagshipMobileSecondaryItem {
  id: string;
  name: string;
  targetUrl: string;
  image?: string | null;
  code?: string | null;
}

interface FlagshipHomeExperienceProps {
  locale?: CatalogSeoLocale;
  isMobile: boolean;
  categories: FlagshipCategoryItem[];
  hotLinks: FlagshipHotLinkItem[];
  mobileSecondaryItems: FlagshipMobileSecondaryItem[];
  onNavigateClick: (event: ReactMouseEvent<HTMLAnchorElement>, href: string) => void;
}

interface LiveCatalogCountsState {
  totalProducts: number;
  totalCategories: number;
  byPrimaryId: Record<string, number>;
}

interface LivingMarqueeProduct {
  id: string;
  name: string;
  priceText: string;
  href: string;
}

interface SyncedConveyorProduct {
  id: string;
  code: string;
  name: string;
  highlight: string;
  detail: string;
  logo: string;
  href: string;
  tagHeading: string;
  tags: readonly string[];
  perks: readonly [
    { title: string; sub: string },
    { title: string; sub: string },
    { title: string; sub: string },
  ];
}

/** 国际 SIM 实体品牌列表（8 大真实海外运营商官方 Logo，无卡字、无芯片图标，步进滚入焦点同步下方详情） */
const SIM_BRAND_SPECS: readonly SyncedConveyorProduct[] = [
  {
    id: "giffgaff",
    code: "UK",
    name: "Giffgaff 英国",
    highlight: "激活赠 £5 话费",
    detail: "英国原生号段 · 中国大陆漫游免费收短信 · 长期低成本保号",
    logo: "/assets/giffgaff-icon.svg",
    href: "/products/sim-cards?country=uk",
    tagHeading: "适用验证：",
    tags: ["Apple", "OpenAI", "Telegram", "WhatsApp", "海外银行"],
    perks: [
      { title: "免费收短信", sub: "大陆漫游直收" },
      { title: "长期低成本", sub: "半年消费一次保号" },
      { title: "现货直发", sub: "附完整激活指引" },
    ],
  },
  {
    id: "ultra-mobile",
    code: "US",
    name: "Ultra Mobile 美国",
    highlight: "PayGo 经典保号",
    detail: "美国原生实体号码 · 支持 Wi-Fi Calling 与主流海外平台注册",
    logo: "/assets/ultra-mobile-icon.svg",
    href: "/products/sim-cards?country=us",
    tagHeading: "适用验证：",
    tags: ["美国 Apple", "PayPal", "OpenAI", "Amazon", "美股券商"],
    perks: [
      { title: "美国原生号", sub: "非虚拟 VoIP 号段" },
      { title: "Wi-Fi 通话", sub: "境内稳定收发短信" },
      { title: "月租低廉", sub: "PayGo 长期持有" },
    ],
  },
  {
    id: "one-nz",
    code: "NZ",
    name: "One NZ 新西兰",
    highlight: "纯净原生号段",
    detail: "新西兰本地原生实体号码 · 全球漫游免费接收验证码短信",
    logo: "/assets/one-nz-card.png",
    href: "/products/sim-cards?country=nz",
    tagHeading: "适用验证：",
    tags: ["Google", "Telegram", "Apple", "Instagram", "海外钱包"],
    perks: [
      { title: "纯净低风控", sub: "新西兰本地原生段" },
      { title: "全球漫游", sub: "大陆直连免月租收码" },
      { title: "现货直发", sub: "插卡即用附教程" },
    ],
  },
  {
    id: "three-uk",
    code: "UK / HK",
    name: "Three 英国 / 香港",
    highlight: "大流量漫游优选",
    detail: "覆盖英国与香港原生运营商网络 · 支持长期收码与出境流量",
    logo: "/assets/carriers/three.svg",
    href: "/products/sim-cards",
    tagHeading: "适用验证：",
    tags: ["港区服务", "出境漫游", "Telegram", "海外电商", "社交账号"],
    perks: [
      { title: "多地漫游", sub: "英港主流原生网络" },
      { title: "流量灵活", sub: "支持按需叠加套餐" },
      { title: "现货直发", sub: "提供中文激活文档" },
    ],
  },
  {
    id: "lebara",
    code: "EU / UK",
    name: "Lebara 欧洲 / 英国",
    highlight: "多国验证友好",
    detail: "欧洲老牌虚拟运营商 · 实体号段稳定，适合多平台账号长期绑定",
    logo: "/assets/carriers/lebara.svg",
    href: "/products/sim-cards",
    tagHeading: "适用验证：",
    tags: ["欧洲区服", "Telegram", "WhatsApp", "电商平台", "跨境收款"],
    perks: [
      { title: "欧洲稳号", sub: "老牌实体运营商" },
      { title: "漫游直收", sub: "验证码到达迅速" },
      { title: "图文指引", sub: "售后专员随时协助" },
    ],
  },
  {
    id: "lycamobile",
    code: "INTL",
    name: "Lycamobile 国际",
    highlight: "覆盖欧美多国",
    detail: "全球多国实体原生号段 · 资费清晰透明、开卡激活便捷",
    logo: "/assets/carriers/lycamobile.svg",
    href: "/products/sim-cards",
    tagHeading: "适用验证：",
    tags: ["国际业务", "Apple", "Google", "海外社媒", "多国测试"],
    perks: [
      { title: "全球覆盖", sub: "欧美多国号段可选" },
      { title: "便捷激活", sub: "快速完成开卡入网" },
      { title: "透明资费", sub: "无隐形扣费陷阱" },
    ],
  },
  {
    id: "mint-mobile",
    code: "US",
    name: "Mint Mobile 美国",
    highlight: "北美高速套餐",
    detail: "美国 T-Mobile 底层网络 · 支持原生短信收发与高清语音",
    logo: "/assets/carriers/mint-mobile.webp",
    href: "/products/sim-cards?country=us",
    tagHeading: "适用验证：",
    tags: ["北美应用", "AI 订阅", "电商账号", "金融服务", "社媒认证"],
    perks: [
      { title: "T-Mobile 网络", sub: "美国本土高速信号" },
      { title: "原生短信", sub: "高通过率稳定验证" },
      { title: "多周期选", sub: "适配旅美与跨境" },
    ],
  },
  {
    id: "att-us",
    code: "US",
    name: "AT&T 美国原生",
    highlight: "一线运营商号段",
    detail: "北美一线原生运营商号段 · 广泛适配金融、电商与社媒风控校验",
    logo: "/assets/carriers/att.svg",
    href: "/products/sim-cards?country=us",
    tagHeading: "适用验证：",
    tags: ["美区银行", "PayPal", "TikTok US", "Apple ID", "Stripe"],
    perks: [
      { title: "一线大网", sub: "AT&T 顶级原生信誉" },
      { title: "严格过检", sub: "金融级风控友好" },
      { title: "全程护航", sub: "在线客服协助开卡" },
    ],
  },
];

const SIM_SCROLL_SPECS_TICKER = [
  "Giffgaff 英国原生白卡 · 包邮",
  "Giffgaff 已激活余额 15 英镑",
  "Ultra Mobile PayGo 经典保号",
  "One NZ 纯净原生号段",
  "Three / Lebara / Lycamobile",
  "大陆漫游免费收短信",
  "现货直发 · 附激活指南",
] as const;

/** 数字 / 社媒账号同步传送带数据（基于图 3 模式统一架构） */
const DIGITAL_CONVEYOR_SPECS: readonly SyncedConveyorProduct[] = [
  {
    id: "apple-id-multi",
    code: "US / JP / HK",
    name: "多地区 Apple ID",
    highlight: "多区现货 · 秒发",
    detail: "覆盖美区 / 日区 / 港区 / 台区 / 韩区独立新号，支持自助改密与外区应用下载",
    logo: "/assets/apple-id-icon.jpg",
    href: "/products/digital-accounts?category=apple-id",
    tagHeading: "可选区服：",
    tags: ["美区现货", "日区现货", "港区现货", "台区现货", "韩区 19+"],
    perks: [
      { title: "独享归属", sub: "一人一号安全独立" },
      { title: "支持改密", sub: "无密保或全套资料" },
      { title: "自动发卡", sub: "付款数秒交付账密" },
    ],
  },
  {
    id: "gmail-account",
    code: "GOOGLE",
    name: "Gmail 海外邮箱",
    highlight: "新号 / 多年老号",
    detail: "Google 国际纯净邮箱账号，提供新号与高权重年份老号，广泛适配海外注册",
    logo: "/assets/digital-gmail.svg",
    href: "/products/digital-accounts?category=gmail",
    tagHeading: "适用场景：",
    tags: ["AI 注册", "Google Play", "YouTube", "跨境电商", "开发者工具"],
    perks: [
      { title: "年份齐全", sub: "新号至 10 年老号" },
      { title: "独立纯净", sub: "带辅助邮箱可改密" },
      { title: "自动交付", sub: "7×24h 全天候在线" },
    ],
  },
  {
    id: "outlook-account",
    code: "MICROSOFT",
    name: "Outlook 国际邮箱",
    highlight: "高性价比现货",
    detail: "微软官方国际邮箱账号，稳定可靠，适合多平台账号绑定与日常国际收发信",
    logo: "/assets/digital-outlook.svg",
    href: "/products/digital-accounts?category=outlook",
    tagHeading: "适用场景：",
    tags: ["Microsoft 365", "ChatGPT", "游戏注册", "社交验证", "批量办公"],
    perks: [
      { title: "稳定耐用", sub: "微软国际官方通道" },
      { title: "即买即发", sub: "下单后自动展示" },
      { title: "规格透明", sub: "清晰标注验证状态" },
    ],
  },
  {
    id: "steam-account",
    code: "GAMING",
    name: "Steam 多区账号",
    highlight: "美 / 港 / 土 / 阿区",
    detail: "覆盖热门低价区与国际区服 Steam 独立账号，配套改密与防红信安全使用指引",
    logo: "/assets/digital-steam.png",
    href: "/products/digital-accounts?category=steam",
    tagHeading: "热门区服：",
    tags: ["美区", "港区", "日区", "低价区", "可改初始邮箱"],
    perks: [
      { title: "多区可选", sub: "畅玩全球锁区游戏" },
      { title: "自带初邮", sub: "归属清晰安全稳妥" },
      { title: "快速交付", sub: "全自动极速出号" },
    ],
  },
  {
    id: "telegram-account",
    code: "SOCIAL",
    name: "Telegram 账号",
    highlight: "多国注册成品",
    detail: "纯净海外号码注册 Telegram 成品账号，支持直登与二级密码接管，附登录说明",
    logo: "/assets/digital-telegram.svg",
    href: "/products/digital-accounts?category=telegram",
    tagHeading: "账号特点：",
    tags: ["海外原生号", "可设二级密", "防封指引", "多端登录"],
    perks: [
      { title: "接管简便", sub: "附详细登录步骤" },
      { title: "独立纯净", sub: "下单即刻专属交付" },
      { title: "售后协助", sub: "人工客服随时答疑" },
    ],
  },
  {
    id: "discord-account",
    code: "COMMUNITY",
    name: "Discord 社区账号",
    highlight: "邮箱/手机双验",
    detail: "适配 Midjourney、AI 开发者社群与海外游戏社区，提供老号与全验证成品号",
    logo: "/assets/digital-discord.png",
    href: "/products/digital-accounts?category=discord",
    tagHeading: "适用场景：",
    tags: ["Midjourney", "AI 社群", "Web3 社区", "游戏语音频道"],
    perks: [
      { title: "高通过率", sub: "邮箱/手机已核验" },
      { title: "年份老号", sub: "稳定抗风控可选" },
      { title: "自动发卡", sub: "付款秒见完整资料" },
    ],
  },
  {
    id: "x-twitter-account",
    code: "MEDIA",
    name: "X / Twitter 账号",
    highlight: "多档年份老号",
    detail: "海外社媒信息获取与品牌运营必备，提供新号与高活跃年份老号，支持绑定修改",
    logo: "/assets/digital-x.svg",
    href: "/products/digital-accounts?category=x",
    tagHeading: "可选规格：",
    tags: ["新号成品", "多年老号", "带 2FA 密钥", "品牌运营"],
    perks: [
      { title: "资料完整", sub: "含登录与验证信息" },
      { title: "规格明晰", sub: "年份库存实时可见" },
      { title: "安全交付", sub: "站内查单随时找回" },
    ],
  },
  {
    id: "github-account",
    code: "DEV",
    name: "GitHub / 社媒综合",
    highlight: "50+ 细分专区",
    detail: "同步涵盖 GitHub、Instagram、TikTok、YouTube 与 Facebook 等 50+ 细分数字账号",
    logo: "/assets/digital-github.png",
    href: "/products/digital-accounts?category=github",
    tagHeading: "更多专区：",
    tags: ["GitHub", "Instagram", "TikTok", "YouTube", "Facebook"],
    perks: [
      { title: "品类齐全", sub: "50+ 热门平台覆盖" },
      { title: "实时库存", sub: "有货即拍自动发货" },
      { title: "一站管理", sub: "统一商城订单查询" },
    ],
  },
];

const DIGITAL_SCROLL_TICKER = [
  "美区 Apple ID · 即买即用",
  "日区 / 港区 Apple ID · 现货",
  "Gmail 多年权重老号现货",
  "Steam / Telegram / Discord",
  "50+ 海外账号细分专区",
  "7×24h 自动发卡秒交付",
] as const;

/** AI 会员充值同步传送带数据（基于图 3 模式统一架构） */
const AI_CONVEYOR_SPECS: readonly SyncedConveyorProduct[] = [
  {
    id: "chatgpt-plus",
    code: "OPENAI",
    name: "ChatGPT 成品 / 代充",
    highlight: "独享成品 · 官方直充",
    detail: "畅享 OpenAI 旗舰多模态对话、深度思考推理、Deep Research 与图像/视频创作，成品号与代充任选",
    logo: "/assets/ai-chatgpt-icon.jpg",
    href: "/products/ai-membership?category=chatgpt",
    tagHeading: "支持能力：",
    tags: ["旗舰多模态模型", "深度思考推理", "Deep Research", "Sora / 图像创作", "独享账号"],
    perks: [
      { title: "无需海外卡", sub: "支付宝/微信/USDT" },
      { title: "独享稳健", sub: "独立会话隐私无忧" },
      { title: "极速开通", sub: "成品秒发/专员代充" },
    ],
  },
  {
    id: "gemini-pro",
    code: "GOOGLE AI",
    name: "Gemini 成品 / 代充",
    highlight: "Google AI 会员权益",
    detail: "畅享 Google 旗舰多模态大模型、超长上下文、Deep Research 与 Workspace 生态联动，成品与代充任选",
    logo: "/assets/ai-gemini-icon.jpg",
    href: "/products/ai-membership?category=gemini",
    tagHeading: "支持能力：",
    tags: ["前沿多模态模型", "超长上下文", "Deep Research", "Google 生态"],
    perks: [
      { title: "2 分钟上手", sub: "配套图文登录指引" },
      { title: "长文利器", sub: "超长代码与文档分析" },
      { title: "售后护航", sub: "遇问题人工即时协助" },
    ],
  },
  {
    id: "claude-pro",
    code: "ANTHROPIC",
    name: "Claude 成品 / 代充",
    highlight: "开发者编码首选",
    detail: "畅享 Anthropic 旗舰编程推理、扩展思考模式、Artifacts 交互预览与项目知识库，成品与代充任选",
    logo: "/assets/ai-claude-icon.jpg",
    href: "/products/ai-membership?category=claude",
    tagHeading: "支持能力：",
    tags: ["旗舰编程推理", "扩展思考模式", "Artifacts 交互", "长篇深度写作"],
    perks: [
      { title: "编码神器", sub: "深受全栈开发者青睐" },
      { title: "多档期选", sub: "按需灵活选购订阅" },
      { title: "规范指引", sub: "附网络与登录建议" },
    ],
  },
  {
    id: "grok-ai",
    code: "XAI",
    name: "Grok 成品 / 代充",
    highlight: "实时全网检索推理",
    detail: "直连 xAI 旗舰大模型与实时 X 资讯流，支持 DeepSearch 深度检索、深度推理与图像创作，成品与代充任选",
    logo: "/assets/ai-grok-icon.jpg",
    href: "/products/ai-membership?category=grok",
    tagHeading: "支持能力：",
    tags: ["旗舰实时推理", "DeepSearch", "实时资讯", "图像生成"],
    perks: [
      { title: "前沿模型", sub: "实时信息敏锐度极高" },
      { title: "支付便捷", sub: "国内常用渠道直付" },
      { title: "现货充足", sub: "下单自动交付查单" },
    ],
  },
  {
    id: "muse-ai-tools",
    code: "CREATIVE",
    name: "Muse 成品 / 代充",
    highlight: "创作工具与邀请码",
    detail: "持续上新热门海外 AI 效率工具、创意生成平台邀请助力与会员权益",
    logo: "/assets/ai-muse-icon.png",
    href: "/products/ai-membership?category=muse",
    tagHeading: "热门应用：",
    tags: ["Muse 助力", "AI 绘图", "效率工具", "持续上新"],
    perks: [
      { title: "紧跟新品", sub: "热门 AI 工具同步上新" },
      { title: "门槛极低", sub: "无需复杂海外绑卡" },
      { title: "自动交付", sub: "付款完成即刻可用" },
    ],
  },
];

const AI_SCROLL_TICKER = [
  "ChatGPT 成品 / 代充现货",
  "Gemini 成品 / 代充开通",
  "Claude 成品 / 代充订阅",
  "Grok 成品 / 代充体验",
  "无需海外银行卡 · 附图文指引",
] as const;

/** 礼品卡 / 充值卡同步传送带数据（基于图 3 模式统一架构） */
const GIFT_CONVEYOR_SPECS: readonly SyncedConveyorProduct[] = [
  {
    id: "apple-gift",
    code: "US / JP",
    name: "Apple 官方礼品卡",
    highlight: "多面额 · 官方卡密",
    detail: "直接充值美区 / 日区 App Store 账户余额，安全订阅海外软件、AI 与游戏内购",
    logo: "/assets/apple-gift-card-icon.jpg",
    href: "/products/gift-cards?category=apple-gift-card",
    tagHeading: "适用消费：",
    tags: ["美区 App Store", "日区 App Store", "付费应用", "iCloud / AI 订阅"],
    perks: [
      { title: "官方正卡", sub: "直接兑换至官方余额" },
      { title: "耗时 < 3 秒", sub: "支付完成自动显密" },
      { title: "多面额选", sub: "按需购买不浪费" },
    ],
  },
  {
    id: "steam-gift",
    code: "GLOBAL",
    name: "Steam 钱包储值卡",
    highlight: "多区服 · 即兑即玩",
    detail: "支持美区、港区、全球多区服 Steam 钱包充值，购买 3A 大作与创意工坊饰品",
    logo: "/assets/digital-steam.png",
    href: "/products/gift-cards?category=steam",
    tagHeading: "适用区服：",
    tags: ["美区 USD", "港区 HKD", "全球通用", "大作特卖直充"],
    perks: [
      { title: "官方卡密", sub: "兑换即刻到账钱包" },
      { title: "自动发卡", sub: "全天候无需等待人工" },
      { title: "订单可溯", sub: "凭单号随时找回卡密" },
    ],
  },
  {
    id: "psn-gift",
    code: "HK / US / JP",
    name: "PlayStation 储值卡",
    highlight: "PS5 主机商店直充",
    detail: "覆盖港服、美服、日服 PSN 钱包储值与 PS Plus 会员续费，面额清晰透明",
    logo: "/assets/giftcard-playstation.svg",
    href: "/products/gift-cards?category=playstation-gift-card",
    tagHeading: "支持用途：",
    tags: ["PS5 / PS4", "PS Plus 会员", "港服点卡", "数字版游戏"],
    perks: [
      { title: "主机必备", sub: "港美日三服现货齐" },
      { title: "附兑换步", sub: "手机/主机均可速兑" },
      { title: "秒级交付", sub: "下单即刻查看卡密" },
    ],
  },
  {
    id: "nintendo-gift",
    code: "JP / HK / US",
    name: "Nintendo eShop",
    highlight: "Switch 官方点卡",
    detail: "任天堂 Switch 官方数字游戏商店充值卡与任亏券余额储值，安全稳妥无风控",
    logo: "/assets/giftcard-nintendo.svg",
    href: "/products/gift-cards?category=nintendo-eshop",
    tagHeading: "支持用途：",
    tags: ["Switch eShop", "日服点卡", "港服点卡", "NSO 会员"],
    perks: [
      { title: "官方正卡", sub: "正规官方储值卡密" },
      { title: "自动发货", sub: "深夜下单同样秒发" },
      { title: "售后在线", sub: "兑换疑问随时解答" },
    ],
  },
  {
    id: "google-play-gift",
    code: "US / JP",
    name: "Google Play 礼品卡",
    highlight: "海外安卓余额直充",
    detail: "充值美区 / 日区 Google Play 官方账户余额，订阅海外安卓应用与手游内购",
    logo: "/assets/giftcard-google-play-v2.png",
    href: "/products/gift-cards?category=google-play-gift-card",
    tagHeading: "适用消费：",
    tags: ["Google Play", "海外手游", "YouTube", "Google One"],
    perks: [
      { title: "多档面额", sub: "小额大额按需选购" },
      { title: "即时交付", sub: "付款成功自动展示" },
      { title: "清晰指引", sub: "附区服兑换注意事项" },
    ],
  },
  {
    id: "xbox-gift",
    code: "XBOX / PC",
    name: "Xbox / Game Pass",
    highlight: "主机与 PC 畅玩",
    detail: "适用于 Xbox 主机商店储值与 XGP 会员订阅续费，畅玩数百款正版游戏大作",
    logo: "/assets/giftcard-xbox.svg",
    href: "/products/gift-cards?category=xbox-gift-card",
    tagHeading: "支持平台：",
    tags: ["Xbox Series", "PC Game Pass", "微软商店", "数字游戏"],
    perks: [
      { title: "双端通用", sub: "主机与 PC 皆可使用" },
      { title: "自动交付", sub: "完成结账即时显密" },
      { title: "透明标价", sub: "无额外隐性手续费" },
    ],
  },
  {
    id: "netflix-gift",
    code: "STREAMING",
    name: "Netflix 影音礼品卡",
    highlight: "4K 剧集安全续费",
    detail: "通过官方礼品卡安全续费 Netflix 账户余额，无需绑定海外信用卡轻松追剧",
    logo: "/assets/giftcard-netflix-v2.png",
    href: "/products/gift-cards?category=netflix-gift-card",
    tagHeading: "适用场景：",
    tags: ["4K HDR 影音", "老号续费", "免绑海外卡", "多区可选"],
    perks: [
      { title: "免绑外卡", sub: "输入卡密即刻抵扣" },
      { title: "稳定续费", sub: "告别支付风控烦恼" },
      { title: "7×24h 发货", sub: "随时买随时续看" },
    ],
  },
  {
    id: "amazon-gift",
    code: "US / JP",
    name: "Amazon 官方礼品卡",
    highlight: "海淘购物与数字消费",
    detail: "适用于美亚、日亚购物结算与 Kindle / Prime 会员消费，即时发货可溯源",
    logo: "/assets/giftcard-amazon.svg",
    href: "/products/gift-cards?category=amazon-gift-card",
    tagHeading: "支持站点：",
    tags: ["美国亚马逊", "日本亚马逊", "Kindle 书城", "Prime 会员"],
    perks: [
      { title: "海淘直充", sub: "账户余额长期有效" },
      { title: "自动交付", sub: "完成支付数秒显密" },
      { title: "人工护航", sub: "在线客服全程支持" },
    ],
  },
];

const GIFT_SCROLL_TICKER = [
  "美区 / 日区 Apple 官方礼品卡",
  "Steam 全球钱包储值卡秒发",
  "PSN / Switch / Xbox 主机点卡",
  "Google Play / Netflix / Amazon",
  "完成支付 2.4 秒自动展示卡密",
] as const;

const API_SMS_ENDPOINTS = [
  {
    id: "order",
    label: "申请号码",
    method: "POST",
    path: "/api/v1/temp-phone/orders",
    request: '{ "product": "telegram", "country": "england", "operator": "any" }',
    response: '{ "ok": true, "data": { "order_no": "TP2026122801", "phone": "+4474••••821", "status": "waiting" } }',
  },
  {
    id: "poll",
    label: "获取验证码",
    method: "GET",
    path: "/api/v1/temp-phone/orders/TP2026122801",
    request: "X-Merchant-Id: MCH_••••••••  Authorization: Bearer <AppSecret>",
    response: '{ "ok": true, "data": { "status": "received", "code": "682914" } }',
  },
  {
    id: "release",
    label: "取消释放",
    method: "POST",
    path: "/api/v1/temp-phone/orders/TP2026122801/cancel",
    request: "X-Merchant-Id: MCH_••••••••  Authorization: Bearer <AppSecret>",
    response: '{ "ok": true, "data": { "status": "cancelled", "refunded": true } }',
  },
  {
    id: "balance",
    label: "查询余额",
    method: "GET",
    path: "/api/v1/user/assets",
    request: "X-Merchant-Id: MCH_••••••••  Authorization: Bearer <AppSecret>",
    response: '{ "ok": true, "data": { "balance": "1280.00", "currency": "CNY" } }',
  },
] as const;

const API_CAPABILITY_REEL = [
  { title: "高并发接入", desc: "单商户最高 50 路并发取码" },
  { title: "未收不扣费", desc: "未出码取消/超时自动退回余额" },
  { title: "180+ 国家池", desc: "多国高质量号段实时动态调度" },
  { title: "标准 REST JSON", desc: "任意语言 5 分钟快速完成集成" },
  { title: "毫秒级状态轮询", desc: "配套分销订单发货/退款 Webhook" },
  { title: "7×24h 稳定在线", desc: "多线路冗余保障全天候可用" },
] as const;

const MARQUEE_FALLBACK_PRODUCTS: LivingMarqueeProduct[] = [
  { id: "fb-1", name: "美区 Apple ID", priceText: "多区现货", href: "/products/digital-accounts?category=apple-id" },
  { id: "fb-2", name: "日本 Apple ID", priceText: "多区现货", href: "/products/digital-accounts?category=apple-id" },
  { id: "fb-3", name: "ChatGPT 成品 / 代充", priceText: "AI 会员", href: "/products/ai-membership?category=chatgpt" },
  { id: "fb-4", name: "Giffgaff 英国", priceText: "原生实体", href: "/products/sim-cards?country=uk" },
  { id: "fb-5", name: "Apple 官方礼品卡", priceText: "多面额可选", href: "/products/gift-cards?category=apple-gift-card" },
  { id: "fb-6", name: "香港 Apple ID", priceText: "多区现货", href: "/products/digital-accounts?category=apple-id" },
  { id: "fb-7", name: "Gemini 成品 / 代充", priceText: "Google AI", href: "/products/ai-membership?category=gemini" },
  { id: "fb-8", name: "Ultra Mobile 美国", priceText: "原生实体", href: "/products/sim-cards?country=us" },
];

const ATELIER_BRAND_STREAM = [
  "APPLE ID",
  "CHATGPT",
  "GEMINI",
  "CLAUDE",
  "GIFFGAFF 英国",
  "ULTRA MOBILE",
  "ONE NZ",
  "STEAM 礼品卡",
  "PLAYSTATION",
  "NINTENDO",
  "全球云端接码",
  "支付宝 · 微信 · USDT",
] as const;

const SERVICE_STANDARD_ITEMS = [
  {
    index: "01",
    title: "规格透明",
    desc: "国家地区、账号类型与实时库存清晰标注，下单前一目了然。",
    icon: ShieldCheck,
  },
  {
    index: "02",
    title: "自动交付",
    desc: "7×24 小时自动发卡系统，完成支付数秒即可查看账密与卡密。",
    icon: Timer,
  },
  {
    index: "03",
    title: "售后在线",
    desc: "配套站内图文使用指南与在线人工客服，遇到问题随时协助处理。",
    icon: CheckCircle2,
  },
] as const;

/** 完整 6 分类（100% 对齐侧边栏图 2 · 彻底去除页面序列号） */
const STICKY_CHAPTERS = [
  {
    id: "sticky-chapter-sim",
    shortLabel: "国际通讯卡",
    tabLabel: "国际通讯卡",
    icon: Smartphone,
    categoryHref: "/products/sim-cards",
    title: "海外原生实体号码，长期稳定保号。",
    desc: "涵盖 Giffgaff 英国、Ultra Mobile 美国与 One NZ 新西兰等海外原生实体号码，中国大陆漫游免费收短信，轻松应对海外长期验证。",
    primaryLabel: "选购国际通讯卡",
    primaryHref: "/products/sim-cards",
    secondaryLabel: "查看保号指南",
    secondaryHref: "/tutorials",
  },
  {
    id: "sticky-chapter-accounts",
    shortLabel: "数字 / 社媒账号",
    tabLabel: "数字账号",
    icon: KeyRound,
    categoryHref: "/products/digital-accounts",
    title: "多地区数字与社媒账号，纯净独立可用。",
    desc: "覆盖美区 / 日区 / 港区 / 台区 / 韩区 Apple ID，以及 Gmail、Outlook、Steam、Telegram 等 50+ 细分常用海外账号。",
    primaryLabel: "进入数字账号专区",
    primaryHref: "/products/digital-accounts",
    secondaryLabel: "直达 Apple ID",
    secondaryHref: "/products/digital-accounts?category=apple-id",
  },
  {
    id: "sticky-chapter-ai",
    shortLabel: "AI 会员充值",
    tabLabel: "AI 会员",
    icon: Sparkles,
    categoryHref: "/products/ai-membership",
    title: "前沿 AI 会员充值，付款即刻开启。",
    desc: "聚合 ChatGPT、Gemini、Claude 与 Grok 主流海外 AI 成品与代充服务，无需海外银行卡，配套图文教程 2 分钟顺畅上手。",
    primaryLabel: "进入 AI 会员专区",
    primaryHref: "/products/ai-membership",
    secondaryLabel: "查看使用指南",
    secondaryHref: "/tutorials",
  },
  {
    id: "sticky-chapter-gifts",
    shortLabel: "礼品卡 / 充值卡",
    tabLabel: "礼品卡",
    icon: Gift,
    categoryHref: "/products/gift-cards",
    title: "全球官方礼品卡，多面额秒发即兑。",
    desc: "美区 / 日区 Apple 官方礼品卡、Steam 全球钱包、PlayStation 与 Nintendo eShop 储值卡，完成支付数秒内自动交付卡密。",
    primaryLabel: "进入礼品卡专区",
    primaryHref: "/products/gift-cards",
    secondaryLabel: "订单查询中心",
    secondaryHref: "/account/orders",
  },
  {
    id: "sticky-chapter-api-sms",
    shortLabel: "API 接码",
    tabLabel: "API 接码",
    icon: Zap,
    categoryHref: "/temp-phone",
    title: "标准 REST API 接码，自动化批量接入。",
    desc: "为开发团队与业务系统提供高并发手机短信接码开放接口（单商户并发 50），支持按需拉号、状态轮询与取消退费；如需邮箱接码请前往「API 邮箱接码」。",
    primaryLabel: "打开手机接码",
    primaryHref: "/temp-phone",
    secondaryLabel: "查看接口文档",
    secondaryHref: "/api-docs",
  },
  {
    id: "sticky-chapter-global-sms",
    shortLabel: "全球接码",
    tabLabel: "全球接码",
    icon: Radio,
    categoryHref: "/temp-phone",
    title: "180+ 国家云端接码，网页即开即收。",
    desc: "无需实体 SIM 卡与额外设备，网页端一键获取英国、美国、新加坡等 180+ 国家临时号码，验证码平均 3–5 秒实时到达。",
    primaryLabel: "打开全球接码",
    primaryHref: "/temp-phone",
    secondaryLabel: "API 接码文档",
    secondaryHref: "/api-docs",
  },
] as const;

interface LiveSmsNodeSpec {
  id: string;
  iso: string;
  country: string;
  dial: string;
  regionTag: string;
  phone: string;
  latency: string;
  code: string;
  service: string;
  standbyTag: string;
  standbyPhone: string;
  hotApps: readonly string[];
}

const LIVE_SMS_DEMOS: readonly LiveSmsNodeSpec[] = [
  {
    id: "sms-uk",
    iso: "GB",
    country: "英国",
    dial: "+44",
    regionTag: "英国 +44",
    phone: "+44 74•• •••821",
    latency: "3.2s 已送达",
    code: "682 914",
    service: "Apple 验证码",
    standbyTag: "美国 +1",
    standbyPhone: "+1 (415) •••-0932",
    hotApps: ["Apple", "OpenAI", "Google", "Telegram", "X / Twitter"],
  },
  {
    id: "sms-us",
    iso: "US",
    country: "美国",
    dial: "+1",
    regionTag: "美国 +1",
    phone: "+1 (415) •••-0932",
    latency: "2.8s 已送达",
    code: "419 805",
    service: "OpenAI 验证码",
    standbyTag: "新加坡 +65",
    standbyPhone: "+65 89•• ••47",
    hotApps: ["OpenAI", "Claude", "Apple", "Google", "Discord"],
  },
  {
    id: "sms-sg",
    iso: "SG",
    country: "新加坡",
    dial: "+65",
    regionTag: "新加坡 +65",
    phone: "+65 89•• ••47",
    latency: "3.5s 已送达",
    code: "937 261",
    service: "Google 验证码",
    standbyTag: "香港 +852",
    standbyPhone: "+852 63•• ••19",
    hotApps: ["Google", "WhatsApp", "Telegram", "TikTok", "Apple"],
  },
  {
    id: "sms-hk",
    iso: "HK",
    country: "香港",
    dial: "+852",
    regionTag: "香港 +852",
    phone: "+852 63•• ••19",
    latency: "2.9s 已送达",
    code: "504 718",
    service: "Telegram 验证码",
    standbyTag: "日本 +81",
    standbyPhone: "+81 90 •••• 3042",
    hotApps: ["Telegram", "WhatsApp", "Apple", "WeChat", "Line"],
  },
  {
    id: "sms-jp",
    iso: "JP",
    country: "日本",
    dial: "+81",
    regionTag: "日本 +81",
    phone: "+81 90 •••• 3042",
    latency: "3.8s 已送达",
    code: "728 450",
    service: "Apple 验证码",
    standbyTag: "韩国 +82",
    standbyPhone: "+82 10 •••• 8810",
    hotApps: ["Apple", "Line", "Yahoo JP", "Nintendo", "OpenAI"],
  },
  {
    id: "sms-kr",
    iso: "KR",
    country: "韩国",
    dial: "+82",
    regionTag: "韩国 +82",
    phone: "+82 10 •••• 8810",
    latency: "3.4s 已送达",
    code: "316 902",
    service: "X / Twitter 验证码",
    standbyTag: "德国 +49",
    standbyPhone: "+49 176 •••• 4521",
    hotApps: ["X / Twitter", "Kakao", "Google", "Steam", "Instagram"],
  },
  {
    id: "sms-de",
    iso: "DE",
    country: "德国",
    dial: "+49",
    regionTag: "德国 +49",
    phone: "+49 176 •••• 4521",
    latency: "4.1s 已送达",
    code: "884 129",
    service: "OpenAI 验证码",
    standbyTag: "加拿大 +1",
    standbyPhone: "+1 (647) •••-2910",
    hotApps: ["OpenAI", "Amazon", "Telegram", "Google", "WhatsApp"],
  },
  {
    id: "sms-ca",
    iso: "CA",
    country: "加拿大",
    dial: "+1",
    regionTag: "加拿大 +1",
    phone: "+1 (647) •••-2910",
    latency: "3.1s 已送达",
    code: "249 630",
    service: "Google 验证码",
    standbyTag: "英国 +44",
    standbyPhone: "+44 74•• •••821",
    hotApps: ["Google", "Apple", "OpenAI", "PayPal", "Discord"],
  },
];

const GLOBAL_SMS_SCROLL_TICKER = [
  "180+ 国家动态云端号码池",
  "网页即开即收 · 无需实体 SIM 卡",
  "有效期内未收到短信自动全额退回余额",
  "支持 Apple / OpenAI / Google / Telegram / X",
  "每 4 秒自动刷新实时验证码",
] as const;

const LIVE_API_DEMOS = [
  {
    method: "POST /api/v1/temp-phone/orders",
    payload: '{ "product": "telegram", "country": "england" }',
    response: "→ 200 OK · #TP2026122801",
  },
  {
    method: "GET /api/v1/temp-phone/orders/TP2026122801",
    payload: "X-Merchant-Id: MCH_••••  Bearer <AppSecret>",
    response: "→ 200 OK · code: 682914",
  },
  {
    method: "GET /api/v1/user/assets",
    payload: "X-Merchant-Id: MCH_••••  Bearer <AppSecret>",
    response: "→ 200 OK · ready: true",
  },
] as const;

/** 最后一页右侧放大版无框三行错向连续滚动品牌墙：第一行左→右、第二行右→左、第三行左→右 */
const CLOSING_BRAND_ROW_1 = [
  { name: "Apple ID", sub: "美 / 日 / 港 / 台多区", src: "/assets/apple-id-icon.jpg", href: "/products/digital-accounts?category=apple-id" },
  { name: "ChatGPT", sub: "成品 / 代充", src: "/assets/ai-chatgpt-icon.jpg", href: "/products/ai-membership" },
  { name: "Gemini", sub: "成品 / 代充", src: "/assets/ai-gemini-icon.jpg", href: "/products/ai-membership" },
  { name: "Claude", sub: "成品 / 代充", src: "/assets/ai-claude-icon.jpg", href: "/products/ai-membership" },
  { name: "Grok", sub: "成品 / 代充", src: "/assets/ai-grok-icon.jpg", href: "/products/ai-membership" },
  { name: "Gmail", sub: "纯净新号 / 老号", src: "/assets/digital-gmail.svg", href: "/products/digital-accounts?category=gmail" },
  { name: "Outlook", sub: "微软国际邮箱", src: "/assets/digital-outlook.svg", href: "/products/digital-accounts?category=outlook" },
  { name: "GitHub", sub: "开发者专属号", src: "/assets/digital-github.png", href: "/products/digital-accounts" },
] as const;

const CLOSING_BRAND_ROW_2 = [
  { name: "Giffgaff", sub: "英国原生 · 赠 £5", src: "/assets/giffgaff-icon.svg", href: "/products/sim-cards?country=uk" },
  { name: "Ultra Mobile", sub: "美国 PayGo 保号", src: "/assets/ultra-mobile-icon.svg", href: "/products/sim-cards?country=us" },
  { name: "One NZ", sub: "新西兰纯净号段", src: "/assets/one-nz-card.png", href: "/products/sim-cards?country=nz" },
  { name: "Three", sub: "英港原生大流量", src: "/assets/carriers/three.svg", href: "/products/sim-cards" },
  { name: "Lebara", sub: "欧洲稳定实体号", src: "/assets/carriers/lebara.svg", href: "/products/sim-cards" },
  { name: "Telegram", sub: "海外社群成品", src: "/assets/digital-telegram.svg", href: "/products/digital-accounts?category=telegram" },
  { name: "Discord", sub: "老号 / 社区号", src: "/assets/digital-discord.png", href: "/products/digital-accounts" },
  { name: "X / Twitter", sub: "社媒运营多档", src: "/assets/digital-x.svg", href: "/products/digital-accounts" },
] as const;

const CLOSING_BRAND_ROW_3 = [
  { name: "Apple 礼品卡", sub: "美 / 日区官方直充", src: "/assets/apple-gift-card-icon.jpg", href: "/products/gift-cards" },
  { name: "Steam", sub: "全球钱包秒发", src: "/assets/digital-steam.png", href: "/products/gift-cards" },
  { name: "PlayStation", sub: "港 / 美 / 日服点卡", src: "/assets/giftcard-playstation.svg", href: "/products/gift-cards" },
  { name: "Nintendo", sub: "Switch eShop 点卡", src: "/assets/giftcard-nintendo.svg", href: "/products/gift-cards" },
  { name: "Google Play", sub: "安卓外区储值", src: "/assets/giftcard-google-play-v2.png", href: "/products/gift-cards" },
  { name: "Xbox", sub: "Game Pass 储值", src: "/assets/giftcard-xbox.svg", href: "/products/gift-cards" },
  { name: "Netflix", sub: "4K 流媒体续费", src: "/assets/giftcard-netflix-v2.png", href: "/products/gift-cards" },
  { name: "Amazon", sub: "美亚 / 日亚官卡", src: "/assets/giftcard-amazon.svg", href: "/products/gift-cards" },
] as const;

/**
 * 图 3 连续丝滑从右向左滚动 + 像素级完整露卡同步联动展台（用于国际通讯卡 / 数字账号 / AI 会员 / 礼品卡四大分类）：
 * 顶部商品卡匀速持续从右向左滚动：品牌 Logo 先从右边界露头，待整张卡片完整展露进视口的那一帧，
 * 下方商品详情面板立刻以细腻物理动画同步切换为该商品，无缝无限循环。
 */
function SyncedProductConveyorStage({
  testIdPrefix,
  items,
  tickerItems,
  allHref,
  allLabel,
  isSceneActive,
  locale = "zh-CN",
  onNavigateClick,
}: {
  testIdPrefix: string;
  items: readonly SyncedConveyorProduct[];
  tickerItems: readonly string[];
  allHref: string;
  allLabel: string;
  isSceneActive: boolean;
  locale?: CatalogSeoLocale;
  onNavigateClick: (event: ReactMouseEvent<HTMLAnchorElement>, href: string) => void;
}) {
  const CARD_W = 186;
  const CARD_GAP = 12;
  const STEP_PX = CARD_W + CARD_GAP;
  const SPEED_PX_PER_SEC = 42; // 舒缓优雅的节奏（约 4.7 秒完成一张露卡并同步下方详情，避免视觉疲劳）
  const loopWidth = items.length * STEP_PX;

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const viewportWidthRef = useRef<number>(580);
  const offsetRef = useRef<number>(0);
  const initializedRef = useRef<boolean>(false);
  const pausedRef = useRef<boolean>(false);
  const initialSnapPendingRef = useRef<boolean>(false);
  const exitClearTimerRef = useRef<number | null>(null);
  const manualPinRef = useRef<{ rawIdx: number; itemIdx: number; baseAutoRaw: number } | null>(null);
  const lastStateRef = useRef<{ rawIdx: number; itemIdx: number }>({
    rawIdx: items.length,
    itemIdx: 0,
  });

  const [paused, setPaused] = useState(false);
  const [activeState, setActiveState] = useState<{ rawIdx: number; itemIdx: number }>({
    rawIdx: items.length,
    itemIdx: 0,
  });
  const [detailTransition, setDetailTransition] = useState<{
    current: SyncedConveyorProduct;
    exiting: SyncedConveyorProduct | null;
    seq: number;
  }>(() => ({
    current: items[0],
    exiting: null,
    seq: 0,
  }));

  const [hasMounted, setHasMounted] = useState(false);
  useEffect(() => {
    setHasMounted(true);
  }, []);
  const tripledItems = useMemo(() => (hasMounted ? [...items, ...items, ...items] : items), [hasMounted, items]);

  const computeCompletedRaw = useCallback(
    (offset: number, vpWidth: number) => {
      const revealEdge = Math.max(CARD_W + 8, vpWidth - 6);
      return Math.floor((offset + revealEdge - CARD_W) / STEP_PX);
    },
    [CARD_W, STEP_PX]
  );

  // 客户端首次挂载随机选取起始商品索引（水合安全），使每次访问/刷新均从不同商品启程轮播
  const alignInitialOffset = useCallback(
    (vpWidth: number, startItemIdx: number) => {
      if (loopWidth <= 0) return;
      const revealEdge = Math.max(CARD_W + 8, vpWidth - 6);
      const rawInit = (items.length + startItemIdx) * STEP_PX - (revealEdge - CARD_W) + 18;
      const wrapped = ((rawInit % loopWidth) + loopWidth) % loopWidth;
      offsetRef.current = wrapped;
      if (trackRef.current) {
        trackRef.current.style.transform = `translate3d(${-wrapped.toFixed(2)}px, 0, 0)`;
      }
      const rawIdx = computeCompletedRaw(wrapped, vpWidth);
      const itemIdx = ((rawIdx % items.length) + items.length) % items.length;
      lastStateRef.current = { rawIdx, itemIdx };
      initialSnapPendingRef.current = true;
      setActiveState({ rawIdx, itemIdx });
    },
    [CARD_W, STEP_PX, computeCompletedRaw, items.length, loopWidth]
  );

  // 监听视口真实宽度变化，并在客户端首次完成测量时为本分类随机定位起跑商品
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const syncWidth = () => {
      const w = vp.clientWidth;
      if (w > 0) {
        viewportWidthRef.current = w;
        if (!initializedRef.current) {
          initializedRef.current = true;
          const randomStartIdx = items.length > 1 ? Math.floor(Math.random() * items.length) : 0;
          alignInitialOffset(w, randomStartIdx);
        }
      }
    };
    syncWidth();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(syncWidth);
    ro.observe(vp);
    return () => ro.disconnect();
  }, [alignInitialOffset, items.length]);

  // 同步暂停标记（使用 ref 让 rAF 零重创建）
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  // 60/120fps 纯 GPU requestAnimationFrame 连续向左滚动 + 像素级入场完成同步驱动
  useEffect(() => {
    if (!isSceneActive || typeof window === "undefined" || loopWidth <= 0) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;

    let rafId = 0;
    let lastTs = 0;

    const tick = (ts: number) => {
      if (!lastTs) lastTs = ts;
      const dt = Math.min(0.06, Math.max(0, (ts - lastTs) / 1000));
      lastTs = ts;

      if (!pausedRef.current && document.documentElement.dataset.storefrontNavigating !== "true") {
        let nextOffset = offsetRef.current + SPEED_PX_PER_SEC * dt;
        let wrappedShift = 0;
        if (nextOffset >= loopWidth) {
          nextOffset -= loopWidth;
          wrappedShift = items.length;
        }
        offsetRef.current = nextOffset;

        if (trackRef.current) {
          trackRef.current.style.transform = `translate3d(${-nextOffset.toFixed(2)}px, 0, 0)`;
        }

        const autoRaw = computeCompletedRaw(nextOffset, viewportWidthRef.current);
        const autoItem = ((autoRaw % items.length) + items.length) % items.length;

        // 若用户曾手动点选某卡，待下一张新卡片从右侧完整展示进场时自动交回连续同步
        if (manualPinRef.current) {
          if (wrappedShift > 0) {
            manualPinRef.current.rawIdx -= wrappedShift;
            manualPinRef.current.baseAutoRaw -= wrappedShift;
          }
          if (autoRaw !== manualPinRef.current.baseAutoRaw) {
            manualPinRef.current = null;
          }
        }

        const nextRaw = manualPinRef.current ? manualPinRef.current.rawIdx : autoRaw;
        const nextItem = manualPinRef.current ? manualPinRef.current.itemIdx : autoItem;

        if (
          nextRaw !== lastStateRef.current.rawIdx ||
          nextItem !== lastStateRef.current.itemIdx
        ) {
          lastStateRef.current = { rawIdx: nextRaw, itemIdx: nextItem };
          setActiveState({ rawIdx: nextRaw, itemIdx: nextItem });
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [computeCompletedRaw, isSceneActive, items.length, loopWidth]);

  const activeItem = items[activeState.itemIdx] ?? items[0];

  // 下方商品详情双阶段「离开 + 进入」交错过渡：旧详情向左柔和退场，新详情从右侧丝滑入场
  useEffect(() => {
    setDetailTransition((prev) => {
      if (prev.current.id === activeItem.id) return prev;
      if (initialSnapPendingRef.current) {
        initialSnapPendingRef.current = false;
        return { current: activeItem, exiting: null, seq: prev.seq };
      }
      return { current: activeItem, exiting: prev.current, seq: prev.seq + 1 };
    });
  }, [activeItem]);

  useEffect(() => {
    if (!detailTransition.exiting) return;
    if (exitClearTimerRef.current !== null) {
      window.clearTimeout(exitClearTimerRef.current);
    }
    exitClearTimerRef.current = window.setTimeout(() => {
      setDetailTransition((prev) => (prev.exiting ? { ...prev, exiting: null } : prev));
      exitClearTimerRef.current = null;
    }, 380);
    return () => {
      if (exitClearTimerRef.current !== null) {
        window.clearTimeout(exitClearTimerRef.current);
        exitClearTimerRef.current = null;
      }
    };
  }, [detailTransition.exiting, detailTransition.seq]);

  const handleManualSelect = (globalIdx: number) => {
    const itemIdx = ((globalIdx % items.length) + items.length) % items.length;
    const currentAutoRaw = computeCompletedRaw(offsetRef.current, viewportWidthRef.current);
    manualPinRef.current = { rawIdx: globalIdx, itemIdx, baseAutoRaw: currentAutoRaw };
    lastStateRef.current = { rawIdx: globalIdx, itemIdx };
    setActiveState({ rawIdx: globalIdx, itemIdx });
  };

  const renderDetailCard = (item: SyncedConveyorProduct, mode: "entering" | "exiting", seq: number) => {
    const animateEnter = mode === "entering" && seq > 0;
    return (
      <div
        key={`${mode}-${item.id}-${seq}`}
        data-testid={mode === "entering" ? `sticky-${testIdPrefix}-detail` : undefined}
        data-active-product-id={mode === "entering" ? item.id : undefined}
        aria-hidden={mode === "exiting" ? true : undefined}
        className={cn(
          "flex h-full flex-col justify-between rounded-[22px] border border-[#8A5E3A]/15 bg-white/95 p-4 shadow-sm",
          mode === "exiting"
            ? cn("pointer-events-none absolute inset-0 z-0", styles.syncDetailLeave)
            : cn("relative z-10", animateEnter && styles.syncDetailEnter)
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#EFE3D6] bg-white p-1 shadow-sm">
              <img src={item.logo} alt={item.name} className="h-full w-full rounded-xl object-contain" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-extrabold text-[#17120E]">{item.name}</span>
                <span className="rounded-full bg-[#FAF0E4] px-2.5 py-0.5 text-[10.5px] font-bold text-[#9A4B24]">
                  {item.highlight}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-[#645345]">{item.detail}</p>
            </div>
          </div>
          <Link
            href={localizeStorefrontHref(item.href, locale)}
            tabIndex={mode === "exiting" ? -1 : undefined}
            onClick={(e) => onNavigateClick(e, localizeStorefrontHref(item.href, locale))}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#D96325] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#C24D18]"
          >
            <span>前往选购</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div
          className={cn(
            "flex flex-wrap items-center gap-1.5 border-y border-[#EFE4D7] py-2 text-[11px] font-semibold text-[#6E5C4E]",
            animateEnter && styles.syncDetailChild1
          )}
        >
          <span className="mr-1 text-[#9A7A62]">{item.tagHeading}</span>
          {item.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-[#EDE2D6] bg-[#FCF9F4] px-2.5 py-0.5 text-[#3C2F26]"
            >
              {tag}
            </span>
          ))}
        </div>

        <div className={cn("grid grid-cols-3 gap-2 text-center text-xs", animateEnter && styles.syncDetailChild2)}>
          {item.perks.map((perk) => (
            <div key={perk.title} className="rounded-xl bg-[#FCF9F4] px-2.5 py-2 ring-1 ring-[#EDE2D6]">
              <div className="font-extrabold text-[#17120E]">{perk.title}</div>
              <div className="mt-0.5 truncate text-[10.5px] text-[#7A685B]">{perk.sub}</div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="flex h-full flex-col justify-between gap-3"
    >
      {/* 上面第一栏：连续匀速从右向左滚动带（右侧 Logo 先露头，整张卡完整展露瞬间驱动下方详情同步切换） */}
      <div
        ref={viewportRef}
        data-testid={`sticky-${testIdPrefix}-reel`}
        className={cn("relative w-full overflow-hidden py-0.5", styles.conveyorContinuousViewport)}
      >
        <div
          ref={trackRef}
          className={styles.conveyorContinuousTrack}
        >
          {tripledItems.map((item, idx) => {
            const isClone = idx >= items.length;
            const isFocus = idx === activeState.rawIdx;
            return (
              <button
                key={`${item.id}-${idx}`}
                type="button"
                aria-hidden={isClone || undefined}
                data-nosnippet={isClone ? "true" : undefined}
                tabIndex={isClone ? -1 : undefined}
                data-conveyor-focus={isFocus ? "true" : "false"}
                onClick={() => handleManualSelect(idx)}
                className={cn(
                  "group relative flex w-[186px] shrink-0 flex-col justify-between overflow-hidden rounded-[20px] border p-3 text-left transition-[border-color,background-color,box-shadow,opacity] duration-300",
                  isFocus
                    ? "border-[#D96325]/60 bg-white opacity-100 shadow-[0_14px_28px_-16px_rgba(184,69,20,0.45)]"
                    : "border-[#8A5E3A]/15 bg-white/85 opacity-85 hover:border-[#D96325]/35 hover:bg-white hover:opacity-100"
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#EFE3D6] bg-white p-0.5 shadow-sm">
                    <img src={item.logo} alt={item.name} className="h-full w-full rounded-lg object-contain" />
                  </span>
                  <span className="inline-flex items-center gap-1.5 truncate font-mono text-[10px] font-black text-[#9A7A62]">
                    {isFocus ? (
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#D96325]" />
                    ) : null}
                    <span>{item.code}</span>
                  </span>
                </div>
                <div className="mt-2.5">
                  <div className="truncate text-[13.5px] font-extrabold text-[#17120E]">{item.name}</div>
                  <div className="mt-0.5 truncate text-[11px] font-bold text-[#C24D18]">{item.highlight}</div>
                </div>
                {/* 当前完整展露焦点的底缘焦糖微光丝 */}
                <span
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute inset-x-3 bottom-0 h-[2.5px] rounded-full bg-gradient-to-r from-[#D96325] to-[#E99455] transition-opacity duration-300",
                    isFocus ? "opacity-100" : "opacity-0"
                  )}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* 下面对应商品详情双阶段过渡舞台：旧详情向左温柔退场，新详情从右侧细腻滑入 */}
      <div className="relative min-h-[218px] flex-1 overflow-hidden rounded-[22px]">
        {detailTransition.exiting
          ? renderDetailCard(detailTransition.exiting, "exiting", detailTransition.seq)
          : null}
        {renderDetailCard(detailTransition.current, "entering", detailTransition.seq)}
      </div>

      {/* 底部静稳单行亮点提示 + 查看全部入口（取消反向二次跑马灯，避免上下对冲疲劳） */}
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#8A5E3A]/10 bg-[#FAF4EC]/90 px-3.5 py-2 text-xs">
        <div className="flex min-w-0 flex-1 items-center gap-2 truncate font-semibold text-[#5A493C]">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
          <span className="truncate">{tickerItems[activeState.itemIdx % tickerItems.length]}</span>
        </div>
        <Link
          href={allHref}
          onClick={(e) => onNavigateClick(e, allHref)}
          className="inline-flex shrink-0 items-center gap-1 font-bold text-[#C24D18] hover:underline"
        >
          <span>{allLabel}</span>
          <ArrowRight className="h-3 w-3" />
        </Link>
      </div>
    </div>
  );
}

/**
 * 全球接码同步滚动剧场（与国际通讯卡等四大商品分类完全一致的引擎）：
 * 顶部 8 国节点卡片以 58px/s 纯 GPU requestAnimationFrame 匀速连续从右向左滚动；
 * 卡片完整展露进视口的那一帧，下方「晨雾香槟实时收件箱」立即以左滑退出 + 右滑进入双阶段细腻同步切换为该国家。
 */
function SyncedGlobalSmsStage({
  items,
  isSceneActive,
  locale = "zh-CN",
  onNavigateClick,
}: {
  items: readonly LiveSmsNodeSpec[];
  isSceneActive: boolean;
  locale?: CatalogSeoLocale;
  onNavigateClick: (event: ReactMouseEvent<HTMLAnchorElement>, href: string) => void;
}) {
  const CARD_W = 168;
  const CARD_GAP = 12;
  const STEP_PX = CARD_W + CARD_GAP;
  const SPEED_PX_PER_SEC = 42;
  const loopWidth = items.length * STEP_PX;

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const viewportWidthRef = useRef<number>(580);
  const offsetRef = useRef<number>(0);
  const initializedRef = useRef<boolean>(false);
  const pausedRef = useRef<boolean>(false);
  const initialSnapPendingRef = useRef<boolean>(false);
  const exitClearTimerRef = useRef<number | null>(null);
  const manualPinRef = useRef<{ rawIdx: number; itemIdx: number; baseAutoRaw: number } | null>(null);
  const lastStateRef = useRef<{ rawIdx: number; itemIdx: number }>({
    rawIdx: items.length,
    itemIdx: 0,
  });

  const [paused, setPaused] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeState, setActiveState] = useState<{ rawIdx: number; itemIdx: number }>({
    rawIdx: items.length,
    itemIdx: 0,
  });
  const [detailTransition, setDetailTransition] = useState<{
    current: LiveSmsNodeSpec;
    exiting: LiveSmsNodeSpec | null;
    seq: number;
  }>(() => ({
    current: items[0],
    exiting: null,
    seq: 0,
  }));

  const [hasMounted, setHasMounted] = useState(false);
  useEffect(() => {
    setHasMounted(true);
  }, []);
  const tripledItems = useMemo(() => (hasMounted ? [...items, ...items, ...items] : items), [hasMounted, items]);

  const computeCompletedRaw = useCallback(
    (offset: number, vpWidth: number) => {
      const revealEdge = Math.max(CARD_W + 8, vpWidth - 6);
      return Math.floor((offset + revealEdge - CARD_W) / STEP_PX);
    },
    [CARD_W, STEP_PX]
  );

  const alignInitialOffset = useCallback(
    (vpWidth: number, startItemIdx: number) => {
      if (loopWidth <= 0) return;
      const revealEdge = Math.max(CARD_W + 8, vpWidth - 6);
      const rawInit = (items.length + startItemIdx) * STEP_PX - (revealEdge - CARD_W) + 18;
      const wrapped = ((rawInit % loopWidth) + loopWidth) % loopWidth;
      offsetRef.current = wrapped;
      if (trackRef.current) {
        trackRef.current.style.transform = `translate3d(${-wrapped.toFixed(2)}px, 0, 0)`;
      }
      const rawIdx = computeCompletedRaw(wrapped, vpWidth);
      const itemIdx = ((rawIdx % items.length) + items.length) % items.length;
      lastStateRef.current = { rawIdx, itemIdx };
      initialSnapPendingRef.current = true;
      setActiveState({ rawIdx, itemIdx });
    },
    [CARD_W, STEP_PX, computeCompletedRaw, items.length, loopWidth]
  );

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const syncWidth = () => {
      const w = vp.clientWidth;
      if (w > 0) {
        viewportWidthRef.current = w;
        if (!initializedRef.current) {
          initializedRef.current = true;
          const randomStartIdx = items.length > 1 ? Math.floor(Math.random() * items.length) : 0;
          alignInitialOffset(w, randomStartIdx);
        }
      }
    };
    syncWidth();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(syncWidth);
    ro.observe(vp);
    return () => ro.disconnect();
  }, [alignInitialOffset, items.length]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    if (!isSceneActive || typeof window === "undefined" || loopWidth <= 0) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;

    let rafId = 0;
    let lastTs = 0;

    const tick = (ts: number) => {
      if (!lastTs) lastTs = ts;
      const dt = Math.min(0.06, Math.max(0, (ts - lastTs) / 1000));
      lastTs = ts;

      if (!pausedRef.current && document.documentElement.dataset.storefrontNavigating !== "true") {
        let nextOffset = offsetRef.current + SPEED_PX_PER_SEC * dt;
        let wrappedShift = 0;
        if (nextOffset >= loopWidth) {
          nextOffset -= loopWidth;
          wrappedShift = items.length;
        }
        offsetRef.current = nextOffset;

        if (trackRef.current) {
          trackRef.current.style.transform = `translate3d(${-nextOffset.toFixed(2)}px, 0, 0)`;
        }

        const autoRaw = computeCompletedRaw(nextOffset, viewportWidthRef.current);
        const autoItem = ((autoRaw % items.length) + items.length) % items.length;

        if (manualPinRef.current) {
          if (wrappedShift > 0) {
            manualPinRef.current.rawIdx -= wrappedShift;
            manualPinRef.current.baseAutoRaw -= wrappedShift;
          }
          if (autoRaw !== manualPinRef.current.baseAutoRaw) {
            manualPinRef.current = null;
          }
        }

        const nextRaw = manualPinRef.current ? manualPinRef.current.rawIdx : autoRaw;
        const nextItem = manualPinRef.current ? manualPinRef.current.itemIdx : autoItem;

        if (
          nextRaw !== lastStateRef.current.rawIdx ||
          nextItem !== lastStateRef.current.itemIdx
        ) {
          lastStateRef.current = { rawIdx: nextRaw, itemIdx: nextItem };
          setActiveState({ rawIdx: nextRaw, itemIdx: nextItem });
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [computeCompletedRaw, isSceneActive, items.length, loopWidth]);

  const activeItem = items[activeState.itemIdx] ?? items[0];

  useEffect(() => {
    setDetailTransition((prev) => {
      if (prev.current.id === activeItem.id) return prev;
      if (initialSnapPendingRef.current) {
        initialSnapPendingRef.current = false;
        return { current: activeItem, exiting: null, seq: prev.seq };
      }
      return { current: activeItem, exiting: prev.current, seq: prev.seq + 1 };
    });
  }, [activeItem]);

  useEffect(() => {
    if (!detailTransition.exiting) return;
    if (exitClearTimerRef.current !== null) {
      window.clearTimeout(exitClearTimerRef.current);
    }
    exitClearTimerRef.current = window.setTimeout(() => {
      setDetailTransition((prev) => (prev.exiting ? { ...prev, exiting: null } : prev));
      exitClearTimerRef.current = null;
    }, 380);
    return () => {
      if (exitClearTimerRef.current !== null) {
        window.clearTimeout(exitClearTimerRef.current);
        exitClearTimerRef.current = null;
      }
    };
  }, [detailTransition.exiting, detailTransition.seq]);

  const handleManualSelect = (globalIdx: number) => {
    const itemIdx = ((globalIdx % items.length) + items.length) % items.length;
    const currentAutoRaw = computeCompletedRaw(offsetRef.current, viewportWidthRef.current);
    manualPinRef.current = { rawIdx: globalIdx, itemIdx, baseAutoRaw: currentAutoRaw };
    lastStateRef.current = { rawIdx: globalIdx, itemIdx };
    setActiveState({ rawIdx: globalIdx, itemIdx });
  };

  const handleCopyCode = (item: LiveSmsNodeSpec) => {
    const clean = item.code.replace(/\s+/g, "");
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(clean).catch(() => undefined);
    }
    setCopiedId(item.id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === item.id ? null : prev));
    }, 1600);
  };

  const renderInboxCard = (item: LiveSmsNodeSpec, mode: "entering" | "exiting", seq: number) => {
    const animateEnter = mode === "entering" && seq > 0;
    const isCopied = copiedId === item.id;
    return (
      <div
        key={`${mode}-${item.id}-${seq}`}
        data-testid={mode === "entering" ? "sticky-sms-detail" : undefined}
        data-active-sms-id={mode === "entering" ? item.id : undefined}
        aria-hidden={mode === "exiting" ? true : undefined}
        className={cn(
          "flex h-full flex-col justify-between rounded-[22px] p-4 text-[#241B15]",
          styles.champagneInboxSurface,
          mode === "exiting"
            ? cn("pointer-events-none absolute inset-0 z-0", styles.syncDetailLeave)
            : cn("relative z-10", animateEnter && styles.syncDetailEnter)
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2.5 text-xs font-extrabold text-[#17120E]">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white font-mono text-[11px] font-black text-[#C24D18] shadow-sm ring-1 ring-[#EAD9C6]">
              {item.iso}
            </span>
            <div>
              <div className="text-[13px] font-extrabold text-[#17120E]">
                {item.country}云端实时收件箱 · {item.dial}
              </div>
              <div className="font-mono text-[10.5px] font-semibold text-emerald-700">{item.latency}</div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono text-[10.5px] font-bold text-emerald-700 ring-1 ring-emerald-200">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            在线演示
          </span>
        </div>

        <div
          className={cn(
            "flex items-center justify-between gap-3 rounded-xl border border-[#E6D8C8] bg-white px-4 py-3 shadow-sm",
            animateEnter && styles.syncDetailChild1
          )}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-[#FAF0E4] px-2 py-0.5 font-mono text-[10px] font-extrabold text-[#9A4B24]">
                {item.regionTag}
              </span>
              <span className="truncate font-mono text-xs font-extrabold text-[#17120E]">{item.phone}</span>
            </div>
            <div className="mt-1 font-mono text-[11px] text-[#7A685B]">{item.service}</div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="font-mono text-xl font-black tracking-[0.14em] text-[#C24D18]">
              {item.code}
            </span>
            <button
              type="button"
              tabIndex={mode === "exiting" ? -1 : undefined}
              onClick={() => handleCopyCode(item)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E6D8C8] bg-[#FCF9F4] px-2.5 py-1 text-[11px] font-bold text-[#3C2F26] transition hover:border-[#D96325]/45 hover:bg-white hover:text-[#C24D18]"
            >
              {isCopied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
              <span>{isCopied ? "已复制" : "复制"}</span>
            </button>
          </div>
        </div>

        <div className={cn("space-y-2", animateEnter && styles.syncDetailChild2)}>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="mr-0.5 font-semibold text-[#8E7866]">热门项目：</span>
            {item.hotApps.map((proj) => (
              <span
                key={proj}
                className="inline-flex items-center gap-1 rounded-full border border-[#EDE2D6] bg-white px-2.5 py-0.5 font-semibold text-[#3C2F26]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <span>{proj}</span>
              </span>
            ))}
          </div>
          <div className="flex items-center justify-between rounded-xl border border-[#EDE2D6] bg-white/75 px-3.5 py-1.5 text-[11px] text-[#6E5C4E]">
            <span className="font-mono">
              备用线路 · {item.standbyTag} {item.standbyPhone}
            </span>
            <span className="font-semibold text-emerald-700">未收到自动退余额</span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      data-testid="flagship-showcase-03"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="flex h-full flex-col justify-between gap-3"
    >
      {/* 上面第一栏：8 国云端节点匀速连续从右向左滚动带（整张节点卡完整露入视口瞬间驱动下方收件箱同步切换） */}
      <div
        ref={viewportRef}
        data-testid="sticky-sms-reel"
        className={cn("relative w-full overflow-hidden py-0.5", styles.conveyorContinuousViewport)}
      >
        <div ref={trackRef} className={styles.conveyorContinuousTrack}>
          {tripledItems.map((item, idx) => {
            const isClone = idx >= items.length;
            const isFocus = idx === activeState.rawIdx;
            return (
              <button
                key={`${item.id}-${idx}`}
                type="button"
                aria-hidden={isClone || undefined}
                data-nosnippet={isClone ? "true" : undefined}
                tabIndex={isClone ? -1 : undefined}
                data-conveyor-focus={isFocus ? "true" : "false"}
                onClick={() => handleManualSelect(idx)}
                className={cn(
                  "group relative flex w-[168px] shrink-0 flex-col justify-between overflow-hidden rounded-[20px] border p-3 text-left transition-[border-color,background-color,box-shadow,opacity] duration-300",
                  isFocus
                    ? "border-[#D96325]/60 bg-white opacity-100 shadow-[0_14px_28px_-16px_rgba(184,69,20,0.45)]"
                    : "border-[#8A5E3A]/15 bg-white/85 opacity-85 hover:border-[#D96325]/35 hover:bg-white hover:opacity-100"
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border font-mono text-xs font-black shadow-sm transition-colors",
                      isFocus
                        ? "border-[#D96325]/35 bg-[#FAF0E4] text-[#C24D18]"
                        : "border-[#EFE3D6] bg-white text-[#4A3A2F]"
                    )}
                  >
                    {item.iso}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-black text-[#9A7A62]">
                    {isFocus ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#D96325]" /> : null}
                    <span>{item.dial}</span>
                  </span>
                </div>
                <div className="mt-2.5">
                  <div className="truncate text-[13.5px] font-extrabold text-[#17120E]">{item.country}节点</div>
                  <div className="mt-0.5 truncate font-mono text-[11px] font-bold text-emerald-700">{item.latency}</div>
                </div>
                <span
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute inset-x-3 bottom-0 h-[2.5px] rounded-full bg-gradient-to-r from-[#D96325] to-[#E99455] transition-opacity duration-300",
                    isFocus ? "opacity-100" : "opacity-0"
                  )}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* 下半部分：晨雾香槟实时收件箱双阶段过渡舞台（旧国家左滑离开，新国家右滑进入） */}
      <div className="relative min-h-[234px] flex-1 overflow-hidden rounded-[22px]">
        {detailTransition.exiting
          ? renderInboxCard(detailTransition.exiting, "exiting", detailTransition.seq)
          : null}
        {renderInboxCard(detailTransition.current, "entering", detailTransition.seq)}
      </div>

      {/* 底部静稳能力提示 + 入口（去除与上方滚动对冲的反向跑马灯） */}
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#8A5E3A]/10 bg-[#FAF4EC]/90 px-3.5 py-2 text-xs">
        <div className="flex min-w-0 flex-1 items-center gap-2 truncate font-semibold text-[#5A493C]">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
          <span className="truncate">{GLOBAL_SMS_SCROLL_TICKER[activeState.itemIdx % GLOBAL_SMS_SCROLL_TICKER.length]}</span>
        </div>
        <Link
          href={localizeStorefrontHref("/temp-phone", locale)}
          onClick={(e) => onNavigateClick(e, localizeStorefrontHref("/temp-phone", locale))}
          className="inline-flex shrink-0 items-center gap-1 font-bold text-[#C24D18] hover:underline"
        >
          <span>打开全球接码</span>
          <ArrowRight className="h-3 w-3" />
        </Link>
      </div>
    </div>
  );
}

function condenseMarqueeTitle(raw: string): string {
  const cleaned = raw.replace(/^【[^】]{1,24}】\s*/, "").replace(/（[^）]*）|\([^)]*\)/g, "").trim();
  const segments = cleaned
    .split(/\s*[|｜]\s*/)
    .map((s) => s.trim())
    .filter((s) => s && !/下单联系|按需定制|联系客服|独享|质保|包邮/.test(s));
  const head = segments[0] ?? cleaned;
  return head.length > 18 ? head.slice(0, 18) : head;
}

function useAnimatedCount(target: number, durationMs = 850): number {
  const [value, setValue] = useState(target);
  const prevRef = useRef(0);

  useEffect(() => {
    if (target <= 0 || typeof window === "undefined") {
      setValue(target);
      return;
    }
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      prevRef.current = target;
      setValue(target);
      return;
    }
    const startVal = prevRef.current;
    const diff = target - startVal;
    if (diff === 0) return;

    let rafId = 0;
    const startAt = performance.now();
    const tick = (now: number) => {
      const elapsed = Math.min(1, (now - startAt) / durationMs);
      const eased = 1 - Math.pow(2, -10 * elapsed);
      const current = Math.round(startVal + diff * eased);
      setValue(current);
      if (elapsed < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        prevRef.current = target;
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [target, durationMs]);

  return value;
}

const spotlightRafByEl = new WeakMap<HTMLElement, number>();

function handleSpotlightMove(event: ReactPointerEvent<HTMLElement>) {
  const target = event.currentTarget;
  const clientX = event.clientX;
  const clientY = event.clientY;
  if (spotlightRafByEl.has(target)) return;
  const id = window.requestAnimationFrame(() => {
    spotlightRafByEl.delete(target);
    const rect = target.getBoundingClientRect();
    target.style.setProperty("--mx", `${clientX - rect.left}px`);
    target.style.setProperty("--my", `${clientY - rect.top}px`);
  });
  spotlightRafByEl.set(target, id);
}

function handleTiltMove(event: ReactPointerEvent<HTMLElement>, maxDeg = 4.5) {
  const target = event.currentTarget;
  const clientX = event.clientX;
  const clientY = event.clientY;
  if (spotlightRafByEl.has(target)) return;
  const id = window.requestAnimationFrame(() => {
    spotlightRafByEl.delete(target);
    const rect = target.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const px = x / rect.width - 0.5;
    const py = y / rect.height - 0.5;
    target.style.setProperty("--mx", `${x}px`);
    target.style.setProperty("--my", `${y}px`);
    target.style.setProperty("--rx", `${(-py * maxDeg * 2).toFixed(2)}deg`);
    target.style.setProperty("--ry", `${(px * maxDeg * 2).toFixed(2)}deg`);
  });
  spotlightRafByEl.set(target, id);
}

function handleTiltLeave(event: ReactPointerEvent<HTMLElement>, restRx = "0deg", restRy = "0deg") {
  const target = event.currentTarget;
  target.style.setProperty("--rx", restRx);
  target.style.setProperty("--ry", restRy);
}

function SimGoldChipIcon({ dark }: { dark?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 36 28"
      className={cn(
        "h-7 w-9 shrink-0 rounded-md border",
        dark
          ? "border-[#E8B884]/45 bg-gradient-to-br from-[#E2BC8E] via-[#C38E59] to-[#8C5F32]"
          : "border-[#D6A672]/60 bg-gradient-to-br from-[#F7DFBE] via-[#DFB482] to-[#C28D54] shadow-[inset_0_1px_1px_rgba(255,255,255,0.7)]"
      )}
    >
      <path
        d="M12 1v26M24 1v26M1 9h11M24 9h11M1 19h11M24 19h11M12 14h12"
        stroke={dark ? "rgba(28,18,10,0.52)" : "rgba(92,58,24,0.42)"}
        strokeWidth="1.2"
        fill="none"
      />
    </svg>
  );
}

function ShowcaseActionLink({
  href,
  label,
  external,
  variant,
  darkSurface,
  onNavigateClick,
}: {
  href: string;
  label: string;
  external?: boolean;
  variant: "primary" | "secondary";
  darkSurface: boolean;
  onNavigateClick: (event: ReactMouseEvent<HTMLAnchorElement>, href: string) => void;
}) {
  const className = cn(
    "inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition-all duration-200 active:scale-[0.98]",
    variant === "primary"
      ? darkSurface
        ? "bg-white text-[#18181B] shadow-sm hover:bg-zinc-100"
        : "bg-[#1C1917] text-[#FAF6EF] shadow-[0_14px_28px_-14px_rgba(28,25,23,0.55)] hover:bg-[#2E2925]"
      : darkSurface
        ? "border border-white/20 bg-white/8 text-white hover:border-white/38 hover:bg-white/15"
        : "border border-[#241B15]/15 bg-white/90 text-[#241B15] shadow-[0_4px_12px_-8px_rgba(89,56,30,0.2)] hover:border-[#241B15]/32 hover:bg-white"
  );

  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
        <span>{label}</span>
        <ArrowUpRight className="h-4 w-4 shrink-0" />
      </a>
    );
  }

  return (
    <Link href={href} onClick={(e) => onNavigateClick(e, href)} className={className}>
      <span>{label}</span>
      <ArrowRight className="h-4 w-4 shrink-0" />
    </Link>
  );
}

/** 关联生态品牌专属图标 Logo（等比放大 30%） */
function PartnerBrandGlyph({ kind }: { kind: PartnerPromoSlot["visualKind"] }) {
  if (kind === "token-relay") {
    return (
      <span className="flex h-[58px] w-[58px] shrink-0 items-center justify-center">
        <img
          src="/assets/showcase/weavetok-logo.webp?v=20261217"
          alt="Weave Tok Logo"
          className="h-full w-full object-contain drop-shadow-[0_4px_10px_rgba(92,118,196,0.22)]"
        />
      </span>
    );
  }

  return (
    <span className="flex h-[58px] w-[58px] shrink-0 items-center justify-center">
      <img
        src="/assets/showcase/naifu-cloud-logo.webp?v=20261217"
        alt="奶芙云 Logo"
        className="h-full w-full object-contain drop-shadow-[0_4px_10px_rgba(124,92,196,0.2)]"
      />
    </span>
  );
}

/** 关联生态引流高定展台视觉组件（3D 艺术头图 + 真实模型/节点微缩生态带） */
function PartnerPromoVisual({ slot }: { slot: PartnerPromoSlot }) {
  const hasLink = Boolean(slot.href && slot.href.trim().length > 0);
  const isTokenRelay = slot.visualKind === "token-relay";

  const bannerStage = (
    <div
      className={cn(
        "relative h-[206px] w-full overflow-hidden rounded-[22px] border xl:h-[220px]",
        isTokenRelay
          ? "border-[#8A5E3A]/14 bg-[#F6EFE6]"
          : "border-[#8D74BA]/16 bg-[#F6F1F8]"
      )}
    >
      {slot.coverImage ? (
        <img
          src={slot.coverImage}
          alt={slot.title}
          className="absolute inset-0 z-0 h-full w-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-[1.03]"
        />
      ) : null}

      {/* 左侧克制柔光呼吸遮罩，保证左侧文字高清通透同时右侧 3D 艺术雕塑完全通透展示 */}
      <div
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{
          background: isTokenRelay
            ? "linear-gradient(96deg, rgba(251,247,241,0.97) 0%, rgba(251,247,241,0.90) 42%, rgba(251,247,241,0.22) 66%, rgba(251,247,241,0) 100%)"
            : "linear-gradient(96deg, rgba(251,248,245,0.97) 0%, rgba(251,248,245,0.90) 42%, rgba(248,244,252,0.20) 66%, rgba(248,244,252,0) 100%)",
        }}
      />

      {/* 右上角实时在线域名微标 */}
      <div className="absolute right-3.5 top-3.5 z-10 inline-flex items-center gap-1.5 rounded-full border border-white/90 bg-white/90 px-3 py-1 font-mono text-[11px] font-bold text-[#2D241E] shadow-[0_6px_16px_-10px_rgba(24,18,12,0.28)]">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        <span>{slot.domainLabel || slot.badge}</span>
      </div>

      {/* 左侧品牌名片与核心实绩指标 */}
      <div className="relative z-10 flex h-full max-w-[62%] flex-col justify-between p-5">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <PartnerBrandGlyph kind={slot.visualKind} />
            <div className="min-w-0">
              <h3 className="truncate text-[23px] font-black leading-tight tracking-[-0.025em] text-[#17120E]">
                {slot.title}
              </h3>
              {slot.tagline ? (
                <div className="mt-0.5 truncate text-[11.5px] font-bold text-[#8B5532]">
                  {slot.tagline}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {slot.metrics && slot.metrics.length > 0 ? (
          <div className="grid grid-cols-3 gap-2 pt-2">
            {slot.metrics.map((metric) => (
              <div
                key={metric.label}
                className="rounded-xl border border-[#8A5E3A]/12 bg-white/90 px-2.5 py-1.5 shadow-[0_4px_12px_-10px_rgba(24,18,12,0.25)]"
              >
                <div className="font-mono text-[14px] font-black leading-tight text-[#17120E]">
                  {metric.value}
                </div>
                <div className="mt-0.5 truncate text-[10px] font-semibold text-[#7A685B]">
                  {metric.label}
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      {hasLink ? (
        <a
          href={slot.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${slot.ctaLabel}（${slot.domainLabel || slot.badge}）`}
          className="block rounded-[22px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C24D18]"
        >
          {bannerStage}
        </a>
      ) : (
        bannerStage
      )}

      {isTokenRelay ? (
        <div className="rounded-2xl border border-[#8A5E3A]/12 bg-[#FCF9F4] p-3.5">
          <div className="grid grid-cols-5 gap-1.5">
            {[
              { name: "OpenAI", icon: "/assets/ai-chatgpt-icon.jpg" },
              { name: "Claude", icon: "/assets/ai-claude-icon.jpg" },
              { name: "Gemini", icon: "/assets/ai-gemini-icon.jpg" },
              { name: "Grok", icon: "/assets/ai-grok-icon.jpg" },
              { name: "DeepSeek", icon: "/assets/ai-deepseek-icon.svg" },
            ].map((m) => (
              <div
                key={m.name}
                className="flex h-9 items-center justify-center gap-1 rounded-xl border border-[#EDE2D6] bg-white px-2"
              >
                <img src={m.icon} alt={m.name} className="h-4 w-4 shrink-0 rounded object-cover" />
                <span className="truncate text-[10.5px] font-bold text-[#17120E]">{m.name}</span>
              </div>
            ))}
          </div>
          {slot.clients && slot.clients.length > 0 ? (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-[#EADBC9] bg-white/85 px-3 py-2 text-[10.5px] font-semibold text-[#6A584B]">
              <span className="shrink-0 font-bold text-[#9A4B24]">直连客户端</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {slot.clients.slice(0, 4).map((client) => (
                  <span
                    key={client}
                    className="rounded-md bg-[#FAF3EA] px-2 py-0.5 font-mono text-[10px] font-bold text-[#3C2F26]"
                  >
                    {client}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="rounded-2xl border border-[#8A5E3A]/12 bg-[#FCF9F4] p-3.5">
          <div className="grid grid-cols-4 gap-2">
            {[
              { code: "HK", name: "中国香港" },
              { code: "JP", name: "日本东京" },
              { code: "SG", name: "新加坡" },
              { code: "US", name: "美国西岸" },
            ].map((node) => (
              <div
                key={node.code}
                className="flex h-9 items-center justify-between rounded-xl border border-[#EDE2D6] bg-white px-2.5 text-[11px]"
              >
                <span className="truncate font-bold text-[#17120E]">{node.name}</span>
                <span className="shrink-0 font-mono text-[10px] font-extrabold text-[#7B61C9]">
                  {node.code}
                </span>
              </div>
            ))}
          </div>
          {slot.clients && slot.clients.length > 0 ? (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-[#EADBC9] bg-white/85 px-3 py-2 text-[10.5px] font-semibold text-[#6A584B]">
              <span className="shrink-0 font-bold text-[#7B61C9]">一键导入</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {slot.clients.map((client) => (
                  <span
                    key={client}
                    className="rounded-md bg-[#F5F1FC] px-2 py-0.5 font-mono text-[10px] font-bold text-[#463675]"
                  >
                    {client}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function DeveloperApiDemoTerminal() {
  const [apiDemoIndex, setApiDemoIndex] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
    const timer = window.setInterval(() => {
      if (document.hidden || document.documentElement.dataset.storefrontNavigating === "true") return;
      setApiDemoIndex((prev) => (prev + 1) % LIVE_API_DEMOS.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, []);

  const activeApiDemo = LIVE_API_DEMOS[apiDemoIndex % LIVE_API_DEMOS.length];

  return (
    <div className="relative z-10 my-5 rounded-2xl border border-white/10 bg-black/45 p-3.5 font-mono text-[11px] leading-5">
      <div className="flex items-center justify-between pb-2 text-[10px] text-white/42">
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-rose-400/75" />
          <span className="h-2 w-2 rounded-full bg-amber-400/75" />
          <span className="h-2 w-2 rounded-full bg-emerald-400/75" />
          <span className="ml-1">REST v1</span>
        </div>
        <span>{`0${apiDemoIndex + 1}/03`}</span>
      </div>
      <div key={activeApiDemo.method} className={styles.liveFeedEnter}>
        <div className="truncate text-zinc-100">
          {activeApiDemo.method}
          <span aria-hidden="true" className={styles.terminalCursor} />
        </div>
        <div className="truncate text-zinc-400">{activeApiDemo.payload}</div>
        <div className="mt-1.5 truncate text-emerald-300">{activeApiDemo.response}</div>
      </div>
    </div>
  );
}

function HeroVariantsWithLiveSms({
  locale,
  heroDriftRef,
  onNavigateClick,
}: {
  locale?: CatalogSeoLocale;
  heroDriftRef: MutableRefObject<HTMLDivElement | null>;
  onNavigateClick: (event: ReactMouseEvent<HTMLAnchorElement>, href: string) => void;
}) {
  const [smsDemoIndex, setSmsDemoIndex] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
    const timer = window.setInterval(() => {
      if (document.hidden || document.documentElement.dataset.storefrontNavigating === "true") return;
      setSmsDemoIndex((prev) => (prev + 1) % LIVE_SMS_DEMOS.length);
    }, 6400);
    return () => window.clearInterval(timer);
  }, []);

  const activeSmsDemo = LIVE_SMS_DEMOS[smsDemoIndex % LIVE_SMS_DEMOS.length];

  return (
    <FlagshipHeroVariants
      locale={locale}
      heroDriftRef={heroDriftRef}
      activeSmsDemo={activeSmsDemo}
      onNavigateClick={onNavigateClick}
    />
  );
}

function MetalBalanceCardPreview() {
  const [balanceCardAutoSweeping, setBalanceCardAutoSweeping] = useState(false);
  const balanceCardHoveredRef = useRef(false);
  const balanceSweepTimerRef = useRef<number | null>(null);
  const balanceSweepEndTimerRef = useRef<number | null>(null);

  const clearBalanceCardSweepTimers = useCallback(() => {
    if (balanceSweepTimerRef.current !== null) {
      window.clearTimeout(balanceSweepTimerRef.current);
      balanceSweepTimerRef.current = null;
    }
    if (balanceSweepEndTimerRef.current !== null) {
      window.clearTimeout(balanceSweepEndTimerRef.current);
      balanceSweepEndTimerRef.current = null;
    }
  }, []);

  const scheduleBalanceCardSweep = useCallback(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
    clearBalanceCardSweepTimers();
    balanceSweepTimerRef.current = window.setTimeout(() => {
      balanceSweepTimerRef.current = null;
      if (balanceCardHoveredRef.current) return;
      setBalanceCardAutoSweeping(true);
      balanceSweepEndTimerRef.current = window.setTimeout(() => {
        balanceSweepEndTimerRef.current = null;
        setBalanceCardAutoSweeping(false);
        if (!balanceCardHoveredRef.current) {
          scheduleBalanceCardSweep();
        }
      }, 920);
    }, 6000);
  }, [clearBalanceCardSweepTimers]);

  useEffect(() => {
    scheduleBalanceCardSweep();
    return () => clearBalanceCardSweepTimers();
  }, [scheduleBalanceCardSweep, clearBalanceCardSweepTimers]);

  const handleBalanceCardPointerEnter = useCallback(() => {
    balanceCardHoveredRef.current = true;
    clearBalanceCardSweepTimers();
    setBalanceCardAutoSweeping(false);
  }, [clearBalanceCardSweepTimers]);

  const handleBalanceCardPointerLeave = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      handleTiltLeave(event, "4deg", "-6deg");
      balanceCardHoveredRef.current = false;
      scheduleBalanceCardSweep();
    },
    [scheduleBalanceCardSweep]
  );

  return (
    <div
      onPointerEnter={handleBalanceCardPointerEnter}
      onPointerMove={(e) => handleTiltMove(e, 6.5)}
      onPointerLeave={handleBalanceCardPointerLeave}
      className={cn(
        "cursor-pointer rounded-2xl border border-white/95 p-5",
        styles.metalBalanceCard,
        balanceCardAutoSweeping && styles.metalBalanceCardAutoSweep
      )}
    >
      <div className="flex items-center justify-between">
        <span className="text-[10.5px] font-bold tracking-[0.2em] text-[#8B532C]">
          账户余额卡
        </span>
      </div>
      <div className="mt-5 flex items-center justify-between">
        <SimGoldChipIcon dark={false} />
        <span className="font-mono text-[11px] font-bold tracking-[0.22em] text-[#8B532C]/65">
          •••• 2026
        </span>
      </div>
      <div className="mt-5 text-[19px] font-black leading-snug tracking-tight text-[#241B15]">
        预存秒付 · 便捷结账
      </div>
    </div>
  );
}

function MobileHomeWithLiveState({
  locale,
  totalProducts,
  hasLiveCounts,
  counts,
  mobileSecondaryItems,
  onNavigateClick,
}: {
  locale?: CatalogSeoLocale;
  totalProducts: number;
  hasLiveCounts: boolean;
  counts: { sim?: number; digital?: number; ai?: number; gift?: number };
  mobileSecondaryItems: FlagshipMobileSecondaryItem[];
  onNavigateClick: (event: ReactMouseEvent<HTMLAnchorElement>, href: string) => void;
}) {
  const animatedTotalProducts = useAnimatedCount(totalProducts, 900);
  const [smsDemoIndex, setSmsDemoIndex] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
    const timer = window.setInterval(() => {
      if (document.hidden || document.documentElement.dataset.storefrontNavigating === "true") return;
      setSmsDemoIndex((prev) => (prev + 1) % LIVE_SMS_DEMOS.length);
    }, 6400);
    return () => window.clearInterval(timer);
  }, []);

  const activeSmsDemo = LIVE_SMS_DEMOS[smsDemoIndex % LIVE_SMS_DEMOS.length];

  const handleCopyDemoCode = useCallback(() => {
    const clean = activeSmsDemo.code.replace(/\s+/g, "");
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(clean).catch(() => undefined);
    }
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1600);
  }, [activeSmsDemo.code]);

  return (
    <FlagshipMobileHome
      locale={locale}
      animatedTotalProducts={animatedTotalProducts}
      hasLiveCounts={hasLiveCounts}
      counts={counts}
      simItems={SIM_BRAND_SPECS}
      digitalItems={DIGITAL_CONVEYOR_SPECS}
      aiItems={AI_CONVEYOR_SPECS}
      giftItems={GIFT_CONVEYOR_SPECS}
      activeSmsDemo={activeSmsDemo}
      copiedCode={copiedCode}
      onCopyDemoCode={handleCopyDemoCode}
      mobileSecondaryItems={mobileSecondaryItems}
      onNavigateClick={onNavigateClick}
    />
  );
}

export default function FlagshipHomeExperience({
  locale = "zh-CN",
  isMobile,
  categories,
  mobileSecondaryItems,
  onNavigateClick,
}: FlagshipHomeExperienceProps) {
  const [hasMounted, setHasMounted] = useState(false);
  useEffect(() => {
    setHasMounted(true);
  }, []);
  const [activeSectionIndex, setActiveSectionIndex] = useState(0);
  const [stickyChapterIndex, setStickyChapterIndex] = useState(0);
  const [productChapterIndex, setProductChapterIndex] = useState(0);
  const [commsChapterIndex, setCommsChapterIndex] = useState(0);
  const [selectedApiEndpointId, setSelectedApiEndpointId] = useState<string>(API_SMS_ENDPOINTS[0].id);
  const [liveCounts, setLiveCounts] = useState<LiveCatalogCountsState | null>(null);
  const [marqueeProducts, setMarqueeProducts] = useState<LivingMarqueeProduct[]>(MARQUEE_FALLBACK_PRODUCTS);

  const stageRootRef = useRef<HTMLDivElement | null>(null);
  const heroDriftRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef<Array<HTMLElement | null>>([]);
  const chapterRefs = useRef<Array<HTMLDivElement | null>>([]);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const productTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const productTabsWrapRef = useRef<HTMLDivElement | null>(null);
  const productGridRef = useRef<HTMLDivElement | null>(null);
  const productStageWrapRef = useRef<HTMLDivElement | null>(null);
  const commsTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const commsTabsWrapRef = useRef<HTMLDivElement | null>(null);
  const commsGridRef = useRef<HTMLDivElement | null>(null);
  const commsStageWrapRef = useRef<HTMLDivElement | null>(null);
  const bottomSidebarAutoOpenRef = useRef<boolean>(false);
  const chapterLockRef = useRef<{ target: number; lockedAt: number; expiresAt: number } | null>(null);
  const sectionLockRef = useRef<{ target: number; lockedAt: number; expiresAt: number } | null>(null);
  const [pillStyle, setPillStyle] = useState<{ left: number; width: number }>({ left: 4, width: 0 });
  const [commsPillStyle, setCommsPillStyle] = useState<{ left: number; width: number }>({ left: 4, width: 0 });

  const navSections = useMemo(
    () => [
      { id: "screen-storefront", num: "01", label: "首页" },
      { id: "showcase-sticky-story", num: "02", label: "全部分类" },
      { id: "showcase-partner-ads", num: "03", label: "Xilu Hub" },
      { id: "showcase-partner-ecosystem", num: "04", label: "返佣与接口" },
      { id: "screen-assurance", num: "05", label: "服务保障" },
    ],
    []
  );

  const activeApiEndpoint =
    API_SMS_ENDPOINTS.find((ep) => ep.id === selectedApiEndpointId) ?? API_SMS_ENDPOINTS[0];

  const scrollToSection = useCallback((idx: number) => {
    const el = sectionRefs.current[idx];
    if (!el) return;
    setActiveSectionIndex(idx);
    const now = performance.now();
    sectionLockRef.current = { target: idx, lockedAt: now, expiresAt: now + 1000 };
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const scrollToStickyChapter = useCallback((chapterIdx: number) => {
    // 立即切换激活选项卡与对应独立剧场舞台，并锁定 Scroll Spy，避免平滑滚动途中沿途章节回弹闪烁
    setStickyChapterIndex(chapterIdx);
    if (chapterIdx < 4) {
      setProductChapterIndex(chapterIdx);
    } else {
      setCommsChapterIndex(chapterIdx - 4);
    }
    const el = chapterRefs.current[chapterIdx];
    if (!el || typeof window === "undefined") return;
    const vh = window.innerHeight || 900;
    const rect = el.getBoundingClientRect();
    let targetY = Math.max(0, window.scrollY + rect.top + rect.height * 0.5 - vh * 0.52);

    // 将滚动落点钳位在对应独立剧场（上段数字商品右卡 / 下段云端通信左卡）的 Sticky 吸顶稳态区间内
    const gridEl = chapterIdx < 4 ? productGridRef.current : commsGridRef.current;
    const stageEl = chapterIdx < 4 ? productStageWrapRef.current : commsStageWrapRef.current;
    if (gridEl && stageEl) {
      const stickyTop = Math.max(92, vh * 0.5 - 236);
      const gridRect = gridEl.getBoundingClientRect();
      const gridDocTop = window.scrollY + gridRect.top;
      const stageHeight = stageEl.offsetHeight || 520;
      const minStickyY = Math.max(0, gridDocTop - stickyTop);
      const maxStickyY = Math.max(minStickyY, gridDocTop + gridRect.height - stickyTop - stageHeight);
      targetY = Math.min(maxStickyY, Math.max(minStickyY, targetY));
    }

    if (Math.abs(targetY - window.scrollY) > 16) {
      const now = performance.now();
      chapterLockRef.current = { target: chapterIdx, lockedAt: now, expiresAt: now + 1100 };
      window.scrollTo({ top: targetY, behavior: "smooth" });
    } else {
      chapterLockRef.current = null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    // 避开首页 300ms 入场动画窗口，防止首帧刚落位就触发整棵 5 屏首页树重渲染
    const deferTimer = window.setTimeout(() => {
      if (cancelled) return;
      fetch("/api/catalog/product-counts", { cache: "no-store", signal: controller.signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((payload: { complete?: boolean; counts?: Array<{ primaryCategoryId?: string; total?: number }> } | null) => {
          if (cancelled || !payload || !Array.isArray(payload.counts) || payload.counts.length === 0) return;
          const byPrimaryId: Record<string, number> = {};
          let totalProducts = 0;
          let activeSecondaries = 0;
          for (const row of payload.counts) {
            const primaryId = typeof row.primaryCategoryId === "string" ? row.primaryCategoryId : "";
            const total = Number(row.total ?? 0);
            if (!primaryId || !Number.isFinite(total) || total <= 0) continue;
            byPrimaryId[primaryId] = (byPrimaryId[primaryId] ?? 0) + total;
            totalProducts += total;
            activeSecondaries += 1;
          }
          if (totalProducts > 0) {
            setLiveCounts({
              totalProducts,
              totalCategories: activeSecondaries,
              byPrimaryId,
            });
          }
        })
        .catch(() => undefined);
    }, 340);
    return () => {
      cancelled = true;
      window.clearTimeout(deferTimer);
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (isMobile) return;
    let cancelled = false;
    const controller = new AbortController();
    const deferTimer = window.setTimeout(() => {
      if (cancelled) return;
      fetch("/api/catalog/products?pageSize=24&sort=sales", { cache: "no-store", signal: controller.signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((payload: {
          success?: boolean;
          data?: {
            products?: Array<{
              id?: string;
              slug?: string;
              name?: string;
              price?: number;
              has_skus?: boolean;
              min_price?: number;
              max_price?: number;
              matched_sku_price?: number | null;
            }>;
          };
        } | null) => {
          const rows = payload?.data?.products;
          if (cancelled || !payload?.success || !Array.isArray(rows)) return;
          const mapped: LivingMarqueeProduct[] = [];
          const seenNames = new Set<string>();
          for (const item of rows) {
            const rawName = typeof item.name === "string" ? item.name.trim() : "";
            const slugOrId =
              (typeof item.slug === "string" && item.slug.trim()) ||
              (typeof item.id === "string" ? item.id.trim() : "");
            if (!rawName || !slugOrId || /定制|补差价|专拍|解决|教程|修复/.test(rawName)) continue;
            const title = condenseMarqueeTitle(rawName);
            if (!title || seenNames.has(title)) continue;
            seenNames.add(title);
            const matchedPrice = Number(item.matched_sku_price ?? 0);
            const minPrice = Number(item.min_price ?? item.price ?? 0);
            const maxPrice = Number(item.max_price ?? item.price ?? 0);
            const hasMultiPriceRange =
              Boolean(item.has_skus) &&
              Number.isFinite(minPrice) &&
              Number.isFinite(maxPrice) &&
              maxPrice > minPrice;
            const priceText =
              Number.isFinite(matchedPrice) && matchedPrice > 0
                ? `¥${matchedPrice.toFixed(2)}`
                : Number.isFinite(minPrice) && minPrice > 0
                  ? hasMultiPriceRange
                    ? `¥${minPrice.toFixed(2)} 起`
                    : `¥${minPrice.toFixed(2)}`
                  : "现货";
            const publicSlugOrId = toPublicProductSlug(slugOrId) || slugOrId;
            mapped.push({
              id: publicSlugOrId,
              name: title,
              priceText,
              href: `/products/${encodeURIComponent(publicSlugOrId)}`,
            });
            if (mapped.length >= 10) break;
          }
          if (mapped.length >= 4) {
            setMarqueeProducts(mapped);
          }
        })
        .catch(() => undefined);
    }, 380);
    return () => {
      cancelled = true;
      window.clearTimeout(deferTimer);
      controller.abort();
    };
  }, [isMobile]);

  useEffect(() => {
    if (isMobile || typeof window === "undefined") return;
    const bgPresetIdx = activeSectionIndex === 1 ? stickyChapterIndex + 1 : activeSectionIndex;
    window.dispatchEvent(new CustomEvent("jianlian:home-section-change", { detail: { index: bgPresetIdx } }));
  }, [activeSectionIndex, stickyChapterIndex, isMobile]);

  useEffect(() => {
    if (isMobile || typeof window === "undefined") return;
    const onScrollTo = (event: Event) => {
      const idx = (event as CustomEvent<{ index?: number }>).detail?.index;
      if (typeof idx === "number" && Number.isInteger(idx)) {
        scrollToSection(idx);
      }
    };
    window.addEventListener("jianlian:home-scroll-to", onScrollTo);
    return () => window.removeEventListener("jianlian:home-scroll-to", onScrollTo);
  }, [isMobile, scrollToSection]);

  useEffect(() => {
    if (isMobile) return;
    let rafId = 0;
    const syncProductPill = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const btn = productTabRefs.current[productChapterIndex];
        if (!btn) return;
        const left = btn.offsetLeft;
        const width = btn.offsetWidth;
        setPillStyle((prev) => (prev.left === left && prev.width === width ? prev : { left, width }));
      });
    };
    syncProductPill();
    window.addEventListener("resize", syncProductPill, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && productTabsWrapRef.current) {
      ro = new ResizeObserver(syncProductPill);
      ro.observe(productTabsWrapRef.current);
    }
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", syncProductPill);
      ro?.disconnect();
    };
  }, [productChapterIndex, isMobile]);

  useEffect(() => {
    if (isMobile) return;
    let rafId = 0;
    const syncCommsPill = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const btn = commsTabRefs.current[commsChapterIndex];
        if (!btn) return;
        const left = btn.offsetLeft;
        const width = btn.offsetWidth;
        setCommsPillStyle((prev) => (prev.left === left && prev.width === width ? prev : { left, width }));
      });
    };
    syncCommsPill();
    window.addEventListener("resize", syncCommsPill, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && commsTabsWrapRef.current) {
      ro = new ResizeObserver(syncCommsPill);
      ro.observe(commsTabsWrapRef.current);
    }
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", syncCommsPill);
      ro?.disconnect();
    };
  }, [commsChapterIndex, isMobile]);

  useEffect(() => {
    if (isMobile || typeof window === "undefined") return;
    const root = stageRootRef.current;
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal="true"]'));
    if (nodes.length === 0) return;

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    if (reducedMotion || typeof IntersectionObserver === "undefined") {
      nodes.forEach((node) => {
        node.dataset.visible = "true";
      });
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            (entry.target as HTMLElement).dataset.visible = "true";
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.08, rootMargin: "0px 0px -6% 0px" }
    );

    // 用单帧 rAF 批量读写，消除首页入场首帧循环 getBoundingClientRect 引起的强制回流
    const rafId = window.requestAnimationFrame(() => {
      const thresholdY = window.innerHeight * 0.96;
      const visibleNow: HTMLElement[] = [];
      const observeLater: HTMLElement[] = [];
      for (const node of nodes) {
        if (node.getBoundingClientRect().top < thresholdY) {
          visibleNow.push(node);
        } else {
          observeLater.push(node);
        }
      }
      for (const node of visibleNow) node.dataset.visible = "true";
      for (const node of observeLater) observer.observe(node);
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [isMobile]);

  useEffect(() => {
    if (isMobile || typeof window === "undefined") return;
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    const cachedDepthNodes = stageRootRef.current
      ? Array.from(stageRootRef.current.querySelectorAll<HTMLElement>('[data-scroll-depth="true"]'))
      : [];
    const cachedScaleCards = stageRootRef.current
      ? Array.from(stageRootRef.current.querySelectorAll<HTMLElement>('[data-scroll-scale-card="true"]'))
      : [];

    const releaseLocksOnUserInput = () => {
      chapterLockRef.current = null;
      sectionLockRef.current = null;
    };

    const releaseLocksOnScrollEnd = () => {
      const now = performance.now();
      if (chapterLockRef.current && now - chapterLockRef.current.lockedAt > 140) {
        chapterLockRef.current = null;
      }
      if (sectionLockRef.current && now - sectionLockRef.current.lockedAt > 140) {
        sectionLockRef.current = null;
      }
    };

    let rafId = 0;
    const syncScrollChoreography = () => {
      rafId = 0;
      const now = performance.now();
      const vh = window.innerHeight || 900;
      const docHeight = Math.max(1, document.documentElement.scrollHeight - vh);
      const progress = Math.max(0, Math.min(1, window.scrollY / docHeight));
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${progress.toFixed(4)})`;
      }

      const midY = vh * 0.46;
      let nextIdx = 0;
      for (let i = 0; i < sectionRefs.current.length; i += 1) {
        const node = sectionRefs.current[i];
        if (!node) continue;
        const rect = node.getBoundingClientRect();
        if (rect.top <= midY && rect.bottom > midY * 0.45) {
          nextIdx = i;
        }
      }
      const secLock = sectionLockRef.current;
      if (!secLock || now >= secLock.expiresAt || nextIdx === secLock.target) {
        if (secLock) sectionLockRef.current = null;
        setActiveSectionIndex((prev) => (prev === nextIdx ? prev : nextIdx));
      }

      let bestChapter = 0;
      let bestDist = Infinity;
      let bestProduct = 0;
      let bestProductDist = Infinity;
      let bestComms = 0;
      let bestCommsDist = Infinity;
      for (let i = 0; i < chapterRefs.current.length; i += 1) {
        const ch = chapterRefs.current[i];
        if (!ch) continue;
        const rect = ch.getBoundingClientRect();
        const chCenter = rect.top + rect.height * 0.5;
        const dist = Math.abs(chCenter - vh * 0.5);
        if (dist < bestDist) {
          bestDist = dist;
          bestChapter = i;
        }
        if (i < 4 && dist < bestProductDist) {
          bestProductDist = dist;
          bestProduct = i;
        }
        if (i >= 4 && dist < bestCommsDist) {
          bestCommsDist = dist;
          bestComms = i - 4;
        }
      }
      const chLock = chapterLockRef.current;
      if (chLock) {
        if (now >= chLock.expiresAt || (bestChapter === chLock.target && bestDist < 120)) {
          chapterLockRef.current = null;
          setStickyChapterIndex((prev) => (prev === bestChapter ? prev : bestChapter));
          setProductChapterIndex((prev) => (prev === bestProduct ? prev : bestProduct));
          setCommsChapterIndex((prev) => (prev === bestComms ? prev : bestComms));
        }
      } else {
        setStickyChapterIndex((prev) => (prev === bestChapter ? prev : bestChapter));
        setProductChapterIndex((prev) => (prev === bestProduct ? prev : bestProduct));
        setCommsChapterIndex((prev) => (prev === bestComms ? prev : bestComms));
      }

      // 最后一页滚动至最下方居中时自动弹出左侧栏；向上滚离开底部时自动收回左侧栏（带 120px 迟滞防抖）
      const lastSection = sectionRefs.current[4];
      const distFromBottom = document.documentElement.scrollHeight - (window.scrollY + vh);
      const lastRect = lastSection ? lastSection.getBoundingClientRect() : null;
      const shouldOpenBottomSidebar =
        distFromBottom <= 240 || (lastRect !== null && lastRect.top <= vh * 0.28);
      const shouldCloseBottomSidebar =
        distFromBottom > 380 && (lastRect === null || lastRect.top > vh * 0.42);

      if (shouldOpenBottomSidebar && !bottomSidebarAutoOpenRef.current) {
        bottomSidebarAutoOpenRef.current = true;
        window.dispatchEvent(new CustomEvent("jianlian:home-auto-sidebar", { detail: { open: true } }));
      } else if (shouldCloseBottomSidebar && bottomSidebarAutoOpenRef.current) {
        bottomSidebarAutoOpenRef.current = false;
        window.dispatchEvent(new CustomEvent("jianlian:home-auto-sidebar", { detail: { open: false } }));
      }

      if (!reducedMotion && document.documentElement.dataset.storefrontNavigating !== "true") {
        if (heroDriftRef.current) {
          const heroExit = Math.max(0, Math.min(1, window.scrollY / (vh * 0.72)));
          heroDriftRef.current.style.setProperty("--hero-exit", heroExit.toFixed(4));
        }

        // Batch all DOM layout reads first, then batch style writes (zero forced synchronous reflows)
        const depthValues = new Float32Array(cachedDepthNodes.length);
        for (let i = 0; i < cachedDepthNodes.length; i += 1) {
          const rect = cachedDepthNodes[i].getBoundingClientRect();
          const centerOffset = (rect.top + rect.height * 0.5 - vh * 0.5) / vh;
          depthValues[i] = Math.max(-1, Math.min(1, centerOffset));
        }

        const focusY = vh * 0.52;
        const cardDValues = new Float32Array(cachedScaleCards.length);
        const cardEaseValues = new Float32Array(cachedScaleCards.length);
        for (let i = 0; i < cachedScaleCards.length; i += 1) {
          const rect = cachedScaleCards[i].getBoundingClientRect();
          const span = Math.max(vh * 0.72, rect.height * 0.85);
          const d = Math.max(-1, Math.min(1, (rect.top + rect.height * 0.5 - focusY) / span));
          const absD = Math.abs(d);
          cardDValues[i] = d;
          cardEaseValues[i] = absD * absD * (3 - 2 * absD);
        }

        const chapterEaseValues = new Float32Array(chapterRefs.current.length);
        for (let i = 0; i < chapterRefs.current.length; i += 1) {
          const ch = chapterRefs.current[i];
          if (!ch) continue;
          const rect = ch.getBoundingClientRect();
          const span = Math.max(vh * 0.65, rect.height * 0.9);
          const absD = Math.min(1, Math.abs(rect.top + rect.height * 0.5 - focusY) / span);
          chapterEaseValues[i] = absD * absD * (3 - 2 * absD);
        }

        if (document.documentElement.dataset.perfTier !== "lite") {
          for (let i = 0; i < cachedDepthNodes.length; i += 1) {
            const el = cachedDepthNodes[i];
            const clamped = depthValues[i];
            el.style.setProperty("--p", clamped.toFixed(4));
            el.style.setProperty("--p-abs", Math.abs(clamped).toFixed(4));
          }
          for (let i = 0; i < cachedScaleCards.length; i += 1) {
            const el = cachedScaleCards[i];
            el.style.setProperty("--card-d", cardDValues[i].toFixed(4));
            el.style.setProperty("--card-ease", cardEaseValues[i].toFixed(4));
          }
          for (let i = 0; i < chapterRefs.current.length; i += 1) {
            const ch = chapterRefs.current[i];
            if (ch) ch.style.setProperty("--chapter-ease", chapterEaseValues[i].toFixed(4));
          }
        }
      }
    };

    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(syncScrollChoreography);
    };

    syncScrollChoreography();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    window.addEventListener("wheel", releaseLocksOnUserInput, { passive: true });
    window.addEventListener("touchstart", releaseLocksOnUserInput, { passive: true });
    window.addEventListener("scrollend", releaseLocksOnScrollEnd, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("wheel", releaseLocksOnUserInput);
      window.removeEventListener("touchstart", releaseLocksOnUserInput);
      window.removeEventListener("scrollend", releaseLocksOnScrollEnd);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isMobile]);

  // 离屏休眠：为首页所有 <section> 挂载 IntersectionObserver，滚出视口立即暂停内部跑马灯/光带/微动效
  useEffect(() => {
    if (isMobile || typeof window === "undefined" || typeof IntersectionObserver === "undefined") return;
    const container = stageRootRef.current;
    if (!container) return;
    const sections = Array.from(container.querySelectorAll<HTMLElement>("section"));
    if (sections.length === 0) return;

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const el = entry.target as HTMLElement;
          if (entry.isIntersecting) {
            delete el.dataset.offscreen;
          } else {
            el.dataset.offscreen = "true";
          }
        }
      },
      { rootMargin: "120px 0px 120px 0px", threshold: 0.01 }
    );

    sections.forEach((sec) => io.observe(sec));
    return () => {
      io.disconnect();
    };
  }, [isMobile]);

  const getCategoryCount = (href: string): number | undefined => {
    const normalizedTarget = href.replace(/^\/en(?=\/|$)/, "");
    const matched = categories.find((c) => c.href.replace(/^\/en(?=\/|$)/, "") === normalizedTarget);
    if (matched?.primaryCategoryId && liveCounts) {
      return liveCounts.byPrimaryId[matched.primaryCategoryId];
    }
    return undefined;
  };

  const digitalCount = getCategoryCount("/products/digital-accounts");
  const aiCount = getCategoryCount("/products/ai-membership");
  const simCount = getCategoryCount("/products/sim-cards");
  const giftCount = getCategoryCount("/products/gift-cards");

  // =========================================================================
  // 移动端专属旗舰竖屏体验（独立组件 FlagshipMobileHome，全站暖瓷玻璃风格）
  // =========================================================================
  if (isMobile) {
    return (
      <MobileHomeWithLiveState
        locale={locale}
        totalProducts={liveCounts?.totalProducts ?? 0}
        hasLiveCounts={Boolean(liveCounts)}
        counts={{
          sim: simCount,
          digital: digitalCount,
          ai: aiCount,
          gift: giftCount,
        }}
        mobileSecondaryItems={mobileSecondaryItems}
        onNavigateClick={onNavigateClick}
      />
    );
  }

  // =========================================================================
  // 桌面端 v22：左栏同款通透暖瓷顶栏 × E 默认 / C 保留候选双首屏 × 双轨丝绸光带 × 6 分类镜像 Sticky 剧场 × 生态三联 × 关联项目 × 收官品牌墙
  // =========================================================================
  const ecosystemProject = HOME_SHOWCASE_PROJECTS[2];

  return (
    <div
      ref={stageRootRef}
      data-testid="flagship-home-desktop"
      className={cn(
        "relative w-full scroll-smooth bg-transparent text-[#241B15]",
        styles.stageRoot
      )}
    >
      {/* 顶部极细焦糖阅读进度光丝 */}
      <div aria-hidden="true" data-testid="flagship-scroll-progress" className={styles.scrollProgressTrack}>
        <div ref={progressBarRef} className={styles.scrollProgressBar} />
      </div>

      {/* 右侧极简 5 幕章节导航刻度 */}
      <nav
        aria-label="首页章节导航"
        data-testid="flagship-section-rail"
        className="fixed right-3.5 top-1/2 z-40 hidden -translate-y-1/2 flex-col items-end gap-2.5 xl:flex"
      >
        {navSections.map((sec, idx) => {
          const active = activeSectionIndex === idx;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => scrollToSection(idx)}
              aria-label={`跳转到第 ${sec.num} 屏：${sec.label}`}
              className="group relative flex items-center justify-end py-1 focus:outline-none"
            >
              <span className="pointer-events-none absolute right-5 whitespace-nowrap rounded-full border border-[#241B15]/10 bg-[#1B1511] px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-[#FAF6EF] opacity-0 shadow-lg transition-all duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
                {sec.label}
              </span>
              <span
                className={cn(
                  "block rounded-full transition-all duration-300",
                  active
                    ? "h-7 w-1.5 bg-[#C85A26] shadow-[0_0_12px_rgba(200,90,38,0.5)]"
                    : "h-2.5 w-1.5 bg-[#241B15]/28 group-hover:bg-[#241B15]/75"
                )}
              />
            </button>
          );
        })}
      </nav>

      {/* =====================================================================
          SCREEN 01 · 旗舰首屏（唯一正式模板 E：3D 弧面立体藏品轮盘）
         ===================================================================== */}
      <section
        id="screen-storefront"
        data-screen-index="0"
        data-hero-variant="E"
        data-testid="flagship-hero-showcase-grid"
        ref={(el) => {
          sectionRefs.current[0] = el;
        }}
        className="relative flex min-h-[100dvh] w-full flex-col justify-between bg-transparent px-6 pb-5 pt-[92px] lg:px-10 xl:px-14"
      >
        <div
          data-testid="flagship-ticker"
          className="relative z-10 mx-auto flex w-full max-w-[1450px] flex-1 items-center"
        >
          <HeroVariantsWithLiveSms
            locale={locale}
            heroDriftRef={heroDriftRef}
            onNavigateClick={onNavigateClick}
          />
        </div>

        {/* 极简呼吸垂丝 */}
        <div className="relative z-10 mx-auto flex w-full max-w-[1450px] items-center justify-center pt-3">
          <button
            type="button"
            onClick={() => scrollToSection(1)}
            aria-label="向下浏览全部分类"
            className="group flex flex-col items-center gap-1 text-[11px] font-semibold tracking-[0.2em] text-[#8E7866] transition-colors hover:text-[#241B15]"
          >
            <span>向下探索</span>
            <span aria-hidden="true" className={styles.scrollDropLine} />
            <ArrowDown className="h-3 w-3 opacity-65 transition-transform duration-300 group-hover:translate-y-0.5 group-hover:opacity-100" />
          </button>
        </div>
      </section>

      {/* =====================================================================
          LIVING RIBBON · 轻柔低速丝绸光带（大幅降速与轻透降噪，告别视觉疲劳）
         ===================================================================== */}
      <section
        aria-label="精选单品与全球生态动态光带"
        data-testid="flagship-living-marquee"
        className="relative z-10 w-full overflow-hidden py-4 opacity-80 transition-opacity duration-300 hover:opacity-100"
      >
        <div className="mx-auto w-full max-w-[1440px] space-y-3.5 px-2">
          <div className={styles.marqueeViewport}>
            <div className={styles.marqueeTrackLeft}>
              {(hasMounted ? [...marqueeProducts, ...marqueeProducts] : marqueeProducts).map((item, idx) => {
                const isClone = idx >= marqueeProducts.length;
                const localizedHref = localizeStorefrontHref(item.href, locale);
                return (
                <Link
                  key={`${item.id}-${idx}`}
                  href={localizedHref}
                  aria-hidden={isClone || undefined}
                  data-nosnippet={isClone ? "true" : undefined}
                  tabIndex={isClone ? -1 : undefined}
                  onClick={(e) => onNavigateClick(e, localizedHref)}
                  className="group inline-flex shrink-0 items-center gap-3 rounded-full border border-white/90 bg-white/90 px-5 py-2 text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_10px_24px_-18px_rgba(89,56,30,0.3)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#C85A26]/40 hover:bg-white"
                >
                  <span className="font-semibold tracking-tight text-[#1E1713] transition-colors group-hover:text-[#C24D18]">
                    {item.name}
                  </span>
                  <span className="text-[#C85A26]/45">/</span>
                  <span className="font-mono text-[11.5px] font-bold text-[#9A5A32]">
                    {item.priceText}
                  </span>
                </Link>
                );
              })}
            </div>
          </div>

          <div className={styles.marqueeViewport}>
            <div className={styles.marqueeTrackRight}>
              {(hasMounted ? [...ATELIER_BRAND_STREAM, ...ATELIER_BRAND_STREAM] : ATELIER_BRAND_STREAM).map((brand, idx) => {
                const isClone = idx >= ATELIER_BRAND_STREAM.length;
                return (
                <div
                  key={`${brand}-${idx}`}
                  aria-hidden={isClone || undefined}
                  data-nosnippet={isClone ? "true" : undefined}
                  className="inline-flex shrink-0 items-center gap-7 text-[11.5px] font-bold tracking-[0.34em] text-[#7D6654]/62"
                >
                  <span>{brand}</span>
                  <span className="text-[8px] text-[#C85A26]/45">◆</span>
                </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SCREEN 02 · 上下双独立 Sticky 剧场：
          上段（4 大数字商品类：左文右卡）× 下段（API 接码 & 全球接码：独立左卡右文镜像段）
         ===================================================================== */}
      <section
        id="showcase-sticky-story"
        data-screen-index="1"
        data-testid="flagship-sticky-theater"
        ref={(el) => {
          sectionRefs.current[1] = el;
        }}
        className="relative w-full scroll-mt-20 space-y-20 bg-transparent px-6 py-16 text-[#241B15] xl:space-y-28 xl:px-14 xl:py-24"
      >
        {/* 上段：4 大核心商品类（左 5 列滚动介绍 × 右 7 列 Sticky 垂直居中白瓷展台） */}
        <div
          ref={productGridRef}
          data-testid="flagship-showcase-02"
          className="mx-auto grid w-full max-w-[1320px] items-start gap-10 lg:grid-cols-12 xl:gap-14"
        >
          {/* 左 5 列：国际通讯卡 / 数字账号 / AI 会员 / 礼品卡 */}
          <div
            data-testid="sticky-chapters-column"
            className="relative z-10 space-y-4 pb-10 lg:col-span-5"
          >
            {STICKY_CHAPTERS.slice(0, 4).map((chapter, idx) => {
              const isActive = productChapterIndex === idx;
              const Icon = chapter.icon;
              const liveChapterCount = getCategoryCount(chapter.categoryHref);
              return (
                <div
                  key={chapter.id}
                  id={chapter.id}
                  ref={(el) => {
                    chapterRefs.current[idx] = el;
                  }}
                  data-active={isActive ? "true" : "false"}
                  onClick={() => scrollToStickyChapter(idx)}
                  className={cn(
                    "cursor-pointer flex flex-col justify-center py-8 lg:min-h-[390px]",
                    styles.chapterBlock
                  )}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={cn(
                        "flex h-8 w-8 items-center justify-center rounded-xl transition-colors",
                        isActive ? "bg-[#C85A26] text-white" : "bg-[#8A5E3A]/12 text-[#8E725C]"
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="text-xs font-bold tracking-[0.08em] text-[#9A5328]">
                      {chapter.shortLabel}
                    </span>
                    {typeof liveChapterCount === "number" && liveChapterCount > 0 ? (
                      <span className="font-mono text-xs font-bold text-[#9A7A62]">
                        · {liveChapterCount} 款
                      </span>
                    ) : null}
                  </div>

                  <h2 className="mt-4 text-balance text-3xl font-extrabold leading-[1.16] tracking-[-0.032em] text-[#17120E] xl:text-[36px]">
                    {chapter.title}
                  </h2>

                  <p className="mt-3.5 text-[15px] leading-7 text-[#625144]">
                    {chapter.desc}
                  </p>

                  <div className="mt-5 flex flex-wrap items-center gap-2.5" onClick={(e) => e.stopPropagation()}>
                    <ShowcaseActionLink
                      href={localizeStorefrontHref(chapter.primaryHref, locale)}
                      label={chapter.primaryLabel}
                      variant="primary"
                      darkSurface={false}
                      onNavigateClick={onNavigateClick}
                    />
                    <ShowcaseActionLink
                      href={localizeStorefrontHref(chapter.secondaryHref, locale)}
                      label={chapter.secondaryLabel}
                      variant="secondary"
                      darkSurface={false}
                      onNavigateClick={onNavigateClick}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* 右 7 列：垂直居中吸顶高定白瓷交互内容框（4 大数字商品类统一连续同步引擎） */}
          <div
            ref={productStageWrapRef}
            data-testid="sticky-stage-wrapper"
            className="relative z-20 lg:sticky lg:top-[max(92px,calc(50dvh-236px))] lg:col-span-7"
          >
            <div data-scroll-scale-card="true" className={styles.scrollFocusCard}>
            <div
              onPointerMove={handleSpotlightMove}
              className={cn("flex flex-col rounded-[34px] p-6 xl:p-7", styles.ivoryStageShell, styles.spotlightCard)}
            >
              {/* 顶轨：4 大商品类物理弹簧滑动胶囊 */}
              <div className="relative z-10 flex items-center justify-center border-b border-[#8A5E3A]/10 pb-4">
                <div
                  ref={productTabsWrapRef}
                  data-testid="flagship-theater-tabs"
                  className="relative inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full bg-[#FAF4EC]/95 p-1 ring-1 ring-[#8A5E3A]/10"
                >
                  {pillStyle.width > 0 ? (
                    <span
                      aria-hidden="true"
                      data-testid="theater-sliding-pill"
                      className={styles.slidingPill}
                      style={{
                        width: `${pillStyle.width}px`,
                        transform: `translate3d(${pillStyle.left}px, 0, 0)`,
                      }}
                    />
                  ) : null}
                  {STICKY_CHAPTERS.slice(0, 4).map((ch, idx) => (
                    <button
                      key={ch.id}
                      ref={(el) => {
                        productTabRefs.current[idx] = el;
                      }}
                      type="button"
                      data-testid={`sticky-stage-dot-${idx}`}
                      onClick={() => scrollToStickyChapter(idx)}
                      className={cn(
                        "relative z-10 inline-flex shrink-0 cursor-pointer select-none items-center whitespace-nowrap rounded-full px-4 py-1.5 text-xs font-bold transition-colors duration-200 active:scale-[0.97]",
                        productChapterIndex === idx ? "text-white" : "text-[#6E5C4E] hover:text-[#1C1917]"
                      )}
                    >
                      <span>{ch.tabLabel}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* 原地 Cross-Morph 4 大商品同步联动展台 */}
              <div className="relative z-10 mt-5 h-[424px] overflow-hidden">
                <div
                  data-testid="sticky-scene-0"
                  data-state={productChapterIndex === 0 ? "active" : "above"}
                  className={cn("flex flex-col", styles.stickyStageLayer)}
                >
                  <SyncedProductConveyorStage
                    testIdPrefix="sim"
                    items={SIM_BRAND_SPECS}
                    tickerItems={SIM_SCROLL_SPECS_TICKER}
                    allHref={localizeStorefrontHref("/products/sim-cards", locale)}
                    allLabel={simCount ? `全部 ${simCount} 款` : "全部 SIM"}
                    isSceneActive={productChapterIndex === 0}
                    locale={locale}
                    onNavigateClick={onNavigateClick}
                  />
                </div>

                <div
                  data-testid="sticky-scene-1"
                  data-state={productChapterIndex === 1 ? "active" : productChapterIndex < 1 ? "below" : "above"}
                  className={cn("flex flex-col", styles.stickyStageLayer)}
                >
                  <SyncedProductConveyorStage
                    testIdPrefix="digital"
                    items={DIGITAL_CONVEYOR_SPECS}
                    tickerItems={DIGITAL_SCROLL_TICKER}
                    allHref={localizeStorefrontHref("/products/digital-accounts", locale)}
                    allLabel={digitalCount ? `全部 ${digitalCount} 款` : "全部账号"}
                    isSceneActive={productChapterIndex === 1}
                    locale={locale}
                    onNavigateClick={onNavigateClick}
                  />
                </div>

                <div
                  data-testid="sticky-scene-2"
                  data-state={productChapterIndex === 2 ? "active" : productChapterIndex < 2 ? "below" : "above"}
                  className={cn("flex flex-col", styles.stickyStageLayer)}
                >
                  <SyncedProductConveyorStage
                    testIdPrefix="ai"
                    items={AI_CONVEYOR_SPECS}
                    tickerItems={AI_SCROLL_TICKER}
                    allHref={localizeStorefrontHref("/products/ai-membership", locale)}
                    allLabel={aiCount ? `全部 ${aiCount} 款` : "全部 AI"}
                    isSceneActive={productChapterIndex === 2}
                    locale={locale}
                    onNavigateClick={onNavigateClick}
                  />
                </div>

                <div
                  data-testid="sticky-scene-3"
                  data-state={productChapterIndex === 3 ? "active" : "below"}
                  className={cn("flex flex-col", styles.stickyStageLayer)}
                >
                  <SyncedProductConveyorStage
                    testIdPrefix="gift"
                    items={GIFT_CONVEYOR_SPECS}
                    tickerItems={GIFT_SCROLL_TICKER}
                    allHref={localizeStorefrontHref("/products/gift-cards", locale)}
                    allLabel={giftCount ? `全部 ${giftCount} 款` : "全部礼品卡"}
                    isSceneActive={productChapterIndex === 3}
                    locale={locale}
                    onNavigateClick={onNavigateClick}
                  />
                </div>
              </div>
            </div>
            </div>
          </div>
        </div>

        {/* 下段：独立云端接码镜像剧场（左 7 列 Sticky 交互展示卡片 × 右 5 列 API 接码 / 全球接码滚动介绍文案） */}
        <div
          ref={commsGridRef}
          data-testid="flagship-comms-mirror-stage"
          data-comms-layout="left-stage-right-copy"
          className="mx-auto grid w-full max-w-[1320px] items-start gap-10 border-t border-[#8A5E3A]/10 pt-16 lg:grid-cols-12 xl:gap-14 xl:pt-20"
        >
          {/* 左 7 列：Sticky 垂直居中高定交互卡片（API 接码 + 全球接码统一同步滚动引擎） */}
          <div
            ref={commsStageWrapRef}
            data-testid="sticky-comms-stage-wrapper"
            className="relative z-20 order-2 lg:sticky lg:top-[max(92px,calc(50dvh-236px))] lg:order-1 lg:col-span-7"
          >
            <div data-scroll-scale-card="true" className={styles.scrollFocusCard}>
            <div
              onPointerMove={handleSpotlightMove}
              className={cn("flex flex-col rounded-[34px] p-6 xl:p-7", styles.ivoryStageShell, styles.spotlightCard)}
            >
              {/* 顶轨：API 接码 / 全球接码物理弹簧滑动胶囊 */}
              <div className="relative z-10 flex items-center justify-center border-b border-[#8A5E3A]/10 pb-4">
                <div
                  ref={commsTabsWrapRef}
                  data-testid="flagship-comms-tabs"
                  className="relative inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full bg-[#FAF4EC]/95 p-1 ring-1 ring-[#8A5E3A]/10"
                >
                  {commsPillStyle.width > 0 ? (
                    <span
                      aria-hidden="true"
                      data-testid="comms-sliding-pill"
                      className={styles.slidingPill}
                      style={{
                        width: `${commsPillStyle.width}px`,
                        transform: `translate3d(${commsPillStyle.left}px, 0, 0)`,
                      }}
                    />
                  ) : null}
                  {STICKY_CHAPTERS.slice(4, 6).map((ch, localIdx) => {
                    const globalIdx = localIdx + 4;
                    return (
                      <button
                        key={ch.id}
                        ref={(el) => {
                          commsTabRefs.current[localIdx] = el;
                        }}
                        type="button"
                        data-testid={`sticky-stage-dot-${globalIdx}`}
                        onClick={() => scrollToStickyChapter(globalIdx)}
                        className={cn(
                          "relative z-10 inline-flex shrink-0 cursor-pointer select-none items-center whitespace-nowrap rounded-full px-5 py-1.5 text-xs font-bold transition-colors duration-200 active:scale-[0.97]",
                          commsChapterIndex === localIdx ? "text-white" : "text-[#6E5C4E] hover:text-[#1C1917]"
                        )}
                      >
                        <span>{ch.tabLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 原地 Cross-Morph 通信双舞台 */}
              <div className="relative z-10 mt-5 h-[412px] overflow-hidden xl:h-[430px]">
                {/* Scene 4：API 接码（晨雾香槟暖瓷实时调试台） */}
                <div
                  data-testid="sticky-scene-4"
                  data-state={commsChapterIndex === 0 ? "active" : "above"}
                  className={cn("flex flex-col justify-between gap-3", styles.stickyStageLayer)}
                >
                  <div
                    data-testid="api-sms-light-panel"
                    className={cn("flex flex-1 flex-col justify-between rounded-[22px] p-4 text-[#241B15]", styles.champagneInboxSurface)}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#8A5E3A]/10 pb-3">
                      <div className="inline-flex items-center gap-2 text-xs font-extrabold text-[#17120E]">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-[#C24D18] shadow-sm">
                          <Terminal className="h-4 w-4" />
                        </span>
                        <span>REST API 接码实时调试</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1 rounded-full bg-white/85 p-0.5 shadow-sm ring-1 ring-[#E6D8C8]">
                        {API_SMS_ENDPOINTS.map((ep) => (
                          <button
                            key={ep.id}
                            type="button"
                            onClick={() => setSelectedApiEndpointId(ep.id)}
                            className={cn(
                              "rounded-full px-2.5 py-1 text-[11px] font-bold transition",
                              selectedApiEndpointId === ep.id
                                ? "bg-[#1C1917] text-white shadow-sm"
                                : "text-[#6E5C4E] hover:text-[#17120E]"
                            )}
                          >
                            {ep.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div key={activeApiEndpoint.id} className={cn("my-3 space-y-2.5 font-mono text-xs", styles.syncDetailEnter)}>
                      <div className="flex items-center gap-2 rounded-xl border border-[#E6D8C8] bg-white px-3.5 py-2 shadow-sm">
                        <span
                          className={cn(
                            "rounded-md px-2 py-0.5 text-[10.5px] font-black",
                            activeApiEndpoint.method === "POST"
                              ? "bg-[#FAF0E4] text-[#9A4B24]"
                              : "bg-emerald-50 text-emerald-700"
                          )}
                        >
                          {activeApiEndpoint.method}
                        </span>
                        <span className="truncate font-semibold text-[#17120E]">{activeApiEndpoint.path}</span>
                      </div>
                      <div className="rounded-xl border border-[#E6D8C8] bg-white/95 p-3 leading-5 shadow-sm">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#8E7866]">Request</div>
                        <div className="mt-0.5 break-all text-[#3C2F26]">{activeApiEndpoint.request}</div>
                        <div className="mt-2.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-[#8E7866]">
                          <span>Response</span>
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">200 OK</span>
                        </div>
                        <div className="mt-0.5 break-all font-semibold text-emerald-700">{activeApiEndpoint.response}</div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs text-[#6E5C4E]">
                      <span className="font-medium">标准 JSON 协议 · 高并发稳定调度</span>
                      <Link
                        href={localizeStorefrontHref("/api-docs", locale)}
                        onClick={(e) => onNavigateClick(e, localizeStorefrontHref("/api-docs", locale))}
                        className="inline-flex items-center gap-1 font-extrabold text-[#C24D18] hover:underline"
                      >
                        <span>打开完整接口文档</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>

                  {/* 连续滚动开发者能力带：SSR 仅渲染原始 1 份，客户端挂载后再渲染视觉无缝副本防 SEO 重复 */}
                  <div className={styles.stageReelViewport}>
                    <div className={styles.stageReelTrackLeft}>
                      {(hasMounted ? [...API_CAPABILITY_REEL, ...API_CAPABILITY_REEL] : API_CAPABILITY_REEL).map((cap, idx) => {
                        const isClone = idx >= API_CAPABILITY_REEL.length;
                        return (
                        <div
                          key={`${cap.title}-${idx}`}
                          aria-hidden={isClone || undefined}
                          data-nosnippet={isClone ? "true" : undefined}
                          className="w-[186px] shrink-0 rounded-2xl border border-[#8A5E3A]/15 bg-white/95 px-3.5 py-2.5 text-center text-xs"
                        >
                          <div className="font-extrabold text-[#17120E]">{cap.title}</div>
                          <div className="mt-0.5 truncate text-[11px] text-[#7A685B]">{cap.desc}</div>
                        </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Scene 5：全球接码（与国际通讯卡等完全一致的连续从右向左滚动 + 完整露卡双阶段同步切换引擎） */}
                <div
                  data-testid="sticky-scene-5"
                  data-state={commsChapterIndex === 1 ? "active" : "below"}
                  className={cn("flex flex-col", styles.stickyStageLayer)}
                >
                  <SyncedGlobalSmsStage
                    items={LIVE_SMS_DEMOS}
                    isSceneActive={commsChapterIndex === 1}
                    locale={locale}
                    onNavigateClick={onNavigateClick}
                  />
                </div>
              </div>
            </div>
            </div>
          </div>

          {/* 右 5 列：API 接码 & 全球接码独立滚动介绍章节 */}
          <div
            data-testid="sticky-comms-chapters-column"
            className="relative z-10 order-1 space-y-4 pb-10 lg:order-2 lg:col-span-5"
          >
            {STICKY_CHAPTERS.slice(4, 6).map((chapter, localIdx) => {
              const globalIdx = localIdx + 4;
              const isActive = commsChapterIndex === localIdx;
              const Icon = chapter.icon;
              return (
                <div
                  key={chapter.id}
                  id={chapter.id}
                  ref={(el) => {
                    chapterRefs.current[globalIdx] = el;
                  }}
                  data-active={isActive ? "true" : "false"}
                  onClick={() => scrollToStickyChapter(globalIdx)}
                  className={cn(
                    "cursor-pointer flex flex-col justify-center py-8 lg:min-h-[390px]",
                    styles.chapterBlock
                  )}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={cn(
                        "flex h-8 w-8 items-center justify-center rounded-xl transition-colors",
                        isActive ? "bg-[#C85A26] text-white" : "bg-[#8A5E3A]/12 text-[#8E725C]"
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="text-xs font-bold tracking-[0.08em] text-[#9A5328]">
                      {chapter.shortLabel}
                    </span>
                    <span className="font-mono text-xs font-bold text-[#9A7A62]">
                      · {localIdx === 0 ? "REST v1" : "180+ 国家"}
                    </span>
                  </div>

                  <h2 className="mt-4 text-balance text-3xl font-extrabold leading-[1.16] tracking-[-0.032em] text-[#17120E] xl:text-[36px]">
                    {chapter.title}
                  </h2>

                  <p className="mt-3.5 text-[15px] leading-7 text-[#625144]">
                    {chapter.desc}
                  </p>

                  <div className="mt-5 flex flex-wrap items-center gap-2.5" onClick={(e) => e.stopPropagation()}>
                    <ShowcaseActionLink
                      href={localizeStorefrontHref(chapter.primaryHref, locale)}
                      label={chapter.primaryLabel}
                      variant="primary"
                      darkSurface={false}
                      onNavigateClick={onNavigateClick}
                    />
                    <ShowcaseActionLink
                      href={localizeStorefrontHref(chapter.secondaryHref, locale)}
                      label={chapter.secondaryLabel}
                      variant="secondary"
                      darkSurface={false}
                      onNavigateClick={onNavigateClick}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* =====================================================================
          SCREEN 03（倒数第三页）· 关联生态项目引流广告位模板
         ===================================================================== */}
      <section
        id="showcase-partner-ads"
        data-screen-index="2"
        data-testid="flagship-partner-ad-slots"
        ref={(el) => {
          sectionRefs.current[2] = el;
        }}
        className="relative w-full scroll-mt-20 bg-transparent px-6 py-16 text-[#241B15] xl:px-14 xl:py-20"
      >
        <div className="mx-auto w-full max-w-[1320px] space-y-8">
          <div data-reveal="true" className={cn("flex flex-wrap items-end justify-between gap-4", styles.scrollReveal)}>
            <h2 className="text-balance text-3xl font-extrabold leading-[1.14] tracking-[-0.032em] text-[#1A1410] xl:text-[40px]">
              Xilu Hub
            </h2>
            <span className="inline-flex items-center gap-2 rounded-full border border-[#8A5E3A]/15 bg-white/90 px-4 py-1.5 text-xs font-bold text-[#6A574A] shadow-[0_6px_18px_-14px_rgba(32,20,10,0.28)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#C85A26]" />
              <span>Jianlian × Weave Tok × 奶芙云</span>
            </span>
          </div>

          <div data-reveal="true" className={cn("grid gap-6 lg:grid-cols-2", styles.scrollReveal, styles.revealDelay1)}>
            {HOME_PARTNER_PROMO_SLOTS.map((slot) => {
              const hasLink = Boolean(slot.href && slot.href.trim().length > 0);
              return (
                <div key={slot.id} data-scroll-scale-card="true" className={styles.scrollFocusCard}>
                <article
                  data-testid={`partner-ad-slot-${slot.id}`}
                  onPointerMove={handleSpotlightMove}
                  className={cn(
                    "group flex flex-col justify-between rounded-[32px] p-6 transition-transform duration-300 ease-out hover:-translate-y-1 xl:p-7",
                    styles.ivoryStageShell,
                    styles.spotlightCard
                  )}
                >
                  <div className="relative z-10 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <span className="inline-flex items-center gap-2 rounded-full border border-[#E5CCB2] bg-[#FAF4EC] px-3 py-1 text-xs font-bold text-[#9A4B24]">
                        {slot.visualKind === "token-relay" ? (
                          <Server className="h-3.5 w-3.5 text-[#C85A26]" />
                        ) : (
                          <Globe className="h-3.5 w-3.5 text-[#7B61C9]" />
                        )}
                        <span>{slot.slotTag}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/90 bg-emerald-50/90 px-3 py-1 text-[11px] font-bold text-emerald-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        <span>现已开放</span>
                      </span>
                    </div>

                    <PartnerPromoVisual slot={slot} />

                    <p className="min-h-[2.75rem] text-[13.5px] leading-6 text-[#5E4E41]">
                      {slot.subtitle}
                    </p>

                    <div className="flex flex-wrap items-center gap-2">
                      {slot.highlights.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full border border-[#8A5E3A]/12 bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-[#5E4D40]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="relative z-10 mt-5 flex items-center justify-between gap-3 border-t border-[#8A5E3A]/12 pt-4">
                    <span className="inline-flex min-w-0 items-center gap-2 font-mono text-xs font-semibold text-[#8A7565]">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500/80" />
                      <span className="truncate">{slot.domainLabel || slot.badge}</span>
                    </span>

                    {hasLink ? (
                      <a
                        href={slot.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${slot.ctaLabel}（${slot.domainLabel || slot.badge}）`}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#1C1917] px-5 py-2.5 text-xs font-bold text-white shadow-[0_12px_24px_-14px_rgba(28,25,23,0.65)] transition-colors duration-200 hover:bg-[#C85A26]"
                      >
                        <span>{slot.ctaLabel}</span>
                        <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openPublicSupport()}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#241B15]/16 bg-white/90 px-4 py-2 text-xs font-bold text-[#241B15] transition hover:border-[#C85A26]/40 hover:text-[#C24D18]"
                      >
                        <span>{slot.ctaLabel}</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </article>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* =====================================================================
          SCREEN 04（倒数第二页）· 推广返佣、余额预存与 API 接口。
         ===================================================================== */}
      {ecosystemProject ? (
        <section
          id={ecosystemProject.id}
          data-screen-index="3"
          data-testid="flagship-showcase-04"
          ref={(el) => {
            sectionRefs.current[3] = el;
          }}
          className="relative w-full scroll-mt-20 bg-transparent px-6 py-16 text-[#241B15] xl:px-14 xl:py-24"
        >
          <div className="mx-auto w-full max-w-[1320px] space-y-8">
            <div data-reveal="true" className={cn("flex flex-wrap items-end justify-between gap-6", styles.scrollReveal)}>
              <h2 className="max-w-2xl text-balance text-3xl font-extrabold leading-[1.14] tracking-[-0.032em] text-[#1A1410] xl:text-[42px]">
                {ecosystemProject.title}
              </h2>
            </div>

            <div data-reveal="true" className={cn("grid items-stretch gap-5 lg:grid-cols-12", styles.scrollReveal, styles.revealDelay1)}>
              <div
                data-scroll-depth="true"
                style={{ "--scroll-y-factor": "8px", "--scroll-scale-factor": "0.055" } as CSSProperties}
                onPointerMove={handleSpotlightMove}
                className={cn(
                  "group relative flex flex-col justify-between overflow-hidden rounded-[30px] bg-gradient-to-br from-white/94 via-[#FFF9F2]/90 to-[#F9E9D8]/86 p-7 lg:col-span-5 xl:p-8",
                  styles.porcelainCard,
                  styles.spotlightCard,
                  styles.scrollOffsetLayer
                )}
              >
                <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-[#E5CCB2] bg-white/92 px-3 py-1 text-xs font-bold text-[#9A4B24]">
                    <Share2 className="h-3.5 w-3.5 text-[#C85A26]" />
                    <span>推广返佣</span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#EDD7C2]/90 bg-white/78 px-2.5 py-1 text-[11px] font-semibold text-[#8A5332]">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    <span>自动结算 · 即时入账</span>
                  </span>
                </div>

                <div className="relative z-10 my-6 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <div className="bg-gradient-to-br from-[#C85A26] via-[#B44A18] to-[#7D3212] bg-clip-text text-[64px] font-black leading-none tracking-[-0.04em] text-transparent xl:text-[74px]">
                        3%+
                      </div>
                      <span className="shrink-0 whitespace-nowrap rounded-full border border-[#E7C8AA] bg-[#FFF5EA] px-2.5 py-0.5 text-[11px] font-bold text-[#B44A18]">
                        阶梯上浮
                      </span>
                    </div>
                    <div className="mt-3 text-[15px] font-bold leading-snug text-[#241B15]">
                      邀请好友下单，实时分成入账
                    </div>
                    <p className="mt-1.5 max-w-xs text-xs leading-5 text-[#7A685B]">
                      专属推广链接自动绑定，成单后分成自动计入账户余额，可直接用于全站消费。
                    </p>
                  </div>

                  <div className="w-full shrink-0 rounded-2xl border border-[#ECD6C1]/85 bg-white/75 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_10px_24px_-18px_rgba(145,82,36,0.28)] sm:w-[186px]">
                    <div className="flex items-center justify-between gap-2 text-[10.5px] font-semibold text-[#8B6A54]">
                      <span className="truncate">佣金成长曲线</span>
                      <span className="shrink-0 font-mono font-bold text-[#C85A26]">3% → 8%</span>
                    </div>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 144 62"
                      className="mt-2 h-[60px] w-full text-[#C85A26]/85 transition-transform duration-500 group-hover:scale-[1.03]"
                    >
                      <defs>
                        <linearGradient id="rebateFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#D96325" stopOpacity="0.32" />
                          <stop offset="100%" stopColor="#D96325" stopOpacity="0.02" />
                        </linearGradient>
                      </defs>
                      <line x1="4" y1="16" x2="140" y2="16" stroke="#EAD7C5" strokeWidth="1" strokeDasharray="3 3" />
                      <line x1="4" y1="34" x2="140" y2="34" stroke="#EAD7C5" strokeWidth="1" strokeDasharray="3 3" />
                      <line x1="4" y1="52" x2="140" y2="52" stroke="#E5CEB8" strokeWidth="1" />
                      <path
                        d="M6 50 C 28 46, 44 34, 68 35 C 90 36, 108 18, 134 10 L 134 52 L 6 52 Z"
                        fill="url(#rebateFill)"
                      />
                      <path
                        d="M6 50 C 28 46, 44 34, 68 35 C 90 36, 108 18, 134 10"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.6"
                        strokeLinecap="round"
                      />
                      <circle cx="68" cy="35" r="2.4" fill="#FFFFFF" stroke="#C85A26" strokeWidth="1.6" />
                      <circle cx="134" cy="10" r="6.5" fill="#D96325" opacity="0.26" className={styles.chartPulseDot} style={{ transformOrigin: "134px 10px" }} />
                      <circle cx="134" cy="10" r="3.6" fill="#C85A26" />
                    </svg>
                  </div>
                </div>

                <div className="relative z-10 mb-5 flex flex-wrap gap-2">
                  {["专属链接自动锁客", "成单秒级计入余额", "明细后台实时可查"].map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center rounded-full border border-[#EAD7C4]/85 bg-white/72 px-2.5 py-1 text-[11px] font-medium text-[#6C5646]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>

                <div className="relative z-10 mt-auto">
                  <ShowcaseActionLink
                    href="/promotion"
                    label="进入推广返佣中心"
                    variant="primary"
                    darkSurface={false}
                    onNavigateClick={onNavigateClick}
                  />
                </div>
              </div>

              <div
                data-scroll-depth="true"
                style={{ "--scroll-y-factor": "-4px", "--scroll-scale-factor": "0.055" } as CSSProperties}
                onPointerMove={handleSpotlightMove}
                className={cn(
                  "group relative flex flex-col justify-between overflow-hidden rounded-[30px] p-7 lg:col-span-4 xl:p-8",
                  styles.porcelainCard,
                  styles.spotlightCard,
                  styles.scrollOffsetLayer
                )}
              >
                <div className="relative z-10 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200/90 bg-emerald-50/90 px-3 py-1 text-xs font-bold text-emerald-800">
                    <Wallet className="h-3.5 w-3.5" />
                    <span>账户余额</span>
                  </span>
                </div>

                <div className="relative z-10 my-6">
                  <MetalBalanceCardPreview />
                </div>

                <div className="relative z-10 space-y-4">
                  <p className="text-[13px] leading-6 text-[#645345]">
                    支持支付宝、微信与 USDT 充值入账。
                  </p>
                  <ShowcaseActionLink
                    href={localizeStorefrontHref("/products/account-recharge", locale)}
                    label="前往账户充值"
                    variant="secondary"
                    darkSurface={false}
                    onNavigateClick={onNavigateClick}
                  />
                </div>
              </div>

              <div
                data-scroll-depth="true"
                style={{ "--scroll-y-factor": "10px", "--scroll-scale-factor": "0.055" } as CSSProperties}
                onPointerMove={handleSpotlightMove}
                className={cn(
                  "group relative flex flex-col justify-between overflow-hidden rounded-[30px] p-7 text-white lg:col-span-3",
                  styles.graphiteCleanSurface,
                  styles.spotlightCard,
                  styles.scrollOffsetLayer
                )}
              >
                <div className="relative z-10 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/12 bg-white/[0.07] text-zinc-200">
                      <Code2 className="h-5 w-5" />
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-0.5 text-[10.5px] font-semibold text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      接口在线
                    </span>
                  </div>
                  <h3 className="pt-2 text-lg font-extrabold tracking-tight text-white">
                    开发者 API 接口
                  </h3>
                  <p className="text-xs leading-5 text-zinc-400">
                    标准 REST 接口与详尽文档，支持自动化业务与批量对接。
                  </p>
                </div>

                <DeveloperApiDemoTerminal />

                <div className="relative z-10 flex flex-col gap-2">
                  <Link
                    href={localizeStorefrontHref("/api-docs", locale)}
                    onClick={(e) => onNavigateClick(e, localizeStorefrontHref("/api-docs", locale))}
                    className="inline-flex items-center justify-center gap-1.5 rounded-full bg-white px-4 py-2.5 text-xs font-bold text-[#18181B] transition hover:bg-zinc-100"
                  >
                    <span>接口文档</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => openPublicSupport()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/16 bg-white/[0.06] px-4 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.12]"
                  >
                    <span>定制合作</span>
                  </button>
                </div>
              </div>
            </div>

            <div data-reveal="true" className={cn("grid grid-cols-2 gap-3.5 sm:grid-cols-4", styles.scrollReveal, styles.revealDelay2)}>
              {[
                { label: "使用指南", sub: "从容上手每一项服务", href: localizeStorefrontHref("/tutorials", locale), icon: BookOpen },
                { label: "订单追踪", sub: "凭单号随时核验进度", href: "/account/orders", icon: ClipboardList },
                { label: "云端接码", sub: "180+ 国家实时可达", href: localizeStorefrontHref("/temp-phone", locale), icon: Radio },
                { label: "实用工具", sub: "精选数字效率套件", href: localizeStorefrontHref("/tools", locale), icon: Layers },
              ].map((entry) => {
                const Icon = entry.icon;
                return (
                  <Link
                    key={entry.href}
                    href={entry.href}
                    onPointerMove={handleSpotlightMove}
                    onClick={(e) => onNavigateClick(e, entry.href)}
                    className={cn(
                      "group flex items-center gap-3 rounded-2xl px-4 py-3.5 transition-all duration-200 hover:-translate-y-0.5",
                      styles.porcelainCard,
                      styles.spotlightCard
                    )}
                  >
                    <span className="relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#EAD9C6] bg-[#FAF2E8] text-[#B45328] transition-colors group-hover:border-[#1C1917] group-hover:bg-[#1C1917] group-hover:text-white">
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="relative z-10 min-w-0">
                      <div className="truncate text-xs font-bold text-[#1E1713] group-hover:text-[#C24D18]">
                        {entry.label}
                      </div>
                      <div className="truncate text-[11px] text-[#736153]">{entry.sub}</div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      ) : null}

      {/* =====================================================================
          SCREEN 05（最后一页）· 滚到最下方居中自动弹出左侧栏，往上滚自动收回；右侧无框三行错向滚动品牌墙
         ===================================================================== */}
      <section
        id="screen-assurance"
        data-screen-index="4"
        data-testid="flagship-closing-stage"
        ref={(el) => {
          sectionRefs.current[4] = el;
        }}
        className="relative flex min-h-[100dvh] w-full scroll-mt-20 flex-col justify-between bg-transparent px-6 pb-10 pt-24 xl:px-14"
      >
        <div className="mx-auto flex w-full max-w-[1320px] flex-1 items-center">
          <div
            data-reveal="true"
            className={cn("grid w-full items-center gap-10 lg:grid-cols-12 xl:gap-12", styles.scrollReveal)}
          >
            {/* 左 6 列：品牌承诺宣言 × 3 项事实条 × 主次转化按钮 × 真实支付宝/微信/官方 Tether USDT 图标 */}
            <div className="space-y-7 lg:col-span-6">
              <div>
                <h2 className={cn("text-balance text-4xl font-black leading-[1.08] tracking-[-0.04em] text-[#17120E] lg:text-[52px]", styles.closingHeadline)}>
                  选好即买，
                  <span className={cn("mt-1 block", styles.heroGradientText)}>
                    全程安心交付。
                  </span>
                </h2>
                <p className="mt-4 max-w-xl text-[15px] leading-7 text-[#625144]">
                  每一款商品都清晰标明国家地区、规格与实时库存；支付完成后自动极速发卡，并配备图文使用指引与在线人工客服随时协助。
                </p>
              </div>

              {/* 3 项无盒轻图标事实条 */}
              <div className="grid grid-cols-1 gap-4 border-y border-[#8A5E3A]/15 py-5 md:grid-cols-3">
                {SERVICE_STANDARD_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.index} className="flex items-start gap-2.5">
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/90 text-[#C24D18] shadow-sm ring-1 ring-[#8A5E3A]/15">
                        <Icon className="h-4 w-4" />
                      </span>
                      <div>
                        <div className="text-sm font-extrabold text-[#17120E]">{item.title}</div>
                        <p className="mt-0.5 text-xs leading-5 text-[#736153]">{item.desc}</p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 真实支付方式背书（官方翠绿 Tether USDT 图标）+ 主次转化按钮 */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    href={localizeStorefrontHref("/products/all", locale)}
                    onClick={(e) => onNavigateClick(e, localizeStorefrontHref("/products/all", locale))}
                    className={cn(
                      "inline-flex h-12 items-center gap-2.5 rounded-full bg-gradient-to-r from-[#D96325] to-[#BC4715] pl-7 pr-5 text-sm font-semibold text-white shadow-[0_18px_36px_-14px_rgba(188,71,21,0.75)] transition-all duration-200 hover:-translate-y-0.5 hover:brightness-105",
                      styles.ctaShimmerBtn
                    )}
                  >
                    <span>浏览全部商品</span>
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20">
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => openPublicSupport()}
                    className="inline-flex h-12 items-center gap-2 rounded-full border border-white/90 bg-white/85 px-6 text-sm font-semibold text-[#1C1917] shadow-sm backdrop-blur-md transition hover:-translate-y-0.5 hover:border-[#241B15]/30 hover:bg-white"
                  >
                    <Headphones className="h-4 w-4 text-[#8C6E58]" />
                    <span>联系在线客服</span>
                  </button>
                </div>

                <div className="flex items-center gap-2 rounded-full border border-white/90 bg-white/70 px-3.5 py-2 text-xs font-semibold text-[#6E5C4E] backdrop-blur-md">
                  <span className="text-[11px] text-[#8E7866]">支持</span>
                  <img src="/assets/alipay-icon.jpg" alt="支付宝" className="h-5 w-5 rounded object-cover" />
                  <img src="/assets/wechat-pay-icon.jpg" alt="微信支付" className="h-5 w-5 rounded object-cover" />
                  <img src="/assets/usdt-icon.svg" alt="USDT" className="h-5 w-5 rounded object-contain" />
                </div>
              </div>
            </div>

            {/* 右 6 列：恢复上一版大气立体品牌瓷卡 + 三行左右错落截断视口（呼应阶梯动势） */}
            <div
              data-testid="closing-brand-marquee-wall"
              className="min-w-0 space-y-2 py-4 lg:col-span-6"
            >
              {/* 第一行：从左到右（靠左起始、右侧提前渐隐截断） */}
              <div data-testid="closing-marquee-row-1" className={cn(styles.closingReelViewport, "w-full lg:w-[86%] lg:mr-auto")}>
                <div className={styles.closingRowLTR}>
                  {(hasMounted ? [...CLOSING_BRAND_ROW_1, ...CLOSING_BRAND_ROW_1] : CLOSING_BRAND_ROW_1).map((brand, idx) => {
                    const isClone = idx >= CLOSING_BRAND_ROW_1.length;
                    return (
                    <Link
                      key={`r1-${brand.name}-${idx}`}
                      href={localizeStorefrontHref(brand.href, locale)}
                      aria-hidden={isClone || undefined}
                      data-nosnippet={isClone ? "true" : undefined}
                      tabIndex={isClone ? -1 : undefined}
                      onClick={(e) => onNavigateClick(e, localizeStorefrontHref(brand.href, locale))}
                      className={cn(
                        "group flex min-w-[236px] shrink-0 items-center gap-4 rounded-[26px] px-5 py-4",
                        styles.closingBrandTileLarge
                      )}
                    >
                      <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#EFE3D6] bg-white p-1.5 shadow-sm">
                        <img src={brand.src} alt={isClone ? "" : brand.name} className="h-full w-full rounded-xl object-contain" />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-[15px] font-black text-[#17120E] group-hover:text-[#C24D18]">
                          {brand.name}
                        </div>
                        <div className="mt-0.5 truncate text-xs font-medium text-[#7A685B]">{brand.sub}</div>
                      </div>
                    </Link>
                    );
                  })}
                </div>
              </div>

              {/* 第二行：从右到左（向右错开缩进、延伸至最右侧渐隐截断） */}
              <div data-testid="closing-marquee-row-2" className={cn(styles.closingReelViewport, "w-full lg:w-[90%] lg:ml-auto")}>
                <div className={styles.closingRowRTL}>
                  {(hasMounted ? [...CLOSING_BRAND_ROW_2, ...CLOSING_BRAND_ROW_2] : CLOSING_BRAND_ROW_2).map((brand, idx) => {
                    const isClone = idx >= CLOSING_BRAND_ROW_2.length;
                    return (
                    <Link
                      key={`r2-${brand.name}-${idx}`}
                      href={localizeStorefrontHref(brand.href, locale)}
                      aria-hidden={isClone || undefined}
                      data-nosnippet={isClone ? "true" : undefined}
                      tabIndex={isClone ? -1 : undefined}
                      onClick={(e) => onNavigateClick(e, localizeStorefrontHref(brand.href, locale))}
                      className={cn(
                        "group flex min-w-[236px] shrink-0 items-center gap-4 rounded-[26px] px-5 py-4",
                        styles.closingBrandTileLarge
                      )}
                    >
                      <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#EFE3D6] bg-white p-1.5 shadow-sm">
                        <img src={brand.src} alt={isClone ? "" : brand.name} className="h-full w-full rounded-xl object-contain" />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-[15px] font-black text-[#17120E] group-hover:text-[#C24D18]">
                          {brand.name}
                        </div>
                        <div className="mt-0.5 truncate text-xs font-medium text-[#7A685B]">{brand.sub}</div>
                      </div>
                    </Link>
                    );
                  })}
                </div>
              </div>

              {/* 第三行：从左到右（中段微错峰、左右各留呼吸边距） */}
              <div data-testid="closing-marquee-row-3" className={cn(styles.closingReelViewport, "w-full lg:w-[86%] lg:ml-[6%]")}>
                <div className={styles.closingRowLTRSlow}>
                  {(hasMounted ? [...CLOSING_BRAND_ROW_3, ...CLOSING_BRAND_ROW_3] : CLOSING_BRAND_ROW_3).map((brand, idx) => {
                    const isClone = idx >= CLOSING_BRAND_ROW_3.length;
                    return (
                    <Link
                      key={`r3-${brand.name}-${idx}`}
                      href={localizeStorefrontHref(brand.href, locale)}
                      aria-hidden={isClone || undefined}
                      data-nosnippet={isClone ? "true" : undefined}
                      tabIndex={isClone ? -1 : undefined}
                      onClick={(e) => onNavigateClick(e, localizeStorefrontHref(brand.href, locale))}
                      className={cn(
                        "group flex min-w-[236px] shrink-0 items-center gap-4 rounded-[26px] px-5 py-4",
                        styles.closingBrandTileLarge
                      )}
                    >
                      <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#EFE3D6] bg-white p-1.5 shadow-sm">
                        <img src={brand.src} alt={isClone ? "" : brand.name} className="h-full w-full rounded-xl object-contain" />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-[15px] font-black text-[#17120E] group-hover:text-[#C24D18]">
                          {brand.name}
                        </div>
                        <div className="mt-0.5 truncate text-xs font-medium text-[#7A685B]">{brand.sub}</div>
                      </div>
                    </Link>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 首页唯一旗舰页脚 */}
        <footer
          data-testid="flagship-home-footer"
          className="mx-auto mt-10 w-full max-w-[1320px] border-t border-[#8A5E3A]/15 pt-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-[#6E5C4E]">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-bold text-[#241B15]">© 2026 Jianlian.shop</span>
              <span className="text-[#B8A696]">·</span>
              <span>一站式数字商品服务</span>
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <Link href={localizeStorefrontHref("/products/digital-accounts", locale)} onClick={(e) => onNavigateClick(e, localizeStorefrontHref("/products/digital-accounts", locale))} className="transition hover:text-[#241B15]">
                数字账号
              </Link>
              <Link href={localizeStorefrontHref("/products/ai-membership", locale)} onClick={(e) => onNavigateClick(e, localizeStorefrontHref("/products/ai-membership", locale))} className="transition hover:text-[#241B15]">
                AI 会员
              </Link>
              <Link href="/account/orders" onClick={(e) => onNavigateClick(e, "/account/orders")} className="transition hover:text-[#241B15]">
                订单查询
              </Link>
              <Link href={localizeStorefrontHref("/tutorials", locale)} onClick={(e) => onNavigateClick(e, localizeStorefrontHref("/tutorials", locale))} className="transition hover:text-[#241B15]">
                使用指南
              </Link>
              <Link href="/tickets" onClick={(e) => onNavigateClick(e, "/tickets")} className="transition hover:text-[#241B15]">
                工单中心
              </Link>
              <Link href="/terms" onClick={(e) => onNavigateClick(e, "/terms")} className="transition hover:text-[#241B15]">
                用户协议
              </Link>
              <Link href="/refund" onClick={(e) => onNavigateClick(e, "/refund")} className="transition hover:text-[#241B15]">
                退款政策
              </Link>
              <Link href="/privacy" onClick={(e) => onNavigateClick(e, "/privacy")} className="transition hover:text-[#241B15]">
                隐私政策
              </Link>
              <button
                type="button"
                onClick={() => openPublicSupport()}
                className="font-semibold text-[#B45328] transition hover:underline"
              >
                联系我们
              </button>
            </div>
          </div>
        </footer>
      </section>
    </div>
  );
}
