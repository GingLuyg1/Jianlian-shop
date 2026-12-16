import { NextResponse } from "next/server";

import { requireApiAdmin } from "@/lib/admin/api-auth";
import { extractMetadataCostCny } from "@/lib/admin/metadata-cost.mjs";
import {
  computeFinanceCostSummary,
  isFiatOnlineGatewayMethod,
  type FinanceCostDataPayload,
  type LockedFeeRecord,
} from "@/lib/admin/finance-cost";
import { resolveStorefrontUsdtRate } from "@/lib/payments/storefront-usdt-rate";
import {
  extractLockedFeeSnapshot,
  FINANCE_CHANNEL_ORDER,
  loadFinanceChannelFeeConfig,
  resolveUnlockedChannelEffectiveLossRate,
} from "@/lib/finance/channel-fee-config";
import {
  EFFECTIVE_PAID_PAYMENT_STATUSES,
  getEffectiveOrderNetAmount,
  getEffectiveOrderRefundedAmount,
  isEffectivePaidOrder,
  POSTGREST_CLOSED_ORDER_STATUS_LIST,
  summarizeSucceededRefundsByOrder,
} from "@/lib/reports/order-revenue-metrics";
import {
  chunkArray,
  formatShanghaiDateKey,
  getShanghaiDayBoundsIso,
  POSTGREST_PAGE_SIZE,
  selectAllPaginated,
} from "@/lib/supabase/paginated-select";
import {
  SUCCEEDED_REFUND_STATUSES,
  summarizeRefundBreakdown,
} from "@/lib/refunds/refund-breakdown";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const DEFAULT_USD_CNY_RATE = Number(process.env.CNY_USDT_FIXED_RATE || "7.2") || 7.2;
const SUMMARY_MAX_ROWS = 100000;

const PAID_RECHARGE_STATUSES = new Set(["paid", "succeeded", "success", "completed"]);

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function safeNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function extractExplicitCostCny(
  metadata: unknown,
  fallbackUsdCnyRate: number
): { costCny: number; source: string } | null {
  return extractMetadataCostCny(metadata, { fallbackUsdCnyRate });
}

