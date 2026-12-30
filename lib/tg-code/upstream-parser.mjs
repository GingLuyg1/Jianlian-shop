// Pure allowlist validation, extraction, and white-label response parsing
// for Telegram API code retrieval links (zero Node/Next runtime dependency).

export const ALLOWED_TG_CODE_HOSTS = new Set([
  "tgapi.tg10086.com",
  "quka.tgsms.vip",
  "sms.linlinflow.ccwu.cc",
]);

const HTTP_URL_SCAN_RE = /https?:\/\/[^\s"'<>|]+/gi;
const PHONE_CANDIDATE_RE = /\+\d{7,15}/;
const UPSTREAM_DOMAIN_WORD_RE =
  /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:tg10086\.com|tgsms\.vip|linlinflow\.ccwu\.cc|didipifa\.net|bitrefill\.com|5sim\.net|xingxuan\.si|xiamuid\.com|kuajing\.one|5mail\.io|mailsapi\.com|simcardhome\.com|hanfolk\.xyz)(?:\/\S*)?/gi;

export function isAllowlistedTgCodeUrl(rawUrl) {
  const value = String(rawUrl ?? "").trim();
  if (!value) return false;
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== "443") return false;
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (!host || !ALLOWED_TG_CODE_HOSTS.has(host)) return false;
  return true;
}

export function normalizeAllowlistedHost(rawUrl) {
  if (!isAllowlistedTgCodeUrl(rawUrl)) return null;
  const parsed = new URL(String(rawUrl).trim());
  return parsed.hostname.toLowerCase().replace(/\.+$/, "");
}

export function extractAllowlistedTgCodeUrls(rawContent) {
  if (typeof rawContent !== "string" || !rawContent.trim()) return [];
  const lines = rawContent.split(/\r?\n/);
  const found = [];

  for (const line of lines) {
    const matches = line.match(HTTP_URL_SCAN_RE) || [];
    for (const rawMatch of matches) {
      // Trim trailing punctuation that might sit outside the URL in prose
      const candidate = rawMatch.replace(/[),;。，；！!]+$/, "");
      if (!isAllowlistedTgCodeUrl(candidate)) continue;
      const phoneMatch = line.match(PHONE_CANDIDATE_RE);
      found.push({
        url: candidate,
        host: new URL(candidate).hostname.toLowerCase().replace(/\.+$/, ""),
        phoneHint: phoneMatch ? phoneMatch[0] : null,
      });
    }
  }

  return found;
}

