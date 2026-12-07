import type { DynamicPatternRule } from "../dynamic-patterns";

/**
 * Lazy-loaded English catalog dictionary for live Supabase categories,
 * subcategories, product titles, short descriptions, SKUs, and product detail headers.
 * Loaded ONLY when storefront locale === "en" (0 kB overhead for zh-CN users).
 */
export const CATALOG_EXACT_EN_MAP: Record<string, string> = {
  // L1 & L2 Categories
  "其他服务": "More Services",
  "AI会员充值": "AI Plans",
  "AI 会员充值": "AI Plans",
  "SIM 卡服务": "SIM Services",
  "全球流量卡": "Global Data SIM",
  "Google Play 礼品卡": "Google Play Gift Cards",
  "PlayStation (PSN) 礼品卡": "PlayStation (PSN) Gift Cards",
  "Xbox / Game Pass 礼品卡": "Xbox / Game Pass Gift Cards",
  "Nintendo eShop 充值卡": "Nintendo eShop Cards",
  "Amazon 亚马逊礼品卡": "Amazon Gift Cards",
  "Airbnb 爱彼迎礼品卡": "Airbnb Gift Cards",
  "Minecraft 国际版": "Minecraft Global",
  "Blizzard 暴雪战网": "Blizzard Battle.net",
  "Twitch 礼品卡": "Twitch Gift Cards",
  "中国香港": "Hong Kong",
  "中国澳门": "Macau",
  "马来西亚": "Malaysia",
  "菲律宾": "Philippines",
  "泰国": "Thailand",
  "印度尼西亚": "Indonesia",
  "越南": "Vietnam",
  "印度": "India",
  "德国": "Germany",
  "法国": "France",
  "意大利": "Italy",
  "荷兰": "Netherlands",
  "波兰": "Poland",
  "捷克": "Czechia",
  "瑞典": "Sweden",
  "葡萄牙": "Portugal",
  "爱沙尼亚": "Estonia",
  "加拿大": "Canada",
  "墨西哥": "Mexico",
  "澳大利亚": "Australia",
  "阿根廷": "Argentina",
  "智利": "Chile",
  "摩洛哥": "Morocco",
  "南非": "South Africa",

  // L3 Subcategories
  "Sim卡": "Physical SIM",
  "Esim卡": "eSIM",
  "TG飞机成品号 ｢30天+｣": "TG Ready Accounts (30d+)",
  "TG 飞机电报API ｢180天+｣": "TG API Accounts (180d+)",
  "TG 飞机电报API ｢365天+｣": "TG API Accounts (365d+)",
  "TikTok白号": "Fresh TikTok",
  "TikTok老号": "Aged TikTok",
  "Tiktok 千粉号": "1K+ Followers TikTok",
  "Twitter推特-老号": "Aged X / Twitter",
  "Twitter推特-混合账号": "Mixed X / Twitter",
  "Twitter推特-指定国家": "Country-Specific X",
  "Instagram 新号": "Fresh Instagram",
  "Instagram 老号": "Aged Instagram",
  "Facebook脸书 新号": "Fresh Facebook",
  "Facebook脸书 混合账号": "Mixed Facebook",
  "Facebook脸书 老号": "Aged Facebook",
  "FB 地区号": "Regional Facebook",

  // Category Descriptions
  "App Store & iTunes 礼品卡": "App Store & iTunes Gift Cards",
  "英国实体电话卡": "UK Physical SIM Cards",
  "美国实体电话卡": "US Physical SIM Cards",
  "日本实体电话卡": "Japan Physical SIM Cards",
  "Google One / Gemini 权益": "Google One / Gemini Plans",
  "Muse 10亿 Token 成品号与邀请码自动助力": "Muse 1B Token Ready Accounts & Auto Invite Boost",
  "Steam 账号": "Steam Accounts",
  "YouTube 账号": "YouTube Accounts",
  "WhatsApp 账号": "WhatsApp Accounts",
  "Telegram 账号": "Telegram Accounts",
  "TikTok 账号": "TikTok Accounts",
  "X-Twitter 账号": "X / Twitter Accounts",
  "Instagram 账号": "Instagram Accounts",
  "Facebook 账号": "Facebook Accounts",

  // Featured AI & Utility Product Titles
  "解决Gmail谷歌邮箱无法使用Gemini": "Fix Gmail Unable to Use Gemini (Guide)",
  "解决Gmail谷歌Email无法使用Gemini": "Fix Gmail Unable to Use Gemini (Guide)",
  "3个月 Gemini Ai Pro会员代订阅代充值 包含订阅绑卡（掉订阅无质保，介意勿下单）":
    "3-Month Gemini AI Pro Self-Redeem CDK (Card Included · No Drop Warranty)",
  "反重力Antigravity 24小时自助代过（只过反重力手机扫码验证）":
    "Antigravity 24h Self-Service Phone QR/SMS Verification Pass",
  "Gemini Plus 订阅卡密充值 IOS 正价渠道(30天质保·48小时内人工发货)":
    "Gemini Plus Official iOS Subscription (30d Warranty · Manual 48h)",
  "Gemini Pro 订阅卡密充值 IOS 正价渠道(30天质保·48小时内人工发货)":
    "Gemini Pro Official iOS Subscription (30d Warranty · Manual 48h)",
  "Gemini Ultra X5 订阅卡密充值 IOS 正价渠道(30天质保·48小时内人工发货)":
    "Gemini Ultra X5 Official iOS Subscription (30d Warranty · Manual 48h)",
  "Gemini Ultra X20 订阅卡密充值 IOS 正价渠道(30天质保·48小时内人工发货)":
    "Gemini Ultra X20 Official iOS Subscription (30d Warranty · Manual 48h)",
  "(IOS) ChatGPT Plus (质保订阅)": "(iOS) ChatGPT Plus (Warranty Plan)",
  "(卡付) ChatGPT Plus (质保订阅)": "(Card Billing) ChatGPT Plus (Warranty Plan)",
  "(卡付) ChatGPT Go (质保订阅)": "(Card Billing) ChatGPT Go (Warranty Plan)",
  "(卡付) ChatGPT PRO 5x (质保订阅)": "(Card Billing) ChatGPT Pro 5x (Warranty Plan)",
  "(卡付) ChatGPT PRO 50x(质保订阅)": "(Card Billing) ChatGPT Pro 50x (Warranty Plan)",
  "Plus 成品（质保1天，部分已存活20天+）": "ChatGPT Plus Ready Account (1d Warranty · Many 20d+ Aged)",
  "Claude KYC 下单前联系客服": "Claude KYC Verification Service (Contact Support First)",
  "Claude 门户验证（UU远程完成）下单前联系客服": "Claude Portal Verification via Remote Assist (Contact Support First)",
  "Claude Pro 免KYC 成品号（首登质保）": "Claude Pro No-KYC Ready Account (First-Login Warranty)",
  "Claude Pro 已过 KYC 成品号（首登质保）【下单预约 24H内发货】":
    "Claude Pro KYC-Verified Ready Account (First-Login Warranty · 24h)",
  "Muse 邀请码 自动助力| 10亿 Token": "Muse Invite Code Auto-Boost | 1B Tokens",
  "Muse 成品号丨10亿Token丨 质保首次登录": "Muse Ready Account | 1B Tokens | First-Login Warranty",
  "香港地址代收": "Hong Kong Mail Forwarding Address",

  // Featured AI & Utility Short Descriptions
  "文字教程自动发货 · 4套亲测过验方案汇总（不含人工协助，售出不退，介意勿拍）":
    "Text guide auto-delivery · 4 verified solutions (Self-service only, non-refundable)",
  "自动发CDK · 个人号独立订阅3个月 Google AI Pro（含绑卡，非家庭组，掉订阅无质保，介意勿拍）":
    "Auto CDK · 3-month personal Google AI Pro plan (Card included, non-family, no drop warranty)",
  "24小时全自动自助代过 · 支持自助兑换站提交 · 仅过反重力手机扫码/短信验证（不包开通与模型权限）":
    "24/7 automated pass · Self-redeem portal · Antigravity QR/SMS verify only (Excl. account activation)",
  "iOS 正价官方渠道订阅充值 · 30天质保 · 48小时内人工发货（无兑换站）":
    "Official iOS App Store billing · 30-day warranty · Manual fulfillment within 48h (No relay)",
  "iOS 正价官方渠道高配订阅充值 · 30天质保 · 48小时内人工发货（无兑换站）":
    "Official iOS App Store Pro billing · 30-day warranty · Manual fulfillment within 48h (No relay)",
  "iOS 正价官方渠道顶配订阅充值 · 30天质保 · 48小时内人工发货（无兑换站）":
    "Official iOS App Store Ultra billing · 30-day warranty · Manual fulfillment within 48h (No relay)",
  "填入 6 位 Muse 邀请码自动助力，到账 10 亿 Token，免交密码":
    "Enter your 6-digit Muse invite code for instant 1B Token boost — no password needed",
  "10亿 Token 独享成品号，即买即用，质保首次登录":
    "Dedicated ready account with 1B Tokens · Instant use · First-login warranty",
  "ChatGPT Plus 成品账号，质保1天，存活稳定":
    "Ready ChatGPT Plus account · 1-day warranty · Stable uptime",
  "IOS全区充值 $ 20 (非零元购)自动充值，安卓、iOS、网页端通用，下单后自助兑换。":
    "Official $20 iOS global top-up (legit billing) · Works on Android, iOS & Web · Self-redeem",
  "卡付充值 $ 100 (非零元购)自动充值，安卓、iOS、网页端通用，下单后自助兑换。":
    "Official $100 card top-up (legit billing) · Works on Android, iOS & Web · Self-redeem",
  "人工专属代过 Claude KYC 身份验证 · 下单前请先联系在线客服确认账号状态与排期 · 下单后凭订单号联系客服处理":
    "1-on-1 manual Claude KYC verification · Contact live support before ordering to confirm schedule",
  "美国 T-Mobile 官方合作原生卡，$3/月 PayGo 经典神卡，支持 WiFi Calling 免国际漫游费。":
    "Official US T-Mobile PayGo native SIM · $3/mo plan · Wi-Fi Calling supported with zero roaming fee",
  "日本乐天移动原生实体 SIM 卡，+81 日本本土号段，畅行日区 App、雅虎日拍与金融认证。":
    "Japan Rakuten Mobile native physical SIM (+81) · Ideal for JP apps, Yahoo Auctions & verification",
  "美国原生运营商实体 SIM 卡，极高信誉度号段，畅行美区金融、电商与各大 AI 验证。":
    "Native US carrier physical SIM · High-trust number range for US finance, e-commerce & AI verification",
  "香港 3HK 原生实体卡，0月租，国内免费接收短信，港美股开户/TikTok/海外大模型秒过。":
    "HK 3HK native physical SIM · $0 monthly fee · Free SMS roaming for brokerage, TikTok & AI apps",
  "【定制】按需指定国家/地区纯净人工注册，质保首次登录，人工发货 24 小时内交付":
    "[Custom] Clean manual registration for your chosen region · First-login warranty · Delivered within 24h",
  "【定制】Google Gmail 官方独享定制邮箱，纯净手工注册，人工发货 24 小时内交付":
    "[Custom] Dedicated clean manually registered Gmail · Delivered within 24h",
  "【微软邮箱号】 指定国家邮箱 · 系统自动直采发放，下单后自动发货":
    "[Outlook] Country-specific Outlook · Auto-sourced & instant delivery",
  "【指定国家邮箱】 指定国家邮箱 · 系统自动直采发放，下单后自动发货":
    "[Country Mail] Country-specific mailbox · Auto-sourced & instant delivery",
  "Twitter推特-混合账号 · 系统自动直采发放，下单后自动发货":
    "Mixed X / Twitter Accounts · Auto-sourced & instant delivery",
  "Threads · 系统自动直采发放，下单后自动发货":
    "Threads Accounts · Auto-sourced & instant delivery",
  "【定制】Apple ID 账号 | 按需定制 · 下单联系客服":
    "[Custom] Apple ID Account | Made to Order · Contact Support",
  "【定制】Google Gmail 谷歌邮箱账号 | 按需定制 · 下单联系客服":
    "[Custom] Google Gmail Account | Made to Order · Contact Support",
  "美国 Apple ID | 已购小火箭 独享 成品号":
    "US Apple ID | Shadowrocket Purchased | Dedicated Ready Account",

  // Checkout Detail Card Headings & Common Callouts
  "商品销量": "Total Sold",
  "商品单价": "Unit Price",
  "商品库存": "Stock",
  "商品发货方式": "Delivery",
  "返回列表": "Back to List",
  "选规格 / 下单": "Select Option",
  "立即下单": "Order Now",
  "选择规格与下单": "Select Option & Checkout",
  "收起下单抽屉": "Close checkout drawer",
  "iOS 正价官方渠道": "Official iOS Billing",
  "无兑换站 · 人工直办": "Direct Manual · No Relay",
  "无兑换站 · 客服协助": "No Relay · Support Assisted",
  "下单与人工发货流程（无兑换站）": "Order & Manual Delivery Flow (No Relay)",
  "请仔细阅读商品说明后再下单。": "Please read all product notes carefully before placing an order.",
  "卡密/账号/兑换类商品属于一次性商品，售出后不支持无理由退换。":
    "Digital codes, accounts, and vouchers are one-time goods and non-refundable once delivered.",
  "商品当前库存显示为 0 时，仅展示价格和套餐信息，暂不可购买。":
    "When stock is 0, pricing is shown for reference only and the item cannot be purchased.",
  "本商品为【人工发货】商品，支付成功后客服将在工作时段内按说明为您人工处理并交付，无需等待自动发卡。":
    "This is a manual-delivery item. Our team will process and deliver your order during support hours after payment.",
  "1张": "1 Card",
  "1涨": "1 Card",
  "自动助力 10亿 Token": "Auto-Boost 1B Tokens",
  "10亿Token成品号（质保首次登录）": "1B Token Ready Account (First-Login Warranty)",

  // Remaining SIM, eSIM, Claude & Social Short Descriptions (Idiomatic English)
  "英国 +44 中国电信 CTExcel 90 天保号实体卡，含 50GB 数据与英国号码，大陆免费收短信并支持余额变动保号，入手门槛低，需留意运营商保号新规，快递到付。":
    "UK +44 CTExcel 90d physical SIM · 50GB data & UK number · Free SMS roaming · Collect shipping.",
  "日本 +81 Rakuten 半年实体卡，无合约免实名插卡即用，180 天每月 1GB 高速后限速，70+ 国漫游免费无限收短信，快递到付。":
    "Japan +81 Rakuten 180d physical SIM · No contract/KYC · 1GB/mo + unlimited SMS across 70+ regions · Collect shipping.",
  "英国 +44 CTExcel 90 天保号 eSIM，含 50GB 数据与英国号，大陆免费收短信并直连海外应用，收到建议充包防回收，邮箱发码免邮。":
    "UK +44 CTExcel 90d eSIM · 50GB data & UK number · Free SMS roaming · Instant QR code via email.",
  "美国 +1 Ultra 橙卡未激活实体版，含首月$19，多月低至$10/月，大陆须开 Wi-Fi Calling，需自行激活，快递到付。":
    "US +1 Ultra Mobile Orange SIM (Unactivated) · Incl. 1st mo $19 · Wi-Fi Calling required · Collect shipping.",
  "美国 +1 Ultra 橙卡包激活实体版，含首月$19+4GB及无限全球短信，预存低至$9.1/月，须开 Wi-Fi Calling，快递到付。":
    "US +1 Ultra Mobile Orange SIM (Pre-Activated) · Incl. 1st mo $19 + 4GB & global SMS · Wi-Fi Calling · Collect shipping.",
  "美国 +1 Ultra 橙卡包激活 eSIM，含首月$19+4GB及无限全球短信，预存低至$9.1/月，须开 Wi-Fi Calling，邮箱免邮。":
    "US +1 Ultra Mobile Orange eSIM (Pre-Activated) · Incl. 1st mo $19 + 4GB & global SMS · Email QR delivery.",
  "香港和记3HK合作吱游卡，无月租带+852号码免费收注册短信，激活180天有效并赠500MB流量，港外收码暂免实名可充值，实体卡快递到付。":
    "HK 3HK Zhiyou SIM · $0/mo +852 number · Free verification SMS · 180d + 500MB bonus · Collect shipping.",
  "香港 3HK 180 天高性价比预付注册卡，自带 +852 香港号免费收短信，含 3GB 香港原生流量国内漫游免额外费，到期可能无法续期，快递到付。":
    "HK 3HK 180d prepaid SIM · +852 number · Free SMS & 3GB HK data roaming · Collect shipping.",
  "德国 Ortel Mobile 实体注册卡，走 Telefónica/O2 5G 网络，0 月租可自选 157/163/176 号段，每 6 个月充值保号，快递到付。":
    "Germany Ortel Mobile physical SIM (O2 5G) · $0/mo · Choose 157/163/176 prefix · Top up every 6m · Collect shipping.",
  "香港大众电讯两年期（730天）100GB 中澳纯流量 eSIM，仅限中国内地与澳门（不含香港），附 +852 号码免费收短信，免实名无月租，邮箱发码免邮。":
    "HK Peoples 2-Year (730d) 100GB CN/Macau data eSIM · Incl. +852 SMS number · No KYC/$0 fee · Email delivery.",
  "中国移动香港鸭聊佳 365 日 5G 大湾区年卡，含 70GB 内地+香港+澳门流量，内地免实名免费收短信，支持 MyLink 充值保号，已提前在港激活，快递到付。":
    "CMHK 365d 5G Greater Bay Area SIM · 70GB CN/HK/MO data · Pre-activated · Free SMS · Collect shipping.",
  "法国最大运营商 Orange Mobicarte 原生实体卡，自带最长 3 个月有效期，可充值延期半年，国内可漫游收短信，快递到付发货。":
    "France Orange Mobicarte native physical SIM · Up to 3m validity (extendable 6m) · Free SMS roaming · Collect shipping.",
  "香港LuckySIM大中华四地365天高流量年卡，含60GB中港澳台共享流量+2000分钟香港本地通话，内地澳门免费收短信可充值续期，实体卡快递到付。":
    "HK LuckySIM 365d SIM · 60GB CN/HK/MO/TW data + 2000 HK mins · Free SMS · Renewable · Collect shipping.",
  "香港Lucky2四地365天纯流量年卡，含20GB中港澳台高速流量用完限速512kbps续用，支持热点共享，无语音无短信不可充值，内地澳门免实名，快递到付。":
    "HK Lucky2 365d data-only SIM · 20GB CN/HK/MO/TW high-speed + 512kbps unlimited · Hotspot · Collect shipping.",
  "中国电信香港中港两地数据年卡，含18GB+首激活加赠5GB（共23GB）高速流量，带+852香港号免费收短信，内地免实名无语音，已预激活，快递到付。":
    "China Telecom HK 365d SIM · 18GB+5GB (23GB) CN/HK data · +852 SMS number · Pre-activated · Collect shipping.",
  "香港数码通ValueGB中澳365天大流量年卡，含30GB+限时赠5GB（共35GB）内地澳门共用流量，暂免实名，每年充HK$50延365天，不含语音，快递到付。":
    "HK SmarTone ValueGB 365d SIM · 30GB+5GB (35GB) CN/Macau data · Extendable HK$50/yr · Collect shipping.",
  "香港大众电讯中澳365天年卡，含30GB内地与澳门共用高速流量，附+852香港号免费收验证码，免实名插卡即用，不含语音与发短信，实体卡快递到付。":
    "HK Peoples 365d SIM · 30GB CN/Macau data · +852 SMS receive · Plug & play, no KYC · Collect shipping.",
  "香港大众电讯中澳365天大流量年卡，含40GB内地与澳门共用高速流量，附+852香港号免费收验证码，免实名插卡即用，不含语音，实体卡快递到付。":
    "HK Peoples 365d SIM · 40GB CN/Macau data · +852 SMS receive · Plug & play, no KYC · Collect shipping.",
  "香港大众电讯中澳365天高流量年卡，含60GB内地与澳门共用高速流量，附+852香港号免费收验证码，免实名插卡即用，不含语音，实体卡快递到付。":
    "HK Peoples 365d SIM · 60GB CN/Macau data · +852 SMS receive · Plug & play, no KYC · Collect shipping.",
  "香港大众电讯两年超长效中澳年卡，730天有效含100GB内地与澳门共用高速流量，附+852香港号免费收验证码，免实名无语音，实体卡快递到付。":
    "HK Peoples 2-Year (730d) SIM · 100GB CN/Macau data · +852 SMS receive · No KYC · Collect shipping.",
  "香港大众电讯一年期（365天）60GB 中澳数据 eSIM，仅限中国内地与澳门（不含香港），附 +852 号码免费收短信，免实名无月租，邮箱发码免邮。":
    "HK Peoples 365d 60GB CN/Macau data eSIM · +852 SMS receive · No KYC/$0 fee · Email QR delivery.",
  "已代激活完成，卡内已含£15英镑余额（约140元），即插即用，免实名，0月租，免费收短信。":
    "Pre-activated UK SIM with £15 credit included · Plug & play · No KYC · $0/mo · Free SMS roaming.",
  "美国原生纯净号段实体卡，专为跨境出海、社媒营销与国际应用注册打造。":
    "Clean native US carrier physical SIM · Built for global apps, social media & cross-border verification.",
  "西班牙/欧洲原生实体卡，免月租，国内自动漫游免费收短信，欧洲金融海淘必备。":
    "Native Spain/EU physical SIM · $0 monthly fee · Free SMS roaming · Ideal for EU finance & shopping.",
  "全新未激活实体纯白卡（无赠送），0月租，免实名，国内免费收短信，附带激活码自充自用。":
    "Brand-new unactivated blank SIM (no bonus credit) · $0/mo · No KYC · Free SMS · Includes activation code.",
  "全新未激活实体卡（首充送5镑），0月租，免实名，官网首充£10额外赠送£5（合计到账£15）。":
    "Brand-new unactivated SIM · $0/mo · No KYC · Top up £10 on Giffgaff to get £5 bonus (£15 total).",
  "人工一对一 UU 远程协助完成 Claude 门户验证 · 下单前请先联系在线客服预约 · 下单后凭订单号对接远程时间":
    "1-on-1 remote assist for Claude portal verification · Contact live support before ordering to book a slot.",
  "人工发货 · Claude Pro 免 KYC 成品号 · 首登质保 · 下单后请凭订单号联系在线客服领取账号与登录指引":
    "Manual delivery · Claude Pro No-KYC ready account · First-login warranty · Contact support with order ID.",
  "人工发货 · Claude Pro 已过 KYC 高稳成品号 · 首登质保 · 下单预约 24H 内发货 · 支付后请联系客服登记交付":
    "Manual delivery · Claude Pro KYC-verified stable account · First-login warranty · Delivered within 24h.",
  "香港ValueGB大湾区365天年卡，含8GB+限时赠8GB中港澳三地共享流量与480分钟港澳通话，免费收短信，内地澳门免实名，实体卡快递到付。":
    "HK ValueGB 365d GBA SIM · 8GB+8GB CN/HK/MO data + 480 mins · Free SMS · Collect shipping.",
  "中国电信香港大湾区蓝卡，含HK$100储值余额与100分钟三地通话，中港澳原生香港IP，可选不过期流量包，每180天充HK$50保号，实体卡快递到付。":
    "China Telecom HK GBA Blue SIM · HK$100 balance + 100 mins · Native HK IP · Top up HK$50/180d · Collect shipping.",
  "香港3HK国际万能实体卡，395天超长有效，含20GB中港澳台四地漫游流量与2000分钟香港通话，原生香港IP，最低充HK$50延365天，快递到付。":
    "HK 3HK 395d Global Multi-SIM · 20GB CN/HK/MO/TW + 2000 HK mins · Native HK IP · Collect shipping.",
  "香港csl旗下abc Mobile储值卡，内含HK$48余额与30日香港数据，90天有效期内收短信免实名，90天后实名充HK$50延180天，实体卡快递到付。":
    "HK csl abc Mobile prepaid SIM · HK$48 balance + 30d HK data · 90d validity · Collect shipping.",
  "香港飞越动力365天全球多国纯流量年卡，含38GB高速流量用完限速512kbps无限续用，覆盖中港澳台美英日韩新马泰等，无号码不可续期，实体卡快递到付。":
    "HK Roaming Power 365d 13-country data SIM · 38GB high-speed + 512kbps unlimited · Data only · Collect shipping.",
  "香港飞越动力365天9国无限数据年卡，含38GB高速流量用完限速512kbps续用，覆盖中国内地及香港等9地，无号码不可充值，港台外免实名，实体卡快递到付。":
    "HK Roaming Power 365d 9-country data SIM · 38GB high-speed + 512kbps unlimited · Data only · Collect shipping.",
  "自动发货 · 独享 Discord 账号，下单后请第一时间核验并修改安全信息。":
    "Auto delivery · Dedicated Discord account · Verify and update security credentials upon receipt.",
  "香港CSL旗下Hemat预付储值卡，初始90天有效可充值延保，有效期内收短信暂免实名，开通数据与通话需实名，适合香港本地或低频保号，实体卡快递到付。":
    "HK CSL Hemat 90d prepaid SIM · Free SMS receiving · Renewable number-keep SIM · Collect shipping.",
  "中国移动香港4G MySIM无月租预付卡，含HK$33储值额与+852号码，90天有效充HK$50延保，内地免费收短信不可通话，需MyLink实名，快递到付。":
    "CMHK 4G MySIM · $0/mo · HK$33 credit + +852 number · 90d (extendable) · Free SMS · Collect shipping.",
  "中国移动香港5G MySIM预付卡，含HK$48储值额与+852号码，开卡180天有效充HK$50延180天，内地免费收短信不可通话，需MyLink实名，快递到付。":
    "CMHK 5G MySIM · HK$48 credit + +852 number · 180d validity · Free SMS · Collect shipping.",
  "香港3HK和记DIY SIM实体年卡，配HK$268/45GB/365天中港澳共用高速流量与+852号码，无月租无行政费，免费收短信，非港本地暂免实名，快递到付。":
    "HK 3HK DIY SIM 365d · 45GB CN/HK/MO high-speed data + +852 number · $0 monthly fee · Collect shipping.",
  "香港csl出品7-Eleven储值卡（Club Sim替代款），支持香港4G/5G及中国内地漫游，充HK$20即可延365天有效期，暂免实名，实体卡快递到付。":
    "HK csl 7-Eleven prepaid SIM · 4G/5G HK & CN roaming · Top up HK$20 to extend 365d · Collect shipping.",
  "美国 +1 USA 红白短信卡，T-Mobile 合作非原生号，免代理免 Wi-Fi 通话插卡收短信，含 30 天，续费 ¥59/30天，快递到付。":
    "US +1 Red/White SMS SIM (T-Mobile partner) · No Wi-Fi Calling needed · 30d incl. (¥59/30d renew) · Collect shipping.",
  "香港全港通4G+实体预付卡，含+852号码、初始90天有效与1GB内地30天数据，配直通天下App多国按港价通话收发短信，可充值延保，实体卡快递到付。":
    "HK FM Station 4G+ SIM · +852 number · 90d + 1GB CN data · Global calling via App · Collect shipping.",
  "香港电讯CSL YourMobile储值卡，配+852号码，初始90天有效可充延180天或订3年长效包，非港本地收码上网暂免实名，行政费HK$3/30日，快递到付。":
    "HK CSL YourMobile SIM · +852 number · 90d (extendable or 3-yr pack) · Collect shipping.",
  "香港SmarTone数码通HK$48储值卡，支持香港/澳门日周数据通行证及内地日费包，超额限速128kbps不断网，非港本地收码上网暂免实名，实体卡快递到付。":
    "HK SmarTone HK$48 prepaid SIM · HK/MO/CN day & week data passes · 128kbps fallback · Collect shipping.",
  "香港CSL HK Mobi 365天未激活原卡，含25GB香港本地+15GB中澳台漫游（共40GB）与2000分香港通话，带+852号免费收短信，实体卡快递到付。":
    "HK CSL Mobi 365d SIM · 25GB HK + 15GB CN/MO/TW (40GB) + 2000 mins + +852 SMS · Collect shipping.",
  "香港 CSL HK Mobi 40GB 四地365日eSIM，含25GB香港+15GB中澳台漫游及2000分钟通话，带+852号免费收短信，邮箱发码免邮。":
    "HK CSL Mobi 365d 40GB eSIM · 25GB HK + 15GB CN/MO/TW + 2000 mins + +852 SMS · Email delivery.",
  "香港 CSL 网络中港澳台 365 天年卡，含 32GB 流量、2000 分钟香港通话与 HK$38 储值额，带 +852 号码免费收短信，实体卡快递到付。":
    "HK CSL 365d SIM · 32GB CN/HK/MO/TW data + 2000 HK mins + HK$38 credit + +852 SMS · Collect shipping.",
  "中国联通香港 15 日中澳上网卡，含 12GB 5G/4G 高速流量（限量赠 3GB），免实名即插即用，到期后 30 天内可充值续期，实体卡快递到付。":
    "China Unicom HK 15d CN/Macau SIM · 12GB 5G/4G data · Plug & play, no KYC · Renewable · Collect shipping.",
  "中国联通香港 30 日中澳上网卡，含 17GB 5G/4G 高速流量（限量赠 3GB），免实名即插即用，到期后 30 天内可充 HK$150 续期，实体卡快递到付。":
    "China Unicom HK 30d CN/Macau SIM · 17GB 5G/4G data · Plug & play, no KYC · Renewable · Collect shipping.",
  "中国联通香港 90 日大流量中澳卡，含 100GB 5G/4G 高速流量，带 +852 香港号仅可收短信，免实名即插即用，不可增值续期，实体卡快递到付。":
    "China Unicom HK 90d CN/Macau SIM · 100GB 5G/4G data + +852 SMS receive · Plug & play · Collect shipping.",
  "中国联通香港 180 日中澳上网卡，含 33GB 主流量+限量赠 5GB（合计至高 38GB），带香港号仅可收短信，免实名可增值续期，实体卡快递到付。":
    "China Unicom HK 180d CN/Macau SIM · 38GB 5G/4G data + +852 SMS receive · Renewable · Collect shipping.",
  "中国联通香港 180 日大流量中澳卡，含 63GB 主流量+限量赠 5GB（至高 68GB），带香港号仅可收短信，免实名暂不可增值，实体卡快递到付。":
    "China Unicom HK 180d CN/Macau SIM · 68GB 5G/4G data + +852 SMS receive · No KYC · Collect shipping.",
  "吱鹿联通合作香港注册上网实体卡，提供 30/90/180/365 天共 6 档规格（最高 100GB），均带 +852 香港号收短信并依托香港网络，快递到付。":
    "Zhilu Unicom HK SIM · 30d–365d plans up to 100GB · +852 SMS receive & HK routing · Collect shipping.",
  "吱鹿移动合作香港注册上网实体卡，提供 30 天至 365 天共 5 档流量规格可选，均带 +852 香港号收短信并依托香港网络上网，快递到付。":
    "Zhilu CMHK SIM · 5 plans from 30d to 365d · +852 SMS receive & HK routing · Collect shipping.",
  "英国 +44 Tesco Mobile 实体预付卡，O2 网络无合约零月租，含英国号，到手约 3-6 月有效，大陆仅建议收短信保号，快递到付。":
    "UK +44 Tesco Mobile SIM (O2) · $0/mo, no contract · 3–6m validity · Best for SMS receiving · Collect shipping.",
  "香港和记合作 RoamFree 365 日 20GB 年卡，免实名插卡自动激活，中国大陆直连分配香港 IP 并支持联通/电信双网切换，带香港号收短信，快递到付。":
    "HK 3HK RoamFree 365d 20GB SIM · Native HK IP · Dual-network roaming + +852 SMS · Collect shipping.",
  "Lucky2 365 天纯数据年卡，含中/日/韩/台/澳 40GB 高速（用完限速 512kbps 无限）+香港本地 5GB，无号不可续期，离港免实名，快递到付。":
    "Lucky2 365d East Asia Data SIM · 40GB CN/JP/KR/TW/MO + 5GB HK · 512kbps unlimited · Collect shipping.",
  "英国 +44 中国电信 CTExcel 已回国半年 eSIM 版，含 30GB 大陆漫游流量与英国号码，最长 180 天有效，扫码免设置直连海外应用，邮箱发码免邮寄。":
    "UK +44 CTExcel Returned 180d eSIM · 30GB CN roaming data + UK number · Instant email QR delivery.",
  "英国 +44 CTExcel 已回国年卡 eSIM，含 15GB 大陆流量与英国号，最长 365 天有效，主打全年保号与应急直连海外应用，邮箱发码免邮。":
    "UK +44 CTExcel Returned 365d eSIM · 15GB CN roaming data + UK number · Instant email QR delivery.",
  "Lucky2 中港澳台 365 天 80GB 高速纯数据年卡，含 80GB 漫游高速+5GB 香港本地，最高 200Mbps 支持热点，用尽即停无语音短信，快递到付。":
    "Lucky2 365d 85GB Data SIM · 80GB CN/HK/MO/TW + 5GB HK (up to 200Mbps) · Hotspot · Collect shipping.",
  "中港通官方 365 日数据年卡，含 25GB 主流量+赠 5GB（共 30GB），支持联通/电信双网，带 +852 香港号收短信，不支持充值续期，实体卡快递到付。":
    "ZhongGangTong 365d SIM · 30GB data · Dual-network + +852 SMS receive · Collect shipping.",
  "中国电信香港两地语音数据卡，含 6GB 内地+香港共享流量（60日），两地通话 HK$0.3/分，须香港预激活且强制实名，支持购不过期流量包，快递到付。":
    "China Telecom HK 60d Voice & Data SIM · 6GB CN/HK shared · HK$0.3/min · Collect shipping.",
  "加拿大 +1 虚拟网络实体注册卡，非原生号段，仅限接收短信验证码，30 天为一周期且需联系客服人工续期，不支持通话上网，快递到付。":
    "Canada +1 MVNO SMS-only SIM · Verification SMS only · 30d cycle (contact support to renew) · Collect shipping.",
  "墨西哥最大运营商 Telcel 原生实体卡，支持 4G/5G 及 Wi-Fi Calling，最长 150 天有效期，到手免实名，建议有信号时充 50 MXN，快递到付。":
    "Mexico Telcel native physical SIM · 4G/5G & Wi-Fi Calling · Up to 150d validity · No KYC · Collect shipping.",
  "澳大利亚 Vodafone 已激活成品实体三合一卡，插卡自动选网即用，最长 90 天有效，保证免费收短信，支持官网 App 充值续期，快递到付。":
    "Australia Vodafone pre-activated 3-in-1 SIM · Up to 90d · Free SMS · Renewable via App · Collect shipping.",
  "Facebook脸书 混合账号 · 系统自动直采发放，下单后自动发货":
    "Mixed Facebook Accounts · Auto-sourced & instant delivery",
  "FB 地区号 · 系统自动直采发放，下单后自动发货":
    "Regional Facebook Accounts · Auto-sourced & instant delivery",
  "Twitter推特-指定国家 · 系统自动直采发放，下单后自动发货":
    "Country-Specific X / Twitter Accounts · Auto-sourced & instant delivery",
  "英国区 GBP 10 话费充值 PIN 券；付款后自动交付数字兑换码。":
    "UK GBP 10 Airtime Top-Up PIN · Auto-delivered code after checkout.",

  // Specific long social product titles
  "【随机国家】【双向撸毛号】": "[Random Country] [2-Way Promo Account]",
  "【美区老号】gmail10年老号200x-201x|美区ip|带2fa|个别使用痕迹":
    "[US Aged] 10-Yr Aged Gmail (200x–201x) | US IP | 2FA | Light History",
  "⭐⭐⭐Facebook顶级原生态美国老号(不跳WS验证号，包改名字)✔，账号环境干净（短期内无法修改密码，需要养常用设备才能修改密码，介意勿拍，包永久找回），注册2020-2025，，好友100+，帖子数量0-30✔，已通过956解锁/高质量耐用，包含初始邮箱 + 可通过邮箱添加邮箱，已开启2FA，可cookie登录，可任意IP登入，欢迎各位老板购买测试（售":
    "⭐⭐⭐ Premium Native US Aged Facebook (2020–2025) · 100+ Friends · 956 Unlocked · Original Email · 2FA & Cookie Login",
  "⭐⭐⭐ 真实的缅甸账号（已验证且值得信赖，评分 1000 分或更高），注册于 2008 年至 2020 年，拥有 0-30 位好友，使用 cookies 登录。":
    "⭐⭐⭐ Real Aged Myanmar Facebook (2008–2020) · Verified 1000+ Trust Score · 0–30 Friends · Cookie Login",
  "Facebook 日本真人号（真实账户）好友数规格可选 年份2007-2024随机 原生态真人账号 绑定单邮箱 已开启2FA 真人耐用号 带老cookie 包首登":
    "Japan Real Aged Facebook (2007–2024) · Selectable Friends · Single Email · 2FA · Aged Cookies · First-Login Warranty",
  "2010-2024年日本本土FB真人原生态老号，带30-5000个好友，带2FA，邮箱跟邮箱密码！":
    "Japan Native Aged Real Facebook (2010–2024) · 30–5000 Friends · 2FA · Includes Email & Password",
};

