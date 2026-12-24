// Server-only live Bitrefill client: MCP balance/pricing/purchase + REST invoice/order delivery.
import { BITREFILL_API_BASE_URL, buildBitrefillAuthorization } from "./client-core.mjs";

const MCP_ENDPOINT = "https://api.bitrefill.com/mcp";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractMcpText(rawBody) {
  const trimmed = String(rawBody ?? "").trim();
  let jsonStr = trimmed;
  if (!trimmed.startsWith("{")) {
    const dataLine = trimmed.split(/\r?\n/).find((line) => line.startsWith("data: "));
    if (!dataLine) throw new Error("BITREFILL_MCP_RESPONSE_INVALID");
    jsonStr = dataLine.slice(6).trim();
  }
  const parsed = JSON.parse(jsonStr);
  if (parsed?.error) {
    throw new Error(`BITREFILL_MCP_RPC_ERROR:${String(parsed.error.code ?? "UNKNOWN")}`);
  }
  const result = parsed?.result;
  const text = result?.content?.[0]?.text;
  if (typeof text !== "string") throw new Error("BITREFILL_MCP_TEXT_MISSING");
  return { text, isError: Boolean(result?.isError) };
}

export function parseBitrefillMcpUsdBalance(text) {
  const lines = String(text ?? "").split(/\r?\n/);
  let inBalances = false;
  let current = null;
  const wallets = [];
  for (const line of lines) {
    if (!inBalances) {
      if (/^balances\[\d+\]:\s*$/.test(line)) inBalances = true;
      continue;
    }
    if (/^\S/.test(line)) break;
    const methodMatch = /^  - payment_method: (balance|cashback)\s*$/.exec(line);
    if (methodMatch) {
      current = { paymentMethod: methodMatch[1] };
      wallets.push(current);
      continue;
    }
    const fieldMatch = /^    (balance_currency|amount|amount_base|decimals): (.+?)\s*$/.exec(line);
    if (current && fieldMatch) {
      let val = fieldMatch[2];
      if (val.startsWith('"')) {
        try { val = JSON.parse(val); } catch {}
      }
      current[fieldMatch[1]] = val;
    }
  }
  const usdWallet = wallets.find(
    (w) => w.paymentMethod === "balance" && w.balance_currency === "USD"
  );
  if (!usdWallet) {
    return { availableUsd: 0, amountText: "0.00", amountBase: 0, decimals: 2 };
  }
  const availableUsd = Number(usdWallet.amount);
  const amountBase = Number(usdWallet.amount_base ?? Math.round(availableUsd * 100));
  if (!Number.isFinite(availableUsd) || availableUsd < 0) {
    throw new Error("BITREFILL_USD_BALANCE_INVALID");
  }
  return {
    availableUsd,
    amountText: String(usdWallet.amount),
    amountBase,
    decimals: Number(usdWallet.decimals ?? 2),
  };
}

const TOON_PACKAGE_LINE_RE =
  /^(?:"((?:[^"\\]|\\.)+)"|([^",][^,]*?)),(?:"([A-Za-z]{1,10}|)"|([A-Za-z]{1,10}|null|)),(?:"((?:0|[1-9]\d*)(?:\.\d+)?)"|((?:0|[1-9]\d*)(?:\.\d+)?)),(?:"([A-Z]{2,6})"|([A-Z]{2,6}))$/;

