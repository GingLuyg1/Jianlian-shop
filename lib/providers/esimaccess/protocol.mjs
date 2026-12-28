import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export const ESIMACCESS_SUPPLIER_CODE = "esimaccess";
export const ESIMACCESS_DEFAULT_BASE_URL = "https://api.esimaccess.com/api/v1/open";
export const ESIMACCESS_DEFAULT_FX_RATE = 7.25;
export const ESIMACCESS_DEFAULT_MARKUP_MULTIPLIER = 1.3;
export const ESIMACCESS_DEFAULT_MAX_ORDER_QUANTITY = 5;
export const ESIMACCESS_DEFAULT_DAILY_LIMIT_USD = 100;
export const ESIMACCESS_DEFAULT_LOW_BALANCE_USD = 20;

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const AMOUNT_SCALE = 10_000;

const SMDP_HOST_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const LPA_TOKEN_RE = /^LPA:1\$([^\s$]+)\$([^\s$]+)(?:\$([^\s$]*))?(?:\$([^\s$]*))?$/i;
const UPSTREAM_BRAND_OR_URL_RE = /esimaccess|redtea|qrsim|bitrefill|https?:\/\/|\bwww\.[a-z0-9-]+\.[a-z]{2,}/i;
const ICCID_RE = /^[A-Za-z0-9]{10,32}$/;
const ISO_DATE_RE = /(?:^|[^\d])(\d{4}-\d{2}-\d{2})(?:$|[^\d])/;
const PACKAGE_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{1,79}$/;

/**
 * Exact eSIM Access HMAC-SHA256 signing string:
 * signatureString = timestamp + requestId + accessCode + rawBody
 */
export function buildEsimaccessSignatureString({ timestamp, requestId, accessCode, rawBody }) {
  return `${String(timestamp ?? "")}${String(requestId ?? "")}${String(accessCode ?? "")}${String(rawBody ?? "")}`;
}

export function computeEsimaccessSignature({ timestamp, requestId, accessCode, secretKey, rawBody }) {
  const payload = buildEsimaccessSignatureString({ timestamp, requestId, accessCode, rawBody });
  return createHmac("sha256", String(secretKey ?? "")).update(payload, "utf8").digest("hex").toLowerCase();
}

export function buildEsimaccessAuthHeaders({
  accessCode,
  secretKey,
  rawBody = "",
  timestamp = String(Date.now()),
  requestId = randomUUID(),
  authMode = "key_pair",
}) {
  const headers = {
    "Content-Type": "application/json",
    "RT-AccessCode": String(accessCode),
  };
  if (authMode === "key_pair" && secretKey) {
    headers["RT-AuthType"] = "KEY_PAIR";
    headers["RT-Timestamp"] = String(timestamp);
    headers["RT-RequestID"] = String(requestId);
    headers["RT-Signature"] = computeEsimaccessSignature({
      timestamp,
      requestId,
      accessCode,
      secretKey,
      rawBody,
    });
  }
  return headers;
}

export function timingSafeHexEqual(provided, expected) {
  const a = String(provided ?? "").trim().toLowerCase();
  const b = String(expected ?? "").trim().toLowerCase();
  if (!a || !b || a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
}

export function verifyEsimaccessWebhookSignature({
  providedSignature,
  timestamp,
  requestId,
  accessCode,
  secretKey,
  rawBody,
}) {
  if (!providedSignature || !secretKey) return false;
  const sig = String(providedSignature).trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(sig)) return false;

  // Support signed KEY_PAIR style (timestamp + requestId + accessCode + rawBody)
  // Do NOT fall back to body-only HMAC when KEY_PAIR headers are present (prevents timestamp bypass).
  if (timestamp && requestId && accessCode) {
    const expected = computeEsimaccessSignature({
      timestamp,
      requestId,
      accessCode,
      secretKey,
      rawBody,
    });
    return timingSafeHexEqual(sig, expected);
  }

  // Fallback HMAC(rawBody, secretKey) only when KEY_PAIR headers are absent
  const bodyOnlyExpected = createHmac("sha256", String(secretKey)).update(String(rawBody ?? ""), "utf8").digest("hex").toLowerCase();
  return timingSafeHexEqual(sig, bodyOnlyExpected);
}

