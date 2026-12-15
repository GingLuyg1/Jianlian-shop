import test from "node:test";
import assert from "node:assert/strict";

import {
  collectSupplierIdsFromProductsAndSkus,
  computeSimcardhomeStockSyncPlan,
  evaluateStockScan,
  fetchSimcardhomeStocks,
  formatSimcardhomeErrorHtml,
  formatSimcardhomeStockReportHtml,
  parseCliArgs,
  resolveSimcardhomeOnlineStatus,
  selectProductsForScan,
} from "../../scripts/ops/monitor-simcardhome-stock.mjs";

test("parseCliArgs parses defaults and low-stock flags safely", () => {
  const def = parseCliArgs([]);
  assert.equal(def.scope, "all");
  assert.equal(def.criticalThreshold, 3);
  assert.equal(def.lowStockThreshold, 10);
  assert.equal(def.dryRun, false);
  assert.equal(def.applyStock, false);
  assert.equal(def.notifyOnlyOnAlert, false);

  const low = parseCliArgs([
    "--scope=low-stock",
    "--low-stock-threshold=10",
    "--critical-threshold=3",
    "--dry-run",
    "--notify-only-on-alert",
  ]);
  assert.equal(low.scope, "low-stock");
  assert.equal(low.lowStockThreshold, 10);
  assert.equal(low.criticalThreshold, 3);
  assert.equal(low.dryRun, true);
  assert.equal(low.notifyOnlyOnAlert, true);

  assert.throws(() => parseCliArgs(["--scope=invalid"]), /Unsupported --scope/);
});

test("selectProductsForScan filters by supplier_source and low-stock scope", () => {
  const sample = [
    { id: "1", slug: "giffgaff-sim-blank", name: "老卡", stock: 2, status: "active", metadata: { subcategory: "Sim卡" } },
    { id: "2", slug: "sch-10-sim", name: "库存足", stock: 50, status: "active", metadata: { supplier_source: "simcardhome", supplier_product_id: 10 } },
    { id: "3", slug: "sch-11-sim", name: "低库存", stock: 8, status: "active", metadata: { supplier_source: "simcardhome", supplier_product_id: 11 } },
    { id: "4", slug: "sch-12-sim", name: "已下架", stock: 0, status: "inactive", metadata: { supplier_source: "simcardhome", supplier_product_id: 12 } },
  ];

  const all = selectProductsForScan(sample, { scope: "all", lowStockThreshold: 10 });
  assert.deepEqual(all.map((p) => p.id), ["2", "3", "4"]);

  const lowOnly = selectProductsForScan(sample, { scope: "low-stock", lowStockThreshold: 10 });
  assert.deepEqual(lowOnly.map((p) => p.id), ["3", "4"]);
});

test("fetchSimcardhomeStocks batches unique IDs and fails closed on upstream error", async () => {
  const requestedUrls = [];
  const mockFetch = async (url) => {
    requestedUrls.push(String(url));
    if (String(url).includes("ids=1,2")) {
      return new Response(
        JSON.stringify({
          data: [
            { id: 1, gd_name: "卡1", in_stock: 2, has_specs: false },
            { id: 2, gd_name: "卡2", in_stock: -1, has_specs: false },
          ],
        }),
        { status: 200 }
      );
    }
    return new Response(
      JSON.stringify({
        data: [{ id: 3, gd_name: "卡3", in_stock: 7, has_specs: true }],
      }),
      { status: 200 }
    );
  };

  const result = await fetchSimcardhomeStocks([3, 1, 2, 1], {
    batchSize: 2,
    batchDelayMs: 0,
    fetchImpl: mockFetch,
  });

  assert.equal(result.batches, 2);
  assert.equal(requestedUrls.length, 2);
  assert.equal(result.byId.get(1)?.inStock, 2);
  assert.equal(result.byId.get(2)?.inStock, -1);
  assert.equal(result.byId.get(3)?.inStock, 7);

  // Fail closed on HTTP 503 or non-JSON Cloudflare HTML challenge
  await assert.rejects(
    () =>
      fetchSimcardhomeStocks([1], {
        fetchImpl: async () => new Response("<html>Just a moment...</html>", { status: 403 }),
      }),
    /HTTP 403/
  );
  await assert.rejects(
    () =>
      fetchSimcardhomeStocks([1], {
        fetchImpl: async () => new Response("<html>Challenge</html>", { status: 200 }),
      }),
    /non-JSON/
  );
});

