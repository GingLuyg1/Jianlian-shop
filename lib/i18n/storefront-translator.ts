"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import type { DynamicPatternRule } from "./dynamic-patterns";
import {
  convertCnyTextToUsd,
  convertSplitCurrencyPair,
  DEFAULT_STOREFRONT_USDT_RATE,
  isValidUsdtCnyRate,
  normalizeUsdtCnyRate,
  STOREFRONT_USDT_RATE_STORAGE_KEY,
  type StorefrontUsdtRateMeta,
} from "./storefront-currency";

export type StorefrontLocale = "zh-CN" | "en";

export const STOREFRONT_LOCALE_STORAGE_KEY = "jianlian_storefront_locale";
export const STOREFRONT_LOCALE_CHANGE_EVENT = "jianlian:storefront-locale-change";
export const STOREFRONT_USDT_RATE_CHANGE_EVENT = "jianlian:storefront-usdt-rate-change";

export const STOREFRONT_LOCALE_OPTIONS: ReadonlyArray<{
  code: StorefrontLocale;
  shortLabel: string;
  label: string;
}> = [
  { code: "zh-CN", shortLabel: "中文", label: "简体中文" },
  { code: "en", shortLabel: "EN", label: "English" },
];

/**
 * Lightweight synchronous core map kept in the initial bundle so global nav,
 * headers, buttons, and common labels flip in <1ms with zero layout flash.
 * Full page-level dictionaries are lazy-loaded on demand only when locale === "en".
 */
