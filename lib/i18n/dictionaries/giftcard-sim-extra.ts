/**
 * Lazy-loaded English dictionary for Apple Gift Card regional details (27 regions)
 * and the 8 remaining flagship SIM detail cards (Haha SIM, One NZ, Vodafone,
 * Rakuten Mobile, European Pass, Orange, Movistar, Lucky2).
 * Loaded dynamically only when storefront locale === "en" (0 kB overhead for zh-CN).
 */
export const GIFTCARD_SIM_EXTRA_EN_MAP: Record<string, string> = {
  // === AppleGiftCardProductDetails.tsx ===
  "苹果": "Apple",
  "印度尼西亚区": "Indonesia",
  "澳大利亚区": "Australia",
  "沙特阿拉伯区": "Saudi Arabia",
  "沙特阿拉伯": "Saudi Arabia",
  "阿联酋": "UAE",
  "巴西": "Brazil",
  "瑞士": "Switzerland",
  "奥地利": "Austria",
  "比利时": "Belgium",
  "爱尔兰": "Ireland",
  "丹麦": "Denmark",
  "挪威": "Norway",
  "芬兰": "Finland",
  "希腊": "Greece",
  "匈牙利": "Hungary",
  "冰岛": "Iceland",
  "克罗地亚": "Croatia",
  "中国大陆": "Mainland China",
  "热门高性价比低价区 · iCloud+ / 影音会员 / AI 内购省钱首选":
    "Top Value Region · Best Savings for iCloud+, Media & AI Subscriptions",
  "土耳其区常年是 iCloud+、Apple Music、YouTube、ChatGPT 等 iOS 内购极具性价比的地区；兑换前请确认 Apple ID 已完整填写土耳其本地城市、街道及邮编等有效账单地址。":
    "Turkey offers standout pricing on iCloud+, Apple Music, YouTube, and ChatGPT via iOS IAP. Ensure your Turkish Apple ID has a complete local Turkish billing address before redeeming.",
  "超低价订阅热门区 · 流媒体、云空间与正版 App 划算之选":
    "Ultra-Value Subscription Region · Great Rates for Cloud, Media & Apps",
  "印度区 App Store 订阅费率极具优势，适合 iCloud+、Apple Music、YouTube Premium 及多款效率软件订阅。":
    "India App Store features highly competitive rates for iCloud+, Apple Music, YouTube Premium, and productivity apps.",
  "东南亚高性价比低价区 · 稳定续费订阅与手游充值":
    "SEA Value Region · Stable Renewals & Mobile Game Top-Ups",
  "🔥 东南亚热门低价区": "🔥 Top SEA Value Region",
  "印尼区面额覆盖 15 万至 200 万印尼盾，适合东南亚区 Apple ID 稳定订阅流媒体、云空间与手游内购。":
    "Denominations from 150K to 2M IDR — ideal for Indonesian Apple ID media, iCloud+, and game IAP.",
  "拉美热门低价区 · 多面额官方直供秒发": "LatAm Value Region · Official Direct Instant Codes",
  "高性价比订阅区": "Value Subscription Region",
  "巴西区支持 20 - 200 BRL 阶梯面额，适用于巴西区 Apple ID 购买应用、游戏与订阅服务。":
    "Supports 20–200 BRL denominations for Brazil Apple ID apps, games, and subscriptions.",
  "北美低价订阅区 · 适配墨西哥区 Apple ID 全生态消费":
    "North America Value Region · Full Mexico Apple ID Support",
  "美洲高性价比区": "Americas Value Region",
  "适用于墨西哥区 Apple ID 充值余额，支持 App Store 应用购置、iCloud+ 及流媒体内购。":
    "Top up your Mexico Apple ID balance for App Store purchases, iCloud+, and streaming subscriptions.",
  "日服手游氪金 & 日区限定 App 必备 · 官方直供即时发码":
    "JP Games & Japan-Only Apps · Official Instant Codes",
  "🎮 日服游戏 / 二次元首选": "🎮 Top Pick for JP Games",
  "日区账号可畅享大量日服独占手游（FGO、赛马娘、碧蓝档案、日服原神等）、日区限定应用及高音质日本 Apple Music 曲库。":
    "Unlock JP-exclusive mobile games (FGO, Uma Musume, Blue Archive, Genshin JP), JP apps, and Japan Apple Music.",
  "英区留学 & 海外主力账号必备 · 2 - 500 英镑全档位直供":
    "UK Main Account Essential · £2–£500 Direct Official Codes",
  "🇬🇧 欧美主流高稳定区": "🇬🇧 High-Stability Western Region",
  "英国区 App Store 应用生态极全，极少出现风控波动，适合在英留学生与追求高稳定性的海外主力 Apple ID。":
    "Full UK App Store catalog with rock-solid stability — ideal for UK residents, students, and primary Apple IDs.",
  "澳区留学与日常消费直充 · 10 - 2000 澳元全档覆盖":
    "Australia Direct Top-Up · 10–2,000 AUD Full Range",
  "🇦🇺 留学主流区": "🇦🇺 Popular Study Region",
  "适用于澳大利亚区 Apple ID，支持澳区本地软件、AI 会员订阅、iCloud+ 与手游充值。":
    "For Australia Apple IDs — covers local apps, AI subscriptions, iCloud+, and game IAP.",
  "北美高稳定英语区 · 5 - 500 加元官方正版直供":
    "High-Stability North America · 5–500 CAD Official Codes",
  "🇨🇦 北美高稳定区": "🇨🇦 Stable North America",
  "加拿大区应用库与美区高度同步且账号风控温和，适合购买 Shadowrocket、AI 工具订阅与北美正版应用。":
    "Matches most of the US App Store library with gentler risk checks — great for Shadowrocket, AI plans & North American apps.",
  "全球应用最全主力区 · AI 会员与付费工具一站充齐":
    "World's Largest App Catalog · AI Plans & Pro Apps in One Place",
  "🇺🇸 全球主力区": "🇺🇸 Primary Global Region",
  "美区 Apple ID 建议使用免税州（如俄勒冈、特拉华、阿拉斯加、蒙大拿、新罕布什尔）账单地址，内购结算免州税。":
    "Use a tax-free US state billing address (OR, DE, AK, MT, NH) on your US Apple ID to save on App Store sales tax.",
  "欧洲核心欧元区 · 德区 Apple ID 官方实时发码": "Core EU Region · Official Germany Apple ID Codes",
  "欧元区礼品卡按国家严格隔离，本商品仅限德国区 Apple ID 兑换使用，请勿跨国家用于法国/西班牙等其他欧元区账号。":
    "Eurozone gift cards are strictly country-locked — valid ONLY for Germany Apple IDs.",
  "法国区官方直供卡密 · 支付后系统自动发码": "Official France Apple Codes · Instant Auto-Delivery",
  "欧元区礼品卡按国家隔离，本商品仅限法国区 Apple ID 兑换，请勿用于其他欧元区国家账号。":
    "Eurozone cards are country-locked — valid ONLY for France Apple IDs.",
  "西班牙区官方直供卡密 · 5 - 250 欧元多档可选": "Official Spain Apple Codes · 5–250 EUR Tiers",
  "仅限西班牙区 Apple ID 兑换，同为欧元区但与其他欧盟国家不互通，下单前请先核对账号国家。":
    "Valid ONLY for Spain Apple IDs — not interchangeable with other Eurozone countries.",
  "荷兰区官方正版直供 · 2 欧元小额起充": "Official Netherlands Apple Codes · From 2 EUR",
  "支持 2 - 250 EUR 灵活面额，仅限荷兰区 Apple ID 兑换使用。": "Flexible 2–250 EUR values, valid ONLY for Netherlands Apple IDs.",
  "意大利区官方正版直供 · 2 欧元小额起充": "Official Italy Apple Codes · From 2 EUR",
  "支持 2 - 250 EUR 多档面额，仅限意大利区 Apple ID 兑换使用。": "Flexible 2–250 EUR values, valid ONLY for Italy Apple IDs.",
  "欧洲高性价比低价区 · 兹罗提官方直供卡密": "European Value Region · Official PLN Codes",
  "🇪🇺 欧洲低价区": "🇪🇺 EU Value Region",
  "波兰区多项订阅与游戏定价较西欧更具优势，仅限波兰区 Apple ID 兑换。":
    "Poland offers lower pricing on many apps & subscriptions vs Western Europe — valid ONLY for Poland Apple IDs.",
  "中东核心区官方直供 · 50 - 5000 迪拉姆全档覆盖": "Middle East Direct · 50–5,000 AED Full Range",
  "适用于阿联酋（UAE）区 Apple ID，支持中东区 App Store、iCloud+ 与热门游戏充值。":
    "For UAE Apple IDs — supports App Store apps, iCloud+, and mobile games.",
  "沙特区官方直供卡密 · 50 - 5000 里亚尔多档直充": "Official Saudi Apple Codes · 50–5,000 SAR",
  "适用于沙特阿拉伯区 Apple ID，支付后系统自动直发官方兑换码。":
    "For Saudi Arabia Apple IDs — official codes auto-delivered upon payment.",
  "大洋洲英语区官方直供 · 5 纽币起充": "Oceania Official Direct · From 5 NZD",
  "🇳🇿 留学主流区": "🇳🇿 Oceania Popular Region",
  "适用于新西兰区 Apple ID 余额充值与 App Store 订阅消费。":
    "Top up your New Zealand Apple ID balance for App Store apps and subscriptions.",
  "瑞士区官方正版直供 · 5 - 240 瑞郎灵活面额": "Official Switzerland Codes · 5–240 CHF",
  "🇨🇭 欧洲精选区": "🇨🇭 Europe Featured Region",
  "适用于瑞士区 Apple ID 余额充值，请确认账号地区设置为瑞士（Switzerland）。":
    "For Switzerland Apple IDs — confirm your Apple ID region is set to Switzerland.",
  "奥地利区官方正版直供 · 4 欧元小额起充": "Official Austria Codes · From 4 EUR",
  "仅限奥地利区 Apple ID 兑换使用（与德国区不互通）。":
    "Valid ONLY for Austria Apple IDs (not interchangeable with Germany).",
  "比利时区官方正版直供 · 2 欧元小额起充": "Official Belgium Codes · From 2 EUR",
  "支持 2 - 240 EUR 丰富档位，仅限比利时区 Apple ID 兑换。":
    "Supports 2–240 EUR values — valid ONLY for Belgium Apple IDs.",
  "爱尔兰英语欧元区 · 官方直供即时发码": "Ireland English Eurozone · Instant Official Codes",
  "🇮🇪 欧洲英语区": "🇮🇪 EU English Region",
  "仅限爱尔兰区 Apple ID 兑换使用，适合在爱留学生与爱尔兰区账号消费。":
    "Valid ONLY for Ireland Apple IDs — ideal for Ireland residents and students.",
  "葡萄牙区官方直供卡密 · 5 - 250 欧元可选": "Official Portugal Codes · 5–250 EUR",
  "仅限葡萄牙区 Apple ID 兑换，请勿用于其他欧元区国家账号。":
    "Valid ONLY for Portugal Apple IDs — not valid on other Eurozone accounts.",
  "北欧丹麦区官方直供 · 20 丹麦克朗起充": "Official Denmark Codes · From 20 DKK",
  "仅限丹麦区 Apple ID 兑换使用。": "Valid ONLY for Denmark Apple IDs.",
  "北欧挪威区官方直供 · 20 挪威克朗起充": "Official Norway Codes · From 20 NOK",
  "仅限挪威区 Apple ID 兑换使用。": "Valid ONLY for Norway Apple IDs.",
  "北欧瑞典区官方直供 · 50 瑞典克朗起充": "Official Sweden Codes · From 50 SEK",
  "仅限瑞典区 Apple ID 兑换使用。": "Valid ONLY for Sweden Apple IDs.",
  "北欧芬兰区官方直供 · 10 - 250 欧元可选": "Official Finland Codes · 10–250 EUR",
  "仅限芬兰区 Apple ID 兑换使用。": "Valid ONLY for Finland Apple IDs.",
  "国区 App Store 官方直供充值卡 · 20 - 1000 元可选": "Mainland China App Store Codes · 20–1,000 CNY",
  "仅限中国大陆区 Apple ID 兑换使用。": "Valid ONLY for Mainland China Apple IDs.",
  "请以右侧规格列表所选面额为准": "See exact denomination selected on the right panel",
  "官方正版直供": "Official Direct",
  "零黑卡风险": "Zero Chargeback Risk",
  "官方正版授权一手数字卡密库存直发，拒绝来路不明的低价黑卡，保障您的 Apple ID 长期资产安全。":
    "Sourced directly from licensed digital distributors — zero grey-market codes to keep your Apple ID safe.",
  "7×24h 自动秒发": "24/7 Instant Delivery",
  "支付即取码": "Instant Code",
  "付款成功后系统实时自动分配并派发 16 位官方兑换码（PIN），在「我的订单」页面即可一键复制。":
    "Automatically sources and delivers your official 16-digit Apple PIN right after payment in My Orders.",
  "免绑海外信用卡": "No Foreign Card Needed",
  "无拒付烦恼": "Zero Declines",
  "多档面额灵活选": "Flexible Denominations",
  "小额试用与大额年度订阅档位齐全，账户余额自动按优先顺序抵扣 App Store 消费与自动续费。":
    "From small trials to annual budgets — redeemed balance automatically pays App Store apps and renewals first.",
  "余额永不过期": "Balance Never Expires",
  "礼品卡兑换进入 Apple 账户余额后长期有效不过期，随时用于后续软件购置、游戏氪金或会员扣费。":
    "Once redeemed to your Apple Account balance, funds never expire and can be spent anytime.",
  "直连日本 App Store 完整应用库、日服限定手游与海量高音质日区独占内容。":
    "Full access to Japan's App Store catalog, JP-exclusive games, and Apple Music Japan.",
  "AI 会员 iOS 内购订阅": "AI Subscriptions via iOS IAP",
  "告别外卡风控": "No Card Blocks",
  "iOS 端余额直扣续费，比网页绑外卡更稳": "Smooth App Store balance renewals without web card declines",
  "无需海外双币卡，余额秒开高级 AI": "Subscribe to pro AI plans without a foreign credit card",
  "支持 Apple 订阅的海外 AI 工具全通用": "Works with all AI apps supporting Apple IAP",
  "正版效率与代理工具": "Pro Apps & Utilities",
  "一次买断永久用": "Buy Once, Own Forever",
  "口碑必备网络代理客户端正版购入": "Buy official network utility apps directly",
  "进阶规则工具与高阶插件余额付款": "Pay for pro utilities and extensions via balance",
  "学习笔记、绘画与影音神软官方正版": "Official note-taking, drawing, and media pro apps",
  "影音流媒体 & 云空间": "Streaming & iCloud+",
  "稳定自动续费": "Auto-Renewal Ready",
  "扩容照片与设备云备份，余额自动扣款": "Upgrade photo & backup storage billed cleanly from balance",
  "无损空间音频与苹果全家桶会员": "Lossless Spatial Audio & Apple One bundles",
  "支持通过 Apple 内购扣费的流媒体服务": "Works for streaming plans billed through Apple",
  "海外游戏充值与氪金": "Global Mobile Gaming",
  "支持应用内购": "In-App Purchases",
  "热门外服手游内购": "Top Global Mobile Games",
  "直接通过 App Store 余额购买月卡/礼包": "Buy passes & bundles straight from App Store credit",
  "App Store 付费买断大作": "Premium Paid Games",
  "如 Minecraft、泰拉瑞亚、帕斯卡契约等": "Minecraft, Terraria, Pascal's Wager & more",
  "Apple Arcade 游戏订阅": "Apple Arcade",
  "畅玩数百款无广告精品独占游戏": "Hundreds of ad-free curated games",
  "下单并复制官方卡密": "Order & Copy 16-Digit PIN",
  "在右侧选择所需面额并完成支付，系统自动发码后在「我的订单」内点击一键复制 16 位兑换码。":
    "Select your denomination on the right, pay, and copy your 16-digit PIN from My Orders.",
  "打开「兑换礼品卡或代码」": "Open Redeem Gift Card or Code",
  "在 App Store 个人主页点击「兑换礼品卡或代码（Redeem Gift Card or Code）」，选择「手动输入代码」。":
    "In App Store → Profile → tap \"Redeem Gift Card or Code\" → \"Enter Code Manually\".",
  "粘贴确认 · 余额秒到账": "Paste & Redeem Instantly",
  "复制订单内的 16 位卡密": "Copy Your 16-Digit Code",
  "支付完成后在站内「支付成功页」或「我的订单」复制系统自动发放的官方兑换码（通常以 X 开头）。":
    "Copy the auto-delivered 16-digit Apple code (usually starting with X) from Receipt or My Orders.",
  "点击「兑换礼品卡」": "Click Redeem Gift Card",
  "点击 Mac App Store 左下角个人姓名进入账户页，点击右上角「兑换礼品卡（Redeem Gift Card）」。":
    "Open Mac App Store → click your name at bottom-left → click \"Redeem Gift Card\" at top-right.",
  "完成兑换并同步全设备": "Instant Balance Across Devices",
  "粘贴代码并点击确认，余额实时入账并同步至同 Apple ID 下的 iPhone、iPad 与 Mac 全设备。":
    "Paste and confirm — credit appears instantly across iPhone, iPad, and Mac under the same Apple ID.",
  "支付完成后系统 7×24h 自动实时发码，站内「我的订单」随时可查可复制":
    "24/7 automated official delivery right after payment — view & copy anytime in My Orders",
  "App Store 付费应用、应用内购买、游戏充值、iCloud+、Apple Music、Apple TV+、Apple Books 等":
    "App Store apps, IAP, mobile games, iCloud+, Apple Music, Apple TV+, Apple Books & more",
  "一次性官方数字兑换码（PIN），兑换入账后余额永久有效；未兑换前请妥善保管切勿泄露":
    "Single-use official PIN — balance never expires once redeemed; keep code private before redeeming",
  "因卡密属一次性数字商品，一经发出不支持无理由退换；如遇无效码请保留完整报错截图联系客服核查":
    "Digital PINs are non-refundable once delivered; if invalid, send a full error screenshot to Live Support",
  "付款之后多久能收到卡密？去哪里查看？": "How fast is delivery and where do I view my code?",
  "支付成功后系统会自动提取官方正版库存直发，通常几秒至几十秒内即可自动发放卡密。支付成功页会直接展示卡密，您也可以随时点击站内「我的订单」查看历史卡密并一键复制。":
    "Delivery triggers automatically upon payment and arrives within seconds on both the receipt screen and My Orders.",
  "充进去的余额可以用来订阅 ChatGPT Plus / Claude / iCloud+ 吗？":
    "Can I use redeemed balance for ChatGPT Plus, Claude, or iCloud+?",
  "可以。只要对应 App 支持通过 Apple 应用内购（In-App Purchase）订阅，账户余额充足时系统会自动优先扣除 Apple 账户余额，无需绑定海外信用卡。建议账户预留略高于首月订阅价的余额以防扣税差异。":
    "Yes! Any App Store IAP subscription automatically deducts from your Apple Account balance first — keep a small buffer for taxes.",
  "兑换或消费时提示「无法完成您的购买 / 请联系 Apple 支持」怎么办？":
    "What if Apple says \"Your Purchase Could Not Be Completed\"?",
  "这通常是新注册 Apple ID 的苹果风控提示（并非卡密无效）。常见原因包括：新号刚注册立刻大额充值、账号未完善账单地址/付款方式信息、或频繁切换节点 IP。建议先用稳定同区网络养号并补全账单地址，或联系苹果官方在线客服刷新风控状态。":
    "This is usually an Apple new-account security check rather than a bad code. Complete your billing address, use a steady matching IP, or follow our 6-step Apple Support Live Chat unlock guide.",
  "可以！本站「数字 / 社媒账号 → Apple ID」专区常备多个国家和地区的全新/老号独享 Apple ID（带密保可改密），买完账号再搭配同区礼品卡即可一站式上手。":
    "Yes! Browse Digital IDs → Apple ID for ready fresh & aged Apple IDs matching your target region.",
  "发出的兑换码无法兑换怎么申请售后？": "How do I get support if a code fails to redeem?",
  "请第一时间保留：① App Store 兑换时的完整报错截图（需能看到账号地区与报错提示）；② 订单号与收到卡密的时间。点击下方「联系客服咨询」提交给我们，我们将在核验官方发货流水后第一时间为您处理。":
    "Capture a full screenshot showing the error and your Apple ID region, then message Live Support with your Order No. for immediate official verification.",
  "官方直供 · 自动秒发": "Official Direct · Instant Code",
  "官方币种": "Card Currency",
  "7×24h 自动发码": "24/7 Instant PIN",
  "入账永久有效": "Never Expires",
  "Apple 16 位官方卡密交付标准与格式预览": "Official 16-Digit Apple PIN Delivery Preview",
  "支付完成后，系统自动提取官方库存并派发以字母 X 开头的 16 位 Apple 官方数字兑换码（可在「我的订单」一键复制）：":
    "After checkout, our system sources an official 16-digit Apple code starting with X (1-click copy in My Orders):",
  "① 16 位官方 PIN 码": "① 16-Digit Official PIN",
  "③ 入账 Apple 账户余额": "③ Credits Apple Balance",
  "④ 余额永久有效不过期": "④ Balance Never Expires",
  "正规持牌白卡杜绝黑卡封号": "Licensed genuine codes — zero chargeback bans",
  "无需外币卡直扣 AI / iCloud+ 订阅": "Pay AI & iCloud+ subscriptions without a foreign card",
  "7×24h 支付完成后秒级自动发货": "24/7 automated delivery in seconds after payment",
  "三大正版安全与售后保障承诺": "3 Authenticity & Support Guarantees",
  "100% 官方一手白卡": "100% Genuine Licensed Codes",
  "严选持牌正规海外数字卡密通道直供，坚决拒绝盗刷黑卡，保护您长期沉淀的 Apple ID 资产与订阅安全。":
    "Directly sourced from authorized distributors — zero stolen or grey-market cards.",
  "7×24h 无人值守秒发": "24/7 Automated Instant Delivery",
  "支付宝 / 微信 / USDT / 站内余额付款后即刻触发自动发码，数十秒内即可在站内查看并复制 16 位官方兑换码。":
    "Instant fulfillment after paying with Alipay, WeChat Pay, USDT, or Wallet Balance.",
  "无效码流水核查兜底": "Official Audit Protection",
  "同区账号首次兑换若遇官方提示代码无效，请保留完整报错画面与账号地区截图联系客服，核实官方发货凭证后即刻处理。":
    "If an official code fails on a matching-region account, send screenshots to support for prompt official verification.",
  "充值后可以买什么？四大高频使用场景": "What Can You Buy? 4 Popular Uses",
  "下单前必读：跨区防踩坑与风控注意事项": "Read Before Ordering: Region-Lock & Safety Tips",
  "1. 严格区分国家地区（不支持跨区兑换）：": "1. Strictly Region-Locked (No Cross-Region Redemption):",
  "本商品为": "This card is strictly for ",
  "2. 新号请勿一次性大额充值：": "2. Avoid Large Top-Ups on Brand-New Apple IDs:",
  "若您使用的是刚注册不久的新 Apple ID，建议先补全账单地址、下载 1~2 款免费应用正常使用后再小额充值试水，切勿频繁更换地区或使用不稳定节点反复操作，以免触发苹果账户安全风控。":
    "On brand-new Apple IDs, complete your billing address and download 1–2 free apps before redeeming smaller amounts first.",
  "3. 一次性数字卡密 · 切勿外泄：": "3. Single-Use PIN — Never Share:",
  "官方兑换码一经系统发出无法收回或二次销售，收到后请尽快充入您本人账号并妥善保管，切勿将卡密截图发送给任何第三方陌生人。":
    "Redeem promptly into your own Apple ID and never share PIN screenshots with third parties.",
  "去选购同区 Apple ID": "Browse Matching Apple IDs",
  "30 秒极速兑换指南（四步完成入账）": "30-Second Redemption Guide (4 Steps)",
  "收到 16 位官方兑换码后，按下方步骤在您的 Apple 设备上即可自助完成兑换。":
    "Follow these 4 steps on your Apple device once your 16-digit code arrives.",
  "Mac 电脑": "Mac",
  "商品规格与服务保障": "Specs & Warranty",
  "买家常见问答（FAQ）": "Buyer FAQ",
  "配套使用与防风控教程": "Related Guides & Troubleshooting",
  "查看全部 Apple 教程": "All Apple Guides",
  "遇到「你的购买无法完成 / Your Purchase Could Not Be Completed」时 6 步联系苹果客服解除风控。":
    "6-step Apple Live Chat guide to resolve \"Your Purchase Could Not Be Completed\".",
  "Apple ID 使用与改密指南": "Apple ID Login & Password Guide",
  "外区 Apple ID 正确登录方式、地区匹配说明与安全改密注意事项。":
    "Proper App Store sign-in, region matching, and safe password changes.",
  "App Store 登录验证失败解决": "Fix App Store Verification Failed",
  "登录外区 ID 时出现验证失败、未知错误或双重认证提示的处理方法。":
    "Fixes for Verification Failed, Unknown Error, and 2FA prompts.",
  "不确定该买哪个国家或面额？或需要批量采购？": "Unsure about region/denomination or need bulk orders?",
  "本站已覆盖全球 27 个海外区苹果礼品卡及 Google Play / Steam / Netflix 充值卡，遇到任何疑问随时联系在线客服。":
    "We cover 27+ Apple Gift Card regions plus Google Play, Steam, and Netflix — message Live Support anytime.",

  // === HahaSimProductDetails.tsx ===
  "永久 0 月租 · 终身养号保号神卡": "HK$0 Monthly Fee · Long-Term Keep-Alive SIM",
  "Haha SIM · 香港宽频 0 月租实体电话卡": "Haha SIM · HKBN Zero-Monthly Physical SIM",
  "香港顶级电信运营商（HKBN / 3HK）正规官方出品。不插卡不扣费，在中国大陆免费接收短信与验证码。 每年仅需充值 10 港币即可无限顺延 365 天有效期，所充余额全部归您自由购买流量！":
    "Official Hong Kong SIM (HKBN / 3HK). Zero monthly fee and free incoming SMS while roaming. Top up just HK$10/year to extend validity by 365 days — 100% of your credit remains yours for data packs!",
  "固定月租": "Monthly Fee",
  "无任何隐形低消": "No hidden minimums",
  "大陆接收短信": "Incoming SMS",
  "接码完全免费": "100% free SMS",
  "保号延期成本": "Annual Keep-Alive",
  "HK$ 10 / 年": "HK$10 / yr",
  "充值金全额自用": "Credit stays in balance",
  "官方 APP 管理": "Official App",
  "支持 支付宝": "Alipay Supported",
  "在线充值极速到账": "Instant online top-up",
  "专属三大卡券特权": "3 Exclusive SIM Benefits",
  "实体卡出厂即附带官方三大核心权益。": "Official factory benefits included out of the box.",
  "特权券 · 01": "Benefit · 01",
  "永久免月租": "$0 Monthly",
  "永久 0 月租保号": "Zero Monthly Fee Forever",
  "无需每月扣减任何月租套餐，卡片闲置不扣款。每年充值 10 港币即顺延 1 年有效期，成本几乎为零。":
    "Zero idle deductions. Top up HK$10 once a year to extend validity by another 365 days.",
  "特权券 · 02": "Benefit · 02",
  "免换卡漫游": "Seamless Roaming",
  "中港澳 5G 高速流量": "CN / HK / MO 5G Data",
  "前往香港、澳门或国内差旅，在官方 Haha Travel App 随时秒开流量日包，原生香港 IP 极速畅游。":
    "Activate daily 5G travel passes anytime in the Haha Travel app with native Hong Kong IP.",
  "特权券 · 03": "Benefit · 03",
  "全能解封": "High Trust +852",
  "Telegram / 银行开户秒过": "Telegram & HK Banking Ready",
  "+852 原生号码，一键解除 TG 无法主动私聊 +86 的封禁，完美支持香港各大虚拟银行与海外社交绑定。":
    "Native +852 number removes Telegram DM blocks and binds smoothly with HK digital banks & global apps.",
  "官方精编新手实操指南": "Official Illustrated Guide",
  "Haha SIM 新手开卡与保号完整教程": "Complete Haha SIM Activation & Keep-Alive Guide",
  "从实名认证（支持护照/港澳通行证）、充值延期、漫游设置到 App 查话费，全图文保姆级指引，新手小白也能 3 分钟轻松搞定！":
    "Covers online KYC (Passport / Permit), top-up extension, roaming setup, and app management step by step.",
  "直达官方使用教程": "Open Haha SIM Guide",
  "ANNUAL_COST_COMPARISON // 首年持有成本对账表": "ANNUAL_COST_COMPARISON",
  "持有成本对比：比传统卡每年立省数百元": "Annual Cost Comparison: Save Hundreds Per Year",
  "费用科目": "Cost Item",
  "Haha SIM (本卡)": "Haha SIM (This Card)",
  "传统香港月租卡": "Postpaid HK SIM",
  "第三方虚拟接码平台": "Disposable SMS Pools",
  "每月固定月租": "Monthly Fee",
  "HK$ 0.00 / 月": "HK$0.00 / mo",
  "HK$ 38 ~ 98 / 月": "HK$38–98 / mo",
  "按次计费（单次 10~30 元）": "Per-OTP fees (¥10–30 each)",
  "大陆接收验证码": "Incoming OTP SMS",
  "完全免费 (0 元)": "Free (¥0)",
  "扣除月租套餐": "Requires active plan",
  "不可终身反复接收": "Temporary, non-reusable",
  "首年持有成本": "1st-Year Cost",
  "约 HK$ 10 (余额归自己)": "~HK$10 (usable credit)",
  "约 HK$ 456+ 元": "HK$456+ / yr",
  "累积高昂，且不可保号": "High cost, no keep-alive",
  "Haha Travel (支持支付宝)": "Haha Travel (Alipay OK)",
  "需香港本地银行卡": "Requires local HK bank",
  "无官方 App，随时跑路": "No app, shutdown risk",
  "LOGISTICS_SHIPPING // 实体三合一卡安全寄递": "LOGISTICS_SHIPPING // Fast Physical Dispatch",
  "全新未拆封实体卡 · 顺丰特快顺畅直达": "Factory-Sealed Physical SIM · Express Delivery",
  "本商品为全新官方密封实体三合一免剪卡（含 Standard / Micro / Nano 尺寸）。 下单时请在右侧准确填写收货地址，我们将在 24 小时内发出并回传顺丰单号。":
    "Brand-new sealed 3-in-1 SIM (Standard / Micro / Nano). Ships within 24h with tracking uploaded to your order.",
  "咨询 Haha SIM 客服": "Ask Haha SIM Support",

  // === OneNzProductDetails.tsx ===
  "AI 顶流": "Top AI",
  "AI 绘画模型": "AI Art",
  "Telegram (电报)": "Telegram",
  "解+86私聊限制": "Unrestricted DMs",
  "海外客户商务": "Global Business",
  "新西兰/出海达人": "NZ / Global Creators",
  "多币种账户": "Multi-Currency",
  "海外商户资金": "Merchant Payouts",
  "免绑外卡接收": "No Foreign Card",
  "Steam (外区) / Netflix": "Steam Global / Netflix",
  "数字娱乐": "Digital Media",
  "收到实体卡（妥善安全包装）": "Receive Physical SIM",
  "拆封后取出适配手机的 Nano SIM 芯片（大卡/Micro/Nano 三合一免剪通用）。":
    "Pop out the Nano SIM size from the 3-in-1 card frame.",
  "【极度重要】插卡前关闭数据漫游": "[Critical] Turn OFF Data Roaming First",
  "在手机蜂窝网络设置中务必保持【关闭数据漫游】，防止后台 App 偷跑昂贵国际流量。":
    "Keep Data Roaming disabled in Cellular Settings so background apps never trigger roaming charges.",
  "插入手机 · 自动搜网接入 5G": "Insert SIM · Auto-Connects to 5G",
  "插入手机卡槽 1，开机等待 1~2 分钟即可自动接入中国移动或中国联通漫游网络。":
    "Insert into SIM slot 1 and wait 1–2 minutes for automatic partner network roaming.",
  "一键免费查询本机号码": "Check Your +64 Number Free",
  "新建短信发送内容「mytype」至号码「521」，系统将在数秒内免费短信回复您的本机 +64 手机号。":
    "Text \"mytype\" to 521 (free) to receive an instant SMS with your +64 mobile number.",
  "新西兰顶级运营商 One NZ（原 Vodafone NZ）": "New Zealand Premier Carrier One NZ (formerly Vodafone NZ)",
  "已激活 · 到手免充值": "Pre-Activated · Ready Out of the Box",
  "新西兰 One NZ 原生实体卡 · 自带 2~4 年超长有效期": "New Zealand One NZ Native SIM · 2–4 Year Validity Included",
  "彻底告别繁琐激活与外币信用卡门槛！官方已由专业团队合规代激活完毕，卡内自带 2~4 年超长免续期有效期。0 月租、国内漫游中国移动/联通网络，免费接收全球平台短信验证码。":
    "Pre-activated by our team with 2–4 years of built-in validity. $0 monthly fee and free incoming global SMS while roaming.",
  "到期前可联系客服轻松续期 · 余额留存有效": "Easy renewal via support before expiry · Balance preserved",
  "免保号周期": "Prepaid Validity",
  "2 ~ 4 年": "2–4 Years",
  "官方预存超长有效期，数年内无需频繁充值保号，到期可无缝续期。":
    "Long built-in validity so you don't need frequent top-ups; seamlessly renewable before expiry.",
  "持有成本": "Holding Cost",
  "不打电话不发短信即完全 0 月租，国内接收全球各类平台短信 100% 免费。":
    "$0 monthly fee when idle with 100% free incoming global SMS.",
  "号段属性": "Number Range",
  "+64 真实号段": "Native +64 Mobile",
  "原生大洋洲移动网络号码段（非虚拟号），风控通过率极高。": "Genuine Oceania physical mobile range (Non-VoIP) with high trust.",
  "全球顶流应用与服务兼容矩阵": "Global App & Service Compatibility",
  "实体物理 SIM 卡原生大洋洲信誉背书，秒过海内外主流平台验证": "Real Oceania carrier trust for smooth global OTP checks",
  "从收到卡到使用：简明四步向导": "4 Simple Steps After Delivery",
  "新手插卡必看：两大防扣费避坑指南（插卡前务必阅读！）": "2 Essential Anti-Charge Tips Before Inserting",
  "国际数据漫游流量费较为昂贵。平时在国内接收验证码完全不需要开漫游数据！在手机蜂窝网络设置中务必保持【关闭数据漫游】，防止手机后台 App 偷跑流量产生扣费。":
    "International roaming data is expensive and never needed for incoming SMS — always keep Data Roaming OFF.",
  "务必点击【取消】": "always tap CANCEL",
  "！点击取消完全不影响正常接收验证码；误点“好”会触发手机自动发送一条国际短信产生扣费。":
    " — cancelling never affects OTPs, while tapping OK sends a billable international SMS.",
  "配套保姆级教程": "Illustrated Setup Guide",
  "免充值 · 零月租 · 防扣费": "Pre-Activated · $0/mo · Anti-Charge",
  "新西兰 One NZ 官方图文与账户绑定教程": "Official One NZ Illustrated & App Binding Guide",
  "已备齐详细日常使用技巧、My One NZ App 账户绑定、免费查本机号码（发 521）及防扣费完整指南。":
    "Full guide covering My One NZ app binding, texting 521 for your number, and roaming protection.",
  "进入 One NZ 完整使用教程": "Open One NZ Guide",
  "需要了解更多 One NZ 续期保号或跨境平台验证技巧？": "Need One NZ renewal or verification advice?",
  "本站为您提供全流程卡片使用指引与售后支持，保障您的境外卡片长期安全稳定持有。":
    "We provide full setup documentation and after-sales support for long-term peace of mind.",

  // === VodafoneSimProductDetails.tsx ===
  "国际多币种账户": "Multi-Currency Account",
  "完美支持": "Verified",
  "大额跨国资金流转与绑定接收动态 SMS 验证码": "Cross-border transfers & dynamic SMS 2FA",
  "N26 德国数字银行": "N26 Digital Bank",
  "欧洲纯正 IBAN": "Native EU IBAN",
  "最高权重": "Highest Trust",
  "官方认可物理实体号码，秒过风控与护照开户核验": "Carrier physical SIM trusted for KYC & onboarding",
  "Revolut 国际钱包": "Revolut Global",
  "英国/欧盟金融": "UK / EU FinTech",
  "开通多国本地虚拟卡与加密资产账户必备": "Multi-currency cards & global wallet 2FA",
  "Santander 桑坦德银行": "Santander Bank",
  "西班牙本土大行": "Major Spanish Bank",
  "原生适配": "Native Fit",
  "西班牙及拉美顶级银行线下/网银开户首选": "Top retail & online bank across Spain and LatAm",
  "BBVA 西班牙对外银行": "BBVA Spain",
  "本土主流银行": "Leading Retail Bank",
  "官方认可": "Bank Approved",
  "实体运营商号码极速绑定，支持指纹与动态短信": "Fast carrier binding with dynamic SMS 2FA",
  "Stripe 欧洲商户账户": "Stripe EU Merchant",
  "跨境出海收款": "EU Merchant Payouts",
  "实卡信誉": "Physical SIM Trust",
  "跨境独立站与海外公司资金结算最高安全级别": "Top-tier security for European merchant accounts",
  "欧洲老牌通信巨头 · 沃达丰原厂": "European Telecom Giant · Official Vodafone SIM",
  "全球知名跨国电信品牌直属网络，实体 SIM 物理卡，具备极高国际反欺诈与金融风控信誉度。":
    "Direct network from Vodafone with top anti-fraud and banking trust ratings worldwide.",
  "顶级信誉": "Top Trust",
  "欧洲离岸金融与银行开户神器": "Built for EU Digital Banks & FinTech",
  "针对 N26、Wise、Revolut 等高风控欧洲金融机构专门优化，彻底告别虚拟 VoIP 被拒烦恼。":
    "Optimized for N26, Wise, and Revolut — eliminates VoIP rejections.",
  "离岸金融": "EU FinTech",
  "国内待机免费接收短信": "Free Incoming Roaming SMS",
  "在大陆漫游自动注册移动/联通基站，长期稳定接收各类外币账户动账提醒与两步验证码。":
    "Roams automatically on partner networks for reliable banking alerts & 2FA SMS.",
  "免费收码": "Free SMS",
  "支持长期保号持有": "Long-Term Number Retention",
  "只需每 5~6 个月发生一次轻微扣费或充值，即可长年保住该西班牙 +34 珍贵欧洲实体号码。":
    "One small top-up or billable action every 5–6 months keeps your +34 Spain number indefinitely.",
  "长期保号": "Keep-Alive",
  "为什么欧洲银行开户强烈推荐 Vodafone 沃达丰？": "Why is Vodafone recommended for EU banking?",
  "欧洲金融风控极其严苛，欧洲银行业协会广泛采用运营商数据库排查虚拟号段（如 Google Voice 或无实名网络卡）。Vodafone 沃达丰作为欧洲最主流的三大跨国运营商之一，其号段在所有欧洲银行和风控数据库中均被标记为最高权重的实体移动卡（Mobile Physical SIM），通过率遥遥领先。":
    "European banks strictly filter VoIP ranges. Vodafone is a Tier-1 European carrier recognized across banking databases as a real physical mobile SIM.",
  "实名认证流程需要哪些资料？": "What is required for Spanish KYC registration?",
  "西班牙实名法规要求提供有效护照首页照片。我们收到订单后将协助您提交至西班牙官方渠道快速实名备案，安全合规，实名完成后直邮发货到您手中。":
    "Spanish law requires a valid passport photo page. We assist with compliant carrier registration right after your order before shipping.",
  "在国内待机如何避免产生意外扣费？": "How do I avoid unexpected roaming charges?",
  "卡片插入手机后，请在设置中关闭「蜂窝移动数据」或「数据漫游」，仅保留待机信号。这样卡片只用于接收免费短信，账户余额不会被意外消耗。":
    "Disable Mobile Data / Data Roaming in phone settings so the SIM stays on standby for free incoming SMS only.",
  "Vodafone 沃达丰 · 跨国电信巨头": "Vodafone · Tier-1 European Carrier",
  "欧洲金融与数字银行开户王牌": "Top Choice for European Digital Banking",
  "西班牙 Vodafone 手机卡 · 欧洲顶级金融信誉": "Spain Vodafone Physical SIM · Top European Trust",
  "专为离岸金融、海外资产配置与欧洲数字银行打造。高权重物理实体号段，秒过 Wise / N26 / Revolut 严苛风控核验。":
    "Engineered for EU digital banks and global finance — genuine +34 physical SIM passing Wise, N26, and Revolut checks.",
  "欧洲顶级银行 100% 认可": "Trusted by Major EU Banks",
  "官方合规实名安全无忧": "Compliant Official KYC Assisted",
  "欧洲顶尖金融机构与国际银行过验表现": "Verified European Banking & FinTech Compatibility",
  "实体纯正号段，彻底杜绝虚拟号风控拒单与开户受阻": "Genuine physical mobile range — zero VoIP rejections",
  "顶级金融合规信誉": "Tier-1 Banking Trust",
  "Vodafone 沃达丰常见问题解答": "Vodafone SIM FAQ",
  "需要了解更多欧洲银行搭配开户技巧？": "Need help with European SIM KYC or bank setup?",
  "本站提供全流程实名认证指导与欧洲实体卡使用咨询，保障您的离岸账户安全。":
    "We provide full KYC assistance and usage guidance for your European SIM.",

  // === RakutenMobileProductDetails.tsx ===
  "Mercari (日本煤炉)": "Mercari Japan",
  "严格审查运营商 HLR 数据库，虚拟号/漫游号秒封": "Strict HLR carrier checks block VoIP/virtual numbers",
  "乐天正规日本移动网络原生号段，秒过短信验证与实名风控": "Native Rakuten JP mobile range passes SMS & KYC cleanly",
  "原生高信誉秒过": "High Trust",
  "LINE 日本本土版": "LINE Japan",
  "限制仅限日本本土手机号绑定，非本土号码无法启用全功能": "Requires native Japanese mobile number for full features",
  "本土 +81 原生实体卡直接注册，稳定不掉线": "Register directly with a native +81 physical SIM",
  "eplus / 演唱会抽票": "eplus / JP Concert Tickets",
  "必须日本手机短信双向验证或专用通话校验": "Requires Japanese SMS or voice verification",
  "正规日本三大运营商级别信誉，海淘抽票必备神器": "Major JP carrier trust essential for concert lotteries",
  "抽票必备": "Ticketing Essential",
  "日区 Apple ID / 日服手游": "Japan Apple ID & JP Games",
  "转区及二步验证频繁风控，海外虚拟号容易受限": "Region switches & 2FA frequently reject virtual numbers",
  "绑定日本原生手机号，彻底解除日区 App 锁区限制": "Bind a native +81 mobile number for smooth JP access",
  "畅行无阻": "Smooth Access",
  "APN (接入点名称)": "APN Name",
  "用户名 / 密码": "Username / Password",
  "留空（无需填写）": "Leave blank",
  "APN 类型": "APN Type",
  "APN 协议": "APN Protocol",
  "+81 日本本土正规运营商纯净号段": "Clean Native +81 Japanese Carrier Range",
  "无需大陆实名 · 保护隐私": "No Mainland ID Needed · Privacy Friendly",
  "日本乐天移动 Rakuten Mobile 原生实体 SIM 卡": "Japan Rakuten Mobile Native Physical SIM",
  "告别虚拟号被秒封的困扰！采用日本大型电信运营商乐天移动（Rakuten）原生实体芯片，专为日本二手煤炉 (Mercari)、LINE、演唱会抽票、Yahoo 日拍及日区 Apple ID 打造，国内自动漫游中国移动/联通网络，免费畅收短信验证码。":
    "Genuine Rakuten Mobile Japan physical SIM (+81) built for Mercari JP, LINE Japan, eplus concert ticketing, Yahoo Auctions, and JP Apple IDs with free incoming roaming SMS.",
  "三合一免剪卡槽 · 全网通手机通用": "3-in-1 SIM · Unlocked Devices",
  "官方保姆级指导": "Official Walkthrough",
  "时长 3:06": "Duration 3:06",
  "乐天卡安装与网络配置实操视频": "Rakuten SIM Setup & APN Video Guide",
  "包含插卡细节、APN 设置与搜网避坑要点，一分钟快速上手。": "Covers insertion, APN settings, and network selection in minutes.",
  "进入教程观看实操视频": "Watch Setup Tutorial",
  "为什么日区高风控平台必须使用日本原生实体卡？": "Why Do Strict JP Platforms Require a Native Physical SIM?",
  "日本严苛网络审查机制对比：虚拟接码平台 vs 乐天原生实体 SIM 卡": "Virtual SMS Pools vs. Rakuten Native Physical SIM",
  "实测高风控高通过率": "High Pass Rate",
  "APN 参数速查 & 网络配置指引": "APN Parameters & Network Setup",
  "[ 备用手动 APN 参数（如未自动识别时配置） ]": "[ Manual APN Fallback (if not auto-configured) ]",
  "插卡必看两大安全法则：": "2 Essential Rules Before Inserting:",
  "1. 插卡前关闭数据漫游：": "1. Disable Data Roaming First:",
  "国内接收验证码完全免费且不需要开漫游流量，请在手机蜂窝设置中保持【关闭数据漫游】，杜绝后台偷跑扣费。":
    "Incoming SMS is free without roaming data — keep Data Roaming OFF to prevent background charges.",
  "2. iPhone 提示激活 iMessage 点击【取消】：": "2. Tap CANCEL on iMessage Activation Popups:",
  "如遇弹窗询问是否发送激活短信，果断点击取消即可正常使用，误点“好”会触发扣费。":
    "Tap Cancel if iOS asks to send an activation SMS; tapping OK triggers a paid international text.",
  "需要了解更多日本乐天移动使用细节或日淘风控技巧？": "Need help with Rakuten Mobile setup or JP platforms?",

  // === EuropeanSimProductDetails.tsx ===
  "全部 30+ 联盟国": "All 30+ Countries",
  "西欧枢纽 (英法荷比爱)": "Western EU (UK/FR/NL/BE/IE)",
  "中欧核心 (德瑞奥捷匈)": "Central EU (DE/CH/AT/CZ/HU)",
  "南欧阳光 (意西葡希)": "Southern EU (IT/ES/PT/GR)",
  "北欧极光 (瑞挪丹芬冰)": "Nordics (SE/NO/DK/FI/IS)",
  "EUROPEAN PASS // 欧洲联盟 30+ 国通用通票": "EUROPEAN PASS // 30+ Countries All-In-One",
  "欧洲通用 SIM · 申根 30+ 联盟国免漫游全景通票": "Europe Multi-Country SIM · 30+ Schengen & EU Destinations",
  "覆盖英国、法国、德国、瑞士、意大利、西班牙等欧洲全境主流申根与非申根国家。 跨境无感自动切网，无需在各国机场反复购买当地卡。出海商旅、自由行与留学生欧洲一卡全通！":
    "Covers UK, France, Germany, Switzerland, Italy, Spain, and 30+ European destinations with seamless automatic cross-border switching.",
  "欧洲 30+ 国": "30+ EU Countries",
  "申根区无缝漫游": "Seamless Schengen Roaming",
  "支持 手机热点": "Hotspot Supported",
  "多设备全速共享": "Full-speed tethering",
  "落地插卡即用": "Plug & Play on Arrival",
  "开机自动注册当地网": "Auto-connects locally",
  "含欧洲本地通话": "EU Local Calls Included",
  "订餐/约车/酒店畅联": "Easy booking & transit calls",
  "ALL_EUROPE_HUB // 30+ 联盟国全景互联国家墙": "ALL_EUROPE_HUB // 30+ Covered Countries",
  "跨越国境无需换卡 · 自动注册当地最大运营商": "Cross Borders Without Swapping SIMs · Top Local Networks",
  "点击区域可快速筛选，下辖国家落地自动接入当地顶级通信骨干网络。": "Filter by region below to preview local partner networks.",
  "网络:": "Networks:",
  "ACTIVATION_GUIDE // 出入境双模使用指引": "ACTIVATION_GUIDE // Travel Setup Steps",
  "两步轻松上手：出境前妥善收卡，落地开机即通": "2 Easy Steps: Pack Before Flying, Insert Upon Landing",
  "出境前（国内准备）": "Before Departure",
  "收到我们顺丰寄出的实体卡后，请妥善放置在随身护照夹或行李中。": "Keep your delivered SIM card safe in your passport wallet or carry-on.",
  "在国内不要插卡开机，避免提前消耗套餐天数。": "Do NOT insert before your trip so plan validity doesn't start early.",
  "飞机落地欧洲（开机激活）": "Upon Landing in Europe",
  "航班降落后关机换入本 SIM 卡，开机并开启【数据漫游】开关。": "Insert the SIM after landing, power on, and enable Data Roaming.",
  "等待 1~2 分钟，手机将自动注册至当地最优 5G 蜂窝网络，开始全速畅游！": "Wait 1–2 minutes to connect automatically to the best local 5G/4G network.",
  "LOGISTICS_FULFILLMENT // 全球商旅实体卡极速寄递": "LOGISTICS_FULFILLMENT // Fast Physical Dispatch",
  "现货顺丰直发 · 送欧洲取卡针与卡套": "Express Shipping · Includes SIM Pin & Holder",
  "本商品为官方正品未拆封实体 SIM 卡，出厂自带免剪三合一规格。 下单时请在右侧准确填写收件人与详细收货地址，我们会在 24 小时内发出顺丰快递。":
    "Sealed official 3-in-1 physical SIM shipped within 24h via express courier.",
  "咨询欧洲漫游客服": "Ask Europe Roaming Support",

  // === OrangeSimProductDetails.tsx ===
  "欧盟及欧洲主流 30+ 地区": "EU & 30+ European Destinations",
  "欧盟 27+ 国免漫游大流量": "EU 27+ Roam-Like-at-Home Data",
  "遵循欧盟「Roam Like at Home」无漫游法规，一张卡游遍欧洲大陆，跨国无需更换任何 SIM 卡。":
    "Follows EU Roam Like at Home rules — travel across Europe on one SIM with zero extra roaming surcharges.",
  "跨国畅行": "EU-Wide",
  "Orange 原厂 5G/4G 高速网络": "Official Orange 5G/4G Network",
  "欧洲最大电信巨头之一 Orange 直属物理号段，非二手转售 MVNO，信号穿透力强，网络极速稳定。":
    "Direct physical SIM from Orange (Tier-1 European carrier, not MVNO) with fast, stable coverage.",
  "原厂品质": "Tier-1 Carrier",
  "国内免月租漫游待机": "Free Roaming SMS Standby",
  "卡片在大陆支持注册中国移动或联通基站漫游待机，免费接收各类海内外验证短信，无隐藏扣费。":
    "Roams smoothly on partner networks for free incoming global SMS with zero hidden charges.",
  "接码神器": "Free SMS",
  "欧洲出海与自由行首选": "Ideal for Travel & Study in Europe",
  "支持热点共享，自驾导航、商务差旅、欧洲留学落地插卡即用，告别昂贵随身 Wi-Fi 租赁。":
    "Supports mobile hotspot for navigation, business travel, and study across Europe.",
  "自驾留学": "Travel & Study",
  "Orange 电话卡在西班牙以外的欧洲国家如何使用？": "How does Orange Spain work in other EU countries?",
  "卡片遵循欧盟漫游统一法规，在法国、德国、意大利、瑞士、奥地利等欧洲 30 多个国家自动漫游接入当地顶级运营商网络（如法国 Orange、德国 Telekom 等），直接消耗套餐内的漫游数据额度，无任何额外跨国漫游加收费。":
    "Automatically connects to top local networks across 30+ European countries (France, Germany, Italy, Switzerland, Austria, etc.) using your included EU roaming allowance.",
  "实名认证怎么办理？": "How does Spanish KYC registration work?",
  "西班牙法律要求电话卡必须实名登记。收到实体卡后，您只需提供护照首页信息，我们将协助您完成官方合规实名登记，审核通过后插卡即可直接使用。":
    "Spanish law requires passport registration. Share your passport info page after receipt and we assist with official registration.",
  "在国内可以长期保留号码吗？": "Can I keep this +34 number long term?",
  "可以。在西班牙及欧盟以外地区待机时，只要保持账户有活跃记录（每 5~6 个月充值或发生一次微量短信消费），即可一直稳定保留该西班牙 +34 欧洲原生号码。":
    "Yes — one small top-up or billable action every 5–6 months keeps your Spanish +34 number active indefinitely.",
  "欧洲电信巨头 · Orange 官方原厂": "European Telecom Giant · Official Orange SIM",
  "欧盟 27 国免费无漫游数据卡": "EU 27-Country Roam-Free Data SIM",
  "西班牙 Orange 原生手机卡 · 畅游欧洲大流量": "Spain Orange Native SIM · High-Speed EU Data",
  "欧洲自驾、商务出海与留学生黄金配置。欧盟多国通用高速 5G 流量包，国内免费接收短信，高权重 +34 原生实体号。":
    "High-speed 5G EU roaming data plus a genuine +34 physical number with free incoming SMS.",
  "欧盟跨国无缝漫游": "Seamless EU Roaming",
  "支持热点共享与导航": "Hotspot & Maps Ready",
  "一张卡畅行欧洲主流 30+ 目的地": "One SIM Across 30+ European Destinations",
  "遵循欧盟漫游条例，跨国自驾无需换卡，流量自动切换无缝衔接": "Automatic cross-border network handoff under EU roaming rules",
  "Orange 常见问题解答": "Orange SIM FAQ",
  "需要 Orange 西班牙实名认证或出境配置指导？": "Need Orange KYC or EU travel setup help?",
  "本站提供全流程实名协助与资费答疑，保障您的欧洲之行网络通畅。":
    "We provide full KYC assistance and travel setup guidance.",

  // === MovistarSimProductDetails.tsx ===
  "Telefónica 西班牙电信": "Telefónica Spain",
  "百年国家级电信集团": "Flagship National Carrier",
  "西班牙本土覆盖率": "Spain Coverage",
  "99%+ 全境覆盖": "99%+ Nationwide",
  "基站数量居全国第一": "#1 Tower Density in Spain",
  "网络制式支持": "Network Support",
  "全频段物理 SIM 卡": "Full-Band Physical SIM",
  "国内漫游待机": "Roaming Standby",
  "免费接收 SMS": "Free Incoming SMS",
  "注册移动/联通基站": "Partner 4G/5G Roaming",
  "西班牙第一大运营商 · Telefónica 原厂直属": "Spain's #1 Carrier · Official Telefónica Movistar",
  "西班牙历史最悠久、网络规模最庞大的国家级电信巨头，实体物理 SIM 卡，享有最纯正的官方通信信誉。":
    "Spain's largest flagship national carrier — real physical SIM with unmatched reputation.",
  "国宝级通信": "Flagship Carrier",
  "西班牙全国第一的基站覆盖深度": "#1 Signal Coverage Across Spain",
  "无论是在马德里、巴塞罗那等核心都市，还是在海岛、偏远城镇与高速公路，Movistar 信号覆盖率均稳居行业榜首。":
    "Top coverage from Madrid & Barcelona to coastal islands, rural towns, and highways.",
  "信号之王": "#1 Coverage",
  "西语区与拉美跨国广泛认可": "Trusted Across Spain & LatAm",
  "Telefónica 在整个西语系国家及拉美地区（阿根廷、智利、秘鲁等）拥有庞大网络生态，西语出海业务必备。":
    "Telefónica's vast footprint across Spain and Latin America makes it ideal for Spanish-market operations.",
  "西语出海": "Hispanic Market",
  "官方合规实名 · 终身长效持有": "Compliant KYC · Long-Term Retention",
  "严格按照西班牙皇家法令完成实名登记备案，安全合规，支持长期低成本保号待机。":
    "Registered in full compliance with Spanish regulations for long-term stable ownership.",
  "合规稳定": "Compliant",
  "Movistar 相比 Orange 和 Vodafone 有何独特优势？": "How does Movistar compare to Orange & Vodafone?",
  "Movistar 是西班牙电信（Telefónica）旗下的绝对旗舰品牌，地位类似于中国的中国电信或中国移动，是西班牙本土基站数量最多、网络覆盖最全的运营商。如果您重视官方原生血统、极致的基站覆盖品质以及西语国家的通用认可度，Movistar 是最权威的旗舰之选。":
    "Movistar is Telefónica's flagship brand with the largest tower footprint in Spain and unmatched recognition across Spanish-speaking markets.",
  "在国内可以长期保留该号码吗？": "Can I hold this number long term outside Spain?",
  "完全可以。只要按照规定定期产生一次有效扣费或轻微充值（每 6 个月内），卡片有效期就会自动顺延，非常适合在国内用于长期接收海外应用验证码与银行通知。":
    "Yes — one small top-up or billable event every 6 months extends validity automatically.",
  "收到实体卡后，只需提供有效的护照首页照片，我们将在西班牙电信官方系统为您录入并完成实名登记，安全、快捷、合规。":
    "Simply provide your passport info page upon receipt and we complete official Telefónica registration for you.",
  "Telefónica 西班牙电信官方旗舰品牌": "Telefónica Spain Official Flagship Brand",
  "西班牙本土信号覆盖率第一": "#1 Signal Coverage in Spain",
  "西班牙 Movistar 手机卡 · 官方原厂旗舰品质": "Spain Movistar Physical SIM · Flagship Quality",
  "百年国家电信品牌，原厂纯正 +34 物理实体号。西班牙第一网络覆盖，国内免费漫游接收短信，出海欧洲稳健之选。":
    "Flagship Telefónica +34 physical SIM with #1 Spain coverage and free incoming roaming SMS.",
  "全境 99%+ 基站覆盖率": "99%+ Nationwide Coverage",
  "西语出海业务顶级信誉": "Top Spanish-Market Trust",
  "西班牙国家级网络规格参数": "National Flagship Network Specs",
  "原厂顶级蜂窝网络覆盖，通信信誉与硬件标准无可挑剔": "Unmatched carrier reputation and cellular coverage",
  "Movistar 常见问题解答": "Movistar SIM FAQ",
  "需要 Movistar 官方实名或欧洲出行咨询？": "Need Movistar KYC or Europe travel advice?",
  "本站提供全流程专业咨询与技术协助，保障您的海外通讯万无一失。":
    "Full KYC guidance and technical support included.",

  // === Lucky2ProductDetails.tsx ===
  "持有与保号成本": "Keep-Alive Cost",
  "每 90~180 天需强制充值，年均持有成本 ¥120~¥200+": "Requires top-ups every 90–180 days (¥120–200+/yr)",
  "到手自带 2~3 年超长有效期，年均持有成本低至约 ¥15": "Built-in 2–3 year validity (~¥15/yr average)",
  "忘充断号风险": "Expiration Risk",
  "半年忘记充值一次直接销号，绑定的大量重要海外账号连带丢失": "Miss one 6-month top-up and lose the number permanently",
  "自带超长待机时间，到期前仅需轻微充值即继续顺延，极致省心": "Multi-year standby — simply top up before expiry to extend",
  "部分卡片需要开启国际漫游或扣取高昂月租才允许接收短信": "Some cards require paid plans or fees to receive SMS",
  "国内漫游接收 SMS 验证码完全免费（0 月租 0 待机扣费）": "100% free incoming SMS while roaming ($0 monthly fee)",
  "网络运营商归属": "Carrier Network",
  "部分为虚拟 MVNO 二手分销，信誉受限易被平台风控拦截": "Many MVNO resellers trigger stricter platform filters",
  "香港主流电信巨头 CSL 原生网络号段，信誉高，过验极佳": "Native Hong Kong CSL carrier range with high verification pass rate",
  "内地接收短信": "Incoming SMS",
  "完全免费 (¥0/条)": "Free (¥0 / SMS)",
  "在中国大陆漫游时，接收任何海内外平台的短信验证码均不收取任何费用": "Zero fees to receive global SMS OTPs while roaming",
  "核心卖点": "Key Highlight",
  "超长持有周期": "Multi-Year Term",
  "2~3 年超长待机": "2–3 Year Validity",
  "随卡自带极长有效期，无需设置日历提醒定期充值续命，长期接码神器": "Ships with multi-year validity — no constant calendar reminders",
  "免维护": "Low Maintenance",
  "中港漫游数据": "CN/HK Roaming Data",
  "支持按需购买": "On-Demand Packs",
  "支持在香港或内地按天订购漫游上网包，插卡即连 4G/5G 高速网络": "Buy daily 4G/5G roaming packs anytime in HK or Mainland CN",
  "灵活按需": "Flexible",
  "账户便捷查询": "Easy Balance Check",
  "随时免密查询": "Instant USSD Check",
  "手机拨打 *105# 或通过官方网页快速核验卡号、余额及最新过期时间": "Dial *105# or check online anytime for number, credit & expiry",
  "快捷指令": "Quick Code",
  "扫描卡套实名二维码": "Scan KYC QR Code",
  "收到实体卡后，使用手机微信或浏览器扫描卡套背面专属实名验证二维码。": "Scan the official KYC QR code printed on the back of the SIM pack.",
  "上传证件快速核验": "Upload ID for Fast Approval",
  "根据香港特区政府电话卡实名制要求，使用港澳通行证或中国护照在线拍摄即时审核。":
    "Upload your Passport or HK/Macau Permit online per Hong Kong real-name registration rules.",
  "插卡接入即开即用": "Insert & Go Live",
  "审核通常数分钟内通过，将三合一 SIM 卡插入手机，开启数据漫游即可正常收码待机。":
    "Approval usually finishes in minutes — insert the 3-in-1 SIM to start receiving SMS.",
  "Telegram / 纸飞机": "Telegram",
  "秒过": "Instant",
  "彻底解除 +86 账号无法私聊陌生人限制": "Removes +86 direct-message limits completely",
  "WhatsApp / 国际微信": "WhatsApp",
  "支持": "Verified",
  "跨境商务出海通讯与客户维护必备": "Essential for global client communication",
  "TikTok / 国际抖音": "TikTok Global",
  "免拔卡": "Native Ready",
  "国际版短视频注册与达人号运营": "Global TikTok registration & creator ops",
  "极速": "Fast",
  "绑定国际顶级社交平台高权重实卡账号": "High-trust physical SIM binding for social platforms",
  "畅通": "Reliable",
  "高风控海外 AI 大模型短信验证秒过": "Passes strict AI model SMS checks smoothly",
  "香港虚拟银行 / 券商": "HK Digital Banks & Brokers",
  "认证": "KYC Ready",
  "众安 ZA Bank、理慧 livi 等港区金融机构": "ZA Bank, livi & HK financial platforms",
  "为什么说 Lucky2 是性价比最高的保号神卡？": "Why is Lucky2 such great value for long-term keep-alive?",
  "常规境外电话卡（如英国、美国卡）通常需要每隔 3 到 6 个月充值或发送付费短信才能防止过期，一年维护成本往往超过 100 元，且一旦忘记就会永久被销号。Lucky2 到手自带长达 2~3 年的有效期，在此期间国内接收短信完全免费，相当于每年仅需十几元即可安心保号。":
    "Unlike SIMs that require top-ups every 3–6 months, Lucky2 includes 2–3 years of validity right out of the box with free incoming SMS — averaging just pennies per month.",
  "实名认证需要去香港本地办理吗？": "Do I need to visit Hong Kong for KYC?",
  "完全不需要！Lucky2 支持全程在线实名认证。持有中国居民身份证配港澳通行证，或直接使用中国护照，只需用手机摄像头拍照上传即可由系统自动审核完成，全程仅需 2~3 分钟。":
    "No! Complete KYC 100% online in 2–3 minutes using your Passport or HK/Macau Permit.",
  "卡片插在手机里需要一直开着漫游吗？": "Should roaming stay on when inserted?",
  "是的，在中国大陆使用时，手机系统设置里需要开启「数据漫游」，以便手机搜索并注册到中国移动或中国联通的合作漫游基站。请放心，如果不订购上网套餐且关闭移动蜂窝网络，仅待机接收短信不会产生任何漫游上网扣费。":
    "Keep Cellular Data OFF if you only want free incoming SMS; without an active data pack and with Mobile Data off, standby SMS incurs zero charges.",
  "后续有效期快到了该如何续期？": "How do I extend validity before expiry?",
  "在有效期届满前，您可以直接在官方渠道或本商城购买 Lucky2 充值增值券，充值后系统将自动顺延有效期，让您的宝贵号码长期安全持有。":
    "Top up with a Lucky2 voucher online or through our store before expiration to extend validity automatically.",
  "香港 CSL 官方原生网络": "Hong Kong CSL Official Native Network",
  "自带 2~3 年超长有效期": "2–3 Year Validity Included",
  "香港 Lucky2 SIM 卡 · 长效保号与接码利器": "Hong Kong Lucky2 SIM · Multi-Year Keep-Alive & SMS",
  "专为长期稳定持有香港号码打造：到手即享超长免充值有效期，国内漫游接收短信完全免费。 告别传统电话卡频繁充值续命与忘充销号烦恼！":
    "Built for effortless multi-year +852 number ownership with 2–3 year validity and free incoming roaming SMS.",
  "在线快速实名认证": "2-Min Online KYC",
  "三合一免剪卡全机型适配": "3-in-1 Universal Fit",
  "为什么选择 Lucky2？—— 保号成本直观对比": "Why Lucky2? Side-by-Side Keep-Alive Cost Comparison",
  "对比传统境外卡繁琐的定期充值与高昂持有开销": "Compare against frequent top-ups and high upkeep on ordinary SIMs",
  "省钱省心 90%+": "Save 90%+ Effort",
  "常规卡：": "Ordinary SIM: ",
  "香港 CSL 原生网络核心资费看板": "Hong Kong CSL Native Tariff Overview",
  "资费透明公道，无任何隐藏月租或强制捆绑消费": "Transparent rates with zero hidden monthly charges",
  "内地居民在线实名激活流程（极速开通）": "Fast Online KYC Activation (3 Steps)",
  "香港特区电讯条例合规指引，免跑香港本地，手机扫码即可认证": "Fully compliant with Hong Kong telecom rules — verify online in minutes",
  "全球海外主流平台实测兼容矩阵": "Verified Global Platform Compatibility",
  "实体 SIM 物理号段，高信任度，秒过各类平台风控核验": "Physical carrier SIM with high trust across strict checks",
  "Lucky2 常见问题解答": "Lucky2 SIM FAQ",
  "需要更多香港卡片实名指导或套餐配置咨询？": "Need Hong Kong SIM KYC or plan advice?",
  "本站提供全流程一对一技术协助，保障您的港卡长效稳定安全持有。":
    "1-on-1 setup assistance included for smooth long-term use.",
};
