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
  "TG飞机成品号 ｢0–30天｣": "TG Ready Accounts (0–30d)",
  "TG飞机成品号 ｢0-30天｣": "TG Ready Accounts (0–30d)",
  "【TG飞机成品号 ｢0–30天｣】自动发货 · 独享账号": "[TG Ready Accounts (0–30d)] Instant Auto-Delivery · Dedicated Account",
  "多区可选": "Multi-Region",
  "免绑外卡": "No Foreign Card",
  "三站余额转出": "Cross-Site Transfer",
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
  "(卡付) ChatGPT PRO 10x(质保订阅)": "(Card Billing) ChatGPT Pro 10x (Warranty Plan)",
  "(卡付) ChatGPT PRO 50x(质保订阅)": "(Card Billing) ChatGPT Pro 50x (Warranty Plan)",
  "ChatGpt 白号 微软邮箱 2FA Codex已接码": "ChatGPT Fresh Account | Outlook | 2FA | Codex SMS Verified",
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
  "通过正规 Apple iOS 正价官方渠道为个人 Google/Gemini 账号开通 Gemini Plus 订阅，30天质保，无第三方兑换站，下单后48小时内由人工客服对接完成发货。要求账号未充过0元购且当前无生效订阅（不可覆盖充值）。":
    "Activate Gemini Plus on your personal Google/Gemini account via official Apple iOS billing. 30-day warranty, no third-party portal, manual 1-on-1 fulfillment within 48h. Account must have no prior $0 promo and no active subscription (no overwrite).",
  "通过正规 Apple iOS 正价官方渠道为个人 Google/Gemini 账号开通 Gemini Pro 订阅，30天质保，无第三方兑换站，下单后48小时内由人工客服对接完成发货。要求账号未充过0元购且当前无生效订阅（不可覆盖充值）。":
    "Activate Gemini Pro on your personal Google/Gemini account via official Apple iOS billing. 30-day warranty, no third-party portal, manual 1-on-1 fulfillment within 48h. Account must have no prior $0 promo and no active subscription (no overwrite).",
  "通过正规 Apple iOS 正价官方渠道为个人 Google/Gemini 账号开通 Gemini Ultra X5 旗舰高配订阅，30天质保，无第三方兑换站，下单后48小时内由人工客服对接完成发货。要求账号未充过0元购且当前无生效订阅（不可覆盖充值）。":
    "Activate Gemini Ultra X5 high-quota tier on your personal Google/Gemini account via official Apple iOS billing. 30-day warranty, no third-party portal, manual 1-on-1 fulfillment within 48h. Account must have no prior $0 promo and no active subscription (no overwrite).",
  "通过正规 Apple iOS 正价官方渠道为个人 Google/Gemini 账号开通 Gemini Ultra X20 顶配超大额度订阅，30天质保，无第三方兑换站，下单后48小时内由人工客服对接完成发货。要求账号未充过0元购且当前无生效订阅（不可覆盖充值）。":
    "Activate Gemini Ultra X20 max-quota tier on your personal Google/Gemini account via official Apple iOS billing. 30-day warranty, no third-party portal, manual 1-on-1 fulfillment within 48h. Account must have no prior $0 promo and no active subscription (no overwrite).",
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
  "【微软邮箱号】 指定国家邮箱 · 系统自动直发，下单后自动发货":
    "[Outlook] Country-specific Outlook · Auto-sourced & instant delivery",
  "【指定国家邮箱】 指定国家邮箱 · 系统自动直发，下单后自动发货":
    "[Country Mail] Country-specific mailbox · Auto-sourced & instant delivery",
  "Twitter推特-混合账号 · 系统自动直发，下单后自动发货":
    "Mixed X / Twitter Accounts · Auto-sourced & instant delivery",
  "Threads · 系统自动直发，下单后自动发货":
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
  "Facebook脸书 混合账号 · 系统自动直发，下单后自动发货":
    "Mixed Facebook Accounts · Auto-sourced & instant delivery",
  "FB 地区号 · 系统自动直发，下单后自动发货":
    "Regional Facebook Accounts · Auto-sourced & instant delivery",
  "Twitter推特-指定国家 · 系统自动直发，下单后自动发货":
    "Country-Specific X / Twitter Accounts · Auto-sourced & instant delivery",
  "英国区 GBP 10 话费充值 PIN 券；付款后自动交付数字兑换码。":
    "UK GBP 10 Airtime Top-Up PIN · Auto-delivered code after checkout.",
  "【微软邮箱号】微软官方 Outlook / Hotmail 邮箱成品账号，支持网页端及客户端直登收发邮件":
    "[Outlook] Official Microsoft Outlook / Hotmail ready account · Supports Web & email clients",
  "微软官方 Outlook / Hotmail 邮箱成品账号，支持网页端及客户端直登收发邮件":
    "Official Microsoft Outlook / Hotmail ready account · Supports Web & email clients",

  // Remaining SIM & eSIM Short Descriptions across full 1317-product catalog
  "免实名多国漫游纯流量物联网实体卡，无手机号不支持短信和通话，覆盖中港澳台日韩新马泰越印尼柬埔寨阿联酋13地，即插即用最长365天，快递到付。":
    "No-KYC 13-region Asia/UAE IoT data-only SIM · No voice/SMS · Plug & play up to 365d · Collect shipping.",
  "免实名多国漫游纯流量物联网eSIM，无手机号不支持短信与通话，覆盖中港澳台日韩新马泰越印尼柬埔寨阿联酋13地，最长365天，邮箱发码免邮。":
    "No-KYC 13-region Asia/UAE IoT data-only eSIM · No voice/SMS · Up to 365d · Instant email QR delivery.",
  "意大利 1Mobile 原生实体注册卡，依托 Vodafone 意大利网络，自带约 300 天超长有效期，仅收短信免实名，支持 App 管理，快递到付。":
    "Italy 1Mobile native SIM (Vodafone IT) · ~300d validity · SMS-only, no KYC · App management · Collect shipping.",
  "意大利 OPTIMA Italia 原生实体年卡，支持 4G/5G 网络，插卡自动激活享 1 年有效期，已实测免费接收短信，适合长期接码备用，快递到付。":
    "Italy OPTIMA Italia native 1-year SIM (4G/5G) · Auto-activates · Verified free SMS receive · Collect shipping.",
  "新西兰 One NZ 原生实体卡【已激活·到手免充值】，自带 2~4 年超长有效期，0月租国内免费收短信，可续期。":
    "New Zealand One NZ native SIM (Pre-Activated) · 2–4 yr validity · $0/mo · Free SMS roaming · Renewable.",
  "英国 +44 中国电信 CTExcel 已回国半年实体卡，含 30GB 中国大陆漫游流量与英国号码，免配置直连常用国际应用，最长 180 天有效，性价比突出，快递到付。":
    "UK +44 CTExcel Returned 180d physical SIM · 30GB CN roaming + UK number · Direct global access · Collect shipping.",
  "英国 +44 CTExcel 已回国年卡实体版，含 50GB 大陆漫游流量与英国号，最长 365 天有效，免设置直连海外应用免费收短信，快递到付。":
    "UK +44 CTExcel Returned 365d physical SIM · 50GB CN roaming + UK number · Free SMS · Collect shipping.",
  "英国 +44 CTExcel 已回国 30 天多档实体卡，15/30/50/300GB 四档大陆流量配英国号，插卡直连海外应用免费收短信，快递到付。":
    "UK +44 CTExcel Returned 30d physical SIM · 15/30/50/300GB CN data + UK number · Free SMS · Collect shipping.",
  "英国 +44 CMLink 60GB 一次性实体卡，EE 5G/4G 网络英国 IP，含英国号，到手约 300-350 天有效不可续订，快递到付。":
    "UK +44 CMLink 60GB one-time SIM (EE 5G/4G, UK IP) · UK number · ~300–350d · Collect shipping.",
  "英国 +44 中国电信 CTExcel 已回国半年 eSIM 版，含 50GB 大陆漫游流量与英国号码，最长 180 天有效，扫码即用直连常用海外应用，邮箱发码免邮寄。":
    "UK +44 CTExcel Returned 180d 50GB eSIM · UK number · Instant email QR delivery.",
  "英国 +44 中国电信 CTExcel 已回国年卡 eSIM 版，含 50GB 大陆漫游流量与英国号码，最长 365 天有效，扫码免设置直连常用国际应用，邮箱发码免邮寄。":
    "UK +44 CTExcel Returned 365d 50GB eSIM · UK number · Instant email QR delivery.",
  "英国 +44 CTExcel 已回国 30 天多档 eSIM，15/30/50/300GB 四档大陆流量配英国号，扫码直连海外应用，邮箱发码免邮。":
    "UK +44 CTExcel Returned 30d eSIM · 15/30/50/300GB CN data + UK number · Instant email QR delivery.",
  "香港联通5G/4G中澳365天纯上网卡，含25GB内地及澳门高速流量，免实名插卡自动激活，无号码无语音不可续期，实体卡快递到付。":
    "China Unicom HK 365d data-only SIM · 25GB CN/Macau 5G/4G · No KYC, auto-activates · Collect shipping.",
  "香港大众电讯中澳365天年卡，含10GB内地与澳门共用高速流量，附+852香港号免费收短信，内地接入联通信号，暂免实名，实体卡快递到付。":
    "HK Peoples 365d SIM · 10GB CN/Macau data + +852 SMS receive · No KYC · Collect shipping.",
  "中国移动香港鸭聊佳90天短期中澳卡，含15GB 5G/4G高速流量，配+852号码仅收短信，免实名插卡即用，不支持充值续期，实体卡快递到付。":
    "CMHK 90d CN/Macau SIM · 15GB 5G/4G data + +852 SMS receive · Plug & play · Collect shipping.",
  "香港联通CUNIQ半年大流量纯上网卡，含100GB中国内地与澳门通用高速流量，180天有效，免实名插卡即用，无需充值，实体卡快递到付。":
    "China Unicom HK CUNIQ 180d SIM · 100GB CN/Macau data · No KYC, plug & play · Collect shipping.",
  "中国移动香港鸭聊佳180天中澳数据卡，含30GB 5G/4G高速流量与热点共享，免实名插卡即用，免费收短信无语音，可续订延长，实体卡快递到付。":
    "CMHK 180d CN/Macau SIM · 30GB 5G/4G + hotspot · Free SMS · Renewable · Collect shipping.",
  "中国移动香港鸭聊佳365天中澳年卡，含15GB 5G/4G高速流量，配+852香港号免费收短信，内地免实名支持热点，支持充值续订，实体卡快递到付。":
    "CMHK 365d CN/Macau SIM · 15GB 5G/4G + +852 SMS · Hotspot · Renewable · Collect shipping.",
  "香港大众电讯中澳365天纯流量年卡，含21GB内地澳门高速流量用完限速384kbps续用，免实名插卡即用，不支持收发短信与语音，实体卡快递到付。":
    "HK Peoples 365d data-only SIM · 21GB CN/Macau + 384kbps unlimited · No voice/SMS · Collect shipping.",
  "香港大众电讯中澳365天年卡，含20GB内地澳门高速流量用完降速128kbps续用，附+852香港号免费收验证码，免实名无语音，实体卡快递到付。":
    "HK Peoples 365d SIM · 20GB CN/Macau + 128kbps unlimited · +852 SMS receive · Collect shipping.",
  "中国联通香港 180 日中澳上网卡，含 21GB 5G/4G 流量（限量赠 3GB），免实名即插即用，到期 30 日内可充 HK$200 续期，实体卡快递到付。":
    "China Unicom HK 180d SIM · 21GB (+3GB bonus) CN/Macau data · Renewable · Collect shipping.",
  "美国 +1 LycaMobile 三合一实体卡，已含首月 $19 套餐，升级 AT&T 网络，大陆开 Wi-Fi Calling 享多国语短，快递到付。":
    "US +1 LycaMobile 3-in-1 SIM (AT&T) · Incl. 1st mo $19 · Wi-Fi Calling voice/SMS · Collect shipping.",
  "中国联通亚太 14 地 365 天年卡，含 15GB 5G/4G 高速流量，用完限速不低于 256kbps 无限用，最后启用日 2026/12/31，实体卡快递到付。":
    "China Unicom 14-Region APAC 365d SIM · 15GB 5G/4G + 256kbps unlimited · Collect shipping.",
  "Lucky2 中港澳台 365 天百 G 高速纯数据年卡，含 120GB 漫游高速+10GB 香港本地，最高 200Mbps 支持热点，用尽即停无语音短信，快递到付。":
    "Lucky2 365d 130GB data-only SIM · 120GB CN/HK/MO/TW + 10GB HK (up to 200Mbps) · Collect shipping.",
  "香港和记合作 RoamFree 365 日 33GB 大流量年卡，免实名插卡自动激活，大陆直连香港 IP 且支持联通/电信切换，带香港号收短信，快递到付。":
    "HK 3HK RoamFree 365d 33GB SIM · Native HK IP · Dual-network + +852 SMS · Collect shipping.",
  "香港飞越动力全球 40 国 365 日数据年卡，含 18GB 高速流量用尽降速至 512kbps 无限用，覆盖亚欧美澳主流目的地，插卡开漫游即用，快递到付。":
    "HK Roaming Power 40-Country 365d SIM · 18GB + 512kbps unlimited · Global roaming · Collect shipping.",
  "吱鹿电信合作香港注册上网实体卡，提供 30/180/365 天共 10 档丰富规格（最高 300GB），均带 +852 香港号收短信并依托香港网络，快递到付。":
    "Zhilu Telecom HK SIM · 10 plans (30d–365d, up to 300GB) · +852 SMS & HK routing · Collect shipping.",
  "吱鹿电信合作香港注册上网 eSIM，提供 30/180/365 天共 10 档规格（最高 300GB），均带 +852 香港号收短信并依托香港网络，邮箱发码免邮。":
    "Zhilu Telecom HK eSIM · 10 plans (30d–365d, up to 300GB) · +852 SMS & HK routing · Email QR delivery.",
  "美国 +1 TOP-X 语音短信卡，T-Mobile/AT&T 网络免实名，提供 100分+100短信与无限语短两档，不含流量，快递到付。":
    "US +1 TOP-X Voice/SMS SIM (T-Mobile/AT&T) · 100 mins/SMS or Unlimited plans · No data · Collect shipping.",
  "Lucky2 全球 46 国 365 天纯数据年卡，含 15GB 漫游高速（用完限速 384kbps 无限）+香港本地 5GB，支持热点，无语音短信，实体卡快递到付。":
    "Lucky2 46-Country 365d data SIM · 15GB global + 5GB HK (+384kbps unlimited) · Hotspot · Collect shipping.",
  "香港 CSL 旗下 Kumusta Ka 预付储值卡，自带 +852 号码、90 天效期可充值延期，系统语言非中文，支持香港多档套餐与 IDD 拨打，快递到付。":
    "HK CSL Kumusta Ka 90d prepaid SIM · +852 number · Renewable · English/non-CN UI · Collect shipping.",
  "中国电信香港 365 日两地数据年卡，18GB/30GB/60GB 三档可选并赠 3~10GB 澳门流量，香港 IP 且已提前在港激活，港内用需实名，快递到付。":
    "China Telecom HK 365d SIM · 18/30/60GB + 3–10GB Macau bonus · Pre-activated HK IP · Collect shipping.",
  "香港 3HK 和记国际万能卡 eSIM，含 20GB 中港澳台共享流量、2000 分钟香港通话与 HK$20 储值额，395 天效期支持微信支付宝充值续期，免邮。":
    "HK 3HK 395d Global Multi-SIM eSIM · 20GB CN/HK/MO/TW + 2000 HK mins + HK$20 credit · Email QR delivery.",
  "吱鹿移动合作香港注册上网 eSIM，提供 30 天至 365 天共 5 档流量规格可选，均带 +852 香港号收短信并依托香港网络，邮箱发码免邮。":
    "Zhilu CMHK eSIM · 5 plans (30d–365d) · +852 SMS & HK routing · Instant email QR delivery.",
  "吱鹿联通合作香港注册上网 eSIM，提供 30/90/180/365 天共 6 档规格（最高 100GB），均带 +852 香港号收短信并依托香港网络，邮箱发码免邮。":
    "Zhilu Unicom HK eSIM · 6 plans (30d–365d, up to 100GB) · +852 SMS & HK routing · Email QR delivery.",
  "英国 +44 Lebara 实体卡，Vodafone 网络免实名，零月租且大陆免费收短信，支持 Wi-Fi Calling 与欧盟漫游，快递到付。":
    "UK +44 Lebara SIM (Vodafone) · $0/mo, no KYC · Free SMS, Wi-Fi Calling & EU roaming · Collect shipping.",
  "英国 +44 中国电信 CTExcel 已回国半年实体卡，含 50GB 中国大陆漫游流量与英国号码，直连常用海外应用，最长 180 天有效且免设置插卡即用，快递到付发货。":
    "UK +44 CTExcel Returned 180d 50GB physical SIM · UK number · Plug & play · Collect shipping.",
  "英国 +44 CMLink 一次性实体卡，EE 5G/4G 网络，含 48GB 大陆漫游（英国IP）与英国号，免激活插卡即用不可续，快递到付。":
    "UK +44 CMLink 48GB one-time SIM (EE 5G/4G, UK IP) · Plug & play · Collect shipping.",
  "美国 +1 Z&M 实体注册预付卡，依托美国主流 4G/5G 网络，免实名登记，中国大陆支持收短信，后续最低 $6/30天续订保号，不含大陆通话与上网，快递到付。":
    "US +1 Z&M verification SIM · No KYC · SMS roaming · Renew from $6/30d · Collect shipping.",
  "美国 +1 白T 实体卡，T-Mobile 原生美号，含 100 分通话与 100 短信，不含流量，续费约 ¥69/月，客服代激活，快递到付。":
    "US +1 T-Mobile Native White SIM · 100 mins + 100 SMS · Support-activated · Collect shipping.",
  "美国 +1 Lyca Mobile 无限语短 eSIM，升级 AT&T 网络，含无限通话短信，续费参考 ¥179/月，须美代理与 Wi-Fi 通话，邮箱免邮。":
    "US +1 LycaMobile Unlimited Talk/Text eSIM (AT&T) · Requires US proxy & Wi-Fi Calling · Email QR.",
  "美国 +1 Boom Mobile 预付 eSIM，T-Mobile/Verizon 网络免实名，30 天 100/1500 短信及无限语短三档，邮箱发码免邮。":
    "US +1 Boom Mobile prepaid eSIM (T-Mobile/Verizon) · 30d SMS/unlimited tiers · Email QR delivery.",
  "美国原生纯流量实体卡，15GB/20GB年卡及50GB半年卡三档，主打住宅级美IP免设置可续费，无号码不能收短信，快递到付。":
    "Native US residential-IP data-only SIM · 15/20GB (1yr) or 50GB (6m) · Renewable · Collect shipping.",
  "美国原生纯流量 eSIM，15GB/20GB年卡及50GB半年卡三档，住宅级美IP扫码即用可续费，无号码不能收短信，邮箱发码免邮。":
    "Native US residential-IP data-only eSIM · 15/20GB (1yr) or 50GB (6m) · Instant email QR.",
  "美国 +1 ENC Mobile 实体预付卡，含无限语音通话与无限短信，免实名收到联系客服开通，大陆须用支持 Wi-Fi 通话设备（推荐 iPhone），快递到付发货。":
    "US +1 ENC Mobile prepaid SIM · Unlimited talk & text · Wi-Fi Calling device required · Collect shipping.",
  "西班牙 +34 LycaMobile 实体预付卡，含至少 6 个月有效号码使用权，免复杂激活插卡即用且已测可正常收短信，须手动选中国移动网络，快递到付发货。":
    "Spain +34 LycaMobile SIM · 6m+ validity · Plug & play verified SMS receive · Collect shipping.",
  "中国澳门+853中国电信大湾区预付实体卡，零月租支持一卡双号及中港澳三地通用流量包，三地免费收短信，每180天充MOP50保号；须赴澳门连网激活，快递到付。":
    "Macau +853 China Telecom GBA SIM · $0/mo · Free CN/HK/MO SMS · Top up MOP50/180d · Collect shipping.",
  "美国 +1 Verizon 特供版实体卡，全美 4G/5G 覆盖，每 30 天含 5GB 漫游数据，语短须开 Wi-Fi Calling，可续期，快递到付。":
    "US +1 Verizon Special SIM · 5GB/30d roaming data · Wi-Fi Calling voice/SMS · Renewable · Collect shipping.",
  "美国 +1 NCK 实体卡，T-Mobile 合作网，提供纯短信至无限语短三档，不含流量，须开 Wi-Fi 通话并联系客服激活，快递到付。":
    "US +1 NCK SIM (T-Mobile) · SMS to unlimited talk/text tiers · Wi-Fi Calling · Collect shipping.",
  "美国 +1 Quetal $15 无限语短 eSIM，T-Mobile 网络，客服开通可选州，大陆须美代理与 Wi-Fi Calling，邮箱发码免邮。":
    "US +1 Quetal $15 Unlimited Talk/Text eSIM (T-Mobile) · Selectable US state · Email QR delivery.",
  "美国 +1 Mint Mobile 季度原生 eSIM，已含 3 月月租享无限语短与 1GB 漫游，须美节点开 Wi-Fi Calling，邮箱发码免邮。":
    "US +1 Mint Mobile 3-Month native eSIM · Unlimited talk/text + 1GB roaming · Wi-Fi Calling · Email QR.",
  "美国 +1 RedPocket 红包卡包激活 eSIM，免实名含 1 年 $2.5 月租、美号及绑定邮箱，免费收短信低成本保号，邮箱发码免邮。":
    "US +1 RedPocket Pre-Activated Annual eSIM · 1-yr $2.5/mo plan + US number · Email QR delivery.",
  "美国 +1 T-Mobile 原生定制 eSIM，$20 月租含 100MB+30分+100短信，原生 IP 且可叠加流量语短包，邮箱发码免邮。":
    "US +1 T-Mobile Custom Native eSIM · $20/mo (100MB + 30 mins + 100 SMS) · Email QR delivery.",
  "美国 +1 Ultra PayGo 紫卡包激活 eSIM，T-Mobile 网络 $3/月低租含 100分+100短信+100MB，须开 Wi-Fi 通话，邮箱免邮。":
    "US +1 Ultra PayGo Purple eSIM (Pre-Activated) · $3/mo (100 mins/SMS/MB) · Wi-Fi Calling · Email QR.",
  "日本 +81 Rakuten 1 年预付 eSIM，无合约免实名扫码即用，365 天每月 1GB 高速后限速，70+ 国漫游免费收短信，邮箱发码免邮。":
    "Japan +81 Rakuten 365d eSIM · 1GB/mo + free SMS across 70+ regions · No KYC · Email QR delivery.",
  "西班牙 +34 Llamaya 实体预付卡，使用 MásMóvil 网络并支持欧盟免附加费漫游，本店购卡收短信暂免实名，大陆免费收短信，每 6 个月充一次保号，快递到付。":
    "Spain +34 Llamaya SIM (MásMóvil) · EU roaming · Free SMS · Top up every 6m · Collect shipping.",
  "菲律宾+63 Smart预付实体卡，支持4G/5G网络与国际漫游，国内仅收短信免费且免实名，须每30天充值或使用保号，快递到付。":
    "Philippines +63 Smart prepaid SIM (4G/5G) · Free SMS roaming · Top up every 30d · Collect shipping.",
  "德国 LycaMobile 原生实体卡，依托 Vodafone 4G 网络，无合约可享欧盟漫游，中国境内免费收短信，仅接码免实名，快递到付发货。":
    "Germany LycaMobile SIM (Vodafone) · EU roaming · Free SMS receiving, no KYC · Collect shipping.",
  "西班牙 +34 Lebara 实体预付卡，三合一卡板，依托西班牙主流 4G 网络，自激活起约 3 个月有效，中国大陆通常仅适合收短信验证码，快递到付发货。":
    "Spain +34 Lebara 3-in-1 SIM · ~3m validity · Best for SMS verification · Collect shipping.",
  "新加坡+65号码实体注册卡，内含180天有效期与21GB流量，国内漫游接入移动联通网络，即插即用支持收短信验证码，安卓苹果通用，快递到付。":
    "Singapore +65 SIM · 180d + 21GB data · Plug & play SMS verification · Collect shipping.",
  "马来西亚+60 CelcomDigi Digi成品预付实体卡，免再实名即插即用，中马两地免费收短信，支持App按月续期保号，快递到付。":
    "Malaysia +60 CelcomDigi ready SIM · Plug & play · Free SMS · Renewable via App · Collect shipping.",
  "菲律宾+63 TM（Globe旗下）平价预付实体卡，无月租国内漫游免费收短信，国内收码暂免实名，20比索起充建议每年充一次保号，快递到付。":
    "Philippines +63 TM (Globe) SIM · $0/mo · Free SMS roaming · Top up yearly · Collect shipping.",
  "菲律宾预付费纯流量eSIM，支持中国内地漫游上网，网络纯净动态稳定，提供30天10GB至365天100GB五档规格，适合跨境社媒与AI访问，邮箱发码免邮。":
    "Philippines data-only roaming eSIM · 5 plans (10GB/30d to 100GB/365d) · Email QR delivery.",
  "泰国+66 TrueMove H已激活预付实体卡，暂免实名，含6GB/10天漫游流量及约4–5个月剩余有效期，期满可能不可续期，快递到付。":
    "Thailand +66 TrueMove H pre-activated SIM · 6GB/10d + 4–5m validity · Collect shipping.",
  "印度尼西亚+62 Telkomsel Lite实体预付卡，插卡直出信号，内地免费收短信且收码暂免实名，有效期约50天可能不可充值续期，快递到付。":
    "Indonesia +62 Telkomsel Lite SIM · Plug & play · Free SMS · ~50d validity · Collect shipping.",
  "越南+84 Vietnamobile预付费注册eSIM，免邮邮箱发码，已测可正常接收短信验证码，支持充值延长有效期保号，适合跨境及越南本地注册。":
    "Vietnam +84 Vietnamobile prepaid eSIM · Verified SMS receive · Renewable · Email QR delivery.",
  "印度+91 Airtel（巴帝电信）已实名成品预付实体卡，收到即用，支持4G/5G国际漫游，每90天需充值或使用保号；注意漫游收短信可能收费，快递到付。":
    "India +91 Airtel KYC-verified SIM · 4G/5G roaming · Top up every 90d · Collect shipping.",
  "德国 Variatel 原生实体预付卡，依托德国本土大网，插卡自动激活免费收短信，3~6 个月有效期，适合短期接码与备用，快递到付。":
    "Germany Variatel native SIM · Auto-activates · Free SMS · 3–6m validity · Collect shipping.",
  "意大利 Tiscali 已激活成品实体注册卡，支持 4G/5G 网络，自带最长 1 年有效期，纯接收短信专用，不可充值续期，快递到付发货。":
    "Italy Tiscali pre-activated SIM (4G/5G) · Up to 1 yr · SMS receive only · Collect shipping.",
  "意大利 E·MOBILE 已激活成品实体注册卡，支持 4G/5G，自带最长 1 年有效期，仅限接收短信专用，不可充值续期，快递到付发货。":
    "Italy E·MOBILE pre-activated SIM (4G/5G) · Up to 1 yr · SMS receive only · Collect shipping.",
  "意大利第三大运营商 WINDTRE 原生实体卡，自带最长 1 年有效期，任意金额充值即可续期，国内实测免费收短信，支持 USSD 查余额，快递到付。":
    "Italy WINDTRE native SIM · Up to 1 yr · Renewable · Free SMS receive · Collect shipping.",
  "意大利电信 TIM 旗下 Kena Mobile 原生实体卡，覆盖超 99% 意人口，本地套餐性价比高，国内建议仅用于接收短信验证，快递到付。":
    "Italy Kena Mobile (TIM) native SIM · Best for SMS verification · Collect shipping.",
  "荷兰 Lebara 原生实体卡，依托 KPN 4G/5G 网络，€5 起充激活支持欧盟漫游，国内免费收短信且暂免实名，每 90 天充值保号，快递到付。":
    "Netherlands Lebara SIM (KPN 4G/5G) · EU roaming · Free SMS · Top up every 90d · Collect shipping.",
  "捷克 T-Mobile 子品牌 Kaktus 原生实体卡，0 月租，每年最低充 50 克朗保号，支持中国漫游收短信且暂免实名，捷克本地按秒计费，快递到付。":
    "Czechia Kaktus (T-Mobile) SIM · $0/mo · Free SMS roaming · Top up 50 CZK/yr · Collect shipping.",
  "瑞典 Tele2 旗下 Comviq 原生实体卡，支持 5G 网络，12 个月保号周期，国内免费收短信且仅接码免实名，支持官网 App 充值，快递到付。":
    "Sweden Comviq (Tele2 5G) native SIM · 12m validity · Free SMS · App top-up · Collect shipping.",
  "葡萄牙 LycaMobile 原生实体预付卡，插卡自动激活，已实测支持正常接收短信，预计 1~3 个月有效期，适合短期接码备用，快递到付。":
    "Portugal LycaMobile native SIM · Auto-activates · Verified SMS receive (1–3m) · Collect shipping.",
  "加拿大 Rogers 旗下 Chatr 原生实体卡，免信用检查，多档 30 天无限通话短信套餐，国内免费收短信，激活需加拿大地址，快递到付发货。":
    "Canada Chatr (Rogers) native SIM · No credit check · Free SMS · Collect shipping.",
  "爱沙尼亚 Top Connect 定制版 eSIM，原生 +372 本土号段，专为接收验证码短信设计，保持活跃长期有效，人工邮箱发码免邮寄。":
    "Estonia +372 Top Connect custom eSIM · Built for verification SMS · Email QR delivery.",
  "墨西哥 Telcel 实体卡（已预充 50 MXN 余额），到手免实名插卡稳妥收短信，最长 150 天有效，支持 5G 与 Wi-Fi Calling，快递到付。":
    "Mexico Telcel SIM (50 MXN preloaded) · Up to 150d · 5G & Wi-Fi Calling · Collect shipping.",
  "阿根廷最大运营商之一 Claro 原生实体卡，充一次延 180 天有效期，仅收短信暂免实名；国内使用需配合海外代理开启 Wi-Fi 通话，快递到付。":
    "Argentina Claro native SIM · 180d per top-up · SMS via Wi-Fi Calling · Collect shipping.",
  "澳大利亚 Vodafone 原生 +61 包年 eSIM，激活起 365 天有效，全年含 4GB 高速流量+100 条短信+30 分钟通话，扫码即用，邮箱发码免邮寄。":
    "Australia +61 Vodafone Annual eSIM · 365d · 4GB + 100 SMS + 30 mins · Email QR delivery.",
  "智利主力运营商 Entel 已激活成品实体卡，支持 4G/5G，卡板直印号码查阅方便，有效期 1~3 个月，受政策影响主用于收短信，快递到付。":
    "Chile Entel pre-activated SIM (4G/5G) · Number printed on card · 1–3m SMS receive · Collect shipping.",
  "摩洛哥主流运营商 Orange 原生实体预付卡，插卡即用有效期 1 个月以上，已实测收短信正常，注意需当地 2G 基站覆盖方有信号，快递到付。":
    "Morocco Orange native SIM · Plug & play · 1m+ verified SMS receive · Collect shipping.",
  "南非头部运营商 Vodacom（Vodafone 南非）成品已激活实体卡，自发货起最长 1 年有效，保证免费收短信，支持 4G/5G，超高性价比，快递到付。":
    "South Africa Vodacom pre-activated SIM · Up to 1 yr · Free SMS · 4G/5G · Collect shipping.",
  "Twitter推特 · 自动发货 · 独享账号": "X / Twitter · Auto Delivery · Dedicated Account",
  "【微软邮箱号】 微软邮箱号 · 系统自动直发，下单后自动发货": "[Outlook] Microsoft Outlook · Auto-sourced & instant delivery",
  "越南+84 Vietnamobile预付费实体注册卡，免签约已测可正常接收短信验证码，支持充值延长有效期保号，适合跨境及越南本地注册，快递到付。":
    "Vietnam +84 Vietnamobile prepaid SIM · Verified SMS receive · Renewable · Collect shipping.",
  "菲律宾+63 Globe预付实体卡，无月租国内漫游自动连联通免费收短信，仅收短信暂免实名，最低充20比索每年充一次保号，快递到付。":
    "Philippines +63 Globe SIM · $0/mo · Free SMS roaming · Top up 20 PHP/yr · Collect shipping.",
  "西班牙 +34 Másmóvil 本土实体卡，半年约 180 天有效，插卡自动激活免费收短信，或需移动 2G，到期可自充 5 欧起，快递到付。":
    "Spain +34 Másmóvil native SIM · ~180d · Auto-activates · Free SMS · Top up €5+ · Collect shipping.",
  "新西兰 +64 One NZ（原沃达丰）实体卡，免实名全境覆盖，360 天无用停用、每 180 天充一次保号，大陆荐 Wi-Fi 通话，快递到付。":
    "New Zealand +64 One NZ (ex-Vodafone) SIM · No KYC · Top up every 180d · Wi-Fi Calling · Collect shipping.",
  "法国 Lebara 原生实体预付卡，租用 SFR 4G/5G 网络覆盖约 99% 法国人口，无长期合约，适合法国本地通信与欧洲备用，快递到付。":
    "France Lebara native SIM (SFR 4G/5G, 99% coverage) · No contract · Collect shipping.",
  "波兰 LycaMobile 原生实体注册卡，插卡即可免费接收验证短信，有效期最长半年，支持 4G/5G 及官网 App 自助充值，快递到付发货。":
    "Poland LycaMobile native SIM · Free verification SMS · Up to 6m · 4G/5G & App top-up · Collect shipping.",
  "澳门电讯CTM原生IP纯流量实体卡，无手机号不支持短信与通话，覆盖中澳台日韩新马泰越印尼阿联酋等11地，30至365天多档可选，快递到付。":
    "Macau CTM native-IP 11-region data-only SIM · 30d–365d plans · No voice/SMS · Collect shipping.",
  "中国澳门+853澳门电讯CTM 5G Chill预付实体卡，支持中港澳三地漫游与免费收短信，每180天充MOP50保号；须赴澳门连网实名激活，快递到付。":
    "Macau +853 CTM 5G Chill SIM · CN/HK/MO roaming & free SMS · Top up MOP50/180d · Collect shipping.",
  "美国原生 5G 实体卡，免 SSN 实名，国内免费接收全球短信，支持 WiFi 通话与跨境商务。":
    "Native US 5G physical SIM · No SSN required · Free global SMS & Wi-Fi Calling.",
  "西班牙第一大电信运营商原生实体卡，极高信誉等级，国内免费收短信。":
    "Spain's #1 carrier native physical SIM · High-trust range · Free SMS roaming.",
  "沃达丰欧洲原生实体 SIM 卡，全球跨国运营商信誉背书，0月租免费接收短信。":
    "Vodafone Europe native physical SIM · Global tier-1 carrier · $0/mo · Free SMS receive.",
  "新加坡大流量纯数据eSIM，中国大陆接入移动/联通4G/5G网络，提供90至365天20GB到100GB七档巨量套餐，支持智能IP切换实验功能，邮箱发码免邮。":
    "Singapore high-data roaming eSIM · 7 plans (20GB–100GB, 90d–365d) · Instant email QR delivery.",
  "【定制】 微软 Outlook 邮箱账号 | 独享直登": "[Custom] Microsoft Outlook Account | Dedicated Direct Login",
  "美国 | 小火箭老成品号": "US | Aged Apple ID with Shadowrocket",
  "Minecraft 我的世界 Java 国际版激活码": "Minecraft Java Edition Global Code",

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

  // Wave 5: Final 46 live catalog titles & 66 active SKUs (exact idiomatic EN)
  "⭐⭐⭐Facebook美国，推荐超级耐用，(UID1000真实美国原生态账户.）账号权重高，注册2008-2022年，好友50-300，账号自带真实帖子3-50，已通过956解锁/高质量耐用，已开启2FA，可任意IP登入，（售后：出售之前死亡#密错）":
    "⭐⭐⭐ Facebook US Super Durable (UID1000 Native Real Account) | High Trust | Reg. 2008–2022 | 50–300 Friends | 3–50 Posts | 956 Unlocked | 2FA | Any-IP Login",
  "⭐⭐⭐ 美国账户（真实、原始，从 1000 开始），注册于 2008 年至 2020 年，拥有 0-30 个好友，使用 cookies 登录。":
    "⭐⭐⭐ Real Native US Facebook Account (UID 1000+) · Reg. 2008–2020 · 0–30 Friends · Cookies Login",
  "⭐⭐⭐ 真实的俄罗斯-乌克兰账户（已验证且值得信赖，排名1000或更高），注册于2008年至2020年间，拥有0-30个好友，使用cookie登录。( 可能有少数国家/地区错误 )":
    "⭐⭐⭐ Real Aged RU/UA Facebook (Verified & Trusted, UID 1000+) · Reg. 2008–2020 · 0–30 Friends · Cookie Login (Minor Region Variance Possible)",
  "⭐⭐⭐Facebook顶级原生态美国老号(不跳WS验证号，包改名字)✔，账号环境干净（短期内无法修改密码，需要养常用设备才能修改密码，介意勿拍，包永久找回），注册2020-2025，，好友100+，帖":
    "⭐⭐⭐ Premium Native US Aged Facebook (No WS Verify · Name Changeable) ✔ · Clean Env · Reg. 2020–2025 · 100+ Friends",
  "Outlook.com.br | 微软邮箱 | 巴西(南美洲) | 全新邮箱 | 长效使用 | 使用网页登录 | 开通POP3/SMTP/IMAP | 登录密码把第一个字母改成大":
    "Outlook.com.br | Microsoft Email | Brazil (South America) | Brand-New | Long-Term | Web Login | POP3/SMTP/IMAP Enabled (Capitalize 1st Password Letter)",
  "Facebook 欧盟账号-无2FA-UID 1000x-可通过libero.it或seznam.cz接收验证码":
    "Facebook EU Account · No 2FA · UID 1000x · OTP via libero.it / seznam.cz",
  "【美区一手新号】gmail|pc直登|稳定无2fa带辅助|人名格式|高性价比|推荐☀☀":
    "[US First-Hand Fresh] Gmail | PC Direct Login | Stable · No 2FA + Recovery Email | Name Format | Best Value ☀☀",
  "Facebook 美国真人号（真实账户）好友数规格可选 年份2007-2024随机 原生态真人账号 绑定单邮箱 已开启2FA 真人耐用号 带老cookie 包首登":
    "US Real Aged Facebook (2007–2024) · Selectable Friends · Single Email · 2FA · Aged Cookies · First-Login Warranty",
  "Facebook 台湾真人号（真实账户）好友数规格可选 年份2007-2024随机 原生态真人账号 绑定单邮箱 已开启2FA 真人耐用号 带老cookie 包首登":
    "Taiwan Real Aged Facebook (2007–2024) · Selectable Friends · Single Email · 2FA · Aged Cookies · First-Login Warranty",
  "[成品号]随机国家 尾号3A~5A 靓号✨ API链接":
    "[Ready TG] Random Country · 3A–5A Vanity Suffix✨ · API Link",
  "[成品号]🏴☠混合国家老号 ｢正常号｣ API链接 撸毛稳荐👍👍":
    "[Ready TG] 🏴‍☠️ Mixed Countries Aged (Standard) · API Link · Airdrop Ready 👍👍",
  "Facebook 超级老账号-Hotmail邮箱绑定-450–1000好友-未开启2FA":
    "Facebook Super Aged Account · Hotmail Linked · 450–1,000 Friends · No 2FA",
  "Facebook 随机IP注册-美国头像-已验证Hotmail-0–10好友-已开启2FA":
    "Facebook Random IP Reg. · US Avatar · Verified Hotmail · 0–10 Friends · 2FA Enabled",
  "Facebook新号｜注册1周–12个月｜500–2000个好友推荐｜已开启2FA｜Hotmail邮箱｜5–20条帖子":
    "Facebook Fresh | Reg. 1 Wk–12 Mo | 500–2,000 Suggested Friends | 2FA | Hotmail | 5–20 Posts",
  "美国2007-2022，基本上都有好友，原生态真人账号":
    "Facebook US 2007–2022 · Mostly With Friends · Native Real Profile",
  "美国满年带随机作品千粉号【作品数量约1-20条】----购买前请查看商品说明":
    "TikTok US 1Yr+ 1K+ Followers with Random Videos (~1–20 Videos) — Read Notes Before Buying",
  "Facebook 老号-UID1000x-已开启2FA-Hotmail邮箱-支持改密-主页邮箱收码":
    "Facebook Aged · UID 1000x · 2FA · Hotmail · Editable Password · Page Email OTP",
  "Threads账号｜已开启2FA｜注册60+天｜已通过手机号验证｜随机国家":
    "Threads Account | 2FA Enabled | Reg. 60+ Days | Phone Verified | Random Country",
  "Facebook越南姓名新号｜2025年注册｜已开启2FA｜Hotmail邮箱｜5–20条帖子｜支持直播功能":
    "Facebook Vietnam Name Fresh | Reg. 2025 | 2FA | Hotmail | 5–20 Posts | Live Streaming",
  "Twitter 邮箱注册 已验证 可长期使用":
    "Twitter / X · Email Registered · Verified · Long-Term Use",
  "Facebook 账号｜2024–2025年注册｜随机广告账号｜UID以6157开头":
    "Facebook Account | Reg. 2024–2025 | Random Ad Account | UID 6157x",
  "Instagram-满两个月-有贴10粉左右":
    "Instagram · 2+ Months Old · With Posts & ~10 Followers",
  "instagram-满两个月-有贴10粉左右":
    "Instagram · 2+ Months Old · With Posts & ~10 Followers",
  "FB越南｜好友随机｜注册8个月左右｜开启2FA｜邮箱接码网址：mailclone.site｜只保证购买时存活":
    "Facebook Vietnam | Random Friends | ~8 Months Old | 2FA | Email OTP: mailclone.site | Live at Purchase Only",
  "Facebook 外国姓名账号｜无WhatsApp验证｜未开启2FA｜Hotmail邮箱｜附带恢复邮箱":
    "Facebook Foreign Name Account | No WhatsApp Verify | No 2FA | Hotmail + Recovery Email",
  "Facebook 海外姓名账号-美国IP养号-0–20好友-已开启2FA-Hotmail邮箱":
    "Facebook Foreign Name Account · US IP Warmed · 0–20 Friends · 2FA · Hotmail",
  "台湾2023注册老千粉号【无作品】":
    "TikTok Taiwan Reg. 2023 Aged 1K+ Followers [No Videos]",
  "gmail10年老号200x-201x|随机ip|带2fa|个别使用痕迹|强推⭐⭐⭐":
    "Gmail 10-Yr Aged (200x–201x) | Random IP | 2FA | Light History | Top Pick ⭐⭐⭐",
  "Facebook 新号-UID6158-部分信息可改-可接收Page/BM":
    "Facebook Fresh · UID 6158 · Editable Profile · Accepts Page/BM",
  "【油管】gmail 5年老号|混合ip|时间2020-2024|已开启2fa|已开启油管频道":
    "[YouTube] Gmail 5-Yr Aged | Mixed IP | 2020–2024 | 2FA Enabled | YouTube Channel Ready",
  "【定制】 微软 Outlook 邮箱账号 | 按需定制 · 下单联系客服":
    "[Custom] Microsoft Outlook Email Account | Made to Order · Contact Support",
  "Facebook 随机地区-超过1个月-已开启2FA":
    "Facebook Random Region · 1+ Month Old · 2FA Enabled",
  "Facebook账号｜注册满1个月｜已开启2FA｜随机IP注册｜不带邮箱":
    "Facebook Account | Reg. 1+ Month | 2FA Enabled | Random IP | No Email Included",
  "沙特2020年前注册白号(微软邮箱--部分带2FA)":
    "TikTok Saudi Arabia Pre-2020 Fresh Account (Outlook · Some with 2FA)",
  "Instagram账号｜2024–2025年注册｜可登Threads｜已通过282验证":
    "Instagram Account | Reg. 2024–2025 | Threads Ready | Passed 282 Verify",
  "台湾21年-23年注册白号(微软邮箱--不带2FA)":
    "TikTok Taiwan Reg. 2021–2023 Fresh Account (Outlook · No 2FA)",
  "Facebook 美国超级老号-UID1000x-20+好友-美国真实地区-广告历史-Hotmail邮箱-已开启2FA":
    "Facebook US Super Aged · UID 1000x · 20+ Friends · Real US Region · Ad History · Hotmail · 2FA",
  "Facebook美国姓名账号｜UID6158｜已添加头像｜已开启2FA｜0–20个好友｜可信Hotmail邮箱":
    "Facebook US Name Account | UID 6158 | Avatar Added | 2FA | 0–20 Friends | Trusted Hotmail",
  "Facebook 外国姓名账号｜30+个好友｜已开启2FA｜Hotmail邮箱｜注册5–9个月｜适用BM广告":
    "Facebook Foreign Name Account | 30+ Friends | 2FA | Hotmail | Reg. 5–9 Mo | BM Ads Ready",
  "Threads 日本 带头像 带2FA 适合广告 品牌推广":
    "Threads Japan · With Avatar · 2FA · Ads & Brand Promo Ready",
  "Threads 加拿大 英文名 带头像 带2FA":
    "Threads Canada · English Name · With Avatar · 2FA",
  "Linkedin 美国 新号 使用2fa登录":
    "LinkedIn US Fresh Account · 2FA Login",
  "Facebook越南姓名账号｜注册满8个月｜2FA已开启｜不带邮箱":
    "Facebook Vietnam Name Account | Reg. 8+ Months | 2FA Enabled | No Email Included",
  "Threads 老号 干净账号 带邮箱 带头像 带2FA":
    "Threads Aged Clean Account · With Email · With Avatar · 2FA",
  "Linkedin 新号 邮箱验证 使用2fa登录":
    "LinkedIn Fresh Account · Email Verified · 2FA Login",
  "Instagram-API自动注册-注册450天+-开启2FA-带邮箱":
    "Instagram · API Auto-Reg. · Aged 450+ Days · 2FA Enabled · With Email",
  "台湾真实本土老白号": "Taiwan Authentic Local Aged Fresh Account",
  "日本老白号": "Japan Aged Fresh Account",
  "Gmail 教育/企业域名 · 系统自动直发，下单后自动发货":
    "Edu / Workspace Gmail · Auto-sourced & instant delivery",

  // Standalone Active SKUs (Months, Plan Tiers, Number Prefixes, Gaming/Prime & 5mail SKUs)
  "一月": "January",
  "二月": "February",
  "三月": "March",
  "四月": "April",
  "五月": "May",
  "六月": "June",
  "七月": "July",
  "八月": "August",
  "九月": "September",
  "十月": "October",
  "十一月": "November",
  "十二月": "December",
  "A套餐（无限语音短信）": "Plan A (Unlimited Voice & SMS)",
  "A套餐（无限通话+无限短信）": "Plan A (Unlimited Talk + Unlimited SMS)",
  "B套餐（100分钟语音+100条短信）": "Plan B (100 Mins Voice + 100 SMS)",
  "B套餐（1500条短信）": "Plan B (1,500 SMS)",
  "C套餐（100条短信）": "Plan C (100 SMS)",
  "随机号段": "Random Prefix",
  "157 号段": "157 Prefix",
  "163 号段": "163 Prefix",
  "176 号段": "176 Prefix",
  "60 天游戏时间卡": "60-Day Game Time Card",
  "Amazon Prime 12个月会员": "Amazon Prime 12-Month Membership",
  "Custom Services 定制项目 (g_api_custom)": "Custom Services",
  "KlingAI 可灵 (g_api_klingai)": "KlingAI",
  "Carousell 旋转拍卖 (g_api_carousell)": "Carousell",
  "AnyMail 通用任何邮件 (g_api_mail)": "AnyMail Universal OTP",
  "HK Ticketing 快达票 (g_api_hkticketing)": "HK Ticketing",
  "Kham.com.tw 宽宏售票 (g_api_khamtw)": "Kham.com.tw Ticketing",
  "TicketPlus.tw 远大售票 (g_api_ticketplustw)": "TicketPlus.tw",
  "Beanfun 乐豆 (g_api_beanfun)": "Beanfun",
  "Cityline 购票通 (g_api_cityline)": "Cityline Ticketing",
  "Bucketplace 今日之家 (g_api_bucketplace)": "Bucketplace / Ohouse",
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
  const hasFire = s.includes("🔥");
  const promo = /热卖促销|稳定促销|高质量促销|促销/.test(s) ? (hasFire ? " 🔥 Promo" : " Promo") : "";
  const clean = s
    .replace(/🔥/g, "")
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
  const daysRange = clean.match(/^(\d+)\s*[~～–-]\s*(\d+)\s*天\s*(随机)?$/);
  if (daysRange) return `${daysRange[1]}–${daysRange[2]}d${daysRange[3] ? " Random" : ""}${promo}`;
  const fullDays = clean.match(/^满\s*(\d+)\s*天\s*(\+?)$/);
  if (fullDays) return `${fullDays[1]}d${fullDays[2] || "+"}${promo}`;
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
    pattern: /^官方直[供采]\s*·\s*([^(（]+?)\s*\(([A-Z]{2,3})\)\s*·\s*面额\s*([\d.,]+\s*-\s*[\d.,]+\s*[A-Z]{2,5})\s*·\s*支付后系统自动(?:采购)?发放兑换码$/,
    replace: (m) => `Official Direct · ${translateRegionToken(m[1])} (${m[2]}) · ${m[3]} · Auto-delivered code`,
  },
  {
    pattern: /^官方直[供采]\s*·\s*([^(（]+?)\s*\(([A-Z]{2,3})\)\s*·\s*面额\s*([\d.,]+\s*-\s*[\d.,]+\s*[A-Z]{2,5})\s*·\s*支付后系统自动发放充值\s*PIN\s*卡密$/,
    replace: (m) => `Official Direct · ${translateRegionToken(m[1])} (${m[2]}) · ${m[3]} · Auto-delivered PIN`,
  },
  {
    pattern: /^官方直[供采]\s*·\s*([^(（]+?)\s*\(([A-Z]{2,3})\)\s*·\s*(\d+)\s*个官方档位\s*\(([A-Z]{2,5})\)\s*·\s*支付后系统自动(?:采购)?发放兑换码$/,
    replace: (m) => `Official Direct · ${translateRegionToken(m[1])} (${m[2]}) · ${m[3]} Official Tiers (${m[4]}) · Auto-delivered code`,
  },
  {
    pattern: /^官方直[供采]\s*·\s*([^(（]+?)\s*\(([A-Z]{2,3})\)\s*·\s*面额\s*([\d.,]+\s*-\s*[\d.,]+\s*[A-Z]{2,5})\s*·\s*(.+)$/,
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

  // Apple ID "Included" detail line
  {
    pattern: /^(.+?)，附完整密保问题答案与生日信息。?$/,
    replace: (m, tr) => `${tr(m[1])}, including full security Q&A and birth date.`,
  },
  // Generic Category-Prefixed Auto-Delivery Subtitles
  {
    pattern: /^(.+?)\s*·\s*系统自动直发，下单后自动发货$/,
    replace: (m, tr) => `${tr(m[1])} · Auto-sourced & instant delivery`,
  },
  {
    pattern: /^(.+?)\s*·\s*自动发货\s*·\s*独享账号$/,
    replace: (m, tr) => `${tr(m[1])} · Auto Delivery · Dedicated Account`,
  },
  // Xbox / PlayStation / Blizzard / Minecraft Remaining Gift Card Titles
  {
    pattern: /^Xbox\s*Game Pass\s*Ultimate\s*终极会员卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `Xbox Game Pass Ultimate (${translateRegionToken(m[1])})`,
  },
  {
    pattern: /^Xbox\s*Game Pass\s*会员\/充值卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `Xbox Game Pass Card (${translateRegionToken(m[1])})`,
  },
  {
    pattern: /^Nintendo Switch\s*会员充值卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `Nintendo Switch Membership Card (${m[1].replace(/港服/, "HK").replace(/日服/, "JP").replace(/美服/, "US")})`,
  },
  {
    pattern: /^PlayStation\s*Plus\s*礼品卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `PlayStation Plus Gift Card (${translateRegionToken(m[1])})`,
  },
  {
    pattern: /^Blizzard\s*魔兽世界\s*(\d+)\s*天游戏时间卡[（(]([^）)]+)[）)]$/,
    replace: (m) => `World of Warcraft ${m[1]}-Day Game Time (${translateRegionToken(m[2])})`,
  },
  {
    pattern: /^Minecraft\s*我的世界\s*Java\s*国际版激活码$/,
    replace: () => "Minecraft Java Edition Global Code",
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
    pattern: /^(.+?)\s*官方直供卡密，多国家地区可选，支付后\s*7×24h\s*自动发码。?$/,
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
  {
    pattern: /^(.*?)UID以(\d+)开头(.*)$/,
    replace: (m, tr) => `${m[1] ? `${tr(m[1]).trim()} ` : ""}UID ${m[2]}x${m[3] ? ` ${tr(m[3]).trim()}` : ""}`.trim(),
  },
];

/**
 * Safe multi-character catalog phrase replacements (sorted longest-first at runtime).
 * STRICT RULE: ZERO single-character CJK catch-all replacements so Chinese words
 * are NEVER mangled mid-word!
 */
const RAW_CATALOG_PHRASE_PAIRS: ReadonlyArray<[string, string]> = [
  // Multi-word product / warranty / fulfillment phrases
  ["下单后系统自动发货。请在收到账号/卡密后第一时间核验。", "Instant auto-delivery. Please verify right upon receipt."],
  ["自动发货商品，下单支付后在我的订单查看卡密。", "Auto-delivery item — view code in My Orders after payment."],
  ["系统自动直发，下单后自动发货", "Official direct stock & instant delivery"],
  ["支付后系统自动发放兑换码", "Auto-delivered code after payment"],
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
  ["已购 小火箭 Shadowrocket", "Shadowrocket Included"],
  ["已购小火箭", "Shadowrocket Included"],
  ["成品号 Apple ID", "Ready-to-Use Apple ID"],
  ["美区半年独享 · 已购小火箭 Shadowrocket（含密保）", "US 6-Month Exclusive · Shadowrocket Included (With Security Q&A)"],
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
  ["把密码中的第一个字母改成大写登录", "Capitalize 1st letter of password"],
  ["仅使用美国名字，不包含IP地址", "US Name Only · No IP Included"],
  ["个人资料已部分填写", "Partially Filled Profile"],
  ["部分私信功能已被禁用", "Some DMs Disabled"],
  ["使用foxmail或者令牌登录", "Foxmail or Token Login"],
  ["使用2FA 或者token 登录", "2FA or Token Login"],
  ["开通IMAP/POP/SMTP", "IMAP/POP/SMTP Enabled"],
  ["原生住宅IP纯流量卡", "Native Residential-IP Data SIM"],
  ["无限语音短信预付卡", "Unlimited Talk/Text SIM"],
  ["语音短信预付卡", "Talk/Text Prepaid SIM"],
  ["支持Wi-Fi通话", "Wi-Fi Calling"],
  ["免激活免费收短信", "No Activation · Free SMS"],
  ["免激活收短信", "No Activation · SMS Ready"],
  ["三合一实体卡", "3-in-1 Physical SIM"],
  ["三合一卡", "3-in-1 SIM"],
  ["红包卡年租包激活版", "Annual Activated SIM"],
  ["紫卡包激活版", "Purple Activated SIM"],
  ["原生定制版预付卡", "Custom Native SIM"],
  ["巨量流量卡", "High-Data SIM"],
  ["预付费流量卡", "Prepaid Data SIM"],
  ["无限数据年卡", "Unlimited Annual Data SIM"],
  ["移动联通", "CMCC/Unicom"],
  ["澳门电信", "China Telecom Macau"],
  ["原Vodafone", "Ex-Vodafone"],
  ["全境覆盖", "Nationwide"],
  ["欧盟漫游", "EU Roaming"],
  ["漫游数据", "Roaming Data"],
  ["大陆收短信", "CN SMS Receive"],
  ["非中文系统", "Non-CN UI"],
  ["多档叠加包", "Add-On Packs"],
  ["3档套餐", "3 Plan Tiers"],
  ["A/B/C三档", "3 Tiers (A/B/C)"],
  ["特供版", "Special Ed."],
  ["可选州", "Selectable State"],
  ["保号卡", "Number-Keep SIM"],
  ["定制版", "Custom"],
  ["原生包年", "Native Annual"],
  ["季度预付卡", "Quarterly SIM"],
  ["无限语短", "Unlimited Talk/Text"],
  ["100短信", "100 SMS"],
  ["无号码", "No Number"],
  ["月租预付卡", "/mo Prepaid SIM"],
  ["月租", "/mo"],
  ["月续", "Renew "],
  ["白T", "T-Mobile White"],
  ["吱鹿电信", "Zhilu Telecom"],
  ["亚太", "APAC "],
  ["两地", "Dual-Region "],
  ["内地及", "CN & "],
  ["无限", "Unlimited "],
  ["快卡", "Fast SIM"],
  ["流量卡", "Data SIM"],
  ["多规格可选", "Multiple Options"],
  ["可选", " Options"],
  ["半年有效", "6m Valid"],
  ["已充", "Preloaded "],
  ["带邮箱访问", "With Email Access"],
  ["带邮箱", "With Email"],
  ["邮箱绑定", "Email Linked"],
  ["邮箱登录", "Email Login"],
  ["手机端登录使用", "Mobile App Login"],
  ["已启用2FA", "2FA Enabled"],
  ["双重验证", "2FA"],
  ["高可信度", "High-Trust "],
  ["可信邮箱", "Trusted Email"],
  ["环境注册", "Env Reg."],
  ["手工注册", "Manual Reg."],
  ["注册年份：", "Reg. Year: "],
  ["注册的账号", " Reg. Account"],
  ["满三个月", "3+ Months"],
  ["1.5年的账号", "1.5-Yr Account"],
  ["1-2年的老号", "1–2 Yr Aged"],
  ["1-6个月账号", "1–6 Month Account"],
  ["1-3年老号", "1–3 Yr Aged"],
  ["1-2年", "1–2 Yrs"],
  ["2年老号", "2-Yr Aged"],
  ["60天+", "60d+"],
  ["30天", "30d"],
  ["100分", "100 Mins"],
  ["半年以上", "6+ Months"],
  ["3天以上", "3+ Days"],
  ["15天以上", "15+ Days"],
  ["耐用", "Durable "],
  ["非全新", "Pre-Owned"],
  ["长期使用", "Long-Term"],
  ["混合IP", "Mixed IP"],
  ["原生态", "Native "],
  ["老白", "Aged Fresh"],
  ["下机号", "Device-Logged"],
  ["特价", "Special"],
  ["性别男", "Male"],
  ["性别女", "Female"],
  ["日本名字", "Japanese Name"],
  ["女性资料", "Female Profile"],
  ["随机好友", "Random Friends"],
  ["位好友", " Friends"],
  ["条贴文", " Posts"],
  ["带大量帖子", "Many Posts"],
  ["随机帖子", "Random Posts"],
  ["支持邮箱验证", "Email Verify Ready"],
  ["邮箱已验证", "Email Verified"],
  ["广告功能正常", "Ads Ready"],
  ["干净广告环境", "Clean Ads"],
  ["282验证通过", "Passed 282 Verify"],
  ["282验证", "282 Verified"],
  ["不可用", "Unavailable"],
  ["老账号", "Aged Account"],
  ["新养账号", "Newly Warmed"],
  ["外国", "Foreign "],
  ["位置", " Location"],
  ["修改超", "Edited >"],
  ["邮箱接码网址", "Email OTP URL "],
  ["邮箱接码", "Email OTP"],
  ["或者", " or "],
  ["群组", "Group "],
  ["满月", "1 Month+"],
  ["八月", "August"],
  ["TK 满年/下机号", "TikTok 1Yr+ / Device-Logged"],
  ["2024年", "2024"],
  ["2023账号", "2023 Account"],
  ["2018年", "2018"],
  ["2012年", "2012"],
  ["2007-2025年份", "2007–2025"],
  ["2007-2025年", "2007–2025"],
  ["精养8年+", "Aged 8+ Yrs"],
  ["精养7年+", "Aged 7+ Yrs"],
  ["精养6年+", "Aged 6+ Yrs"],
  ["精养4年+", "Aged 4+ Yrs"],
  ["已回国", "Returned"],
  ["频道2025年", "Channel 2025"],
  ["美国老白号", "US Aged Fresh Account"],
  ["海外领英", "Global "],
  ["成品预付卡", "Ready Prepaid SIM"],
  ["预付储值卡", "Prepaid SIM"],
  ["1年预付卡", "1-Yr Prepaid SIM"],
  ["含3个月", "Incl. 3-Month "],
  ["含1年", "Incl. 1-Yr "],
  ["广告环境干净", "Clean Ads"],
  ["广告功能可用", "Ads Ready"],
  ["广告干净", "Clean Ads"],
  ["部分支持修改姓名", "Partial Name Change"],
  ["姓名账号", " Name Account"],
  ["关联有Thread", "Linked with Threads"],
  ["带蓝标账号", "Blue-Verified Account"],
  ["邮箱可用", "Email Included"],
  ["脸书facebook", "Facebook"],
  ["脸书", "Facebook "],
  ["超级老账号", "Super Aged Account"],
  ["超级老号", "Super Aged"],
  ["包首登", "First-Login Warranty"],
  ["带老cookie", "With Aged Cookies"],
  ["带cookies", "With Cookies"],
  ["带Cookie", "With Cookie"],
  ["欧盟账号", "EU Account"],
  ["欧盟", "EU "],
  ["电话邮箱验证", "Phone & Email Verified"],
  ["已邮箱电话验证", "Email & Phone Verified"],
  ["2010年-2012年", "2010–2012 "],
  ["2016年注册", "Reg. 2016"],
  ["2013年注册的账号", "Reg. 2013 Account"],
  ["2024-2025年", "2024–2025"],
  ["1年-2年账号", "1–2 Yr Account"],
  ["3-6个月的号", "3–6 Month Account"],
  ["2个月以上", "2+ Months"],
  ["有youtube油管", "With YouTube"],
  ["支持Threads", "Threads Ready"],
  ["自然类帖子", " Organic Posts"],
  ["真实好友", " Real Friends"],
  ["带10+粉丝", "10+ Followers"],
  ["带100-200粉丝", "100–200 Followers"],
  ["30个以上好友", "30+ Friends"],
  ["1–50条", "1–50 "],
  ["1-20条", "1–20 "],
  ["随机后缀", " Random Suffix"],
  ["创建3–12个月", "Created 3–12 Months"],
  ["Hotmail可信", "Trusted Hotmail"],
  ["全新", "Brand-New"],
  ["通用", "Universal"],
  ["随机", "Random "],
  ["300-350天", "300–350d"],
  ["150-180天", "150–180d"],
  ["14地", "14 Regions "],
  ["40国", "40 Countries "],
  ["46国", "46 Countries "],
  ["约300", "~300"],
  ["约150", "~150"],
  ["约200", "~200"],
  ["约100", "~100"],
  ["约30", "~30"],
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
  ["带密保可改密", "Security Q&A · Password Changeable"],
  ["无密保可改密", "Password Changeable"],
  ["部分信息可改", "Editable Profile"],
  ["长效使用", "Long-Term Use"],
  ["使用网页登录", "Web Login"],
  ["令牌长效", "Long-Lived Token"],
  ["已绑辅邮", "Recovery Email Linked"],
  ["已授权", "Authorized"],
  ["官方直供", "Official Direct"],
  ["自动发货 · 独享账号", "Instant Delivery · Private Account"],
  ["自动发货", "Instant Delivery"],
  ["独享账号", "Private Account"],
  ["独享", "Private"],
  ["干净广告环境", "Clean Ads Environment"],
  ["广告环境", "Ads Environment"],
  ["真实本土", "Authentic Local"],
  ["真实地区", "Real Region"],
  ["真实资料", "Real Profile"],
  ["真人注册", "Human Registered"],
  ["真人养号", "Human Warmed"],
  ["真人头像", "Real Avatar"],
  ["美女头像", "Female Avatar"],
  ["已通过282验证", "Passed 282 Check"],
  ["已通过282检测", "Passed 282 Check"],
  ["已通过手机号验证", "Phone Verified"],
  ["已通过邮箱验证", "Email Verified"],
  ["手机和邮箱双验证", "Phone & Email Verified"],
  ["双验证", "Dual Verified"],
  ["无绑定手机号", "No Phone Linked"],
  ["无绑定", "Unlinked"],
  ["符合蓝V认证条件", "Blue-Check Eligible"],
  ["持有主页", "Includes Page"],
  ["适合养号", "Warm-Up Ready"],
  ["权重高", "High Trust"],
  ["出售之前死亡", "Dead Before Sale"],
  ["售后首登", "First-Login Warranty"],
  ["密错包换", "Wrong-Password Replace"],
  ["尾号靓号", "Vanity Number"],
  ["靓号", "Vanity Number"],
  ["叠加包", "Add-On Pack"],
  ["可任意改密", "Password Changeable"],
  ["可改密", "Password Changeable"],
  ["一周以上", "1+ Week Old"],
  ["满两个月", "2+ Months Old"],
  ["满一年", "1+ Year Old"],
  ["两年以上", "2+ Years Old"],
  ["三年以上", "3+ Years Old"],
  ["一年以上", "1+ Year Old"],
  ["半年以上", "6+ Months Old"],
  ["三个月以上", "3+ Months Old"],
  ["一个月以上", "1+ Month Old"],
  ["1年以上", "1+ Year Old"],
  ["2年以上", "2+ Years Old"],
  ["3年以上", "3+ Years Old"],
  ["5年以上", "5+ Years Old"],
  ["1个月以上", "1+ Month Old"],
  ["3个月以上", "3+ Months Old"],
  ["6个月以上", "6+ Months Old"],
  ["12个月以上", "12+ Months Old"],
  ["2023年涨粉", "Grown 2023"],
  ["2025年涨粉", "Grown 2025"],
  ["涨粉", "Grown"],
  ["API 原生 Gmail 接码邮箱", "API Native Gmail OTP Mailbox"],
  ["134+ 平台原生 Gmail API 自动并发出号，交付格式 邮箱----API，支持 Jianlian 自有中转一键实时取码", "134+ platform native Gmail API OTPs · Concurrent issuance (Email----API) with private proxy polling"],
  ["【微软邮箱号】", "[Outlook] "],
  ["【老Apple ID】", "[Aged Apple ID] "],
  ["【新Apple ID】", "[New Apple ID] "],
  ["【成品账号】", "[Ready Account] "],
  ["【指定国家邮箱】", "[Country Email] "],
  ["老Apple ID", "Aged Apple ID"],
  ["新Apple ID", "New Apple ID"],
  ["成品账号", "Ready Account"],
  ["指定国家邮箱", "Country-Specific Email"],
  ["微软邮箱号", "Outlook Email"],
  ["企业域名邮箱", "Business Domain Email"],
  ["教育/企业域名", "Edu / Business Domain"],
  ["企业域名", "Business Domain"],
  ["教育eud邮箱", "Edu Email"],
  ["教育邮箱", "Edu Email"],
  ["官网不可取件", "No Web Inbox"],
  ["用自建取件", "Self-Hosted Inbox"],
  ["可批量操作取", "Batch Fetch Ready"],
  ["仅售后首登封禁及已注册过", "First-Login Ban / Already-Reg Warranty Only"],
  ["有手机养号历史", "Phone-Warmed History"],
  ["带10个备用码", "10 Backup Codes"],
  ["双令牌", "Dual Token"],
  ["绝版老号", "Vintage Aged"],
  ["绝版", "Vintage "],
  ["通过282", "Passed 282"],
  ["混合国家", "Mixed Countries"],
  ["混合ip", "Mixed IP"],
  ["混合IP", "Mixed IP"],
  ["女性老账号", "Female Aged Account"],
  ["年以上的号", "+ Yr Account"],
  ["个月的号", "-Month Account"],
  ["6-8月号", "6–8 Month Account"],
  ["1-3月号", "1–3 Month Account"],
  ["3-6月号", "3–6 Month Account"],
  ["成品号", "Ready Account"],
  ["精养半年", "6m Warmed"],
  ["美区一手", "US First-Hand"],
  ["美区独享", "US Private"],
  ["美区", "US "],
  ["真人", "Real "],
  ["真实", "Real "],
  ["账户", "Account"],
  ["混合", "Mixed "],
  ["女性", "Female "],
  ["非常推荐", "Highly Recommended"],
  ["推荐超级", "Top Super "],
  ["推荐", "Recommended "],
  ["人名格式", "Name Format"],
  ["高性价比", "Best Value"],
  ["正常号", "Standard Account"],
  ["撸毛稳荐", "Airdrop Ready"],
  ["带辅助邮箱", "With Recovery Email"],
  ["附带恢复邮箱", "With Recovery Email"],
  ["已开启油管频道", "YouTube Channel Enabled"],
  ["已绑定域名", "Domain Linked"],
  ["广告功能干净", "Clean Ads Status"],
  ["广告适用", "Ads Ready"],
  ["加蓝标会员", "With Blue Verified"],
  ["请联系客服", "Contact Support"],
  ["支持改密", "Password Changeable"],
  ["稳定无封", "Stable"],
  ["直登", "Direct Login"],
  ["90+ 天", "90+ Days"],
  ["30+ 天", "30+ Days"],
  ["60+ 天", "60+ Days"],
  ["180+ 天", "180+ Days"],
  ["365+ 天", "365+ Days"],
  ["14+ 天", "14+ Days"],
  ["7+ 天", "7+ Days"],
  ["2026年", "2026"],
  ["2025年", "2025"],
  ["2024年", "2024"],
  ["2023年", "2023"],
  ["2021年", "2021"],
  ["2020年", "2020"],
  ["2019年", "2019"],
  ["2018年", "2018"],
  ["2017年", "2017"],
  ["2016年", "2016"],
  ["2015年", "2015"],
  ["2014年", "2014"],
  ["2013年", "2013"],
  ["2011年", "2011"],
  ["2010年", "2010"],
  ["2009年", "2009"],
  ["2008年", "2008"],
  ["2007年", "2007"],
  ["1个月", "1-Month"],
  ["2个月", "2-Month"],
  ["5个月", "5-Month"],
  ["7个月", "7-Month"],
  ["8个月", "8-Month"],
  ["9个月", "9-Month"],
  ["10个月", "10-Month"],
  ["11个月", "11-Month"],
  ["12个月", "12-Month"],
  ["18个月", "18-Month"],
  ["24个月", "24-Month"],
  ["100分钟通话", "100 Mins Talk"],
  ["100分钟语音", "100 Mins Voice"],
  ["登录密码把第一个字母改成大写", "Capitalize 1st letter of password"],
  ["购买前请查看商品说明", "Read description before buying"],
  ["数量约", "Qty ~"],
  ["条短信套餐", " SMS Plan"],
  ["条短信", " SMS"],
  ["分钟语音", " Mins Voice"],
  ["分钟通话", " Mins Talk"],
  ["无限量通话及短信", "Unlimited Talk & Text"],
  ["无限量短信", "Unlimited SMS"],
  ["语音短信", "Voice & SMS"],
  ["学生认证", "Student Verified"],
  ["有头像有贴", "With Avatar & Posts"],
  ["已添加", "Added "],
  ["多档套餐", "Multi-Tier Plans"],
  ["多档规格", "Multi-Tier Specs"],
  ["面额", "Value"],
  ["原生态", "Native"],
  ["已回国月卡", "Returned 30d SIM"],
  ["半年卡", "180d SIM"],
  ["年卡", "365d SIM"],
  ["月卡", "30d SIM"],
  ["日卡", "Day SIM"],
  ["国际 SIM 卡", "Global SIMs"],
  ["数字 / 社媒账号", "Digital IDs"],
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

  // Wave 5 multi-character catalog phrases (zero single-char CJK)
  ["Hotmail邮箱绑定", "Hotmail Linked"],
  ["绑定单邮箱", "Single Email Linked"],
  ["已通过956解锁", "956 Unlocked"],
  ["可任意IP登入", "Any-IP Login"],
  ["稳定无2fa带辅助", "Stable · No 2FA + Recovery"],
  ["无2fa带辅助", "No 2FA + Recovery"],
  ["API链接", "API Link"],
  ["尾号", "Suffix "],
  ["美国头像", "US Avatar"],
  ["已添加头像", "Avatar Added"],
  ["好友数规格可选", "Selectable Friends"],
  ["真人耐用号", "Real Durable Account"],
  ["1周–12个月", "1 Wk–12 Mo"],
  ["个好友推荐", " Suggested Friends"],
  ["基本上都有", "Mostly With"],
  ["满年带", "1Yr+ With "],
  ["主页邮箱收码", "Page Email OTP"],
  ["注册60+天", "Reg. 60+ Days"],
  ["越南姓名新号", "Vietnam Name Fresh"],
  ["越南姓名账号", "Vietnam Name Account"],
  ["海外姓名账号", "Foreign Name Account"],
  ["可长期使用", "Long-Term Use"],
  ["随机广告账号", "Random Ad Account"],
  ["有贴10粉左右", "With Posts & ~10 Followers"],
  ["8个月左右", "~8 Months"],
  ["无WhatsApp验证", "No WhatsApp Verify"],
  ["使用 cookies 登录", "Cookies Login"],
  ["使用cookie登录", "Cookie Login"],
  ["美国IP养号", "US IP Warmed"],
  ["无作品", "No Videos"],
  ["10年老号", "10-Yr Aged"],
  ["5年老号", "5-Yr Aged"],
  ["【油管】", "[YouTube] "],
  ["时间2020-2024", "2020–2024"],
  ["已开启2fa", "2FA Enabled"],
  ["【定制】", "[Custom]"],
  ["按需定制", "Made to Order"],
  ["下单联系客服", "Contact Support"],
  ["随机地区", "Random Region"],
  ["超过1个月", "1+ Month Old"],
  ["注册满1个月", "Reg. 1+ Month"],
  ["注册满8个月", "Reg. 8+ Months"],
  ["不带邮箱", "No Email Included"],
  ["2020年前注册", "Pre-2020 Reg."],
  ["可登Threads", "Threads Ready"],
  ["不带2FA", "No 2FA"],
  ["广告历史", "Ad History"],
  ["适用BM广告", "BM Ads Ready"],
  ["可接收Page/BM", "Can Accept Page/BM"],
  ["适合广告", "Ad-Ready"],
  ["品牌推广", "Brand Promo"],
  ["英文名", "English Name"],
  ["使用2fa登录", "2FA Login"],
  ["干净账号", "Clean Account"],
  ["API自动注册", "API Auto-Reg."],
  ["注册450天+", "Reg. 450+ Days"],
  ["A套餐", "Plan A"],
  ["B套餐", "Plan B"],
  ["C套餐", "Plan C"],
  ["无限通话", "Unlimited Talk"],
  ["无限短信", "Unlimited SMS"],
  ["号段", "Prefix"],
  ["12个月会员", "12-Month Membership"],
  ["天游戏时间卡", "-Day Game Time Card"],
  ["老白号", "Aged Fresh Account"],
  // Country/region names
  ...Object.entries(COUNTRY_NAME_EN),
];

export const CATALOG_PHRASE_PAIRS: ReadonlyArray<[string, string]> = [
  ...RAW_CATALOG_PHRASE_PAIRS,
].sort((a, b) => b[0].length - a[0].length);
