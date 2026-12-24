export const TRUST_TIER_QUALIFYING_MIN_ORDER_CNY = 20;
export const TRUST_NEW_ACCOUNT_AGE_HOURS = 24;

export const TRUST_L0_NEW_OR_GUEST_LIMIT_CNY = 300;
export const TRUST_L0_REGISTERED_LIMIT_CNY = 500;

export const TRUST_L1_MIN_ORDERS = 3;
export const TRUST_L1_MIN_SPEND_CNY = 200;
export const TRUST_L1_LIMIT_CNY = 800;

export const TRUST_L2_MIN_ORDERS = 5;
export const TRUST_L2_MIN_SPEND_CNY = 600;
export const TRUST_L2_LIMIT_CNY = 1000;

export const TRUST_ADMIN_CUSTOM_MIN_CNY = 10;
export const TRUST_ADMIN_CUSTOM_MAX_CNY = 2000;

export const TRUST_TIER_PRESET_LIMITS = Object.freeze([300, 500, 800, 1000, 1500, 2000]);

export const USER_PAYMENT_RISK_OVERRIDES_SETTING_KEY = "user_payment_risk_overrides_v1";

/**
 * Normalize and validate a single per-user payment/recharge risk override entry.
 */
export function normalizeUserPaymentRiskOverride(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const bypassNewAccountRisk = raw.bypassNewAccountRisk === true;
  const blockFiatRecharge = raw.blockFiatRecharge === true;
  const blockFiatOrder = raw.blockFiatOrder === true;

  let customSingleLimitCny = null;
  if (raw.customSingleLimitCny !== null && raw.customSingleLimitCny !== undefined && raw.customSingleLimitCny !== "") {
    const parsed = Number(raw.customSingleLimitCny);
    if (Number.isFinite(parsed) && parsed >= TRUST_ADMIN_CUSTOM_MIN_CNY && parsed <= TRUST_ADMIN_CUSTOM_MAX_CNY) {
      customSingleLimitCny = Math.round(parsed);
    }
  }

  const note = typeof raw.note === "string" ? raw.note.trim().slice(0, 300) : "";
  const updatedAt = typeof raw.updatedAt === "string" && raw.updatedAt.trim() ? raw.updatedAt.trim() : null;
  const updatedByEmail = typeof raw.updatedByEmail === "string" && raw.updatedByEmail.trim()
    ? raw.updatedByEmail.trim().slice(0, 160)
    : null;
  const updatedById = typeof raw.updatedById === "string" && raw.updatedById.trim()
    ? raw.updatedById.trim().slice(0, 64)
    : null;

  const hasActiveRule =
    bypassNewAccountRisk || blockFiatRecharge || blockFiatOrder || customSingleLimitCny !== null || Boolean(note);

  if (!hasActiveRule) return null;

  return {
    bypassNewAccountRisk,
    blockFiatRecharge,
    blockFiatOrder,
    customSingleLimitCny,
    note,
    updatedAt,
    updatedByEmail,
    updatedById,
  };
}

/**
 * Compute a customer's authoritative fiat payment trust tier and limits.
 *
 * Tier ladder (composite thresholds):
 * - Guest or <24h new account (no bypass): L0-New  -> ¥300 single / ¥600 1h / ¥600 24h / ¥1500 7d
 * - Registered >=24h (0-2 valid orders or <¥200): L0-Base -> ¥500 single / ¥1000 1h / ¥2000 7d
 * - >=24h + >=3 valid orders (>=¥20 each) + >=¥200 paid: L1 -> ¥800 single / ¥1600 1h / ¥3500 7d
 * - >=24h + >=5 valid orders (>=¥20 each) + >=¥600 paid: L2 -> ¥1000 single / ¥2200 1h / ¥5000 7d
 *
 * Penalty / revocation:
 * - risk_status !== "normal", recent 30d refund/dispute, or recent 7d high/critical risk block
 *   automatically downgrades back to base protection cap unless admin granted bypassNewAccountRisk.
 */