/**
 * Converts eSIM Access integer raw unit (1/10000 USD) to exact fixed USD string.
 * Example: 15000 -> "1.5000"
 */
export function esimaccessRawAmountToUsdString(rawAmount) {
  if (rawAmount === null || rawAmount === undefined) return null;
  const str = String(rawAmount).trim();
  if (!str) return null;
  if (!/^-?\d+$/.test(str)) {
    const num = Number(str);
    if (!Number.isFinite(num)) return null;
    return (Math.trunc(num) / AMOUNT_SCALE).toFixed(4);
  }
  const negative = str.startsWith("-");
  const digits = negative ? str.slice(1) : str;
  const value = BigInt(digits);
  const whole = value / BigInt(AMOUNT_SCALE);
  const frac = (value % BigInt(AMOUNT_SCALE)).toString().padStart(4, "0");
  return `${negative && value > BigInt(0) ? "-" : ""}${whole.toString()}.${frac}`;
}

export function usdToEsimaccessRawAmount(usdValue) {
  if (usdValue === null || usdValue === undefined) return null;
  if (typeof usdValue === "string" && !usdValue.trim()) return null;
  const num = Number(usdValue);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * AMOUNT_SCALE);
}

export function buildEsimaccessRequestId(orderId, orderItemId) {
  const digest = createHash("sha256")
    .update(`esimaccess:${String(orderId ?? "")}:${String(orderItemId ?? "")}`, "utf8")
    .digest("hex")
    .slice(0, 32);
  return `jl-esim-${digest}`;
}

export function isValidEsimaccessPackageCode(value) {
  const code = String(value ?? "").trim();
  return PACKAGE_CODE_RE.test(code);
}

export function parsePositiveNumber(value, fallback = null) {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return n;
}

export function parseEsimaccessFxRate(env = process.env) {
  const raw = String(env?.ESIMACCESS_USD_CNY_RATE ?? "").trim();
  if (!raw) return ESIMACCESS_DEFAULT_FX_RATE;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 20) {
    return ESIMACCESS_DEFAULT_FX_RATE;
  }
  return Number(parsed.toFixed(4));
}

export function parseEsimaccessMaxOrderQuantity(env = process.env) {
  const raw = String(env?.ESIMACCESS_MAX_ORDER_QUANTITY ?? "").trim();
  if (!raw) return ESIMACCESS_DEFAULT_MAX_ORDER_QUANTITY;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 50) {
    return ESIMACCESS_DEFAULT_MAX_ORDER_QUANTITY;
  }
  return parsed;
}

export function parseEsimaccessDailyLimitUsd(env = process.env) {
  const raw = String(env?.ESIMACCESS_DAILY_PURCHASE_LIMIT_USD ?? "").trim();
  if (!raw) return ESIMACCESS_DEFAULT_DAILY_LIMIT_USD;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return ESIMACCESS_DEFAULT_DAILY_LIMIT_USD;
  }
  return Number(parsed.toFixed(2));
}

export function parseEsimaccessLowBalanceThresholdUsd(env = process.env) {
  const raw = String(env?.ESIMACCESS_LOW_BALANCE_THRESHOLD_USD ?? "").trim();
  if (!raw) return ESIMACCESS_DEFAULT_LOW_BALANCE_USD;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return ESIMACCESS_DEFAULT_LOW_BALANCE_USD;
  }
  return Number(parsed.toFixed(2));
}

