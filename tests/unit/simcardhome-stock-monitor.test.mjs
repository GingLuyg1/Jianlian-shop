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
  assert.equal(byProdId.has("p-draft"), false, "manually draft/inactive products must stay completely frozen without stock mutation");
  assert.equal(resolveSimcardhomeOnlineStatus("inactive", 50), "inactive");
  assert.equal(resolveSimcardhomeOnlineStatus("active", 0), "sold_out");
  assert.equal(resolveSimcardhomeOnlineStatus("sold_out", 10), "active");
});

test("[P2-3] computeSimcardhomeStockSyncPlan completely freezes manually inactive/draft multi-SKU and plain products", () => {
  const syncedAt = "2026-12-23T08:00:00.000Z";
  const products = [
    {
      id: "p-inactive-multi",
      slug: "sch-301-sim",
      name: "手工下架多规格主商品",
      stock: 0,
      status: "inactive",
      has_skus: true,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 301 },
    },
    {
      id: "p-draft-multi",
      slug: "sch-302-sim",
      name: "手工草稿多规格主商品",
      stock: 5,
      status: "draft",
      has_skus: true,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 302 },
    },
    {
      id: "p-inactive-plain",
      slug: "sch-303-sim",
      name: "手工下架普通商品",
      stock: 0,
      status: "inactive",
      has_skus: false,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 303 },
    },
  ];
  const skusByProductId = new Map([
    [
      "p-inactive-multi",
      [
        { id: "sku-301-a", product_id: "p-inactive-multi", sku_code: "sch-301-a", sku_title: "A", stock: 0, status: "sold_out", metadata: { supplier_product_id: 301 } },
        { id: "sku-301-b", product_id: "p-inactive-multi", sku_code: "sch-301-b", sku_title: "B", stock: 10, status: "active", metadata: { supplier_product_id: 304 } },
      ],
    ],
    [
      "p-draft-multi",
      [
        { id: "sku-302-a", product_id: "p-draft-multi", sku_code: "sch-302-a", sku_title: "A", stock: 5, status: "active", metadata: { supplier_product_id: 302 } },
      ],
    ],
  ]);
  const upstream = new Map([
    [301, { id: 301, inStock: 88, hasSpecs: false, name: "301" }],
    [302, { id: 302, inStock: 0, hasSpecs: false, name: "302" }],
    [303, { id: 303, inStock: 99, hasSpecs: false, name: "303" }],
    [304, { id: 304, inStock: 0, hasSpecs: false, name: "304" }],
  ]);

  const plan = computeSimcardhomeStockSyncPlan(products, upstream, 3, skusByProductId, syncedAt);
  assert.equal(plan.productUpdates.length, 0);
  assert.equal(plan.skuUpdates.length, 0);
});