test("evaluateStockScan classifies critical, low, restocked, missing, and unlimited (-1) items", () => {
  const products = [
    { id: "p1", slug: "sch-1-sim", name: "缺货卡 (Sim·顺丰到付)", stock: 10, status: "active", has_skus: false, metadata: { supplier_source: "simcardhome", supplier_product_id: 1 } },
    { id: "p2", slug: "sch-2-sim", name: "低库存卡 (Sim·顺丰到付)", stock: 15, status: "active", has_skus: false, metadata: { supplier_source: "simcardhome", supplier_product_id: 2 } },
    { id: "p3", slug: "sch-3-sim", name: "不限库存卡 (Sim·顺丰到付)", stock: 99, status: "active", has_skus: false, metadata: { supplier_source: "simcardhome", supplier_product_id: 3 } },
    { id: "p4", slug: "sch-4-sim", name: "已补货卡 (Sim·顺丰到付)", stock: 0, status: "inactive", has_skus: false, metadata: { supplier_source: "simcardhome", supplier_product_id: 4 } },
    { id: "p5", slug: "sch-5-sim", name: "原站消失卡 (Sim·顺丰到付)", stock: 20, status: "active", has_skus: false, metadata: { supplier_source: "simcardhome", supplier_product_id: 5 } },
    { id: "p6", slug: "sch-6-sim", name: "充足卡 (Sim·顺丰到付)", stock: 80, status: "active", has_skus: false, metadata: { supplier_source: "simcardhome", supplier_product_id: 6 } },
  ];

  const upstream = new Map([
    [1, { id: 1, inStock: 2, hasSpecs: false, name: "缺货卡" }],
    [2, { id: 2, inStock: 6, hasSpecs: false, name: "低库存卡" }],
    [3, { id: 3, inStock: -1, hasSpecs: false, name: "不限库存卡" }],
    [4, { id: 4, inStock: 25, hasSpecs: false, name: "已补货卡" }],
    [6, { id: 6, inStock: 50, hasSpecs: false, name: "充足卡" }],
  ]);

  const ev = evaluateStockScan(products, upstream, { criticalThreshold: 3, lowStockThreshold: 10 });
  assert.equal(ev.critical.length, 1);
  assert.equal(ev.critical[0].supplierId, 1);
  assert.equal(ev.low.length, 1);
  assert.equal(ev.low[0].supplierId, 2);
  assert.equal(ev.restocked.length, 1);
  assert.equal(ev.restocked[0].supplierId, 4);
  assert.equal(ev.missing.length, 1);
  assert.equal(ev.missing[0].supplierId, 5);
  assert.equal(ev.healthyCount, 2); // id 3 (-1) + id 6 (50)
  assert.equal(ev.hasAlerts, true);

  const html = formatSimcardhomeStockReportHtml({
    siteName: "Jianlian <Shop>",
    scope: "all",
    criticalThreshold: 3,
    lowStockThreshold: 10,
    evaluation: ev,
    now: new Date("2026-12-06T00:00:00Z"),
  });

  assert.match(html, /Jianlian &lt;Shop&gt;/);
  assert.match(html, /需下架 \/ 库存不足/);
  assert.match(html, /低库存预警/);
  assert.match(html, /上游已补货/);
  assert.match(html, /原站未返回/);
  assert.match(html, /只读巡检/);

  const errHtml = formatSimcardhomeErrorHtml({
    siteName: "Jianlian",
    errorMessage: "SIMCardHome HTTP 403 <blocked>",
    now: new Date("2026-12-06T00:00:00Z"),
  });
  assert.match(errHtml, /fail-closed/);
  assert.match(errHtml, /&lt;blocked&gt;/);
});

test("selectProductsForScan skips retired merged shells while keeping standalone inactive products", () => {
  const sample = [
    { id: "1", slug: "sch-41-sim", name: "鸭聊佳系列", stock: 100, status: "active", has_skus: true, metadata: { supplier_source: "simcardhome", supplier_product_id: 41 } },
    { id: "2", slug: "sch-45-sim", name: "已合并旧壳", stock: 0, status: "inactive", metadata: { supplier_source: "simcardhome", supplier_product_id: 45, merged_into_product_id: "1" } },
    { id: "3", slug: "sch-99-sim", name: "独立停售卡", stock: 0, status: "inactive", metadata: { supplier_source: "simcardhome", supplier_product_id: 99 } },
  ];

  const all = selectProductsForScan(sample, { scope: "all", lowStockThreshold: 10 });
  assert.deepEqual(all.map((p) => p.id), ["1", "3"]);
});

