/**
 * 订单级优惠券与增值服务费分摊纯函数（无浮点资金误判）。
 *
 * 目标：为所有自动采购供应商（Bitrefill / 滴滴批发 / 星选 AI / 5SIM / 5mail）
 * 提供统一的「实际商品净收款单价」红线上限 `effectiveUnitPaidCny`。
 * 杜绝直接使用折前 `order_items.unit_price` 导致优惠券抵扣后亏本自动采购。
 */

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toPositiveFinite(value) {
  const n = toFiniteNumber(value);
  return n !== null && n > 0 ? n : null;
}

function toNonNegativeFinite(value) {
  const n = toFiniteNumber(value);
  return n !== null && n >= 0 ? n : null;
}

function roundCny(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function floorCny(value) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value * 100 + 1e-9) / 100;
}

/**
 * 计算指定订单明细扣除优惠券折扣与不可退增值服务费后的实际单价（CNY）。
 *
 * - 无优惠且无折扣时，直接返回标价单价（避免微小数误差误杀原价单）；
 * - 有优惠/折扣时，按全部商品行标价总额等比例分摊，并严格向下取整到分（保守防亏）；
 * - 即使订单实付为 0 或 0.01，也严格返回真实低值，绝不跳过防亏红线。
 */
export function resolveEffectivePaidUnitCny({ order, items, targetItem }) {
  const qty = Math.max(1, Math.trunc(Number(targetItem?.quantity ?? 1) || 1));
  const rawLineTotal = toPositiveFinite(targetItem?.line_total);
  const rawUnitPrice = toPositiveFinite(targetItem?.unit_price);
  const listedLineTotalCny =
    rawLineTotal !== null
      ? roundCny(rawLineTotal)
      : rawUnitPrice !== null
        ? roundCny(rawUnitPrice * qty)
        : 0;
  const listedUnitCny =
    rawUnitPrice !== null
      ? roundCny(rawUnitPrice)
      : listedLineTotalCny > 0
        ? roundCny(listedLineTotalCny / qty)
        : 0;

  const orderPaidCandidate = toNonNegativeFinite(order?.paid_amount);
  const orderTotalCandidate = toNonNegativeFinite(order?.total_amount);
  const orderTotalCny =
    orderPaidCandidate !== null ? orderPaidCandidate : orderTotalCandidate;

  // 若订单对象缺失或未返回总额字段（老数据/极简调用兜底），保持既有标价单价语义。
  if (!order || orderTotalCny === null) {
    return {
      listedUnitCny,
      effectiveUnitPaidCny: listedUnitCny,
      discountRatio: 1,
      orderProductPaidNetCny: listedLineTotalCny,
      discountApplied: false,
    };
  }

  const addonCny = Math.max(0, toNonNegativeFinite(order.addon_amount) ?? 0);
  const discountAmount = Math.max(0, toNonNegativeFinite(order.discount_amount) ?? 0);
  const subtotal = toPositiveFinite(order.subtotal);

  let orderProductPaidNetCny = Math.max(0, roundCny(orderTotalCny - addonCny));
  if (discountAmount > 0 && subtotal !== null) {
    orderProductPaidNetCny = Math.min(
      orderProductPaidNetCny,
      Math.max(0, roundCny(subtotal - discountAmount))
    );
  }

  let orderLinesTotalCny = 0;
  if (Array.isArray(items) && items.length > 0) {
    for (const row of items) {
      const rowQty = Math.max(1, Math.trunc(Number(row?.quantity ?? 1) || 1));
      const rowLine = toPositiveFinite(row?.line_total);
      const rowUnit = toPositiveFinite(row?.unit_price);
      if (rowLine !== null) {
        orderLinesTotalCny += rowLine;
      } else if (rowUnit !== null) {
        orderLinesTotalCny += rowUnit * rowQty;
      }
    }
    orderLinesTotalCny = roundCny(orderLinesTotalCny);
  } else {
    orderLinesTotalCny = roundCny(Math.max(subtotal ?? 0, listedLineTotalCny));
  }

  const discountRatio =
    orderLinesTotalCny > 0
      ? Math.min(1, Math.max(0, orderProductPaidNetCny / orderLinesTotalCny))
      : orderProductPaidNetCny <= 0
        ? 0
        : 1;

  const discountApplied = discountRatio < 1 - 1e-6 || discountAmount > 0;
  if (!discountApplied) {
    return {
      listedUnitCny,
      effectiveUnitPaidCny: listedUnitCny,
      discountRatio: 1,
      orderProductPaidNetCny,
      discountApplied: false,
    };
  }

  const effectiveUnitPaidCny =
    listedUnitCny > 0
      ? Math.min(listedUnitCny, floorCny(listedUnitCny * discountRatio))
      : 0;

  return {
    listedUnitCny,
    effectiveUnitPaidCny,
    discountRatio: Number(discountRatio.toFixed(6)),
    orderProductPaidNetCny,
    discountApplied: true,
  };
}

/**
 * 校验实时上游单位成本（CNY）是否超过订单实际商品净收款单价（CNY）。
 */
export function evaluateCostAgainstPaidUnit({ liveUnitCostCny, effectiveUnitPaidCny }) {
  const cost = toFiniteNumber(liveUnitCostCny);
  const paid = toFiniteNumber(effectiveUnitPaidCny);
  if (cost === null || cost <= 0 || paid === null || paid <= 0) {
    return { allowed: false, code: "PROFIT_GUARD_INVALID_AMOUNT" };
  }
  if (cost > paid + 1e-9) {
    return { allowed: false, code: "COST_EXCEEDS_PAID_UNIT" };
  }
  return { allowed: true, code: null };
}
