/**
 * 5mail.io API 邮箱接码定价与发货格式工具（纯函数，无浮点资金漂移）
 *
 * 定价规则（2026-12-07 老板拍板）：
 * - 上游报价单位为 USD / USDT（U）
 * - Instagram (Ins) 维持原价（加价 0 U）
 * - 其他全部接码项目统一加价 +0.01 U
 * - 折合人民币按站点统一实时 USDT/CNY 汇率（向上取整至 0.01 元）
 */

export const FIVEMAIL_INS_MARKUP_USD = 0;
export const FIVEMAIL_DEFAULT_MARKUP_USD = 0.01;
export const FIVEMAIL_DEFAULT_USDT_CNY_RATE = 6.8;
export const FIVEMAIL_ALLOWED_SEPARATORS = Object.freeze(["----", ":", "|", ","]);

/**
 * 判断是否为 Instagram (Ins) 接码项目。
 */
export function isInstagramFivemailService(code, name = "") {
  const normCode = String(code ?? "").trim().toLowerCase();
  const normName = String(name ?? "").trim().toLowerCase();
  if (!normCode && !normName) return false;
  if (
    normCode === "ins" ||
    normCode === "ig" ||
    normCode === "instagram" ||
    normCode === "gmail_ins" ||
    normCode === "gmail_instagram" ||
    /(?:^|[_-])(ins|instagram)(?:$|[_-])/.test(normCode)
  ) {
    return true;
  }
  return /\binstagram\b|\bins\b/.test(normName);
}

/**
 * 按项目返回固定加价（单位：USD / U）。
 */
export function getFivemailMarkupUsd(code, name = "") {
  return isInstagramFivemailService(code, name)
    ? FIVEMAIL_INS_MARKUP_USD
    : FIVEMAIL_DEFAULT_MARKUP_USD;
}

/**
 * 精确整数运算计算零售价（USD 与 CNY），避免 IEEE-754 浮点误差。
 */
export function computeFivemailRetailPrice({
  upstreamPriceUsd,
  serviceCode,
  serviceName = "",
  usdtCnyRate = FIVEMAIL_DEFAULT_USDT_CNY_RATE,
}) {
  const baseUsd = Number(upstreamPriceUsd);
  const rate = Number(usdtCnyRate);
  if (!Number.isFinite(baseUsd) || baseUsd < 0) {
    throw new Error("FIVEMAIL_INVALID_UPSTREAM_PRICE_USD");
  }
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error("FIVEMAIL_INVALID_USDT_CNY_RATE");
  }

  const markupUsd = getFivemailMarkupUsd(serviceCode, serviceName);
  const baseMicro = Math.round(baseUsd * 1_000_000);
  const markupMicro = Math.round(markupUsd * 1_000_000);
  const sellMicroUsd = baseMicro + markupMicro;
  const sellPriceUsd = Number((sellMicroUsd / 1_000_000).toFixed(6));

  // CNY 精确按分向上取整（至少 0.01 元），避免汇率换算尾差亏损
  const rateScaled = Math.round(rate * 10_000); // 4 位小数精度
  // sellMicroUsd * rateScaled 的单位是 10^-10 元；每 1 分 = 10^8 单位
  const cnyTenBillionths = BigInt(sellMicroUsd) * BigInt(rateScaled);
  const centUnit = BigInt(100_000_000);
  const centsBig = (cnyTenBillionths + centUnit - BigInt(1)) / centUnit;
  const cents = Math.max(1, Number(centsBig));
  const sellPriceCny = Number((cents / 100).toFixed(2));

  return {
    upstreamPriceUsd: Number((baseMicro / 1_000_000).toFixed(6)),
    markupUsd,
    sellPriceUsd,
    exchangeRate: Number(rate.toFixed(4)),
    sellPriceCny,
    isInstagram: isInstagramFivemailService(serviceCode, serviceName),
  };
}

/**
 * 校验并规范化发货分隔符（默认 ----）。
 */
export function normalizeFivemailSeparator(raw) {
  const value = String(raw ?? "").trim();
  return FIVEMAIL_ALLOWED_SEPARATORS.includes(value) ? value : "----";
}

/**
 * 从订单 customer_note 中提取用户选择的分隔符（如 `分隔符: ----`）。
 */
export function extractFivemailSeparatorFromNote(note) {
  if (typeof note !== "string" || !note.trim()) return "----";
  const match = note.match(/分隔符[：:]\s*(----|:|\||,)/);
  return normalizeFivemailSeparator(match?.[1]);
}

/**
 * 组装面向买家的脱敏中转交付行（绝不包含 5mail 上游 Token 或 uid）。
 */
export function buildJianlianOtpProxyUrl(publicToken, origin = "https://www.jianlian.shop") {
  const cleanOrigin = String(origin || "https://www.jianlian.shop").replace(/\/+$/, "");
  const cleanToken = String(publicToken || "").trim();
  return `${cleanOrigin}/api/otp/${encodeURIComponent(cleanToken)}`;
}

export function formatFivemailDeliveryLine({
  email,
  publicToken,
  separator = "----",
  origin = "https://www.jianlian.shop",
}) {
  const sep = normalizeFivemailSeparator(separator);
  return `${String(email || "").trim()}${sep}${buildJianlianOtpProxyUrl(publicToken, origin)}`;
}

/**
 * 5mail 实时成本防倒挂校验（精确按分向上取整核算上游人民币成本）。
 */
export function evaluateFivemailProfitGuard({
  upstreamUnitUsd,
  usdtCnyRate = FIVEMAIL_DEFAULT_USDT_CNY_RATE,
  effectiveUnitPaidCny,
}) {
  const usd = Number(upstreamUnitUsd);
  const rate = Number(usdtCnyRate);
  const paid = Number(effectiveUnitPaidCny);
  if (
    !Number.isFinite(usd) ||
    usd <= 0 ||
    !Number.isFinite(rate) ||
    rate < 1 ||
    !Number.isFinite(paid) ||
    paid <= 0
  ) {
    return {
      allowed: false,
      code: "FIVEMAIL_COST_CHECK_INVALID",
      upstreamUnitCny: null,
      effectiveUnitPaidCny: Number.isFinite(paid) ? paid : null,
    };
  }
  const usdMicro = Math.round(usd * 1_000_000);
  const rateScaled = Math.round(rate * 10_000);
  const cnyTenBillionths = BigInt(usdMicro) * BigInt(rateScaled);
  const centUnit = BigInt(100_000_000);
  const cents = Math.max(1, Number((cnyTenBillionths + centUnit - BigInt(1)) / centUnit));
  const upstreamUnitCny = Number((cents / 100).toFixed(2));
  if (upstreamUnitCny > paid + 1e-9) {
    return {
      allowed: false,
      code: "FIVEMAIL_COST_EXCEEDS_PAID_PRICE",
      upstreamUnitCny,
      effectiveUnitPaidCny: paid,
    };
  }
  return {
    allowed: true,
    code: null,
    upstreamUnitCny,
    effectiveUnitPaidCny: paid,
  };
}