export function computeCustomerTrustProfile(signals = {}, rawOverride = null) {
  const override = normalizeUserPaymentRiskOverride(rawOverride);
  const isGuest = signals.isGuest === true || !signals.userId;
  const isWhitelistedAdmin = signals.isWhitelistedAdmin === true;

  const qualifyingOrderCount = Math.max(0, Math.floor(finiteNumber(signals.qualifyingOrderCount)));
  const cumulativePaidCny = round2(Math.max(0, finiteNumber(signals.cumulativePaidCny)));
  const paidRechargeCount = Math.max(0, Math.floor(finiteNumber(signals.paidRechargeCount)));
  const paidRechargeCny = round2(Math.max(0, finiteNumber(signals.paidRechargeCny)));

  const rawAgeHours = signals.accountAgeHours;
  const accountAgeHours =
    typeof rawAgeHours === "number" && Number.isFinite(rawAgeHours) && rawAgeHours >= 0
      ? round2(rawAgeHours)
      : null;

  const riskStatus = typeof signals.riskStatus === "string" && signals.riskStatus.trim()
    ? signals.riskStatus.trim().toLowerCase()
    : "normal";
  const recentRefundCount30d = Math.max(0, Math.floor(finiteNumber(signals.recentRefundCount30d)));
  const recentHighRiskCount7d = Math.max(0, Math.floor(finiteNumber(signals.recentHighRiskCount7d)));

  const bypassNewAccountRisk = Boolean(override?.bypassNewAccountRisk || isWhitelistedAdmin);
  const blockFiatRecharge = Boolean(override?.blockFiatRecharge);
  const blockFiatOrder = Boolean(override?.blockFiatOrder);

  const isNewAccount = !isGuest && (accountAgeHours === null || accountAgeHours < TRUST_NEW_ACCOUNT_AGE_HOURS);
  let newAccountRestricted = (isGuest || isNewAccount) && !bypassNewAccountRisk;

  let downgradedReason = null;
  if (!isGuest && !bypassNewAccountRisk) {
    if (riskStatus !== "normal") {
      downgradedReason = `账户风控状态为「${riskStatus}」`;
    } else if (recentHighRiskCount7d > 0) {
      downgradedReason = `近 7 天触发 ${recentHighRiskCount7d} 次高危风控记录`;
    } else if (recentRefundCount30d > 0) {
      downgradedReason = `近 30 天存在 ${recentRefundCount30d} 笔退款/争议记录`;
    }
  }

  let tierCode = "l0_base";
  let tierLabel = "L0 基础账号";
  let singleLimitCny = TRUST_L0_REGISTERED_LIMIT_CNY;
  let hourlyLimitCny = 1000;
  let weeklyLimitCny = 2000;
  let newAccount24hLimitCny = null;
  let nextTierHint = "";

  if (isWhitelistedAdmin) {
    tierCode = "l2_vip";
    tierLabel = "管理员白名单";
    singleLimitCny = TRUST_L2_LIMIT_CNY;
    hourlyLimitCny = 5000;
    weeklyLimitCny = 20000;
    newAccount24hLimitCny = null;
    nextTierHint = "当前为管理员白名单账户。";
  } else if (isGuest) {
    tierCode = "guest";
    tierLabel = "游客账号（基础保护）";
    singleLimitCny = TRUST_L0_NEW_OR_GUEST_LIMIT_CNY;
    hourlyLimitCny = 600;
    weeklyLimitCny = 1500;
    newAccount24hLimitCny = 600;
    nextTierHint = `注册账号满 ${TRUST_NEW_ACCOUNT_AGE_HOURS} 小时后单笔法币限额自动提升至 ¥${TRUST_L0_REGISTERED_LIMIT_CNY}；如需立即大额购买请联系客服处理`;
  } else if (newAccountRestricted) {
    tierCode = "new_account";
    tierLabel = "新账号保护（未满24小时）";
    singleLimitCny = TRUST_L0_NEW_OR_GUEST_LIMIT_CNY;
    hourlyLimitCny = 600;
    weeklyLimitCny = 1500;
    newAccount24hLimitCny = 600;
    const hoursLeft = accountAgeHours === null ? TRUST_NEW_ACCOUNT_AGE_HOURS : Math.max(1, Math.ceil(TRUST_NEW_ACCOUNT_AGE_HOURS - accountAgeHours));
    nextTierHint = `注册满 ${TRUST_NEW_ACCOUNT_AGE_HOURS} 小时（约 ${hoursLeft} 小时后）单笔法币限额自动提升至 ¥${TRUST_L0_REGISTERED_LIMIT_CNY}；如需提前解除新账号风控，请联系客服认证放行`;
  } else if (downgradedReason) {
    tierCode = "risk_downgraded";
    tierLabel = "风控保护（基础额度）";
    singleLimitCny = ["high_risk", "blocked"].includes(riskStatus)
      ? TRUST_L0_NEW_OR_GUEST_LIMIT_CNY
      : TRUST_L0_REGISTERED_LIMIT_CNY;
    hourlyLimitCny = singleLimitCny === TRUST_L0_NEW_OR_GUEST_LIMIT_CNY ? 600 : 1000;
    weeklyLimitCny = singleLimitCny === TRUST_L0_NEW_OR_GUEST_LIMIT_CNY ? 1500 : 2000;
    nextTierHint = "账号当前处于风控观察保护期，正常稳定消费后自动恢复升级；如需人工复核请联系客服";
  } else if (qualifyingOrderCount >= TRUST_L2_MIN_ORDERS && cumulativePaidCny >= TRUST_L2_MIN_SPEND_CNY) {
    tierCode = "l2_vip";
    tierLabel = "L2 高信用会员";
    singleLimitCny = TRUST_L2_LIMIT_CNY;
    hourlyLimitCny = 2200;
    weeklyLimitCny = 5000;
    nextTierHint = `已达自动信用最高档（单笔法币上限 ¥${TRUST_L2_LIMIT_CNY}）；更大金额可切换余额 / USDT 支付或联系客服申请专属额度`;
  } else if (qualifyingOrderCount >= TRUST_L1_MIN_ORDERS && cumulativePaidCny >= TRUST_L1_MIN_SPEND_CNY) {
    tierCode = "l1_trusted";
    tierLabel = "L1 进阶信任";
    singleLimitCny = TRUST_L1_LIMIT_CNY;
    hourlyLimitCny = 1600;
    weeklyLimitCny = 3500;
    const ordersNeeded = Math.max(0, TRUST_L2_MIN_ORDERS - qualifyingOrderCount);
    const spendNeeded = round2(Math.max(0, TRUST_L2_MIN_SPEND_CNY - cumulativePaidCny));
    const parts = [];
    if (ordersNeeded > 0) parts.push(`再完成 ${ordersNeeded} 笔有效订单（≥¥${TRUST_TIER_QUALIFYING_MIN_ORDER_CNY}）`);
    if (spendNeeded > 0) parts.push(`累计实付再增加 ¥${spendNeeded.toFixed(0)}`);
    nextTierHint = parts.length
      ? `${parts.join("且")}，单笔法币限额将自动提升至 ¥${TRUST_L2_LIMIT_CNY}`
      : `满足条件后单笔法币限额将自动提升至 ¥${TRUST_L2_LIMIT_CNY}`;
  } else {
    tierCode = "l0_base";
    tierLabel = bypassNewAccountRisk && isNewAccount ? "L0 基础账号（客服已解除新号风控）" : "L0 基础账号";
    singleLimitCny = TRUST_L0_REGISTERED_LIMIT_CNY;
    hourlyLimitCny = 1000;
    weeklyLimitCny = 2000;
    const ordersNeeded = Math.max(0, TRUST_L1_MIN_ORDERS - qualifyingOrderCount);
    const spendNeeded = round2(Math.max(0, TRUST_L1_MIN_SPEND_CNY - cumulativePaidCny));
    const parts = [];
    if (ordersNeeded > 0) parts.push(`再完成 ${ordersNeeded} 笔有效订单（≥¥${TRUST_TIER_QUALIFYING_MIN_ORDER_CNY}）`);
    if (spendNeeded > 0) parts.push(`累计实付达 ¥${TRUST_L1_MIN_SPEND_CNY}（还差 ¥${spendNeeded.toFixed(0)}）`);
    nextTierHint = parts.length
      ? `${parts.join("且")}，单笔法币限额将自动提升至 ¥${TRUST_L1_LIMIT_CNY}`
      : `满 ${TRUST_L1_MIN_ORDERS} 笔有效订单且累计实付 ¥${TRUST_L1_MIN_SPEND_CNY} 后自动提升至 ¥${TRUST_L1_LIMIT_CNY}`;
  }

  // Apply explicit admin custom single-order limit override if configured.
  const hasCustomLimit = override?.customSingleLimitCny !== null && override?.customSingleLimitCny !== undefined;
  if (hasCustomLimit) {
    const customCap = override.customSingleLimitCny;
    if (customCap > singleLimitCny) {
      hourlyLimitCny = Math.max(hourlyLimitCny, Math.round(customCap * 2.2));
      weeklyLimitCny = Math.max(weeklyLimitCny, Math.round(customCap * 5));
    } else if (customCap < singleLimitCny) {
      hourlyLimitCny = Math.min(hourlyLimitCny, Math.max(300, Math.round(customCap * 2)));
      weeklyLimitCny = Math.min(weeklyLimitCny, Math.max(600, Math.round(customCap * 4)));
    }
    // Elevating an account's single-order limit above the new-account cap (for a normal, unblocked account)
    // must also lift the L0-New 24h ¥600 wall so e.g. ¥601 is not silently blocked after admin raised cap to ¥2000.
    if (
      !isGuest &&
      !blockFiatOrder &&
      !blockFiatRecharge &&
      riskStatus === "normal" &&
      customCap > TRUST_L0_NEW_OR_GUEST_LIMIT_CNY
    ) {
      newAccount24hLimitCny = null;
      newAccountRestricted = false;
    }
    singleLimitCny = customCap;
    tierCode = "admin_override";
    tierLabel = `专属额度（单笔 ¥${customCap}）`;
    nextTierHint = `当前单笔法币限额已由客服/管理员专属配置为 ¥${customCap}；更大金额可切换余额 / USDT 支付`;
  }

  return {
    tierCode,
    tierLabel,
    singleLimitCny,
    hourlyLimitCny,
    weeklyLimitCny,
    newAccount24hLimitCny,
    isGuest,
    isNewAccount,
    newAccountRestricted,
    bypassNewAccountRisk,
    blockFiatRecharge,
    blockFiatOrder,
    customSingleLimitCny: hasCustomLimit ? override.customSingleLimitCny : null,
    qualifyingOrderCount,
    cumulativePaidCny,
    paidRechargeCount,
    paidRechargeCny,
    accountAgeHours,
    riskStatus,
    recentRefundCount30d,
    recentHighRiskCount7d,
    downgradedReason,
    nextTierHint,
    override: override ?? {
      bypassNewAccountRisk: false,
      blockFiatRecharge: false,
      blockFiatOrder: false,
      customSingleLimitCny: null,
      note: "",
      updatedAt: null,
      updatedByEmail: null,
      updatedById: null,
    },
  };
}

/**
 * Build a safe public subset for client checkout / recharge UI (never exposes internal risk reason codes).
 */
export function toPublicPaymentLimitProfile(profile) {
  return {
    tierCode: profile.tierCode,
    tierLabel: profile.tierLabel,
    singleLimitCny: profile.singleLimitCny,
    isGuest: profile.isGuest,
    isNewAccount: profile.isNewAccount,
    newAccountRestricted: profile.newAccountRestricted,
    bypassNewAccountRisk: profile.bypassNewAccountRisk,
    blockFiatRecharge: profile.blockFiatRecharge,
    blockFiatOrder: profile.blockFiatOrder,
    qualifyingOrderCount: profile.qualifyingOrderCount,
    cumulativePaidCny: profile.cumulativePaidCny,
    nextTierHint: profile.nextTierHint,
  };
}

function finiteNumber(value) {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? num : 0;
}

function round2(value) {
  return Number(value.toFixed(2));
}