export function calculateSuggestedCnyPrice({
  costUsd,
  fxRate = ESIMACCESS_DEFAULT_FX_RATE,
  markupMultiplier = ESIMACCESS_DEFAULT_MARKUP_MULTIPLIER,
}) {
  const cost = Number(costUsd);
  const fx = Number(fxRate);
  const mult = Number(markupMultiplier);
  if (!Number.isFinite(cost) || cost <= 0 || !Number.isFinite(fx) || fx <= 0 || !Number.isFinite(mult) || mult < 1) {
    return null;
  }
  // Exact cent rounding up (ceil to 0.01) to preserve at least +30% target margin
  const costCnyCents = Math.round(cost * fx * 100);
  const retailCents = Math.ceil(costCnyCents * mult);
  return {
    costCny: (costCnyCents / 100).toFixed(2),
    suggestedRetailCny: (retailCents / 100).toFixed(2),
    markupMultiplier: mult,
  };
}

export function getBeijingDayStartIso(nowMs = Date.now()) {
  const safeNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const shifted = safeNow + BEIJING_OFFSET_MS;
  const startOfDayShifted = Math.floor(shifted / DAY_MS) * DAY_MS;
  return new Date(startOfDayShifted - BEIJING_OFFSET_MS).toISOString();
}

export function bytesToDataLabel(volumeBytes) {
  const bytes = Number(volumeBytes);
  if (!Number.isFinite(bytes) || bytes <= 0) return { dataGb: null, dataLabel: "未知流量" };
  const gib = bytes / (1024 * 1024 * 1024);
  if (gib >= 1) {
    const rounded = Math.abs(gib - Math.round(gib)) < 0.05 ? Math.round(gib) : Number(gib.toFixed(2));
    return { dataGb: rounded, dataLabel: `${rounded} GB` };
  }
  const mib = Math.round(bytes / (1024 * 1024));
  return { dataGb: Number((mib / 1024).toFixed(3)), dataLabel: `${mib} MB` };
}

export function detectChinaRoamingIpHint({ locationCode, name, description, ipExport }) {
  const loc = String(locationCode ?? "").trim().toUpperCase();
  const exportRaw = String(ipExport ?? "").trim().toUpperCase();
  const text = `${String(name ?? "")} ${String(description ?? "")} ${exportRaw}`.toLowerCase();
  const isChina =
    loc === "CN" ||
    loc === "CN-3" ||
    loc.startsWith("CN-") ||
    /\bchina\b|中国大陆|大陆漫游/.test(text);
  const hasSgOrNonHk =
    /\bsg\b|singapore|新加坡|non[\s-]?hk|no[\s-]?hk|chatgpt|claude|\bai\b/.test(text);
  const hasHk = /\bhk\b|hong\s*kong|香港/.test(text);

  if (!isChina) {
    return { isChinaRoaming: false, ipExitRisk: "none", ipExitHint: "仅限目标国家/地区当地基站使用，在国内通常无信号" };
  }

  // Trust explicit upstream ipExport field first so multi-region plans like
  // "China (mainland HK Macao) 20GB 30Days" with ipExport="SG" are NOT misclassified as HK exit.
  if (exportRaw) {
    const exportParts = exportRaw.split(/[/,\s]+/).filter(Boolean);
    const hasHkOrCnExport = exportParts.some((code) => code === "HK" || code === "MO" || code === "CN");
    const hasNonHkExport = exportParts.some((code) => code !== "HK" && code !== "MO" && code !== "CN");
    const isHkOnlyExport = exportParts.length > 0 && exportParts.every((code) => code === "HK" || code === "MO" || code === "CN");
    if (hasNonHkExport && !hasHkOrCnExport) {
      return {
        isChinaRoaming: true,
        ipExitRisk: "low",
        ipExitHint: `上游标注出口 IP 为 ${exportRaw}（非香港出口），适合国内漫游使用 Claude/ChatGPT（仍建议实测 1 张）`,
      };
    }
    if (hasNonHkExport && hasHkOrCnExport) {
      return {
        isChinaRoaming: true,
        ipExitRisk: "unknown",
        ipExitHint: `上游标注混合出口 IP（${exportRaw}），含香港/大中华节点，用于 Claude 前请先买小包实测`,
      };
    }
    if (isHkOnlyExport) {
      return {
        isChinaRoaming: true,
        ipExitRisk: "high",
        ipExitHint: `注意：上游标注出口 IP 为 ${exportRaw}（香港/大中华区出口），可能无法访问 Claude/ChatGPT`,
      };
    }
  }

  if (hasSgOrNonHk && !hasHk) {
    return {
      isChinaRoaming: true,
      ipExitRisk: "low",
      ipExitHint: "标注非香港/新加坡出口或 AI 优化，适合国内漫游使用 Claude/ChatGPT（仍建议实测 1 张）",
    };
  }
  if (hasHk) {
    return {
      isChinaRoaming: true,
      ipExitRisk: "high",
      ipExitHint: "注意：疑似香港（HK）出口 IP，可能无法访问 Claude/ChatGPT",
    };
  }
  return {
    isChinaRoaming: true,
    ipExitRisk: "unknown",
    ipExitHint: "国内漫游套餐未明确标注出口节点，用于 Claude 前请先买小包实测 IP",
  };
}

