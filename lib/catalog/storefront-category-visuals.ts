/** Public, presentation-only fallback icons shared by route mounts and pending navigation. */
export type StorefrontFallbackCategory = {
  slug: string;
  name: string;
  image?: string;
  icon?: "bot" | "creditCard" | "gift" | "key" | "message" | "phone" | "sparkles" | "wallet";
  aliases?: string[];
};

export const fallbackCategoriesByPath: Record<string, StorefrontFallbackCategory[]> = {
  "/products/sim-cards": [
    { slug: "uk", name: "英国", icon: "phone", aliases: ["giffgaff"] },
    { slug: "us", name: "美国", icon: "phone", aliases: ["ultra-mobile"] },
    { slug: "nz", name: "新西兰", icon: "phone", aliases: ["one-nz", "onenz", "vodafone", "new-zealand"] },
    { slug: "jp", name: "日本", icon: "phone" },
    { slug: "kr", name: "韩国", icon: "phone" },
  ],
  "/products/gift-cards": [
    { slug: "apple-gift-card", name: "Apple 礼品卡", image: "/assets/apple-gift-card-icon.jpg", aliases: ["apple", "app-store", "itunes"] },
    { slug: "steam", name: "Steam 礼品卡", image: "/assets/digital-steam.png", aliases: ["steam-gift-card", "steam 礼品卡"] },
    { slug: "google-play", name: "Google Play 礼品卡", image: "/assets/giftcard-google-play-v2.png", aliases: ["google-play-gift-card", "google play", "google"] },
    { slug: "netflix", name: "Netflix 礼品卡", image: "/assets/giftcard-netflix-v2.png", aliases: ["netflix-gift-card", "netflix 礼品卡"] },
    { slug: "playstation-gift-card", name: "PlayStation (PSN) 礼品卡", image: "/assets/giftcard-playstation.svg", aliases: ["playstation", "psn", "psn-gift-card"] },
    { slug: "xbox-gift-card", name: "Xbox / Game Pass 礼品卡", image: "/assets/giftcard-xbox.svg", aliases: ["xbox", "xgp", "game-pass"] },
    { slug: "nintendo-gift-card", name: "Nintendo eShop 充值卡", image: "/assets/giftcard-nintendo.svg", aliases: ["nintendo", "eshop", "switch"] },
    { slug: "amazon-gift-card", name: "Amazon 亚马逊礼品卡", image: "/assets/giftcard-amazon.svg", aliases: ["amazon", "亚马逊"] },
    { slug: "airbnb-gift-card", name: "Airbnb 爱彼迎礼品卡", image: "/assets/giftcard-airbnb.svg", aliases: ["airbnb", "爱彼迎"] },
    { slug: "minecraft-gift-card", name: "Minecraft 国际版", image: "/assets/giftcard-minecraft.svg", aliases: ["minecraft", "我的世界", "mc"] },
    { slug: "blizzard-gift-card", name: "Blizzard 暴雪战网", image: "/assets/giftcard-blizzard.svg", aliases: ["blizzard", "battlenet", "battle-net", "暴雪", "战网"] },
    { slug: "twitch-gift-card", name: "Twitch 礼品卡", image: "/assets/digital-twitch.svg", aliases: ["twitch", "twitch-gift"] },
    { slug: "openai-gift-card", name: "OpenAI 礼品卡", image: "/assets/giftcard-openai.svg", aliases: ["openai", "openai-gift"] },
    { slug: "roblox-gift-card", name: "Roblox 罗布乐思", image: "/assets/giftcard-roblox.svg", aliases: ["roblox", "robux", "罗布乐思"] },
    { slug: "valorant-gift-card", name: "Valorant 拳头点卡", image: "/assets/giftcard-valorant.svg", aliases: ["valorant", "riot", "无畏契约", "瓦罗兰特", "拳头"] },
    { slug: "uber-gift-card", name: "Uber / Uber Eats", image: "/assets/giftcard-uber.svg", aliases: ["uber", "uber-eats", "优步"] },
    { slug: "doordash-gift-card", name: "DoorDash 外卖卡", image: "/assets/giftcard-doordash.svg", aliases: ["doordash", "多达"] },
    { slug: "walmart-gift-card", name: "Walmart 沃尔玛", image: "/assets/giftcard-walmart.svg", aliases: ["walmart", "沃尔玛"] },
    { slug: "shopee-gift-card", name: "Shopee 虾皮礼品卡", image: "/assets/giftcard-shopee.svg", aliases: ["shopee", "虾皮"] },
    { slug: "nordvpn-gift-card", name: "NordVPN 激活码", image: "/assets/giftcard-nordvpn.svg", aliases: ["nordvpn", "nord-vpn"] },
    { slug: "flightgift-gift-card", name: "Flightgift 机票卡", image: "/assets/giftcard-flightgift.svg", aliases: ["flightgift", "flight-gift", "机票卡"] },
    { slug: "discord-gift-card", name: "Discord Nitro 卡", image: "/assets/digital-discord.png", aliases: ["discord-nitro", "discord-gift"] },
    { slug: "giffgaff", name: "Giffgaff", image: "/assets/giffgaff-icon.svg", aliases: ["giff-gaff"] },
  ],
  "/products/digital-accounts": [
    { slug: "apple-id", name: "Apple ID", image: "/assets/apple-id-icon.jpg" },
    { slug: "steam", name: "Steam", image: "/assets/digital-steam.png" },
    { slug: "gmail", name: "Gmail 邮箱", image: "/assets/digital-gmail.svg", aliases: ["google", "google 账号"] },
    { slug: "google", name: "Google 账号", image: "/assets/digital-gmail.svg" },
    { slug: "outlook", name: "Outlook 邮箱", image: "/assets/digital-outlook.svg" },
    { slug: "overseas-email", name: "海外邮箱", image: "/assets/digital-overseas-email.svg" },
    { slug: "telegram", name: "Telegram", image: "/assets/digital-telegram.svg" },
    { slug: "whatsapp", name: "WhatsApp", image: "/assets/digital-whatsapp.svg", aliases: ["whats app"] },
    { slug: "tiktok", name: "TikTok", image: "/assets/digital-tiktok.svg" },
    { slug: "x", name: "X-Twitter", image: "/assets/digital-x.svg", aliases: ["x-twitter", "twitter"] },
    { slug: "instagram", name: "Instagram", image: "/assets/digital-instagram.svg" },
    { slug: "facebook", name: "Facebook", image: "/assets/digital-facebook.svg" },
    { slug: "youtube", name: "YouTube", image: "/assets/digital-youtube.svg" },
    { slug: "twitch", name: "Twitch", image: "/assets/digital-twitch.svg" },
    { slug: "github", name: "GitHub", image: "/assets/digital-github.png", aliases: ["git-hub"] },
    { slug: "linkedin", name: "LinkedIn", image: "/assets/digital-linkedin.png", aliases: ["linked-in"] },
    { slug: "threads", name: "Threads", image: "/assets/digital-threads.png", aliases: ["thread"] },
    { slug: "discord", name: "Discord", image: "/assets/digital-discord.png", aliases: ["dc"] },
    { slug: "reddit", name: "Reddit", image: "/assets/digital-reddit.svg" },
    { slug: "quora", name: "Quora", image: "/assets/digital-quora.svg" },
    { slug: "pinterest", name: "Pinterest", image: "/assets/digital-pinterest.svg" },
    { slug: "snapchat", name: "Snapchat", image: "/assets/digital-snapchat.svg" },
    { slug: "trustpilot", name: "Trustpilot", image: "/assets/digital-trustpilot.svg" },
    { slug: "bluesky", name: "Bluesky", image: "/assets/digital-bluesky.svg" },
  ],
  "/products/ai-membership": [
    { slug: "chatgpt", name: "ChatGPT", image: "/assets/ai-chatgpt-icon.jpg", aliases: ["chat gpt", "chat-gpt"] },
    { slug: "claude", name: "Claude", image: "/assets/ai-claude-icon.jpg" },
    { slug: "gemini", name: "Gemini", image: "/assets/ai-gemini-icon.jpg", aliases: ["geimini", "google-one"] },
    { slug: "grok", name: "Grok", image: "/assets/ai-grok-icon.jpg" },
    { slug: "muse", name: "Muse", image: "/assets/ai-muse-icon.png", aliases: ["muse-ai", "muse ai"] },
    { slug: "deepseek", name: "DeepSeek", image: "/assets/ai-deepseek-icon.svg", aliases: ["deep-seek"] },
    { slug: "cursor", name: "Cursor", image: "/assets/ai-cursor.svg" },
    { slug: "elevenlabs", name: "ElevenLabs", image: "/assets/ai-elevenlabs.svg", aliases: ["eleven-labs"] },
    { slug: "higgsfield-ai", name: "Higgsfield AI", image: "/assets/ai-higgsfield.svg", aliases: ["higgsfield"] },
  ],
  "/products/category/other-services": [
    { slug: "cloud-trial", name: "云主机试用", image: "/assets/service-cloud.svg" },
    { slug: "windows-office", name: "Windows系统", image: "/assets/service-windows.svg" },
    { slug: "other-memberships", name: "其他会员", image: "/assets/service-memberships.svg" },
    { slug: "other-account-tools", name: "其他账号工具", image: "/assets/service-tools.svg" },
    { slug: "spotify", name: "Spotify", image: "/assets/service-spotify.svg" },
    { slug: "capcut", name: "CapCut", image: "/assets/service-capcut.svg" },
  ],
  "/products/other-services": [
    { slug: "cloud-trial", name: "云主机试用", image: "/assets/service-cloud.svg" },
    { slug: "windows-office", name: "Windows系统", image: "/assets/service-windows.svg" },
    { slug: "other-memberships", name: "其他会员", image: "/assets/service-memberships.svg" },
    { slug: "other-account-tools", name: "其他账号工具", image: "/assets/service-tools.svg" },
    { slug: "spotify", name: "Spotify", image: "/assets/service-spotify.svg" },
    { slug: "capcut", name: "CapCut", image: "/assets/service-capcut.svg" },
  ],
};