const CORE_EXACT_EN_MAP: Record<string, string> = {
  // Brand & Global Navigation
  "数字商品服务": "Digital Goods Service",
  "首页": "Home",
  "资源中心": "Catalog",
  "商城": "Store",
  "短信验证": "SMS Verification",
  "商城订单": "Store Orders",
  "返回商城订单": "Back to Store Orders",
  "全部商品": "All Products",
  "国际通讯卡": "Global SIM & eSIM",
  "国际 SIM 卡": "Global SIM & eSIM",
  "数字 / 社媒账号": "Digital IDs",
  "数字账号": "Digital IDs",
  "AI 会员充值": "AI Plans",
  "AI会员充值": "AI Plans",
  "礼品卡 / 充值卡": "Gift Cards",
  "API 接码": "API OTP",
  "全球接码": "Global SMS",
  "临时号码": "Global SMS",
  "其他服务": "More Services",
  "SIM 卡服务": "SIM Services",
  "全球流量卡": "Global Data SIM",
  "帮助中心": "Help Center",
  "使用教程": "Tutorials",
  "工单中心": "Support Tickets",
  "实用工具": "Utilities",
  "我的": "My Account",
  "账号充值": "Top Up Balance",
  "账户充值": "Top Up Balance",
  "订单查询": "Order Lookup",
  "推广中心": "Affiliates",
  "个人中心": "Profile",
  "在线客服": "Live Support",
  "联系客服": "Live Support",
  "联系我们": "Contact Us",
  "必填": "Required",
  "用户中心": "Account Center",
  "订单结果": "Order Result",
  "工具箱": "Utilities",
  "© 2026 Jianlian · 一站式数字商品服务": "© 2026 Jianlian · All-in-One Digital Goods",
  "公告": "Notice",
  "余额": "Balance",
  "登录 / 注册": "Sign In",
  "登录": "Sign In",
  "注册": "Sign Up",
  "退出登录": "Sign Out",
  "我的账号": "My Account",
  "我的订单": "My Orders",
  "售后退款": "Refunds",
  "账号安全": "Security",
  "隐私与导出": "Privacy & Export",
  "开发者 API": "Developer API",
  "用户协议": "Terms of Service",
  "隐私政策": "Privacy Policy",

  // High-frequency Home, Catalog & Common Controls
  "精选商品分类": "Featured Categories",
  "热门分类": "Popular Categories",
  "免登极速下单": "Guest Checkout",
  "选择类目直达实时现货列表，库存与售价以商品详情页为准": "Pick a category for live stock & real-time pricing",
  "点击任意子分类直接进入对应商品列表": "Tap any subcategory to browse live products",
  "跨分类一站式检索 · 有库存与预约发货置顶，暂无库存自动沉底": "Search across all categories · In-stock & pre-order items first",
  "登录后查看充值记录": "Sign in to view top-up history",
  "请填写必要的订单备注。": "Enter any required order note.",
  "375 小屏": "375 S",
  "390 标屏": "390 M",
  "430 大屏": "430 L",
  "1366 笔记本": "1366 Laptop",
  "一站式数字商品服务": "One-Stop Digital Goods Store",
  "精选海外资源，支持即时履约与自助查单": "Curated global digital goods with instant delivery & self-service lookup",
  "查看全部": "View All",
  "实体卡": "Physical SIM",
  "热销": "Hot",
  "订阅": "Subscriptions",
  "直充": "Direct Top-Up",
  "即时到账": "Instant",
  "全站现货": "In Stock",
  "浏览全部商品": "Browse All Products",
  "立即浏览": "Explore Now",
  "购买前核对": "Check Before Buying",
  "按说明交付": "Clear Delivery",
  "交付后检验": "Inspect After Delivery",
  "地区、规格、库存与交付说明": "Region, specs, stock & delivery details",
  "自动发货即时发卡，人工按时履约": "Instant auto-delivery or timely manual fulfillment",
  "收到账号或卡密后请第一时间核验": "Verify your account or code right upon receipt",
  "仅提供合法合规数字服务": "Compliant digital services only",
  "推广返 3%": "Earn 3% Referral",
  "推广返佣 3%": "Earn 3% Commission",
  "国际漫游实体卡与低月租接码卡": "Global roaming & low-cost SMS verification SIMs",
  "海外主流社媒与常用工具成品账号": "Ready-to-use global social & utility accounts",
  "海外主流 AI 工具会员与额度充值": "Top global AI memberships & credit top-ups",
  "多区应用商店与游戏平台官方礼品卡": "Official multi-region app store & gaming gift cards",
  "支持多种支付方式，实时充值到账": "Multiple payment methods with instant credit",
  "一站浏览全站上架商品与实时库存": "Browse all listed products & live stock in one place",
  "美区 / 港区 / 日区等独享成品 ID": "US / HK / JP dedicated Apple IDs",
  "高品质稳定邮箱，支持多场景注册": "Reliable aged & fresh Gmail accounts",
  "ChatGPT Plus / Claude / Gemini 订阅": "ChatGPT Plus / Claude / Gemini plans",
  "英国原生实体卡，0 月租长期保号": "UK native physical SIM, zero monthly fee",
  "全天候自助交付与售后保障": "24/7 Auto Delivery & Support",

  // Categories & Regions
  "Gmail 邮箱": "Gmail",
  "Outlook 邮箱": "Outlook",
  "Apple 礼品卡": "Apple Gift Cards",
  "Netflix 礼品卡": "Netflix Gift Cards",
  "Steam 礼品卡": "Steam Gift Cards",
  "Amazon 亚马逊": "Amazon",
  "Airbnb 爱彼迎": "Airbnb",
  "Blizzard 暴雪": "Blizzard",
  "新Apple ID": "New Apple ID",
  "老Apple ID": "Aged Apple ID",
  "成品账号": "Ready Accounts",
  "Gmail邮箱新号": "Fresh Gmail",
  "Gmail邮箱老号": "Aged Gmail",
  "Gmail 教育/企业域名": "Edu / Workspace Gmail",
  "微软邮箱号": "Outlook / Hotmail",
  "指定国家邮箱": "Country-Specific Mail",
  "英国": "United Kingdom",
  "新西兰": "New Zealand",
  "美国": "United States",
  "香港": "Hong Kong",
  "日本": "Japan",
  "欧洲": "Europe",
  "西班牙": "Spain",
  "法国": "France",
  "SIM 卡充值": "SIM Top-Up",

  // Common Actions & Statuses
  "搜索": "Search",
  "搜索商品、SKU、规格或分类": "Search products or SKUs",
  "搜索商品名称、关键词...": "Search products or keywords...",
  "商品加载中...": "Loading products...",
  "仅看有货": "In Stock Only",
  "排序：": "Sort:",
  "推荐排序": "Recommended",
  "按销量排序": "Top Sales",
  "价格从低到高": "Price: Low to High",
  "价格从高到低": "Price: High to Low",
  "按近 30 天曝光点击率推荐": "Ranked by 30-day CTR & popularity",
  "按曝光点击率与综合表现推荐": "Ranked by click-through rate & popularity",
  "热销商品优先展示": "Best-selling products first",
  "低价商品优先展示": "Lowest price first",
  "高价商品优先展示": "Highest price first",
  "库存充裕": "In Stock",
  "库存充足": "In Stock",
  "库存紧张": "Low Stock",
  "暂无库存": "Out of Stock",
  "预约发货": "Pre-Order",
  "已售罄": "Sold Out",
  "销量": "Sold",
  "自动发货": "Auto Delivery",
  "人工发货": "Manual Delivery",
  "物流发货": "Physical Shipping",
  "下单48小时内物流发货": "Ships within 48h",
  "24小时内": "within 24h",
  "拿到账号第一时间检查账号": "Inspect your account immediately upon delivery",
  "严禁用于违法犯罪活动": "Strictly prohibited for illegal activities",
  "立即购买": "Buy Now",
  "查看详情": "View Details",
  "全部": "All",
  "重置": "Reset",
  "刷新": "Refresh",
  "重试": "Retry",
  "取消": "Cancel",
  "确认": "Confirm",
  "返回": "Back",
  "关闭": "Close",
  "复制": "Copy",
  "已复制": "Copied",
  "上一页": "Prev",
  "下一页": "Next",
  "加载中...": "Loading...",
  "暂无相关商品": "No matching products found",
  "暂无记录": "No records yet",
  "暂无分类": "No categories",
  "清空筛选": "Clear Filters",
  "分类": "Categories",
  "提交订单": "Place Order",
  "去支付": "Pay Now",
  "立即支付": "Pay Now",
  "支付方式": "Payment Method",
  "余额支付": "Account Balance",
  "支付宝": "Alipay",
  "微信支付": "WeChat Pay",
  "订单总额": "Order Total",
  "实付金额": "Amount Due",
  "商品总价": "Subtotal",
  "优惠减免": "Discount",
  "通道手续费": "Gateway Fee",
  "应付总额": "Total Payable",
  "应付金额": "Total Due",
  "账户余额": "Account Balance",
  "当前余额": "Current Balance",
  "充值金额": "Top-Up Amount",
  "确认充值": "Top Up Now",
  "立即充值": "Top Up Now",
  "充值记录": "Top-Up History",
  "订单号": "Order No.",
  "支付状态": "Payment Status",
  "订单状态": "Order Status",
  "下单时间": "Order Time",
  "已支付": "Paid",
  "待支付": "Unpaid",
  "已完成": "Completed",
  "处理中": "Processing",
  "已取消": "Cancelled",
  "已过期": "Expired",
  "已退款": "Refunded",
  "查询订单": "Lookup Order",
  "输入订单号或下单邮箱": "Enter order number or email",
  "忘记密码": "Forgot Password",
  "记住我": "Remember Me",
  "邮箱地址": "Email Address",
  "密码": "Password",
  "确认密码": "Confirm Password",
  "发送验证码": "Send Code",
  "验证码": "Verification Code",
  "选择规格": "Select Option",
  "购买数量": "Quantity",
  "收货邮箱": "Delivery Email",
  "接收卡密邮箱": "Delivery Email",
  "请输入接收卡密的邮箱地址": "Enter email to receive your order",
  "优惠券": "Coupon",
  "使用优惠券": "Apply Coupon",
  "输入优惠码": "Enter coupon code",
  "商品详情": "Product Details",
  "商品说明": "Description",
  "购买须知": "Buyer Notice",
  "售后保障": "After-Sales Support",
  "配套图文教程": "Illustrated Guides",
  "前往教程中心": "Open Tutorials",
  "立即查看": "Read Guide",
  "使用步骤": "How to Use",
  "常见问题": "FAQ",
  "商品说明、质保与交付规则": "Specifications, Warranty & Delivery",
  "定制说明、交付时效与质保规则": "Custom Specs, Delivery Time & Warranty",
  "定制与使用流程": "Custom Order & Setup Steps",
  "售后与风控注意事项": "After-Sales & Risk Warnings",
  "注意事项": "Important Notes",
  "重要使用限制": "Critical Usage Restrictions",
  "质保政策": "Warranty Policy",
  "发货格式": "Delivery Format",
  "适用场景": "Use Cases",
  "商品内容": "Included",
  "定制内容": "Custom Package",
  "发货方式与时效": "Delivery Method & ETA",
  "交付资料格式": "Delivery Format",
  "改密与安全建议": "Security & Password Tips",
  "改密与养号建议": "Security & Warm-Up Tips",
  "专属定制 · 纯净手工注册": "Custom Made · Clean Manual Setup",
  "人工发货 · 24 小时内交付": "Manual Delivery · Within 24h",
  "质保首次登录 · 建议 7 天后改密": "First-Login Warranty · Change Password After 7 Days",
  "下单后点此联系客服提交定制要求": "Contact Support After Checkout to Submit Specs",
  "一对一按需定制": "1-on-1 Custom Registration",
  "人工发货 · 24 小时内": "Manual Delivery · Within 24h",
  "质保首次登录": "First-Login Warranty",
  "建议 7 天后再改密": "Change Password After 7 Days",
  "仅限 App Store 登录": "App Store Login Only",
  "独享成品账号": "Dedicated Ready Account",
  "全套信息秒级发货": "Instant Full Credentials",
  "商品 / 充值均返 3%": "3% on Orders & Top-Ups",
  "0 手续费转入余额": "0% Fee to Balance",
  "累计佣金": "Total Commission",
  "冻结待结算 (72h)": "Pending (72h)",
  "累计已转入": "Transferred",
  "可转余额": "Available",
  "转入余额": "Transfer",
  "最低转入余额门槛进度": "Transfer Threshold Progress",
  "立即转入 →": "Transfer Now →",
  "专属二维码海报": "QR Referral Posters",
  "专属推广工作台": "Referral Workbench",
  "固定唯一邀请码，短链与左侧 4 套二维码海报实时同步": "Permanent invite code synced with all 4 QR posters",
  "定制素材联系客服": "Custom Assets Support",
  "专属推广短链": "Your Referral Link",
  "永久绑定推荐关系": "Permanent Attribution",
  "复制短链": "Copy Link",
  "快捷推广话术（搭配海报转发）": "Quick Share Copy (Pair with Poster)",
  "复制话术": "Copy Text",
  "已复制话术": "Copied",
  "邀请注册": "Sign-Ups",
  "有效返佣笔数": "Qualified Orders",
  "有效计佣金额": "Qualified Volume",
  "固定返佣率": "Commission Rate",
  "推广流程与返佣规则": "How It Works & Rules",
  "商品返佣 3%": "3% Product Commission",
  "充值提佣 3% · 已开放": "3% Top-Up Commission · Live",
  "分享海报或短链": "Share Poster or Link",
  "好友独立注册": "Friend Registers",
  "消费或充值返 3%": "Earn 3% Commission",
  "右键复制含码海报或转发专属短链": "Copy QR poster or share your referral link",
  "系统自动绑定推广关系并校验 IP": "Auto-binds referral & verifies IP",
  "满额一键 0 手续费转入本站余额": "Transfer to store balance with 0% fee",
  "返佣记录": "Commission History",
  "转入余额记录": "Transfer History",
  "刷新记录": "Refresh",
  "被邀请好友": "Invited User",
  "来源 / 单号": "Source / Order No.",
  "计佣金额": "Base Amount",
  "佣金率": "Rate",
  "返佣金额": "Commission",
  "状态 · 全部": "Status · All",
  "时间": "Time",
  "一键复制海报": "Copy Poster",
  "下载高清原图": "Download HD",
  "大图": "Preview",
  "搜索好友 / 订单号 / 充值单号": "Search user / order / top-up no.",
  "Telegram 客服": "Telegram Support",
  "Telegram 官方群组": "Telegram Group",
  "Telegram 通知频道": "Telegram Channel",
  "加入群组": "Join Group",
  "订阅频道": "Subscribe",
  "客服工作时间": "Support Hours",
  "提交工单": "Submit Ticket",
  "我的工单": "My Tickets",
  "新建工单": "New Ticket",
  "工单标题": "Ticket Subject",
  "问题描述": "Issue Details",
  "上传附件": "Upload Attachment",
  "使用指南": "User Guide",
  "新手必看": "Beginner's Guide",
  "Apple ID 配套图文教程（新手必看）": "Apple ID Illustrated Guides (Must Read)",
  "Apple ID 使用与 7 天后改密指南": "Apple ID Setup & 7-Day Password Change Guide",
  "Apple ID异常处理": "Apple ID Troubleshooting",
  "登录验证失败 / 未知错误解决": "Fix Verification Failed / Unknown Error",
  "礼品卡充值后订阅失败解决攻略": "Fix Gift Card Subscription Purchase Failed",
  "纯浏览器本地优先 · 隐私零留存": "Local-First in Browser · Zero Data Stored",
  "专为数字账号、海外订阅与国际 eSIM 打造的轻量级工具箱，点击任意卡片即可在液态玻璃弹窗中即时使用。": "Lightweight toolkit for digital accounts, global subscriptions & eSIMs. Click any card to launch instantly.",
  "纯本地零上传": "100% Local · Zero Upload",
  "无日志实时检测": "Live Check · No Logs",
  "浏览器直连 · Key 不经本站": "Direct Browser · Key Stays Local",
  "纯本地真校验": "Local Checksum Verify",
  "2FA 验证码在线解码": "2FA OTP Online Decoder",
  "全协议两步验证动态口令工具": "All-Protocol Two-Factor Auth Token Generator",
  "粘贴任意 Base32 密钥、otpauth:// 链接、Google Authenticator 迁移码、Steam 令牌或整行账号发货文本，浏览器本地实时解码 6/7/8 位验证码，支持转手机扫码备份。": "Paste any Base32 secret, otpauth:// URI, Google Authenticator export, Steam Guard key, or raw delivery line to generate 6/7/8-digit OTPs locally with QR backup.",
  "Google 迁移码": "Google Migration",
  "Steam 令牌": "Steam Guard",
  "发货行提取": "Auto Extract",
  "多行批量": "Batch Mode",
  "支持一键复制与手机扫码导入": "One-click copy & mobile QR import",
  "打开解码器": "Open Decoder",
  "海外免税州账单地址生成": "Tax-Free Billing Address Generator",
  "美区五大免税州 · 日 / 英 / 港 / 土": "5 US Tax-Free States · JP / UK / HK / TR",
  "一键生成符合当地邮编与区号格式的海外账单地址与英文姓名，覆盖俄勒冈、特拉华、蒙大拿、新罕布什尔、阿拉斯加等免税州，适配 Apple ID、AI 订阅与礼品卡兑换。": "Generate realistic tax-free billing addresses & names (OR, DE, MT, NH, AK, plus JP/UK/HK/TR) formatted for Apple ID, AI subscriptions & gift card redemption.",
  "美国5大免税州": "5 US Tax-Free States",
  "日 / 英 / 港 / 土": "JP / UK / HK / TR",
  "真实格式邮编": "Valid ZIP Format",
  "单项一键复制": "1-Click Field Copy",
  "点击任意字段即可单独复制": "Click any field to copy individually",
  "生成地址": "Generate Address",
  "eSIM / LPA 二维码解析生成": "eSIM / LPA QR Code Generator",
  "GSMA 标准 eSIM 扫码安装助手": "GSMA Standard eSIM QR Setup Assistant",
  "粘贴 LPA:1$SM-DP+$激活码 字符串或整段发货文本，自动拆分 SM-DP+ 服务器地址与激活码，并本地实时生成高清可扫二维码，支持下载 PNG 给 iPhone / Android 直接扫描安装。": "Paste any LPA:1$SM-DP+$ActivationCode string or delivery text to parse SM-DP+ address & code and generate a scannable HD QR PNG for iPhone / Android.",
  "LPA 自动提取": "Auto LPA Extract",
  "SM-DP+ 解析": "SM-DP+ Parser",
  "高清二维码": "HD QR Code",
  "PNG 下载": "Download PNG",
  "适配 iOS 17+ 与 Android eSIM": "Supports iOS 17+ & Android eSIM",
  "生成二维码": "Generate QR",
  "卡密 / 账号批量分列清洗": "Bulk Account & Key Formatter",
  "多格式发货文本一键整理与导出": "Parse, Deduplicate & Export Delivery Lists",
  "批量整理账号----密码----密保----2FA 等任意分隔符文本，自动识别分隔符，支持按列勾选提取、批量替换分隔符、自动去重与导出 TXT / CSV，账号密码全程不离开本地浏览器。": "Clean and split bulk account----password----2FA lines with auto-delimiter detection, column extraction, deduplication & TXT/CSV export — 100% locally in your browser.",
  "自动识别分隔符": "Auto Delimiter",
  "按列提取": "Column Pick",
  "一键去重": "Deduplicate",
  "导出 CSV / TXT": "Export CSV / TXT",
  "内存本地处理，敏感账号零上传": "In-memory only · credentials never uploaded",
  "打开清洗器": "Open Formatter",
  "Gmail 无限别名生成器": "Gmail Unlimited Alias Generator",
  "点号变体（.）与业务标签（+）批量派生": "Batch Dot (.) & Plus (+) Alias Variants",
  "使用 1 个主力 Gmail 邮箱一键批量生成几十至上百个点号分身（a.b.c@gmail.com）或业务标签别名（name+ai01@gmail.com），支持切换 @googlemail.com，全部邮件直达原收件箱。": "Generate dozens or hundreds of dot variants (a.b.c@gmail.com) and plus-tag aliases (name+ai01@gmail.com) from one Gmail inbox, including @googlemail.com support.",
  "点号变体": "Dot Variants",
  "加号标签": "Plus Tags",
  "批量导出 TXT": "Export TXT",
  "官方等效收信，无需额外注册": "Native Gmail routing · no extra signup",
  "生成别名": "Generate Aliases",
  "跨境网络 & IP 风控自检": "Global Network & IP Risk Check",
  "出口归属 · 时区语言匹配 · WebRTC 检测": "Exit IP · Timezone/Locale Match · WebRTC Leak",
  "一键检测当前出口 IP 归属国、ISP 与 ASN 机房特征，对比本地浏览器时区、语言是否与代理节点冲突，并执行 WebRTC 泄漏自检，快速排查 AI / 海外账号登录风控原因。": "Inspect your exit IP country, ISP & ASN datacenter traits, check timezone/language mismatch against your proxy, and run a WebRTC leak check to diagnose login risk.",
  "IP 归属与 ASN": "IP & ASN Info",
  "时区冲突诊断": "Timezone Check",
  "WebRTC 自检": "WebRTC Leak",
  "风控排查": "Risk Diagnosis",
  "实时检测不留存任何访问日志": "Live check · zero access logs stored",
  "开始检测": "Run Check",
  "AI API Key 在线测活 & 余额/模型": "AI API Key Tester & Balance Check",
  "OpenAI / DeepSeek / OpenRouter / Gemini / 中转站": "OpenAI / DeepSeek / OpenRouter / Gemini / Relays",
  "支持批量粘贴 API Key 浏览器直连目标接口测活，实时检测有效状态、响应延迟、可用模型列表与账户余额（DeepSeek / OpenRouter / 兼容中转站），Key 绝不经过本站服务器。": "Batch-test API keys directly from your browser for validity, latency, available models & balance (DeepSeek / OpenRouter / compatible relays). Keys never touch our server.",
  "批量测活": "Batch Test",
  "模型列表搜索": "Model Search",
  "余额探测": "Balance Check",
  "支持任意中转站": "Custom Relays",
  "一键复制可用 Key 与脱敏测活报告": "Copy valid keys & redacted reports",
  "开始测活": "Test Keys",
  "USDT 链上地址校验 & TxHash 查账": "USDT Address Validator & TxHash Lookup",
  "BEP20 / TRC20 真校验和识别 · 区块浏览器直达": "BEP20 / TRC20 Checksum Verify · Explorer Links",
  "自动识别 BEP20 (0x) 与 TRC20 (T) 收款地址及 64 位交易哈希，内置 TRON Base58Check 双重 SHA-256 真校验和防打错字母丢币，并支持一键直达 BscScan / TronScan 核对到账。": "Detect BEP20 (0x) & TRC20 (T) addresses and 64-char TxHashes with real TRON Base58Check double-SHA256 checksum validation and 1-click BscScan / TronScan links.",
  "TRC20 真校验和": "TRC20 Checksum",
  "BEP20 识别": "BEP20 Detect",
  "TxHash 判链": "TxHash Chain",
  "浏览器一键查账": "1-Click Explorer",
  "转账前核对链类型，彻底防跨链丢币": "Verify chain before transfer to prevent loss",
  "校验查账": "Validate Now",
};

