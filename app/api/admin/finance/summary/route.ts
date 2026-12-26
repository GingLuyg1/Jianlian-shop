import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import { createKeyedTtlCache } from "@/lib/cache/server-memory-cache";
import { extractMetadataCostCny, normalizeCostHistory } from "@/lib/admin/metadata-cost.mjs";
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
const MAX_FINANCE_SPAN_DAYS = 366;

const PAID_RECHARGE_STATUSES = new Set(["paid", "succeeded", "success", "completed"]);

const financeSummaryCache = createKeyedTtlCache<Record<string, unknown>>({
  ttlMs: 60_000,
  maxEntries: 20,
  namespaces: ["dashboard_series"],
});

// Project only the tiny cost sub-keys from JSONB metadata instead of pulling entire metadata blobs.
const COST_META_PROJECTION = [
  "cost_price_cny:metadata->>cost_price_cny",
  "cost_price:metadata->>cost_price",
  "cost_history:metadata->cost_history",
  "supplier_last_synced_cost_cny:metadata->>supplier_last_synced_cost_cny",
  "supplier_last_synced_usd_cost:metadata->>supplier_last_synced_usd_cost",
  "usd_cost:metadata->>usd_cost",
  "supplier_last_synced_rate:metadata->>supplier_last_synced_rate",
  "usd_cny_rate:metadata->>usd_cny_rate",
  "supplier_cost_cny:metadata->>supplier_cost_cny",
  "supplier_cost:metadata->>supplier_cost",
  "supplier_unit_cost:metadata->>supplier_unit_cost",
  "supplier_cost_currency:metadata->>supplier_cost_currency",
  "supplier_currency:metadata->>supplier_currency",
].join(",");

function pickProjectedCostMeta(row: Record<string, unknown>): Record<string, unknown> {
  if (row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)) {
    return row.metadata as Record<string, unknown>;
  }
  return {
    cost_price_cny: row.cost_price_cny,
    cost_price: row.cost_price,
    cost_history: row.cost_history,
    supplier_last_synced_cost_cny: row.supplier_last_synced_cost_cny,
    supplier_last_synced_usd_cost: row.supplier_last_synced_usd_cost,
    usd_cost: row.usd_cost,
    supplier_last_synced_rate: row.supplier_last_synced_rate,
    usd_cny_rate: row.usd_cny_rate,
    supplier_cost_cny: row.supplier_cost_cny,
    supplier_cost: row.supplier_cost,
    supplier_unit_cost: row.supplier_unit_cost,
    supplier_cost_currency: row.supplier_cost_currency,
    supplier_currency: row.supplier_currency,
  };
}