export function normalizeEsimaccessPackage(rawPkg, { fxRate = ESIMACCESS_DEFAULT_FX_RATE, markupMultiplier = ESIMACCESS_DEFAULT_MARKUP_MULTIPLIER } = {}) {
  const pkg = rawPkg && typeof rawPkg === "object" ? rawPkg : {};
  const packageCode = String(pkg.packageCode ?? "").trim();
  const slug = String(pkg.slug ?? "").trim() || null;
  const name = String(pkg.name ?? "").trim() || packageCode;
  const priceRaw = Number(pkg.price);
  const priceUsdStr = esimaccessRawAmountToUsdString(pkg.price);
  const priceUsdNum = priceUsdStr !== null ? Number(priceUsdStr) : null;
  const retailPriceRaw = pkg.retailPrice !== undefined ? pkg.retailPrice : null;
  const retailPriceUsdStr = retailPriceRaw !== null ? esimaccessRawAmountToUsdString(retailPriceRaw) : null;
  const duration = Number.isFinite(Number(pkg.duration)) ? Number(pkg.duration) : null;
  const durationUnit = String(pkg.durationUnit ?? "DAY").trim().toUpperCase();
  const locationCode = String(pkg.locationCode ?? pkg.location ?? "").trim().toUpperCase();
  const location = String(pkg.location ?? locationCode).trim();
  const description = typeof pkg.description === "string" ? pkg.description.trim() : "";
  const ipExport = typeof pkg.ipExport === "string" ? pkg.ipExport.trim() : "";
  const speed = typeof pkg.speed === "string" ? pkg.speed.trim() : "";
  const { dataGb, dataLabel } = bytesToDataLabel(pkg.volume);
  const pricing = priceUsdNum !== null ? calculateSuggestedCnyPrice({ costUsd: priceUsdNum, fxRate, markupMultiplier }) : null;
  const ipHint = detectChinaRoamingIpHint({ locationCode, name, description, ipExport });

  return {
    packageCode,
    slug,
    name,
    priceRaw: Number.isFinite(priceRaw) ? Math.trunc(priceRaw) : null,
    priceUsd: priceUsdStr,
    retailPriceUsd: retailPriceUsdStr,
    costCny: pricing?.costCny ?? null,
    suggestedRetailCny: pricing?.suggestedRetailCny ?? null,
    fxRate,
    markupMultiplier,
    volumeBytes: Number.isFinite(Number(pkg.volume)) ? Number(pkg.volume) : null,
    dataGb,
    dataLabel,
    duration,
    durationUnit,
    locationCode,
    location,
    speed: speed || null,
    ipExport: ipExport || null,
    description: description ? description.slice(0, 400) : null,
    isChinaRoaming: ipHint.isChinaRoaming,
    ipExitRisk: ipHint.ipExitRisk,
    ipExitHint: ipHint.ipExitHint,
  };
}

/**
 * Extracts and white-label sanitizes a single eSIM profile returned by /esim/query.
 * Strictly drops qrCodeUrl and any upstream brand/link; fail-closed if LPA is missing or tainted.
 */
