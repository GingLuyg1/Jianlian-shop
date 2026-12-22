import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { loadTs } from "../helpers/payment-session-guard-harness.mjs";

const REPO_ROOT = process.cwd();
const readRepo = (relPath) => fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");

function loadOrderQueriesModule() {
  const valueAddedService = loadTs("lib/addons/value-added-service.ts", {});
  const orderStatus = loadTs("lib/orders/order-status.ts", {});
  const deliveryAttention = loadTs("lib/orders/delivery-attention.ts", {});
  const postgrestSanitize = loadTs("lib/security/postgrest-sanitize.ts", {});
  return loadTs("lib/orders/order-queries.ts", {
    "@/lib/errors/humanize-error.mjs": { humanizeErrorMessage: (_e, fallback) => fallback || "error" },
    "@/lib/products/public-slug.mjs": {
      sanitizePublicSkuCode: (v) => v ?? null,
      toPublicProductSlug: (v) => v ?? "",
    },
    "@/lib/security/postgrest-sanitize": postgrestSanitize,
    "@/lib/orders/delivery-attention": deliveryAttention,
    "./order-status": orderStatus,
    "@/lib/addons/value-added-service": valueAddedService,
  });
}

function loadOrderRelationsModule() {
  const displayLabels = loadTs("lib/admin/display-labels.ts", {});
  const refundBreakdown = loadTs("lib/refunds/refund-breakdown.mjs", {});
  return loadTs("lib/admin/order-relations.ts", {
    "@/lib/admin/display-labels": displayLabels,
    "@/lib/refunds/refund-breakdown": refundBreakdown,
    "@/lib/legal/legal-service": {
      loadOrderEvidence: async () => ({
        agreements: [],
        agreementError: null,
        documents: [],
        documentError: null,
        events: [],
        evidenceError: null,
      }),
    },
  });
}

// ============================================================================
// 1. adminOrderSelect / userOrderSelect 边界隔离与旧库降级兼容
// ============================================================================
test("[Req 2-1] adminOrderSelect includes coupon_code & original_total_amount while userOrderSelect & legacy fallbacks remain strictly isolated", () => {
  const src = readRepo("lib/orders/order-queries.ts");

  const userSelect = src.match(/const\s+userOrderSelect\s*=\s*`([\s\S]*?)`;/)?.[1] ?? "";
  const userLegacy = src.match(/const\s+userOrderSelectLegacy\s*=\s*`([\s\S]*?)`;/)?.[1] ?? "";
  const adminSelect = src.match(/const\s+adminOrderSelect\s*=\s*`([\s\S]*?)`;/)?.[1] ?? "";
  const adminLegacy = src.match(/const\s+adminOrderSelectLegacy\s*=\s*`([\s\S]*?)`;/)?.[1] ?? "";
  const adminAuthSelect = src.match(/const\s+adminAuthenticatedOrderSelect\s*=\s*`([\s\S]*?)`;/)?.[1] ?? "";
  const adminAuthLegacy = src.match(/const\s+adminAuthenticatedOrderSelectLegacy\s*=\s*`([\s\S]*?)`;/)?.[1] ?? "";

  assert.ok(userSelect && adminSelect && adminLegacy && adminAuthSelect && adminAuthLegacy);

  // Admin selects include coupon_code & original_total_amount
  assert.match(adminSelect, /\bcoupon_code\b/);
  assert.match(adminSelect, /\boriginal_total_amount\b/);
  assert.match(adminAuthSelect, /\bcoupon_code\b/);
  assert.match(adminAuthSelect, /\boriginal_total_amount\b/);

  // Legacy fallbacks omit extended columns for older DB schema compatibility
  assert.doesNotMatch(adminLegacy, /\bcoupon_code\b/);
  assert.doesNotMatch(adminLegacy, /\boriginal_total_amount\b/);
  assert.doesNotMatch(adminAuthLegacy, /\bcoupon_code\b/);
  assert.doesNotMatch(adminAuthLegacy, /\boriginal_total_amount\b/);

  // User selects remain strictly isolated (no restricted delivery columns, untouched contract)
  assert.doesNotMatch(userSelect, /\bdelivery_note\b/);
  assert.doesNotMatch(userSelect, /\bfailure_reason\b/);
  assert.doesNotMatch(userLegacy, /\bdelivery_note\b/);
  assert.doesNotMatch(adminAuthSelect, /\bdelivery_note\b/);

  // normalizeOrder maps coupon_code & original_total_amount cleanly
  const { normalizeOrder } = loadOrderQueriesModule();
  const normalized = normalizeOrder({
    id: "ord-1",
    order_no: "JL202612090735459309",
    user_id: "usr-1",
    status: "completed",
    payment_status: "paid",
    subtotal: 20,
    addon_amount: 0,
    discount_amount: 1,
    coupon_code: "  JL1-MDMF3-FQM97  ",
    original_total_amount: 20,
    total_amount: 19,
    currency: "CNY",
    created_at: "2026-12-09T07:35:45Z",
    updated_at: "2026-12-09T07:36:00Z",
  });
  assert.equal(normalized.coupon_code, "JL1-MDMF3-FQM97");
  assert.equal(normalized.original_total_amount, 20);
  assert.equal(normalized.discount_amount, 1);
  assert.equal(normalized.total_amount, 19);
});

