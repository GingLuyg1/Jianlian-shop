import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import ts from "typescript";

const rootDir = process.cwd();

function loadTsModule(relativePath, mocks = {}) {
  const fullPath = path.join(rootDir, relativePath);
  const source = fs.readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });
  const mod = { exports: {} };
  const fn = new Function("exports", "require", "module", transpiled.outputText);
  fn(
    mod.exports,
    (specifier) => {
      if (Object.prototype.hasOwnProperty.call(mocks, specifier)) {
        return mocks[specifier];
      }
      if (specifier.startsWith("node:")) {
        return process.getBuiltinModule(specifier);
      }
      throw new Error(`Unexpected import in test module: ${specifier}`);
    },
    mod,
  );
  return mod.exports;
}

const botFilter = loadTsModule("lib/analytics/bot-filter.ts");
const trafficMetrics = loadTsModule("lib/admin/nginx-traffic-metrics.ts", {
  "@/lib/analytics/bot-filter": botFilter,
});

test("bot-filter accurately separates human browsers (incl. AppleWebKit) from official and unofficial crawlers", () => {
  // Real human browsers MUST NOT be flagged as crawlers
  const humans = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36",
  ];
  for (const ua of humans) {
    assert.equal(botFilter.isNonHumanVisitorUserAgent(ua), false, `human UA must pass: ${ua}`);
    assert.equal(botFilter.classifyCrawlerUserAgent(ua).isCrawler, false);
  }

  // Empty UA is blocked from human visitor stats
  assert.equal(botFilter.isNonHumanVisitorUserAgent(""), true);

  // Official crawlers
  assert.deepEqual(
    botFilter.classifyCrawlerUserAgent("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"),
    { isCrawler: true, category: "official", name: "谷歌爬虫 (Google)", group: "搜索引擎" },
  );
  assert.equal(
    botFilter.classifyCrawlerUserAgent("AdsBot-Google (+http://www.google.com/adsbot.html)").category,
    "official",
  );
  assert.equal(
    botFilter.classifyCrawlerUserAgent("Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)").name,
    "必应爬虫 (Bing)",
  );
  assert.equal(
    botFilter.classifyCrawlerUserAgent("meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)").name,
    "Meta 爬虫",
  );
  assert.equal(
    botFilter.classifyCrawlerUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15 Applebot/0.1").name,
    "苹果爬虫 (Applebot)",
  );
  assert.equal(
    botFilter.classifyCrawlerUserAgent("Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)").category,
    "official",
  );

  // Unofficial crawlers / headless / scripts
  assert.deepEqual(
    botFilter.classifyCrawlerUserAgent("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/161.0.0.0 Safari/537.36"),
    { isCrawler: true, category: "unofficial", name: "无头浏览器 (Headless)", group: "无头浏览器" },
  );
  assert.equal(
    botFilter.classifyCrawlerUserAgent("Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; KeenableBot/1.0; +https://keenable.ai/bot)").category,
    "unofficial",
  );
  assert.equal(
    botFilter.classifyCrawlerUserAgent("tphotobot/0.1 (+https://crawler.estidraft.com/bot)").name,
    "非官方 · tphotobot",
  );
  assert.equal(
    botFilter.classifyCrawlerUserAgent("Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)").name,
    "SEO · SemrushBot",
  );
  assert.equal(botFilter.classifyCrawlerUserAgent("curl/8.22.0").name, "脚本 · curl");
  assert.equal(botFilter.classifyCrawlerUserAgent("python-requests/2.34.2").name, "脚本 · Python");
  assert.equal(botFilter.classifyCrawlerUserAgent("MyBrandCustomSpider/1.0").name, "非官方 · MyBrandCustomSpider");
  assert.equal(botFilter.isDistributionApiPath("/shared/commodity/items"), true);
  assert.equal(botFilter.isDistributionApiPath("/api/v1/user/assets"), true);
  assert.equal(botFilter.isDistributionApiPath("/products/gift-cards"), false);
});

