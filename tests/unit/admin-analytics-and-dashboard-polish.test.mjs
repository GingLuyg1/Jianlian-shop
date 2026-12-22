import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { buildSync } from "esbuild";

const ROOT = process.cwd();
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

async function loadTs(relPath) {
  const code = buildSync({
    entryPoints: [path.join(ROOT, relPath)],
    bundle: true,
    write: false,
    platform: "node",
    format: "esm",
  }).outputFiles[0].text;
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
}

const presentation = await loadTs("lib/analytics/behavior-presentation.ts");
const { report } = await loadTs("lib/analytics/report.ts");
const health = await loadTs("lib/admin/dashboard-health.ts");

test("translateBehaviorPath maps all core storefront routes to plain Chinese labels", () => {
  const cases = [
    ["/", "网站首页"],
    ["/products/:id", "商品详情页"],
    ["/products/ai-membership", "AI 会员充值频道"],
    ["/products/sim-cards", "国际 SIM 卡频道"],
    ["/tutorials", "使用教程"],
    ["/products/digital-accounts", "数字/社媒账号频道"],
    ["/products/gift-cards", "礼品卡频道"],
    ["/products/all", "全部商品列表"],
    ["/temp-phone", "全球接码"],
    ["/api-otp", "API 接码"],
    ["/login", "用户登录页"],
    ["/account", "个人中心"],
    ["/orders", "我的订单页"],
    ["/en/products/chatgpt-plus?ref=home", "商品详情页"],
    ["/tutorials/sim-activation", "教程详情页"],
  ];

  for (const [raw, expected] of cases) {
    const res = presentation.translateBehaviorPath(raw);
    assert.equal(res.label, expected, `expected ${raw} -> ${expected}, got ${res.label}`);
    assert.equal(res.rawPath, raw);
  }

  assert.equal(
    presentation.translateBehaviorPathSequence("/ → /products/ai-membership → /products/:id"),
    "网站首页 → AI 会员充值频道 → 商品详情页",
  );
});

test("collapseSessionTimeline merges burst show impressions while keeping real navigation and interactions intact", () => {
  const base = Date.parse("2026-12-21T14:00:00.000Z");
  const events = [
    { ts: base, time: "2026-12-21 22:00:00", k: "page", path: "/products/digital-accounts" },
    ...Array.from({ length: 18 }, (_, idx) => ({
      ts: base + 200 + idx * 40,
      time: "2026-12-21 22:00:00",
      k: "show",
      title: `商品 ${idx + 1}`,
    })),
    { ts: base + 4000, time: "2026-12-21 22:00:04", k: "click", title: "商品 1" },
    { ts: base + 5000, time: "2026-12-21 22:00:05", k: "page", path: "/products/:id" },
    { ts: base + 5500, time: "2026-12-21 22:00:05", k: "detail", title: "商品 1" },
    // Single isolated show later should stay a regular event row
    { ts: base + 12000, time: "2026-12-21 22:00:12", k: "show", title: "推荐商品 A" },
  ];

  const collapsed = presentation.collapseSessionTimeline(events);
  assert.equal(collapsed.length, 6);
  assert.equal(collapsed[0].type, "page");
  assert.equal(collapsed[0].pathLabel, "数字/社媒账号频道");

  assert.equal(collapsed[1].type, "show_batch");
  assert.equal(collapsed[1].count, 18);
  assert.equal(collapsed[1].uniqueProductCount, 18);
  assert.match(collapsed[1].summary, /曝光 18 款商品/);
  assert.equal(collapsed[1].items.length, 18);

  assert.equal(collapsed[2].type, "event");
  assert.equal(collapsed[2].label, "点击商品");
  assert.equal(collapsed[3].type, "page");
  assert.equal(collapsed[3].pathLabel, "商品详情页");
  assert.equal(collapsed[4].type, "event");
  assert.equal(collapsed[4].label, "查看详情");
  assert.equal(collapsed[5].type, "event");
  assert.equal(collapsed[5].k, "show");
});