function getSessionFeeMeta(row: { fee_snapshot?: unknown; metadata?: Record<string, unknown> | null }): unknown {
  if (row.fee_snapshot && typeof row.fee_snapshot === "object") {
    return { fee_snapshot: row.fee_snapshot };
  }
  return row.metadata ?? null;
}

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
  const admin = await requireApiSuperAdmin();
  if (!admin.ok) return admin.response;

  const url = new URL(request.url);
  const todayKey = formatShanghaiDateKey(new Date());
  const rawFrom = (url.searchParams.get("from") || todayKey).trim();
  const rawTo = (url.searchParams.get("to") || rawFrom).trim();
  const forceFresh = url.searchParams.get("refresh") === "1";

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
  const spanDays = Math.floor((Date.parse(endIso) - Date.parse(startIso)) / 86_400_000) + 1;
  if (!Number.isFinite(spanDays) || spanDays > MAX_FINANCE_SPAN_DAYS) {
    return NextResponse.json(
      { error: `单次财务汇总查询跨度不能超过 ${MAX_FINANCE_SPAN_DAYS} 天` },
      { status: 400 }
    );
  }

  const service = getSupabaseServiceRoleClient() ?? admin.supabase;
  const cacheKey = `${rawFrom}:${rawTo}`;

  const payload = await financeSummaryCache.getOrLoad(
    cacheKey,
    async () => {
      const warnings: string[] = [];

      const [ordersRes, rechargesRes, sessionsRes, feeConfig, rangeRefundsRes, commissionsRes] = await Promise.all([
        selectAllPaginated<{
          id: string;
          total_amount: number | string | null;
          refunded_amount: number | string | null;
          addon_amount: number | string | null;
          payment_method: string | null;
          payment_status: string | null;
          status: string | null;
          created_at: string;
        }>(
          (from, to) =>
            service
              .from("orders")
              .select("id,total_amount,refunded_amount,addon_amount,payment_method,payment_status,status,created_at")
              .in("payment_status", ["paid", "partially_refunded", "refunded"])
              .not("status", "in", "(cancelled,expired,failed,closed)")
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
          fee_snapshot?: unknown;
          metadata?: Record<string, unknown> | null;
          created_at: string;
        }>(
          (from, to) =>
            service
              .from("payment_sessions")
              .select("business_type,business_id,channel_code,status,requested_amount,payable_amount,fee_snapshot:metadata->fee_snapshot,created_at")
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
        selectAllPaginated<{ id: string; order_id: string | null; commission_amount: number | string | null; status: string | null }>(
          (from, to) =>
            service
              .from("referral_commissions")
              .select("id,order_id,commission_amount,status")
              .in("status", ["pending", "available", "withdrawn"])
              .gte("created_at", startIso)
              .lte("created_at", endIso)
              .order("created_at", { ascending: false })
              .range(from, to),
          { pageSize: POSTGREST_PAGE_SIZE, maxRows: SUMMARY_MAX_ROWS }
        ),
      ]);

      const rangeRefundRows = rangeRefundsRes.error ? [] : rangeRefundsRes.rows;
      const refundStats = summarizeRefundBreakdown(rangeRefundRows);

      if (ordersRes.error) warnings.push("已支付订单读取失败");
      if (rechargesRes.error) warnings.push("充值流水读取失败");
      if (sessionsRes.error) warnings.push("支付渠道会话读取失败");
      if (commissionsRes.error) warnings.push("返佣成本读取失败");
      const referralCommission = Number(
        (commissionsRes.error ? [] : commissionsRes.rows)
          .reduce((sum, row) => sum + safeNumber(row.commission_amount), 0)
          .toFixed(2)
      );

      const rawPaidOrders = ordersRes.error ? [] : ordersRes.rows;
      const paidRecharges = (rechargesRes.error ? [] : rechargesRes.rows).filter((row) =>
        PAID_RECHARGE_STATUSES.has(String(row.status ?? "").trim().toLowerCase())
      );
      const paidSessions = sessionsRes.error ? [] : sessionsRes.rows;

      // Reuse already-fetched rangeRefundRows first, and only query refund_requests for the rare
      // partially_refunded orders whose refund occurred outside [startIso, endIso] and was not yet mirrored to orders.refunded_amount.
      const refundRows: Array<{
        order_id?: string | null;
        status?: string | null;
        approved_amount?: number | string | null;
        requested_amount?: number | string | null;
      }> = [];
      const coveredRefundOrderIds = new Set<string>();
      for (const r of rangeRefundRows) {
        const orderId = typeof r.order_id === "string" ? r.order_id : null;
        if (orderId) coveredRefundOrderIds.add(orderId);
        refundRows.push({
          order_id: orderId,
          status: typeof r.status === "string" ? r.status : null,
          approved_amount: r.approved_amount as number | string | null,
          requested_amount: r.requested_amount as number | string | null,
        });
      }

      const missingPartialOrderIds = rawPaidOrders
        .filter(
          (row) =>
            row.payment_status === "partially_refunded" &&
            safeNumber(row.refunded_amount) <= 0 &&
            !coveredRefundOrderIds.has(row.id)
        )
        .map((row) => row.id);

      if (missingPartialOrderIds.length > 0) {
        const extraChunks = chunkArray(missingPartialOrderIds, 200);
        const extraResults = await Promise.all(
          extraChunks.map((ids) =>
            service
              .from("refund_requests")
              .select("order_id,status,approved_amount,requested_amount")
              .in("status", [...SUCCEEDED_REFUND_STATUSES])
              .in("order_id", ids)
          )
        );
        for (const res of extraResults) {
          if (!res.error && Array.isArray(res.data)) {
            refundRows.push(...(res.data as typeof refundRows));
          }
        }
      }
      const approvedRefundByOrderId = summarizeSucceededRefundsByOrder(refundRows);

      const allSettledOrders = rawPaidOrders.map((row) => ({
        ...row,
        refunded_amount: getEffectiveOrderRefundedAmount(row, approvedRefundByOrderId.get(row.id)),
      }));
      const paidOrders = allSettledOrders.filter((row) => {
        if (isEffectivePaidOrder(row, approvedRefundByOrderId.get(row.id))) return true;
        // Preserve orders where non-refundable addon_amount leaves positive retained revenue after refund
        const netRemaining = Math.max(0, safeNumber(row.total_amount) - safeNumber(row.refunded_amount));
        return safeNumber(row.addon_amount) > 0 && netRemaining > 0.005;
      });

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
            service.from("product_skus").select(`id,product_id,price,${COST_META_PROJECTION}`).in("id", ids)
          )
        ),
        Promise.all(
          productChunks.map((ids) =>
            service.from("products").select(`id,name,price,${COST_META_PROJECTION}`).in("id", ids)
          )
        ),
      ]);

      const orderPaymentMethodById: Record<string, string> = {};
      for (const row of allSettledOrders) {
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
      const skuCostHistoryBySkuId: NonNullable<FinanceCostDataPayload["skuCostHistoryBySkuId"]> = {};
      for (const res of skuChunkResults) {
        if (!res.error && Array.isArray(res.data)) {
          for (const row of res.data as unknown as Array<Record<string, unknown>>) {
            const id = typeof row.id === "string" ? row.id : "";
            if (!id) continue;
            const costMeta = pickProjectedCostMeta(row);
            const history = normalizeCostHistory(costMeta.cost_history);
            if (history.length > 0) {
              skuCostHistoryBySkuId[id] = history;
            }
            const extracted = extractExplicitCostCny(costMeta, liveUsdCnyRate);
            if (extracted) {
              skuCostBySkuId[id] = extracted;
            }
          }
        }
      }

      const productCostByProductId: FinanceCostDataPayload["productCostByProductId"] = {};
      const productCostHistoryByProductId: NonNullable<FinanceCostDataPayload["productCostHistoryByProductId"]> = {};
      const products: Array<{ id: string; name: string; price?: number | string | null; metadata?: Record<string, unknown> | null }> = [];
      for (const res of productChunkResults) {
        if (!res.error && Array.isArray(res.data)) {
          for (const row of res.data as unknown as Array<Record<string, unknown>>) {
            const id = typeof row.id === "string" ? row.id : "";
            if (!id) continue;
            const costMeta = pickProjectedCostMeta(row);
            const history = normalizeCostHistory(costMeta.cost_history);
            if (history.length > 0) {
              productCostHistoryByProductId[id] = history;
            }
            products.push({
              id,
              name: String(row.name ?? ""),
              price: (row.price as number | string | null) ?? null,
              metadata: costMeta,
            });
            const extracted = extractExplicitCostCny(costMeta, liveUsdCnyRate);
            if (extracted) {
              productCostByProductId[id] = extracted;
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
        const snap = extractLockedFeeSnapshot(getSessionFeeMeta(session));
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
        skuCostHistoryBySkuId,
        productCostHistoryByProductId,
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
        allSettledOrders,
        orderItems,
        products,
        costData,
        gatewayFeeRate: feeConfig.channels.alipay.effectiveLossRate,
        referralCommission,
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
          if (bType === "order" && bId) {
            const matchedOrder = paidOrderById.get(bId);
            if (matchedOrder) {
              effectiveAmt = getEffectiveOrderNetAmount(matchedOrder);
            } else if (rawOrderIdSet.has(bId)) {
              // Order exists in range but was fully refunded / cancelled
              effectiveAmt = 0;
            }
          }
          sessionAmount += effectiveAmt;
          const snap = extractLockedFeeSnapshot(getSessionFeeMeta(row));
          if (snap) {
            lockedCount += 1;
            // Gateway capture fee is non-refundable even if the order is later refunded (e.g. to balance).
            sessionFee += snap.locked_fee_amount;
          } else {
            const fallbackRate = resolveUnlockedChannelEffectiveLossRate(
              ch.code,
              ch.effectiveLossRate,
              row.created_at
            );
            sessionFee += rawBaseAmt * fallbackRate;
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

      return {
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
          referralCommission: summary.referralCommission,
          netProfit: summary.netProfit,
          unconfiguredCostItemCount: summary.unconfiguredCostItemCount,
          productCostRows: summary.productCostRows,
          channelStats,
          refundStats,
        },
        truncated: Boolean(ordersRes.truncated || rechargesRes.truncated || sessionsRes.truncated),
        warnings: Array.from(new Set(warnings)),
      };
    },
    forceFresh
  );

  return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
}
