export const ESIM_ZONE_FAQS = Object.freeze([
  {
    qZh: "国行 iPhone 或没有内置 eSIM 的安卓手机能用吗？",
    aZh: "国行双实体卡手机默认没有内置 eSIM 芯片，无法直接扫码写入。需自备外置 eSIM 写卡贴（如 9eSIM、eSIM.me、5ber 等）插在实体卡槽中，将本站发放的 LPA 激活码写入后即可使用。港版/澳版/海外版原生支持 eSIM 的设备直接扫码安装即可。",
    qEn: "Can Mainland China iPhones or non-eSIM Android phones use these?",
    aEn: "Devices without built-in eSIM hardware cannot scan QR codes directly. You will need a removable eSIM adapter card (e.g., 9eSIM, eSIM.me, or 5ber) to write the LPA activation code. Devices with native eSIM support can install directly via QR.",
  },
  {
    qZh: "国内漫游 eSIM 一定能打开 Claude / ChatGPT 吗？",
    aZh: "关键看套餐的「出口 IP 国家」。香港（HK）出口通常无法直连 Claude，本站卡片已明确标注出口 IP 提示：标注 SG / 非港出口的国内漫游套餐更适合访问 Claude/ChatGPT；如不确定，建议先购买小流量包实测 IP 表现。",
    qEn: "Will China roaming eSIMs work with Claude or ChatGPT?",
    aEn: "Access depends on the exit IP country. Hong Kong (HK) exits are generally blocked by Claude. Each card clearly displays its exit IP tag—plans marked SG or non-HK exit are better suited for Claude/ChatGPT. We recommend testing a small plan first if unsure.",
  },
  {
    qZh: "「自动秒发」和「人工发码」有什么区别？",
    aZh: "「自动秒发」套餐支付成功后由系统全自动下发标准 GSMA eSIM 二维码（站内离线渲染 PNG + LPA 激活串 + 邮件通知），7×24 小时即时可用；「人工发码」主要是长效年卡、大流量卡及带手机号/保号类 eSIM，由客服按队列人工处理发码。",
    qEn: "What is the difference between Instant QR and Manual QR?",
    aEn: "Instant QR plans deliver a standard GSMA eSIM QR code automatically right after payment (offline local PNG rendering, copyable LPA string, and email notice) 24/7. Manual QR applies mainly to long-term 180–365 day and native number-bearing eSIM plans.",
  },
  {
    qZh: "eSIM 二维码可以多次扫码安装吗？",
    aZh: "绝大多数 GSMA eSIM 安装码仅支持一次性绑定到 1 台设备。请在确认设备兼容、网络稳定后再扫码安装，安装后切勿随意删除 eSIM 描述文件，以免无法重新恢复。",
    qEn: "Can I scan the eSIM QR code more than once?",
    aEn: "Most GSMA eSIM profiles are single-use and bind to one device only. Please verify device compatibility and ensure a stable Wi-Fi connection before scanning, and avoid deleting the profile after installation.",
  },
]);

export const ESIM_SCENE_OPTIONS = Object.freeze([
  {
    key: "all",
    labelZh: "全部 eSIM",
    labelEn: "All eSIMs",
    shortLabelZh: "全部",
    shortLabelEn: "All",
  },
  {
    key: "cn_roaming",
    labelZh: "国内漫游 · 可开 Claude",
    labelEn: "China Roaming · Claude Ready",
    shortLabelZh: "国内漫游",
    shortLabelEn: "China Roaming",
  },
  {
    key: "travel_auto",
    labelZh: "出国旅行 · 自动秒发",
    labelEn: "Travel Data · Instant QR",
    shortLabelZh: "出国旅行",
    shortLabelEn: "Travel Data",
  },
  {
    key: "long_term_number",
    labelZh: "长效年卡 · 带号保号",
    labelEn: "Long-Term & Number Plans",
    shortLabelZh: "长效/保号",
    shortLabelEn: "Long-Term",
  },
]);

export const ESIM_HOT_COUNTRIES = Object.freeze([
  { code: "ALL", labelZh: "全部国家", labelEn: "All Regions" },
  { code: "CN", labelZh: "中国大陆", labelEn: "Mainland China" },
  { code: "GB", labelZh: "英国", labelEn: "United Kingdom" },
  { code: "SG", labelZh: "新加坡", labelEn: "Singapore" },
  { code: "US", labelZh: "美国", labelEn: "United States" },
  { code: "JP", labelZh: "日本", labelEn: "Japan" },
  { code: "PK", labelZh: "巴基斯坦", labelEn: "Pakistan" },
  { code: "HK", labelZh: "中国香港", labelEn: "Hong Kong" },
  { code: "OTHER", labelZh: "其他多国", labelEn: "Other & Global" },
]);