test("classifySessionAnomaly excludes bulk product show bursts and detects genuine bot/scraper patterns", () => {
  const base = Date.parse("2026-12-21T14:00:00.000Z");

  // 1. Normal shopper triggering 30 list impressions in 1 second must NEVER be flagged
  const normalShopper = [
    { ts: base, k: "page", path: "/products/all" },
    ...Array.from({ length: 30 }, (_, i) => ({ ts: base + i * 25, k: "show" })),
    { ts: base + 4000, k: "click" },
    { ts: base + 5000, k: "page", path: "/products/:id" },
    { ts: base + 5200, k: "detail" },
  ];
  const normalResult = presentation.classifySessionAnomaly(normalShopper);
  assert.equal(normalResult.level, "normal");
  assert.equal(normalResult.flagged, false);
  assert.equal(normalResult.metrics.showCount, 30);

  // 2. High-frequency page-burst script (9 page views in 6 seconds)
  const burstScript = Array.from({ length: 9 }, (_, i) => ({
    ts: base + i * 700,
    k: "page",
    path: i % 2 === 0 ? "/products/all" : "/products/ai-membership",
  }));
  const burstResult = presentation.classifySessionAnomaly(burstScript);
  assert.equal(burstResult.level, "high_risk");
  assert.equal(burstResult.flagged, true);
  assert.ok(burstResult.reasons.some((r) => r.includes("10 秒内高频切页")));

  // 3. Site-wide path crawler (9 distinct paths in 45s with zero product interactions)
  const crawlerPaths = [
    "/",
    "/products/all",
    "/products/ai-membership",
    "/products/sim-cards",
    "/products/digital-accounts",
    "/products/gift-cards",
    "/temp-phone",
    "/api-otp",
    "/tutorials",
  ];
  const crawlerEvents = crawlerPaths.map((p, i) => ({
    ts: base + i * 5000,
    k: "page",
    path: p,
  }));
  const crawlerResult = presentation.classifySessionAnomaly(crawlerEvents);
  assert.equal(crawlerResult.level, "high_risk");
  assert.equal(crawlerResult.flagged, true);
  assert.ok(crawlerResult.reasons.some((r) => r.includes("遍历 9 个不同路径")));
});

test("report computes dailySources/dailyDevices, supports anomaly filtering, and stays fast on 30,000-row 30-day windows", () => {
  const startMs = Date.parse("2026-11-22T00:00:00.000Z");
  const endMs = Date.parse("2026-12-22T00:00:00.000Z");
  const rows = [];

  // 600 sessions across 30 days (~24,000+ rows including burst impressions)
  for (let s = 0; s < 600; s += 1) {
    const dayOffset = s % 30;
    const baseTs = startMs + dayOffset * 86_400_000 + (s % 100) * 60_000;
    const visitor = `anon:v${s}`;
    const session = `s${s}`;
    const device = s % 3 === 0 ? "桌面" : s % 3 === 1 ? "手机" : "平板";
    const ref = s % 4 === 0 ? "www.google.com" : "";

    if (s === 0) {
      // Inject 1 genuine burst crawler session
      for (let p = 0; p < 10; p += 1) {
        rows.push({
          t: new Date(baseTs + p * 600).toISOString(),
          v: visitor,
          s: session,
          k: "page",
          path: p === 0 ? "/" : `/products/p${p}`,
          device,
          ref,
        });
      }
      continue;
    }

    rows.push({
      t: new Date(baseTs).toISOString(),
      v: visitor,
      s: session,
      k: "page",
      path: "/products/ai-membership",
      device,
      ref,
    });
    // 15 burst impressions in same second
    for (let j = 0; j < 15; j += 1) {
      rows.push({
        t: new Date(baseTs + 100 + j * 20).toISOString(),
        v: visitor,
        s: session,
        k: "show",
        product: `prod-${j % 5}`,
        title: `AI 商品 ${j % 5}`,
        category: "AI 会员",
      });
    }
    if (s % 5 === 0) {
      rows.push({
        t: new Date(baseTs + 5000).toISOString(),
        v: visitor,
        s: session,
        k: "detail",
        product: "prod-0",
        title: "AI 商品 0",
        category: "AI 会员",
      });
      rows.push({
        t: new Date(baseTs + 8000).toISOString(),
        v: visitor,
        s: session,
        k: "buy",
        product: "prod-0",
        title: "AI 商品 0",
        category: "AI 会员",
        sku: "1M",
        sku_id: "sku-1",
      });
    }
  }

  const t0 = performance.now();
  const full = report(rows, new URLSearchParams(), endMs);
  const elapsedMs = performance.now() - t0;

  assert.ok(elapsedMs < 1500, `30-day report computation took too long: ${elapsedMs.toFixed(1)}ms`);
  assert.equal(full.details.length, 25);
  assert.equal(full.anomalySummary.total, 600);
  assert.equal(full.anomalySummary.flagged, 1);
  assert.equal(full.anomalySummary.highRisk, 1);
  assert.ok(Object.keys(full.dailySources).length >= 28);
  assert.ok(Object.keys(full.dailyDevices).length >= 28);

  const flaggedOnly = report(rows, new URLSearchParams("anomaly=flagged"), endMs);
  assert.equal(flaggedOnly.total, 1);
  assert.equal(flaggedOnly.details.length, 1);
  assert.equal(flaggedOnly.details[0].anomaly.level, "high_risk");
});