test("single-SKU direct-bound SIM products restock both parent and sole SKU and clean dirty SKU stock", () => {
  const syncedAt = "2026-12-23T06:00:00.000Z";
  const products = [
    {
      id: "p-55",
      slug: "sch-55-sim",
      name: "#55 印尼 Telkomsel Lite 预付卡 · 到付",
      stock: 0,
      status: "sold_out",
      has_skus: true,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 55 },
    },
    {
      id: "p-52",
      slug: "sch-52-sim",
      name: "#52 单规格不限量补货测试卡 · 到付",
      stock: 0,
      status: "sold_out",
      has_skus: true,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 52 },
    },
    {
      id: "p-54",
      slug: "sch-54-sim",
      name: "#54 主商品已对齐仅脏SKU需修复 · 到付",
      stock: 100,
      status: "active",
      has_skus: true,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 54 },
    },
  ];

  const skusByProductId = new Map([
    [
      "p-55",
      [{ id: "sku-55", product_id: "p-55", sku_code: "sch-55-sim", sku_title: "默认规格", stock: 68, status: "active", metadata: {} }],
    ],
    [
      "p-52",
      [{ id: "sku-52", product_id: "p-52", sku_code: "sch-52-sim", sku_title: "默认规格", stock: 0, status: "sold_out", metadata: {} }],
    ],
    [
      "p-54",
      [{ id: "sku-54", product_id: "p-54", sku_code: "sch-54-sim", sku_title: "默认规格", stock: 68, status: "active", metadata: {} }],
    ],
  ]);

  const upstream = new Map([
    [55, { id: 55, inStock: 100, hasSpecs: false, name: "印尼 Telkomsel Lite" }],
    [52, { id: 52, inStock: -1, hasSpecs: false, name: "不限量测试卡" }],
    [54, { id: 54, inStock: 100, hasSpecs: false, name: "脏SKU修复测试卡" }],
  ]);

  const ev = evaluateStockScan(products, upstream, { criticalThreshold: 3, lowStockThreshold: 10 }, skusByProductId);
  assert.deepEqual(ev.restocked.map((item) => item.supplierId), [52, 55]);
  assert.equal(ev.critical.length, 0);
  assert.equal(ev.healthyCount, 1);

  const plan = computeSimcardhomeStockSyncPlan(products, upstream, 3, skusByProductId, syncedAt);
  const prodById = new Map(plan.productUpdates.map((u) => [u.id, u]));
  const skuById = new Map(plan.skuUpdates.map((u) => [u.id, u]));

  assert.equal(prodById.get("p-55")?.stock, 100);
  assert.equal(prodById.get("p-55")?.status, "active");
  assert.equal(prodById.get("p-55")?.metadata.supplier_stock_snapshot, 100);
  assert.equal(prodById.get("p-55")?.metadata.supplier_stock_synced_at, syncedAt);

  assert.equal(skuById.get("sku-55")?.stock, 100);
  assert.equal(skuById.get("sku-55")?.status, "active");
  assert.equal(skuById.get("sku-55")?.metadata.supplier_stock_snapshot, 100);
  assert.equal(skuById.get("sku-55")?.metadata.supplier_stock_synced_at, syncedAt);

  assert.equal(prodById.get("p-52")?.stock, 99);
  assert.equal(prodById.get("p-52")?.status, "active");
  assert.equal(prodById.get("p-52")?.metadata.supplier_stock_snapshot, -1);
  assert.equal(skuById.get("sku-52")?.stock, 99);
  assert.equal(skuById.get("sku-52")?.status, "active");
  assert.equal(skuById.get("sku-52")?.metadata.supplier_stock_snapshot, -1);

  assert.equal(prodById.has("p-54"), false, "Already-aligned parent should not be patched redundantly");
  assert.equal(skuById.get("sku-54")?.stock, 100);
  assert.equal(skuById.get("sku-54")?.status, "active");
});

test("single-SKU direct-bound SIM products mark both parent and sole SKU sold_out/0 when upstream runs out", () => {
  const syncedAt = "2026-12-23T06:05:00.000Z";
  const products = [
    {
      id: "p-115",
      slug: "sch-115-sim",
      name: "#115 在售单规格实体卡 · 到付",
      stock: 68,
      status: "active",
      has_skus: true,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 115 },
    },
  ];
  const skusByProductId = new Map([
    [
      "p-115",
      [{ id: "sku-115", product_id: "p-115", sku_code: "sch-115-sim", sku_title: "默认规格", stock: 68, status: "active", metadata: {} }],
    ],
  ]);
  const upstream = new Map([[115, { id: 115, inStock: 0, hasSpecs: false, name: "#115 实体卡" }]]);

  const ev = evaluateStockScan(products, upstream, { criticalThreshold: 3, lowStockThreshold: 10 }, skusByProductId);
  assert.equal(ev.critical.length, 1);
  assert.equal(ev.critical[0].supplierId, 115);
  assert.equal(ev.critical[0].hasSpecs, false, "Single-SKU direct-bound product should not be labeled as multi-spec aggregate");

  const plan = computeSimcardhomeStockSyncPlan(products, upstream, 3, skusByProductId, syncedAt);
  assert.equal(plan.productUpdates.length, 1);
  assert.equal(plan.skuUpdates.length, 1);
  assert.equal(plan.productUpdates[0].stock, 0);
  assert.equal(plan.productUpdates[0].status, "sold_out");
  assert.equal(plan.productUpdates[0].metadata.supplier_stock_snapshot, 0);
  assert.equal(plan.productUpdates[0].metadata.supplier_stock_synced_at, syncedAt);
  assert.equal(plan.skuUpdates[0].id, "sku-115");
  assert.equal(plan.skuUpdates[0].stock, 0);
  assert.equal(plan.skuUpdates[0].status, "sold_out");
  assert.equal(plan.skuUpdates[0].metadata.supplier_stock_snapshot, 0);
  assert.equal(plan.skuUpdates[0].metadata.supplier_stock_synced_at, syncedAt);
});

