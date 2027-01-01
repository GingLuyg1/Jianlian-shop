export type CrawlerCategory = "official" | "unofficial";

export type CrawlerClassification =
  | {
      isCrawler: true;
      category: CrawlerCategory;
      name: string;
      group: string;
    }
  | {
      isCrawler: false;
    };

type MatcherRule = {
  pattern: RegExp;
  category: CrawlerCategory;
  name: string;
  group: string;
};

/**
 * 统一的爬虫 / 无头浏览器 / 脚本 UA 识别规则。
 *
 * 注意：
 * - 切勿用宽泛的 `/apple/i` 匹配 `AppleWebKit`，否则会把正常 Chrome / Safari 全部误判为爬虫；
 *   必须精确匹配 `applebot`。
 * - 规则按优先级顺序匹配：先精确匹配官方搜索与社交预览爬虫，再匹配 AI / SEO / 无头浏览器 / 脚本，
 *   最后用通用 bot/crawler/spider 兜底提取具体名称。
 */
const CRAWLER_RULES: ReadonlyArray<MatcherRule> = [
  // 官方搜索引擎 / 社交平台爬虫
  {
    pattern:
      /googlebot|adsbot-google|google-inspectiontool|googleother|mediapartners-google|apis-google|storebot-google/i,
    category: "official",
    name: "谷歌爬虫 (Google)",
    group: "搜索引擎",
  },
  {
    pattern: /bingbot|bingpreview|msnbot|adidxbot/i,
    category: "official",
    name: "必应爬虫 (Bing)",
    group: "搜索引擎",
  },
  {
    pattern: /meta-webindexer|meta-externalagent|meta-externalfetcher|facebookexternalhit|facebot/i,
    category: "official",
    name: "Meta 爬虫",
    group: "社交平台",
  },
  {
    pattern: /applebot/i,
    category: "official",
    name: "苹果爬虫 (Applebot)",
    group: "搜索引擎",
  },
  {
    pattern: /baiduspider/i,
    category: "official",
    name: "百度爬虫 (Baidu)",
    group: "搜索引擎",
  },
  {
    pattern: /yandexbot|yandeximages|yandexmobilebot|yandexaccessibilitybot/i,
    category: "official",
    name: "Yandex 爬虫",
    group: "搜索引擎",
  },
  {
    pattern: /duckduckbot/i,
    category: "official",
    name: "DuckDuckBot",
    group: "搜索引擎",
  },
  {
    pattern: /slurp/i,
    category: "official",
    name: "Yahoo Slurp",
    group: "搜索引擎",
  },
  {
    pattern: /twitterbot/i,
    category: "official",
    name: "Twitterbot",
    group: "社交平台",
  },
  {
    pattern: /linkedinbot/i,
    category: "official",
    name: "LinkedInBot",
    group: "社交平台",
  },
  {
    pattern: /telegrambot/i,
    category: "official",
    name: "TelegramBot",
    group: "社交平台",
  },
  {
    pattern: /whatsapp/i,
    category: "official",
    name: "WhatsApp",
    group: "社交平台",
  },
  {
    pattern: /discordbot/i,
    category: "official",
    name: "Discordbot",
    group: "社交平台",
  },
  {
    pattern: /petalbot/i,
    category: "official",
    name: "PetalBot",
    group: "搜索引擎",
  },
  {
    pattern: /sogou/i,
    category: "official",
    name: "搜狗爬虫 (Sogou)",
    group: "搜索引擎",
  },
  {
    pattern: /360spider/i,
    category: "official",
    name: "360Spider",
    group: "搜索引擎",
  },
  {
    pattern: /yisouspider/i,
    category: "official",
    name: "神马爬虫 (YisouSpider)",
    group: "搜索引擎",
  },

  // 非官方 · AI 抓取爬虫
  {
    pattern: /gptbot|oai-searchbot|chatgpt-user/i,
    category: "unofficial",
    name: "AI · OpenAI/GPTBot",
    group: "AI 爬虫",
  },
  {
    pattern: /claudebot|anthropic-ai|claude-web/i,
    category: "unofficial",
    name: "AI · ClaudeBot",
    group: "AI 爬虫",
  },
  {
    pattern: /perplexitybot/i,
    category: "unofficial",
    name: "AI · PerplexityBot",
    group: "AI 爬虫",
  },
  {
    pattern: /bytespider/i,
    category: "unofficial",
    name: "AI · Bytespider",
    group: "AI 爬虫",
  },
  {
    pattern: /keenablebot|keenable-user/i,
    category: "unofficial",
    name: "AI · KeenableBot",
    group: "AI 爬虫",
  },
  {
    pattern: /exauser|exabot/i,
    category: "unofficial",
    name: "AI · ExaUser",
    group: "AI 爬虫",
  },
  {
    pattern: /ccbot/i,
    category: "unofficial",
    name: "AI · CCBot",
    group: "AI 爬虫",
  },
  {
    pattern: /amazonbot/i,
    category: "unofficial",
    name: "AI · Amazonbot",
    group: "AI 爬虫",
  },
  {
    pattern: /diffbot/i,
    category: "unofficial",
    name: "AI · Diffbot",
    group: "AI 爬虫",
  },
  {
    pattern: /cohere-ai/i,
    category: "unofficial",
    name: "AI · Cohere",
    group: "AI 爬虫",
  },

  // 非官方 · SEO 工具爬虫
  {
    pattern: /semrushbot/i,
    category: "unofficial",
    name: "SEO · SemrushBot",
    group: "SEO 工具",
  },
  {
    pattern: /ahrefsbot/i,
    category: "unofficial",
    name: "SEO · AhrefsBot",
    group: "SEO 工具",
  },
  {
    pattern: /seranking/i,
    category: "unofficial",
    name: "SEO · SERankingBot",
    group: "SEO 工具",
  },
  {
    pattern: /mj12bot/i,
    category: "unofficial",
    name: "SEO · MJ12bot",
    group: "SEO 工具",
  },
  {
    pattern: /dotbot/i,
    category: "unofficial",
    name: "SEO · DotBot",
    group: "SEO 工具",
  },
  {
    pattern: /blexbot/i,
    category: "unofficial",
    name: "SEO · BLEXBot",
    group: "SEO 工具",
  },
  {
    pattern: /dataforseo/i,
    category: "unofficial",
    name: "SEO · DataForSeoBot",
    group: "SEO 工具",
  },

  // 非官方 · 无头浏览器
  {
    pattern: /headlesschrome|headless/i,
    category: "unofficial",
    name: "无头浏览器 (Headless)",
    group: "无头浏览器",
  },
  {
    pattern: /playwright/i,
    category: "unofficial",
    name: "无头浏览器 (Playwright)",
    group: "无头浏览器",
  },
  {
    pattern: /puppeteer/i,
    category: "unofficial",
    name: "无头浏览器 (Puppeteer)",
    group: "无头浏览器",
  },
  {
    pattern: /phantomjs|\bphantom\b/i,
    category: "unofficial",
    name: "无头浏览器 (PhantomJS)",
    group: "无头浏览器",
  },
  {
    pattern: /selenium|webdriver/i,
    category: "unofficial",
    name: "无头浏览器 (Selenium)",
    group: "无头浏览器",
  },

  // 非官方 · 知名第三方爬虫与抓取脚本
  {
    pattern: /tphotobot/i,
    category: "unofficial",
    name: "非官方 · tphotobot",
    group: "第三方爬虫",
  },
  {
    pattern: /shapbot/i,
    category: "unofficial",
    name: "非官方 · ShapBot",
    group: "第三方爬虫",
  },
  {
    pattern: /\bcurl\//i,
    category: "unofficial",
    name: "脚本 · curl",
    group: "抓取脚本",
  },
  {
    pattern: /guzzlehttp/i,
    category: "unofficial",
    name: "脚本 · GuzzleHttp",
    group: "抓取脚本",
  },
  {
    pattern: /python-requests|python-urllib|aiohttp|httpx/i,
    category: "unofficial",
    name: "脚本 · Python",
    group: "抓取脚本",
  },
  {
    pattern: /go-http-client/i,
    category: "unofficial",
    name: "脚本 · Go-http",
    group: "抓取脚本",
  },
  {
    pattern: /okhttp/i,
    category: "unofficial",
    name: "脚本 · OkHttp",
    group: "抓取脚本",
  },
  {
    pattern: /\bwget\b/i,
    category: "unofficial",
    name: "脚本 · wget",
    group: "抓取脚本",
  },
  {
    pattern: /\baxios\b/i,
    category: "unofficial",
    name: "脚本 · axios",
    group: "抓取脚本",
  },
  {
    pattern: /node-fetch|\bundici\b/i,
    category: "unofficial",
    name: "脚本 · Node",
    group: "抓取脚本",
  },
  {
    pattern: /scrapy/i,
    category: "unofficial",
    name: "脚本 · Scrapy",
    group: "抓取脚本",
  },
  {
    pattern: /libwww/i,
    category: "unofficial",
    name: "脚本 · libwww",
    group: "抓取脚本",
  },
  {
    pattern: /zgrab|nikto|sqlmap|\bnmap\b|masscan/i,
    category: "unofficial",
    name: "扫描器",
    group: "安全扫描",
  },
  {
    pattern: /lighthouse|pagespeed/i,
    category: "unofficial",
    name: "测速工具",
    group: "自动化工具",
  },
  {
    pattern: /healthcheck/i,
    category: "unofficial",
    name: "健康检查",
    group: "自动化工具",
  },
];