test("nginx-traffic-metrics aggregates distribution & crawler logs cleanly with IP masking and gz support", () => {
  const now = new Date("2027-01-01T18:00:00+08:00");
  const lines = [
    // Distribution shared (must NOT be counted as crawler)
    '2402:1f00:8001:2116::600 - - [01/Jan/2027:17:43:54 +0800] "POST /shared/commodity/items HTTP/2.0" 200 943482 "-" "GuzzleHttp/7"',
    '2402:1f00:8001:2116::600 - - [01/Jan/2027:17:45:00 +0800] "POST /shared/commodity/item HTTP/2.0" 200 1234 "-" "GuzzleHttp/7"',
    // Distribution api/v1 with merchant label
    '135.136.27.9 - - [01/Jan/2027:17:50:10 +0800] "GET /api/v1/user/assets HTTP/2.0" 200 500 "-" "Go-http-client/2.0"',
    // Official crawlers
    '66.249.66.1 - - [01/Jan/2027:17:12:00 +0800] "GET /products/gift-cards HTTP/2.0" 200 10000 "-" "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"',
    '157.55.39.1 - - [01/Jan/2027:17:15:00 +0800] "GET / HTTP/2.0" 200 10000 "-" "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)"',
    '173.252.95.1 - - [01/Jan/2027:17:20:00 +0800] "GET / HTTP/2.0" 200 10000 "-" "meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)"',
    // Unofficial crawlers
    '1.2.3.4 - - [01/Jan/2027:17:22:00 +0800] "GET / HTTP/2.0" 200 10000 "-" "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/161.0.0.0 Safari/537.36"',
    '5.6.7.8 - - [01/Jan/2027:17:25:00 +0800] "GET / HTTP/2.0" 200 10000 "-" "tphotobot/0.1 (+https://crawler.estidraft.com/bot)"',
    // Normal human browser (MUST NOT enter distribution or crawler)
    '2a0c:2cc6:312f:e91e:b678:ebf1:ef6d:c3c - - [01/Jan/2027:17:43:52 +0800] "GET /products/gift-cards HTTP/2.0" 200 11725 "-" "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36"',
  ];

  const ipLabelMap = new Map([["135.136.27.9", "商户 APP_DEMO"]]);
  const agg = trafficMetrics.aggregateNginxLogLines(lines, { now, retentionDays: 14, ipLabelMap });
  const h17 = agg.hourlyToday[17];

  assert.equal(h17.distribution.total, 3);
  assert.equal(h17.distribution.shared, 2);
  assert.equal(h17.distribution.apiV1, 1);
  assert.equal(h17.distribution.topSources[0].label, "2402:1f00:...:600");
  assert.equal(h17.distribution.topSources[1].label, "商户 APP_DEMO (135.136.*.9)");

  assert.equal(h17.crawler.total, 5);
  assert.equal(h17.crawler.officialTotal, 3);
  assert.equal(h17.crawler.unofficialTotal, 2);
  assert.equal(h17.crawler.officialItems.length, 3);
  assert.equal(h17.crawler.unofficialItems.length, 2);

  // Real filesystem test with plain + .gz rotated log
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jianlian-traffic-test-"));
  try {
    const basePath = path.join(tmpDir, "jianlian-shop.access.log");
    fs.writeFileSync(basePath, `${lines.join("\n")}\n`, "utf8");
    const olderLine =
      '10.20.30.40 - - [30/Dec/2026:10:00:00 +0800] "GET / HTTP/2.0" 200 100 "-" "Mozilla/5.0 (compatible; Googlebot/2.1)"\n';
    fs.writeFileSync(`${basePath}.2.gz`, zlib.gzipSync(olderLine));

    const loaded = trafficMetrics.loadNginxTrafficMetrics({ basePath, now, retentionDays: 14, ipLabelMap });
    assert.equal(loaded.available, true);
    assert.equal(loaded.unavailableReason, null);
    const dec30 = loaded.daily.find((row) => row.day === "2026-12-30");
    assert.equal(dec30.crawler.officialTotal, 1);
    const jan01 = loaded.daily.find((row) => row.day === "2027-01-01");
    assert.equal(jan01.distribution.total, 3);
    assert.equal(jan01.crawler.total, 5);

    // Missing log degrades gracefully
    const missing = trafficMetrics.loadNginxTrafficMetrics({
      basePath: path.join(tmpDir, "non-existent.log"),
      now,
      retentionDays: 14,
    });
    assert.equal(missing.available, false);
    assert.match(missing.unavailableReason, /未检测到 Nginx 访问日志/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("page-view route uses shared bot-filter and blocks distribution API paths", () => {
  const routeSource = fs.readFileSync(
    path.join(rootDir, "app/api/analytics/page-view/route.ts"),
    "utf8",
  );
  assert.match(routeSource, /isNonHumanVisitorUserAgent/);
  assert.match(routeSource, /isDistributionApiPath/);
  assert.match(routeSource, /reason:\s*"distribution_api"/);
});
