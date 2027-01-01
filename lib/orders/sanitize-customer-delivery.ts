const EXTERNAL_LINK_LINE_RE =
  /^\s*(?:兑换链接|取码链接|提取链接|查码链接|官方链接|领码链接|redeem\s*url|activation\s*url|claim\s*link|_href)\s*[:：]\s*(?:https?:\/\/|\/\/|\S*(?:bitrefill|5sim|fivesim|5mail|fivemail|mailsapi|dajuai|kuajingzy|kuajing\.one|didipifa|xingxuan|xiamuid|tigeracc|5ee\.ee|simcardhome|hanfolk)\S*)/i;
const HREF_KEY_PAIR_RE = /(?:"?_href"?\s*[:=]\s*"?[^"\s,}]+"?|(?<![a-z0-9])_href\b[^\s,}]*)/gi;
const ANY_HTTP_URL_RE = /https?:\/\/(?:(?!----)[^\s"'<>|【】])+/gi;
// Exclude real `http://` / `https://` prefixes by refusing `[a-z0-9]:` right before `//`.
const PROTOCOL_RELATIVE_URL_RE = /(?:^|[\s(：]|(?<![a-z0-9]):)\/\/[a-z0-9.-]+\.[a-z]{2,}(?:(?!----)[^\s"'<>|【】])*/gi;
const WWW_URL_RE = /\bwww\.[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/(?:(?!----)[^\s"'<>|【】])*)?/gi;
const SAFE_OWN_OTP_URL_RE = /(?<![a-z0-9./?&=])https:\/\/(?:(?:www\.)?jianlian\.shop\/(?:api\/otp\/[a-zA-Z0-9_]+(?:-[a-zA-Z0-9_]+)*|tg-code\/[a-f0-9]{24,64})|(?:www\.)?(?:点击这里\.store|xn--89q526e9kvbyb\.store)\/tg-code\/[a-f0-9]{24,64})(?![a-z0-9?&=/:._@#])/gi;
const PRESERVED_XINGXUAN_MAILBOX_URL_RE =
  /(?<![a-z0-9./?&=:#;!,~$*+])https:\/\/xingxuanai\.shop\/a\/(?:(?!----)[a-z0-9._%+-])+@[a-z0-9.-]+\.[a-z]{2,}(?=$|[\s"'<>|,;，。；】）)\]]|----)/gi;
const PRESERVED_DELIVERY_EMAIL_RE =
  /(?<![a-z0-9./?&=;%#!,~$*+])(?:(?!----)[a-z0-9._%+-])+@[a-z0-9.-]+\.[a-z]{2,}(?=$|[\s"'<>|,;，。；：:】）)\]]|----)/gi;

function isInsideUrlSegment(source: string, offset: number): boolean {
  const before = source.slice(0, offset);
  const segStart = Math.max(
    before.lastIndexOf(" "),
    before.lastIndexOf("\t"),
    before.lastIndexOf("----") >= 0 ? before.lastIndexOf("----") + 3 : -1,
    before.lastIndexOf("【"),
    before.lastIndexOf("】"),
    before.lastIndexOf("："),
    before.lastIndexOf("|"),
    before.lastIndexOf(",")
  );
  const segment = before.slice(segStart + 1);
  return /(?:https?:\/\/|\/\/|\bwww\.)/i.test(segment);
}
const UPSTREAM_URL_RE =
  /https?:\/\/(?:[a-z0-9-]+\.)*(?:bitrefill\.com|5sim\.net|hanfolk\.xyz|kuajing\.one|5mail\.io|mailsapi\.com|didipifa\.net|xingxuan\.si|xingxuanai\.shop|xiamuid\.com|5ee\.ee|simcardhome\.com|dajuai\.us|fivemail\.[a-z0-9.-]+|kuajingzy\.[a-z0-9.-]+)(?:(?!----)[^\s"'<>|【】])*/gi;
const UPSTREAM_BARE_DOMAIN_RE =
  /\b(?:www\.)?(?:[a-z0-9-]+\.)*(?:bitrefill\.com|5sim\.net|hanfolk\.xyz|kuajing\.one|5mail\.io|mailsapi\.com|didipifa\.net|xingxuan\.si|xingxuanai\.shop|xiamuid\.com|5ee\.ee|simcardhome\.com|dajuai\.us|fivemail\.[a-z0-9.-]+|kuajingzy\.[a-z0-9.-]+)(?:\/(?:(?!----)[^\s"'<>|【】])*)?/gi;
const UPSTREAM_BRAND_PATTERN =
  "(?<![a-z0-9])(?:bitrefill(?:\\.com)?|5sim(?:\\.net)?|fivesim|5mail(?:\\.io)?|fivemail|mailsapi(?:\\.com)?|daju(?:ai\\.us)?|kuajingzy|kuajing\\.one|didipifa(?:\\.net)?|xingxuan(?:\\.si)?|xingxuanai(?:\\.shop)?|xiamuid(?:\\.com)?|tigeracc|5ee\\.ee|simcardhome(?:\\.com)?|hanfolk(?:\\.xyz)?|bfr|snpay|liuhaoyi)(?![a-z0-9])|星选(?:\\s*AI)?|下木(?:供应链)?|泰格|老虎网|[滴嘀]{2}批发|跨境之源|跨境资源|大橘|SIM\\s*卡之家|德云付|六号易";
const UPSTREAM_BRAND_RE = new RegExp(UPSTREAM_BRAND_PATTERN, "gi");
const UPSTREAM_BRAND_TEST_RE = new RegExp(UPSTREAM_BRAND_PATTERN, "i");
const GLUED_BITREFILL_RE = /[a-z0-9.-]*bitrefill[a-z0-9.-]*(?:\/(?:(?!----)[^\s"'<>|【】])*)?/gi;
const GLUED_BITREFILL_TEST_RE = /[a-z0-9.-]*bitrefill[a-z0-9.-]*(?:\/(?:(?!----)[^\s"'<>|【】])*)?/i;

/**
 * White-label customer delivery text sanitizer.
 *
 * Preserves pure card codes, PINs, multi-card blank-line boundaries, GSMA eSIM LPA blocks
 * (`LPA:1$<SM-DP+>$<ActivationCode>`, `SM-DP+ 地址:`, `激活码:`, `ICCID:`, `有效期至:`),
 * our own white-label OTP retrieval links (`https://www.jianlian.shop/api/otp/<token>`),
 * dedicated white-label mailbox code URLs (`https://xingxuanai.shop/a/<email>`),
 * standalone login email credentials (e.g. `<user>@xingxuan.si`),
 * AND functional product delivery API/redemption URLs (e.g. TG `getcode` links),
 * while stripping upstream supplier domains/URLs, `_href` fields, explicit upstream redeem
 * lines, protocol-relative URLs, and URLs appearing on upstream-branded lines.
 */
export function sanitizeCustomerDeliveryText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const rawLines = value.split(/\r?\n/);
  const cleanedLines: string[] = [];

  for (const rawLine of rawLines) {
    const preservedTokens: string[] = [];
    let hasPreservedLink = false;
    const stash = (match: string) => `__JL_PRESERVED_TOKEN_${preservedTokens.push(match) - 1}__`;

    // 1) Preserve our own white-label OTP endpoints.
    let withPlaceholders = rawLine.replace(SAFE_OWN_OTP_URL_RE, (match) => {
      hasPreservedLink = true;
      return stash(match);
    });
    // 2) Preserve Xingxuan's pure white-label mailbox code viewer URLs (/a/<email> only).
    withPlaceholders = withPlaceholders.replace(PRESERVED_XINGXUAN_MAILBOX_URL_RE, (match) => {
      hasPreservedLink = true;
      return stash(match);
    });
    // 3) Preserve standalone login email credentials (e.g. user@xingxuan.si) so domain stripping never truncates them.
    // Never protect an email embedded inside an untrusted URL segment (e.g. https://evil.com/x#user@xingxuan.si).
    withPlaceholders = withPlaceholders.replace(
      PRESERVED_DELIVERY_EMAIL_RE,
      (match, offset: number, source: string) => {
        if (isInsideUrlSegment(source, offset)) return match;
        return stash(match);
      }
    );

    if (!hasPreservedLink && EXTERNAL_LINK_LINE_RE.test(rawLine)) {
      continue;
    }

    const hasUpstreamBrand =
      UPSTREAM_BRAND_TEST_RE.test(withPlaceholders) ||
      GLUED_BITREFILL_TEST_RE.test(withPlaceholders);

    let cleaned = withPlaceholders
      .replace(HREF_KEY_PAIR_RE, "")
      .replace(UPSTREAM_URL_RE, "")
      .replace(UPSTREAM_BARE_DOMAIN_RE, "");

    if (hasUpstreamBrand) {
      cleaned = cleaned
        .replace(ANY_HTTP_URL_RE, "")
        .replace(WWW_URL_RE, "");
    }

    cleaned = cleaned
      .replace(PROTOCOL_RELATIVE_URL_RE, "")
      .replace(GLUED_BITREFILL_RE, "")
      .replace(UPSTREAM_BRAND_RE, "")
      .replace(/[ \t]{2,}/g, " ")
      .trimEnd();

    if (preservedTokens.length > 0) {
      cleaned = cleaned.replace(
        /__JL_PRESERVED_TOKEN_(\d+)__/g,
        (_, i) => preservedTokens[Number(i)] ?? ""
      );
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
