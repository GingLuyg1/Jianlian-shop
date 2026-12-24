import type { DynamicPatternRule } from "../dynamic-patterns";

/**
 * Region / country label lookup covering all 54 COUNTRY_META entries in
 * gift-card-brand-catalog.ts and all 29 AppleGiftCardProductDetails regions.
 */
const GIFT_REGION_EN: Record<string, string> = {
  // Country full names
  "美国": "United States",
  "中国香港": "Hong Kong",
  "中国台湾": "Taiwan",
  "中国大陆": "Mainland China",
  "日本": "Japan",
  "土耳其": "Turkey",
  "英国": "United Kingdom",
  "新加坡": "Singapore",
  "德国": "Germany",
  "法国": "France",
  "加拿大": "Canada",
  "澳大利亚": "Australia",
  "新西兰": "New Zealand",
  "西班牙": "Spain",
  "意大利": "Italy",
  "荷兰": "Netherlands",
  "波兰": "Poland",
  "巴西": "Brazil",
  "墨西哥": "Mexico",
  "阿根廷": "Argentina",
  "哥伦比亚": "Colombia",
  "印度": "India",
  "印度尼西亚": "Indonesia",
  "南非": "South Africa",
  "阿联酋": "UAE",
  "沙特阿拉伯": "Saudi Arabia",
  "科威特": "Kuwait",
  "卡塔尔": "Qatar",
  "黎巴嫩": "Lebanon",
  "巴林": "Bahrain",
  "埃及": "Egypt",
  "泰国": "Thailand",
  "马来西亚": "Malaysia",
  "越南": "Vietnam",
  "韩国": "South Korea",
  "瑞士": "Switzerland",
  "奥地利": "Austria",
  "比利时": "Belgium",
  "爱尔兰": "Ireland",
  "葡萄牙": "Portugal",
  "丹麦": "Denmark",
  "挪威": "Norway",
  "瑞典": "Sweden",
  "芬兰": "Finland",
  "捷克": "Czechia",
  "斯洛伐克": "Slovakia",
  "匈牙利": "Hungary",
  "罗马尼亚": "Romania",
  "克罗地亚": "Croatia",
  "卢森堡": "Luxembourg",
  "智利": "Chile",
  "秘鲁": "Peru",
  "乌拉圭": "Uruguay",
  "欧洲": "Europe",
  "国际通用": "Global",

  // Short region labels ("美区", "港区", "日区", etc.)
  "美区": "US",
  "美国区": "US",
  "港区": "Hong Kong",
  "香港区": "Hong Kong",
  "台区": "Taiwan",
  "台湾区": "Taiwan",
  "日区": "Japan",
  "日本区": "Japan",
  "韩区": "South Korea",
  "韩国区": "South Korea",
  "英区": "UK",
  "英国区": "UK",
  "澳洲区": "Australia",
  "澳大利亚区": "Australia",
  "印尼区": "Indonesia",
  "印度尼西亚区": "Indonesia",
  "沙特区": "Saudi Arabia",
  "沙特阿拉伯区": "Saudi Arabia",
  "中国大陆区": "Mainland China",
  "欧服 / 欧洲区": "Europe (EU)",
  "国际版": "Global",

  // ISO 2-letter code fallbacks (when COUNTRY_META falls back to `${code}区`)
  PH: "Philippines",
  UA: "Ukraine",
  IL: "Israel",
  NG: "Nigeria",
  PK: "Pakistan",
  GR: "Greece",
  BG: "Bulgaria",
  IS: "Iceland",
  EE: "Estonia",
  LV: "Latvia",
  LT: "Lithuania",
  RS: "Serbia",
  SI: "Slovenia",
  CY: "Cyprus",
  MT: "Malta",
  OM: "Oman",
  JO: "Jordan",
  MO: "Macau",
};

function trRegion(raw: string): string {
  const s = raw.trim();
  if (GIFT_REGION_EN[s]) return GIFT_REGION_EN[s];
  if (s.endsWith("区")) {
    const base = s.slice(0, -1).trim();
    if (GIFT_REGION_EN[base]) return GIFT_REGION_EN[base];
    if (/^[A-Z]{2}$/.test(base)) return base;
  }
  return s;
}

function trDenomPart(raw: string, tr: (s: string) => string): string {
  const s = raw.trim();
  const translated = tr(s);
  if (!/[\u4e00-\u9fff]/.test(translated)) return translated;
  return translated
    .replace(/(\d+)\s*个月会员/g, "$1-Month Membership")
    .replace(/(\d+)\s*个月/g, (_, n) => `${n} Month${n === "1" ? "" : "s"}`)
    .replace(/(\d+)\s*天游戏时间卡/g, "$1-Day Game Time Card")
    .replace(/(\d+)\s*天/g, "$1-Day");
}

const GIFT_BRAND_NAME_EN: Record<string, string> = {
  "PlayStation Store (PSN)": "PlayStation Store (PSN)",
  "Xbox / Game Pass": "Xbox / Game Pass",
  "Nintendo eShop": "Nintendo eShop",
  "Amazon 亚马逊": "Amazon",
  "Airbnb 爱彼迎": "Airbnb",
  "Minecraft 我的世界": "Minecraft",
  "Blizzard 暴雪战网 Battle.net": "Blizzard Battle.net",
  "Twitch 直播平台": "Twitch",
  "Google Play 谷歌商店": "Google Play",
  "Steam 钱包充值卡": "Steam Wallet",
  "Netflix 奈飞礼品卡": "Netflix",
  "OpenAI / ChatGPT 官方礼品卡": "OpenAI / ChatGPT Gift Card",
  "Roblox 罗布乐思": "Roblox",
  "Valorant / Riot 拳头点卡": "Valorant / Riot Games",
  "Uber / Uber Eats 优步": "Uber / Uber Eats",
  "DoorDash 外卖礼品卡": "DoorDash",
  "Walmart 沃尔玛礼品卡": "Walmart",
  "Shopee 虾皮礼品卡": "Shopee",
  "NordVPN 官方订阅激活码": "NordVPN",
  "Flightgift 全球机票礼品卡": "Flightgift",
  "Discord Nitro 官方礼品卡": "Discord Nitro",
};

function trBrandName(raw: string): string {
  return GIFT_BRAND_NAME_EN[raw.trim()] ?? raw.trim();
}

/**
 * Lazy-loaded dynamic pattern rules for ALL 12 Gift Card brand detail views
 * (Apple 29 regions + 11 brands in gift-card-brand-catalog.ts).
 * Loaded ONLY when locale === "en" (0 kB overhead for zh-CN users).
 */