/**
 * Phrase-level replacements applied (longest-first) when a text node still contains CJK characters.
 */
const PHRASE_EN_PAIRS: ReadonlyArray<[string, string]> = [
  ["严禁在系统“设置 / iCloud / 查找我的 iPhone”中登录，以免触发设备锁或个人隐私同步风险；请勿用于违规用途或多人共享。", "NEVER sign in via System Settings / iCloud / Find My iPhone, as this risks activation lock or privacy sync. Do not share or use for prohibited purposes."],
  ["重要提醒：质保首次登录；密码、密保问题等建议稳定使用 7 天后再修改。如遇异常，请第一时间联系在线客服协助处理。", "Important: First-login warranty included. Wait 7 days before changing password or security questions. Contact live support immediately for any issue."],
  ["重要提醒：本商品为人工定制发货（24 小时内交付），质保首次登录；密码、密保问题等建议稳定使用 7 天后再修改。", "Important: Manual custom delivery within 24h, first-login warranty included. Wait 7 days before changing password or security questions."],
  ["牢记域名www.jianlian.shop，本站不提供任何中国大陆业务。网站出售的商品以及社媒服务仅限个人或团体合法电商拓客使用，严禁任何人利用购买的商品进行任何违法犯罪活动。", "Bookmark www.jianlian.shop. No mainland China services provided. All digital goods are strictly for lawful e-commerce & personal use; illegal use is strictly prohibited."],
  ["请牢记域名www.jianlian.shop，本站不提供任何中国大陆业务。网站出售的商品以及社媒服务仅限个人或团体合法电商拓客使用，严禁任何人利用购买的商品进行任何违法犯罪活动。", "Bookmark www.jianlian.shop. No mainland China services provided. All digital goods are strictly for lawful e-commerce & personal use; illegal use is strictly prohibited."],
  ["使用本网站商品发生未经授权的违法犯罪行为所产生的一切责任，均由消费者自行承担，与本站制作者无关。", "Buyers assume full responsibility for any unauthorized or unlawful use of products; site operators bear no liability."],
  ["分享专属短链或二维码海报邀请好友注册，好友充值余额或购买「数字 / 社媒账号」「国际通讯卡（不含 SIM 卡服务）」即享 3% 返佣，冻结 72 小时无退款后自动解冻。", "Share your referral link or QR poster to invite friends. Earn 3% commission on their balance top-ups and eligible Digital/Social or Global SIM & eSIM orders (72h settlement)."],
  ["分享专属短链或二维码海报邀请好友注册，好友充值余额或购买「数字 / 社媒账号」「国际 SIM 卡（不含 SIM 卡服务）」即享 3% 返佣，冻结 72 小时无退款后自动解冻。", "Share your referral link or QR poster to invite friends. Earn 3% commission on their balance top-ups and eligible Digital/Social or Global SIM & eSIM orders (72h settlement)."],
  ["已达门槛，可立即一键转入本站余额", "Threshold reached — ready to transfer to balance"],
  ["(已养号一周以上)", "(Aged 7+ Days)"],
  ["（已养号一周以上）", "(Aged 7+ Days)"],
  ["带密保可改密", "With Security Q&A · Editable"],
  ["无密保可改密", "Editable Password"],
  ["自动发货 · 独享账号", "Auto Delivery · Dedicated Account"],
  ["自动发货 · 售后质保", "Auto Delivery · Warranty"],
  ["支付后系统自动发放兑换码", "Auto-delivered code after payment"],
  ["支付后系统自动采购发放兑换码", "Auto-delivered code after payment"],
  ["系统自动直发，下单后自动发货", "Official direct stock & instant delivery"],
  ["系统自动直采发放，下单后自动发货", "Official direct stock & instant delivery"],
  ["自动发货，下单后即时交付", "Instant auto-delivery after checkout"],
  ["7×24h 自动发货与售后质保", "24/7 Auto Delivery & Support"],
  ["按需定制 · 下单联系客服", "Custom Order · Contact Support"],
  ["按需定制 · 24小时内人工交付", "Custom Order · 24h Manual Delivery"],
  ["独享定制 · 24小时内人工交付", "Dedicated Custom · 24h Manual Delivery"],
  ["国际通讯卡（不含 SIM 卡服务）", "Global SIM & eSIM (excl. SIM services)"],
  ["国际 SIM 卡（不含 SIM 卡服务）", "Global SIM & eSIM (excl. SIM services)"],
  ["数字 / 社媒账号", "Digital IDs"],
  ["礼品卡 / 充值卡", "Gift Cards"],
  ["国际通讯卡", "Global SIM & eSIM"],
  ["国际 SIM 卡", "Global SIM & eSIM"],
  ["AI 会员充值", "AI Plans"],
  ["其他服务", "More Services"],
  ["账号充值", "Top Up Balance"],
  ["全部商品", "All Products"],
  ["订单查询", "Order Lookup"],
  ["推广中心", "Affiliates"],
  ["个人中心", "Profile"],
  ["使用教程", "Tutorials"],
  ["工单中心", "Support Tickets"],
  ["实用工具", "Utilities"],
  ["在线客服", "Live Support"],
  ["质保首次登录", "First-Login Warranty"],
  ["建议 7 天后修改", "Change after 7 days"],
  ["独享成品账号", "Dedicated Ready Account"],
  ["仅限 App Store 登录", "App Store Login Only"],
  ["【定制】", "[Custom] "],
  ["【新Apple ID】", "[New Apple ID] "],
  ["【老Apple ID】", "[Aged Apple ID] "],
  ["【微软邮箱号】", "[Outlook] "],
  ["【指定国家邮箱】", "[Country Mail] "],
  ["【Gmail邮箱新号】", "[Fresh Gmail] "],
  ["【Gmail邮箱老号】", "[Aged Gmail] "],
  ["谷歌邮箱账号", "Gmail Account"],
  ["微软 Outlook 邮箱账号", "Microsoft Outlook Account"],
  ["微软邮箱", "Outlook Mail"],
  ["官方直供", "Official Direct"],
  ["官方直采", "Official Direct"],
  ["自动发货", "Auto Delivery"],
  ["人工发货", "Manual Delivery"],
  ["下单联系客服", "Contact Support"],
  ["按需定制", "Custom"],
  ["库存充裕", "In Stock"],
  ["库存充足", "In Stock"],
  ["库存紧张", "Low Stock"],
  ["暂无库存", "Out of Stock"],
  ["预约发货", "Pre-Order"],
  ["物流发货", "Physical Shipping"],
  ["全新邮箱", "Fresh Mail"],
  ["长效使用", "Long-Term"],
  ["使用网页登录", "Web Login"],
  ["开通POP3/SMTP/IMAP", "POP3/SMTP/IMAP Enabled"],
  ["令牌长效", "Long-Lived Token"],
  ["已授权", "Authorized"],
  ["已绑辅邮", "Recovery Email Linked"],
  ["双令牌通用", "Dual Token"],
  ["充值卡", "Gift Card"],
  ["礼品卡", "Gift Card"],
  ["成品号", "Ready Account"],
  ["独享账号", "Dedicated Account"],
  ["独享", "Dedicated"],
  ["账号", "Account"],
  ["邮箱", "Email"],
  ["老号", "Aged"],
  ["新号", "Fresh"],
  ["免实名", "No KYC"],
  ["0月租", "0 Monthly Fee"],
  ["0 月租", "0 Monthly Fee"],
  ["实体卡", "Physical SIM"],
  ["白卡", "Blank SIM"],
  ["美区", "US "],
  ["港区", "HK "],
  ["日区", "JP "],
  ["英区", "UK "],
  ["韩区", "KR "],
  ["台区", "TW "],
  ["台湾", "Taiwan "],
  ["印度", "India "],
  ["尼日利亚", "Nigeria "],
  ["德国", "Germany "],
  ["新加坡区", "SG "],
  ["新加坡", "Singapore "],
  ["日本", "Japan "],
  ["英国", "UK "],
  ["菲律宾区", "PH "],
  ["菲律宾", "Philippines "],
  ["土耳其", "Turkey "],
  ["印度区", "IN "],
  ["巴西区", "BR "],
  ["马来西亚区", "MY "],
  ["墨西哥区", "MX "],
  ["南非区", "ZA "],
  ["新西兰", "New Zealand "],
  ["西班牙", "Spain "],
  ["阿根廷", "Argentina "],
  ["澳大利亚", "Australia "],
  ["捷克", "Czechia "],
  ["以色列", "Israel "],
  ["邀请码：", "Invite Code: "],
  ["面额", "Face Value"],
  ["个月", " Months"],
];

