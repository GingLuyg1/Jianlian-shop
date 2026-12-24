export type GiftCardBrandMeta = {
  brandKey: string;
  brandName: string;
  iconSrc: string;
  accentFrom: string;
  accentTo: string;
  redeemHint: string;
};

export type ParsedGiftCardItem = {
  id: string;
  index: number;
  code: string;
  pin?: string | null;
  productName: string;
  faceValueLabel: string;
  currencyLabel: string;
  deliveredAt?: string | null;
  note?: string | null;
};

const GIFT_CARD_PATTERN =
  /礼品卡|充值卡|gift\s*card|google\s*play|app\s*store|itunes|apple\s*gift|steam|playstation|\bpsn\b|xbox|game\s*pass|nintendo|eshop|amazon|亚马逊|netflix|airbnb|爱彼迎|minecraft|blizzard|战网|twitch|openai[\s-]*(?:gift|card|pin)|roblox|罗布乐思|valorant|无畏契约|瓦罗兰特|riot[\s-]*(?:pin|points|gift)|拳头点卡|\buber\b|uber\s*eats|优步|doordash|多达外卖|walmart|沃尔玛|shopee|虾皮|nord\s*vpn|flight\s*gift|discord[\s-]*(?:nitro|gift|card)/i;

const EXCLUDE_NON_GIFT_CARD_PATTERN =
  /api[\s-]?otp|接码|临时号码|temp[\s-]?phone|sim\s*卡|esim|giffgaff|haha\s*sim|rakuten|vodafone|telekom|amaysim|kena|apple\s*id|谷歌邮箱|gmail|代充|会员代订|成品号|独享号|白号|老号/i;

export function isGiftCardOrderProduct(input: {
  productName?: string | null;
  productSlug?: string | null;
  skuTitle?: string | null;
}): boolean {
  const combined = `${input.productName ?? ""} ${input.productSlug ?? ""} ${input.skuTitle ?? ""}`.trim();
  if (!combined) return false;
  if (EXCLUDE_NON_GIFT_CARD_PATTERN.test(combined) && !/礼品卡|gift\s*card|充值卡/i.test(combined)) {
    return false;
  }
  return GIFT_CARD_PATTERN.test(combined);
}

