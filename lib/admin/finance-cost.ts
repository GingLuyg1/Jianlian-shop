import { getEffectiveOrderNetAmount } from "../reports/order-revenue-metrics.mjs";
import { resolveUnlockedChannelEffectiveLossRate } from "../finance/wechat-fee-cutoff.mjs";
import {
  resolveCostFromHistoryAtTime,
  type MetadataCostHistoryEntry,
} from "./metadata-cost.mjs";

export type LockedFeeRecord = {
  rate: number;
  feeAmount: number;
  feeBaseAmount?: number;
  locked: boolean;
};

export type FinanceCostDataPayload = {
  fulfillmentCostByItemId: Record<
    string,
    { unitCostCny: number; totalCostCny: number; supplier: string; status: string }
  >;
  skuCostBySkuId: Record<string, { costCny: number; source: string }>;
  productCostByProductId: Record<string, { costCny: number; source: string }>;
  skuCostHistoryBySkuId?: Record<string, MetadataCostHistoryEntry[]>;
  productCostHistoryByProductId?: Record<string, MetadataCostHistoryEntry[]>;
  orderPaymentMethodById: Record<string, string>;
  lockedFeeByOrderId?: Record<string, LockedFeeRecord>;
  lockedFeeByRechargeId?: Record<string, LockedFeeRecord>;
  defaultChannelFeeRates?: Record<string, number>;
  orderItems: Array<{
    id: string;
    order_id: string;
    product_id: string | null;
    sku_id: string | null;
    product_name: string | null;
    sku_title: string | null;
    quantity: number | string | null;
    unit_price: number | string | null;
    line_total: number | string | null;
    created_at: string;
  }>;
};

export type FinanceProductCostRow = {
  id: string;
  productId: string | null;
  skuIds: string[];
  skuTitles: string[];
  name: string;
  price: number;
  cost: number | null;
  costSource: "supplier_actual" | "sku_metadata" | "product_metadata" | "unconfigured";
  quantity: number;
  salesAmount: number;
  totalCost: number;
  profit: number;
  margin: string;
  marginNumber: number;
};

export type FinanceCostSummary = {
  revenue: number;
  gmv: number;
  recharge: number;
  totalCost: number;
  grossProfit: number;
  grossMargin: string;
  grossMarginNumber: number;
  gatewayEligibleAmount: number;
  balancePaidAmount: number;
  gatewayFee: number;
  referralCommission: number;
  netProfit: number;
  unconfiguredCostItemCount: number;
  apiOrdersGmv: number;
  apiOrdersCost: number;
  productCostRows: FinanceProductCostRow[];
};

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function isFiatOnlineGatewayMethod(method: string | null | undefined): boolean {
  const normalized = String(method ?? "").trim().toLowerCase();
  if (!normalized) return false;
  if (
    normalized === "balance" ||
    normalized === "manual" ||
    normalized === "transfer" ||
    normalized.includes("usdt") ||
    normalized.includes("bep20") ||
    normalized.includes("trc20") ||
    normalized.includes("crypto")
  ) {
    return false;
  }
  return true;
}

export const DEFAULT_FIAT_EFFECTIVE_LOSS_RATE = 0.01; // 总损耗 4% (3%通道 + 1%提现)，客户出 3%，商户实出 1% (仅提现 1%，0% 通道补贴)

export function getFiatGatewayFeeRate(
  method: string | null | undefined,
  defaultFiatRate = DEFAULT_FIAT_EFFECTIVE_LOSS_RATE,
  channelRates?: Record<string, number> | null
): number {
  const normalized = String(method ?? "").trim().toLowerCase();
  if (!isFiatOnlineGatewayMethod(normalized)) return 0;
  const canonical = normalized === "wechat_pay" ? "wechat" : normalized;
  if (channelRates && typeof channelRates[canonical] === "number" && Number.isFinite(channelRates[canonical])) {
    return channelRates[canonical];
  }
  if (canonical === "alipay_invoice") return defaultFiatRate;
  return defaultFiatRate;
}

