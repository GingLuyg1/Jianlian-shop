export const CLAUDE_MANUAL_DEFAULT_IMAGE_URL = "/assets/ai-claude-icon.jpg";

export const CLAUDE_MANUAL_PRODUCTS = Object.freeze([
  Object.freeze({
    slug: "claude-kyc-us",
    variant: "kyc_us",
    name: "Claude KYC 美国渠道（真人人脸）",
    priceCny: 280,
    costCny: 200,
    region: "us",
    serviceKind: "kyc",
    etaLabel: "预计 10–30 分钟",
    stock: 99,
    sortOrder: 10,
    shortDescription:
      "美国渠道真人人脸 KYC 人工协助办理（预计 10–30 分钟）；充过值或 iOS 充值不到账首选，秒封不收费。",
    description:
      "人工一对一协助完成 Claude KYC 身份核验（美国渠道，真人人脸）。预计处理时间 10–30 分钟。付费充值过或遇到 iOS 充值不到账的用户建议优先选择美国渠道，可明显降低封号风险。全人工处理，下单后请凭订单号联系在线客服或 TG 客服对接；验证当场秒封不收费。切勿在订单备注或工单中发送证件照片、密码、验证码或个人验证链接。",
  }),
  Object.freeze({
    slug: "claude-portal-us",
    variant: "portal_us",
    name: "Claude 门户 美国渠道（真人人脸）",
    priceCny: 440,
    costCny: 260,
    region: "us",
    serviceKind: "portal",
    etaLabel: "预计 10–30 分钟",
    stock: 99,
    sortOrder: 20,
    shortDescription:
      "美国渠道真人人脸门户验证人工办理（预计 10–30 分钟）；可配合网易 UU 远程，秒封不收费。",
    description:
      "人工一对一协助完成 Claude 门户验证（美国渠道，真人人脸）。预计处理时间 10–30 分钟，必要时可配合网易 UU 远程全程可视化操作。付费充值过或遇到 iOS 充值不到账的用户建议优先选择美国渠道，可明显降低封号风险。全人工处理，下单后请凭订单号联系在线客服或 TG 客服预约办理；验证当场秒封不收费。切勿在订单备注或工单中发送证件照片、密码、验证码或个人验证链接。",
  }),
  Object.freeze({
    slug: "claude-cvp-us",
    variant: "cvp_us",
    name: "Claude CVP 美国渠道（真人人脸）",
    priceCny: 1300,
    costCny: 1000,
    region: "us",
    serviceKind: "cvp",
    etaLabel: "预计 10–30 分钟",
    stock: 99,
    sortOrder: 30,
    shortDescription:
      "美国渠道真人人脸 CVP 专项核验人工办理（预计 10–30 分钟）；下单前请核对官方通知资质、地区与截止日，秒封不收费。",
    description:
      "人工一对一协助完成 Claude CVP 专项核验（美国渠道，真人人脸）。预计处理时间 10–30 分钟。收到官方 CVP 通知后请先核对通知中的资质要求、适用地区与截止日期，再联系在线客服或 TG 客服确认排期后下单。大额订单建议优先使用 USDT 或账户余额支付；如需使用支付宝/微信，请注册登录后联系客服开通大额白名单。验证当场秒封不收费。切勿在订单备注或工单中发送证件照片、密码、验证码或原始通知文件。",
  }),
  Object.freeze({
    slug: "claude-kyc-kr",
    variant: "kyc_kr",
    name: "Claude 韩国渠道 KYC",
    priceCny: 80,
    costCny: 50,
    region: "kr",
    serviceKind: "kyc",
    etaLabel: "预计 1–3 分钟",
    stock: 99,
    sortOrder: 40,
    shortDescription:
      "韩国渠道普通 KYC 人工办理（预计 1–3 分钟）；要求未选过国家且非门户验证，5 分钟内秒封可退。",
    description:
      "人工一对一协助完成 Claude 普通 KYC 身份核验（韩国渠道）。预计处理时间 1–3 分钟。办理要求：账号尚未在验证页面提前选择国家，且确认为普通 KYC（非门户验证）。全人工处理，下单后请凭订单号联系在线客服或 TG 客服对接；5 分钟内秒封可退，后续封号无任何质保。切勿在订单备注或工单中发送证件照片、密码、验证码或个人验证链接。",
  }),
  Object.freeze({
    slug: "claude-portal-kr",
    variant: "portal_kr",
    name: "Claude 韩国渠道 门户",
    priceCny: 160,
    costCny: 100,
    region: "kr",
    serviceKind: "portal",
    etaLabel: "预计约 10 分钟",
    stock: 99,
    sortOrder: 50,
    shortDescription:
      "韩国渠道门户验证人工办理（预计约 10 分钟）；需准备网易 UU 远程且确认为门户验证，过完秒封可退。",
    description:
      "人工一对一协助完成 Claude 门户验证（韩国渠道）。预计处理时间约 10 分钟。办理要求：请提前下载安装并登录网易 UU 远程，且确认当前账号需要办理的是门户验证。全人工处理，下单后请凭订单号联系在线客服或 TG 客服预约对接；过完秒封可退，后续封号无任何质保。切勿在订单备注或工单中发送证件照片、密码、验证码或个人验证链接。",
  }),
]);