function decodeHtmlEntities(input) {
  return String(input ?? "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    });
}

function sanitizeWhiteLabelLine(text) {
  return String(text ?? "")
    .replace(UPSTREAM_DOMAIN_WORD_RE, "")
    .replace(/G-[A-Z0-9]{6,}/gi, "")
    .replace(/[✅🔥👉]+/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function isAdOrNoiseLine(line) {
  if (!line) return true;
  if (/^(?:Telegram\s+Login\s+API|安全、快速的\s*Telegram\s*登录验证服务|使用教程|关闭教程|点击复制|复制成功|解析广告失败|登录不上.*教程)$/i.test(line)) {
    return true;
  }
  if (/登录不上\?点此查看|ads-container|tutorial-dialog|window\.dataLayer/i.test(line)) {
    return true;
  }
  return false;
}

function extractLabeledField(text, patterns) {
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) {
      const val = m[1].trim();
      if (val) return val;
    }
  }
  return null;
}

function pickJsonString(obj, keys) {
  if (!obj || typeof obj !== "object") return null;
  for (const k of keys) {
    const val = obj[k];
    if (typeof val === "string" && val.trim()) return val.trim();
    if (typeof val === "number" && Number.isFinite(val)) return String(val);
  }
  return null;
}

export function parseTgUpstreamResponse({
  status = 200,
  contentType = "",
  body = "",
  fallbackPhone = null,
}) {
  const safeFallbackPhone =
    typeof fallbackPhone === "string" && fallbackPhone.trim() ? fallbackPhone.trim() : null;
  const rawBody = String(body ?? "").slice(0, 256 * 1024);
  const ctLower = String(contentType ?? "").toLowerCase();

  // 1. JSON mode
  if (ctLower.includes("application/json") || (/^\s*\{[\s\S]*\}\s*$/.test(rawBody) && rawBody.length < 64 * 1024)) {
    try {
      const parsed = JSON.parse(rawBody);
      const dataObj =
        parsed && typeof parsed === "object" && parsed.data && typeof parsed.data === "object"
          ? parsed.data
          : parsed;

      const phone =
        pickJsonString(dataObj, ["phone", "mobile", "number", "tel"]) ??
        pickJsonString(parsed, ["phone", "mobile", "number", "tel"]) ??
        safeFallbackPhone;
      const rawCode =
        pickJsonString(dataObj, ["code", "sms_code", "verify_code", "login_code", "otp"]) ??
        pickJsonString(parsed, ["code", "sms_code", "verify_code", "login_code", "otp"]);
      const code = rawCode && /^\d{4,8}$/.test(rawCode) ? rawCode : null;
      const rawTwoFa =
        pickJsonString(dataObj, ["two_fa", "twoFa", "2fa", "password", "pass", "pwd", "secret_password"]) ??
        pickJsonString(parsed, ["two_fa", "twoFa", "2fa", "password", "pass", "pwd", "secret_password"]);
      const cleanedTwoFa = rawTwoFa ? sanitizeWhiteLabelLine(rawTwoFa) : null;
      const twoFaPassword =
        cleanedTwoFa && !/^(?:无|暂无|未设置|none|null|-|—)$/i.test(cleanedTwoFa)
          ? cleanedTwoFa
          : null;
      const rawMsg =
        pickJsonString(parsed, ["message", "msg", "detail", "error"]) ??
        pickJsonString(dataObj, ["message", "msg", "detail"]);
      const message = rawMsg ? sanitizeWhiteLabelLine(rawMsg) : null;

      if (code) {
        return {
          state: "ready",
          phone,
          code,
          twoFaPassword,
          message: message || "已成功获取最新验证码",
          cleanLines: [],
        };
      }
      if (status >= 400 || (parsed?.ok === false && status >= 200)) {
        return {
          state: "error",
          phone,
          code: null,
          twoFaPassword,
          message: message || "暂未查询到有效账号信息，请核对订单状态或稍后重试。",
          cleanLines: [],
        };
      }
      return {
        state: "waiting",
        phone,
        code: null,
        twoFaPassword,
        message: message || "暂未收到新验证码，请先在 Telegram 发起登录后点击刷新。",
        cleanLines: [],
      };
    } catch {
      // Fall through to HTML/text parsing if JSON parse fails
    }
  }

  // 2. HTML mode: extract <input value="..."> candidates BEFORE stripping tags
  const inputValues = [];
  for (const m of rawBody.matchAll(/<input\b[^>]*>/gi)) {
    const tag = m[0];
    const idName = (tag.match(/\b(?:id|name)\s*=\s*["']([^"']+)["']/i)?.[1] ?? "").toLowerCase();
    const val = tag.match(/\bvalue\s*=\s*["']([^"']+)["']/i)?.[1] ?? "";
    if (val.trim()) {
      inputValues.push({ idName, val: decodeHtmlEntities(val.trim()) });
    }
  }

  // Strip scripts, styles, meta, dialogs, iframes, svgs, noscript, head
  const strippedHtml = rawBody
    .replace(/<head[\s\S]*?<\/head>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<dialog[\s\S]*?<\/dialog>/gi, " ")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<meta\b[^>]*>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|tr|h[1-6]|section|article|label|span)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  const decodedText = decodeHtmlEntities(strippedHtml);
  const rawLines = decodedText.split(/\r?\n/);
  const cleanLines = [];
  for (const l of rawLines) {
    const cleaned = sanitizeWhiteLabelLine(l);
    if (!cleaned || isAdOrNoiseLine(cleaned)) continue;
    cleanLines.push(cleaned);
  }
  const joined = cleanLines.join("\n");

  let phone =
    extractLabeledField(joined, [
      /(?:手机号|号码|电话|账号|Phone|Number)\s*[:：]\s*(\+?\d{7,15})/i,
    ]) ??
    inputValues.find((x) => /phone|mobile|tel|number/.test(x.idName) && /\+?\d{7,15}/.test(x.val))?.val ??
    joined.match(PHONE_CANDIDATE_RE)?.[0] ??
    safeFallbackPhone;

  let code =
    inputValues.find((x) => /code|otp|verify/.test(x.idName) && /^\d{4,8}$/.test(x.val))?.val ??
    extractLabeledField(joined, [
      /(?:验证码|登录码|登陆码|动态码|Login\s*Code|Verification\s*Code|OTP|Code)\s*[:：]\s*(\d{4,8})/i,
    ]);

  if (!code && status === 200) {
    const standaloneDigits = cleanLines.find((l) => /^\d{5,6}$/.test(l));
    if (standaloneDigits) code = standaloneDigits;
  }

  let twoFaPassword =
    inputValues.find((x) => /2fa|two|pass|pwd/.test(x.idName))?.val ??
    extractLabeledField(joined, [
      /(?:二级密码|两步验证(?:密码)?|二步验证|2FA(?:\s*密码|\s*Password)?|Password)\s*[:：]\s*([^\s\r\n]{1,64})/i,
    ]);

  if (twoFaPassword) {
    const cleanedTwoFa = sanitizeWhiteLabelLine(twoFaPassword);
    twoFaPassword =
      cleanedTwoFa && !/^(?:无|暂无|未设置|none|null|-|—)$/i.test(cleanedTwoFa)
        ? cleanedTwoFa
        : null;
  }

  const errorLine =
    extractLabeledField(joined, [/(?:错误信息|错误|Error)\s*[:：]\s*([^\r\n]{2,120})/i]) ??
    cleanLines.find((l) => /不存在|失效|过期|禁用|封禁|出错|异常|失败|请稍后/i.test(l)) ??
    null;

  if (code) {
    return {
      state: "ready",
      phone,
      code,
      twoFaPassword,
      message: "已成功获取最新验证码",
      cleanLines: cleanLines.slice(0, 12),
    };
  }

  if (status >= 400 || (errorLine && /不存在|失效|过期|禁用|封禁/i.test(errorLine))) {
    return {
      state: "error",
      phone,
      code: null,
      twoFaPassword,
      message: errorLine
        ? sanitizeWhiteLabelLine(errorLine)
        : "上游暂未查询到有效接码记录，请稍后重试或联系客服。",
      cleanLines: cleanLines.slice(0, 8),
    };
  }

  return {
    state: "waiting",
    phone,
    code: null,
    twoFaPassword,
    message: "暂未收到新验证码，请先在 Telegram 客户端发起登录后点击「立即刷新」。",
    cleanLines: cleanLines.slice(0, 8),
  };
}