export const GIFTCARD_BRANDS_DYNAMIC_PATTERNS: ReadonlyArray<DynamicPatternRule> = [
  // =========================================================================
  // 1. Shared BrandGiftCardProductDetails & AppleGiftCardProductDetails Shell
  // =========================================================================
  {
    pattern: /^([A-Za-z0-9 &./-]+?)\s*·\s*([^\s(]+(?:\s*\/\s*[^\s(]+)?)\s*\(([A-Z]{2})\)$/,
    replace: (m) => `${m[1].trim()} · ${trRegion(m[2])} (${m[3]})`,
  },
  {
    pattern: /^([^\s()（）]+)\s*\(([A-Z]{2})\)$/,
    replace: (m) => `${trRegion(m[1])} (${m[2]})`,
  },
  {
    pattern: /^(.+?)（([A-Z]{2})\s*\/\s*([A-Z]{3})）$/,
    replace: (m) => `${trRegion(m[1])} (${m[2]} / ${m[3]})`,
  },
  {
    pattern: /^([A-Z]{2})\s*原生区$/,
    replace: (m) => `${m[1]} Native Region`,
  },
  {
    pattern: /^②\s*严格对应\s*(.+?)\s*\(([A-Z]{2})\)$/,
    replace: (m) => `② Strictly ${trRegion(m[1])} (${m[2]})`,
  },
  {
    pattern: /^(.+?)\s*~\s*(.+?)（共\s*(\d+)\s*档可选）（币种：([A-Z]{3})）$/,
    replace: (m, tr) => `${trDenomPart(m[1], tr)} – ${trDenomPart(m[2], tr)} (${m[3]} tiers · Currency: ${m[4]})`,
  },
  {
    pattern: /^(.+?)\s*~\s*(.+?)（共\s*(\d+)\s*档可选）$/,
    replace: (m, tr) => `${trDenomPart(m[1], tr)} – ${trDenomPart(m[2], tr)} (${m[3]} tiers)`,
  },
  {
    pattern: /^(.+?)\s*~\s*(.+?)（共\s*(\d+)\s*档）$/,
    replace: (m, tr) => `${trDenomPart(m[1], tr)} – ${trDenomPart(m[2], tr)} (${m[3]} options)`,
  },
  {
    pattern: /^(.+?)（共\s*(\d+)\s*档）$/,
    replace: (m, tr) => `${trDenomPart(m[1], tr)} (${m[2]} options)`,
  },
  {
    pattern: /^(.+?)（币种：([A-Z]{3})）$/,
    replace: (m, tr) => `${trDenomPart(m[1], tr)} (Currency: ${m[2]})`,
  },
  {
    pattern: /^(\d+)\s*个官方档位\s*\(([A-Z]{3})\)$/,
    replace: (m) => `${m[1]} Official Tiers (${m[2]})`,
  },
  {
    pattern: /^按右侧所选\s*([A-Z]{3})\s*规格档位为准$/,
    replace: (m) => `Per selected ${m[1]} option on the right panel`,
  },
  {
    pattern: /^充值后能买什么？(.+?)\s*四大热门消费场景$/,
    replace: (m) => `What Can You Buy? Top 4 ${trBrandName(m[1])} Uses`,
  },
  {
    pattern: /^兑换至您的\s*(.+?)\s*账号后，下列官方核心内容与会员服务均可直接抵扣消费。$/,
    replace: (m) =>
      `Once redeemed to your ${trRegion(m[1])} account, spend your balance directly on the official content and subscriptions below.`,
  },
  {
    pattern: /^(.+?)区常年具备明显汇率与定价优势，是开通会员、购买数字版大作或日常充值的省钱热门区；兑换前请确认您的账号国家\/地区与本卡一致。$/,
    replace: (m) =>
      `${trRegion(m[1])} offers strong regional pricing on memberships, digital games, and top-ups. Confirm your account country matches before redeeming.`,
  },
  {
    pattern: /^(.+?)区拥有完善的中文支持与热门内容库，兑换流畅稳定，深受国内玩家与海外华人用户欢迎。$/,
    replace: (m) =>
      `${trRegion(m[1])} features a rich catalog, smooth redemption, and strong regional support for global players.`,
  },
  {
    pattern: /^本商品为官方正版数字卡密直供，专供(.+?)\s*\(([A-Z]{2})\)\s*区域账号使用，充值入账后按官方规则永久有效。$/,
    replace: (m) =>
      `Directly sourced from licensed global distributors for ${trRegion(m[1])} (${m[2]}) accounts. Redeemed credit follows official permanent-validity terms.`,
  },

  // =========================================================================
  // 2. Apple Gift Card Product Details (29 Regions)
  // =========================================================================
  {
    pattern: /^支持支付宝 \/ 微信 \/ USDT \/ 站内余额结算，无需申请(.+?)当地银行卡即可轻松为账户充值。$/,
    replace: (m) =>
      `Pay with Alipay, WeChat Pay, USDT, or store balance — no local ${trRegion(m[1])} bank card required.`,
  },
  {
    pattern: /^专享(.+?)生态$/,
    replace: (m) => `Full ${trRegion(m[1])} Ecosystem`,
  },
  {
    pattern: /^畅享(.+?)低价区汇率红利，开通各类流媒体、云存储与 AI 会员更具性价比。$/,
    replace: (m) =>
      `Take advantage of competitive ${trRegion(m[1])} pricing on streaming, iCloud+, and AI subscriptions.`,
  },
  {
    pattern: /^完整覆盖(.+?)官方 App Store 应用、游戏、音乐及云服务内购场景。$/,
    replace: (m) =>
      `Works across official ${trRegion(m[1])} App Store apps, games, Apple Music, and iCloud+ purchases.`,
  },
  {
    pattern: /^确认账号为(.+)$/,
    replace: (m) => `Verify ${trRegion(m[1])} Account Region`,
  },
  {
    pattern: /^打开 iPhone \/ iPad「App Store」，点击右上角头像，核对您的 Apple ID 国家\/地区为【(.+?)】。$/,
    replace: (m) =>
      `Open the App Store on iPhone or iPad, tap your profile icon, and confirm your Apple ID country/region is ${trRegion(m[1])}.`,
  },
  {
    pattern: /^粘贴 16 位兑换码并点击右上角「兑换」，页面立即显示\s*([A-Z]{3})\s*账户余额到账，可直接消费。$/,
    replace: (m) =>
      `Paste the 16-digit PIN and tap "Redeem" — your ${m[1]} balance credits instantly and is ready to spend.`,
  },
  {
    pattern: /^登录(.+?)\s*Apple ID$/,
    replace: (m) => `Sign In to Your ${trRegion(m[1])} Apple ID`,
  },
  {
    pattern: /^打开 Mac 电脑上的「App Store」，点击左下角登录并确认当前账户所属地区为【(.+?)】。$/,
    replace: (m) =>
      `Open the Mac App Store, sign in at bottom-left, and verify your Apple ID country/region is ${trRegion(m[1])}.`,
  },
  {
    pattern: /^(.+?)\s*\(([A-Z]{2})\)\s*—\s*仅限(.+?)\s*Apple ID 兑换使用$/,
    replace: (m) => `${trRegion(m[1])} (${m[2]}) — Strictly for ${trRegion(m[3])} Apple IDs only`,
  },
  {
    pattern: /^中国区或其他国家的 Apple ID 可以兑换这张(.+?)礼品卡吗？$/,
    replace: (m) => `Can an Apple ID from another country redeem this ${trRegion(m[1])} gift card?`,
  },
  {
    pattern: /^不可以。Apple 礼品卡严格实行国家\/地区隔离，本商品仅限账户地区为【(.+?)\s*\(([A-Z]{2})\)】的 Apple ID 兑换。如果兑换到其他地区账号，App Store 会提示“此代码只能在其他国家\/地区的店面中使用”。$/,
    replace: (m) =>
      `No. Apple Gift Cards are strictly region-locked and only work on ${trRegion(m[1])} (${m[2]}) Apple IDs. Other regions will show "This code must be redeemed in a different storefront."`,
  },
  {
    pattern: /^我还没有(.+?)\s*Apple ID，可以在本站一起买吗？$/,
    replace: (m) => `I don't have a ${trRegion(m[1])} Apple ID yet — can I buy one here too?`,
  },
  {
    pattern: /^兑换至您的\s*(.+?)\s*Apple 账户余额后，全苹果生态服务均可直接抵扣消费。$/,
    replace: (m) =>
      `Once redeemed to your ${trRegion(m[1])} Apple Account balance, spend it across the entire Apple ecosystem.`,
  },
  {
    pattern: /^专用卡密，\s*仅可兑换到地区设置为【(.+?)】的 Apple ID 中。国区、美区或其他欧盟国家账号均无法兑换，跨区误买不支持退换。$/,
    replace: (m) =>
      ` PIN — valid ONLY for Apple IDs set to ${trRegion(m[1])}. Cannot be redeemed on other regions; cross-region orders are non-refundable.`,
  },
  {
    pattern: /^还没有\s*(.+?)\s*Apple ID？站内提供多国全新\/老号独享账号$/,
    replace: (m) => `Need a ${trRegion(m[1])} Apple ID? Browse our dedicated fresh & aged global Apple IDs`,
  },

  // =========================================================================
  // 3. PlayStation Store (PSN) Templates
  // =========================================================================
  {
    pattern: /^适用于\s*(.+?)区\s*\(([A-Z]{3})\)\s*PlayStation Network 账号钱包充值。免绑海外信用卡、零黑卡封号风险，支持购买 PlayStation Store 数字版游戏、DLC 扩展包及开通\/续费 PS Plus 档位会员。$/,
    replace: (m) =>
      `Top up your ${trRegion(m[1])} (${m[2]}) PlayStation Network wallet with zero credit card needed and zero chargeback ban risk. Buy digital games, DLCs, and PS Plus memberships.`,
  },
  {
    pattern: /^无需申请(.+?)当地银行卡或 PayPal，直接用人民币\/余额为您的(.+?)\s*PSN 钱包充入官方余额。$/,
    replace: (m) =>
      `No local ${trRegion(m[1])} bank card or PayPal needed — fund your ${trRegion(m[2])} PSN wallet directly via Alipay, WeChat Pay, USDT, or balance.`,
  },
  {
    pattern: /^核对 PSN 为(.+)$/,
    replace: (m) => `Verify ${trRegion(m[1])} PSN Region`,
  },
  {
    pattern: /^在主机上登录国家\/地区设置为【(.+?)】的 PlayStation 账号，确保商店货币为\s*([A-Z]{3})。$/,
    replace: (m) =>
      `Sign in to your ${trRegion(m[1])} PlayStation account on your console and verify the Store currency is ${m[2]}.`,
  },
  {
    pattern: /^核对页面显示的\s*([A-Z]{3})\s*面额无误后点击「兑换」，资金即刻充入 PSN 钱包。$/,
    replace: (m) =>
      `Confirm the ${m[1]} amount shown and select "Redeem" — funds credit to your PSN wallet immediately.`,
  },
  {
    pattern: /^打开 store\.playstation\.com 或手机 PlayStation App，登录您的【(.+?)】账号。$/,
    replace: (m) =>
      `Open store.playstation.com or the PlayStation App and sign in to your ${trRegion(m[1])} account.`,
  },
  {
    pattern: /^钱包\s*([A-Z]{3})\s*余额秒到账$/,
    replace: (m) => `${m[1]} Wallet Credits Instantly`,
  },
  {
    pattern: /^本商品为【(.+?)\s*\/\s*([A-Z]{3})】专用 PSN 礼品卡，仅限注册地区为(.+?)的 PlayStation 账号使用。港服、美服、日服、土服彼此完全隔离，跨区购买无法兑换且不支持退换。$/,
    replace: (m) =>
      `This PSN card is strictly for ${trRegion(m[1])} (${m[2]}) PlayStation accounts. Regional storefronts (HK, US, JP, TR, etc.) are completely isolated; cross-region orders cannot be redeemed or refunded.`,
  },
  {
    pattern: /^我的港服\/国行账号可以兑换这张(.+?)\s*PSN 礼品卡吗？$/,
    replace: (m) => `Can my HK or other-region PSN account redeem this ${trRegion(m[1])} card?`,
  },
  {
    pattern: /^不可以。PSN 礼品卡严格绑定账号注册时选定的国家\/地区，本卡仅限【(.+?)\s*\(([A-Z]{3})\)】账号兑换。如果您的账号属于其他区，请返回 PlayStation 分类选择对应国家的商品。$/,
    replace: (m) =>
      `No. PSN gift cards are locked to the account's registered country — this card works ONLY for ${trRegion(m[1])} (${m[2]}) accounts. Select your matching country under PlayStation.`,
  },
  {
    pattern: /^(.+?)\s*\(([A-Z]{2})\)\s*—\s*仅限(.+?)\s*PlayStation Network 账号$/,
    replace: (m) => `${trRegion(m[1])} (${m[2]}) — ${trRegion(m[3])} PlayStation Network accounts only`,
  },

  // =========================================================================
  // 4. Xbox / Game Pass Templates
  // =========================================================================
  {
    pattern: /^适用于\s*(.+?)区\s*\(([A-Z]{3})\)\s*微软 \/ Xbox 账号余额充值或对应区域 Xbox Game Pass 会员兑换。支持 Xbox Series X\|S、Xbox One 及 Windows PC 微软商店双端消费，官方直供不封号。$/,
    replace: (m) =>
      `Top up your ${trRegion(m[1])} (${m[2]}) Microsoft / Xbox balance or redeem Xbox Game Pass. Works across Xbox Series X|S, Xbox One, and Windows Microsoft Store.`,
  },
  {
    pattern: /^无需准备(.+?)本地信用卡，支付宝 \/ 微信 \/ USDT \/ 余额直接购买，即刻拿到 25 位官方码。$/,
    replace: (m) =>
      `No local ${trRegion(m[1])} credit card needed — pay with Alipay, WeChat Pay, USDT, or balance for an instant 25-digit official code.`,
  },
  {
    pattern: /^在 account\.microsoft\.com 确认您的账号国家\/地区已设置为【(.+?)】（低价区建议配合同区纯净网络）。$/,
    replace: (m) =>
      `Confirm your account region at account.microsoft.com is set to ${trRegion(m[1])} (use a clean matching-region IP for value regions).`,
  },
  {
    pattern: /^核对\s*([A-Z]{3})\s*权益并确认$/,
    replace: (m) => `Confirm ${m[1]} Credit / Plan`,
  },
  {
    pattern: /^在 Xbox 主机按西瓜键打开「Store」，或在 Windows 打开「Xbox App」并登录【(.+?)】账号。$/,
    replace: (m) =>
      `Open Store on your Xbox console or the Xbox App on Windows and sign in to your ${trRegion(m[1])} account.`,
  },
  {
    pattern: /^完成\s*([A-Z]{3})\s*充值生效$/,
    replace: (m) => `${m[1]} Credit Activated`,
  },
  {
    pattern: /^本卡密仅限【(.+?)\s*\(([A-Z]{3})\)】区域使用。微软对土耳其、巴西、阿根廷、印度等低价区实行严格地域校验，兑换此类区域代码时请确保账号地区与当前网络 IP 均与目标区一致。$/,
    replace: (m) =>
      `Valid strictly for ${trRegion(m[1])} (${m[2]}). Microsoft enforces strict region & IP checks on value regions (Turkey, Brazil, Argentina, India, etc.) — match both account country and IP when redeeming.`,
  },
  {
    pattern: /^这是微软检测到您当前账号区域或网络 IP 与【(.+?)】不一致。请先在微软账户个人资料将国家\/地区改为【(.+?)】，并切换至对应地区的干净网络后打开浏览器无痕窗口访问 redeem\.microsoft\.com 重新兑换。$/,
    replace: (m) =>
      `Microsoft detected a mismatch between your account country/IP and ${trRegion(m[1])}. Set your profile country to ${trRegion(m[2])}, switch to a clean matching IP, and retry at redeem.microsoft.com in incognito mode.`,
  },
  {
    pattern: /^(.+?)\s*\(([A-Z]{2})\)\s*—\s*仅限(.+?)\s*Microsoft \/ Xbox 账号$/,
    replace: (m) => `${trRegion(m[1])} (${m[2]}) — ${trRegion(m[3])} Microsoft / Xbox accounts only`,
  },

  // =========================================================================
  // 5. Nintendo eShop Templates
  // =========================================================================
  {
    pattern: /^适用于\s*(.+?)区\s*\(([A-Z]{3})\)\s*Nintendo Account eShop 余额充值或 Switch Online 联机会员激活。杜绝黑卡 BAN 机隐患，轻松购入任亏券、第一方独占大作与 DLC，支持 Switch 全系列主机及网页端兑换。$/,
    replace: (m) =>
      `Fund your ${trRegion(m[1])} (${m[2]}) Nintendo eShop wallet or activate Switch Online. 100% genuine codes with zero console-ban risk — buy Game Vouchers, exclusives, and DLCs on Switch or web.`,
  },
  {
    pattern: /^无需申请(.+?)本地信用卡或解决 PayPal 锁区问题，输入 16 位代码余额即刻到账。$/,
    replace: (m) =>
      `No local ${trRegion(m[1])} credit card or region-locked PayPal required — enter the 16-digit PIN for instant credit.`,
  },
  {
    pattern: /^确认账号地区为【(.+?)】$/,
    replace: (m) => `Verify Region Is ${trRegion(m[1])}`,
  },
  {
    pattern: /^先在 accounts\.nintendo\.com 确认您的 Nintendo Account 国家\/地区为【(.+?)】（注意：有余额时无法直接换区）。$/,
    replace: (m) =>
      `Confirm your Nintendo Account country at accounts.nintendo.com is ${trRegion(m[1])} (note: accounts with remaining balance cannot switch regions).`,
  },
  {
    pattern: /^确认\s*([A-Z]{3})\s*余额\/会员入账$/,
    replace: (m) => `Confirm ${m[1]} Funds / Membership`,
  },
  {
    pattern: /^手机或电脑打开 ec\.nintendo\.com\/redeem 并登录地区为【(.+?)】的任天堂账号。$/,
    replace: (m) =>
      `Visit ec.nintendo.com/redeem on mobile or desktop and sign in to your ${trRegion(m[1])} Nintendo Account.`,
  },
  {
    pattern: /^系统将展示对应的\s*([A-Z]{3})\s*充值金额或 Switch Online 会员时长。$/,
    replace: (m) =>
      `The page will display your ${m[1]} credit amount or Nintendo Switch Online membership term.`,
  },
  {
    pattern: /^本卡密仅限账号国家设置为【(.+?)\s*\(([A-Z]{3})\)】的 Nintendo Account 使用。特别提醒：当账户内留有未花完的余额时，任天堂不允许随意切换国家\/地区（或切换可能提示需清空余额），建议按需选购合适面额。$/,
    replace: (m) =>
      `Valid strictly for ${trRegion(m[1])} (${m[2]}) Nintendo Accounts. Note: Nintendo blocks region changes while unspent eShop balance remains, so pick denominations that match your budget.`,
  },
  {
    pattern: /^前提是您的账号当前余额必须为 0 且没有开启自动续费订阅。若余额为 0，可先去 accounts\.nintendo\.com 将国家\/地区改为【(.+?)】，再使用本【(.+?)】点卡充值。$/,
    replace: (m) =>
      `Yes, as long as your current balance is 0 with no active auto-renewal. Switch your country to ${trRegion(m[1])} at accounts.nintendo.com first, then redeem this ${trRegion(m[2])} card.`,
  },
  {
    pattern: /^(.+?)\s*\(([A-Z]{2})\)\s*—\s*仅限(.+?)\s*Nintendo Account 账号$/,
    replace: (m) => `${trRegion(m[1])} (${m[2]}) — ${trRegion(m[3])} Nintendo Accounts only`,
  },
  {
    pattern: /^我的任天堂账号目前在其他区服，可以改区到(.+?)再兑换吗？$/,
    replace: (m) => `My Nintendo Account is in another region. Can I switch it to ${trRegion(m[1])} to redeem?`,
  },
  {
    pattern: /^(.+?)\s*eShop 账号地区与结账需要注意什么？$/,
    replace: (m) => `What should I check for ${trRegion(m[1])} eShop region and checkout?`,
  },
  {
    pattern: /^本商品仅适用于国家\/地区设置为【(.+?)】、结算币种为\s*([A-Z]{3})\s*的 Nintendo Account 账号。兑换及购游前请先在 accounts\.nintendo\.com 核对账号国家\/地区与本卡密所属区域（(.+?)）完全一致，并按当地商店规则完成结账。$/,
    replace: (m) =>
      `This code works strictly with Nintendo Accounts set to ${trRegion(m[1])} (${m[2]}). Before redeeming or purchasing games, confirm at accounts.nintendo.com that your account region matches this ${trRegion(m[3])} card and follow local eShop checkout rules.`,
  },

  // =========================================================================
  // 6. Amazon Gift Card Templates
  // =========================================================================
  {
    pattern: /^适用于\s*(.+?)站\s*\(([A-Z]{3})\)\s*亚马逊官网余额充值（或对应区域 Prime 会员）。免绑海外双币卡、无砍单拒付烦恼，充入 Gift Card Balance 后下单直抵货款与运费，支持全站自营及第三方商品。$/,
    replace: (m) =>
      `Top up your ${trRegion(m[1])} (${m[2]}) Amazon Gift Card Balance (or Prime membership). No foreign card declines — pay for items, Kindle eBooks, and shipping seamlessly.`,
  },
  {
    pattern: /^本卡专用于(.+?)亚马逊官方站点，满足日淘动漫手办数码、欧淘母婴厨具、海外直邮等多元消费。$/,
    replace: (m) =>
      `Dedicated to the official ${trRegion(m[1])} Amazon store — ideal for electronics, collectibles, books, daily essentials, and cross-border shopping.`,
  },
  {
    pattern: /^访问【(.+?)】亚马逊官网$/,
    replace: (m) => `Open ${trRegion(m[1])} Amazon Store`,
  },
  {
    pattern: /^([A-Z]{3})\s*余额入账即可下单$/,
    replace: (m) => `${m[1]} Balance Ready to Shop`,
  },
  {
    pattern: /^切换 App 国家至【(.+?)】$/,
    replace: (m) => `Switch App Country to ${trRegion(m[1])}`,
  },
  {
    pattern: /^使用\s*([A-Z]{3})\s*余额结账$/,
    replace: (m) => `Pay With ${m[1]} Balance`,
  },
  {
    pattern: /^亚马逊不同国家网站账号\/余额彼此完全独立。本卡仅限【(.+?)站\s*\(([A-Z]{3})\)】使用，无法在美亚 amazon\.com 或其他国家站点兑换，请务必核对商品标题中的站点域名！$/,
    replace: (m) =>
      `Each Amazon country storefront is completely separate. This card works ONLY on ${trRegion(m[1])} (${m[2]}) — NOT on amazon.com or other domains. Double-check the target storefront before ordering!`,
  },
  {
    pattern: /^这张(.+?)亚马逊礼品卡可以在美亚 amazon\.com 用吗？$/,
    replace: (m) => `Can this ${trRegion(m[1])} Amazon Gift Card be used on amazon.com (US)?`,
  },
  {
    pattern: /^不可以！亚马逊各国家站点余额不互通。本商品仅限【(.+?)\s*\(([A-Z]{3})\)】对应站点使用（例如日亚仅限 amazon\.co\.jp，德亚仅限 amazon\.de）。$/,
    replace: (m) =>
      `No! Amazon storefront balances are not shared across countries. This card is strictly for ${trRegion(m[1])} (${m[2]}) only.`,
  },
  {
    pattern: /^(.+?)\s*\(([A-Z]{2})\)\s*专属站点\s*—\s*仅限该国独立域名兑换$/,
    replace: (m) => `${trRegion(m[1])} (${m[2]}) Storefront — Valid only on that country's Amazon domain`,
  },

  // =========================================================================
  // 7. Airbnb Gift Card Templates
  // =========================================================================
  {
    pattern: /^适用于\s*(.+?)区\s*\(([A-Z]{3})\)\s*Airbnb 账户余额充值。出境自由行、海外留学过渡住宿与商旅出差神器，无需担心国内双币卡境外验证失败，充入账户后永不过期且支持多张叠加支付房费。$/,
    replace: (m) =>
      `Top up your ${trRegion(m[1])} (${m[2]}) Airbnb balance for global stays and experiences. Avoid international card 3DS declines — credit never expires and stacks across multiple cards.`,
  },
  {
    pattern: /^本卡专用于(.+?)区域 Airbnb 账户，支持多档大额面值，出境游\/留学订房省心便捷。$/,
    replace: (m) =>
      `Dedicated to ${trRegion(m[1])} Airbnb accounts with flexible denominations for travel, study abroad, and extended stays.`,
  },
  {
    pattern: /^请确认您的 Airbnb 账号所在国家\/付款方式地区与【(.+?)\s*\(([A-Z]{3})\)】匹配（Airbnb 礼品卡按居住地\/币种发行）。$/,
    replace: (m) =>
      `Confirm your Airbnb account country/payment region matches ${trRegion(m[1])} (${m[2]}), as Airbnb cards are issued by residency & currency.`,
  },
  {
    pattern: /^([A-Z]{3})\s*余额永久入账$/,
    replace: (m) => `${m[1]} Credit Added Permanently`,
  },
  {
    pattern: /^登录您的【(.+?)】Airbnb 账号，点击右下角「个人资料（Profile）」。$/,
    replace: (m) => `Sign in to your ${trRegion(m[1])} Airbnb account and tap "Profile" at bottom-right.`,
  },
  {
    pattern: /^订房自动抵扣\s*([A-Z]{3})\s*房费$/,
    replace: (m) => `Auto-Applies ${m[1]} at Checkout`,
  },
  {
    pattern: /^根据 Airbnb 官方规则，礼品卡通常要求兑换人的账号居住地\/支付方式地区位于【(.+?)\s*\(([A-Z]{3})\)】。如果您持有的是中国大陆身份证认证的国区账号，可能无法兑换海外区 Airbnb 礼品卡，请务必确认您的账号支持【(.+?)】礼品卡后再下单！$/,
    replace: (m) =>
      `Per Airbnb rules, redemption requires an account with residency/payment method in ${trRegion(m[1])} (${m[2]}). Verify your account supports ${trRegion(m[3])} gift cards before purchasing.`,
  },
  {
    pattern: /^Airbnb 礼品卡受发行国家\/地区限制，本卡专供【(.+?)\s*\(([A-Z]{3})\)】地区账户使用（通常需要对应国家支付方式或居住地配置）。如果不确定，建议先买最小面额测试或咨询客服。$/,
    replace: (m) =>
      `Airbnb gift cards are region-restricted to ${trRegion(m[1])} (${m[2]}) accounts (matching residency/payment setup). If unsure, test with the smallest denomination first or contact support.`,
  },
  {
    pattern: /^充入\s*([A-Z]{3})\s*礼品卡余额后，可以预订其他国家的民宿吗？$/,
    replace: (m) => `After adding ${m[1]} credit, can I book stays in other countries?`,
  },
  {
    pattern: /^(.+?)\s*\(([A-Z]{2})\)\s*—\s*需对应(.+?)\s*Airbnb 账户兑换$/,
    replace: (m) => `${trRegion(m[1])} (${m[2]}) — Requires matching ${trRegion(m[3])} Airbnb account`,
  },

  // =========================================================================
  // 8. Minecraft Templates
  // =========================================================================
  {
    pattern: /^覆盖 Minecraft Java & Bedrock 国际版正版游戏激活码及 Minecoins 商城点数卡（(.+?)\s*\/\s*([A-Z]{3})）。绑定您本人微软账号永久拥有正版资格，畅玩 Hypixel 等国际大服与官方市场海量模组皮肤！$/,
    replace: (m) =>
      `Official Minecraft Java & Bedrock Edition keys and Minecoins packs (${trRegion(m[1])} / ${m[2]}). Bind permanently to your own Microsoft account for Hypixel, servers, mods, and Marketplace content.`,
  },
  {
    pattern: /^先登录 account\.microsoft\.com 确认您的个人微软账号地区与商品版本（(.+?)）匹配。$/,
    replace: (m) =>
      `Sign in at account.microsoft.com to confirm your Microsoft account region matches the product edition (${trRegion(m[1])}).`,
  },
  {
    pattern: /^使用浏览器登录您准备绑定正版资格的 Microsoft 账号（核对地区：(.+?)）。$/,
    replace: (m) =>
      `Sign in via browser to the Microsoft account you want to bind (verify region: ${trRegion(m[1])}).`,
  },
  {
    pattern: /^标注「国际版 \(XI\)」的通常适用于大多数海外区域微软账号；标注具体国家（如【(.+?)】）的请务必先将微软账号国家\/地区调整为对应区域再兑换，避免提示跨区限制。$/,
    replace: (m) =>
      `"Global (XI)" keys work on most international Microsoft accounts; country-specific keys (e.g., ${trRegion(m[1])}) require matching your Microsoft profile region before redeeming.`,
  },
  {
    pattern: /^请登录 account\.microsoft\.com 将个人资料中的国家\/地区修改为商品对应的区域（(.+?)，国际版常见建议美区），并刷新网络后在浏览器无痕模式重试兑换。$/,
    replace: (m) =>
      `Update your country/region at account.microsoft.com to match (${trRegion(m[1])}; US is recommended for Global keys), refresh your IP, and retry in incognito mode.`,
  },
  {
    pattern: /^(.+?)\s*\(([A-Z]{2})\)\s*·\s*官方正版国际服（不支持网易中国版）$/,
    replace: (m) => `${trRegion(m[1])} (${m[2]}) · Official Global Edition (Not compatible with NetEase China Edition)`,
  },

  // =========================================================================
  // 9. Blizzard Battle.net Templates
  // =========================================================================
  {
    pattern: /^适用于\s*(.+?)\s*\(([A-Z]{3})\)\s*暴雪战网国际服 Battle\.net 账户余额充值（或对应区域魔兽世界 60 天游戏时间）。免外币卡直充战网点，畅买《魔兽世界》月卡资料片、《暗黑破坏神4》《炉石传说》《守望先锋2》礼包！$/,
    replace: (m) =>
      `Top up your ${trRegion(m[1])} (${m[2]}) Battle.net Balance (or WoW 60-Day Game Time). Buy World of Warcraft expansions, Diablo IV, Hearthstone bundles, and Overwatch 2 Coins without a foreign card.`,
  },
  {
    pattern: /^专供【(.+?)】国际服战网账号使用，直充官方余额，不经过第三方代登账号。$/,
    replace: (m) =>
      `Dedicated to ${trRegion(m[1])} Battle.net accounts — redeem directly yourself with zero password sharing.`,
  },
  {
    pattern: /^核对战网账号结算币种为\s*([A-Z]{3})$/,
    replace: (m) => `Verify Battle.net Currency Is ${m[1]}`,
  },
  {
    pattern: /^登录 account\.battle\.net，在账号详情确认您的注册国家\/结算货币与【(.+?)\s*\(([A-Z]{3})\)】一致。$/,
    replace: (m) =>
      `Sign in at account.battle.net and verify your registered country and currency match ${trRegion(m[1])} (${m[2]}).`,
  },
  {
    pattern: /^([A-Z]{3})\s*余额\/时间秒入账$/,
    replace: (m) => `${m[1]} Balance / Time Credited`,
  },
  {
    pattern: /^登录您的【(.+?)】国际服战网账号。$/,
    replace: (m) => `Sign in to your ${trRegion(m[1])} Battle.net account.`,
  },
  {
    pattern: /^查收\s*([A-Z]{3})\s*战网点数$/,
    replace: (m) => `Receive ${m[1]} Battle.net Balance`,
  },
  {
    pattern: /^暴雪战网礼品卡严格按账号注册地区与钱包币种隔离。本商品为【(.+?)\s*\/\s*([A-Z]{3})】专用卡密，不能充入网易中国国服战网、台湾亚服（TWD）或其他不同币种的战网账号！$/,
    replace: (m) =>
      `Battle.net codes are strictly currency-locked. This code works ONLY for ${trRegion(m[1])} (${m[2]}) accounts — NOT China, Taiwan (TWD), or other currencies.`,
  },
  {
    pattern: /^不能！暴雪战网国服、台服\(TWD\)、美服\(USD\)、欧服\(EUR\) 钱包币种完全独立。本卡仅限结算币种为【([A-Z]{3})】的【(.+?)】战网账号使用。$/,
    replace: (m) =>
      `No! Battle.net wallet currencies (CN, TW/TWD, US/USD, EU/EUR) are strictly separate. This card works ONLY for ${trRegion(m[2])} accounts billed in ${m[1]}.`,
  },
  {
    pattern: /^(.+?)\s*\(([A-Z]{2})\)\s*—\s*仅限结算币种为\s*([A-Z]{3})\s*的国际服战网账号$/,
    replace: (m) => `${trRegion(m[1])} (${m[2]}) — Only for Battle.net accounts billed in ${m[3]}`,
  },

  // =========================================================================
  // 10. Twitch Gift Card Templates
  // =========================================================================
  {
    pattern: /^适用于\s*(.+?)区\s*\(([A-Z]{3})\)\s*Twitch 账户余额充值。免绑海外信用卡即可畅享主播频道订阅、送礼订阅（Gift Subs）、购买 Bits 互动打赏及开通 Twitch Turbo 全站免广告特权，还能搭配领取各类游戏掉宝与订阅福利！$/,
    replace: (m) =>
      `Top up your ${trRegion(m[1])} (${m[2]}) Twitch Gift Card Balance for channel Subs, Gift Subs, Bits, Twitch Turbo ad-free viewing, and game Drops — no foreign card required.`,
  },
  {
    pattern: /^本卡专用于【(.+?)】区域 Twitch 账户消费，支持多档灵活面额随用随充。$/,
    replace: (m) =>
      `Dedicated to ${trRegion(m[1])} Twitch accounts with flexible denominations for web checkout.`,
  },
  {
    pattern: /^核对账户区域为【(.+?)】$/,
    replace: (m) => `Verify Account Region Is ${trRegion(m[1])}`,
  },
  {
    pattern: /^请确认您使用的 Twitch 账户所在区域及网络环境与【(.+?)\s*\(([A-Z]{3})\)】一致。$/,
    replace: (m) =>
      `Ensure your Twitch account region and network location match ${trRegion(m[1])} (${m[2]}).`,
  },
  {
    pattern: /^([A-Z]{3})\s*钱包余额即刻入账$/,
    replace: (m) => `${m[1]} Balance Credited Instantly`,
  },
  {
    pattern: /^自动优先扣除\s*([A-Z]{3})\s*余额$/,
    replace: (m) => `Auto-Deducts ${m[1]} Balance`,
  },
  {
    pattern: /^Twitch 礼品卡仅限在对应国家\/地区和对应币种环境下兑换与使用。本卡为【(.+?)\s*\(([A-Z]{3})\)】专用卡密，兑换时建议网络环境与所在地区一致，跨区使用可能报错。$/,
    replace: (m) =>
      `Twitch gift cards must be redeemed in their issued country & currency — this card is strictly for ${trRegion(m[1])} (${m[2]}). Match your IP region when redeeming.`,
  },
  {
    pattern: /^这张(.+?)\s*Twitch 礼品卡可以跨区使用吗？$/,
    replace: (m) => `Can this ${trRegion(m[1])} Twitch Gift Card be redeemed in another region?`,
  },
  {
    pattern: /^不可以。Twitch 官方对礼品卡实施国家\/币种校验，本卡专供【(.+?)\s*\(([A-Z]{3})\)】地区兑换使用，请确保账户区域与网络出口匹配。$/,
    replace: (m) =>
      `No. Twitch enforces country and currency checks — this card works strictly for ${trRegion(m[1])} (${m[2]}).`,
  },
  {
    pattern: /^(.+?)\s*\(([A-Z]{2})\)\s*—\s*仅限(.+?)\s*\(([A-Z]{3})\)\s*Twitch 网页端兑换$/,
    replace: (m) => `${trRegion(m[1])} (${m[2]}) — ${trRegion(m[3])} (${m[4]}) Twitch web redemption only`,
  },

  // =========================================================================
  // 11. Google Play Gift Card Templates
  // =========================================================================
  {
    pattern: /^适用于\s*(.+?)区\s*\(([A-Z]{3})\)\s*Google Play 账号余额充值。免绑海外信用卡，畅买 Google Play 正版 App、海外手游月卡礼包、Google One 云存储、YouTube Premium 及支持谷歌内购的 AI 工具。$/,
    replace: (m) =>
      `Fund your ${trRegion(m[1])} (${m[2]}) Google Play balance for Android apps, mobile games, Google One, YouTube Premium, and AI subscriptions — no foreign card required.`,
  },
  {
    pattern: /^本卡专供【(.+?)】谷歌商店账号使用，满足各区手游课金、应用订阅与影音会员需求。$/,
    replace: (m) =>
      `Dedicated to ${trRegion(m[1])} Google Play accounts for mobile gaming IAP, app purchases, and subscriptions.`,
  },
  {
    pattern: /^核对谷歌付款资料与 IP 均为【(.+?)】$/,
    replace: (m) => `Match Payments Profile & IP to ${trRegion(m[1])}`,
  },
  {
    pattern: /^打开 pay\.google\.com 确认您的付款资料国家为【(.+?)】，且当前手机节点为【(.+?)】纯净住宅\/稳定 IP（非常重要！）。$/,
    replace: (m) =>
      `Verify your Payments Profile at pay.google.com is set to ${trRegion(m[1])} AND your device IP is a clean ${trRegion(m[2])} residential/stable IP (critical!).`,
  },
  {
    pattern: /^确认\s*([A-Z]{3})\s*余额入账$/,
    replace: (m) => `Confirm ${m[1]} Credit Added`,
  },
  {
    pattern: /^先确保电脑浏览器网络出口位于【(.+?)】，避免使用多人共享机场节点。$/,
    replace: (m) =>
      `Ensure your browser exit IP is located in ${trRegion(m[1])} — avoid crowded shared datacenter proxies.`,
  },
  {
    pattern: /^登录地区为【(.+?)】的 Google 账号。$/,
    replace: (m) => `Sign in to your ${trRegion(m[1])} Google account.`,
  },
  {
    pattern: /^兑换成功的\s*([A-Z]{3})\s*余额会自动同步到您的安卓手机 Play 商店。$/,
    replace: (m) => `Your redeemed ${m[1]} balance syncs automatically to Google Play on your Android device.`,
  },
  {
    pattern: /^Google Play 近年实行全球最严厉的锁区机制：如果您人在非【(.+?)】地区、或使用低质量共享代理 IP 兑换\/消费，谷歌极可能提示「需要更多信息才能兑换 \/ 您只能在\s*(.+?)\s*使用此余额」。强烈建议先买最小面额测试您的网络与账号环境！$/,
    replace: (m) =>
      `Google Play enforces strict geographic checks: redeeming or spending outside ${trRegion(m[1])} or over low-trust proxies can trigger "We need more info" or "Can only be used in ${trRegion(m[2])}". Always test with the smallest denomination first!`,
  },
  {
    pattern: /^这是谷歌在消费环节同样校验您的网络 IP 与设备定位。消费时请同样保持【(.+?)】纯净节点，关闭手机定位授权给 Play 服务，并确保 pay\.google\.com 中仅保留【(.+?)】一个付款资料。$/,
    replace: (m) =>
      `Google also checks IP and location during in-app purchases. Keep a clean ${trRegion(m[1])} IP, revoke location access for Play Services, and keep ONLY a single ${trRegion(m[2])} profile at pay.google.com.`,
  },
  {
    pattern: /^我的美区\/日区账号可以混用这张(.+?)卡吗？$/,
    replace: (m) => `Can my US/JP Google account redeem this ${trRegion(m[1])} card?`,
  },
  {
    pattern: /^不可以。本卡严格限定【(.+?)\s*\(([A-Z]{3})\)】Google Play 账号，跨区无法兑换。$/,
    replace: (m) => `No. Strictly limited to ${trRegion(m[1])} (${m[2]}) Google Play accounts.`,
  },
  {
    pattern: /^(.+?)\s*\(([A-Z]{2})\)\s*—\s*需账号地区、付款资料、网络 IP 均为(.+)$/,
    replace: (m) => `${trRegion(m[1])} (${m[2]}) — Account, Payments Profile & IP must all be ${trRegion(m[3])}`,
  },

  // =========================================================================
  // 12. Steam Wallet Templates
  // =========================================================================
  {
    pattern: /^适用于结算货币为\s*([A-Z]{3})\s*的\s*(.+?)区\s*Steam 账号钱包充值。官方正规持牌直供，彻底远离低价黑卡\/饰品倒余额导致的 Steam 红信封号风险，畅买夏促冬促史低 3A 大作、CS2 皮肤与游戏内购！$/,
    replace: (m) =>
      `Fund your ${trRegion(m[2])} (${m[1]}) Steam Wallet with 100% genuine licensed codes — zero red-alert ban risk. Buy AAA deals, CS2 items, DLCs, and unlock $5 limited accounts.`,
  },
  {
    pattern: /^本卡专供【(.+?)】商店币种的 Steam 账号，满足外区账号稳定充值与日常买游戏刚需。$/,
    replace: (m) =>
      `Dedicated to ${trRegion(m[1])} Steam store currency accounts for safe everyday top-ups and sales.`,
  },
  {
    pattern: /^核对 Steam 钱包币种为\s*([A-Z]{3})$/,
    replace: (m) => `Verify Steam Currency Is ${m[1]}`,
  },
  {
    pattern: /^打开 Steam 账户明细，确认您当前的商店国家\/钱包货币为【(.+?)\s*\/\s*([A-Z]{3})】（Valve 已禁止大多数跨币种充值卡兑换）。$/,
    replace: (m) =>
      `Check Steam Account Details to confirm your store country/currency is ${trRegion(m[1])} / ${m[2]} (Valve blocks most cross-currency wallet codes).`,
  },
  {
    pattern: /^([A-Z]{3})\s*余额即刻到账$/,
    replace: (m) => `${m[1]} Funds Added Instantly`,
  },
  {
    pattern: /^登录您的【(.+?)\s*\(([A-Z]{3})\)】Steam 账号。$/,
    replace: (m) => `Sign in to your ${trRegion(m[1])} (${m[2]}) Steam account.`,
  },
  {
    pattern: /^右上角\s*([A-Z]{3})\s*余额即时更新$/,
    replace: (m) => `${m[1]} Balance Updates Instantly`,
  },
  {
    pattern: /^Valve 官方已规定：数字钱包充值码必须与账号当前钱包货币完全一致！本商品为【([A-Z]{3})\s*\((.+?)\)】专用码，国区人民币 \(CNY\) 或其他不同币种账号将提示「无法在您的国家\/地区激活」，下单前请务必核对账号右上角钱包货币！$/,
    replace: (m) =>
      `Valve requires wallet codes to match your Steam account currency exactly! This code is strictly for ${m[1]} (${trRegion(m[2])}) — CNY or other currencies will fail to activate. Check your wallet currency first!`,
  },
  {
    pattern: /^我的 Steam 国区账号（CNY）能用这张\s*([A-Z]{3})\s*充值卡吗？$/,
    replace: (m) => `Can my China (CNY) Steam account redeem this ${m[1]} wallet code?`,
  },
  {
    pattern: /^不可以！Valve 已经关闭绝大多数跨币种充值卡自动换汇功能。本卡仅限钱包货币为【([A-Z]{3})】的【(.+?)】账号充值（若为全新从未消费过的空白号，需确认注册地区及首次激活规则）。$/,
    replace: (m) =>
      `No! Valve disabled cross-currency auto-conversion for most wallet codes. Valid ONLY for ${trRegion(m[2])} accounts with ${m[1]} wallet currency.`,
  },
  {
    pattern: /^说明您的 Steam 账号当前商店币种不是【([A-Z]{3})】（或账号区域与该卡不符）。请检查右上角账号明细中的「国家\/地区」设置。$/,
    replace: (m) =>
      `This means your Steam store currency is not ${m[1]} (or your region differs). Check Country/Region under Account Details.`,
  },
  {
    pattern: /^(.+?)\s*\(([A-Z]{2})\)\s*—\s*仅限钱包货币为\s*([A-Z]{3})\s*的 Steam 账号$/,
    replace: (m) => `${trRegion(m[1])} (${m[2]}) — Strictly for ${m[3]} Steam Wallet accounts`,
  },

  // =========================================================================
  // 13. Netflix Gift Card Templates
  // =========================================================================
  {
    pattern: /^适用于\s*(.+?)区\s*\(([A-Z]{3})\)\s*Netflix 账号免外卡续费与开号。告别共享拼车号被踢、同户验证拦截与记录串号困扰，自己掌控主账号，充入礼品卡余额按月自动扣费，丝滑畅看 4K HDR 全球原创新剧！$/,
    replace: (m) =>
      `Renew or open your own ${trRegion(m[1])} (${m[2]}) Netflix account with zero foreign credit card. Eliminate household locks and shared-account kicks — watch 4K HDR originals seamlessly.`,
  },
  {
    pattern: /^支持为已有【(.+?)】账号无缝续费，也支持在对应区环境下用礼品卡作为唯一支付方式注册新号。$/,
    replace: (m) =>
      `Seamlessly renew an existing ${trRegion(m[1])} account or open a brand-new account using only gift card credit.`,
  },
  {
    pattern: /^确认账号账单币种为\s*([A-Z]{3})$/,
    replace: (m) => `Verify Billing Currency Is ${m[1]}`,
  },
  {
    pattern: /^登录 Netflix 账户页查看「会员资格与账单」，确认您的账户结算货币与【(.+?)\s*\(([A-Z]{3})\)】一致。$/,
    replace: (m) =>
      `Open Netflix Account → Membership & Billing to confirm your billing currency matches ${trRegion(m[1])} (${m[2]}).`,
  },
  {
    pattern: /^([A-Z]{3})\s*余额入账自动顺延$/,
    replace: (m) => `${m[1]} Balance Extends Plan Automatically`,
  },
  {
    pattern: /^切换至【(.+?)】干净网络$/,
    replace: (m) => `Connect to Clean ${trRegion(m[1])} IP`,
  },
  {
    pattern: /^注册新号时请先开启【(.+?)】稳定原生流媒体解锁节点，访问 netflix\.com\/redeem。$/,
    replace: (m) =>
      `When registering a new account, use a clean ${trRegion(m[1])} streaming-compatible IP and visit netflix.com/redeem.`,
  },
  {
    pattern: /^提示绑定手机时按指引完成即可开始畅享\s*([A-Z]{3})\s*区 Netflix 全站内容。$/,
    replace: (m) =>
      `Follow any phone verification prompt to start streaming ${m[1]}-region Netflix immediately.`,
  },
  {
    pattern: /^Netflix 礼品卡只能充入「账单货币与礼品卡货币完全一致」的账号。本卡专供【(.+?)\s*\/\s*([A-Z]{3})】账号使用；若您的账号通过 Apple\/Google 第三方代扣订阅，需先取消第三方代扣待周期结束后再用礼品卡续费。$/,
    replace: (m) =>
      `Netflix gift cards must match your account billing currency (${trRegion(m[1])} / ${m[2]}). If billed through Apple/Google, cancel third-party billing and wait for the cycle to end before redeeming.`,
  },
  {
    pattern: /^我的 Netflix 账号目前是其他国家的币种，能用这张\s*([A-Z]{3})\s*卡吗？$/,
    replace: (m) => `My Netflix account uses another currency — can I redeem this ${m[1]} card?`,
  },
  {
    pattern: /^不可以！Netflix 要求礼品卡币种必须与账号账单币种一致。如果您的账号当前不是【([A-Z]{3})】，请返回 Netflix 分类选择与您账号一致的国家，或待当前会员完全过期后在对应区重新激活。$/,
    replace: (m) =>
      `No! Netflix requires the gift card currency to match your account's billing currency (${m[1]}). Pick your matching country under Netflix, or wait for your plan to expire before reactivating.`,
  },
  {
    pattern: /^请检查两处：① 您当前浏览器网络 IP 是否位于【(.+?)】；② 您的账号历史账单币种是否为【([A-Z]{3})】。两者匹配后刷新页面重试即可。$/,
    replace: (m) =>
      `Verify two things: ① your browser IP is in ${trRegion(m[1])}; ② your account billing currency is ${m[2]}. Refresh and retry once both match.`,
  },
  {
    pattern: /^(.+?)\s*\(([A-Z]{2})\)\s*—\s*仅限账单货币为\s*([A-Z]{3})\s*的 Netflix 账号$/,
    replace: (m) => `${trRegion(m[1])} (${m[2]}) — Only for Netflix accounts billed in ${m[3]}`,
  },
  {
    pattern: /^适用于\s*(.+?)区\s*\(([A-Z]{3})\)\s*OpenAI \/ ChatGPT 个人账号官方自助充值。.*$/,
    replace: (m) =>
      `Official self-redemption gift card for ${trRegion(m[1])} (${m[2]}) OpenAI / ChatGPT accounts — no foreign credit card or password sharing required.`,
  },
  {
    pattern: /^适用于\s*(.+?)区\s*\(([A-Z]{3})\)\s*Roblox 账号自助充值。.*$/,
    replace: (m) =>
      `Official Roblox PIN for ${trRegion(m[1])} (${m[2]}) accounts — redeem for Roblox Credit, Robux, or Roblox Premium online.`,
  },
  {
    pattern: /^适用于\s*(.+?)区\s*\(([A-Z]{3})\)\s*Riot Games 国际服账号客户端自助充值。.*$/,
    replace: (m) =>
      `Official Riot Games prepaid PIN for ${trRegion(m[1])} (${m[2]}) accounts — redeem directly in the Valorant client for VP.`,
  },
  {
    pattern: /^适用于\s*(.+?)区\s*\(([A-Z]{3})\)\s*Uber 与 Uber Eats 官方 App 账户充值。.*$/,
    replace: (m) =>
      `Official Uber & Uber Eats gift card for ${trRegion(m[1])} (${m[2]}) — adds permanent Uber Cash balance for rides and food delivery.`,
  },
  {
    pattern: /^适用于\s*(.+?)区\s*\(([A-Z]{3})\)\s*DoorDash 官方账号外卖与商超配送消费。.*$/,
    replace: (m) =>
      `Official DoorDash gift card for ${trRegion(m[1])} (${m[2]}) — redeem to DoorDash Credit for restaurants, groceries, and essentials.`,
  },
  {
    pattern: /^适用于\s*(.+?)区\s*\(([A-Z]{3})\)\s*Walmart 沃尔玛官网.*$/,
    replace: (m) =>
      `Official Walmart eGift Card (Card Number + 4-digit PIN) for ${trRegion(m[1])} (${m[2]}) online & in-store shopping.`,
  },
  {
    pattern: /^适用于\s*(.+?)区\s*\(([A-Z]{3})\)\s*Shopee 虾皮官方站点消费抵扣。.*$/,
    replace: (m) =>
      `Official Shopee digital voucher PIN for ${trRegion(m[1])} (${m[2]}) storefront checkout.`,
  },
  {
    pattern: /^适用于 NordVPN 官方个人账号激活与续期（(.+?)\s*\/\s*([A-Z]{3})\s*版本）。.*$/,
    replace: (m) =>
      `Official NordVPN activation code (${trRegion(m[1])} / ${m[2]}) for personal accounts — zero automatic credit card renewal.`,
  },
  {
    pattern: /^适用于 Flightgift 官方网站预订全球 400\+ 航司直飞及中转机票（(.+?)\s*\/\s*([A-Z]{3})\s*面额）。.*$/,
    replace: (m) =>
      `Official Flightgift airline travel gift card (${trRegion(m[1])} / ${m[2]}) valid across 400+ global airlines for up to 2 years.`,
  },
  {
    pattern: /^适用于\s*(.+?)区\s*\(([A-Z]{3})\)\s*Discord 个人账号自助开通\/续费 Nitro 会员。.*$/,
    replace: (m) =>
      `Official Discord Nitro gift code for ${trRegion(m[1])} (${m[2]}) accounts — unlock HD streaming, 500MB uploads, and Server Boosts.`,
  },
];