const HOT_COUNTRY_CODE_SET = new Set(["CN", "GB", "SG", "US", "JP", "PK", "HK"]);

const VALID_ESIM_ZONES = new Set(["cn_roaming", "travel_auto", "long_term_number"]);
const VALID_IP_EXIT_RISKS = new Set(["none", "low", "high", "unknown"]);
const COUNTRY_CODE_RE = /^[A-Z]{2,3}$/;
const UPSTREAM_LEAK_RE = /esimaccess|redtea|qrsim|bitrefill|https?:\/\/|\bwww\.[a-z0-9-]+\.[a-z]{2,}/i;

const HIDDEN_CARRIER_SLUGS = new Set([
  "api-otp-gmail-service",
  "api-otp-service",
  "temp-phone-5sim-service",
  "global-sms-verification",
]);

function asMetaRecord(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function normalizeCountryCode(raw) {
  const code = String(raw ?? "").trim().toUpperCase();
  if (code === "UK") return "GB";
  if (code === "USA") return "US";
  if (code === "CN-3") return "CN";
  if (COUNTRY_CODE_RE.test(code)) return code;
  return "";
}

/**
 * Strictly extracts ONLY non-sensitive buyer-facing eSIM metadata.
 * Never forwards supplier name, supplier cost, max unit cost, or upstream IDs.
 */
export function sanitizePublicEsimMeta(rawMetadata) {
  const rec = asMetaRecord(rawMetadata);
  const safe = {};

  if (typeof rec.esim_zone === "string") {
    const zone = rec.esim_zone.trim().toLowerCase();
    if (VALID_ESIM_ZONES.has(zone)) safe.esim_zone = zone;
  }

  if (typeof rec.esim_ip_export === "string") {
    const ipExport = rec.esim_ip_export.trim().toUpperCase();
    if (ipExport && ipExport.length <= 24 && /^[A-Z0-9/,\-\s]+$/.test(ipExport)) {
      safe.esim_ip_export = ipExport;
    }
  }

  if (typeof rec.esim_supports_claude === "boolean") {
    safe.esim_supports_claude = rec.esim_supports_claude;
  }

  if (Array.isArray(rec.esim_country_codes)) {
    const cleaned = [];
    for (const item of rec.esim_country_codes) {
      const code = normalizeCountryCode(item);
      if (code && !cleaned.includes(code)) cleaned.push(code);
      if (cleaned.length >= 6) break;
    }
    if (cleaned.length > 0) safe.esim_country_codes = cleaned;
  }

  if (typeof rec.esim_ip_exit_risk === "string") {
    const risk = rec.esim_ip_exit_risk.trim().toLowerCase();
    if (VALID_IP_EXIT_RISKS.has(risk)) safe.esim_ip_exit_risk = risk;
  }

  if (typeof rec.esim_ip_exit_hint === "string") {
    const hint = rec.esim_ip_exit_hint.trim().slice(0, 160);
    if (hint && !UPSTREAM_LEAK_RE.test(hint)) {
      safe.esim_ip_exit_hint = hint;
    }
  }

  if (typeof rec.esim_data_label === "string") {
    const dataLabel = rec.esim_data_label.trim().slice(0, 40);
    if (dataLabel && !UPSTREAM_LEAK_RE.test(dataLabel)) {
      safe.esim_data_label = dataLabel;
    }
  }

  if (rec.esim_duration_days !== undefined && rec.esim_duration_days !== null) {
    const days = Number(rec.esim_duration_days);
    if (Number.isSafeInteger(days) && days > 0 && days <= 1095) {
      safe.esim_duration_days = days;
    }
  }

  // Allow non-sensitive detection flag for existing legacy eSIM records (value is only "esim_new").
  if (typeof rec.bitrefill_delivery_kind === "string" && rec.bitrefill_delivery_kind.trim().toLowerCase() === "esim_new") {
    safe.bitrefill_delivery_kind = "esim_new";
  }

  return safe;
}

/**
 * Determines whether a storefront catalog product belongs in the /products/esim zone.
 */
export function isEsimZoneProduct(product) {
  if (!product || typeof product !== "object") return false;
  const slug = String(product.slug ?? "").trim().toLowerCase();
  const id = String(product.id ?? "").trim().toLowerCase();
  const name = String(product.name ?? "").trim();
  const nameLower = name.toLowerCase();
  const meta = asMetaRecord(product.metadata);

  if (slug && (HIDDEN_CARRIER_SLUGS.has(slug) || slug.startsWith("internal-"))) {
    return false;
  }
  if (meta.hidden_from_standard_catalog === true) {
    return false;
  }

  if (typeof meta.esim_zone === "string" && VALID_ESIM_ZONES.has(meta.esim_zone.trim().toLowerCase())) {
    return true;
  }
  if (typeof meta.esim_data_label === "string" && meta.esim_data_label.trim()) {
    return true;
  }
  if (typeof meta.bitrefill_delivery_kind === "string" && meta.bitrefill_delivery_kind.trim().toLowerCase() === "esim_new") {
    return true;
  }

  const normalizedSub = String(meta.subcategory ?? "").trim().toLowerCase().replace(/\s+/g, "");
  if (normalizedSub === "esim卡" || normalizedSub === "esim" || normalizedSub === "e-sim") {
    return true;
  }
  if (/^sch-\d+-esim$/i.test(slug) || /^sch-\d+-esim$/i.test(id)) {
    return true;
  }
  if (/^(?:esim-|travel-esim-)/i.test(slug) || /^(?:esim-|travel-esim-)/i.test(id)) {
    return true;
  }

  // Physical SIM cards that merely say "支持转 eSIM" or "实体卡" must never be misclassified.
  const isPhysicalSim = /实体卡|三合一|包邮|到付|顺丰|邮寄|寄出|转\s*e-?sim|支持\s*e-?sim|可转\s*e-?sim/i.test(name);
  if (isPhysicalSim) return false;

  if (/(?:旅行|旅游|国际|流量|数据|纯流量|预付|保号|年卡)\s*e-?sim|e-?sim\s*(?:流量|数据|套餐|旅行|旅游|卡|年卡|预付)/i.test(nameLower)) {
    return true;
  }

  return false;
}

export function isAutoDeliveryEsimProduct(product) {
  if (!product || typeof product !== "object") return false;
  const meta = asMetaRecord(product.metadata);
  const mode = String(meta.delivery_mode ?? "").trim().toLowerCase();
  const type = String(product.delivery_type ?? "").trim().toLowerCase();
  if (mode === "automatic" || mode === "automatic_digital_inventory") return true;
  if (mode === "manual" || mode === "shipping" || mode === "preorder_address" || mode === "preorder_email") {
    return false;
  }
  return type === "automatic" || type === "auto" || type === "automatic_digital_inventory";
}

function inferCountryCodesFromText(product) {
  const meta = asMetaRecord(product.metadata);
  const categoryPath = String(product.category_path ?? "");
  const text = `${categoryPath} ${String(product.slug ?? "")} ${String(product.name ?? "")}`;
  const lower = text.toLowerCase();
  const codes = [];
  const add = (code) => {
    const c = normalizeCountryCode(code);
    if (c && !codes.includes(c)) codes.push(c);
  };

  if (/\bcn-3\b|中港澳|三地/i.test(text)) {
    add("CN");
    add("HK");
    add("MO");
  }
  if (/中国大陆|大陆漫游|mainland china|\bchina\b|(?<![a-z])cn(?![a-z_-]*\d)/i.test(text) && !/中澳|中港澳台|仅限港澳/.test(text)) {
    add("CN");
  }
  if (/英国|united kingdom|\buk\b|\bgb\b|ctexcel|giffgaff|vodafone uk|three uk|(?<![a-z])ckh509|ckh510/i.test(lower)) {
    add("GB");
  }
  if (/新加坡|singapore|(?<![a-z])sg(?![a-z])|starhub/i.test(lower)) {
    add("SG");
  }
  if (/美国|united states|\busa\b|\busip\b|(?<![a-z])us(?![a-z])|ultra mobile|mint mobile|redpocket|t-mobile|lyca mobile|boom mobile|quetal|北美/i.test(lower)) {
    add("US");
  }
  if (/日本|japan|\bjp\b|iij|rakuten|docomo/i.test(lower)) {
    add("JP");
  }
  if (/巴基斯坦|pakistan|\bpk\b|jazz/i.test(lower)) {
    add("PK");
  }
  if (/香港|hong kong|\bhk\b|3hk|csl|大众电讯|吱鹿/i.test(lower)) {
    add("HK");
  }
  if (/澳大利亚|澳洲|australia|\bau\b/i.test(lower)) {
    add("AU");
  }
  if (/爱沙尼亚|estonia|\bee\b|top connect/i.test(lower)) {
    add("EE");
  }
  if (/越南|vietnam|\bvn\b|vietnamobile/i.test(lower)) {
    add("VN");
  }
  if (/菲律宾|philippines|\bph\b/i.test(lower)) {
    add("PH");
  }
  if (/泰国|thailand|\bth\b/i.test(lower)) {
    add("TH");
  }
  if (/欧洲|europe|\beu\b/i.test(lower)) {
    add("EU");
  }

  if (codes.length === 0 && typeof meta.supplier_country === "string") {
    add(meta.supplier_country);
  }
  if (codes.length === 0 && (/全球|多国|global|north-america/i.test(lower))) {
    add("GL");
  }
  return codes;
}

export function classifyEsimCatalogProduct(product) {
  const meta = asMetaRecord(product?.metadata);
  const name = String(product?.name ?? "");
  const slug = String(product?.slug ?? "");
  const lower = `${slug} ${name}`.toLowerCase();
  const isAutoDelivery = isAutoDeliveryEsimProduct(product);

  const rawCodes = Array.isArray(meta.esim_country_codes)
    ? meta.esim_country_codes.map(normalizeCountryCode).filter(Boolean)
    : [];
  const countryCodes = rawCodes.length > 0 ? Array.from(new Set(rawCodes)) : inferCountryCodesFromText(product);

  // Scene classification
  let scene = "long_term_number";
  if (typeof meta.esim_zone === "string" && VALID_ESIM_ZONES.has(meta.esim_zone.trim().toLowerCase())) {
    scene = meta.esim_zone.trim().toLowerCase();
  } else if (isAutoDelivery) {
    const coversChinaMainland =
      countryCodes.includes("CN") ||
      /中国大陆|大陆漫游|\bchina\b|nonhkip|cn-3|cn_10|cn_20/i.test(lower);
    scene = coversChinaMainland ? "cn_roaming" : "travel_auto";
  } else {
    scene = "long_term_number";
  }

  // Exit IP & Claude readiness messaging (conservative, never fake-promise HK exit as Claude-ready)
  const ipExport = typeof meta.esim_ip_export === "string" ? meta.esim_ip_export.trim().toUpperCase() : "";
  const explicitClaude = typeof meta.esim_supports_claude === "boolean" ? meta.esim_supports_claude : null;
  const exitRisk = typeof meta.esim_ip_exit_risk === "string" ? meta.esim_ip_exit_risk.trim().toLowerCase() : "";

  let ipExportLabelZh = "";
  let ipExportLabelEn = "";
  let supportsClaude = explicitClaude;

  if (ipExport) {
    const parts = ipExport.split(/[/,\s]+/).filter(Boolean);
    const hasHkOnly = parts.length > 0 && parts.every((p) => p === "HK" || p === "MO" || p === "CN");
    const nonHk = parts.some((p) => p !== "HK" && p !== "MO" && p !== "CN");
    if (supportsClaude === null) {
      supportsClaude = nonHk && !hasHkOnly;
    }
    if (supportsClaude) {
      ipExportLabelZh = `${ipExport} 出口 · 可开 Claude`;
      ipExportLabelEn = `${ipExport} Exit · Claude Ready`;
    } else if (hasHkOnly || exitRisk === "high") {
      ipExportLabelZh = `${ipExport} 出口 · 不建议直连 Claude`;
      ipExportLabelEn = `${ipExport} Exit · Not for Claude`;
    } else {
      ipExportLabelZh = `${ipExport} 出口`;
      ipExportLabelEn = `${ipExport} Exit`;
    }
  } else if (scene === "cn_roaming") {
    if (exitRisk === "high") {
      supportsClaude = false;
      ipExportLabelZh = "疑似港系出口 · 不建议直连 Claude";
      ipExportLabelEn = "HK Exit Likely · Not for Claude";
    } else if (exitRisk === "low" || /nonhkip|sg\b|新加坡出口/i.test(lower)) {
      supportsClaude = true;
      ipExportLabelZh = "SG/非港出口 · 可开 Claude";
      ipExportLabelEn = "Non-HK/SG Exit · Claude Ready";
    } else {
      supportsClaude = null;
      ipExportLabelZh = "漫游出口待实测";
      ipExportLabelEn = "Exit IP Verify Recommended";
    }
  } else if (scene === "travel_auto") {
    if (countryCodes.includes("US")) {
      ipExportLabelZh = "美国当地出口";
      ipExportLabelEn = "US Local Exit";
    } else if (countryCodes.includes("JP")) {
      ipExportLabelZh = "日本当地出口";
      ipExportLabelEn = "JP Local Exit";
    } else if (countryCodes.includes("SG")) {
      ipExportLabelZh = "新加坡出口 · 可开 Claude";
      ipExportLabelEn = "SG Exit · Claude Ready";
      if (supportsClaude === null) supportsClaude = true;
    } else if (countryCodes.includes("GB")) {
      ipExportLabelZh = "欧洲/英国出口";
      ipExportLabelEn = "UK/EU Exit";
    } else if (countryCodes.includes("PK")) {
      ipExportLabelZh = "英国/海外出口";
      ipExportLabelEn = "UK/Overseas Exit";
    } else {
      ipExportLabelZh = "当地漫游出口";
      ipExportLabelEn = "Local Roaming Exit";
    }
  } else {
    // long_term_number (SIM卡之家 manual eSIMs)
    if (countryCodes.includes("HK") && !countryCodes.includes("US") && !countryCodes.includes("GB")) {
      supportsClaude = false;
      ipExportLabelZh = "香港号/港系出口 · 不建议直连 Claude";
      ipExportLabelEn = "HK Number/Exit · Not for Claude";
    } else if (/无号码|住宅ip|纯流量/i.test(lower) && countryCodes.includes("US")) {
      supportsClaude = true;
      ipExportLabelZh = "美国原生住宅 IP · 可开 Claude";
      ipExportLabelEn = "US Residential IP · Claude Ready";
    } else if (/带.*号|语音|短信|保号|月租|红包卡|紫卡|橙卡|预付卡/i.test(lower)) {
      ipExportLabelZh = "原生号段 · 保号/收短信";
      ipExportLabelEn = "Native Number · SMS & Keep-Alive";
    } else {
      ipExportLabelZh = "长效流量卡 · 人工发码";
      ipExportLabelEn = "Long-Term Data · Manual QR";
    }
  }

  return {
    scene,
    isAutoDelivery,
    countryCodes,
    ipExport: ipExport || null,
    supportsClaude,
    ipExportLabelZh,
    ipExportLabelEn,
    writeCardHintZh: "国行无 eSIM 手机需写卡贴",
    writeCardHintEn: "Adapter needed if phone lacks eSIM",
    dataLabel: typeof meta.esim_data_label === "string" ? meta.esim_data_label : null,
    durationDays: typeof meta.esim_duration_days === "number" ? meta.esim_duration_days : null,
  };
}

export function matchesEsimCountryFilter(countryCodes, filterCode) {
  const normalized = String(filterCode ?? "ALL").trim().toUpperCase();
  if (!normalized || normalized === "ALL") return true;
  const list = Array.isArray(countryCodes) ? countryCodes.map(normalizeCountryCode).filter(Boolean) : [];
  if (normalized === "OTHER") {
    return list.length === 0 || list.some((code) => !HOT_COUNTRY_CODE_SET.has(code));
  }
  return list.includes(normalized);
}

export function normalizeEsimSceneFilter(raw) {
  const val = String(raw ?? "all").trim().toLowerCase();
  if (val === "cn_roaming" || val === "travel_auto" || val === "long_term_number") return val;
  return "all";
}

export function normalizeEsimCountryFilter(raw) {
  const val = String(raw ?? "ALL").trim().toUpperCase();
  if (val === "UK") return "GB";
  if (val === "USA") return "US";
  if (val === "ALL" || val === "OTHER" || HOT_COUNTRY_CODE_SET.has(val)) return val;
  return "ALL";
}

const SCENE_SORT_RANK = {
  cn_roaming: 0,
  travel_auto: 1,
  long_term_number: 2,
};

export function getEsimSceneSortRank(scene) {
  return Object.prototype.hasOwnProperty.call(SCENE_SORT_RANK, scene) ? SCENE_SORT_RANK[scene] : 9;
}