const simRegionCodes: Record<string, string> = {
  uk: "UK", gb: "UK", "united-kingdom": "UK", giffgaff: "UK", 英国: "UK",
  us: "US", usa: "US", "united-states": "US", "ultra-mobile": "US", 美国: "US",
  es: "ES", spain: "ES", 西班牙: "ES",
  hk: "HK", "hong-kong": "HK", 中国香港: "HK", 香港: "HK",
  mo: "MO", macau: "MO", macao: "MO", 中国澳门: "MO", 澳门: "MO",
  nz: "NZ", "new-zealand": "NZ", 新西兰: "NZ",
  jp: "JP", japan: "JP", 日本: "JP",
  kr: "KR", korea: "KR", "south-korea": "KR", 韩国: "KR",
  tw: "TW", taiwan: "TW", 中国台湾: "TW", 台湾: "TW",
  au: "AU", australia: "AU", 澳大利亚: "AU", 澳洲: "AU",
  ca: "CA", canada: "CA", 加拿大: "CA",
  sg: "SG", singapore: "SG", 新加坡: "SG",
  my: "MY", malaysia: "MY", 马来西亚: "MY",
  th: "TH", thailand: "TH", 泰国: "TH",
  ph: "PH", philippines: "PH", 菲律宾: "PH",
  id: "ID", indonesia: "ID", 印度尼西亚: "ID", 印尼: "ID",
  vn: "VN", vietnam: "VN", 越南: "VN",
  in: "IN", india: "IN", 印度: "IN",
  de: "DE", germany: "DE", 德国: "DE",
  fr: "FR", france: "FR", 法国: "FR",
  it: "IT", italy: "IT", 意大利: "IT",
  nl: "NL", netherlands: "NL", 荷兰: "NL",
  pl: "PL", poland: "PL", 波兰: "PL",
  cz: "CZ", czech: "CZ", czechia: "CZ", 捷克: "CZ",
  se: "SE", sweden: "SE", 瑞典: "SE",
  pt: "PT", portugal: "PT", 葡萄牙: "PT",
  ee: "EE", estonia: "EE", 爱沙尼亚: "EE",
  mx: "MX", mexico: "MX", 墨西哥: "MX",
  ar: "AR", argentina: "AR", 阿根廷: "AR",
  cl: "CL", chile: "CL", 智利: "CL",
  ma: "MA", morocco: "MA", 摩洛哥: "MA",
  za: "ZA", "south-africa": "ZA", 南非: "ZA",
  eu: "EU", europe: "EU", 欧洲: "EU",
  ru: "RU", russia: "RU", 俄罗斯: "RU",
  tr: "TR", turkey: "TR", 土耳其: "TR",
  ae: "AE", uae: "AE", 阿联酋: "AE",
  cn: "CN", china: "CN", 中国大陆: "CN", 中国: "CN",
  pk: "PK", pakistan: "PK", 巴基斯坦: "PK",
  ch: "CH", switzerland: "CH", 瑞士: "CH",
  at: "AT", austria: "AT", 奥地利: "AT",
  gr: "GR", greece: "GR", 希腊: "GR",
  sa: "SA", "saudi-arabia": "SA", 沙特阿拉伯: "SA", 沙特: "SA",
  br: "BR", brazil: "BR", 巴西: "BR",
  gl: "GL", global: "GL", 全球流量卡: "GL", 全球: "GL",
  esim: "GL", "sim-esim": "GL", "travel-esim": "GL", 旅行esim: "GL",
};