export function resolveGiftCardBrand(productName: string): GiftCardBrandMeta {
  const text = productName.toLowerCase();
  if (/google\s*play|谷歌\s*play/.test(text)) {
    return {
      brandKey: "google-play",
      brandName: "Google Play",
      iconSrc: "/assets/giftcard-google-play-v2.png",
      accentFrom: "#34A853",
      accentTo: "#4285F4",
      redeemHint: "打开 Google Play 商店 → 右上角头像 → 付款和订阅 → 兑换代码，输入纯兑换码即可到账。",
    };
  }
  if (/apple|app\s*store|itunes|苹果/.test(text)) {
    return {
      brandKey: "apple",
      brandName: "Apple Gift Card",
      iconSrc: "/assets/apple-gift-card-icon.jpg",
      accentFrom: "#111827",
      accentTo: "#475569",
      redeemHint: "打开 App Store → 右上角头像 → 兑换充值卡或代码 → 手动输入代码即可充值到对应地区 Apple ID。",
    };
  }
  if (/steam/.test(text)) {
    return {
      brandKey: "steam",
      brandName: "Steam",
      iconSrc: "/assets/digital-steam.png",
      accentFrom: "#1B2838",
      accentTo: "#2A475E",
      redeemHint: "登录 Steam 客户端 → 顶部菜单「游戏」→「兑换 Steam 钱包充值码」输入卡密即可入账。",
    };
  }
  if (/netflix/.test(text)) {
    return {
      brandKey: "netflix",
      brandName: "Netflix",
      iconSrc: "/assets/giftcard-netflix-v2.png",
      accentFrom: "#E50914",
      accentTo: "#B91C1C",
      redeemHint: "访问 netflix.com/redeem 并登录账号，输入 11 位或以上兑换码即可抵扣订阅费。",
    };
  }
  if (/playstation|\bpsn\b/.test(text)) {
    return {
      brandKey: "playstation",
      brandName: "PlayStation",
      iconSrc: "/assets/giftcard-playstation.svg",
      accentFrom: "#003791",
      accentTo: "#0070D1",
      redeemHint: "进入 PlayStation Store → 头像菜单 → 兑换代码，输入 12 位兑换码即可到账。",
    };
  }
  if (/xbox|game\s*pass/.test(text)) {
    return {
      brandKey: "xbox",
      brandName: "Xbox",
      iconSrc: "/assets/giftcard-xbox.svg",
      accentFrom: "#107C10",
      accentTo: "#22C55E",
      redeemHint: "访问 redeem.microsoft.com 登录微软账号，输入 25 位兑换码即可激活。",
    };
  }
  if (/nintendo|eshop|switch/.test(text)) {
    return {
      brandKey: "nintendo",
      brandName: "Nintendo eShop",
      iconSrc: "/assets/giftcard-nintendo.svg",
      accentFrom: "#E60012",
      accentTo: "#F97316",
      redeemHint: "打开 Nintendo eShop → 左侧菜单「Enter Code / 输入序号」，输入 16 位卡密即可。",
    };
  }
  if (/amazon|亚马逊/.test(text)) {
    return {
      brandKey: "amazon",
      brandName: "Amazon",
      iconSrc: "/assets/giftcard-amazon.svg",
      accentFrom: "#F59E0B",
      accentTo: "#EA580C",
      redeemHint: "登录对应站点 Amazon 账号 → Gift Cards → Redeem a Gift Card，粘贴兑换码即可。",
    };
  }
  if (/airbnb|爱彼迎/.test(text)) {
    return {
      brandKey: "airbnb",
      brandName: "Airbnb",
      iconSrc: "/assets/giftcard-airbnb.svg",
      accentFrom: "#FF385C",
      accentTo: "#E11D48",
      redeemHint: "访问 airbnb.com/gift 并登录账号，点击「兑换礼品卡」输入卡密即可。",
    };
  }
  if (/minecraft|我的世界|minecoin/.test(text)) {
    return {
      brandKey: "minecraft",
      brandName: "Minecraft",
      iconSrc: "/assets/giftcard-minecraft.svg",
      accentFrom: "#15803D",
      accentTo: "#166534",
      redeemHint: "访问 minecraft.net/redeem 登录微软账号，输入 25 位激活码即可兑换。",
    };
  }
  if (/blizzard|battle\.?net|暴雪|战网/.test(text)) {
    return {
      brandKey: "blizzard",
      brandName: "Blizzard Battle.net",
      iconSrc: "/assets/giftcard-blizzard.svg",
      accentFrom: "#0074E0",
      accentTo: "#1E40AF",
      redeemHint: "登录 account.battle.net/overview，在「兑换代码」栏粘贴卡密即可充入战网余额。",
    };
  }
  if (/twitch/.test(text)) {
    return {
      brandKey: "twitch",
      brandName: "Twitch",
      iconSrc: "/assets/digital-twitch.svg",
      accentFrom: "#9146FF",
      accentTo: "#6D28D9",
      redeemHint: "访问 twitch.tv/redeem 并登录账号，粘贴礼品卡兑换码即可充入钱包余额。",
    };
  }
  if (/openai|chatgpt/.test(text)) {
    return {
      brandKey: "openai",
      brandName: "OpenAI / ChatGPT",
      iconSrc: "/assets/giftcard-openai.svg",
      accentFrom: "#10A37F",
      accentTo: "#047857",
      redeemHint: "登录对应区域 chatgpt.com 账号 → 账单/订阅设置 → 礼品卡兑换入口，粘贴官方纯兑换码即可。",
    };
  }
  if (/roblox|罗布乐思|robux/.test(text)) {
    return {
      brandKey: "roblox",
      brandName: "Roblox",
      iconSrc: "/assets/giftcard-roblox.svg",
      accentFrom: "#334155",
      accentTo: "#0F172A",
      redeemHint: "使用浏览器访问 roblox.com/redeem 并登录国际服账号，输入 PIN 码入账后再转换为 Robux。",
    };
  }
  if (/valorant|无畏契约|瓦罗兰特|riot|拳头/.test(text)) {
    return {
      brandKey: "valorant",
      brandName: "Valorant / Riot",
      iconSrc: "/assets/giftcard-valorant.svg",
      accentFrom: "#FF4655",
      accentTo: "#BE123C",
      redeemHint: "打开国际服 Valorant 客户端 → 右上角 VP 商店 → 选择「Prepaid Cards & Codes」粘贴 PIN 码即可到账。",
    };
  }
  if (/\buber\b|uber\s*eats|优步/.test(text)) {
    return {
      brandKey: "uber",
      brandName: "Uber / Uber Eats",
      iconSrc: "/assets/giftcard-uber.svg",
      accentFrom: "#27272A",
      accentTo: "#09090B",
      redeemHint: "打开对应国家 Uber 或 Uber Eats App → Account → Wallet → Add Gift Card 输入纯 PIN 码即可。",
    };
  }
  if (/doordash|多达外卖/.test(text)) {
    return {
      brandKey: "doordash",
      brandName: "DoorDash",
      iconSrc: "/assets/giftcard-doordash.svg",
      accentFrom: "#FF3008",
      accentTo: "#B91C1C",
      redeemHint: "打开对应国家 DoorDash App → Account → Gift Card → Redeem Gift Card 粘贴兑换码即可。",
    };
  }
  if (/walmart|沃尔玛/.test(text)) {
    return {
      brandKey: "walmart",
      brandName: "Walmart",
      iconSrc: "/assets/giftcard-walmart.svg",
      accentFrom: "#0071CE",
      accentTo: "#004C91",
      redeemHint: "登录对应国家 Walmart 官网 → Account → Wallet → Add Gift Card，分别填入 16 位卡号与 4 位 PIN 即可。",
    };
  }
  if (/shopee|虾皮/.test(text)) {
    return {
      brandKey: "shopee",
      brandName: "Shopee",
      iconSrc: "/assets/giftcard-shopee.svg",
      accentFrom: "#EE4D2D",
      accentTo: "#C2410C",
      redeemHint: "打开对应国家 Shopee App → Me → My Vouchers 或结账页输入官方兑换码即可抵扣。",
    };
  }
  if (/nord\s*vpn/.test(text)) {
    return {
      brandKey: "nordvpn",
      brandName: "NordVPN",
      iconSrc: "/assets/giftcard-nordvpn.svg",
      accentFrom: "#4687FF",
      accentTo: "#1E40AF",
      redeemHint: "访问 my.nordaccount.com/activate 并登录个人邮箱账号，粘贴官方激活码并完成邮箱验证即可生效。",
    };
  }
  if (/flight\s*gift/.test(text)) {
    return {
      brandKey: "flightgift",
      brandName: "Flightgift",
      iconSrc: "/assets/giftcard-flightgift.svg",
      accentFrom: "#0EA5E9",
      accentTo: "#0369A1",
      redeemHint: "访问 flightgift.com/en/redeem/ 选择航班，在结账页输入官方礼品卡代码即可抵扣机票款。",
    };
  }
  if (/discord/.test(text)) {
    return {
      brandKey: "discord",
      brandName: "Discord Nitro",
      iconSrc: "/assets/digital-discord.png",
      accentFrom: "#5865F2",
      accentTo: "#3730A3",
      redeemHint: "打开 PC/网页版 Discord → 用户设置 → 礼物库存（Gift Inventory），粘贴官方 Nitro 兑换码即可激活。",
    };
  }
  return {
    brandKey: "gift-card",
    brandName: "数字礼品卡",
    iconSrc: "/assets/jianlian-brand-logo-v2.png",
    accentFrom: "#df7334",
    accentTo: "#ea580c",
    redeemHint: "点击卡片上的「点击查看」获取纯兑换码，前往对应官方平台兑换即可。",
  };
}