const CJK_REGEX = /[\u4e00-\u9fff]/;
const CNY_SYMBOL_REGEX = /[¥￥]/;
const SPLIT_CNY_TAIL_REGEX = /(?:CN)?[¥￥]\s*$/;
const TRANSLATABLE_ATTRS = ["placeholder", "title", "aria-label", "alt"] as const;

const mergedEnMap: Record<string, string> = { ...CORE_EXACT_EN_MAP };
const activeDynamicPatterns: DynamicPatternRule[] = [];
const activePhrasePairs: Array<[string, string]> = [...PHRASE_EN_PAIRS];
let hasTranslatedDomOnce = false;
let extendedDictionariesLoaded = false;
let extendedDictionariesPromise: Promise<void> | null = null;
let tutorialDictionariesLoaded = false;
let tutorialDictionariesPromise: Promise<void> | null = null;

function readSavedUsdtRateMeta(): StorefrontUsdtRateMeta {
  if (typeof window === "undefined") {
    return { rate: DEFAULT_STOREFRONT_USDT_RATE, effectiveDate: "", source: "default" };
  }
  try {
    const raw = window.localStorage.getItem(STOREFRONT_USDT_RATE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StorefrontUsdtRateMeta> & { savedAt?: number };
      if (isValidUsdtCnyRate(parsed?.rate)) {
        return {
          rate: normalizeUsdtCnyRate(parsed.rate),
          effectiveDate: typeof parsed.effectiveDate === "string" ? parsed.effectiveDate : "",
          source: typeof parsed.source === "string" ? parsed.source : "cached",
          updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return { rate: DEFAULT_STOREFRONT_USDT_RATE, effectiveDate: "", source: "default" };
}

let activeUsdtRateMeta: StorefrontUsdtRateMeta = readSavedUsdtRateMeta();
let usdtRateHydratedFromStorage = false;

function ensureUsdtRateHydrated() {
  if (usdtRateHydratedFromStorage || typeof window === "undefined") return;
  usdtRateHydratedFromStorage = true;
  if (activeUsdtRateMeta.source === "default") {
    activeUsdtRateMeta = readSavedUsdtRateMeta();
  }
}

export function getStorefrontUsdtRate(): number {
  ensureUsdtRateHydrated();
  return activeUsdtRateMeta.rate;
}

export function getStorefrontUsdtRateMeta(): StorefrontUsdtRateMeta {
  ensureUsdtRateHydrated();
  return activeUsdtRateMeta;
}

export function setStorefrontUsdtRate(
  rate: number,
  meta?: { effectiveDate?: string; source?: string; updatedAt?: string | null }
) {
  if (!isValidUsdtCnyRate(rate)) return;
  const normalized = normalizeUsdtCnyRate(rate);
  const nextMeta: StorefrontUsdtRateMeta = {
    rate: normalized,
    effectiveDate: meta?.effectiveDate ?? activeUsdtRateMeta.effectiveDate ?? "",
    source: meta?.source ?? "binance_c2c_daily",
    updatedAt: meta?.updatedAt ?? null,
  };
  const changed =
    Math.abs(activeUsdtRateMeta.rate - nextMeta.rate) > 1e-6 ||
    activeUsdtRateMeta.effectiveDate !== nextMeta.effectiveDate ||
    activeUsdtRateMeta.source !== nextMeta.source;

  activeUsdtRateMeta = nextMeta;
  usdtRateHydratedFromStorage = true;

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        STOREFRONT_USDT_RATE_STORAGE_KEY,
        JSON.stringify({ ...nextMeta, savedAt: Date.now() })
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  if (changed && typeof window !== "undefined" && typeof document !== "undefined") {
    if (activeLocale !== "zh-CN" && !isAdminPath()) {
      applyLocaleToRoot(document.body, activeLocale);
    }
    window.dispatchEvent(
      new CustomEvent(STOREFRONT_USDT_RATE_CHANGE_EVENT, { detail: nextMeta })
    );
  }
}

const originalTextByNode = new WeakMap<Text, string>();
const lastTranslatedByNode = new WeakMap<Text, string>();
const originalAttrsByEl = new WeakMap<Element, Record<string, string>>();
const lastTranslatedAttrsByEl = new WeakMap<Element, Record<string, string>>();

let originalDocumentTitle: string | null = null;
let lastTranslatedDocumentTitle: string | null = null;
let activeLocale: StorefrontLocale = "zh-CN";
let observer: MutationObserver | null = null;
let titleObserver: MutationObserver | null = null;
let rafHandle = 0;
let isApplyingDom = false;

export function registerEnglishDictionary(entries: Record<string, string>) {
  Object.assign(mergedEnMap, entries);
}

export function registerDynamicPatterns(rules: ReadonlyArray<DynamicPatternRule>) {
  activeDynamicPatterns.push(...rules);
}

export function registerPhrasePairs(pairs: ReadonlyArray<[string, string]>) {
  const existingKeys = new Set(activePhrasePairs.map(([zh]) => zh));
  for (const pair of pairs) {
    if (!pair[0] || pair[0].length < 2 || existingKeys.has(pair[0])) continue;
    existingKeys.add(pair[0]);
    activePhrasePairs.push(pair);
  }
  activePhrasePairs.sort((a, b) => b[0].length - a[0].length);
}

export async function loadExtendedEnglishDictionaries(): Promise<void> {
  if (extendedDictionariesLoaded) return;
  if (!extendedDictionariesPromise) {
    extendedDictionariesPromise = Promise.all([
      import("./dynamic-patterns"),
      import("./dictionaries/core-ui"),
      import("./dictionaries/checkout-payment"),
      import("./dictionaries/account-promo"),
      import("./dictionaries/tools-tutorials"),
      import("./dictionaries/catalog-products"),
      import("./dictionaries/product-details"),
      import("./dictionaries/api-otp-docs"),
      import("./dictionaries/sim-details"),
      import("./dictionaries/sim-topup-details"),
      import("./dictionaries/giftcard-sim-extra"),
      import("./dictionaries/giftcard-brands-static"),
      import("./dictionaries/giftcard-brands-dynamic"),
      import("./dictionaries/flagship-home"),
    ])
      .then(([dynamicPatterns, coreUi, checkoutPayment, accountPromo, toolsTutorials, catalogProducts, productDetails, apiOtpDocs, simDetails, simTopupDetails, giftcardSimExtra, giftcardBrandsStatic, giftcardBrandsDynamic, flagshipHome]) => {
        registerEnglishDictionary(coreUi.CORE_UI_EN_MAP);
        registerEnglishDictionary(checkoutPayment.CHECKOUT_PAYMENT_EN_MAP);
        registerEnglishDictionary(accountPromo.ACCOUNT_PROMO_EN_MAP);
        registerEnglishDictionary(toolsTutorials.TOOLS_TUTORIALS_EN_MAP);
        registerEnglishDictionary(catalogProducts.CATALOG_EXACT_EN_MAP);
        registerEnglishDictionary(productDetails.PRODUCT_DETAILS_EN_MAP);
        registerEnglishDictionary(apiOtpDocs.API_OTP_AND_DOCS_EN_MAP);
        registerEnglishDictionary(simDetails.SIM_DETAILS_EN_MAP);
        registerEnglishDictionary(simTopupDetails.SIM_TOPUP_DETAILS_EN_MAP);
        registerEnglishDictionary(giftcardSimExtra.GIFTCARD_SIM_EXTRA_EN_MAP);
        registerEnglishDictionary(giftcardBrandsStatic.GIFTCARD_BRANDS_STATIC_EN_MAP);
        registerEnglishDictionary(flagshipHome.FLAGSHIP_HOME_EN_MAP);
        registerDynamicPatterns(dynamicPatterns.DYNAMIC_EN_PATTERNS);
        registerDynamicPatterns(catalogProducts.CATALOG_DYNAMIC_PATTERNS);
        registerDynamicPatterns(giftcardBrandsDynamic.GIFTCARD_BRANDS_DYNAMIC_PATTERNS);
        registerPhrasePairs(catalogProducts.CATALOG_PHRASE_PAIRS);
        extendedDictionariesLoaded = true;
      })
      .catch(() => {
        extendedDictionariesPromise = null;
      });
  }
  await extendedDictionariesPromise;
}

export async function loadTutorialBodyEnglishDictionaries(): Promise<void> {
  if (tutorialDictionariesLoaded) return;
  if (!tutorialDictionariesPromise) {
    tutorialDictionariesPromise = Promise.all([
      import("./dictionaries/tutorial-body-apple"),
      import("./dictionaries/tutorial-body-sim"),
      import("./dictionaries/tutorial-body-ai"),
      import("./dictionaries/tutorial-body-google"),
      import("./dictionaries/tutorial-body-social-misc"),
      import("./dictionaries/tutorial-body-dynamic"),
    ])
      .then(([apple, sim, ai, google, socialMisc, dynamicRules]) => {
        registerEnglishDictionary(apple.TUTORIAL_BODY_APPLE_EN_MAP);
        registerEnglishDictionary(sim.TUTORIAL_BODY_SIM_EN_MAP);
        registerEnglishDictionary(ai.TUTORIAL_BODY_AI_EN_MAP);
        registerEnglishDictionary(google.TUTORIAL_BODY_GOOGLE_EN_MAP);
        registerEnglishDictionary(socialMisc.TUTORIAL_BODY_SOCIAL_MISC_EN_MAP);
        registerDynamicPatterns(dynamicRules.TUTORIAL_BODY_DYNAMIC_PATTERNS);
        tutorialDictionariesLoaded = true;
      })
      .catch(() => {
        tutorialDictionariesPromise = null;
      });
  }
  await tutorialDictionariesPromise;
}

function lookupExactEn(trimmed: string): string | undefined {
  const direct = mergedEnMap[trimmed];
  if (direct) return direct;
  const normalized = trimmed.replace(/[\u200B-\u200D\uFEFF\uFE0F]/g, "").replace(/\s+/g, " ");
  return normalized !== trimmed ? mergedEnMap[normalized] : undefined;
}

function translateSingleSegment(original: string): string {
  const trimmed = original.trim();
  if (!trimmed || !CJK_REGEX.test(trimmed)) return original;

  const exact = lookupExactEn(trimmed);
  if (exact) {
    return original.replace(trimmed, exact);
  }

  // Dynamic regex rules (counts, trust-tier caps, countdowns, alerts, catalog templates)
  for (const rule of activeDynamicPatterns) {
    const match = trimmed.match(rule.pattern);
    if (match) {
      return original.replace(trimmed, rule.replace(match, translateSingleSegment));
    }
  }

  // Phrase-level fallback replacement (multi-char safe phrases only, longest-first).
  // Never emit half-translated Chinese/English gibberish: only accept the result
  // when every CJK character in the segment has been cleanly translated.
  let result = original;
  let replaced = false;
  for (const [zh, en] of activePhrasePairs) {
    if (result.includes(zh)) {
      result = result.split(zh).join(en);
      replaced = true;
    }
  }
  if (!replaced || CJK_REGEX.test(result)) {
    return original;
  }
  result = result
    .replace(/(\+\d+)([A-Za-z])/g, "$1 $2")
    .replace(/([a-z])(Apple\s*ID|Gmail|Outlook|Facebook|Instagram|Threads|Telegram|Twitter|TikTok|Discord|Steam|LinkedIn|YouTube|WhatsApp|First-Time|Aged|Fresh|Ready|Dedicated)/g, "$1 $2")
    .replace(/：/g, ": ")
    .replace(/，/g, ", ")
    .replace(/。/g, ".")
    .replace(/、/g, ", ")
    .replace(/（/g, " (")
    .replace(/）/g, ")")
    .replace(/【/g, "[")
    .replace(/】/g, "]")
    .replace(/[｜丨]/g, " | ")
    .replace(/,([A-Za-z])/g, ", $1")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .replace(/\s{2,}/g, " ");
  return result;
}

/**
 * Translate a Chinese storefront UI string into the target locale, and when
 * `locale === "en"` convert CNY (`¥`) display prices into USD/USDT (`$`) using
 * the backend's daily Binance C2C rate (unless opted out via `convertCurrency: false`).
 * Supports multi-line text (e.g. toast / dialog descriptions) line-by-line.
 */
export function translateStorefrontText(
  original: string,
  locale: StorefrontLocale,
  options?: { convertCurrency?: boolean; usdtRate?: number }
): string {
  if (locale === "zh-CN") return original;
  const trimmed = original.trim();
  if (!trimmed) return original;

  const shouldConvertCurrency = options?.convertCurrency !== false;
  const hasCjk = CJK_REGEX.test(trimmed);
  const hasCny = shouldConvertCurrency && CNY_SYMBOL_REGEX.test(trimmed);
  if (!hasCjk && !hasCny) return original;

  let translated = original;

  if (hasCjk) {
    // Check whole string first (exact + dynamic patterns)
    const exact = lookupExactEn(trimmed);
    if (exact) {
      translated = original.replace(trimmed, exact);
    } else {
      let matchedDynamic = false;
      for (const rule of activeDynamicPatterns) {
        const match = trimmed.match(rule.pattern);
        if (match) {
          translated = original.replace(trimmed, rule.replace(match, translateSingleSegment));
          matchedDynamic = true;
          break;
        }
      }
      if (!matchedDynamic) {
        // Multi-line strings: translate each line cleanly
        translated = original.includes("\n")
          ? original
              .split("\n")
              .map((line) => translateSingleSegment(line))
              .join("\n")
          : translateSingleSegment(original);
      }
    }
  }

  if (shouldConvertCurrency && CNY_SYMBOL_REGEX.test(translated)) {
    const rate = options?.usdtRate ?? getStorefrontUsdtRate();
    translated = convertCnyTextToUsd(translated, rate);
  }

  return translated;
}

function isAdminPath(): boolean {
  if (typeof window === "undefined") return false;
  return window.location.pathname.startsWith("/admin");
}

function isTutorialPath(): boolean {
  if (typeof window === "undefined") return false;
  const pathname = window.location.pathname;
  return (
    pathname === "/tutorials" ||
    pathname.startsWith("/tutorials/") ||
    pathname === "/en/tutorials" ||
    pathname.startsWith("/en/tutorials/")
  );
}

function ensureTutorialDictionariesIfNeeded() {
  if (activeLocale === "zh-CN" || isAdminPath() || tutorialDictionariesLoaded || !isTutorialPath()) {
    return;
  }
  void loadTutorialBodyEnglishDictionaries().then(() => {
    if (activeLocale !== "zh-CN" && !isAdminPath()) {
      applyLocaleToRoot(document.body, activeLocale);
    }
  });
}

function shouldSkipElement(el: Element | null): boolean {
  if (!el) return true;
  const tag = el.tagName;
  if (
    tag === "SCRIPT" ||
    tag === "STYLE" ||
    tag === "CODE" ||
    tag === "PRE" ||
    tag === "TEXTAREA" ||
    tag === "NOSCRIPT" ||
    tag === "SVG"
  ) {
    return true;
  }
  return Boolean(el.closest("[data-no-translate='true'],[data-admin-ui='true']"));
}

function shouldSkipCurrencyConversion(el: Element | null): boolean {
  if (!el) return true;
  return Boolean(el.closest("[data-no-currency-convert='true']"));
}

function findNextSiblingTextNode(node: Text): Text | null {
  let sib: ChildNode | null = node.nextSibling;
  while (sib && sib.nodeType === Node.COMMENT_NODE) {
    sib = sib.nextSibling;
  }
  return sib && sib.nodeType === Node.TEXT_NODE ? (sib as Text) : null;
}

function applyLocaleToDocumentTitle(locale: StorefrontLocale) {
  if (typeof document === "undefined") return;
  const current = document.title ?? "";
  if (locale === "zh-CN") {
    if (originalDocumentTitle !== null && current === lastTranslatedDocumentTitle) {
      document.title = originalDocumentTitle;
    }
    lastTranslatedDocumentTitle = null;
    return;
  }
  if (originalDocumentTitle === null || current !== lastTranslatedDocumentTitle) {
    originalDocumentTitle = current;
  }
  const baseTitle = originalDocumentTitle ?? current;
  const translated = translateStorefrontText(baseTitle, locale);
  if (translated !== current) {
    document.title = translated;
  }
  lastTranslatedDocumentTitle = translated;
}

function applyLocaleToAttributes(root: Node, locale: StorefrontLocale) {
  if (!(root instanceof Element || root instanceof Document)) return;
  const elements = root.querySelectorAll("[placeholder],[title],[aria-label],[alt]");
  elements.forEach((el) => {
    if (el.closest("[data-no-translate='true'],[data-admin-ui='true']")) return;
    let saved = originalAttrsByEl.get(el);
    if (!saved) {
      saved = {};
      originalAttrsByEl.set(el, saved);
    }
    let lastTranslated = lastTranslatedAttrsByEl.get(el);
    if (!lastTranslated) {
      lastTranslated = {};
      lastTranslatedAttrsByEl.set(el, lastTranslated);
    }
    for (const attr of TRANSLATABLE_ATTRS) {
      const current = el.getAttribute(attr);
      if (current === null) continue;
      if (locale === "zh-CN") {
        if (saved[attr] !== undefined && current === lastTranslated[attr]) {
          el.setAttribute(attr, saved[attr]);
        }
        delete lastTranslated[attr];
        continue;
      }
      if (saved[attr] === undefined || current !== lastTranslated[attr]) {
        saved[attr] = current;
      }
      const next = translateStorefrontText(saved[attr], locale, {
        convertCurrency: !shouldSkipCurrencyConversion(el),
      });
      lastTranslated[attr] = next;
      if (current !== next) {
        el.setAttribute(attr, next);
      }
    }
  });
}

function applyLocaleToRoot(root: Node, locale: StorefrontLocale) {
  if (typeof document === "undefined") return;
  isApplyingDom = true;
  try {
    const processedPairSecondNodes = new Set<Text>();
    const activeRate = locale !== "zh-CN" ? getStorefrontUsdtRate() : DEFAULT_STOREFRONT_USDT_RATE;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode() as Text | null;
    while (node) {
      if (processedPairSecondNodes.has(node)) {
        node = walker.nextNode() as Text | null;
        continue;
      }
      const parent = node.parentElement;
      if (!shouldSkipElement(parent) && parent?.tagName !== "INPUT") {
        const current = node.nodeValue ?? "";
        if (locale === "zh-CN") {
          const base = originalTextByNode.get(node);
          const prevTranslated = lastTranslatedByNode.get(node);
          if (base !== undefined && current === prevTranslated) {
            node.nodeValue = base;
          }
          lastTranslatedByNode.delete(node);
        } else {
          const prevTranslated = lastTranslatedByNode.get(node);
          let base = originalTextByNode.get(node);
          if (base === undefined || current !== prevTranslated) {
            base = current;
            originalTextByNode.set(node, base);
          }

          const convertCurrency = !shouldSkipCurrencyConversion(parent);
          let handledAsSplitPair = false;

          // Handle React JSX split text nodes such as `¥{amount}` -> ["¥", <!-- -->, "26.93"]
          if (convertCurrency && SPLIT_CNY_TAIL_REGEX.test(base)) {
            const nextTextNode = findNextSiblingTextNode(node);
            if (nextTextNode) {
              const nextCurrent = nextTextNode.nodeValue ?? "";
              const nextPrevTranslated = lastTranslatedByNode.get(nextTextNode);
              let nextBase = originalTextByNode.get(nextTextNode);
              if (nextBase === undefined || nextCurrent !== nextPrevTranslated) {
                nextBase = nextCurrent;
                originalTextByNode.set(nextTextNode, nextBase);
              }
              const pair = convertSplitCurrencyPair(base, nextBase, activeRate);
              if (pair) {
                const translatedPrefix = translateStorefrontText(pair.nextPrefix, locale, {
                  convertCurrency: true,
                  usdtRate: activeRate,
                });
                const translatedNumeric = translateStorefrontText(pair.nextNumeric, locale, {
                  convertCurrency: true,
                  usdtRate: activeRate,
                });
                lastTranslatedByNode.set(node, translatedPrefix);
                if (current !== translatedPrefix) {
                  node.nodeValue = translatedPrefix;
                }
                lastTranslatedByNode.set(nextTextNode, translatedNumeric);
                if (nextCurrent !== translatedNumeric) {
                  nextTextNode.nodeValue = translatedNumeric;
                }
                processedPairSecondNodes.add(nextTextNode);
                handledAsSplitPair = true;
              }
            }
          }

          if (!handledAsSplitPair) {
            const nextValue = translateStorefrontText(base, locale, {
              convertCurrency,
              usdtRate: activeRate,
            });
            lastTranslatedByNode.set(node, nextValue);
            if (current !== nextValue) {
              node.nodeValue = nextValue;
            }
          }
        }
      }
      node = walker.nextNode() as Text | null;
    }
    applyLocaleToAttributes(root, locale);
    applyLocaleToDocumentTitle(locale);
  } finally {
    isApplyingDom = false;
  }
}

function disconnectObservers() {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  if (titleObserver) {
    titleObserver.disconnect();
    titleObserver = null;
  }
  if (rafHandle && typeof window !== "undefined") {
    window.clearTimeout(rafHandle);
    rafHandle = 0;
  }
  pendingDirtyRoots.clear();
  pendingFullBodyScan = false;
}

const pendingDirtyRoots = new Set<Element>();
let pendingFullBodyScan = false;

function scheduleDomReapply(dirtyRoot?: Element | null) {
  if (isApplyingDom || activeLocale === "zh-CN" || isAdminPath()) return;
  ensureTutorialDictionariesIfNeeded();
  if (dirtyRoot && dirtyRoot !== document.body && document.body.contains(dirtyRoot)) {
    pendingDirtyRoots.add(dirtyRoot);
  } else {
    pendingFullBodyScan = true;
  }
  if (rafHandle) return;
  rafHandle = window.setTimeout(() => {
    rafHandle = 0;
    if (activeLocale === "zh-CN" || isAdminPath()) {
      pendingDirtyRoots.clear();
      pendingFullBodyScan = false;
      return;
    }
    ensureTutorialDictionariesIfNeeded();
    if (pendingFullBodyScan || pendingDirtyRoots.size > 18) {
      pendingDirtyRoots.clear();
      pendingFullBodyScan = false;
      applyLocaleToRoot(document.body, activeLocale);
      return;
    }
    const roots = Array.from(pendingDirtyRoots);
    pendingDirtyRoots.clear();
    for (const root of roots) {
      if (root.isConnected) {
        applyLocaleToRoot(root, activeLocale);
      }
    }
  }, 32);
}

export function getSavedStorefrontLocale(): StorefrontLocale {
  if (typeof window === "undefined") return "zh-CN";
  try {
    const raw = window.localStorage.getItem(STOREFRONT_LOCALE_STORAGE_KEY);
    if (raw === "en" || raw === "zh-CN") return raw;
  } catch {
    // ignore
  }
  return "zh-CN";
}

export function getActiveStorefrontLocale(): StorefrontLocale {
  return activeLocale;
}

/**
 * Cleanly pause storefront translation and restore Chinese DOM when navigating to /admin.
 * Does NOT overwrite the user's saved storefront locale preference in localStorage.
 */
export function suspendStorefrontTranslationForAdmin() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  disconnectObservers();
  if (activeLocale !== "zh-CN") {
    applyLocaleToRoot(document.body, "zh-CN");
  }
  activeLocale = "zh-CN";
  document.documentElement.lang = "zh-CN";
}

export function applyStorefrontLocale(locale: StorefrontLocale) {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  try {
    window.localStorage.setItem(STOREFRONT_LOCALE_STORAGE_KEY, locale);
  } catch {
    // ignore
  }

  if (isAdminPath()) {
    suspendStorefrontTranslationForAdmin();
    return;
  }

  activeLocale = locale;
  document.documentElement.lang = locale;
  disconnectObservers();

  if (locale === "zh-CN") {
    if (hasTranslatedDomOnce) {
      applyLocaleToRoot(document.body, "zh-CN");
      hasTranslatedDomOnce = false;
    }
  } else {
    hasTranslatedDomOnce = true;
    applyLocaleToRoot(document.body, locale);
  }

  if (locale !== "zh-CN") {
    observer = new MutationObserver((mutations) => {
      if (isApplyingDom) return;
      for (const m of mutations) {
        if (m.type === "childList" && m.addedNodes.length > 0) {
          for (let i = 0; i < m.addedNodes.length; i += 1) {
            const added = m.addedNodes[i];
            if (added instanceof Element) {
              scheduleDomReapply(added);
            } else if (m.target instanceof Element) {
              scheduleDomReapply(m.target);
            }
          }
        } else if (m.target instanceof Element) {
          scheduleDomReapply(m.target);
        } else if (m.target.parentElement) {
          scheduleDomReapply(m.target.parentElement);
        }
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["placeholder", "title", "aria-label", "alt"],
    });

    const titleEl = document.querySelector("title");
    if (titleEl) {
      titleObserver = new MutationObserver(() => {
        if (isApplyingDom || activeLocale === "zh-CN" || isAdminPath()) return;
        applyLocaleToDocumentTitle(activeLocale);
      });
      titleObserver.observe(titleEl, { childList: true, characterData: true, subtree: true });
    }

    // Lazy-load full domain dictionaries on demand and re-apply once ready
    if (!extendedDictionariesLoaded) {
      void loadExtendedEnglishDictionaries().then(() => {
        if (activeLocale !== "zh-CN" && !isAdminPath()) {
          applyLocaleToRoot(document.body, activeLocale);
        }
      });
    }
    ensureTutorialDictionariesIfNeeded();
  }

  window.dispatchEvent(new CustomEvent(STOREFRONT_LOCALE_CHANGE_EVENT, { detail: { locale } }));
}

export function useStorefrontLocale() {
  const pathname = usePathname();
  const routeLocale: StorefrontLocale =
    pathname === "/en" || pathname?.startsWith("/en/") ? "en" : "zh-CN";
  const [locale, setLocale] = useState<StorefrontLocale>(routeLocale);

  useEffect(() => {
    const nextInitial: StorefrontLocale =
      routeLocale === "en" ? "en" : getSavedStorefrontLocale();
    setLocale(nextInitial);

    const handleLocaleEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ locale?: StorefrontLocale }>).detail;
      if (detail?.locale === "en" || detail?.locale === "zh-CN") {
        setLocale(detail.locale);
      } else {
        setLocale(routeLocale === "en" ? "en" : getSavedStorefrontLocale());
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== STOREFRONT_LOCALE_STORAGE_KEY) return;
      const next = routeLocale === "en" ? "en" : getSavedStorefrontLocale();
      setLocale(next);
      applyStorefrontLocale(next);
    };

    window.addEventListener(STOREFRONT_LOCALE_CHANGE_EVENT, handleLocaleEvent);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(STOREFRONT_LOCALE_CHANGE_EVENT, handleLocaleEvent);
      window.removeEventListener("storage", handleStorage);
    };
  }, [routeLocale]);

  const toggleLocale = () => {
    const next: StorefrontLocale = locale === "zh-CN" ? "en" : "zh-CN";
    setLocale(next);
    applyStorefrontLocale(next);
  };

  return {
    locale,
    setLocale: (next: StorefrontLocale) => {
      setLocale(next);
      applyStorefrontLocale(next);
    },
    toggleLocale,
  };
}

export function useStorefrontUsdtRate(): StorefrontUsdtRateMeta {
  const [meta, setMeta] = useState<StorefrontUsdtRateMeta>({
    rate: DEFAULT_STOREFRONT_USDT_RATE,
    effectiveDate: "",
    source: "default",
  });

  useEffect(() => {
    setMeta(getStorefrontUsdtRateMeta());

    const handleRateEvent = (event: Event) => {
      const detail = (event as CustomEvent<StorefrontUsdtRateMeta>).detail;
      if (detail && isValidUsdtCnyRate(detail.rate)) {
        setMeta(detail);
      } else {
        setMeta(getStorefrontUsdtRateMeta());
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== STOREFRONT_USDT_RATE_STORAGE_KEY) return;
      const saved = readSavedUsdtRateMeta();
      setMeta(saved);
    };

    window.addEventListener(STOREFRONT_USDT_RATE_CHANGE_EVENT, handleRateEvent);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(STOREFRONT_USDT_RATE_CHANGE_EVENT, handleRateEvent);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  return meta;
}