const COUNTRY_NAME_EN: Record<string, string> = {
  "中国大陆": "Mainland China",
  "中国香港": "Hong Kong",
  "中国澳门": "Macau",
  "中国台湾": "Taiwan",
  "中港澳台": "CN/HK/MO/TW",
  "中港澳": "CN/HK/MO",
  "大湾区": "Greater Bay Area",
  "中澳": "CN/MO",
  "中港": "CN/HK",
  "香港": "Hong Kong",
  "澳门": "Macau",
  "台湾": "Taiwan",
  "美国": "United States",
  "英国": "United Kingdom",
  "日本": "Japan",
  "韩国": "South Korea",
  "新加坡": "Singapore",
  "马来西亚": "Malaysia",
  "菲律宾": "Philippines",
  "泰国": "Thailand",
  "印度尼西亚": "Indonesia",
  "印尼": "Indonesia",
  "越南": "Vietnam",
  "印度": "India",
  "澳大利亚": "Australia",
  "澳洲": "Australia",
  "新西兰": "New Zealand",
  "加拿大": "Canada",
  "墨西哥": "Mexico",
  "巴西": "Brazil",
  "阿根廷": "Argentina",
  "智利": "Chile",
  "哥伦比亚": "Colombia",
  "哥斯达黎加": "Costa Rica",
  "秘鲁": "Peru",
  "德国": "Germany",
  "法国": "France",
  "意大利": "Italy",
  "西班牙": "Spain",
  "葡萄牙": "Portugal",
  "荷兰": "Netherlands",
  "比利时": "Belgium",
  "瑞士": "Switzerland",
  "奥地利": "Austria",
  "波兰": "Poland",
  "捷克": "Czechia",
  "匈牙利": "Hungary",
  "希腊": "Greece",
  "瑞典": "Sweden",
  "挪威": "Norway",
  "丹麦": "Denmark",
  "芬兰": "Finland",
  "爱尔兰": "Ireland",
  "冰岛": "Iceland",
  "爱沙尼亚": "Estonia",
  "拉脱维亚": "Latvia",
  "立陶宛": "Lithuania",
  "保加利亚": "Bulgaria",
  "罗马尼亚": "Romania",
  "克罗地亚": "Croatia",
  "斯洛伐克": "Slovakia",
  "斯洛文尼亚": "Slovenia",
  "塞尔维亚": "Serbia",
  "黑山": "Montenegro",
  "塞浦路斯": "Cyprus",
  "乌克兰": "Ukraine",
  "俄罗斯": "Russia",
  "土耳其": "Turkey",
  "以色列": "Israel",
  "阿联酋": "UAE",
  "沙特阿拉伯": "Saudi Arabia",
  "沙特": "Saudi Arabia",
  "卡塔尔": "Qatar",
  "科威特": "Kuwait",
  "巴林": "Bahrain",
  "阿曼": "Oman",
  "约旦": "Jordan",
  "埃及": "Egypt",
  "南非": "South Africa",
  "尼日利亚": "Nigeria",
  "肯尼亚": "Kenya",
  "摩洛哥": "Morocco",
  "阿尔及利亚": "Algeria",
  "突尼斯": "Tunisia",
  "加纳": "Ghana",
  "坦桑尼亚": "Tanzania",
  "乌干达": "Uganda",
  "埃塞俄比亚": "Ethiopia",
  "南苏丹": "South Sudan",
  "尼日尔": "Niger",
  "马里": "Mali",
  "毛里塔尼亚": "Mauritania",
  "布隆迪": "Burundi",
  "喀麦隆": "Cameroon",
  "塞内加尔": "Senegal",
  "科特迪瓦": "Côte d'Ivoire",
  "加蓬": "Gabon",
  "刚果金": "DR Congo",
  "卢森堡": "Luxembourg",
  "黎巴嫩": "Lebanon",
  "摩尔多瓦": "Moldova",
  "阿塞拜疆": "Azerbaijan",
  "格鲁吉亚": "Georgia",
  "古巴": "Cuba",
  "格陵兰岛": "Greenland",
  "布基纳法索": "Burkina Faso",
  "巴布亚新几内亚": "Papua New Guinea",
  "马尔代夫": "Maldives",
  "莫桑比克": "Mozambique",
  "土库曼斯坦": "Turkmenistan",
  "塔吉克斯坦": "Tajikistan",
  "马达加斯加": "Madagascar",
  "津巴布韦": "Zimbabwe",
  "苏丹": "Sudan",
  "基里巴斯": "Kiribati",
  "多哥": "Togo",
  "伊拉克": "Iraq",
  "阿富汗": "Afghanistan",
  "纳米比亚": "Namibia",
  "不丹": "Bhutan",
  "贝宁": "Benin",
  "博茨瓦纳": "Botswana",
  "也门": "Yemen",
  "南美洲": "South America",
  "北美洲": "North America",
  "中东": "Middle East",
  "叙利亚": "Syria",
  "多米尼加共和国": "Dominican Republic",
  "马拉维": "Malawi",
  "几内亚": "Guinea",
  "赤道几内亚": "Equatorial Guinea",
  "摩纳哥": "Monaco",
  "巴勒斯坦": "Palestine",
  "海地": "Haiti",
  "波多黎各": "Puerto Rico",
  "阿尔巴尼亚": "Albania",
  "汤加": "Tonga",
  "莱索托": "Lesotho",
  "刚果布": "Republic of the Congo",
  "刚果": "Congo",
  "乍得": "Chad",
  "蒙古国": "Mongolia",
  "尼加拉瓜": "Nicaragua",
  "马绍尔群岛": "Marshall Islands",
  "赞比亚": "Zambia",
  "塞拉利昂": "Sierra Leone",
  "利比亚": "Libya",
  "安提瓜和巴布达": "Antigua & Barbuda",
  "马提尼克": "Martinique",
  "瓜德罗普": "Guadeloupe",
  "安哥拉": "Angola",
  "毛里求斯": "Mauritius",
  "萨尔瓦多": "El Salvador",
  "东帝汶": "Timor-Leste",
  "波黑": "Bosnia & Herzegovina",
  "索马里": "Somalia",
  "伯利兹": "Belize",
  "留尼汪": "Réunion",
  "瓦努阿图": "Vanuatu",
  "萨摩亚": "Samoa",
  "中非共和国": "Central African Republic",
  "亚美尼亚": "Armenia",
  "伊朗": "Iran",
  "斐济": "Fiji",
  "国际通用": "Global",
  "哈萨克斯坦": "Kazakhstan",
  "乌兹别克斯坦": "Uzbekistan",
  "吉尔吉斯斯坦": "Kyrgyzstan",
  "柬埔寨": "Cambodia",
  "老挝": "Laos",
  "缅甸": "Myanmar",
  "尼泊尔": "Nepal",
  "孟加拉国": "Bangladesh",
  "孟加拉": "Bangladesh",
  "巴基斯坦": "Pakistan",
  "斯里兰卡": "Sri Lanka",
  "蒙古": "Mongolia",
  "所罗门群岛": "Solomon Islands",
  "圭亚那": "Guyana",
  "巴拿马": "Panama",
  "厄瓜多尔": "Ecuador",
  "玻利维亚": "Bolivia",
  "巴拉圭": "Paraguay",
  "乌拉圭": "Uruguay",
  "委内瑞拉": "Venezuela",
  "危地马拉": "Guatemala",
  "洪都拉斯": "Honduras",
  "牙买加": "Jamaica",
  "多米尼加": "Dominican Republic",
  "欧洲": "Europe",
  "亚洲": "Asia",
  "北美": "North America",
  "南美": "South America",
  "非洲": "Africa",
  "大洋洲": "Oceania",
  "全球": "Global",
};

