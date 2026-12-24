const EXTERNAL_LINK_LINE_RE =
  /^\s*(?:兑换链接|取码链接|提取链接|查码链接|官方链接|领码链接|redeem\s*url|activation\s*url|claim\s*link|_href)\s*[:：]\s*(?:https?:\/\/|\S*bitrefill\S*)/i;
const HREF_KEY_PAIR_RE = /(?:"?_href"?\s*[:=]\s*"?[^"\s,}]+"?|(?<![a-z0-9])_href\b[^\s,}]*)/gi;
const ANY_HTTP_URL_RE = /https?:\/\/\S+/gi;
const WWW_URL_RE = /\bwww\.[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?/gi;
const UPSTREAM_BITREFILL_RE = /bitrefill(?:\.com)?/gi;

/**
 * White-label customer delivery text sanitizer.
 *
 * Preserves pure card codes, PINs, multi-card blank-line boundaries, and GSMA eSIM LPA blocks
 * (`LPA:1$<SM-DP+>$<ActivationCode>`, `SM-DP+ 地址:`, `激活码:`, `ICCID:`, `有效期至:`),
 * while stripping any `http(s)://` / `www.` external links, `_href` fields, and `bitrefill` mentions.
 */
export function sanitizeCustomerDeliveryText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const rawLines = value.split(/\r?\n/);
  const cleanedLines: string[] = [];

  for (const rawLine of rawLines) {
    if (EXTERNAL_LINK_LINE_RE.test(rawLine)) {
      continue;
    }
    const cleaned = rawLine
      .replace(HREF_KEY_PAIR_RE, "")
      .replace(ANY_HTTP_URL_RE, "")
      .replace(WWW_URL_RE, "")
      .replace(UPSTREAM_BITREFILL_RE, "")
      .replace(/[ \t]{2,}/g, " ")
      .trimEnd();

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