export function parseBitrefillToonPackageLine(line) {
  const trimmed = String(line ?? "").trim();
  if (!trimmed) return null;
  const m = TOON_PACKAGE_LINE_RE.exec(trimmed);
  if (!m) return null;
  const rawValue = (m[1] !== undefined ? m[1].replace(/\\"/g, '"') : m[2] ?? "").trim();
  const rawCurrency = (m[3] ?? m[4] ?? "").trim();
  const currency = rawCurrency.toLowerCase() === "null" ? "" : rawCurrency;
  const usd = Number(m[5] ?? m[6]);
  const payCurrency = m[7] ?? m[8];
  if (!rawValue || rawValue.length > 120 || /[\u0000-\u001f<>]/u.test(rawValue)) return null;
  if (!Number.isFinite(usd) || usd <= 0) return null;
  return {
    value: rawValue,
    currency,
    usd,
    payCurrency,
  };
}

const RECIPIENT_FIELD_SECTION_RE =
  /^(required_fields|mandatory_fields|refill_fields|recipient_fields|input_fields)\[(\d+)\](?:\{([^}]*)\})?\s*:/;
const RECIPIENT_FIELD_KEYWORD_RE =
  /(?:^|[^a-z0-9])(?:phone|phone_number|account|account_id|email|email_address|subscriber_id|iccid|msisdn|sim)(?:$|[^a-z0-9])/i;

function splitToonCsvRow(line) {
  const cols = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"' && line[i - 1] !== "\\") {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === "," && !inQuotes) {
      cols.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cols.push(current.trim());
  return cols;
}

/**
 * Inspects TOON field sections line-by-line (per entry) to determine whether ANY recipient input field
 * is required. Strictly Fail-Closed: an optional entry (`required: false`) NEVER overrides a sibling
 * required entry (`required: true` or unlabeled recipient field).
 */
function detectRequiredRecipientFieldsInToon(raw) {
  const lines = String(raw ?? "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const headerMatch = RECIPIENT_FIELD_SECTION_RE.exec(lines[i]);
    if (!headerMatch) continue;

    const sectionName = headerMatch[1];
    const declaredCount = Number(headerMatch[2]);
    const tableCols = headerMatch[3]
      ? headerMatch[3].split(",").map((c) => c.trim().toLowerCase())
      : null;

    const sectionLines = [];
    let j = i + 1;
    while (j < lines.length && lines[j].startsWith("  ")) {
      if (lines[j].trim()) sectionLines.push(lines[j]);
      j += 1;
    }
    i = j - 1;

    if (declaredCount === 0 && sectionLines.length === 0) continue;
    // Declared non-empty section with missing/truncated body -> fail closed
    if (declaredCount > 0 && sectionLines.length === 0) return true;

    const isMandatorySection = sectionName === "required_fields" || sectionName === "mandatory_fields";

    if (tableCols) {
      const reqColIdx = tableCols.indexOf("required");
      const optColIdx = tableCols.indexOf("optional");
      for (const rowLine of sectionLines) {
        const cols = splitToonCsvRow(rowLine.trim());
        const reqVal = reqColIdx >= 0 ? String(cols[reqColIdx] ?? "").trim().toLowerCase() : "";
        const optVal = optColIdx >= 0 ? String(cols[optColIdx] ?? "").trim().toLowerCase() : "";
        if (!isMandatorySection && (reqVal === "false" || optVal === "true")) {
          continue;
        }
        return true;
      }
      continue;
    }

    // YAML-like indented list items (`  - ...`)
    const entries = [];
    let currentEntry = [];
    for (const rowLine of sectionLines) {
      if (/^  -\s+/.test(rowLine)) {
        if (currentEntry.length > 0) entries.push(currentEntry.join("\n"));
        currentEntry = [rowLine];
      } else {
        currentEntry.push(rowLine);
      }
    }
    if (currentEntry.length > 0) entries.push(currentEntry.join("\n"));

    for (const entryText of entries) {
      const explicitlyRequiredTrue = /(?:^|\n|\s)required\s*:\s*true(?:\s|$)/i.test(entryText);
      const explicitlyOptional =
        /(?:^|\n|\s)required\s*:\s*false(?:\s|$)/i.test(entryText)
        || /(?:^|\n|\s)optional\s*:\s*true(?:\s|$)/i.test(entryText);
      if (explicitlyRequiredTrue) return true;
      if (isMandatorySection) return true;
      if (!explicitlyOptional) {
        // Any non-optional entry (especially recipient keywords like phone/msisdn/iccid/email/account/sim) fails closed
        if (RECIPIENT_FIELD_KEYWORD_RE.test(entryText) || entryText.trim().length > 0) {
          return true;
        }
      }
    }
  }
  return false;
}

export function parseBitrefillMcpProductDetail(productId, text) {
  const raw = String(text ?? "");
  const nameMatch = raw.match(/^name: (.+)$/m);
  const stockMatch = raw.match(/^in_stock: (.+)$/m);
  if (!stockMatch || !/^(true|false)$/.test(stockMatch[1].trim())) {
    throw new Error("BITREFILL_STOCK_UNKNOWN");
  }
  const recipMatch = raw.match(/^recipient_type: (.+)$/m);
  const currencyMatch = raw.match(/^currency: (.+)$/m);
  const rangeMinMatch = raw.match(/^  min: (.+)$/m);
  const rangeMaxMatch = raw.match(/^  max: (.+)$/m);
  const rangeStepMatch = raw.match(/^  step: (.+)$/m);
  const hasRequiredRecipientFields = detectRequiredRecipientFieldsInToon(raw);

  const packages = [];
  let inPackages = false;
  for (const line of raw.split(/\r?\n/)) {
    if (/^packages\[\d+\]\{/.test(line)) {
      inPackages = true;
      continue;
    }
    if (inPackages) {
      if (!line.startsWith("  ")) {
        inPackages = false;
        continue;
      }
      const parsedPkg = parseBitrefillToonPackageLine(line);
      if (parsedPkg) {
        packages.push(parsedPkg);
      }
    }
  }

  return {
    id: productId,
    name: nameMatch ? nameMatch[1].trim() : productId,
    inStock: stockMatch ? stockMatch[1].trim() === "true" : false,
    recipientType: recipMatch ? recipMatch[1].trim().replace(/^"(.*)"$/, "$1").toLowerCase() : "",
    hasRequiredRecipientFields,
    currency: currencyMatch ? currencyMatch[1].trim() : "",
    range: rangeMinMatch && rangeMaxMatch
      ? {
          min: Number(rangeMinMatch[1].trim()),
          max: Number(rangeMaxMatch[1].trim()),
          step: rangeStepMatch ? Number(rangeStepMatch[1].trim()) : 1,
        }
      : null,
    packages,
  };
}

export function resolveBitrefillPackageUsdCost(detail, packageValue) {
  const target = String(packageValue ?? "").trim();
  if (!target) throw new Error("BITREFILL_PACKAGE_VALUE_REQUIRED");
  if (!detail.inStock) throw new Error("BITREFILL_PRODUCT_OUT_OF_STOCK");

  const exact = detail.packages.find((p) => String(p.value).trim() === target);
  if (exact && Number.isFinite(exact.usd) && exact.usd > 0) {
    return exact.usd;
  }

  // Range product (e.g. itunes-turkey 25 TRY within min=10..max=1500)
  const numTarget = Number(target);
  if (
    detail.range
    && Number.isFinite(numTarget)
    && numTarget >= detail.range.min
    && numTarget <= detail.range.max
  ) {
    const numericPkgs = detail.packages
      .map((p) => ({ num: Number(p.value), usd: p.usd }))
      .filter((p) => Number.isFinite(p.num) && p.num > 0 && Number.isFinite(p.usd) && p.usd > 0)
      .sort((a, b) => Math.abs(a.num - numTarget) - Math.abs(b.num - numTarget));

    if (numericPkgs.length > 0) {
      const ref = numericPkgs[0];
      const estimated = Math.ceil(((ref.usd / ref.num) * numTarget) * 100) / 100;
      if (Number.isFinite(estimated) && estimated > 0) return estimated;
    }
  }

  throw new Error("BITREFILL_PACKAGE_UNAVAILABLE");
}

const UPSTREAM_BRAND_OR_LINK_RE = /bitrefill(?:\.com)?|https?:\/\/(?:www\.)?bitrefill\.com\/\S*/i;
const EXTERNAL_URL_RE = /https?:\/\/\S+|\bwww\.[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?/i;
const ESIM_SMDP_HOST_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const ESIM_LPA_EXACT_RE =
  /^LPA:1\$([^$\s]+)\$([^$\s]+)(?:\$([^$\s]*))?(?:\$([^$\s]*))?$/i;
const ESIM_ICCID_RE = /^[A-Za-z0-9]{10,32}$/;

function isCleanEsimSmdpHost(value) {
  const host = String(value ?? "").trim();
  if (!host || host.length > 253) return false;
  if (UPSTREAM_BRAND_OR_LINK_RE.test(host) || EXTERNAL_URL_RE.test(host)) return false;
  return ESIM_SMDP_HOST_RE.test(host);
}

function isCleanEsimActivationCode(value) {
  const code = String(value ?? "").trim();
  if (!code || code.length > 160) return false;
  if (UPSTREAM_BRAND_OR_LINK_RE.test(code) || EXTERNAL_URL_RE.test(code)) return false;
  if (/[\u0000-\u001f\s$]/u.test(code)) return false;
  return true;
}

function normalizeIsoDateOnly(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(raw);
  if (isoMatch) return isoMatch[1];
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return null;
  return new Date(ts).toISOString().slice(0, 10);
}

/**
 * Extracts and white-label sanitizes a native GSMA eSIM redemption block from a Bitrefill child order.
 * NEVER falls back to bare Matching ID (`info.code`) when SM-DP+ / LPA is missing,
 * and strips internal/upstream fields (`reference`, `bundleCode`, `profileName`, `isStagingMock`, links, bitrefill).
 */
export function extractBitrefillEsimRedemption(order) {
  const info = order?.redemption_info && typeof order.redemption_info === "object"
    ? order.redemption_info
    : null;
  if (!info) {
    return { hasInfo: false, hasExternalLink: false, line: "", lpa: "" };
  }

  const extra = info.extra_fields && typeof info.extra_fields === "object" && !Array.isArray(info.extra_fields)
    ? info.extra_fields
    : {};

  const linkFields = [info.link, info.url, info.redemption_url, info.activation_url, info._href, extra._href, extra.link, extra.url]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);
  const rawBarcode = typeof info.barcode_value === "string" ? info.barcode_value.trim() : "";
  const rawCode = typeof info.code === "string" ? info.code.trim() : "";
  const rawRspUrl = typeof extra.rspUrl === "string" ? extra.rspUrl.trim() : "";

  const fieldHasExternalOrLeak = Boolean(
    linkFields.length > 0
    || (rawBarcode && (UPSTREAM_BRAND_OR_LINK_RE.test(rawBarcode) || EXTERNAL_URL_RE.test(rawBarcode)))
    || (rawCode && (UPSTREAM_BRAND_OR_LINK_RE.test(rawCode) || EXTERNAL_URL_RE.test(rawCode)))
    || (rawRspUrl && (UPSTREAM_BRAND_OR_LINK_RE.test(rawRspUrl) || EXTERNAL_URL_RE.test(rawRspUrl)))
  );

  // Fail-closed: any external claim URL or upstream brand token invalidates eSIM automatic delivery
  if (fieldHasExternalOrLeak) {
    return { hasInfo: true, hasExternalLink: true, line: "", lpa: "" };
  }

  let lpa = "";
  let smdpAddress = "";
  let activationCode = "";

  if (rawBarcode) {
    const m = ESIM_LPA_EXACT_RE.exec(rawBarcode);
    if (m) {
      const candidateSmdp = (m[1] ?? "").trim();
      const candidateCode = (m[2] ?? "").trim();
      const oid = (m[3] ?? "").trim();
      const conf = (m[4] ?? "").trim();
      if (
        isCleanEsimSmdpHost(candidateSmdp)
        && isCleanEsimActivationCode(candidateCode)
        && (!oid || isCleanEsimActivationCode(oid))
        && (!conf || isCleanEsimActivationCode(conf))
      ) {
        smdpAddress = candidateSmdp;
        activationCode = candidateCode;
        const parts = ["LPA:1", smdpAddress, activationCode];
        if (oid || conf) parts.push(oid);
        if (conf) parts.push(conf);
        lpa = parts.join("$");
      }
    }
  }

  if (!lpa && isCleanEsimSmdpHost(rawRspUrl) && isCleanEsimActivationCode(rawCode)) {
    smdpAddress = rawRspUrl;
    activationCode = rawCode;
    lpa = `LPA:1$${smdpAddress}$${activationCode}`;
  }

  // Strict Fail-Closed: NEVER emit bare Matching ID without valid LPA:1$<SM-DP+>$<ActivationCode>
  if (!lpa || !smdpAddress || !activationCode) {
    return { hasInfo: true, hasExternalLink: false, line: "", lpa: "" };
  }

  const rawIccid = typeof extra.iccid === "string" ? extra.iccid.replace(/[\s-]+/g, "").trim() : "";
  const iccid = ESIM_ICCID_RE.test(rawIccid) && !UPSTREAM_BRAND_OR_LINK_RE.test(rawIccid) ? rawIccid : null;
  const expirationDate = normalizeIsoDateOnly(info.expiration_date);

  const lines = [
    lpa,
    `SM-DP+ 地址: ${smdpAddress}`,
    `激活码: ${activationCode}`,
  ];
  if (iccid) {
    lines.push(`ICCID: ${iccid}`);
  }
  if (expirationDate) {
    lines.push(`有效期至: ${expirationDate}`);
  }

  return {
    hasInfo: true,
    hasExternalLink: false,
    line: lines.join("\n"),
    lpa,
    smdpAddress,
    activationCode,
    iccid,
    expirationDate,
    dataMb: Number.isFinite(Number(extra.dataMb)) && Number(extra.dataMb) > 0 ? Number(extra.dataMb) : null,
    durationDays: Number.isFinite(Number(extra.duration)) && Number(extra.duration) > 0 ? Number(extra.duration) : null,
  };
}

function inspectBitrefillOrderRedemption(order, options = {}) {
  if (options?.deliveryKind === "esim_new") {
    return extractBitrefillEsimRedemption(order);
  }

  const info = order?.redemption_info && typeof order.redemption_info === "object"
    ? order.redemption_info
    : null;
  if (!info) {
    return { hasInfo: false, hasExternalLink: false, line: "" };
  }

  const linkFields = [info.link, info.url, info.redemption_url, info.activation_url]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);
  const rawCode = typeof info.code === "string" ? info.code.trim() : "";
  const rawPin = typeof info.pin === "string" ? info.pin.trim() : "";

  const codeHasExternalOrLeak = Boolean(
    rawCode && (UPSTREAM_BRAND_OR_LINK_RE.test(rawCode) || EXTERNAL_URL_RE.test(rawCode))
  );
  const pinHasExternalOrLeak = Boolean(
    rawPin && (UPSTREAM_BRAND_OR_LINK_RE.test(rawPin) || EXTERNAL_URL_RE.test(rawPin))
  );
  const hasExternalLink = Boolean(linkFields.length > 0 || codeHasExternalOrLeak || pinHasExternalOrLeak);

  // 严格去上游化：仅提取纯兑换码 (code) 与安全码 (pin)，彻底丢弃上游链接、内嵌外链 URL 与 Bitrefill 品牌字样
  const safeCode = rawCode && !codeHasExternalOrLeak ? rawCode : "";
  const safePin = rawPin && !pinHasExternalOrLeak ? rawPin : "";

  // 孤立 PIN 阻断：若该子单无有效纯 safeCode 且存在任何外链/URL，严禁只输出孤立 PIN（组合卡缺链接即为废卡）
  if (!safeCode && hasExternalLink) {
    return { hasInfo: true, hasExternalLink: true, line: "" };
  }

  let line = "";
  if (safeCode && safePin) {
    line = `${safeCode} | PIN: ${safePin}`;
  } else if (safeCode) {
    line = safeCode;
  } else if (safePin) {
    line = `PIN: ${safePin}`;
  }
  return { hasInfo: true, hasExternalLink, line };
}

export function hasBitrefillExternalLinkRedemption(orders, options = {}) {
  if (!Array.isArray(orders)) return false;
  return orders.some((order) => inspectBitrefillOrderRedemption(order, options).hasExternalLink);
}

export function formatBitrefillRedemptionContent(orders, options = {}) {
  if (!Array.isArray(orders)) return "";
  const isEsim = options?.deliveryKind === "esim_new";
  const cardLines = [];
  for (let i = 0; i < orders.length; i++) {
    const inspected = inspectBitrefillOrderRedemption(orders[i], options);
    if (inspected.line) {
      cardLines.push(inspected.line);
    }
  }
  return cardLines.join(isEsim ? "\n\n" : "\n").trim();
}

export function createBitrefillLiveClient({ apiKey, fetchImpl = fetch, timeoutMs = 25000 } = {}) {
  if (typeof apiKey !== "string" || !apiKey.trim()) {
    throw new Error("BITREFILL_API_KEY_MISSING");
  }
  const authorization = buildBitrefillAuthorization({ authMode: "personal", apiKey: apiKey.trim() });

  async function callMcpTool(name, args) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(MCP_ENDPOINT, {
        method: "POST",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
        headers: {
          Authorization: authorization,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      });
      const bodyText = await response.text();
      if (!response.ok) {
        const err = new Error(`BITREFILL_MCP_HTTP_${response.status}`);
        err.status = response.status;
        throw err;
      }
      return extractMcpText(bodyText);
    } finally {
      clearTimeout(timer);
    }
  }

  async function callRestGet(path) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${BITREFILL_API_BASE_URL}${path}`, {
        method: "GET",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
        headers: {
          Authorization: authorization,
          Accept: "application/json",
        },
      });
      const json = await response.json().catch(() => null);
      if (!response.ok) {
        const err = new Error(`BITREFILL_REST_HTTP_${response.status}`);
        err.status = response.status;
        throw err;
      }
      return json?.data ?? json;
    } finally {
      clearTimeout(timer);
    }
  }

  return Object.freeze({
    async readUsdBalance() {
      const { text, isError } = await callMcpTool("get-balances", {});
      if (isError) throw new Error("BITREFILL_BALANCE_TOOL_ERROR");
      return parseBitrefillMcpUsdBalance(text);
    },

    async getProductDetail(productId) {
      const { text, isError } = await callMcpTool("get-product-details", { product_id: productId });
      if (isError) throw new Error("BITREFILL_PRODUCT_DETAIL_TOOL_ERROR");
      return parseBitrefillMcpProductDetail(productId, text);
    },

    async purchaseWithUsdBalance({ productId, packageValue, quantity = 1 }) {
      const qty = Number(quantity);
      if (!Number.isSafeInteger(qty) || qty < 1 || qty > 15) {
        const err = new Error("BITREFILL_QUANTITY_OUT_OF_RANGE");
        err.submitted = false;
        throw err;
      }
      const cartItems = Array.from({ length: qty }, () => ({
        product_id: String(productId).trim(),
        package_value: String(packageValue).trim(),
      }));
      const { text, isError } = await callMcpTool("buy-products", {
        cart_items: cartItems,
        payment_method: "balance",
        balance_currency: "USD",
        return_payment_link: false,
      });

      let parsed = null;
      try { parsed = JSON.parse(text); } catch {}
      const invoiceId =
        parsed?.response?.invoice_id
        ?? parsed?.invoice_id
        ?? parsed?.details?.invoice_id
        ?? (text.match(/invoice_id["'\s:=]+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)?.[1] ?? null);

      const errorCode = parsed?.code ?? parsed?.response?.code ?? parsed?.error ?? null;
      if (isError && !invoiceId) {
        const codeStr = String(errorCode || "BUY_PRODUCTS_FAILED").toUpperCase().replace(/[^A-Z0-9_]/g, "_").slice(0, 60);
        const err = new Error(`BITREFILL_${codeStr}`);
        err.submitted = false;
        throw err;
      }
      if (!invoiceId || !UUID_RE.test(String(invoiceId))) {
        const err = new Error("BITREFILL_INVOICE_ID_MISSING");
        err.submitted = true;
        throw err;
      }
      return {
        invoiceId: String(invoiceId),
        uncertain: String(errorCode || "").toUpperCase() === "PAYMENT_UNCERTAIN",
      };
    },

    async readInvoice(invoiceId) {
      return callRestGet(`/invoices/${encodeURIComponent(invoiceId)}`);
    },

    async readOrder(orderId) {
      return callRestGet(`/orders/${encodeURIComponent(orderId)}`);
    },

    async fetchDeliverables(invoiceId, options = {}) {
      const deliveryKind = options?.deliveryKind === "esim_new" ? "esim_new" : null;
      const inspectOptions = deliveryKind ? { deliveryKind } : {};
      const invoice = await callRestGet(`/invoices/${encodeURIComponent(invoiceId)}`);
      const status = String(invoice?.status ?? "").toLowerCase();
      const rawOrders = Array.isArray(invoice?.orders) ? invoice.orders : [];
      const allDelivered =
        status === "all_delivered"
        || (rawOrders.length > 0 && rawOrders.every((o) => String(o?.status ?? "").toLowerCase() === "delivered"));

      if (!allDelivered) {
        const failed = ["blocked", "denied", "payment_error", "expired", "refunded"].includes(status);
        return {
          delivered: false,
          failed,
          status,
          invoiceId,
          actualUsdCost: Number(invoice?.payment?.price_usd ?? invoice?.payment?.price ?? 0) || null,
        };
      }

      // Ensure every order has complete redemption_info (fetch /v2/orders/:id if inline omitted or incomplete)
      const enrichedOrders = [];
      for (const ord of rawOrders) {
        const inlineInspected = inspectBitrefillOrderRedemption(ord, inspectOptions);
        const needFullEsimFields = deliveryKind === "esim_new" && (!inlineInspected.line || !inlineInspected.iccid);
        if (inlineInspected.line && !needFullEsimFields) {
          enrichedOrders.push(ord);
        } else if (ord?.id) {
          if (inlineInspected.line) {
            // Valid inline LPA already exists; best-effort enrich optional ICCID/expiry only.
            try {
              const full = await callRestGet(`/orders/${encodeURIComponent(ord.id)}`);
              enrichedOrders.push(full || ord);
            } catch {
              enrichedOrders.push(ord);
            }
          } else {
            // Inline redemption is missing/incomplete: transient HTTP 502/timeout MUST rethrow so outer poll/reconcile retries.
            const full = await callRestGet(`/orders/${encodeURIComponent(ord.id)}`);
            enrichedOrders.push(full || ord);
          }
        } else {
          enrichedOrders.push(ord);
        }
      }

      if (enrichedOrders.length === 0) {
        // Invoice marked all_delivered without child order records yet: keep polling/retrying instead of locking permanent manual review.
        return {
          delivered: false,
          failed: false,
          status: "pending_delivery_detail",
          hasExternalLink: false,
          invoiceId,
          actualUsdCost: Number(invoice?.payment?.price_usd ?? invoice?.payment?.price ?? 0) || null,
        };
      }

      const inspectedOrders = enrichedOrders.map((ord) => inspectBitrefillOrderRedemption(ord, inspectOptions));
      const cardLines = inspectedOrders.map((item) => item.line).filter(Boolean);
      const missingAnyOrderLine = cardLines.length < enrichedOrders.length;

      if (missingAnyOrderLine) {
        const anyMissingHasExternalLink =
          inspectedOrders.some((item) => !item.line && item.hasExternalLink)
          || hasBitrefillExternalLinkRedemption(enrichedOrders, inspectOptions);
        if (anyMissingHasExternalLink) {
          // Upstream marked all_delivered, but one or more child orders only returned an external claim link
          // (or external link + isolated PIN / embedded URL with no usable pure code/pin or LPA).
          // NEVER expose any upstream URL or partially deliver fewer cards than purchased;
          // emit a sanitized flag so fulfillment aborts polling immediately and escalates to manual review.
          return {
            delivered: false,
            failed: false,
            status: "link_only_redemption",
            hasExternalLink: true,
            invoiceId,
            orderIds: enrichedOrders.map((o) => String(o?.id ?? "")).filter(Boolean),
            actualUsdCost: Number(invoice?.payment?.price_usd ?? invoice?.payment?.price ?? 0) || null,
          };
        }
        if (deliveryKind === "esim_new") {
          return {
            delivered: false,
            failed: false,
            status: "esim_lpa_missing",
            hasExternalLink: false,
            invoiceId,
            orderIds: enrichedOrders.map((o) => String(o?.id ?? "")).filter(Boolean),
            actualUsdCost: Number(invoice?.payment?.price_usd ?? invoice?.payment?.price ?? 0) || null,
          };
        }
        return {
          delivered: false,
          failed: false,
          status: "empty_redemption",
          hasExternalLink: false,
          invoiceId,
          actualUsdCost: Number(invoice?.payment?.price_usd ?? invoice?.payment?.price ?? 0) || null,
        };
      }

      const content = cardLines.join(deliveryKind === "esim_new" ? "\n\n" : "\n").trim();

      return {
        delivered: true,
        failed: false,
        status: "all_delivered",
        invoiceId,
        orderIds: enrichedOrders.map((o) => String(o?.id ?? "")).filter(Boolean),
        content,
        actualUsdCost: Number(invoice?.payment?.price_usd ?? invoice?.payment?.price ?? 0) || null,
      };
    },
  });
}