function translateRegionToken(raw: string): string {
  const cleaned = raw.trim().replace(/区$/, "");
  if (COUNTRY_NAME_EN[cleaned]) return COUNTRY_NAME_EN[cleaned];
  const shortMap: Record<string, string> = {
    "美": "US",
    "港": "HK",
    "日": "JP",
    "英": "UK",
    "韩": "KR",
    "台": "TW",
    "土": "TR",
    "澳": "AU",
    "加": "CA",
    "德": "DE",
    "法": "FR",
    "意": "IT",
    "西": "ES",
    "荷": "NL",
    "波": "PL",
    "印": "IN",
    "巴": "BR",
    "新": "SG",
    "菲": "PH",
    "马": "MY",
    "墨": "MX",
    "俄": "RU",
  };
  return shortMap[cleaned] ?? cleaned;
}

function translateTgAgeToken(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  const promo = /热卖促销|稳定促销|高质量促销|促销/.test(s) ? " Promo" : "";
  const clean = s
    .replace(/热卖促销|稳定促销|高质量促销|促销/g, "")
    .replace(/老号可选|可选|老号/g, "")
    .replace(/\([^)]*\)|（[^）]*）/g, "")
    .trim();
  if (/^满月\+?$|^满月号$|^月号$/.test(clean)) return `1 Month+${promo}`;
  if (/^年号$/.test(clean)) return `1-Yr Account${promo}`;
  if (/^(?:精养)?半年\s*\+$/.test(clean)) return `Aged 6m+${promo}`;
  if (/^半年\s*[~～-]\s*1年$/.test(clean)) return `6–12 Months${promo}`;
  const agedYrsRange = clean.match(/^精养\s*(\d+)\s*[~～-]\s*(\d+)\s*年(\+?)(.*)$/);
  if (agedYrsRange) return `Aged ${agedYrsRange[1]}–${agedYrsRange[2]} Yrs${agedYrsRange[3]}${agedYrsRange[4] ? ` ${agedYrsRange[4].trim()}` : ""}${promo}`;
  const agedYrs = clean.match(/^精养\s*(\d+)\s*年(\+?)(.*)$/);
  if (agedYrs) return `Aged ${agedYrs[1]} Yr${agedYrs[1] === "1" ? "" : "s"}${agedYrs[2]}${agedYrs[3] ? ` ${agedYrs[3].trim()}` : ""}${promo}`;
  const agedDays = clean.match(/^精养\s*(\d+)\s*天\s*(\+?)$/);
  if (agedDays) return `Aged ${agedDays[1]}d${agedDays[2]}${promo}`;
  const yrs = clean.match(/^(\d+)\s*年(\+?)(.*)$/);
  if (yrs) return `${yrs[1]} Yr${yrs[1] === "1" ? "" : "s"}${yrs[2]}${yrs[3] ? ` ${yrs[3].trim()}` : ""}${promo}`;
  const days = clean.match(/^(\d+)\s*天\s*(\+?)$/);
  if (days) return `${days[1]}d${days[2]}${promo}`;
  const barePlus = clean.match(/^(\d+)\+$/);
  if (barePlus) return `${barePlus[1]}d+${promo}`;
  const monthsRange = clean.match(/^(\d+)\s*[~～-]\s*(\d+)\s*个?月(\+?)$/);
  if (monthsRange) return `${monthsRange[1]}–${monthsRange[2]} Months${monthsRange[3]}${promo}`;
  const months = clean.match(/^(\d+)\s*个?月(\+?)$/);
  if (months) return `${months[1]} Months${months[2]}${promo}`;
  return `${clean}${promo}`.trim();
}