test("multi-SKU merged SIM products collect SKU supplier IDs, evaluate per-SKU alerts, and roll up parent stock/status safely", () => {
  const products = [
    {
      id: "p-ylj",
      slug: "sch-41-sim",
      name: "鸭聊佳 香港数据卡（多规格可选） · 到付",
      stock: 150,
      status: "active",
      has_skus: true,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 41 },
    },
    {
      id: "p-draft",
      slug: "sch-999-sim",
      name: "草稿卡",
      stock: 0,
      status: "draft",
      has_skus: false,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 999 },
    },
  ];

  const skusByProductId = new Map([
    [
      "p-ylj",
      [
        { id: "s41", product_id: "p-ylj", sku_code: "sch-41-sim", sku_title: "15GB / 90天", stock: 50, status: "active", metadata: { supplier_product_id: 41 } },
        { id: "s45", product_id: "p-ylj", sku_code: "sch-45-sim", sku_title: "15GB / 365天", stock: 50, status: "active", metadata: { supplier_product_id: 45 } },
        { id: "s236", product_id: "p-ylj", sku_code: "sch-236-sim", sku_title: "100GB / 365天 大湾区", stock: 0, status: "sold_out", metadata: { supplier_product_id: 236 } },
        { id: "s-off", product_id: "p-ylj", sku_code: "sch-998-sim", sku_title: "人工停售规格", stock: 0, status: "inactive", metadata: { supplier_product_id: 998 } },
      ],
    ],
  ]);

  const ids = collectSupplierIdsFromProductsAndSkus(products, skusByProductId);
  assert.deepEqual(ids, [41, 45, 236, 999]); // 998 skipped because SKU is inactive

  const upstream = new Map([
    [41, { id: 41, inStock: 1, hasSpecs: false, name: "鸭聊佳15G/90" }], // critical (<3) -> 0 & sold_out
    [45, { id: 45, inStock: 80, hasSpecs: false, name: "鸭聊佳15G/365" }], // healthy
    [236, { id: 236, inStock: 100, hasSpecs: false, name: "鸭聊佳100G大湾区" }], // restocked -> 100 & active
    [999, { id: 999, inStock: 50, hasSpecs: false, name: "草稿卡" }], // draft protected
  ]);

  const ev = evaluateStockScan(products, upstream, { criticalThreshold: 3, lowStockThreshold: 10 }, skusByProductId);
  assert.equal(ev.critical.length, 1);
  assert.equal(ev.critical[0].supplierId, 41);
  assert.match(ev.critical[0].name, /15GB \/ 90天/);
  assert.equal(ev.restocked.length, 2); // s236 + p-draft
  assert.equal(ev.healthyCount, 1); // s45
  assert.equal(ev.uniqueUpstreamIdsCount, 4);

  const plan = computeSimcardhomeStockSyncPlan(products, upstream, 3, skusByProductId, "2026-12-15T14:00:00.000Z");
  assert.equal(plan.skuUpdates.length, 3);
  const bySkuId = new Map(plan.skuUpdates.map((u) => [u.id, u]));
  assert.equal(bySkuId.get("s41")?.stock, 0);
  assert.equal(bySkuId.get("s41")?.status, "sold_out");
  assert.equal(bySkuId.get("s45")?.stock, 80);
  assert.equal(bySkuId.get("s45")?.status, "active");
  assert.equal(bySkuId.get("s236")?.stock, 100);
  assert.equal(bySkuId.get("s236")?.status, "active");

  const byProdId = new Map(plan.productUpdates.map((u) => [u.id, u]));
  assert.equal(byProdId.get("p-ylj")?.stock, 180); // 0 + 80 + 100
  assert.equal(byProdId.get("p-ylj")?.status, "active");
  assert.equal(byProdId.get("p-draft")?.status, "draft"); // draft status protected
  assert.equal(resolveSimcardhomeOnlineStatus("inactive", 50), "inactive");
  assert.equal(resolveSimcardhomeOnlineStatus("active", 0), "sold_out");
  assert.equal(resolveSimcardhomeOnlineStatus("sold_out", 10), "active");
});
