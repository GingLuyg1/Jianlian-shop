import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("[SEARCH-NAV-1] global-search batch-loads order_items and outputs itemSummary with product name and quantity", () => {
  const src = read("lib/admin/global-search.ts");
  assert.match(src, /itemSummary\?: string \| null;/);
  assert.match(src, /orderItemSummaryMap/);
  assert.match(src, /\.select\("order_id,product_name,sku_title,quantity"\)/);
  assert.match(src, /\.in\("order_id",\s*mergedOrderIds\)/);
  assert.match(src, /\$\{first\.name\} ×\$\{first\.qty\}/);
  assert.match(src, /等 \$\{list\.length\} 项（共 \$\{totalQty\} 件）/);
});

test("[SEARCH-NAV-2] AdminGlobalSearch disables prefetch flood, shows itemSummary for orders, and navigates safely", () => {
  const src = read("components/admin/AdminGlobalSearch.tsx");
  assert.match(src, /prefetch=\{false\}/);
  assert.match(src, /result\.group === "orders" && result\.itemSummary/);
  assert.match(src, /dispatchAdminNavStart\(href\)/);
  assert.match(src, /event\.metaKey \|\| event\.ctrlKey \|\| event\.shiftKey \|\| event\.altKey \|\| event\.button !== 0/);
  assert.match(src, /event\.preventDefault\(\);\s*navigateToResult\(result\.href\);/);
});

test("[SEARCH-NAV-3] AdminLayout mounts progress bar and AdminSidebar provides instant pendingHref feedback with prefetch=false", () => {
  const layout = read("components/admin/AdminLayout.tsx");
  assert.match(layout, /<AdminRouteProgressBar \/>/);

  const bar = read("components/admin/AdminRouteProgressBar.tsx");
  assert.match(bar, /SAFETY_RESET_MS = 8000/);
  assert.match(bar, /ADMIN_NAV_START_EVENT/);

  const sidebar = read("components/admin/AdminSidebar.tsx");
  assert.match(sidebar, /const \[pendingHref, setPendingHref\] = useState<string \| null>\(null\)/);
  assert.match(sidebar, /dispatchAdminNavStart\(href\)/);
  assert.doesNotMatch(sidebar, /prefetch=\{true\}/);
});

test("[SEARCH-NAV-4] admin users page synchronizes debouncedSearch with incoming URL searchParams without stale overwrite", () => {
  const src = read("app/admin/users/page.tsx");
  assert.match(src, /lastSearchParamsRef = useRef<string>\(initial\.toString\(\)\)/);
  assert.match(src, /setDebouncedSearch\(nextSearch\)/);
  assert.match(src, /if \(lastSearchParamsRef\.current !== queryString\)/);
});