/**
 * Structured template patterns for live catalog products, gift cards,
 * Telegram API accounts, SIMs, and SKUs.
 */
export const CATALOG_DYNAMIC_PATTERNS: ReadonlyArray<DynamicPatternRule> = [
  // Official Direct Gift Card / Airtime PIN Short Descriptions
  {
    pattern: /^官方直采\s*·\s*([^(（]+?)\s*\(([A-Z]{2,3})\)\s*·\s*面额\s*([\d.,]+\s*-\s*[\d.,]+\s*[A-Z]{2,5})\s*·\s*支付后系统自动采购发放兑换码$/,
    replace: (m) => `Official Direct · ${translateRegionToken(m[1])} (${m[2]}) · ${m[3]} · Auto-delivered code`,
  },
  {
    pattern: /^官方直采\s*·\s*([^(（]+?)\s*\(([A-Z]{2,3})\)\s*·\s*面额\s*([\d.,]+\s*-\s*[\d.,]+\s*[A-Z]{2,5})\s*·\s*支付后系统自动发放充值\s*PIN\s*卡密$/,
    replace: (m) => `Official Direct · ${translateRegionToken(m[1])} (${m[2]}) · ${m[3]} · Auto-delivered PIN`,
  },
  {
    pattern: /^官方直采\s*·\s*([^(（]+?)\s*\(([A-Z]{2,3})\)\s*·\s*(\d+)\s*个官方档位\s*\(([A-Z]{2,5})\)\s*·\s*支付后系统自动采购发放兑换码$/,
    replace: (m) => `Official Direct · ${translateRegionToken(m[1])} (${m[2]}) · ${m[3]} Official Tiers (${m[4]}) · Auto-delivered code`,
  },
  {
    pattern: /^官方直采\s*·\s*([^(（]+?)\s*\(([A-Z]{2,3})\)\s*·\s*面额\s*([\d.,]+\s*-\s*[\d.,]+\s*[A-Z]{2,5})\s*·\s*(.+)$/,
    replace: (m, tr) => `Official Direct · ${translateRegionToken(m[1])} (${m[2]}) · ${m[3]} · ${tr(m[4])}`,
  },

  // ChatGPT Self-Redeem Card / iOS Billing Descriptions
  {
    pattern: /^(卡付|IOS全区)充值\s*\$\s*([\d.,]+)\s*\(非零元购\)自动充值，安卓、iOS、网页端通用，下单后自助兑换。?$/,
    replace: (m) =>
      `Official $${m[2]} ${m[1] === "卡付" ? "card" : "iOS global"} top-up (legit billing) · Android, iOS & Web · Self-redeem`,
  },

  // Fixed-Denomination US/Regional Gift Card Short Descriptions
  {
    pattern: /^([A-Za-z0-9 &.+/-]+?)\s+([^\s]+?区)\s+([A-Z]{3})\s*([\d.,]+)\s*礼品卡；具体适用条件须按品牌规则核验$/,
    replace: (m) => `${m[1]} ${translateRegionToken(m[2])} ${m[3]} ${m[4]} Gift Card · Subject to brand & region terms`,
  },
  {
    pattern: /^([^\s]+?区)\s+([A-Z]{3})\s*([\d.,]+)\s*话费充值\s*PIN\s*券；当前缺货，仅供展示，暂不开放购买。?$/,
    replace: (m) => `${translateRegionToken(m[1])} ${m[2]} ${m[3]} Airtime Top-Up PIN · Out of stock (reference only)`,
  },

  // Subcategory Prefixed Auto-Delivery Short Description
  {
    pattern: /^【([^】]+)】\s*自动发货\s*·\s*独享账号$/,
    replace: (m, tr) => `[${tr(m[1])}] Auto Delivery · Dedicated Account`,
  },

  // Gift Card & Airtime Product Titles
  {
    pattern: /^苹果\s*App Store\s*&\s*iTunes\s*礼品卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `Apple App Store & iTunes Gift Card (${translateRegionToken(m[1])})`,
  },
  {
    pattern: /^Google Play\s*礼品卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `Google Play Gift Card (${translateRegionToken(m[1])})`,
  },
  {
    pattern: /^Google Play\s+([^\s]+?区)\s+\$([\d.,]+)\s*礼品卡$/,
    replace: (m) => `Google Play ${translateRegionToken(m[1])} $${m[2]} Gift Card`,
  },
  {
    pattern: /^(Netflix|Steam|Twitch)\s+([^\s]+?区)\s+\$([\d.,]+)\s*礼品卡$/,
    replace: (m) => `${m[1]} ${translateRegionToken(m[2])} $${m[3]} Gift Card`,
  },
  {
    pattern: /^PlayStation\s*\(PSN\)\s*礼品卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `PlayStation (PSN) Gift Card (${translateRegionToken(m[1])})`,
  },
  {
    pattern: /^Xbox\s*Game Pass\s*([A-Za-z]+)\s*会员卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `Xbox Game Pass ${m[1]} Membership (${translateRegionToken(m[2])})`,
  },
  {
    pattern: /^Xbox\s*(?:微软|\/\s*Game Pass)?\s*礼品卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `Xbox Gift Card (${translateRegionToken(m[1])})`,
  },
  {
    pattern: /^Nintendo Switch Online\s*联机会员卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `Nintendo Switch Online Membership (${translateRegionToken(m[1])})`,
  },
  {
    pattern: /^Nintendo eShop\s*(?:任天堂)?\s*(?:充值卡|礼品卡)[（(]([^）)]+)[）)]$/,
    replace: (m) => `Nintendo eShop Card (${translateRegionToken(m[1])})`,
  },
  {
    pattern: /^Amazon Prime\s*会员卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `Amazon Prime Membership (${translateRegionToken(m[1])})`,
  },
  {
    pattern: /^Amazon\s*亚马逊\s*礼品卡[（(]([^）)]+)[）)]$/,
    replace: (m) => {
      const inner = m[1].trim();
      const siteMatch = inner.match(/^(.+?)站\s+([a-z0-9.-]+)$/i);
      if (siteMatch) {
        return `Amazon Gift Card (${translateRegionToken(siteMatch[1])} · ${siteMatch[2]})`;
      }
      return `Amazon Gift Card (${translateRegionToken(inner)})`;
    },
  },
  {
    pattern: /^Airbnb\s*爱彼迎\s*礼品卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `Airbnb Gift Card (${translateRegionToken(m[1])})`,
  },
  {
    pattern: /^Netflix\s*奈飞\s*礼品卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `Netflix Gift Card (${translateRegionToken(m[1])})`,
  },
  {
    pattern: /^Twitch\s*直播平台\s*礼品卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `Twitch Gift Card (${translateRegionToken(m[1])})`,
  },
  {
    pattern: /^Minecraft\s*Java\s*&\s*Bedrock\s*国际版[（(]([^）)]+)[）)]$/,
    replace: (m) => `Minecraft Java & Bedrock Global (${translateRegionToken(m[1])})`,
  },
  {
    pattern: /^Minecraft\s*Java\s*版激活码[（(]([^）)]+)[）)]$/,
    replace: (m) => `Minecraft Java Edition Code (${translateRegionToken(m[1])})`,
  },
  {
    pattern: /^Minecraft\s*Minecoins\s*国际版点数充值卡$/,
    replace: () => "Minecraft Minecoins Global Gift Card",
  },
  {
    pattern: /^Blizzard\s*暴雪战网\s*Battle\.net\s*余额礼品卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `Blizzard Battle.net Balance Card (${m[1].replace(/欧服/, "EU").replace(/美服/, "US")})`,
  },
  {
    pattern: /^Minecraft\s*我的世界点卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `Minecraft Gift Card (${translateRegionToken(m[1])})`,
  },
  {
    pattern: /^(Steam|Netflix|Twitch|Blizzard\s*暴雪战网|Minecraft\s*国际版)\s*(?:礼品卡|充值卡)?\s*[（(]([^）)]+)[）)]$/,
    replace: (m) => {
      const brand = m[1].replace(/暴雪战网/, "Battle.net").replace(/国际版/, "Global").trim();
      const inner = m[2].trim();
      const currencyMatch = inner.match(/^(.+?区)\s+([A-Z]{3})$/);
      const regionLabel = currencyMatch
        ? `${translateRegionToken(currencyMatch[1])} ${currencyMatch[2]}`
        : translateRegionToken(inner);
      return `${brand} Gift Card (${regionLabel})`;
    },
  },
  {
    pattern: /^([A-Za-z0-9 &.+()/ -]+?)\s+([^\s]+?)\s*话费充值卡[（(]PIN\s*卡密[）)]$/,
    replace: (m) => `${m[1].trim()} ${translateRegionToken(m[2])} Airtime Top-Up PIN`,
  },
  {
    pattern: /^([A-Za-z0-9 &.+()/ -]+?)\s+([^\s]+?)\s+([£$€¥][\d.,]+)\s*数字话费充值卡$/,
    replace: (m) => `${m[1].trim()} ${translateRegionToken(m[2])} ${m[3]} Digital Airtime Top-Up`,
  },

  // Telegram Ready / API Accounts (handles optional flag, zero-width chars, vanity label & optional age!)
  {
    pattern: /^\[成品号\]\s*[\u200b-\u200d\ufeff]*([^\s+]+?)\s*(\+\d+)(?:[^\s]*?)\s*(?:短位靓号✨?|靓号✨?)?\s*API链接(?:\s*(.+))?$/,
    replace: (m) => {
      const rawCountry = m[1].replace(/[\u200b-\u200d\ufeff]/g, "").trim();
      const countryOnly = rawCountry.replace(/[\u{1F1E6}-\u{1F1FF}]/gu, "").trim();
      const flag = rawCountry.match(/[\u{1F1E6}-\u{1F1FF}]+/gu)?.join("") ?? "";
      const vanity = /靓号/.test(m[0]) ? " Vanity✨" : "";
      const age = m[3] ? ` · ${translateTgAgeToken(m[3])}` : "";
      return `[Ready TG] ${flag ? `${flag} ` : ""}${translateRegionToken(countryOnly)} ${m[2]}${vanity} API${age}`;
    },
  },

  // Giffgaff & Popular SIM Card Titles
  {
    pattern: /^Giffgaff\s*赠\s*(\d+)\s*英镑\s*·\s*包邮$/,
    replace: (m) => `Giffgaff SIM (+£${m[1]} Credit) · Free Shipping`,
  },
  {
    pattern: /^Giffgaff\s*已激活余额\s*(\d+)\s*英镑\s*·\s*包邮$/,
    replace: (m) => `Giffgaff Pre-Activated (£${m[1]} Balance) · Free Shipping`,
  },
  {
    pattern: /^Giffgaff\s*白卡\s*·\s*包邮$/,
    replace: () => "Giffgaff Blank SIM · Free Shipping",
  },
  {
    pattern: /^([A-Za-z0-9 &.+/-]+?)\s*·\s*包邮$/,
    replace: (m) => `${m[1]} · Free Shipping`,
  },
  {
    pattern: /^¥(\d+)\s*白卡$/,
    replace: (m) => `¥${m[1]} Blank SIM`,
  },
  {
    pattern: /^¥(\d+)\s*赠\s*(\d+)\s*镑$/,
    replace: (m) => `¥${m[1]} (+£${m[2]} Credit)`,
  },
  {
    pattern: /^¥(\d+)\s*已激活$/,
    replace: (m) => `¥${m[1]} Pre-Activated`,
  },

  // Category Descriptions Ending in Auto-Delivery Note
  {
    pattern: /^(.+?)\s*官方直采卡密，多国家地区可选，支付后\s*7×24h\s*自动发码。?$/,
    replace: (m, tr) => `${tr(m[1])} — Official direct codes, multi-region options, 24/7 instant delivery.`,
  },

  // Generic Product Title Trailing Shipping Suffix
  {
    pattern: /^(.+?)\s*·\s*包邮$/,
    replace: (m, tr) => `${tr(m[1])} · Free Shipping`,
  },
  {
    pattern: /^(.+?)\s*·\s*到付$/,
    replace: (m, tr) => `${tr(m[1])} · Collect Shipping`,
  },

  // Dynamic duration / year / age / counts inside product titles & SKUs
  {
    pattern: /^(.+?)，下单后系统自动发货。请在收到账号\/卡密后第一时间核验。?$/,
    replace: (m, tr) => `${tr(m[1])} — Instant auto-delivery. Verify immediately upon receipt.`,
  },
  {
    pattern: /^(.+?)\s+自动发货商品，下单支付后在我的订单查看卡密。?$/,
    replace: (m, tr) => `${tr(m[1])} — Auto-delivery; view credentials in My Orders after checkout.`,
  },
];

