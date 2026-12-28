import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  evaluateCostAgainstPaidUnit,
  resolveEffectivePaidUnitCny,
} from "../../lib/providers/core/effective-paid-unit.mjs";
import {
  computeFivesimMaxAllowedUpstreamUsd,
  evaluateFivesimLiveQuoteGuard,
} from "../../lib/providers/fivesim/pricing.mjs";
import { evaluateFivemailProfitGuard } from "../../lib/providers/fivemail/pricing.mjs";

const ROOT = process.cwd();
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

test("[B1] resolveEffectivePaidUnitCny handles full price, single-item coupon, multi-item split, near-zero cap, and addon exclusion", () => {
  // 1. 原价无折扣：不误杀
  const full = resolveEffectivePaidUnitCny({
    order: { total_amount: 20, subtotal: 20, discount_amount: 0, addon_amount: 0 },
    items: [{ id: "i1", quantity: 2, unit_price: 10, line_total: 20 }],
    targetItem: { id: "i1", quantity: 2, unit_price: 10, line_total: 20 },
  });
  assert.equal(full.effectiveUnitPaidCny, 10);
  assert.equal(full.discountApplied, false);
  assert.equal(evaluateCostAgainstPaidUnit({ liveUnitCostCny: 9.99, effectiveUnitPaidCny: full.effectiveUnitPaidCny }).allowed, true);
  assert.equal(evaluateCostAgainstPaidUnit({ liveUnitCostCny: 10.01, effectiveUnitPaidCny: full.effectiveUnitPaidCny }).allowed, false);

  // 2. 单品满减券：¥10 减 ¥6 实付 ¥4
  const singleCoupon = resolveEffectivePaidUnitCny({
    order: { total_amount: 4, subtotal: 10, discount_amount: 6, addon_amount: 0 },
    items: [{ id: "i1", quantity: 1, unit_price: 10, line_total: 10 }],
    targetItem: { id: "i1", quantity: 1, unit_price: 10, line_total: 10 },
  });
  assert.equal(singleCoupon.effectiveUnitPaidCny, 4);
  assert.equal(singleCoupon.discountApplied, true);
  assert.equal(evaluateCostAgainstPaidUnit({ liveUnitCostCny: 4.5, effectiveUnitPaidCny: singleCoupon.effectiveUnitPaidCny }).allowed, false);
  assert.equal(evaluateCostAgainstPaidUnit({ liveUnitCostCny: 3.8, effectiveUnitPaidCny: singleCoupon.effectiveUnitPaidCny }).allowed, true);

  // 3. 多品按比例分摊：A ¥20 + B ¥80 = ¥100，用 ¥20 券实付 ¥80
  const multiItems = [
    { id: "a", quantity: 1, unit_price: 20, line_total: 20 },
    { id: "b", quantity: 2, unit_price: 40, line_total: 80 },
  ];
  const orderMulti = { total_amount: 80, subtotal: 100, discount_amount: 20, addon_amount: 0 };
  const paidA = resolveEffectivePaidUnitCny({ order: orderMulti, items: multiItems, targetItem: multiItems[0] });
  const paidB = resolveEffectivePaidUnitCny({ order: orderMulti, items: multiItems, targetItem: multiItems[1] });
  assert.equal(paidA.effectiveUnitPaidCny, 16);
  assert.equal(paidB.effectiveUnitPaidCny, 32);

  // 4. 极限 0 元 / 0.01 元抵扣：绝不跳过红线
  const zeroOrder = resolveEffectivePaidUnitCny({
    order: { total_amount: 0, subtotal: 10, discount_amount: 10, addon_amount: 0 },
    items: [{ id: "i1", quantity: 1, unit_price: 10, line_total: 10 }],
    targetItem: { id: "i1", quantity: 1, unit_price: 10, line_total: 10 },
  });
  assert.equal(zeroOrder.effectiveUnitPaidCny, 0);
  assert.equal(evaluateCostAgainstPaidUnit({ liveUnitCostCny: 1, effectiveUnitPaidCny: zeroOrder.effectiveUnitPaidCny }).allowed, false);

  const centOrder = resolveEffectivePaidUnitCny({
    order: { total_amount: 0.01, subtotal: 10, discount_amount: 9.99, addon_amount: 0 },
    items: [{ id: "i1", quantity: 1, unit_price: 10, line_total: 10 }],
    targetItem: { id: "i1", quantity: 1, unit_price: 10, line_total: 10 },
  });
  assert.equal(centOrder.effectiveUnitPaidCny, 0.01);
  assert.equal(evaluateCostAgainstPaidUnit({ liveUnitCostCny: 0.02, effectiveUnitPaidCny: centOrder.effectiveUnitPaidCny }).allowed, false);

  // 5. 含不可退增值服务费：商品 ¥10 + addon ¥5 = ¥15，用 ¥5 券实付 ¥10 -> 商品净实付 ¥5
  const withAddon = resolveEffectivePaidUnitCny({
    order: { total_amount: 10, subtotal: 10, discount_amount: 5, addon_amount: 5 },
    items: [{ id: "i1", quantity: 1, unit_price: 10, line_total: 10 }],
    targetItem: { id: "i1", quantity: 1, unit_price: 10, line_total: 10 },
  });
  assert.equal(withAddon.orderProductPaidNetCny, 5);
  assert.equal(withAddon.effectiveUnitPaidCny, 5);

  // 6. 向下取整保守策略（3 件分摊 10 元 -> 3.33，而非 3.34）
  const floorSplit = resolveEffectivePaidUnitCny({
    order: { total_amount: 10, subtotal: 30, discount_amount: 20, addon_amount: 0 },
    items: [{ id: "i1", quantity: 3, unit_price: 10, line_total: 30 }],
    targetItem: { id: "i1", quantity: 3, unit_price: 10, line_total: 30 },
  });
  assert.equal(floorSplit.effectiveUnitPaidCny, 3.33);
});