const GENERIC_BOT_PATTERN = /bot|crawler|spider|crawling|scraper|httpclient/i;
const BOT_TOKEN_PATTERN = /([a-z0-9_-]*(?:bot|crawler|spider)[a-z0-9_-]*)/i;

export function classifyCrawlerUserAgent(userAgent: string): CrawlerClassification {
  const ua = String(userAgent ?? "").trim();
  if (!ua || ua === "-") {
    return { isCrawler: false };
  }

  for (const rule of CRAWLER_RULES) {
    if (rule.pattern.test(ua)) {
      return {
        isCrawler: true,
        category: rule.category,
        name: rule.name,
        group: rule.group,
      };
    }
  }

  if (GENERIC_BOT_PATTERN.test(ua)) {
    const tokenMatch = ua.match(BOT_TOKEN_PATTERN);
    const token = tokenMatch?.[1]?.slice(0, 32);
    return {
      isCrawler: true,
      category: "unofficial",
      name: token ? `非官方 · ${token}` : "其他非官方爬虫",
      group: "其他爬虫",
    };
  }

  return { isCrawler: false };
}

export function isNonHumanVisitorUserAgent(userAgent: string): boolean {
  const ua = String(userAgent ?? "").trim();
  if (!ua || ua === "-") return true;
  return classifyCrawlerUserAgent(ua).isCrawler;
}

export function isDistributionApiPath(path: string): boolean {
  const normalized = String(path ?? "").trim();
  return normalized.startsWith("/shared/") || normalized.startsWith("/api/v1/");
}