/**
 * Safe multi-character catalog phrase replacements (sorted longest-first at runtime).
 * STRICT RULE: ZERO single-character CJK catch-all replacements so Chinese words
 * are NEVER mangled mid-word!
 */
export const CATALOG_PHRASE_PAIRS: ReadonlyArray<[string, string]> = [
  // Multi-word product / warranty / fulfillment phrases
  ["下单后系统自动发货。请在收到账号/卡密后第一时间核验。", "Instant auto-delivery. Please verify right upon receipt."],
  ["自动发货商品，下单支付后在我的订单查看卡密。", "Auto-delivery item — view code in My Orders after payment."],
  ["系统自动直采发放，下单后自动发货", "Auto-sourced & instant delivery"],
  ["支付后系统自动采购发放兑换码", "Auto-delivered code after payment"],
  ["支付后系统自动发放充值 PIN 卡密", "Auto-delivered PIN after payment"],
  ["注册时间一年以上 · 已开通iCloud", "Aged 1+ Yr · iCloud Enabled"],
  ["(注册时间一年以上)", "(Aged 1+ Year)"],
  ["（注册时间一年以上）", "(Aged 1+ Year)"],
  ["(注册时间半年以上)", "(Aged 6+ Months)"],
  ["（注册时间半年以上）", "(Aged 6+ Months)"],
  ["(已养号一周以上)", "(Aged 7+ Days)"],
  ["（已养号一周以上）", "(Aged 7+ Days)"],
  ["已启用 IMAP/POP3", "IMAP/POP3 Enabled"],
  ["包含 OAuth2令牌", "OAuth2 Token Included"],
  ["开通POP3/SMTP/IMAP", "POP3/SMTP/IMAP Enabled"],
  ["已通过282申诉验证", "Passed 282 Appeal"],
  ["通过282验证", "Passed 282 Verify"],
  ["已通过282检测", "Passed 282 Check"],
  ["已通过282验证", "Passed 282 Verify"],
  ["过282验证", "Passed 282 Verify"],
  ["已通过手机养号检测", "Passed Phone Warm-Up"],
  ["已接收BM商务管理平台", "BM Included"],
  ["已接收主页", "Page Included"],
  ["已开启2FA双重验证", "2FA Enabled"],
  ["未开启2FA双重验证", "No 2FA"],
  ["2FA已开启", "2FA Enabled"],
  ["2FA开启", "2FA Enabled"],
  ["已开启2FA", "2FA Enabled"],
  ["已开通2FA", "2FA Enabled"],
  ["未开启2FA", "No 2FA"],
  ["开启2FA", "2FA Enabled"],
  ["已启用 2FA", "2FA Enabled"],
  ["已通过 @hotmail.com/outlook.com 邮箱验证，邮箱包含在内。", "Verified with Hotmail/Outlook (email included). "],
  ["登录密码把第一个字母改成大写", "Capitalize 1st letter of password"],
  ["完整头像及个人资料", "Full Avatar & Profile"],
  ["适用广告投放", "Ad-Ready"],
  ["可用于广告", "Ad-Ready"],
  ["干净广告", "Clean Ads"],
  ["只保证购买时存活", "Live at Purchase Only"],
  ["预先创建1个主页", "1 Page Pre-Created"],
  ["安卓设备注册", "Android Reg."],
  ["稳定性强", "High Stability"],
  ["真实账户", "Real Account"],
  ["已过韩服19+年龄认证", "KR 19+ Age Verified"],
  ["已购 Quantumult X", "Quantumult X Included"],
  ["已购 Loon", "Loon Included"],
  ["已购 Stash", "Stash Included"],
  ["含密保", "With Security Q&A"],
  ["首次可注册/换绑专用", "First-Time Reg. / Rebind Ready"],
  ["随机ip", "Random IP"],
  ["个别使用痕迹", "Light Usage History"],
  ["强推", "Top Pick"],
  ["高质量", "High Quality"],
  ["广告账户干净", "Clean Ad Account"],
  ["老广告账户", "Aged Ad Account"],
  ["支持直播功能", "Live Streaming Enabled"],
  ["随机姓名", "Random Name"],
  ["历史帖子", " Past Posts"],
  ["无邮箱", "No Email"],
  ["好友数量随机", "Random Friends"],
  ["稳定邮箱", "Stable Email"],
  ["带辅助邮箱", "With Recovery Email"],
  ["主页账号", "Page Account"],
  ["物联网流量卡", "IoT Data SIM"],
  ["全球多国上网卡", "Global Multi-Country Data SIM"],
  ["年卡预付卡", "Annual Prepaid SIM"],
  ["已回国月卡", "Returned 30d SIM"],
  ["一次性流量卡", "One-Time Data SIM"],
  ["纯上网卡", "Data-Only SIM"],
  ["纯数据卡", "Data-Only SIM"],
  ["无短信", "No SMS"],
  ["后限384k", "384kbps After Cap"],
  ["用完限速", "Throttled After Cap"],
  ["多档", " Multi-Tier"],
  ["英国IP", "UK IP"],
  ["香港联通", "China Unicom HK"],
  ["1个Hotmail可信邮箱", "1 Trusted Hotmail"],
  ["Hotmail可信邮箱", "Trusted Hotmail"],
  ["SMS验证", "SMS Verified"],
  ["Cookie号", "Cookie Account"],
  ["手机号", "Phone Account"],
  ["含HK$", "Incl. HK$"],
  ["已养号", "Warmed "],
  ["手机注册", "Phone Reg."],
  ["邮箱注册", "Email Reg."],
  ["已验证", "Verified"],
  ["粉丝", " Followers"],
  ["2025年11月注册", "Reg. Nov 2025"],
  ["2025年注册", "Reg. 2025"],
  ["2010年注册", "Reg. 2010"],
  ["2009年-2020年", "2009–2020 "],
  ["2022年", "2022"],
  ["2024年涨粉", "Grown 2024"],
  ["21年-23年", "2021–2023 "],
  ["保号预付卡", "Number-Keep SIM"],
  ["半年预付卡", "180d Prepaid SIM"],
  ["注册收码卡", "Verification SMS SIM"],
  ["选号注册卡", "Custom-Number SIM"],
  ["纯流量年卡", "Annual Data-Only SIM"],
  ["未激活版", "(Unactivated)"],
  ["自行激活", "Self-Activate"],
  ["客服代激活", "Support-Activated"],
  ["无月租", "$0 Monthly Fee"],
  ["每月1GB", "1GB/mo"],
  ["50GB数据", "50GB Data"],
  ["赠500MB", "+500MB Bonus"],
  ["蓝卡", "Blue SIM"],
  ["面值", " Balance"],
  ["储值额", " Credit"],
  ["余额", " Balance"],
  ["可选3年包", "Optional 3-Yr Pack"],
  ["充HK$20延365天", "Top Up HK$20 for 365d"],
  ["内地及香港", "CN & HK "],
  ["内地香港", "CN & HK "],
  ["四地", "4-Region "],
  ["和记", "3HK"],
  ["吱游卡", "Zhiyou SIM"],
  ["吱鹿联通", "Zhilu Unicom"],
  ["吱鹿移动", "Zhilu CMHK"],
  ["中港通", "ZhongGangTong"],
  ["中国", "China"],
  ["个月号", "-Month Account"],
  ["1个Hotmail", "1 Hotmail"],
  ["约1-5条", "~1–5 "],
  ["好友30+", "30+ Friends"],
  ["API注册账号", "API Reg."],
  ["2023注册", "Reg. 2023 "],
  ["已开通iCloud", "iCloud Enabled"],
  ["已开iCloud", "iCloud Enabled"],
  ["已购小火箭", "Shadowrocket Included"],
  ["带女性头像", "Female Avatar"],
  ["女性账号", "Female Profile"],
  ["外国姓名账号", "Foreign Name Account"],
  ["顶级原生态", "Premium Native"],
  ["可信Hotmail邮箱", "Trusted Hotmail"],
  ["可信Hotmail", "Trusted Hotmail"],
  ["Hotmail邮箱失效", "Hotmail Expired"],
  ["Hotmail邮箱", "Hotmail"],
  ["Hotmail验证", "Hotmail Verified"],
  ["Gmail邮箱已验证", "Gmail Verified"],
  ["域名邮箱已验证", "Domain Email Verified"],
  ["邮箱域名已验证", "Domain Email Verified"],
  ["微软邮箱注册", "Outlook Registered"],
  ["邮箱接收验证码", "Email OTP Ready"],
  ["已通过手机号验证", "Phone Verified"],
  ["已绑定邮箱", "Email Linked"],
  ["已邮箱验证", "Email Verified"],
  ["邮箱和手机号码验证", "Email & Phone Verified"],
  ["过手机验证", "Phone Verified"],
  ["手机验证", "Phone Verified"],
  ["邮箱验证", "Email Verified"],
  ["无绑定手机号", "No Phone Linked"],
  ["手机号注册", "Phone Registered"],
  ["手机绑定", "Phone Linked"],
  ["关联有Instagram", "Linked with Instagram"],
  ["带随机粉丝", "Random Followers"],
  ["有头像有贴", "With Avatar & Posts"],
  ["带头像", "With Avatar"],
  ["带帖子", "With Posts"],
  ["带粉丝", "With Followers"],
  ["带2FA", "2FA"],
  ["带2fa", "2FA"],
  ["无2FA", "No 2FA"],
  ["有推文", "With Tweets"],
  ["无头像/封面", "No Avatar/Cover"],
  ["仅Cookies登", "Cookies Login Only"],
  ["克隆账号", "Cloned Account"],
  ["优质账号", "Quality Account"],
  ["养号账号", "Warmed Account"],
  ["混合账号", "Mixed Account"],
  ["真人号", "Real Profile"],
  ["新养号", "Newly Warmed"],
  ["稳定性高", "High Stability"],
  ["手动注册", "Manual Reg."],
  ["随机国家", "Random Country"],
  ["随机IP", "Random IP"],
  ["全球IP", "Global IP"],
  ["可选月份", "Selectable Age"],
  ["中文名", "Chinese Name"],
  ["韩国名字", "Korean Name"],
  ["美国姓名账号", "US Name Account"],
  ["适用于TUT流程", "TUT Compatible"],
  ["满年老白号千粉", "1Yr+ Aged 1K Followers"],
  ["满年白号", "1Yr+ Fresh Account"],
  ["老千粉号", "Aged 1K+ Followers"],
  ["千粉号", "1K+ Followers"],
  ["部分带2FA", "Some with 2FA"],
  ["不包开橱窗", "No Shop Guarantee"],
  ["邮箱号", "Email Account"],
  ["后缀", " Suffix"],
  ["UID以", "UID "],
  ["开头", "x"],
  ["好友随机", "Random Friends"],
  ["个好友", " Friends"],
  ["好友", " Friends"],
  ["条帖子", " Posts"],
  ["帖子", " Posts"],
  ["条作品", " Videos"],
  ["作品", " Videos"],
  ["年龄：", "Age: "],
  ["注册国家/地区：", "Region: "],
  ["注册约", "Reg. ~"],
  ["注册超", "Aged >"],
  ["注册时间", "Reg. "],
  ["注册", "Reg. "],
  ["年份", ""],
  ["30天质保", "30d Warranty"],
  ["48小时内人工发货", "Manual Delivery 48h"],
  ["24小时内发货", "Delivered 24h"],
  ["24H内发货", "Delivered 24h"],
  ["下单预约", "Pre-Order"],
  ["首登质保", "First-Login Warranty"],
  ["质保首次登录", "First-Login Warranty"],
  ["质保订阅", "Warranty Plan"],
  ["掉订阅无质保", "No Drop Warranty"],
  ["介意勿下单", "Buy Only If Accepted"],
  ["介意勿拍", "No Refund If Dropped"],
  ["售出不退", "Non-Refundable"],
  ["不含人工协助", "No Manual Support"],
  ["正价渠道", "Official Billing"],
  ["订阅卡密充值", "Subscription Top-Up"],
  ["无兑换站", "No Relay"],
  ["下单前联系客服", "Contact Support First"],
  ["中国电信香港", "China Telecom HK"],
  ["中国电信", "China Telecom"],
  ["中国移动香港", "China Mobile HK"],
  ["中国联通", "China Unicom"],
  ["大众电讯", "CMHK / Peoples"],
  ["数码通", "SmarTone"],
  ["飞越动力", "Roaming Power"],
  ["香港和记", "3HK"],
  ["鸭聊佳", "CMHK Kabayan/Duck"],
  ["国际万能卡", "Global Multi-SIM"],
  ["中港澳台", "CN/HK/MO/TW"],
  ["中港澳", "CN/HK/MO"],
  ["中国内地及澳门", "Mainland CN & Macau"],
  ["东亚六地", "6 East Asia Regions"],
  ["大湾区", "Greater Bay Area"],
  ["中澳", "CN & Macau"],
  ["中港", "CN & HK"],
  ["港澳一卡多行", "HK/MO Multi-Region"],
  ["已回国半年卡", "Returned 180d SIM"],
  ["已回国年卡", "Returned 365d SIM"],
  ["全港通", "HK All-Access"],
  ["全球13国", "13 Countries"],
  ["全球9国", "9 Countries"],
  ["无限数据年卡", "Unlimited Annual Data SIM"],
  ["高速数据年卡", "High-Speed Annual Data SIM"],
  ["双网数据年卡", "Dual-Network Annual Data SIM"],
  ["数据年卡", "Annual Data SIM"],
  ["高速数据卡", "High-Speed Data SIM"],
  ["数据卡", "Data SIM"],
  ["上网卡", "Data SIM"],
  ["储值卡", "Prepaid SIM"],
  ["预付卡", "Prepaid SIM"],
  ["注册卡", "Verification SIM"],
  ["短信卡", "SMS SIM"],
  ["红白短信卡", "Red/White SMS SIM"],
  ["橙卡包激活版", "Orange SIM (Activated)"],
  ["橙卡", "Orange SIM"],
  ["免Wi-Fi通话", "No Wi-Fi Calling Needed"],
  ["保号收码", "Number Keep & SMS"],
  ["零月租", "0 Monthly Fee"],
  ["多规格可选", "Multiple Options"],
  ["带香港号", "With +852 Number"],
  ["含首月", "Incl. 1st Month "],
  ["含1GB内地数据", "Incl. 1GB CN Data"],
  ["大陆流量", "CN Data"],
  ["本地", "Local "],
  ["漫游", "Roaming "],
  ["语音数据卡", "Voice & Data SIM"],
  ["全新本地", "Brand-New Local "],
  ["合作网", " Partner Network"],
  ["网络", " Network"],
  ["虚拟网络", "MVNO "],
  ["成品注册卡", "Ready SIM"],
  ["话费充值卡", "Airtime Top-Up"],
  ["数字话费充值卡", "Digital Airtime"],
  ["充值卡", "Top-Up Card"],
  ["礼品卡", "Gift Card"],
  ["包邮", "Free Shipping"],
  ["到付", "Collect Shipping"],
  ["180天", "180d"],
  ["365天", "365d"],
  ["365日", "365d"],
  ["395天", "395d"],
  ["730天", "730d"],
  ["90天", "90d"],
  ["90日", "90d"],
  ["60日", "60d"],
  ["30日", "30d"],
  ["15日", "15d"],
  ["180日", "180d"],
  ["两年", "2-Year "],
  ["3个月", "3-Month "],
  ["4个月", "4-Month "],
  ["6个月", "6-Month "],
  ["15个月", "15-Month "],
  ["12+个月", "12+ Months"],
  ["1个月号", "1-Month Account"],
  ["个月的账号", "-Month Account"],
  ["个月账号", "-Month Account"],
  ["个月以上", "+ Months"],
  ["7天新号", "7-Day New Account"],
  ["1年老号", "1-Yr Aged"],
  ["1年号", "1-Yr Account"],
  ["精养5年+", "Aged 5+ Yrs"],
  ["精养3年+", "Aged 3+ Yrs"],
  ["精养2年+", "Aged 2+ Yrs"],
  ["精养1年+", "Aged 1+ Yr"],
  ["1年+", "1+ Yr"],
  ["白号", "Fresh Account"],
  ["老号", "Aged"],
  ["新号", "Fresh"],
  ["账号", "Account"],
  ["微软邮箱", "Outlook"],
  ["谷歌邮箱", "Gmail"],
  ["邮箱", "Email"],
  // Country/region names (sorted longest-first below)
  ...Object.entries(COUNTRY_NAME_EN).sort((a, b) => b[0].length - a[0].length),
];
