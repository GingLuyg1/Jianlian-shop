import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const chartPath = path.join(
  process.cwd(),
  "components/admin/dashboard/AdminTrendRechart.tsx",
);
const source = fs.readFileSync(chartPath, "utf8");

test("AdminTrendRechart uses monotonic smooth curves with gradient area fill", () => {
  assert.match(source, /smooth:\s*0\.42/);
  assert.match(source, /smoothMonotone:\s*"x"/);
  assert.match(source, /cap:\s*"round"/);
  assert.match(source, /join:\s*"round"/);
  assert.match(source, /areaStyle:\s*\{[\s\S]*type:\s*"linear"/);
  assert.match(source, /focus:\s*"series"/);
  assert.match(source, /blur:\s*\{/);
});

test("AdminTrendRechart fixes ECharts dashed splitLine and clamps yAxis minimum to 0", () => {
  assert.doesNotMatch(source, /strokeDasharray/);
  assert.match(source, /splitLine:\s*\{\s*lineStyle:\s*\{\s*type:\s*\[3,\s*4\]/);
  assert.match(source, /name:\s*"金额 \(元\)"[\s\S]*?min:\s*0/);
  assert.match(source, /name:\s*"数量 \/ %"[\s\S]*?min:\s*0/);
});

test("AdminTrendRechart preserves accessible markup and escapes tooltip HTML", () => {
  assert.match(source, /data-testid="dashboard-echarts"/);
  assert.match(source, /aria-label="经营趋势曲线图"/);
  assert.match(source, /aria-label="经营趋势指标"/);
  assert.match(source, /colorBySeriesName\.get\(name\)/);
  assert.match(source, /escapeHtml\(/);
  assert.match(source, /prefers-reduced-motion: reduce/);
});

test("AdminTrendRechart assigns distinct high-contrast colors across all 10 metrics", () => {
  const colorMatches = Array.from(source.matchAll(/key:\s*"([^"]+)",\s*label:[^}]+color:\s*"(#[0-9a-fA-F]{6})"/g));
  assert.equal(colorMatches.length, 10);
  const byKey = Object.fromEntries(colorMatches.map((m) => [m[1], m[2].toLowerCase()]));
  assert.equal(new Set(Object.values(byKey)).size, 10, "all 10 series colors must be unique");
  // Default 5 active series must span 5 clearly separated hue families (blue / purple / rose / orange / emerald)
  assert.equal(byKey.payAmount, "#2563eb");
  assert.equal(byKey.orderCount, "#8b5cf6");
  assert.equal(byKey.paidOrderCount, "#e11d48");
  assert.equal(byKey.visitors, "#f97316");
  assert.equal(byKey.views, "#10b981");
});