export function extractEsimaccessWhiteLabelDelivery(profile) {
  const row = profile && typeof profile === "object" ? profile : {};
  const rawAc = String(row.ac ?? row.lpa ?? "").trim();
  if (!rawAc) {
    return { ok: false, errorCode: "ESIM_LPA_MISSING" };
  }
  const match = LPA_TOKEN_RE.exec(rawAc);
  if (!match) {
    return { ok: false, errorCode: "ESIM_LPA_INVALID" };
  }

  const smdpAddress = (match[1] ?? "").trim();
  const activationCode = (match[2] ?? "").trim();
  const oid = (match[3] ?? "").trim();
  const conf = (match[4] ?? "").trim();

  if (
    !smdpAddress
    || smdpAddress.length > 253
    || !SMDP_HOST_RE.test(smdpAddress)
    || UPSTREAM_BRAND_OR_URL_RE.test(smdpAddress)
  ) {
    return { ok: false, errorCode: "ESIM_SMDP_REJECTED" };
  }
  if (!activationCode || activationCode.length > 160 || UPSTREAM_BRAND_OR_URL_RE.test(activationCode)) {
    return { ok: false, errorCode: "ESIM_ACTIVATION_CODE_REJECTED" };
  }
  if ((oid && UPSTREAM_BRAND_OR_URL_RE.test(oid)) || (conf && UPSTREAM_BRAND_OR_URL_RE.test(conf))) {
    return { ok: false, errorCode: "ESIM_LPA_TAINTED" };
  }

  const parts = ["LPA:1", smdpAddress, activationCode];
  if (oid || conf) parts.push(oid);
  if (conf) parts.push(conf);
  const lpa = parts.join("$");

  const rawIccid = String(row.iccid ?? "").trim().replace(/-/g, "");
  const iccid = ICCID_RE.test(rawIccid) && !UPSTREAM_BRAND_OR_URL_RE.test(rawIccid) ? rawIccid : null;

  const rawExpired = String(row.expiredTime ?? row.expirationDate ?? "").trim();
  const dateMatch = ISO_DATE_RE.exec(rawExpired);
  const expirationDate = dateMatch ? dateMatch[1] : null;

  const lines = [lpa];
  if (iccid) lines.push(`ICCID: ${iccid}`);
  if (expirationDate) lines.push(`最晚安装有效期: ${expirationDate}`);

  return {
    ok: true,
    lpa,
    smdpAddress,
    activationCode,
    iccid,
    expirationDate,
    block: lines.join("\n"),
  };
}

export function formatEsimaccessDeliveryBlocks(profiles, expectedCount = 1) {
  if (!Array.isArray(profiles) || profiles.length === 0) {
    return { ok: false, status: "pending", errorCode: "ESIM_PROFILES_PENDING", blocks: [], content: null };
  }
  const safeExpected = Number.isSafeInteger(expectedCount) && expectedCount > 0 ? expectedCount : profiles.length;
  if (profiles.length < safeExpected) {
    return { ok: false, status: "pending", errorCode: "ESIM_PROFILES_INCOMPLETE", blocks: [], content: null };
  }

  const extracted = [];
  for (const profile of profiles.slice(0, safeExpected)) {
    const parsed = extractEsimaccessWhiteLabelDelivery(profile);
    if (!parsed.ok) {
      return {
        ok: false,
        status: "invalid",
        errorCode: parsed.errorCode,
        blocks: [],
        content: null,
      };
    }
    extracted.push(parsed);
  }

  return {
    ok: true,
    status: "ready",
    errorCode: null,
    blocks: extracted,
    content: extracted.map((item) => item.block).join("\n\n"),
  };
}