test("[B1] Bitrefill, Didipifa, and Xingxuan fulfillments enforce post-coupon net paid unit price", () => {
  for (const rel of [
    "lib/providers/bitrefill/live-fulfillment.ts",
    "lib/providers/didipifa/fulfillment.ts",
    "lib/providers/xingxuan/fulfillment.ts",
  ]) {
    const src = read(rel);
    assert.match(src, /resolveEffectivePaidUnitCny/, `${rel} must use resolveEffectivePaidUnitCny`);
    assert.match(src, /subtotal,discount_amount,addon_amount/, `${rel} must query coupon & addon columns`);
  }
});

test("[B2] 5SIM maxPrice cap & live quote guard prevent lossy purchases", () => {
  assert.equal(computeFivesimMaxAllowedUpstreamUsd({ effectivePaidCny: 0, exchangeRate: 7.2 }), 0);
  assert.equal(computeFivesimMaxAllowedUpstreamUsd({ effectivePaidCny: -5, exchangeRate: 7.2 }), 0);
  assert.equal(computeFivesimMaxAllowedUpstreamUsd({ effectivePaidCny: 7.2, exchangeRate: 7.2 }), 1);
  // 向下取整到 4 位小数，确保 maxUsd * rate <= effectivePaidCny
  const cap = computeFivesimMaxAllowedUpstreamUsd({ effectivePaidCny: 10, exchangeRate: 7.2 });
  assert.equal(cap, 1.3888);
  assert.ok(cap * 7.2 <= 10);

  // 指定运营商涨价 -> 拦截
  assert.equal(
    evaluateFivesimLiveQuoteGuard({
      quotes: [{ operator: "virtual21", cost: 1.5, count: 10 }],
      operator: "virtual21",
      maxAllowedUpstreamUsd: 1.3888,
    }).allowed,
    false
  );
  // operator=any 全员超价 -> 拦截
  assert.equal(
    evaluateFivesimLiveQuoteGuard({
      quotes: [
        { operator: "op1", cost: 2.0, count: 5 },
        { operator: "op2", cost: 1.5, count: 10 },
      ],
      operator: "any",
      maxAllowedUpstreamUsd: 1.3888,
    }).allowed,
    false
  );
  // operator=any 存在有库存低价通道 -> 放行
  assert.equal(
    evaluateFivesimLiveQuoteGuard({
      quotes: [
        { operator: "op1", cost: 2.0, count: 5 },
        { operator: "op2", cost: 1.1, count: 3 },
      ],
      operator: "any",
      maxAllowedUpstreamUsd: 1.3888,
    }).allowed,
    true
  );
  // 报价为空 -> 放行预检，但交由 buy 请求 maxPrice 硬封顶
  assert.equal(
    evaluateFivesimLiveQuoteGuard({
      quotes: [],
      operator: "any",
      maxAllowedUpstreamUsd: 1.3888,
    }).allowed,
    true
  );
  // 实付上限为 0 -> 拒绝
  assert.equal(
    evaluateFivesimLiveQuoteGuard({
      quotes: [{ operator: "op1", cost: 0.1, count: 10 }],
      operator: "op1",
      maxAllowedUpstreamUsd: 0,
    }).allowed,
    false
  );

  const clientSrc = read("lib/providers/fivesim/client.ts");
  assert.match(clientSrc, /maxPrice\?: number/);
  assert.match(clientSrc, /qs\.set\("maxPrice"/);

  const fivesimFulfill = read("lib/providers/fivesim/fulfillment.ts");
  assert.match(fivesimFulfill, /computeFivesimMaxAllowedUpstreamUsd/);
  assert.match(fivesimFulfill, /evaluateFivesimLiveQuoteGuard/);
  assert.match(fivesimFulfill, /maxPrice:\s*maxAllowedUpstreamUsd/);
  assert.match(fivesimFulfill, /FIVESIM_COST_EXCEEDS_PAID_PRICE/);
  assert.match(fivesimFulfill, /TEMP-PHONE-PRICE-RF:/);
});

test("[B2] 5mail profit guard blocks inverted pricing across checkout, v1 API, and fulfillment", () => {
  // 成本 0.10 USD * 7.2 = 0.72 CNY > 实付 0.70 -> 拦截
  assert.equal(
    evaluateFivemailProfitGuard({ upstreamUnitUsd: 0.1, usdtCnyRate: 7.2, effectiveUnitPaidCny: 0.7 }).allowed,
    false
  );
  // 成本 0.10 USD * 7.2 = 0.72 CNY <= 实付 0.72 -> 放行
  assert.equal(
    evaluateFivemailProfitGuard({ upstreamUnitUsd: 0.1, usdtCnyRate: 7.2, effectiveUnitPaidCny: 0.72 }).allowed,
    true
  );
  // 异常值 fail-closed
  assert.equal(
    evaluateFivemailProfitGuard({ upstreamUnitUsd: 0, usdtCnyRate: 7.2, effectiveUnitPaidCny: 1 }).allowed,
    false
  );

  for (const rel of [
    "app/api/api-otp/checkout/route.ts",
    "app/api/v1/email-otp/orders/route.ts",
    "lib/providers/fivemail/fulfillment.ts",
  ]) {
    const src = read(rel);
    assert.match(src, /evaluateFivemailProfitGuard/, `${rel} must enforce evaluateFivemailProfitGuard`);
  }
  assert.match(read("lib/providers/fivemail/fulfillment.ts"), /AUTO-COST-GUARD-RF:/);
});

test("[B3] splits B2B order IP rate limit from C-end order_create_ip (12/min)", () => {
  const rlSrc = read("lib/security/rate-limit.ts");
  assert.match(rlSrc, /order_create_ip:\s*\{\s*windowMs:\s*60_000,\s*max:\s*12,/);
  assert.match(rlSrc, /v1_order_create_ip:\s*\{\s*windowMs:\s*60_000,\s*max:\s*120,/);

  for (const route of [
    "app/api/v1/orders/create/route.ts",
    "app/api/v1/temp-phone/orders/route.ts",
    "app/api/v1/email-otp/orders/route.ts",
  ]) {
    const src = read(route);
    assert.match(src, /checkRateLimit\("v1_order_create_ip"/, `${route} must use v1_order_create_ip`);
    assert.doesNotMatch(src, /checkRateLimit\("order_create_ip"/, `${route} must not use C-end order_create_ip`);
  }
});

test("[B3] eliminates stale 404/unpublished claims, aligns Dujiao ±300s skew, and keeps docs zero-leak", () => {
  const specSrc = read("lib/docs/api-v1-spec.ts");
  const clientSrc = read("components/docs/ApiDocsClient.tsx");
  const zhDocsPage = read("app/api-docs/page.tsx");
  const enDocsPage = read("app/en/api-docs/page.tsx");
  const accountApi = read("app/account/api/page.tsx");

  const stalePatterns = [
    /直接调用返回 404/,
    /未在公网部署/,
    /NOT publicly deployed/i,
    /±60s/,
    /±60 秒/,
    /15 个已上线公网接口/,
    /15 个生产接口/,
    /15 live production endpoints/,
    /暂未公网开放/,
  ];
  for (const [label, src] of [
    ["lib/docs/api-v1-spec.ts", specSrc],
    ["components/docs/ApiDocsClient.tsx", clientSrc],
    ["app/api-docs/page.tsx", zhDocsPage],
    ["app/en/api-docs/page.tsx", enDocsPage],
    ["app/account/api/page.tsx", accountApi],
  ]) {
    for (const pattern of stalePatterns) {
      assert.doesNotMatch(src, pattern, `${label} still contains stale docs text matching ${pattern}`);
    }
  }

  assert.match(specSrc, /maxSkewSeconds:\s*300/);
  assert.match(specSrc, /±300s/);
  assert.match(clientSrc, /±300s/);
  assert.match(specSrc, /"\/api\/tg-code\/\{token\}":\s*\{/);
  assert.match(zhDocsPage, /30 个生产接口/);
  assert.match(enDocsPage, /30 live production endpoints/);
});