// ============================================================================
// 2. listAdminOrders：hasCoupon 筛选 + 优惠券码搜索 + 旧库降级
// ============================================================================
test("[Req 2-2] listAdminOrders supports hasCoupon filtering, coupon_code search, and coupon_redemptions lookup with legacy fallback", async () => {
  const { listAdminOrders } = loadOrderQueriesModule();

  function createFakeSupabase({
    ordersData = [],
    ordersError = null,
    legacyOrdersData = [],
    redemptionHits = [],
  } = {}) {
    const ops = [];
    let ordersCallCount = 0;

    const client = {
      from(table) {
        const tableOps = { table, calls: [] };
        ops.push(tableOps);
        const chain = {
          select(sel, opts) {
            tableOps.calls.push(["select", sel, opts]);
            return chain;
          },
          eq(col, val) {
            tableOps.calls.push(["eq", col, val]);
            return chain;
          },
          neq(col, val) {
            tableOps.calls.push(["neq", col, val]);
            return chain;
          },
          not(col, op, val) {
            tableOps.calls.push(["not", col, op, val]);
            return chain;
          },
          is(col, val) {
            tableOps.calls.push(["is", col, val]);
            return chain;
          },
          gt(col, val) {
            tableOps.calls.push(["gt", col, val]);
            return chain;
          },
          in(col, vals) {
            tableOps.calls.push(["in", col, vals]);
            return chain;
          },
          gte(col, val) {
            tableOps.calls.push(["gte", col, val]);
            return chain;
          },
          lte(col, val) {
            tableOps.calls.push(["lte", col, val]);
            return chain;
          },
          ilike(col, val) {
            tableOps.calls.push(["ilike", col, val]);
            return chain;
          },
          or(expr, opts) {
            tableOps.calls.push(["or", expr, opts]);
            return chain;
          },
          order(col, opts) {
            tableOps.calls.push(["order", col, opts]);
            return chain;
          },
          limit(n) {
            tableOps.calls.push(["limit", n]);
            if (table === "coupon_redemptions") {
              return Promise.resolve({ data: redemptionHits, error: null });
            }
            return Promise.resolve({ data: [], error: null });
          },
          range(from, to) {
            tableOps.calls.push(["range", from, to]);
            if (table === "orders") {
              ordersCallCount += 1;
              if (ordersCallCount === 1 && ordersError) {
                return Promise.resolve({ data: null, error: ordersError, count: null });
              }
              const rows = ordersCallCount > 1 ? legacyOrdersData : ordersData;
              return Promise.resolve({ data: rows, error: null, count: rows.length });
            }
            return Promise.resolve({ data: [], error: null, count: 0 });
          },
        };
        return chain;
      },
    };
    return { client, ops };
  }

  // Case A: hasCoupon = true + coupon code search
  const { client: c1, ops: ops1 } = createFakeSupabase({
    ordersData: [
      {
        id: "ord-coupon-1",
        order_no: "JL202612090735459309",
        user_id: "usr-1",
        status: "completed",
        payment_status: "paid",
        subtotal: 10,
        discount_amount: 1,
        coupon_code: "JL1-MDMF3-FQM97",
        original_total_amount: 10,
        total_amount: 9,
        currency: "CNY",
      },
    ],
    redemptionHits: [{ order_id: "ord-coupon-1" }],
  });

  const res1 = await listAdminOrders(c1, { hasCoupon: true, search: "JL1-MDMF3-FQM97" });
  assert.equal(res1.count, 1);
  assert.equal(res1.orders[0].coupon_code, "JL1-MDMF3-FQM97");

  const ordersQuery1 = ops1.find((o) => o.table === "orders");
  assert.ok(ordersQuery1.calls.some(([fn, col, op, val]) => fn === "not" && col === "coupon_code" && op === "is" && val === null));
  const orCall1 = ordersQuery1.calls.find(([fn]) => fn === "or");
  assert.ok(orCall1, "should build OR search clause");
  assert.match(orCall1[1], /coupon_code\.ilike\.%JL1-MDMF3-FQM97%/);
  assert.match(orCall1[1], /id\.in\.\(ord-coupon-1\)/);

  // Case B: hasCoupon = false (handles NULL or empty string without conflicting with search)
  const { client: c2, ops: ops2 } = createFakeSupabase({ ordersData: [] });
  await listAdminOrders(c2, { hasCoupon: false });
  const ordersQuery2 = ops2.find((o) => o.table === "orders");
  const orCall2 = ordersQuery2.calls.find(([fn]) => fn === "or");
  assert.ok(orCall2, "hasCoupon=false should filter null and empty-string coupon_code");
  assert.equal(orCall2[1], "coupon_code.is.null,coupon_code.eq.");

  // Case B2: hasCoupon = false COMBINED with search (single top-level .or with nested and(...))
  const { client: c2b, ops: ops2b } = createFakeSupabase({ ordersData: [] });
  await listAdminOrders(c2b, { hasCoupon: false, search: 'VIP_2026_10"(),foo' });
  const ordersQuery2b = ops2b.find((o) => o.table === "orders");
  const orCalls2b = ordersQuery2b.calls.filter(([fn]) => fn === "or");
  assert.equal(orCalls2b.length, 1, "combined hasCoupon=false + search must issue a single .or() call");
  assert.match(orCalls2b[0][1], /^and\(or\(coupon_code\.is\.null,coupon_code\.eq\.\),or\(/);
  assert.match(orCalls2b[0][1], /VIP_2026_10 foo/);
  assert.doesNotMatch(orCalls2b[0][1], /"/, "double quotes must be stripped from PostgREST .or() clauses");

  // Case B3: sanitizePostgrestSearchKeepUnderscore strips quotes/delimiters while preserving underscore coupon codes
  const sanitizeMod = loadTs("lib/security/postgrest-sanitize.ts", {});
  assert.equal(sanitizeMod.sanitizePostgrestSearchKeepUnderscore('VIP_2026_10"(),*%\\'), "VIP_2026_10");
  assert.equal(sanitizeMod.sanitizePostgrestFilterTerm('abc"(),_def'), "abc def");

  // Case C: legacy fallback when coupon_code column does not exist (42703)
  const { client: c3, ops: ops3 } = createFakeSupabase({
    ordersError: { code: "42703", message: "column orders.coupon_code does not exist" },
    legacyOrdersData: [
      {
        id: "ord-legacy-1",
        order_no: "JL-LEGACY-1",
        user_id: "usr-legacy",
        status: "completed",
        payment_status: "paid",
        subtotal: 50,
        discount_amount: 5,
        total_amount: 45,
        currency: "CNY",
      },
    ],
  });
  const res3 = await listAdminOrders(c3, { hasCoupon: true, search: "JL-LEGACY" });
  assert.equal(res3.orders.length, 1);
  const ordersQueries3 = ops3.filter((o) => o.table === "orders");
  assert.equal(ordersQueries3.length, 2, "should retry with legacy query on missing column");
  assert.ok(ordersQueries3[1].calls.some(([fn, col, val]) => fn === "gt" && col === "discount_amount" && val === 0));

  // Route handler wires hasCoupon parameter
  const routeSrc = readRepo("app/api/admin/orders/route.ts");
  assert.match(routeSrc, /url\.searchParams\.get\("hasCoupon"\)/);
  assert.match(routeSrc, /hasCoupon,/);
});

// ============================================================================
// 3. loadAdminOrderRelations & buildOrderCouponSummary：核销证据 + 一致性诊断
// ============================================================================
test("[Req 2-3] order-relations returns coupon metadata, redemptions, and flags PAID_ORDER_COUPON_RELEASED anomaly", async () => {
  const { buildOrderCouponSummary, loadAdminOrderRelations } = loadOrderRelationsModule();

  // Direct pure-function anomaly test (real production case pattern: JL202612090735459309)
  const anomalySummary = buildOrderCouponSummary({
    order: {
      id: "ord-anom",
      order_no: "JL202612090735459309",
      status: "completed",
      payment_status: "paid",
      coupon_code: "JL1-MDMF3-FQM97",
      discount_amount: 1,
      original_total_amount: 10,
      total_amount: 9,
      currency: "CNY",
    },
    redemptionRows: [
      {
        id: "red-1",
        coupon_id: "cp-1",
        coupon_code: "JL1-MDMF3-FQM97",
        original_amount: 10,
        discount_amount: 1,
        final_amount: 9,
        status: "released",
        created_at: "2026-12-09T07:35:45Z",
        released_at: "2026-12-09T07:50:45Z",
      },
    ],
    couponRow: {
      id: "cp-1",
      code: "JL1-MDMF3-FQM97",
      name: "1元代金券",
      batch_label: "20261209-1元x100",
      discount_type: "fixed",
      discount_amount: 1,
      min_order_amount: 0,
      used_count: 0,
      max_uses: 1,
      status: "active",
      expires_at: null,
    },
  });

  assert.equal(anomalySummary.hasCoupon, true);
  assert.equal(anomalySummary.couponCode, "JL1-MDMF3-FQM97");
  assert.equal(anomalySummary.manageHref, "/admin/coupons?search=JL1-MDMF3-FQM97");
  assert.equal(anomalySummary.coupon?.name, "1元代金券");
  assert.equal(anomalySummary.coupon?.batchLabel, "20261209-1元x100");
  assert.ok(
    anomalySummary.diagnostics.some(
      (d) => d.code === "PAID_ORDER_COUPON_RELEASED" && d.level === "error" && /订单已支付但核销记录为已释放/.test(d.message)
    ),
    "must emit PAID_ORDER_COUPON_RELEASED diagnostic"
  );

  // Missing redemption record warning
  const missingRedSummary = buildOrderCouponSummary({
    order: {
      id: "ord-miss",
      status: "completed",
      payment_status: "paid",
      coupon_code: "JL10-MISSING-00001",
      discount_amount: 10,
      original_total_amount: 50,
      total_amount: 40,
    },
    redemptionRows: [],
    couponRow: null,
  });
  assert.ok(missingRedSummary.diagnostics.some((d) => d.code === "ORDER_COUPON_MISSING_REDEMPTION"));
  assert.ok(missingRedSummary.diagnostics.some((d) => d.code === "COUPON_RECORD_NOT_FOUND"));

  // Normal paid + applied redemption produces zero diagnostics
  const healthySummary = buildOrderCouponSummary({
    order: {
      id: "ord-ok",
      status: "completed",
      payment_status: "paid",
      coupon_code: "JL10-OK-12345",
      discount_amount: 10,
      original_total_amount: 100,
      total_amount: 90,
    },
    redemptionRows: [
      {
        id: "red-ok",
        coupon_id: "cp-ok",
        coupon_code: "JL10-OK-12345",
        original_amount: 100,
        discount_amount: 10,
        final_amount: 90,
        status: "applied",
        created_at: "2026-12-20T01:00:00Z",
        released_at: null,
      },
    ],
    couponRow: {
      id: "cp-ok",
      code: "JL10-OK-12345",
      name: "10元代金券",
      batch_label: "20261220-VIP",
      discount_type: "fixed",
      discount_amount: 10,
      min_order_amount: 20,
      used_count: 1,
      max_uses: 1,
      status: "exhausted",
      expires_at: null,
    },
  });
  assert.equal(healthySummary.diagnostics.length, 0);

  // Full loadAdminOrderRelations integration with graceful schema-missing handling
  const fakeSupabase = {
    from(table) {
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        in() { return chain; },
        or() { return chain; },
        order() { return chain; },
        limit() {
          if (table === "orders") return chain;
          if (table === "coupon_redemptions") {
            return Promise.resolve({
              data: [
                {
                  id: "red-live-1",
                  coupon_id: "cp-live-1",
                  coupon_code: "JL1-MDMF3-FQM97",
                  order_id: "ord-live-1",
                  original_amount: 10,
                  discount_amount: 1,
                  final_amount: 9,
                  status: "released",
                  created_at: "2026-12-09T07:35:45Z",
                  released_at: "2026-12-09T07:50:45Z",
                },
              ],
              error: null,
            });
          }
          if (table === "coupons") {
            return Promise.resolve({
              data: [
                {
                  id: "cp-live-1",
                  code: "JL1-MDMF3-FQM97",
                  name: "1元代金券",
                  batch_label: "20261209",
                  discount_type: "fixed",
                  discount_amount: 1,
                  min_order_amount: 0,
                  used_count: 0,
                  max_uses: 1,
                  status: "active",
                  expires_at: null,
                },
              ],
              error: null,
            });
          }
          if (table === "supplier_fulfillment_requests") {
            return Promise.resolve({ data: null, error: { code: "42P01", message: "relation does not exist" } });
          }
          return Promise.resolve({ data: [], error: null });
        },
        single() {
          if (table === "orders") {
            return Promise.resolve({
              data: {
                id: "ord-live-1",
                order_no: "JL202612090735459309",
                user_id: "usr-1",
                customer_email: "buyer@example.com",
                subtotal: 10,
                discount_amount: 1,
                coupon_code: "JL1-MDMF3-FQM97",
                original_total_amount: 10,
                total_amount: 9,
                addon_amount: 0,
                refunded_amount: 0,
                refund_status: "none",
                payment_method: "alipay",
                currency: "CNY",
                status: "completed",
                payment_status: "paid",
                delivery_type: "automatic",
                created_at: "2026-12-09T07:35:45Z",
                paid_at: "2026-12-09T07:36:10Z",
                completed_at: "2026-12-09T07:36:20Z",
                updated_at: "2026-12-09T07:36:20Z",
              },
              error: null,
            });
          }
          return Promise.resolve({ data: null, error: null });
        },
        then(resolve) {
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
      };
      return chain;
    },
  };

  const payload = await loadAdminOrderRelations(fakeSupabase, "ord-live-1", { isSuperAdmin: false });
  assert.ok(payload);
  assert.equal(payload.couponSummary?.couponCode, "JL1-MDMF3-FQM97");
  assert.ok(payload.couponSummary?.diagnostics.some((d) => d.code === "PAID_ORDER_COUPON_RELEASED"));

  // P1-1 regression: every group key must be strictly unique and supplier_fulfillment appears exactly once
  const groupKeys = payload.groups.map((g) => g.key);
  assert.equal(new Set(groupKeys).size, groupKeys.length, `Duplicate relation group keys found: ${groupKeys.join(",")}`);
  assert.equal(
    groupKeys.filter((k) => k === "supplier_fulfillment").length,
    1,
    "supplier_fulfillment group must appear exactly once"
  );

  const couponGroup = payload.groups.find((g) => g.key === "coupons");
  assert.ok(couponGroup && couponGroup.items.length === 1);
  assert.equal(couponGroup.items[0].href, "/admin/coupons?search=JL1-MDMF3-FQM97");
  // Missing supplier_fulfillment_requests table degrades cleanly with no error banner
  const supplierGroup = payload.groups.find((g) => g.key === "supplier_fulfillment");
  assert.ok(supplierGroup && supplierGroup.items.length === 0 && !supplierGroup.error);
  // Timeline records both apply & release events
  assert.ok(payload.timeline.some((e) => e.title === "应用优惠券"));
  assert.ok(payload.timeline.some((e) => e.title === "释放优惠券"));

  // P2-2: supplier_fulfillment uppercase status & error code map to clean Chinese labels without 未识别状态
  const displayLabels = loadTs("lib/admin/display-labels.ts", {});
  const supplierPayload = await loadAdminOrderRelations(
    {
      from(table) {
        const base = fakeSupabase.from(table);
        if (table !== "supplier_fulfillment_requests") return base;
        const chain = {
          select() { return chain; },
          eq() { return chain; },
          order() { return chain; },
          limit() {
            return Promise.resolve({
              data: [
                {
                  id: "sf-1",
                  order_id: "ord-live-1",
                  supplier: "bitrefill",
                  supplier_sku: "gp-jp-1000",
                  request_id: "REQ-SF-1",
                  status: "FULFILLED",
                  retryable: false,
                  provider_order_code: "BFR-123",
                  attempt_count: 1,
                  last_error_code: "BITREFILL_OUT_OF_STOCK",
                  created_at: "2026-12-09T07:36:15Z",
                  completed_at: "2026-12-09T07:36:20Z",
                },
              ],
              error: null,
            });
          },
        };
        return chain;
      },
    },
    "ord-live-1",
    { isSuperAdmin: false }
  );
  const sfGroup = supplierPayload.groups.find((g) => g.key === "supplier_fulfillment");
  assert.equal(sfGroup.items.length, 1);
  assert.equal(sfGroup.items[0].status, "completed");
  assert.equal(displayLabels.statusLabel(sfGroup.items[0].status), "已完成");
  assert.equal(displayLabels.statusLabel("FULFILLED"), "已完成");
  assert.match(sfGroup.items[0].summary, /Bitrefill 商品缺货/);
  assert.doesNotMatch(sfGroup.items[0].summary, /BITREFILL_OUT_OF_STOCK/);
});

// ============================================================================
// 4. 源码契约：防横向溢出、双向跳转与重构后的 AdminOrderDetailDrawer 完整保留能力
// ============================================================================
test("[Req 1 & 2 & 3] UI source contracts enforce zero-overflow min-w-0 chain, bidirectional coupon links, and full drawer capabilities", () => {
  const adminLayout = readRepo("components/admin/AdminLayout.tsx");
  const adminShell = readRepo("components/admin/AdminPageShell.tsx");
  const adminList = readRepo("components/admin/v2/AdminList.tsx");
  const ordersPage = readRepo("app/admin/orders/page.tsx");
  const drawer = readRepo("components/admin/orders/AdminOrderDetailDrawer.tsx");
  const couponsPage = readRepo("app/admin/coupons/page.tsx");
  const couponsApi = readRepo("app/api/admin/coupons/route.ts");

  // Req 1: Zero horizontal overflow min-w-0 chain across shell -> main -> page -> surface -> viewport
  assert.match(adminLayout, /<main className="flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden">/);
  assert.match(adminShell, /min-w-0 w-full max-w-full/);
  assert.match(adminList, /min-h-0 min-w-0 w-full max-w-full/);
  assert.match(ordersPage, /min-h-0 min-w-0 w-full max-w-full/);
  assert.match(ordersPage, /hasCouponFilter/);
  assert.match(ordersPage, /params\.set\("hasCoupon"/);
  assert.match(ordersPage, /搜索订单号 \/ 平台单号 \/ 邮箱 \/ 优惠券码/);

  // Req 2: Bidirectional navigation (/admin/orders <-> /admin/coupons)
  assert.match(ordersPage, /\/admin\/coupons\?search=\$\{encodeURIComponent\(couponCode\)\}/);
  assert.match(drawer, /\/admin\/coupons\?search=\$\{encodeURIComponent\(effectiveCouponCode\)\}/);
  assert.match(drawer, /去优惠券管理查看/);
  assert.match(drawer, /优惠券与抵扣明细/);
  assert.match(couponsPage, /useSearchParams/);
  assert.match(couponsPage, /searchParams\.get\("search"\)/);
  assert.match(couponsPage, /\/admin\/orders\?search=\$\{encodeURIComponent\(/);
  assert.match(couponsApi, /redemptions:\s*links\.slice\(0,\s*10\)/);
  assert.match(couponsApi, /sanitizePostgrestSearchKeepUnderscore/);
  assert.match(couponsApi, /chunkArray\(/);
  assert.match(couponsApi, /IN_QUERY_CHUNK_SIZE = 100/);

  // Req 3: Refactored AdminOrderDetailDrawer preserves all critical controls & security boundaries
  assert.match(ordersPage, /import AdminOrderDetailDrawer from "@\/components\/admin\/orders\/AdminOrderDetailDrawer"/);
  assert.match(ordersPage, /<AdminOrderDetailDrawer/);
  assert.match(drawer, /<WhiteLabelReceiptButton[\s\S]*?allowAdminSplitOverride=\{true\}/);
  assert.match(drawer, /<OrderFulfillmentPanel/);
  assert.match(drawer, /data-testid="admin-order-direct-refund-btn"/);
  assert.match(drawer, /data-testid="admin-order-coupon-section"/);
  assert.match(drawer, /德云付原路退/);
  assert.match(drawer, /退回平台余额/);
  assert.match(drawer, /补录原路退回/);
  assert.match(drawer, /查看该用户/);
  assert.match(drawer, /href=\{userOrdersHref\}[\s\S]{0,80}onClick=\{\(\) => onClose\(\)\}[\s\S]{0,400}查看该用户全部订单/);
  assert.match(drawer, /资金与优惠券对账/);
  assert.match(drawer, /AdminConfirmDialog/);
});
