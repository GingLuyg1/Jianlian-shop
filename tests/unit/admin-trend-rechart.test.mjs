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