export function extractFaceValueParts(text: string, fallbackUnitPrice?: number): {
  amount: string;
  currency: string;
} {
  const cleaned = String(text ?? "").replace(/,/g, "");
  // Match patterns like "20000 COP", "20000.00 COP", "100 USD", "5000 JPY", "50 EUR", "100 HKD", "500 TRY"
  const suffixMatch = cleaned.match(
    /(\d+(?:\.\d{1,2})?)\s*(COP|USD|HKD|JPY|EUR|GBP|CAD|AUD|SGD|TRY|BRL|MXN|INR|KRW|TWD|THB|MYR|PHP|IDR|PLN|SAR|AED|CHF|SEK|NOK|NZD)\b/i
  );
  if (suffixMatch) {
    const rawNum = Number(suffixMatch[1]);
    const formatted = Number.isFinite(rawNum)
      ? rawNum.toFixed(2)
      : suffixMatch[1];
    return { amount: formatted, currency: suffixMatch[2].toUpperCase() };
  }

  // Match prefix currency symbols like "$50", "€25", "£20", "¥5000"
  const prefixMatch = cleaned.match(/([$€£¥])\s*(\d+(?:\.\d{1,2})?)/);
  if (prefixMatch) {
    const symbolMap: Record<string, string> = {
      $: "USD",
      "€": "EUR",
      "£": "GBP",
      "¥": "JPY",
    };
    const rawNum = Number(prefixMatch[2]);
    const formatted = Number.isFinite(rawNum) ? rawNum.toFixed(2) : prefixMatch[2];
    return { amount: formatted, currency: symbolMap[prefixMatch[1]] ?? "CNY" };
  }

  if (typeof fallbackUnitPrice === "number" && Number.isFinite(fallbackUnitPrice) && fallbackUnitPrice > 0) {
    return { amount: fallbackUnitPrice.toFixed(2), currency: "CNY" };
  }
  return { amount: "标准面值", currency: "" };
}