const AVAILABLE_SIM_FLAG_FILES: Record<string, string> = {
  UK: "gb", GB: "gb", US: "us", HK: "hk", MO: "mo", TW: "tw", NZ: "nz", ES: "es",
  JP: "jp", KR: "kr", SG: "sg", MY: "my", PH: "ph", TH: "th", ID: "id", VN: "vn",
  IN: "in", DE: "de", FR: "fr", IT: "it", NL: "nl", PL: "pl", CZ: "cz", SE: "se",
  PT: "pt", EE: "ee", CA: "ca", MX: "mx", AU: "au", AR: "ar", CL: "cl", MA: "ma",
  ZA: "za", EU: "eu", RU: "ru", TR: "tr", AE: "ae", GL: "gl",
  CN: "cn", PK: "pk", CH: "ch", AT: "at", GR: "gr", SA: "sa", BR: "br",
};

export function simRegionCode(slug: string, name: string) {
  const normalizedSlug = slug.trim().toLowerCase().replace(/^sim-(?:cards?-)?/, "");
  const normalizedName = name.trim();
  return simRegionCodes[normalizedSlug] || simRegionCodes[normalizedName]
    || (/^[a-z]{2}$/.test(normalizedSlug) ? normalizedSlug.toUpperCase() : undefined);
}

export function simRegionFlagSrc(code?: string | null): string | undefined {
  if (!code) return undefined;
  const key = code.trim().toUpperCase();
  const fileCode = AVAILABLE_SIM_FLAG_FILES[key];
  return fileCode ? `/assets/flags/${fileCode}.svg` : undefined;
}