export async function GET(request: Request) {
  const admin = await requireApiAdmin();
  if (!admin.ok) return admin.response;

  const url = new URL(request.url);
  const todayKey = formatShanghaiDateKey(new Date());
  const rawFrom = (url.searchParams.get("from") || todayKey).trim();
  const rawTo = (url.searchParams.get("to") || rawFrom).trim();

  const fromBounds = getShanghaiDayBoundsIso(rawFrom);
  const toBounds = getShanghaiDayBoundsIso(rawTo);
  if (!fromBounds || !toBounds) {
    return NextResponse.json({ error: "日期参数格式无效，应为 YYYY-MM-DD" }, { status: 400 });
  }
  if (rawFrom > rawTo) {
    return NextResponse.json({ error: "开始日期不能晚于结束日期" }, { status: 400 });
  }

  const startIso = fromBounds.startIso;
  const endIso = toBounds.endIso;
  const service = getSupabaseServiceRoleClient() ?? admin.supabase;
  const warnings: string[] = [];

  const [ordersRes, rechargesRes, sessionsRes, feeConfig, rangeRefundsRes] = await Promise.all([
    selectAllPaginated<{
      id: string;
      total_amount: number | string | null;
      refunded_amount: number | string | null;
      payment_method: string | null;
      payment_status: string | null;
      status: string | null;
      created_at: string;
    }>(
      (from, to) =>
        service
          .from("orders")
          .select("id,total_amount,refunded_amount,payment_method,payment_status,status,created_at")
          .in("payment_status", [...EFFECTIVE_PAID_PAYMENT_STATUSES])
          .not("status", "in", POSTGREST_CLOSED_ORDER_STATUS_LIST)
          .gte("created_at", startIso)
          .lte("created_at", endIso)
          .order("created_at", { ascending: false })
          .range(from, to),
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: SUMMARY_MAX_ROWS }
    ),
    selectAllPaginated<{
      id: string;
      amount: number | string | null;
      credited_amount: number | string | null;
      channel_code: string | null;
      status: string | null;
      created_at: string;
    }>(
      (from, to) =>
        service
          .from("account_recharges")
          .select("id,amount,credited_amount,channel_code,status,created_at")
          .gte("created_at", startIso)
          .lte("created_at", endIso)
          .order("created_at", { ascending: false })
          .range(from, to),
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: SUMMARY_MAX_ROWS }
    ),
    selectAllPaginated<{
      business_type: string | null;
      business_id: string | null;
      channel_code: string | null;
      status: string | null;
      requested_amount: number | string | null;
      payable_amount: number | string | null;
      metadata: Record<string, unknown> | null;
      created_at: string;
    }>(
      (from, to) =>
        service
          .from("payment_sessions")
          .select("business_type,business_id,channel_code,status,requested_amount,payable_amount,metadata,created_at")
          .eq("status", "paid")
          .gte("created_at", startIso)
          .lte("created_at", endIso)
          .order("created_at", { ascending: false })
          .range(from, to),
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: SUMMARY_MAX_ROWS }
    ),
    loadFinanceChannelFeeConfig(service),
    selectAllPaginated<Record<string, unknown>>(
      (from, to) =>
        service
          .from("refund_requests")
          .select("id,order_id,status,refund_method,provider_status,approved_amount,requested_amount,completed_at,created_at,orders(payment_method)")
          .in("status", [...SUCCEEDED_REFUND_STATUSES])
          .or(`and(completed_at.gte.${startIso},completed_at.lte.${endIso}),and(completed_at.is.null,created_at.gte.${startIso},created_at.lte.${endIso})`)
          .order("created_at", { ascending: false })
          .range(from, to) as unknown as PromiseLike<{
          data: Record<string, unknown>[] | null;
          error: { code?: string; message?: string } | null;
        }>,
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: SUMMARY_MAX_ROWS }
    ),
  ]);

  const refundStats = summarizeRefundBreakdown(rangeRefundsRes.error ? [] : rangeRefundsRes.rows);

  if (ordersRes.error) warnings.push("已支付订单读取失败");
  if (rechargesRes.error) warnings.push("充值流水读取失败");
  if (sessionsRes.error) warnings.push("支付渠道会话读取失败");

  const rawPaidOrders = ordersRes.error ? [] : ordersRes.rows;
  const paidRecharges = (rechargesRes.error ? [] : rechargesRes.rows).filter((row) =>
    PAID_RECHARGE_STATUSES.has(String(row.status ?? "").trim().toLowerCase())
  );
  const paidSessions = sessionsRes.error ? [] : sessionsRes.rows;

  const rawPaidOrderIds = rawPaidOrders.map((row) => row.id);
  const rawOrderIdChunks = chunkArray(rawPaidOrderIds, 200);
  const refundRows: Array<{
    order_id?: string | null;
    status?: string | null;
    approved_amount?: number | string | null;
    requested_amount?: number | string | null;
  }> = [];

  if (rawOrderIdChunks.length > 0) {
    const refundChunkResults = await Promise.all(
      rawOrderIdChunks.map((ids) =>
        service
          .from("refund_requests")
          .select("order_id,status,approved_amount,requested_amount")
          .eq("status", "succeeded")
          .in("order_id", ids)
      )
    );
    for (const res of refundChunkResults) {
      if (!res.error && Array.isArray(res.data)) {
        refundRows.push(...(res.data as typeof refundRows));
      }
    }
  }
  const approvedRefundByOrderId = summarizeSucceededRefundsByOrder(refundRows);

  const paidOrders = rawPaidOrders
    .filter((row) => isEffectivePaidOrder(row, approvedRefundByOrderId.get(row.id)))
    .map((row) => ({
      ...row,
      refunded_amount: getEffectiveOrderRefundedAmount(row, approvedRefundByOrderId.get(row.id)),
    }));

  const paidOrderIds = paidOrders.map((row) => row.id);
  const orderIdChunks = chunkArray(paidOrderIds, 200);

  const orderItems: FinanceCostDataPayload["orderItems"] = [];
  const fulfillmentRows: Array<{
    order_item_id?: string | null;
    supplier?: string | null;
    status?: string | null;
    supplier_unit_price?: number | string | null;
    supplier_total_price?: number | string | null;
  }> = [];

  if (orderIdChunks.length > 0) {
    const [itemChunkResults, sfrChunkResults] = await Promise.all([
      Promise.all(
        orderIdChunks.map((ids) =>
          service
            .from("order_items")
            .select("id,order_id,product_id,sku_id,product_name,sku_title,quantity,unit_price,line_total,created_at")
            .in("order_id", ids)
        )
      ),
      Promise.all(
        orderIdChunks.map((ids) =>
          service
            .from("supplier_fulfillment_requests")
            .select("order_item_id,supplier,status,supplier_unit_price,supplier_total_price")
            .in("order_id", ids)
        )
      ),
    ]);

    for (const res of itemChunkResults) {
      if (res.error) {
        warnings.push("订单商品明细部分读取失败");
        continue;
      }
      if (Array.isArray(res.data)) {
        orderItems.push(...(res.data as FinanceCostDataPayload["orderItems"]));
      }
    }

    for (const res of sfrChunkResults) {
      if (res.error) {
        warnings.push("供应商采购成本部分读取失败");
        continue;
      }
      if (Array.isArray(res.data)) {
        fulfillmentRows.push(...(res.data as typeof fulfillmentRows));
      }
    }
  }

  const skuIds = Array.from(new Set(orderItems.map((i) => i.sku_id).filter((v): v is string => Boolean(v))));
  const productIds = Array.from(new Set(orderItems.map((i) => i.product_id).filter((v): v is string => Boolean(v))));

  const skuChunks = chunkArray(skuIds, 200);
  const productChunks = chunkArray(productIds, 200);

  const [skuChunkResults, productChunkResults] = await Promise.all([
    Promise.all(
      skuChunks.map((ids) =>
        service.from("product_skus").select("id,product_id,price,metadata").in("id", ids)
      )
    ),
    Promise.all(
      productChunks.map((ids) =>
        service.from("products").select("id,name,price,metadata").in("id", ids)
      )
    ),
  ]);

  const orderPaymentMethodById: Record<string, string> = {};
  for (const row of paidOrders) {
    orderPaymentMethodById[row.id] = String(row.payment_method ?? "").trim().toLowerCase();
  }

  const fulfillmentCostByItemId: FinanceCostDataPayload["fulfillmentCostByItemId"] = {};
  for (const row of fulfillmentRows) {
    if (!row.order_item_id) continue;
    const unitPrice = toFiniteNumber(row.supplier_unit_price);
    const totalPrice = toFiniteNumber(row.supplier_total_price);
    if ((totalPrice !== null && totalPrice > 0) || (unitPrice !== null && unitPrice > 0)) {
      const existing = fulfillmentCostByItemId[row.order_item_id];
      const statusUpper = String(row.status ?? "").toUpperCase();
      if (!existing || statusUpper === "FULFILLED" || statusUpper === "COMPLETED") {
        fulfillmentCostByItemId[row.order_item_id] = {
          unitCostCny: unitPrice ?? totalPrice ?? 0,
          totalCostCny: totalPrice ?? unitPrice ?? 0,
          supplier: String(row.supplier ?? ""),
          status: String(row.status ?? ""),
        };
      }
    }
  }

  const liveUsdCnyRate = await resolveStorefrontUsdtRate({ service })
    .then((r) => (Number.isFinite(r?.rate) && r.rate >= 5 && r.rate <= 12 ? r.rate : DEFAULT_USD_CNY_RATE))
    .catch(() => DEFAULT_USD_CNY_RATE);

  const skuCostBySkuId: FinanceCostDataPayload["skuCostBySkuId"] = {};
  for (const res of skuChunkResults) {
    if (!res.error && Array.isArray(res.data)) {
      for (const row of res.data as Array<{ id: string; metadata: unknown }>) {
        const extracted = extractExplicitCostCny(row.metadata, liveUsdCnyRate);
        if (extracted) {
          skuCostBySkuId[row.id] = extracted;
        }
      }
    }
  }

  const productCostByProductId: FinanceCostDataPayload["productCostByProductId"] = {};
  const products: Array<{ id: string; name: string; price?: number | string | null; metadata?: Record<string, unknown> | null }> = [];
  for (const res of productChunkResults) {
    if (!res.error && Array.isArray(res.data)) {
      for (const row of res.data as Array<{
        id: string;
        name?: string | null;
        price?: number | string | null;
        metadata?: Record<string, unknown> | null;
      }>) {
        products.push({
          id: row.id,
          name: String(row.name ?? ""),
          price: row.price ?? null,
          metadata: row.metadata ?? null,
        });
        const extracted = extractExplicitCostCny(row.metadata, liveUsdCnyRate);
        if (extracted) {
          productCostByProductId[row.id] = extracted;
        }
      }
    }
  }

  const rangeGmv = Number(
    paidOrders.reduce((sum, o) => sum + getEffectiveOrderNetAmount(o), 0).toFixed(2)
  );
  const rangeRechargeAmount = paidRecharges.reduce(
    (sum, r) => sum + safeNumber(r.credited_amount ?? r.amount),
    0
  );
  const rangeFiatRechargeAmount = paidRecharges
    .filter((r) => isFiatOnlineGatewayMethod(r.channel_code))
    .reduce((sum, r) => sum + safeNumber(r.credited_amount ?? r.amount), 0);

  const defaultChannelFeeRates: Record<string, number> = {};
  for (const code of FINANCE_CHANNEL_ORDER) {
    defaultChannelFeeRates[code] = feeConfig.channels[code].effectiveLossRate;
  }

  const lockedFeeByOrderId: Record<string, LockedFeeRecord> = {};
  const lockedFeeByRechargeId: Record<string, LockedFeeRecord> = {};
  for (const session of paidSessions) {
    const snap = extractLockedFeeSnapshot(session.metadata);
    if (!snap || !session.business_id) continue;
    const rec: LockedFeeRecord = {
      rate: snap.effective_loss_rate,
      feeAmount: snap.locked_fee_amount,
      feeBaseAmount: snap.fee_base_amount,
      locked: true,
    };
    const bType = String(session.business_type ?? "").trim().toLowerCase();
    if (bType === "order") {
      lockedFeeByOrderId[String(session.business_id)] = rec;
    } else if (bType === "recharge" || bType === "account_recharge") {
      lockedFeeByRechargeId[String(session.business_id)] = rec;
    }
  }

  const costData: FinanceCostDataPayload = {
    fulfillmentCostByItemId,
    skuCostBySkuId,
    productCostByProductId,
    orderPaymentMethodById,
    lockedFeeByOrderId,
    lockedFeeByRechargeId,
    defaultChannelFeeRates,
    orderItems,
  };

  const summary = computeFinanceCostSummary({
    gmv: rangeGmv,
    recharge: rangeRechargeAmount,
    fiatRecharge: rangeFiatRechargeAmount,
    paidRecharges,
    paidOrders,
    orderItems,
    products,
    costData,
    gatewayFeeRate: feeConfig.channels.alipay.effectiveLossRate,
  });

  // Normalize channel codes (e.g. wechat_pay -> wechat) and include paid account_recharges that do not create a payment_sessions row (such as USDT-BEP20 / USDT-TRC20 recharges).
  const normalizeChannelCode = (raw: string | null | undefined) => {
    const code = String(raw ?? "").trim().toLowerCase();
    if (code === "wechat_pay") return "wechat";
    return code;
  };
  const paidSessionRechargeIds = new Set(
    paidSessions
      .filter((row) => ["recharge", "account_recharge"].includes(String(row.business_type ?? "").trim().toLowerCase()) && row.business_id)
      .map((row) => String(row.business_id))
  );
  const directRechargesWithoutSession = paidRecharges.filter(
    (row) => !paidSessionRechargeIds.has(String(row.id))
  );

  const paidOrderById = new Map(paidOrders.map((row) => [String(row.id), row]));
  const rawOrderIdSet = new Set(rawPaidOrders.map((row) => String(row.id)));

  const channelStats = FINANCE_CHANNEL_ORDER.map((code) => {
    const ch = feeConfig.channels[code];
    const matchedSessions = paidSessions.filter((row) => normalizeChannelCode(row.channel_code) === ch.code);
    const matchedDirectRecharges = directRechargesWithoutSession.filter(
      (row) => normalizeChannelCode(row.channel_code) === ch.code
    );
    const count = matchedSessions.length + matchedDirectRecharges.length;

    let sessionAmount = 0;
    let sessionFee = 0;
    let lockedCount = 0;
    for (const row of matchedSessions) {
      const rawBaseAmt = safeNumber(row.requested_amount ?? row.payable_amount);
      const bType = String(row.business_type ?? "").trim().toLowerCase();
      const bId = row.business_id ? String(row.business_id) : "";
      let effectiveAmt = rawBaseAmt;
      let orderWasAdjusted = false;
      if (bType === "order" && bId) {
        const matchedOrder = paidOrderById.get(bId);
        if (matchedOrder) {
          effectiveAmt = getEffectiveOrderNetAmount(matchedOrder);
          if (Math.abs(effectiveAmt - rawBaseAmt) > 0.005 || safeNumber(matchedOrder.refunded_amount) > 0) {
            orderWasAdjusted = true;
          }
        } else if (rawOrderIdSet.has(bId)) {
          // Order exists in range but was fully refunded / cancelled
          effectiveAmt = 0;
          orderWasAdjusted = true;
        }
      }
      sessionAmount += effectiveAmt;
      const snap = extractLockedFeeSnapshot(row.metadata);
      if (snap) {
        lockedCount += 1;
        if (effectiveAmt <= 0) {
          // Fully refunded order contributes 0 effective loss
        } else if (orderWasAdjusted || Math.abs(effectiveAmt - snap.fee_base_amount) > 0.005) {
          sessionFee += Number((effectiveAmt * snap.effective_loss_rate).toFixed(2));
        } else {
          sessionFee += snap.locked_fee_amount;
        }
      } else {
        const fallbackRate = resolveUnlockedChannelEffectiveLossRate(
          ch.code,
          ch.effectiveLossRate,
          row.created_at
        );
        sessionFee += effectiveAmt * fallbackRate;
      }
    }

    const directRechargeAmount = matchedDirectRecharges.reduce(
      (sum, row) => sum + safeNumber(row.credited_amount ?? row.amount),
      0
    );
    const directRechargeFee = matchedDirectRecharges.reduce((sum, row) => {
      const amt = safeNumber(row.credited_amount ?? row.amount);
      const fallbackRate = resolveUnlockedChannelEffectiveLossRate(
        ch.code,
        ch.effectiveLossRate,
        row.created_at
      );
      return sum + amt * fallbackRate;
    }, 0);

    const amount = Number((sessionAmount + directRechargeAmount).toFixed(2));
    const fee = Number((sessionFee + directRechargeFee).toFixed(2));
    const net = Number((amount - fee).toFixed(2));
    const weightedRate = amount > 0 ? Number((fee / amount).toFixed(4)) : ch.effectiveLossRate;

    return {
      code: ch.code,
      label: ch.label,
      feeRate: ch.effectiveLossRate,
      weightedRate,
      gatewayRate: ch.gatewayRate,
      invoiceRate: ch.invoiceRate,
      withdrawalRate: ch.withdrawalRate,
      buyerRate: ch.buyerRate,
      merchantSubsidyRate: ch.merchantSubsidyRate,
      note: ch.note ?? "",
      count,
      lockedCount,
      amount,
      fee,
      net,
    };
  });

  return NextResponse.json({
    range: { from: rawFrom, to: rawTo },
    feeConfig,
    metrics: {
      rangeGmv: summary.gmv,
      rangeRechargeAmount: summary.recharge,
      totalRevenue: summary.revenue,
      balancePaidAmount: summary.balancePaidAmount,
      paidOrderCount: paidOrders.length,
      paidRechargeCount: paidRecharges.length,
      totalCost: summary.totalCost,
      grossProfit: summary.grossProfit,
      grossMargin: summary.grossMargin,
      gatewayFee: summary.gatewayFee,
      netProfit: summary.netProfit,
      unconfiguredCostItemCount: summary.unconfiguredCostItemCount,
      productCostRows: summary.productCostRows,
      channelStats,
      refundStats,
    },
    truncated: Boolean(ordersRes.truncated || rechargesRes.truncated || sessionsRes.truncated),
    warnings: Array.from(new Set(warnings)),
  });
}