export const CLAUDE_MANUAL_NEW_SLUGS = Object.freeze(
  CLAUDE_MANUAL_PRODUCTS.map((item) => item.slug)
);

const CLAUDE_MANUAL_BY_SLUG = new Map(
  CLAUDE_MANUAL_PRODUCTS.map((item) => [item.slug, item])
);

const CLAUDE_MANUAL_NEW_SLUG_SET = new Set(CLAUDE_MANUAL_NEW_SLUGS);

/**
 * Resolve detail-page variant for Claude manual services and premade accounts.
 * Exact slug matching always takes priority over title heuristics.
 *
 * @param {{ slug?: string | null; name?: string | null; metadata?: Record<string, unknown> | null } | null | undefined} product
 * @returns {"kyc_us" | "portal_us" | "cvp_us" | "kyc_kr" | "portal_kr" | "portal_uu" | "pro_kyc_24h" | "pro_no_kyc" | "kyc"}
 */
export function resolveClaudeManualVariant(product) {
  const slug = String(product?.metadata?.slug ?? product?.slug ?? "")
    .trim()
    .toLowerCase();
  const name = String(product?.name ?? "").trim();
  const nameLower = name.toLowerCase();

  // 1. Exact slug matching for the 5 new verification channels
  if (slug === "claude-kyc-us") return "kyc_us";
  if (slug === "claude-portal-us") return "portal_us";
  if (slug === "claude-cvp-us") return "cvp_us";
  if (slug === "claude-kyc-kr") return "kyc_kr";
  if (slug === "claude-portal-kr") return "portal_kr";

  // 2. Exact slug matching for legacy Claude manual items
  if (slug === "claude-portal-verify-uu") return "portal_uu";
  if (slug === "claude-pro-premade-kyc-24h") return "pro_kyc_24h";
  if (slug === "claude-pro-premade-no-kyc") return "pro_no_kyc";

  // 3. Name heuristics (CVP first, then region + kind, then legacy fallbacks)
  if (nameLower.includes("cvp")) return "cvp_us";
  if (name.includes("美国")) {
    if (name.includes("门户")) return "portal_us";
    if (nameLower.includes("kyc")) return "kyc_us";
  }
  if (name.includes("韩国")) {
    if (name.includes("门户")) return "portal_kr";
    if (nameLower.includes("kyc")) return "kyc_kr";
  }
  if (name.includes("门户验证") || name.includes("UU远程")) return "portal_uu";
  if (name.includes("已过") && nameLower.includes("kyc")) return "pro_kyc_24h";
  if (nameLower.includes("免kyc") || nameLower.includes("免 kyc")) return "pro_no_kyc";

  return "kyc";
}

/**
 * Returns true if the product is one of the 5 Claude manual verification channels
 * (US/KR KYC, Portal, or CVP).
 *
 * @param {{ slug?: string | null; name?: string | null; metadata?: Record<string, unknown> | null } | null | undefined} product
 * @returns {boolean}
 */
export function isClaudeManualVerificationProduct(product) {
  const variant = resolveClaudeManualVariant(product);
  return (
    variant === "kyc_us" ||
    variant === "portal_us" ||
    variant === "cvp_us" ||
    variant === "kyc_kr" ||
    variant === "portal_kr"
  );
}

/**
 * Lookup the canonical product spec by slug.
 *
 * @param {string | null | undefined} slug
 */
export function getClaudeManualProductBySlug(slug) {
  const normalized = String(slug ?? "").trim().toLowerCase();
  return CLAUDE_MANUAL_BY_SLUG.get(normalized) ?? null;
}

/**
 * Determine whether an existing active database product row is a legacy Claude
 * KYC / portal verification service that should be retired (`status = 'inactive'`).
 * Never matches the 5 new slugs, premade Pro accounts, or non-Claude products.
 *
 * @param {{ slug?: string | null; name?: string | null; status?: string | null } | null | undefined} row
 * @returns {boolean}
 */
export function isLegacyClaudeVerificationToRetire(row) {
  if (!row) return false;
  if (String(row.status ?? "").trim().toLowerCase() !== "active") return false;
  const slug = String(row.slug ?? "").trim().toLowerCase();
  const name = String(row.name ?? "").trim();
  const nameLower = name.toLowerCase();
  if (!slug.includes("claude") && !nameLower.includes("claude")) return false;
  if (CLAUDE_MANUAL_NEW_SLUG_SET.has(slug)) return false;
  if (slug.includes("premade") || slug.includes("pro-premade")) return false;
  if (name.includes("成品号") || name.includes("成品")) return false;
  return (
    nameLower.includes("kyc") ||
    name.includes("门户") ||
    slug.includes("kyc") ||
    slug.includes("portal")
  );
}