export function evaluateEsimaccessProfitGuard({
  effectivePaidUnitCny,
  liveCostUsd,
  fxRate = ESIMACCESS_DEFAULT_FX_RATE,
  maxUnitCostUsd = null,
}) {
  const paidCny = Number(effectivePaidUnitCny);
  const costUsd = Number(liveCostUsd);
  const fx = Number(fxRate);

  if (!Number.isFinite(costUsd) || costUsd <= 0) {
    return { allowed: false, code: "ESIMACCESS_REALTIME_PRICE_MISSING", reason: "未能获取有效的红茶实时成本" };
  }
  if (!Number.isFinite(fx) || fx <= 0) {
    return { allowed: false, code: "ESIMACCESS_FX_RATE_INVALID", reason: "汇率配置无效" };
  }
  if (!Number.isFinite(paidCny) || paidCny <= 0) {
    return { allowed: false, code: "ESIMACCESS_PAID_AMOUNT_INVALID", reason: "订单实付单价无效或为 0，已拦截采购" };
  }

  const capUsd = maxUnitCostUsd !== null && maxUnitCostUsd !== undefined && maxUnitCostUsd !== ""
    ? Number(maxUnitCostUsd)
    : null;
  if (capUsd !== null && (!Number.isFinite(capUsd) || capUsd <= 0)) {
    return { allowed: false, code: "ESIMACCESS_MAX_COST_INVALID", reason: "商品最高成本上限配置无效" };
  }
  if (capUsd !== null && costUsd > capUsd + 0.0001) {
    return {
      allowed: false,
      code: "ESIMACCESS_UNIT_COST_EXCEEDED",
      reason: `红茶实时成本 $${costUsd.toFixed(4)} 超过最高成本上限 $${capUsd.toFixed(4)}`,
    };
  }

  const costCny = Number((costUsd * fx).toFixed(4));
  if (paidCny + 0.0001 < costCny) {
    return {
      allowed: false,
      code: "ESIMACCESS_BELOW_COST_BLOCKED",
      reason: `券后实付单价 ¥${paidCny.toFixed(2)} 低于红茶实时成本 ¥${costCny.toFixed(2)}（$${costUsd.toFixed(4)} × ${fx}）`,
    };
  }

  return {
    allowed: true,
    code: null,
    costUsd,
    costCny,
    effectivePaidUnitCny: paidCny,
  };
}

export function evaluateEsimaccessDailySpendCap({
  spentUsdToday,
  proposedCostUsd,
  dailyLimitUsd = ESIMACCESS_DEFAULT_DAILY_LIMIT_USD,
}) {
  const spent = Number(spentUsdToday ?? 0);
  const proposed = Number(proposedCostUsd ?? 0);
  const limit = Number(dailyLimitUsd);

  if (!Number.isFinite(spent) || spent < 0) {
    return { allowed: false, code: "ESIMACCESS_DAILY_SPEND_INVALID", reason: "当日累计消费统计异常" };
  }
  if (!Number.isFinite(proposed) || proposed <= 0) {
    return { allowed: false, code: "ESIMACCESS_PROPOSED_COST_INVALID", reason: "本单预估成本无效" };
  }
  if (!Number.isFinite(limit) || limit <= 0) {
    return { allowed: false, code: "ESIMACCESS_DAILY_LIMIT_INVALID", reason: "单日消费上限配置无效" };
  }
  const spentRaw = Math.round(spent * AMOUNT_SCALE);
  const proposedRaw = Math.round(proposed * AMOUNT_SCALE);
  const limitRaw = Math.round(limit * AMOUNT_SCALE);
  if (spentRaw + proposedRaw > limitRaw) {
    return {
      allowed: false,
      code: "ESIMACCESS_DAILY_LIMIT_EXCEEDED",
      reason: `今日已累计 $${(spentRaw / AMOUNT_SCALE).toFixed(2)}，叠加本单 $${(proposedRaw / AMOUNT_SCALE).toFixed(2)} 超过单日封顶 $${(limitRaw / AMOUNT_SCALE).toFixed(2)}`,
      spentUsdToday: spentRaw / AMOUNT_SCALE,
      proposedCostUsd: proposedRaw / AMOUNT_SCALE,
      dailyLimitUsd: limitRaw / AMOUNT_SCALE,
    };
  }
  return {
    allowed: true,
    code: null,
    spentUsdToday: spentRaw / AMOUNT_SCALE,
    proposedCostUsd: proposedRaw / AMOUNT_SCALE,
    dailyLimitUsd: limitRaw / AMOUNT_SCALE,
    remainingUsdToday: (limitRaw - spentRaw - proposedRaw) / AMOUNT_SCALE,
  };
}

