const EXTERNAL_LINK_LINE_RE =
  /^\s*(?:兑换链接|取码链接|提取链接|查码链接|官方链接|领码链接|redeem\s*url|activation\s*url|claim\s*link|_href)\s*[:：]\s*(?:https?:\/\/|\/\/|\S*bitrefill\S*)/i;
const HREF_KEY_PAIR_RE = /(?:"?_href"?\s*[:=]\s*"?[^"\s,}]+"?|(?<![a-z0-9])_href\b[^\s,}]*)/gi;
const ANY_HTTP_URL_RE = /https?:\/\/\S+/gi;
const PROTOCOL_RELATIVE_URL_RE = /(?:^|[\s(:：])\/\/[a-z0-9.-]+\.[a-z]{2,}\S*/gi;
const WWW_URL_RE = /\bwww\.[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?/gi;
const SAFE_OWN_OTP_URL_RE = /(?<![a-z0-9./?&=])https:\/\/(?:www\.)?jianlian\.shop\/api\/otp\/[a-zA-Z0-9_]+(?:-[a-zA-Z0-9_]+)*(?![a-z0-9?&=/:._@#])/gi;
const UPSTREAM_BRAND_RE =
  /(?<![a-z0-9])(?:bitrefill(?:\.com)?|5sim(?:\.net)?|fivesim|5mail(?:\.io)?|fivemail|daju(?:ai\.us)?|kuajingzy|kuajing\.one|didipifa(?:\.net)?|xingxuan(?:\.si)?|simcardhome(?:\.com)?|hanfolk(?:\.xyz)?)(?![a-z0-9])/gi;
const GLUED_BITREFILL_RE = /[a-z0-9.-]*bitrefill[a-z0-9.-]*(?:\/\S*)?/gi;

/**
 * White-label customer delivery text sanitizer.
 *
 * Preserves pure card codes, PINs, multi-card blank-line boundaries, GSMA eSIM LPA blocks
 * (`LPA:1$<SM-DP+>$<ActivationCode>`, `SM-DP+ 地址:`, `激活码:`, `ICCID:`, `有效期至:`),
 * AND our own white-label OTP retrieval links (`https://www.jianlian.shop/api/otp/<token>`),
 * while stripping all other external `http(s)://` / `www.` links, `_href` fields, and upstream brand names.
 */
export function sanitizeCustomerDeliveryText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const rawLines = value.split(/\r?\n/);
  const cleanedLines: string[] = [];

  for (const rawLine of rawLines) {
    // Preserve lines that point to our own white-label OTP endpoint.
    const preservedUrls: string[] = [];
    const withPlaceholders = rawLine.replace(SAFE_OWN_OTP_URL_RE, (match) => {
      const idx = preservedUrls.push(match) - 1;
      return `__JL_SAFE_OTP_URL_${idx}__`;
    });

    if (preservedUrls.length === 0 && EXTERNAL_LINK_LINE_RE.test(rawLine)) {
      continue;
    }

    let cleaned = withPlaceholders
      .replace(HREF_KEY_PAIR_RE, "")
      .replace(ANY_HTTP_URL_RE, "")
      .replace(PROTOCOL_RELATIVE_URL_RE, "")
      .replace(WWW_URL_RE, "")
      .replace(GLUED_BITREFILL_RE, "")
      .replace(UPSTREAM_BRAND_RE, "")
      .replace(/[ \t]{2,}/g, " ")
      .trimEnd();

    if (preservedUrls.length > 0) {
      cleaned = cleaned.replace(/__JL_SAFE_OTP_URL_(\d+)__/g, (_, i) => preservedUrls[Number(i)] ?? "");
    }

    if (cleaned.trim().length === 0) {
      // Preserve single blank line between multi-card / multi-eSIM blocks so block parsers never merge items.
      if (cleanedLines.length > 0 && cleanedLines[cleanedLines.length - 1] !== "") {
        cleanedLines.push("");
      }
      continue;
    }
    cleanedLines.push(cleaned);
  }

  while (cleanedLines.length > 0 && cleanedLines[cleanedLines.length - 1] === "") {
    cleanedLines.pop();
  }
  return cleanedLines.length > 0 ? cleanedLines.join("\n") : null;
}
