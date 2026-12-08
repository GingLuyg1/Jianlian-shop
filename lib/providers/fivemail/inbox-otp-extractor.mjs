export function isFivemailInboxViewerUrl(url) {
  const raw = String(url ?? "").trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    const p = parsed.pathname.toLowerCase();
    return p.includes("/inbox/list") || p.includes("/api/get-mail");
  } catch {
    return /\/inbox\/list|\/api\/get-mail/i.test(raw);
  }
}

function stripHtml(html) {
  return String(html ?? "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeHttpUrl(raw) {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/&amp;/gi, "&")
    .replace(/[),.;\]>]+$/g, "");
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function buildMailSnippet(text, plainFromHtml, maxLen = 160) {
  const raw = String(text ?? "").trim() || String(plainFromHtml ?? "").trim();
  if (!raw) return "";
  const compact = raw.replace(/\s+/g, " ").trim();
  if (compact.length <= maxLen) return compact;
  return `${compact.slice(0, maxLen - 1).trimEnd()}…`;
}

function extractVerifyLinkFromText(text) {
  const clean = String(text ?? "").trim();
  if (!clean) return null;
  const verifyLink = clean.match(
    /https?:\/\/[^\s"'<>]+(?:verify|confirm|auth|magic|token|login|activate|callback)[^\s"'<>]*/i
  );
  return verifyLink?.[0] ? sanitizeHttpUrl(verifyLink[0]) : null;
}

function extractCodeFromText(text) {
  const clean = String(text ?? "").trim();
  if (!clean) return null;

  // 1. Explicit OTP keyword followed by 4-8 digits (or 6-8 uppercase alphanumeric with at least 1 digit)
  const keywordNumeric = clean.match(
    /(?:verification\s+code|security\s+code|one[- ]time\s+(?:code|passcode|password)|passcode|login\s+code|sign[- ]?in\s+code|confirm(?:ation)?\s+code|otp|code|验证码|校验码|动态码|安全码|確認コード|認証コード)\s*(?:is|为|是|:|：|#|\s){0,12}\b([0-9]{4,8})\b/i
  );
  if (keywordNumeric?.[1]) return keywordNumeric[1];

  const keywordAlphaNum = clean.match(
    /(?:verification\s+code|security\s+code|passcode|otp|验证码|校验码)\s*(?:is|为|是|:|：|#|\s){0,10}\b([A-Z0-9]{6,8})\b/i
  );
  if (keywordAlphaNum?.[1] && /\d/.test(keywordAlphaNum[1])) {
    return keywordAlphaNum[1];
  }

  // 2. Standalone 6-digit code (most universal OTP length)
  const sixDigit = clean.match(/(?:^|[\s:：(\[【>])([0-9]{6})(?=$|[\s.,;!?)）\]】<])/);
  if (sixDigit?.[1]) return sixDigit[1];

  // 3. Standalone 4-8 digit number excluding common calendar years (1990-2039)
  const allDigits = clean.matchAll(/\b([0-9]{4,8})\b/g);
  for (const m of allDigits) {
    const val = m[1];
    if (val.length === 4 && Number(val) >= 1990 && Number(val) <= 2039) continue;
    return val;
  }

  // 4. Verification / magic login link URL fallback
  const verifyLink = extractVerifyLinkFromText(clean);
  if (verifyLink) return verifyLink;

  return null;
}

function extractVerifyLinkFromRawHtml(html) {
  const raw = String(html ?? "");
  if (!raw) return null;
  const hrefMatch = raw.match(
    /href=["'](https?:\/\/[^"']+(?:verify|confirm|auth|magic|token|login|activate|callback)[^"']*)["']/i
  );
  if (hrefMatch?.[1]) return sanitizeHttpUrl(hrefMatch[1]);
  return null;
}

/**
 * Extracts the latest OTP / verification content and rich mail summary
 * from 5mail `/api/get-mail` `mailList`.
 */
export function extractOtpCodeFromInboxMailList(mailList) {
  if (!Array.isArray(mailList) || mailList.length === 0) return null;

  const sorted = [...mailList].sort((a, b) => Number(b?.date ?? 0) - Number(a?.date ?? 0));

  for (const mail of sorted) {
    const subject = String(mail?.subject ?? "").trim();
    const text = String(mail?.text ?? "").trim();
    const rawHtml = String(mail?.html ?? "");
    const plainFromHtml = stripHtml(rawHtml);
    const from = String(mail?.from ?? "").trim();
    const date = Number(mail?.date ?? 0) || null;
    const snippet = buildMailSnippet(text, plainFromHtml);
    const verifyUrl =
      extractVerifyLinkFromRawHtml(rawHtml) ??
      extractVerifyLinkFromText(text) ??
      extractVerifyLinkFromText(plainFromHtml);

    const code =
      extractCodeFromText(subject) ??
      extractCodeFromText(text) ??
      extractCodeFromText(plainFromHtml) ??
      verifyUrl;

    if (code) {
      return { code, subject, from, snippet, verifyUrl: verifyUrl ?? null, date };
    }
  }

  // Final fallback: return newest email subject or concise body snippet so buyer still sees mail arrival
  const newest = sorted[0];
  const subject = String(newest?.subject ?? "").trim();
  const rawHtml = String(newest?.html ?? "");
  const text = String(newest?.text ?? "").trim();
  const plainFromHtml = stripHtml(rawHtml);
  const snippet = buildMailSnippet(text, plainFromHtml);
  const verifyUrl =
    extractVerifyLinkFromRawHtml(rawHtml) ??
    extractVerifyLinkFromText(text) ??
    extractVerifyLinkFromText(plainFromHtml);
  const fallback = subject || snippet;
  if (!fallback) return null;

  return {
    code: fallback,
    subject,
    from: String(newest?.from ?? "").trim(),
    snippet,
    verifyUrl: verifyUrl ?? null,
    date: Number(newest?.date ?? 0) || null,
  };
}