/**
 * Strictly determines if an eSIM profile from /esim/query is safe to cancel for refund.
 * Only uninstalled, unused profiles (GOT_RESOURCE / RELEASED with 0 usage) are cancelable.
 */
export function isEsimaccessProfileCancelable(profile) {
  const row = profile && typeof profile === "object" ? profile : {};
  const esimStatus = String(row.esimStatus ?? "").trim().toUpperCase();
  const smdpStatus = String(row.smdpStatus ?? "").trim().toUpperCase();
  const orderUsage = Number(row.orderUsage ?? 0);

  if (["CANCEL", "CANCELED", "CANCELLED"].includes(esimStatus)) {
    return { cancelable: false, reason: "该 eSIM 已处于取消/退回状态，无需重复撤单" };
  }
  if (["IN_USE", "USED_UP", "USED_EXPIRED", "UNUSED_EXPIRED", "REVOKED"].includes(esimStatus)) {
    return { cancelable: false, reason: `上游状态为 ${esimStatus}（已使用/已过期/已吊销），禁止撤单` };
  }
  if (["ENABLED", "DISABLED", "DELETED", "ERROR"].includes(smdpStatus)) {
    return { cancelable: false, reason: `SM-DP+ 状态为 ${smdpStatus}（已下载安装或异常），禁止撤单` };
  }
  if (!Number.isFinite(orderUsage) || orderUsage !== 0) {
    return { cancelable: false, reason: `流量消耗字段异常或已产生消耗（orderUsage=${String(row.orderUsage)}），按安全策略禁止撤单` };
  }
  if (esimStatus === "GOT_RESOURCE" && (!smdpStatus || smdpStatus === "RELEASED")) {
    return { cancelable: true, reason: "确认未安装且 0 流量消耗，可向红茶申请撤单退回余额" };
  }
  return {
    cancelable: false,
    reason: `当前状态（esimStatus=${esimStatus || "UNKNOWN"}, smdpStatus=${smdpStatus || "UNKNOWN"}）不满足撤单安全条件`,
  };
}

