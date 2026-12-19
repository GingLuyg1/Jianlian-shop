/**
 * Silent server-side bot & script detector backed by Cloudflare edge headers
 * and browser integrity signals. Designed for browser-facing mutation APIs
 * (checkout, payment session creation, recharge, auth OTP / guest session)
 * so automated scripts are blocked quietly without adding friction for real buyers.
 *
 * Never wire this onto server-to-server endpoints (`/api/v1/*`, `/api/payments/callback/*`, `/api/internal/*`).
 */

const AUTOMATION_UA_PATTERN =
  /\b(?:curl|wget|python-requests|python-urllib|python-httpx|httpx|aiohttp|go-http-client|axios|node-fetch|undici|scrapy|playwright|puppeteer|headlesschrome|phantomjs|selenium|webdriver|postmanruntime|insomnia|libwww-perl|okhttp|apache-httpclient|guzzlehttp|httpie|k6|locust|jmeter|zgrab|masscan|sqlmap|nikto|nuclei)\b/i;

const DEFAULT_TRUSTED_ORIGIN_HOSTS = new Set([
  "www.jianlian.shop",
  "jianlian.shop",
  "localhost",
  "127.0.0.1",
]);

function buildTrustedOriginHosts(env = process.env) {
  const hosts = new Set(DEFAULT_TRUSTED_ORIGIN_HOSTS);
  for (const key of ["NEXT_PUBLIC_SITE_URL", "SITE_URL"]) {
    const raw = env?.[key];
    if (typeof raw !== "string" || !raw.trim()) continue;
    try {
      const parsed = new URL(raw.trim());
      if (parsed.hostname) hosts.add(parsed.hostname.toLowerCase());
      if (parsed.host) hosts.add(parsed.host.toLowerCase());
    } catch {
      // Ignore malformed env URL
    }
  }
  return hosts;
}

function getHeader(headers, name) {
  if (!headers || typeof headers.get !== "function") return "";
  return String(headers.get(name) ?? "").trim();
}

/**
 * @param {Request | { headers?: Pick<Headers, "get"> } | null | undefined} request
 * @param {{ env?: NodeJS.ProcessEnv }} [options]
 * @returns {{ ok: true } | { ok: false; code: string; reason: string }}
 */
export function evaluateSilentBotRequest(request, options = {}) {
  const headers = request?.headers;
  if (!headers || typeof headers.get !== "function") {
    return { ok: true };
  }

  const env = options.env ?? process.env;
  const ua = getHeader(headers, "user-agent");
  const cfRay = getHeader(headers, "cf-ray");
  const cfVerifiedBot = getHeader(headers, "cf-verified-bot").toLowerCase();
  const cfBotScoreRaw = getHeader(headers, "cf-bot-score");
  const cfThreatScoreRaw = getHeader(headers, "cf-threat-score");
  const secFetchSite = getHeader(headers, "sec-fetch-site").toLowerCase();
  const origin = getHeader(headers, "origin");

  // 1. Explicit CLI / scraper / headless automation User-Agents
  if (ua && AUTOMATION_UA_PATTERN.test(ua)) {
    return { ok: false, code: "BOT_AUTOMATION_UA", reason: "automation_user_agent" };
  }

  // 2. Real browsers behind Cloudflare never omit User-Agent on POST mutations
  if (cfRay && !ua) {
    return { ok: false, code: "BOT_MISSING_UA", reason: "missing_user_agent_behind_cf" };
  }

  // 3. Verified search/AI crawlers must never submit checkout/payment/auth POSTs
  if (cfVerifiedBot === "true" || cfVerifiedBot === "1") {
    return { ok: false, code: "BOT_VERIFIED_CRAWLER", reason: "cf_verified_bot_mutation" };
  }

  // 4. Cloudflare Bot Management score (1..99; <15 indicates automated script)
  if (cfBotScoreRaw && /^\d+$/.test(cfBotScoreRaw)) {
    const score = Number.parseInt(cfBotScoreRaw, 10);
    if (score >= 1 && score < 15) {
      return { ok: false, code: "BOT_CF_LOW_SCORE", reason: `cf_bot_score:${score}` };
    }
  }

  // 5. Cloudflare Threat Score (0..100; >=40 indicates high-confidence malicious IP/bot)
  if (cfThreatScoreRaw && /^\d+$/.test(cfThreatScoreRaw)) {
    const threat = Number.parseInt(cfThreatScoreRaw, 10);
    if (threat >= 40) {
      return { ok: false, code: "BOT_CF_THREAT_SCORE", reason: `cf_threat_score:${threat}` };
    }
  }

  // 6. Cross-site browser forgery check on POST mutations
  if (secFetchSite === "cross-site") {
    return { ok: false, code: "BOT_CROSS_SITE_FORGERY", reason: "cross_site_sec_fetch" };
  }

  if (origin && origin.toLowerCase() !== "null") {
    try {
      const originUrl = new URL(origin);
      const trustedHosts = buildTrustedOriginHosts(env);
      const host = originUrl.host.toLowerCase();
      const hostname = originUrl.hostname.toLowerCase();
      if (!trustedHosts.has(host) && !trustedHosts.has(hostname)) {
        return { ok: false, code: "BOT_UNTRUSTED_ORIGIN", reason: "untrusted_origin" };
      }
    } catch {
      return { ok: false, code: "BOT_INVALID_ORIGIN", reason: "invalid_origin_header" };
    }
  }

  return { ok: true };
}