test("dashboard health cache TTL and refresh scheduling prevent false stale status on series-backed checks", () => {
  assert.ok(
    health.DASHBOARD_SERIES_CACHE_TTL_MS < health.DASHBOARD_STALE_AFTER_MS,
    "series cache TTL must remain strictly lower than the 3-minute stale boundary",
  );
  assert.equal(health.DASHBOARD_STALE_AFTER_MS, 180_000);
  assert.equal(health.DASHBOARD_SERIES_CACHE_TTL_MS, 90_000);

  const now = Date.parse("2026-12-21T15:00:00.000Z");

  // Case 1: Fresh probe (5s old) schedules next refresh before stale boundary
  const freshRows = [
    { label: "自动发货异常检查", value: "正常", checkedAt: new Date(now - 5_000).toISOString(), lastSuccessAt: new Date(now - 5_000).toISOString() },
    { label: "看板数据刷新", value: "正常", checkedAt: new Date(now - 5_000).toISOString(), lastSuccessAt: new Date(now - 5_000).toISOString() },
  ];
  const freshSchedule = health.computeNextDashboardRefreshDelayMs(freshRows, now);
  assert.ok(freshSchedule.delayMs <= 110_000);
  assert.ok(5_000 + freshSchedule.delayMs < health.DASHBOARD_STALE_AFTER_MS);
  assert.equal(freshSchedule.forceFresh, true);

  // Case 2: Page opened hitting an 80s-old cached series probe must schedule refresh early enough (< 180s)
  const cachedRows = [
    { label: "自动发货异常检查", value: "正常", checkedAt: new Date(now - 80_000).toISOString(), lastSuccessAt: new Date(now - 80_000).toISOString() },
    { label: "看板数据刷新", value: "正常", checkedAt: new Date(now - 80_000).toISOString(), lastSuccessAt: new Date(now - 80_000).toISOString() },
    { label: "数据库连接", value: "正常", checkedAt: new Date(now - 1_000).toISOString(), lastSuccessAt: new Date(now - 1_000).toISOString() },
  ];
  const cachedSchedule = health.computeNextDashboardRefreshDelayMs(cachedRows, now);
  assert.equal(cachedSchedule.delayMs, 65_000);
  assert.ok(80_000 + cachedSchedule.delayMs < health.DASHBOARD_STALE_AFTER_MS);
  assert.equal(cachedSchedule.forceFresh, true);

  // Source contract: series route must use DASHBOARD_SERIES_CACHE_TTL_MS (not 300_000)
  const seriesRoute = read("app/api/admin/dashboard/series/route.ts");
  assert.match(seriesRoute, /ttlMs:\s*DASHBOARD_SERIES_CACHE_TTL_MS/);
  assert.doesNotMatch(seriesRoute, /ttlMs:\s*300_000/);
});