test("single-SKU direct-bound SIM products strictly protect manual inactive/draft overrides on restock", () => {
  const syncedAt = "2026-12-23T06:10:00.000Z";
  const products = [
    {
      id: "p-inactive-parent",
      slug: "sch-177-sim",
      name: "手工停售主商品",
      stock: 0,
      status: "inactive",
      has_skus: true,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 177 },
    },
    {
      id: "p-draft-parent",
      slug: "sch-178-sim",
      name: "手工草稿主商品",
      stock: 0,
      status: "draft",
      has_skus: true,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 178 },
    },
    {
      id: "p-both-inactive",
      slug: "sch-179-sim",
      name: "主商品与子SKU双停售",
      stock: 0,
      status: "inactive",
      has_skus: true,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 179 },
    },
    {
      id: "p-sku-draft",
      slug: "sch-180-sim",
      name: "子SKU手工草稿保护",
      stock: 0,
      status: "sold_out",
      has_skus: true,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 180 },
    },
  ];

  const skusByProductId = new Map([
    [
      "p-inactive-parent",
      [{ id: "sku-177", product_id: "p-inactive-parent", sku_code: "sch-177-sim", sku_title: "默认规格", stock: 0, status: "sold_out", metadata: {} }],
    ],
    [
      "p-draft-parent",
      [{ id: "sku-178", product_id: "p-draft-parent", sku_code: "sch-178-sim", sku_title: "默认规格", stock: 0, status: "sold_out", metadata: {} }],
    ],
    [
      "p-both-inactive",
      [{ id: "sku-179", product_id: "p-both-inactive", sku_code: "sch-179-sim", sku_title: "默认规格", stock: 0, status: "inactive", metadata: {} }],
    ],
    [
      "p-sku-draft",
      [{ id: "sku-180", product_id: "p-sku-draft", sku_code: "sch-180-sim", sku_title: "默认规格", stock: 0, status: "draft", metadata: {} }],
    ],
  ]);

  const upstream = new Map([
    [177, { id: 177, inStock: 100, hasSpecs: false, name: "177" }],
    [178, { id: 178, inStock: 100, hasSpecs: false, name: "178" }],
    [179, { id: 179, inStock: 100, hasSpecs: false, name: "179" }],
    [180, { id: 180, inStock: 100, hasSpecs: false, name: "180" }],
  ]);

  const plan = computeSimcardhomeStockSyncPlan(products, upstream, 3, skusByProductId, syncedAt);

  assert.equal(plan.productUpdates.length, 0, "Manually inactive/draft single-SKU parents must remain completely frozen without stock drift");
  assert.equal(plan.skuUpdates.length, 0, "Manually inactive/draft products or SKUs must never reactivate or mutate SKUs");
});