export function computeFinanceCostSummary({
  gmv,
  recharge,
  fiatRecharge,
  paidRecharges,
  paidOrders,
  allSettledOrders,
  orderItems,
  products,
  costData,
  gatewayFeeRate = DEFAULT_FIAT_EFFECTIVE_LOSS_RATE,
  referralCommission = 0,
}: {
  gmv: number;
  recharge: number;
  fiatRecharge?: number;
  paidRecharges?: Array<{
    id?: string | null;
    channel_code?: string | null;
    credited_amount?: number | string | null;
    amount?: number | string | null;
    created_at?: string | null;
  }>;
  paidOrders: Array<{
    id: string;
    total_amount?: number | string | null;
    refunded_amount?: number | string | null;
    addon_amount?: number | string | null;
    status?: string | null;
    payment_status?: string | null;
    payment_method?: string | null;
    created_at?: string | null;
    source?: string | null;
    channel?: string | null;
    order_source?: string | null;
    app_id?: string | null;
    cost_amount?: number | string | null;
    supplier_cost?: number | string | null;
  }>;
  allSettledOrders?: Array<{
    id: string;
    total_amount?: number | string | null;
    refunded_amount?: number | string | null;
    addon_amount?: number | string | null;
    status?: string | null;
    payment_status?: string | null;
    payment_method?: string | null;
    created_at?: string | null;
    source?: string | null;
    channel?: string | null;
    order_source?: string | null;
    app_id?: string | null;
    cost_amount?: number | string | null;
    supplier_cost?: number | string | null;
  }>;
  orderItems: Array<{
    id?: string | null;
    order_id?: string | null;
    product_id?: string | null;
    sku_id?: string | null;
    product_name?: string | null;
    sku_title?: string | null;
    quantity?: number | string | null;
    unit_price?: number | string | null;
    line_total?: number | string | null;
    created_at?: string | null;
  }>;
  products: Array<{
    id: string;
    name: string;
    price?: number | string | null;
    metadata?: Record<string, unknown> | null;
  }>;
  costData?: FinanceCostDataPayload | null;
  gatewayFeeRate?: number;
  referralCommission?: number;
}): FinanceCostSummary {
  const productMap = new Map(products.map((p) => [p.id, p]));

  const fulfillmentMap = costData?.fulfillmentCostByItemId ?? {};
  const skuCostMap = costData?.skuCostBySkuId ?? {};
  const prodCostMap = costData?.productCostByProductId ?? {};
  const skuCostHistoryMap = costData?.skuCostHistoryBySkuId ?? {};
  const prodCostHistoryMap = costData?.productCostHistoryByProductId ?? {};
  const paymentMethodMap = costData?.orderPaymentMethodById ?? {};
  const lockedOrderFeeMap = costData?.lockedFeeByOrderId ?? {};
  const lockedRechargeFeeMap = costData?.lockedFeeByRechargeId ?? {};
  const channelRates = costData?.defaultChannelFeeRates ?? null;
  const orderCreatedAtById = new Map(
    paidOrders.map((ord) => [ord.id, ord.created_at ?? null])
  );
  const orderMetaById = new Map<
    string,
    { totalAmount: number; refundedAmount: number; netAmount: number }
  >();
  for (const ord of paidOrders) {
    const totalAmount = Math.max(0, num(ord.total_amount));
    const refundedAmount = Math.max(0, num(ord.refunded_amount));
    const netAmount =
      ord.payment_status || ord.status || ord.refunded_amount !== undefined
        ? getEffectiveOrderNetAmount({
            status: ord.status ?? "paid",
            payment_status: ord.payment_status ?? "paid",
            total_amount: ord.total_amount,
            refunded_amount: ord.refunded_amount,
          })
        : Math.max(0, totalAmount - refundedAmount);
    orderMetaById.set(ord.id, { totalAmount, refundedAmount, netAmount });
  }
  const orderItemsLineSumByOrderId = new Map<string, number>();
  const orderIdsWithItems = new Set<string>();
  for (const item of orderItems) {
    if (!item.order_id) continue;
    orderIdsWithItems.add(item.order_id);
    orderItemsLineSumByOrderId.set(
      item.order_id,
      (orderItemsLineSumByOrderId.get(item.order_id) ?? 0) + Math.max(0, num(item.line_total))
    );
  }

  let totalCost = 0;
  const rowMap = new Map<
    string,
    {
      id: string;
      productId: string | null;
      skuIdSet: Set<string>;
      skuTitleSet: Set<string>;
      name: string;
      quantity: number;
      salesAmount: number;
      totalCost: number;
      knownCostQty: number;
      costSource: FinanceProductCostRow["costSource"];
    }
  >();

  for (const item of orderItems) {
    const pid = item.product_id || item.product_name || "unknown";
    const p = item.product_id ? productMap.get(item.product_id) : undefined;
    const qty = Math.max(0, num(item.quantity));
    const lineTotal = num(item.line_total);

    let lineCost = 0;
    let known = false;
    let source: FinanceProductCostRow["costSource"] = "unconfigured";

    const actualFulfillment = item.id ? fulfillmentMap[item.id] : undefined;
    const itemTimestamp =
      item.created_at ?? (item.order_id ? orderCreatedAtById.get(item.order_id) ?? null : null);

    const resolveEffectiveMapCost = (
      id: string | null | undefined,
      historyMap: Record<string, MetadataCostHistoryEntry[]>,
      staticMap: Record<string, { costCny: number; source: string }>
    ): { costCny: number; source: string } | null => {
      if (!id) return null;
      const history = historyMap[id];
      if (Array.isArray(history) && history.length > 0) {
        const atTime = resolveCostFromHistoryAtTime(history, itemTimestamp);
        if (atTime.matched) {
          if (atTime.cost && atTime.cost.costCny > 0) {
            return atTime.cost;
          }
          // When history says manual cost was unset at that time, never bleed future manual cost backward;
          // only fall back to non-manual supplier baseline cost if one exists.
          const fallback = staticMap[id];
          if (fallback && fallback.source !== "metadata_cost" && fallback.costCny > 0) {
            return fallback;
          }
          return null;
        }
      }
      const staticEntry = staticMap[id];
      return staticEntry && staticEntry.costCny > 0 ? staticEntry : null;
    };

    const skuCost = resolveEffectiveMapCost(item.sku_id, skuCostHistoryMap, skuCostMap);
    const prodCost = resolveEffectiveMapCost(item.product_id, prodCostHistoryMap, prodCostMap);

    if (actualFulfillment && actualFulfillment.totalCostCny > 0) {
      lineCost = actualFulfillment.totalCostCny;
      known = true;
      source = "supplier_actual";
    } else if (skuCost && skuCost.costCny > 0) {
      lineCost = skuCost.costCny * qty;
      known = true;
      source = "sku_metadata";
    } else if (prodCost && prodCost.costCny > 0) {
      lineCost = prodCost.costCny * qty;
      known = true;
      source = "product_metadata";
    }

    const orderMeta = item.order_id ? orderMetaById.get(item.order_id) : undefined;
    const orderLineSum = item.order_id ? orderItemsLineSumByOrderId.get(item.order_id) ?? 0 : 0;
    // Align product salesAmount with discounted net paid GMV (coupon + partial refund pro-rata)
    const effectiveLineSales =
      orderMeta && orderLineSum > 0 ? lineTotal * (orderMeta.netAmount / orderLineSum) : lineTotal;
    // Scale item cost proportionally by unrefunded share so partial refunds don't overstate cost
    const netCostRatio =
      orderMeta && orderMeta.totalAmount > 0
        ? Math.max(0, Math.min(1, (orderMeta.totalAmount - orderMeta.refundedAmount) / orderMeta.totalAmount))
        : 1;
    const effectiveLineCost = lineCost * netCostRatio;

    totalCost += effectiveLineCost;

    const cur = rowMap.get(pid) ?? {
      id: pid,
      productId: item.product_id ?? null,
      skuIdSet: new Set<string>(),
      skuTitleSet: new Set<string>(),
      name: p?.name ?? item.product_name ?? "未知商品",
      quantity: 0,
      salesAmount: 0,
      totalCost: 0,
      knownCostQty: 0,
      costSource: source,
    };
    if (!cur.productId && item.product_id) {
      cur.productId = item.product_id;
    }
    if (item.sku_id) {
      cur.skuIdSet.add(item.sku_id);
    }
    if (item.sku_title) {
      cur.skuTitleSet.add(item.sku_title);
    }
    cur.quantity += qty;
    cur.salesAmount += effectiveLineSales;
    cur.totalCost += effectiveLineCost;
    if (known) {
      cur.knownCostQty += qty;
      if (cur.costSource === "unconfigured" || source === "supplier_actual") {
        cur.costSource = source;
      }
    }
    rowMap.set(pid, cur);
  }

  let apiOrdersGmv = 0;
  let apiOrdersCost = 0;
  let apiFallbackCostWithoutItems = 0;
  let gatewayEligibleAmount = 0;
  let orderGatewayFee = 0;
  let balancePaidAmount = 0;

  for (const ord of paidOrders) {
    const amt =
      ord.payment_status || ord.status || ord.refunded_amount !== undefined
        ? getEffectiveOrderNetAmount({
            status: ord.status ?? "paid",
            payment_status: ord.payment_status ?? "paid",
            total_amount: ord.total_amount,
            refunded_amount: ord.refunded_amount,
          })
        : num(ord.total_amount);
    const method = String(ord.payment_method ?? paymentMethodMap[ord.id] ?? "").trim().toLowerCase();
    if (method === "balance") {
      balancePaidAmount += amt;
    }

    const isApi =
      ord.source === "api" ||
      ord.channel === "api" ||
      ord.order_source === "api" ||
      Boolean(ord.app_id);
    if (isApi) {
      apiOrdersGmv += amt;
      const explicitApiCost = num(ord.cost_amount ?? ord.supplier_cost ?? 0);
      if (explicitApiCost > 0) {
        apiOrdersCost += explicitApiCost;
        // Avoid double-counting items already costed in orderItems above, and never invent a fake 72% fallback cost.
        if (!orderIdsWithItems.has(ord.id)) {
          apiFallbackCostWithoutItems += explicitApiCost;
        }
      }
    }
  }

  // Gateway fees are incurred when fiat payment is captured and are NOT refunded when orders are refunded (especially to wallet balance).
  const feeOrdersPool = Array.isArray(allSettledOrders) && allSettledOrders.length > 0 ? allSettledOrders : paidOrders;
  for (const ord of feeOrdersPool) {
    const grossAmt = Math.max(0, num(ord.total_amount));
    const method = String(ord.payment_method ?? paymentMethodMap[ord.id] ?? "").trim().toLowerCase();
    if (method === "balance" || grossAmt <= 0) continue;
    const locked = lockedOrderFeeMap[ord.id];
    if (locked && Number.isFinite(locked.feeAmount)) {
      if (locked.rate !== 0 || isFiatOnlineGatewayMethod(method)) {
        gatewayEligibleAmount += grossAmt;
      }
      orderGatewayFee += locked.feeAmount;
    } else if (isFiatOnlineGatewayMethod(method)) {
      gatewayEligibleAmount += grossAmt;
      const fallbackRate = resolveUnlockedChannelEffectiveLossRate(
        method,
        getFiatGatewayFeeRate(method, gatewayFeeRate, channelRates),
        ord.created_at
      );
      orderGatewayFee += grossAmt * fallbackRate;
    }
  }
  totalCost += apiFallbackCostWithoutItems;

  const productCostRows: FinanceProductCostRow[] = Array.from(rowMap.values())
    .map((row) => {
      const avgPrice = row.quantity > 0 ? row.salesAmount / row.quantity : 0;
      const hasKnownCost = row.knownCostQty > 0;
      const avgCost = hasKnownCost && row.quantity > 0 ? row.totalCost / row.quantity : null;
      const profit = row.salesAmount - row.totalCost;
      const marginNumber = row.salesAmount > 0 ? (profit / row.salesAmount) * 100 : 0;
      return {
        id: row.id,
        productId: row.productId,
        skuIds: Array.from(row.skuIdSet),
        skuTitles: Array.from(row.skuTitleSet),
        name: row.name,
        price: avgPrice,
        cost: avgCost,
        costSource: hasKnownCost ? row.costSource : "unconfigured",
        quantity: row.quantity,
        salesAmount: row.salesAmount,
        totalCost: row.totalCost,
        profit,
        margin: row.salesAmount > 0 ? `${marginNumber.toFixed(1)}%` : "—",
        marginNumber,
      };
    })
    .sort((a, b) => b.salesAmount - a.salesAmount);

  const unconfiguredCostItemCount = productCostRows.filter((r) => r.cost === null).length;

  // Deduplicated net cash inflow: direct non-balance order payments + account recharges (avoids counting balance recharge + balance spend twice)
  const revenue = Number((Math.max(0, gmv - balancePaidAmount) + recharge).toFixed(2));
  const grossProfit = gmv - totalCost;
  const grossMarginNumber = gmv > 0 ? (grossProfit / gmv) * 100 : 0;
  const grossMargin = gmv > 0 ? `${grossMarginNumber.toFixed(1)}%` : "—";
  // Gateway fee uses each transaction's immutable locked fee_snapshot first; falls back to current channel rate (default 1% net merchant loss = 3% channel + 1% withdrawal - 3% buyer) for legacy rows. Balance & USDT are 0%.
  const rechargeGatewayFee = Array.isArray(paidRecharges)
    ? paidRecharges.reduce((sum, row) => {
        const locked = row.id ? lockedRechargeFeeMap[row.id] : undefined;
        if (locked && Number.isFinite(locked.feeAmount)) {
          return sum + locked.feeAmount;
        }
        const rate = resolveUnlockedChannelEffectiveLossRate(
          row.channel_code,
          getFiatGatewayFeeRate(row.channel_code, gatewayFeeRate, channelRates),
          row.created_at
        );
        if (rate === 0) return sum;
        return sum + num(row.credited_amount ?? row.amount) * rate;
      }, 0)
    : (fiatRecharge !== undefined ? fiatRecharge : 0) * gatewayFeeRate;
  const gatewayFee = Number((orderGatewayFee + rechargeGatewayFee).toFixed(2));
  const safeReferralCommission = Number(Math.max(0, num(referralCommission)).toFixed(2));
  const netProfit = Number((grossProfit - gatewayFee - safeReferralCommission).toFixed(2));

  return {
    revenue,
    gmv,
    recharge,
    totalCost,
    grossProfit,
    grossMargin,
    grossMarginNumber,
    gatewayEligibleAmount,
    balancePaidAmount,
    gatewayFee,
    referralCommission: safeReferralCommission,
    netProfit,
    unconfiguredCostItemCount,
    apiOrdersGmv,
    apiOrdersCost,
    productCostRows,
  };
}