test("dashboard product sales removes internal vertical scroll and behavior charts remove heavy grey axisPointer shadow", () => {
  const css = read("app/admin/dashboard-v21.css");
  const sections = read("components/admin/dashboard/AdminDashboardSections.tsx");
  const charts = read("components/admin/behavior/BehaviorCharts.tsx");
  const behaviorPage = read("app/admin/behavior/page.tsx");
  const behaviorRoute = read("app/api/admin/behavior/route.ts");
  const pkg = JSON.parse(read("package.json"));

  // Next.js security patch 15.5.31 (not 16.x)
  assert.equal(pkg.dependencies.next, "^15.5.31");
  assert.equal(pkg.devDependencies["eslint-config-next"], "^15.5.31");

  // Dashboard product sales table has no contain:size or internal vertical overflow-auto
  assert.doesNotMatch(css, /dashboard-sales-grid\s*>\s*\.dashboard-panel[^}]*contain:\s*size/);
  assert.match(sections, /id="product-sales"/);
  assert.match(sections, /href="\/admin\/behavior\?tab=products"/);
  assert.match(sections, /className="w-full overflow-x-auto"/);

  // Behavior charts remove opaque grey shadow and fuse source/device breakdown into trend chart
  assert.doesNotMatch(charts, /axisPointer:\s*\{\s*type:\s*"shadow"\s*\}/);
  assert.match(charts, /rgba\(148,\s*163,\s*184,\s*0\.06\)/);
  assert.match(charts, /按外部来源/);
  assert.match(charts, /按设备类型/);
  assert.match(charts, /当日外部来源构成/);
  assert.match(charts, /当日设备类型分布/);

  // Behavior page links back to dashboard unified product sales & exposes anomaly filter + collapsed impressions
  assert.match(behaviorPage, /href="\/admin#product-sales"/);
  assert.match(behaviorPage, /translateBehaviorPath/);
  assert.match(behaviorPage, /疑似脚本\/爬虫/);
  assert.match(behaviorPage, /列表曝光已折叠/);

  // Behavior API caches 30-day window & report computations with refresh bypass
  assert.match(behaviorRoute, /behaviorWindowCache/);
  assert.match(behaviorRoute, /behaviorReportCache/);
  assert.match(behaviorRoute, /f\.get\("refresh"\)\s*===\s*"1"/);
  assert.match(behaviorRoute, /encodeURIComponent\(f\.get\(k\)\s*\|\|\s*""\)/);
});

test("P1 regressions: consumed refreshToken semantics, non-deadlocking dashboard refresh timer, SSR hydration-safe tab init, and invalid timestamp guard", () => {
  const behaviorPage = read("app/admin/behavior/page.tsx");
  const dashboardHook = read("hooks/admin/useAdminDashboard.ts");

  // P1-1: refreshToken must be consumed via ref rather than sticky refreshToken > 0
  assert.match(behaviorPage, /lastHandledRefreshTokenRef\s*=\s*useRef\(0\)/);
  assert.match(behaviorPage, /refreshToken !== lastHandledRefreshTokenRef\.current/);
  assert.doesNotMatch(behaviorPage, /isManualRefresh\s*=\s*refreshToken\s*>\s*0/);

  // P1-2: default minDelayMs >= 25_000 (strictly above 20s cooldown) and timer reschedules instead of dropping
  const now = Date.parse("2026-12-21T15:00:00.000Z");
  const nearlyStaleRows = [
    {
      label: "自动发货异常检查",
      value: "正常",
      checkedAt: new Date(now - 170_000).toISOString(),
      lastSuccessAt: new Date(now - 170_000).toISOString(),
    },
  ];
  const minSchedule = health.computeNextDashboardRefreshDelayMs(nearlyStaleRows, now);
  assert.ok(minSchedule.delayMs >= 25_000, `expected minDelayMs >= 25000, got ${minSchedule.delayMs}`);
  assert.equal(minSchedule.forceFresh, true);
  assert.match(dashboardHook, /if \(fromVisibility\) return;/);
  assert.match(dashboardHook, /window\.setTimeout\(\(\) => refresh\(false\)/);

  // P1-3: tab initializes deterministically to 0 on SSR/client first frame and syncs ?tab= inside useEffect
  assert.match(behaviorPage, /useState<number>\(0\)/);
  assert.doesNotMatch(behaviorPage, /useState<number>\(resolveInitialTab\)/);
  assert.match(behaviorPage, /useEffect\(\(\) => \{\s*const initial = resolveInitialTab\(\);/);

  // P2-2: invalid timestamps must not inflate distinctPaths into false crawler flags
  const invalidTsEvents = Array.from({ length: 10 }, (_, idx) => ({
    ts: Number.NaN,
    k: "page",
    path: `/products/p${idx}`,
  }));
  const invalidResult = presentation.classifySessionAnomaly(invalidTsEvents);
  assert.equal(invalidResult.level, "normal");
  assert.equal(invalidResult.flagged, false);
  assert.equal(invalidResult.metrics.distinctPaths, 0);
});