/**
 * 将后端返回的 delivery 列表拆分为逐张独立的礼品卡卡片，
 * 并自动清洗掉可能意外混入的上游链接，只保留纯兑换码。
 */
export function parseGiftCardDeliveries(
  deliveries: Array<{
    id: string;
    product_name?: string | null;
    content?: string | null;
    delivered_at?: string | null;
    delivery_note?: string | null;
  }>,
  fallbackProductName: string,
  fallbackUnitPrice?: number
): ParsedGiftCardItem[] {
  const cards: ParsedGiftCardItem[] = [];
  let runningIndex = 0;

  for (const row of deliveries) {
    const rawContent = String(row.content ?? "").trim();
    if (!rawContent) continue;
    const productName = String(row.product_name ?? "").trim() || fallbackProductName || "数字礼品卡";
    const face = extractFaceValueParts(productName, fallbackUnitPrice);

    // 兼容多行块状格式（如：【第 1 张】\n商品: Google Play Japan(500 JPY)\n兑换码 / 卡密: XXX\nPIN 码: YYY）
    // 同时兼容空行被压缩为单换行的历史交付文本，避免第 2 张及以后的卡密被合并吞掉
    if (/兑换码\s*\/\s*卡密\s*[:：]/.test(rawContent)) {
      const normalizedContent = rawContent.replace(/\r\n/g, "\n");
      const rawBlocks = /【\s*第\s*\d+\s*张\s*】/.test(normalizedContent)
        ? normalizedContent
            .split(/(?=(?:^|\n)\s*【\s*第\s*\d+\s*张\s*】)/)
            .map((b) => b.trim())
            .filter(Boolean)
        : normalizedContent
            .split(/\n{2,}/)
            .map((b) => b.trim())
            .filter(Boolean);

      for (const block of rawBlocks) {
        // 如果某个块内没有【第 N 张】头且仍包含多条“兑换码 / 卡密:”，逐段拆出，确保永不漏卡
        const subBlocks = (block.match(/兑换码\s*\/\s*卡密\s*[:：]/g)?.length ?? 0) > 1
          ? block
              .split(/(?=(?:^|\n)\s*(?:商品\s*[:：]|兑换码\s*\/\s*卡密\s*[:：]))/)
              .reduce<string[]>((acc, chunk) => {
                const trimmedChunk = chunk.trim();
                if (!trimmedChunk) return acc;
                if (
                  acc.length > 0 &&
                  /^兑换码\s*\/\s*卡密\s*[:：]/.test(trimmedChunk) &&
                  !/兑换码\s*\/\s*卡密\s*[:：]/.test(acc[acc.length - 1])
                ) {
                  acc[acc.length - 1] = `${acc[acc.length - 1]}\n${trimmedChunk}`;
                } else {
                  acc.push(trimmedChunk);
                }
                return acc;
              }, [])
          : [block];

        for (const subBlock of subBlocks) {
          const codeMatch = subBlock.match(/兑换码\s*\/\s*卡密\s*[:：]\s*(.+)/);
          const pinMatch = subBlock.match(/PIN\s*码?\s*[:：]\s*(.+)/i);
          const itemLineMatch = subBlock.match(/商品\s*[:：]\s*(.+)/);
          const code = codeMatch?.[1]?.replace(/https?:\/\/(?:www\.)?bitrefill\.com\/\S*/gi, "").trim() ?? "";
          const pin = pinMatch?.[1]?.replace(/https?:\/\/(?:www\.)?bitrefill\.com\/\S*/gi, "").trim() || null;
          if (!code && !pin) continue;

          // 优先从块内「商品: xxx(500 JPY)」识别每张卡的真实面额，再回退订单商品名
          const blockFace = itemLineMatch?.[1]
            ? extractFaceValueParts(itemLineMatch[1])
            : { amount: "标准面值", currency: "" };
          const resolvedFace =
            blockFace.currency || blockFace.amount !== "标准面值"
              ? blockFace
              : face;

          runningIndex += 1;
          cards.push({
            id: `${row.id}-${runningIndex}`,
            index: runningIndex,
            code: code || `PIN: ${pin}`,
            pin: code ? pin : null,
            productName,
            faceValueLabel: resolvedFace.amount,
            currencyLabel: resolvedFace.currency,
            deliveredAt: row.delivered_at ?? null,
            note: row.delivery_note ?? null,
          });
        }
      }
      continue;
    }

    const lines = rawContent
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !/^兑换链接\s*[:：]/i.test(line));

    for (const line of lines) {
      const sanitized = line
        .replace(/https?:\/\/(?:www\.)?bitrefill\.com\/\S*/gi, "")
        .replace(/\bbitrefill\b/gi, "")
        .trim();
      if (!sanitized) continue;
      runningIndex += 1;
      // 仅提取纯卡密，如果某行包含 "| PIN: xxx" 或 "PIN: xxx" 则拆出展示
      const pinMatch = sanitized.match(/^(.*?)(?:\s*\|\s*|\s+)(?:PIN|密码|安全码)[:：\s]+(.+)$/i);
      cards.push({
        id: `${row.id}-${runningIndex}`,
        index: runningIndex,
        code: pinMatch ? pinMatch[1].trim() : sanitized,
        pin: pinMatch ? pinMatch[2].trim() : null,
        productName,
        faceValueLabel: face.amount,
        currencyLabel: face.currency,
        deliveredAt: row.delivered_at ?? null,
        note: row.delivery_note ?? null,
      });
    }
  }

  return cards;
}
