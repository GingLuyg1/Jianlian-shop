import { NextResponse } from "next/server";

import { requireApiSuperAdmin } from "@/lib/admin/api-auth";
import {
  extractMetadataCostCny,
  normalizeCostHistory,
  type MetadataCostHistoryEntry,
} from "@/lib/admin/metadata-cost.mjs";
import type { LockedFeeRecord } from "@/lib/admin/finance-cost";
import { resolveStorefrontUsdtRate } from "@/lib/payments/storefront-usdt-rate";
import {
  extractLockedFeeSnapshot,
  FINANCE_CHANNEL_ORDER,
  loadFinanceChannelFeeConfig,
} from "@/lib/finance/channel-fee-config";
import {
  EFFECTIVE_PAID_PAYMENT_STATUSES,
  isEffectivePaidOrder,
  POSTGREST_CLOSED_ORDER_STATUS_LIST,
} from "@/lib/reports/order-revenue-metrics";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { chunkArray, POSTGREST_PAGE_SIZE, selectAllPaginated } from "@/lib/supabase/paginated-select";

export const dynamic = "force-dynamic";

const DEFAULT_USD_CNY_RATE = Number(process.env.CNY_USDT_FIXED_RATE || "7.2") || 7.2;

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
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

  const service = getSupabaseServiceRoleClient() ?? admin.supabase;
  const url = new URL(request.url);
  const sinceParam = url.searchParams.get("since");
  const fallbackSince = new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString();
  const sinceIso =
    sinceParam && !Number.isNaN(new Date(sinceParam).getTime())
      ? new Date(sinceParam).toISOString()
      : fallbackSince;

  const warnings: string[] = [];

  const [ordersRes, sessionsRes, feeConfig] = await Promise.all([
    selectAllPaginated<{
      id: string;
      status?: string | null;
      payment_method?: string | null;
      payment_status?: string | null;
      total_amount?: number | string | null;
      refunded_amount?: number | string | null;
      created_at?: string | null;
    }>(
      (from, to) =>
        service
          .from("orders")
          .select("id,status,payment_method,payment_status,total_amount,refunded_amount,created_at")
          .in("payment_status", [...EFFECTIVE_PAID_PAYMENT_STATUSES])
          .not("status", "in", POSTGREST_CLOSED_ORDER_STATUS_LIST)
          .gte("created_at", sinceIso)
          .order("created_at", { ascending: false })
          .range(from, to),
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: 20000 }
    ),
    selectAllPaginated<{
      business_type?: string | null;
      business_id?: string | null;
      metadata?: Record<string, unknown> | null;
    }>(
      (from, to) =>
        service
          .from("payment_sessions")
          .select("business_type,business_id,metadata")
          .eq("status", "paid")
          .gte("created_at", sinceIso)
          .order("created_at", { ascending: false })
          .range(from, to),
      { pageSize: POSTGREST_PAGE_SIZE, maxRows: 20000 }
    ),
    loadFinanceChannelFeeConfig(service),
  ]);

  if (ordersRes.error) warnings.push("订单支付方式读取部分失败");

  const effectivePaidOrders = (ordersRes.error ? [] : ordersRes.rows).filter((row) =>
    isEffectivePaidOrder(row)
  );
  const paidOrderIds = effectivePaidOrders.map((row) => row.id);
  const orderIdChunks = chunkArray(paidOrderIds, 200);

  const orderItems: Array<{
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
  }> = [];
  const sfrRows: Array<{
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
            .select("id,order_id,order_item_id,supplier,status,supplier_unit_price,supplier_total_price,created_at")
            .in("order_id", ids)
        )
      ),
    ]);

    for (const res of itemChunkResults) {
      if (res.error) {
        warnings.push("订单明细读取失败");
        continue;
      }
      if (Array.isArray(res.data)) {
        orderItems.push(...(res.data as typeof orderItems));
      }
    }

    for (const res of sfrChunkResults) {
      if (res.error) {
        warnings.push("供应商履约成本读取失败");
        continue;
      }
      if (Array.isArray(res.data)) {
        sfrRows.push(...(res.data as typeof sfrRows));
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
        service.from("products").select("id,metadata").in("id", ids)
      )
    ),
  ]);

  const orderPaymentMethodById: Record<string, string> = {};
  for (const row of effectivePaidOrders) {
    orderPaymentMethodById[row.id] = String(row.payment_method ?? "").trim().toLowerCase();
  }

  const fulfillmentCostByItemId: Record<
    string,
    { unitCostCny: number; totalCostCny: number; supplier: string; status: string }
  > = {};
  for (const row of sfrRows) {
    if (!row.order_item_id) continue;
    const unitPrice = toFiniteNumber(row.supplier_unit_price);
    const totalPrice = toFiniteNumber(row.supplier_total_price);
    if ((totalPrice !== null && totalPrice > 0) || (unitPrice !== null && unitPrice > 0)) {
      const existing = fulfillmentCostByItemId[row.order_item_id];
      const statusUpper = String(row.status ?? "").toUpperCase();
      // Prefer FULFILLED/COMPLETED over other states if multiple rows exist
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

  const skuCostBySkuId: Record<string, { costCny: number; source: string }> = {};
  const skuCostHistoryBySkuId: Record<string, MetadataCostHistoryEntry[]> = {};
  for (const res of skuChunkResults) {
    if (res.error) {
      warnings.push("部分 SKU 成本配置读取失败");
      continue;
    }
    for (const row of (res.data ?? []) as Array<{ id: string; metadata?: Record<string, unknown> | null }>) {
      const history = normalizeCostHistory(row.metadata?.cost_history);
      if (history.length > 0) skuCostHistoryBySkuId[row.id] = history;
      const parsed = extractExplicitCostCny(row.metadata, liveUsdCnyRate);
      if (parsed) skuCostBySkuId[row.id] = parsed;
    }
  }

  const productCostByProductId: Record<string, { costCny: number; source: string }> = {};
  const productCostHistoryByProductId: Record<string, MetadataCostHistoryEntry[]> = {};
  for (const res of productChunkResults) {
    if (res.error) {
      warnings.push("部分商品成本配置读取失败");
      continue;
    }
    for (const row of (res.data ?? []) as Array<{ id: string; metadata?: Record<string, unknown> | null }>) {
      const history = normalizeCostHistory(row.metadata?.cost_history);
      if (history.length > 0) productCostHistoryByProductId[row.id] = history;
      const parsed = extractExplicitCostCny(row.metadata, liveUsdCnyRate);
      if (parsed) productCostByProductId[row.id] = parsed;
    }
  }

  const lockedFeeByOrderId: Record<string, LockedFeeRecord> = {};
  const lockedFeeByRechargeId: Record<string, LockedFeeRecord> = {};
  if (!sessionsRes.error) {
    for (const row of sessionsRes.rows) {
      const snap = extractLockedFeeSnapshot(row.metadata);
      if (!snap || !row.business_id) continue;
      const rec: LockedFeeRecord = {
        rate: snap.effective_loss_rate,
        feeAmount: snap.locked_fee_amount,
        feeBaseAmount: snap.fee_base_amount,
        locked: true,
      };
      const bType = String(row.business_type ?? "").trim().toLowerCase();
      if (bType === "order") lockedFeeByOrderId[String(row.business_id)] = rec;
      else if (bType === "recharge" || bType === "account_recharge") lockedFeeByRechargeId[String(row.business_id)] = rec;
    }
  }
  const defaultChannelFeeRates: Record<string, number> = {};
  for (const code of FINANCE_CHANNEL_ORDER) {
    defaultChannelFeeRates[code] = feeConfig.channels[code].effectiveLossRate;
  }

  return NextResponse.json({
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
    warnings,
  });
}