test("mixed multi-SKU product (1 sold_out + 1 inactive/draft) refuses single-SKU shortcut and preserves hasSpecs=true", () => {
  const syncedAt = "2026-12-23T06:12:00.000Z";
  const products = [
    {
      id: "p-mixed-inactive",
      slug: "sch-210-sim",
      name: "混合多规格（含人工停售档位）",
      stock: 0,
      status: "sold_out",
      has_skus: true,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 210 },
    },
    {
      id: "p-mixed-draft",
      slug: "sch-211-sim",
      name: "混合多规格（含草稿档位）",
      stock: 0,
      status: "sold_out",
      has_skus: true,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 211 },
    },
  ];

  const skusByProductId = new Map([
    [
      "p-mixed-inactive",
      [
        { id: "sku-210-a", product_id: "p-mixed-inactive", sku_code: "sch-210-a", sku_title: "档位A", stock: 0, status: "sold_out", metadata: {} },
        { id: "sku-210-b", product_id: "p-mixed-inactive", sku_code: "sch-210-b", sku_title: "档位B(停售)", stock: 0, status: "inactive", metadata: {} },
      ],
    ],
    [
      "p-mixed-draft",
      [
        { id: "sku-211-a", product_id: "p-mixed-draft", sku_code: "sch-211-a", sku_title: "档位A", stock: 0, status: "sold_out", metadata: {} },
        { id: "sku-211-b", product_id: "p-mixed-draft", sku_code: "sch-211-b", sku_title: "档位B(草稿)", stock: 0, status: "draft", metadata: {} },
      ],
    ],
  ]);

  const upstream = new Map([
    [210, { id: 210, inStock: 100, hasSpecs: false, name: "混合多规格210" }],
    [211, { id: 211, inStock: 100, hasSpecs: false, name: "混合多规格211" }],
  ]);

  const ev = evaluateStockScan(products, upstream, { criticalThreshold: 3, lowStockThreshold: 10 }, skusByProductId);
  assert.equal(ev.restocked.length, 2);
  assert.equal(ev.restocked[0].hasSpecs, true, "Mixed multi-SKU product must keep hasSpecs=true");
  assert.equal(ev.restocked[1].hasSpecs, true, "Mixed multi-SKU product with draft tier must keep hasSpecs=true");

  const plan = computeSimcardhomeStockSyncPlan(products, upstream, 3, skusByProductId, syncedAt);
  assert.equal(plan.skuUpdates.length, 0);
  assert.equal(plan.productUpdates.length, 0);
});

test("single local unmapped SKU skips restock when upstream reports hasSpecs=true", () => {
  const syncedAt = "2026-12-23T06:13:00.000Z";
  const products = [
    {
      id: "p-upstream-specs",
      slug: "sch-92-sim",
      name: "#92 上游多规格防护测试卡",
      stock: 0,
      status: "sold_out",
      has_skus: true,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 92 },
    },
  ];
  const skusByProductId = new Map([
    [
      "p-upstream-specs",
      [{ id: "sku-92", product_id: "p-upstream-specs", sku_code: "sch-92-sim", sku_title: "默认规格", stock: 0, status: "sold_out", metadata: {} }],
    ],
  ]);
  const upstream = new Map([
    [92, { id: 92, inStock: 100, hasSpecs: true, name: "#92 上游多规格" }],
  ]);

  const ev = evaluateStockScan(products, upstream, { criticalThreshold: 3, lowStockThreshold: 10 }, skusByProductId);
  assert.equal(ev.restocked.length, 1);
  assert.equal(ev.restocked[0].hasSpecs, true);

  const plan = computeSimcardhomeStockSyncPlan(products, upstream, 3, skusByProductId, syncedAt);
  assert.equal(plan.skuUpdates.length, 0);
  assert.equal(plan.productUpdates.length, 0);
});