function parseDataGbFromText(text) {
  const match = String(text ?? "").match(/(\d+(?:\.\d+)?)\s*(GB|G|MB)\b/i);
  if (!match) return null;
  const val = Number(match[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  return match[2].toUpperCase() === "MB" ? Number((val / 1024).toFixed(3)) : val;
}

function parseDaysFromText(text) {
  const match = String(text ?? "").match(/(\d+)\s*(?:days?|天|日)\b/i);
  if (!match) return null;
  const val = Number(match[1]);
  return Number.isFinite(val) && val > 0 ? Math.trunc(val) : null;
}

const COUNTRY_NAME_TO_CODE = [
  { code: "CN", re: /\bchina\b|中国|大陆/i },
  { code: "GB", re: /\bunited kingdom\b|\buk\b|英国/i },
  { code: "SG", re: /\bsingapore\b|新加坡/i },
  { code: "US", re: /\bunited states\b|\busa\b|\bus\b|美国/i },
  { code: "JP", re: /\bjapan\b|日本/i },
  { code: "PK", re: /\bpakistan\b|巴基斯坦/i },
  { code: "KR", re: /\bkorea\b|韩国/i },
  { code: "TH", re: /\bthailand\b|泰国/i },
  { code: "MY", re: /\bmalaysia\b|马来西亚/i },
  { code: "HK", re: /\bhong kong\b|香港/i },
  { code: "TW", re: /\btaiwan\b|台湾/i },
];

export function inferCountryCodeFromEsimItem(item) {
  const explicit = String(item?.countryCode ?? "").trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(explicit)) return explicit;
  const haystack = `${String(item?.slug ?? "")} ${String(item?.productName ?? "")} ${String(item?.skuTitle ?? "")}`;
  for (const entry of COUNTRY_NAME_TO_CODE) {
    if (entry.re.test(haystack)) return entry.code;
  }
  return null;
}

/**
 * Compares existing Bitrefill eSIM SKUs against live eSIM Access packages.
 */
export function compareBitrefillAndEsimaccessCatalog(bitrefillItems, esimaccessPackages, { fxRate = ESIMACCESS_DEFAULT_FX_RATE } = {}) {
  const pkgs = Array.isArray(esimaccessPackages) ? esimaccessPackages : [];
  return (Array.isArray(bitrefillItems) ? bitrefillItems : []).map((item) => {
    const countryCode = inferCountryCodeFromEsimItem(item);
    const dataGb = item.dataGb ?? parseDataGbFromText(`${item.skuTitle ?? ""} ${item.productName ?? ""}`);
    const durationDays = item.durationDays ?? parseDaysFromText(`${item.skuTitle ?? ""} ${item.productName ?? ""}`);
    const bitrefillCostUsd = parsePositiveNumber(item.costUsd);
    const retailCny = parsePositiveNumber(item.retailCny);

    let bestMatch = null;
    if (countryCode && dataGb) {
      const candidates = pkgs.filter((pkg) => {
        if (String(pkg.locationCode ?? "").toUpperCase() !== countryCode) return false;
        if (!pkg.dataGb || !pkg.priceUsd) return false;
        const gbClose = Math.abs(pkg.dataGb - dataGb) / dataGb <= 0.1;
        if (!gbClose) return false;
        if (durationDays && pkg.duration && Math.abs(pkg.duration - durationDays) > 7) return false;
        return true;
      });
      candidates.sort((a, b) => Number(a.priceUsd) - Number(b.priceUsd));
      bestMatch = candidates[0] ?? null;
    }

    const esimCostUsd = bestMatch ? Number(bestMatch.priceUsd) : null;
    const diffUsd = bitrefillCostUsd !== null && esimCostUsd !== null ? Number((bitrefillCostUsd - esimCostUsd).toFixed(4)) : null;
    const diffPct = bitrefillCostUsd !== null && esimCostUsd !== null && bitrefillCostUsd > 0
      ? Number(((diffUsd / bitrefillCostUsd) * 100).toFixed(1))
      : null;

    let recommendation = "NO_MATCH";
    if (bestMatch) {
      if (diffUsd === null || diffUsd > 0.01) {
        recommendation = "SWITCH_TO_ESIMACCESS";
      } else {
        recommendation = "KEEP_BITREFILL";
      }
    }

    return {
      productId: item.productId,
      skuId: item.skuId ?? null,
      slug: item.slug ?? null,
      productName: item.productName,
      skuTitle: item.skuTitle ?? null,
      countryCode,
      dataGb,
      durationDays,
      retailCny: retailCny !== null ? retailCny.toFixed(2) : null,
      bitrefillCostUsd: bitrefillCostUsd !== null ? bitrefillCostUsd.toFixed(4) : null,
      bitrefillCostCny: bitrefillCostUsd !== null ? (bitrefillCostUsd * fxRate).toFixed(2) : null,
      esimaccessMatch: bestMatch
        ? {
            packageCode: bestMatch.packageCode,
            name: bestMatch.name,
            dataLabel: bestMatch.dataLabel,
            duration: bestMatch.duration,
            priceUsd: bestMatch.priceUsd,
            costCny: bestMatch.costCny,
            suggestedRetailCny: bestMatch.suggestedRetailCny,
            ipExitRisk: bestMatch.ipExitRisk,
            ipExitHint: bestMatch.ipExitHint,
          }
        : null,
      savingUsd: diffUsd,
      savingPct: diffPct,
      recommendation,
    };
  });
}