test("legacy multi-SKU products (>=2 unmapped SKUs) keep safety skip guardrail on restock", () => {
  const syncedAt = "2026-12-23T06:15:00.000Z";
  const products = [
    {
      id: "p-multi-unmapped",
      slug: "sch-200-sim",
      name: "多规格未分绑测试卡",
      stock: 0,
      status: "sold_out",
      has_skus: true,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 200 },
    },
    {
      id: "p-multi-active-oos",
      slug: "sch-201-sim",
      name: "多规格未分绑断货测试卡",
      stock: 20,
      status: "active",
      has_skus: true,
      metadata: { supplier_source: "simcardhome", supplier_product_id: 201 },
    },
  ];

  const skusByProductId = new Map([
    [
      "p-multi-unmapped",
      [
        { id: "sku-200-a", product_id: "p-multi-unmapped", sku_code: "sch-200-a", sku_title: "档位A", stock: 0, status: "sold_out", metadata: {} },
        { id: "sku-200-b", product_id: "p-multi-unmapped", sku_code: "sch-200-b", sku_title: "档位B", stock: 12, status: "active", metadata: {} },
      ],
    ],
    [
      "p-multi-active-oos",
      [
        { id: "sku-201-a", product_id: "p-multi-active-oos", sku_code: "sch-201-a", sku_title: "档位A", stock: 10, status: "active", metadata: {} },
        { id: "sku-201-b", product_id: "p-multi-active-oos", sku_code: "sch-201-b", sku_title: "档位B", stock: 10, status: "active", metadata: {} },
      ],
    ],
  ]);

  const upstream = new Map([
    [200, { id: 200, inStock: 100, hasSpecs: true, name: "多规格补货" }],
    [201, { id: 201, inStock: 0, hasSpecs: true, name: "多规格断货" }],
  ]);

  const ev = evaluateStockScan(products, upstream, { criticalThreshold: 3, lowStockThreshold: 10 }, skusByProductId);
  assert.equal(ev.critical.length, 1);
  assert.equal(ev.critical[0].supplierId, 201);
  assert.equal(ev.critical[0].hasSpecs, true);

  const plan = computeSimcardhomeStockSyncPlan(products, upstream, 3, skusByProductId, syncedAt);
  assert.equal(plan.skuUpdates.length, 0, "Unmapped multi-SKU tiers must not be overwritten blindly");
  assert.deepEqual(
    plan.productUpdates.map((u) => ({ id: u.id, stock: u.stock, status: u.status })),
    [{ id: "p-multi-active-oos", stock: 0, status: "sold_out" }]
  );
});

test("formatSimcardhomeStockReportHtml reports product and SKU sync counts accurately under --apply-stock", () => {
  const baseEval = {
    scannedProductsCount: 10,
    uniqueUpstreamIdsCount: 10,
    healthyCount: 9,
    critical: [],
    low: [],
    missing: [],
    restocked: [
      {
        productId: "p-55",
        slug: "sch-55-sim",
        name: "#55 印尼 Telkomsel Lite",
        supplierId: 55,
        supplierUrl: "https://store.simcardhome.com/buy/55",
        localStock: 0,
        upstreamStock: 100,
      },
    ],
    hasAlerts: true,
  };

  const bothHtml = formatSimcardhomeStockReportHtml({
    siteName: "Jianlian",
    scope: "all",
    criticalThreshold: 3,
    lowStockThreshold: 10,
    evaluation: baseEval,
    appliedStockCount: 1,
    appliedSkuCount: 1,
    applyStock: true,
    now: new Date("2026-12-23T00:00:00Z"),
  });
  assert.match(bothHtml, /自动同步 <b>1<\/b> 条商品、<b>1<\/b> 条规格本地库存/);
  assert.doesNotMatch(bothHtml, /只读巡检/);

  const skuOnlyHtml = formatSimcardhomeStockReportHtml({
    siteName: "Jianlian",
    scope: "all",
    criticalThreshold: 3,
    lowStockThreshold: 10,
    evaluation: { ...baseEval, restocked: [], hasAlerts: false },
    appliedStockCount: 0,
    appliedSkuCount: 2,
    applyStock: true,
    now: new Date("2026-12-23T00:00:00Z"),
  });
  assert.match(skuOnlyHtml, /自动同步 <b>2<\/b> 条规格本地库存/);
  assert.doesNotMatch(skuOnlyHtml, /只读巡检/);

  const noopApplyHtml = formatSimcardhomeStockReportHtml({
    siteName: "Jianlian",
    scope: "all",
    criticalThreshold: 3,
    lowStockThreshold: 10,
    evaluation: baseEval,
    appliedStockCount: 0,
    appliedSkuCount: 0,
    applyStock: true,
    now: new Date("2026-12-23T00:00:00Z"),
  });
  assert.match(noopApplyHtml, /本次无需变更本地库存/);
  assert.doesNotMatch(noopApplyHtml, /只读巡检/);
});
