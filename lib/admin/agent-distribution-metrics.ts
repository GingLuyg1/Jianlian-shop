import type { SupabaseClient } from "@supabase/supabase-js";

import { extractMetadataCostCny } from "@/lib/admin/metadata-cost.mjs";
import { resolveStorefrontUsdtRate } from "@/lib/payments/storefront-usdt-rate";
import {
  EFFECTIVE_PAID_PAYMENT_STATUSES,
  getEffectiveOrderNetAmount,
  isEffectivePaidOrder,
  POSTGREST_CLOSED_ORDER_STATUS_LIST,
  summarizeSucceededRefundsByOrder,
} from "@/lib/reports/order-revenue-metrics";
import { chunkArray, POSTGREST_PAGE_SIZE, selectAllPaginated } from "@/lib/supabase/paginated-select";

const DEFAULT_USD_CNY_RATE = Number(process.env.CNY_USDT_FIXED_RATE || "7.2") || 7.2;

export type DashboardDistributionOrderPoint = {
  id: string;
  paidAt: string | null;
  createdAt: string;
  netAmount: number;
  costAmount: number;
  profitAmount: number;
  hasConfiguredCost: boolean;
};

export type DashboardDistributionSummary = {
  approvedAgentsCount: number;
  orders: DashboardDistributionOrderPoint[];
};

export type AggregatedDistributionWindow = {
  profit: number;
  amount: number;
  cost: number;
  orderCount: number;
  approvedAgentsCount: number;
  unconfiguredCostOrders: number;
  prev: {
    profit: number;
    amount: number;
    orderCount: number;
  };
};

function isMissingAgentTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code ?? "").toUpperCase();
  if (code === "42P01" || code === "PGRST205") return true;
  return /agent_applications|schema cache/i.test(String(error.message ?? ""));
}

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function extractExplicitCostCny(metadata: unknown, fallbackUsdCnyRate: number): number | null {
  const extracted = extractMetadataCostCny(metadata, { fallbackUsdCnyRate, allowZero: true });
  return extracted ? extracted.costCny : null;
}

function roundMoney(value: number): number {
  return Number((Number.isFinite(value) ? value : 0).toFixed(2));
}

export function aggregateDistributionMetrics(
  summary: DashboardDistributionSummary | null | undefined,
  options: {
    fromKey: string;
    toKey: string;
    prevFromKey: string;
    prevToKey: string;
    dateKeyOf: (iso?: string | null) => string;
  }
): AggregatedDistributionWindow {
  const approvedAgentsCount = Math.max(0, Number(summary?.approvedAgentsCount ?? 0) || 0);
  const orders = Array.isArray(summary?.orders) ? summary!.orders : [];

  let profit = 0;
  let amount = 0;
  let cost = 0;
  let orderCount = 0;
  let unconfiguredCostOrders = 0;
  let prevProfit = 0;
  let prevAmount = 0;
  let prevOrderCount = 0;

  for (const order of orders) {
    const key = options.dateKeyOf(order.paidAt ?? order.createdAt);
    if (!key) continue;
    const net = Number(order.netAmount ?? 0) || 0;
    const cst = Number(order.costAmount ?? 0) || 0;
    const prf = Number(order.profitAmount ?? 0) || 0;
    if (key >= options.fromKey && key <= options.toKey) {
      profit += prf;
      amount += net;
      cost += cst;
      orderCount += 1;
      if (!order.hasConfiguredCost) unconfiguredCostOrders += 1;
    } else if (key >= options.prevFromKey && key <= options.prevToKey) {
      prevProfit += prf;
      prevAmount += net;
      prevOrderCount += 1;
    }
  }

  return {
    profit: roundMoney(profit),
    amount: roundMoney(amount),
    cost: roundMoney(cost),
    orderCount,
    approvedAgentsCount,
    unconfiguredCostOrders,
    prev: {
      profit: roundMoney(prevProfit),
      amount: roundMoney(prevAmount),
      orderCount: prevOrderCount,
    },
  };
}

export async function loadDashboardDistributionSummary(
  service: SupabaseClient,
  queryStartIso: string
): Promise<DashboardDistributionSummary> {
  try {
    const appsRes = await service
      .from("agent_applications")
      .select("id,user_id,email,status,app_id")
      .eq("status", "approved")
      .limit(500);

    if (appsRes.error) {
      if (!isMissingAgentTableError(appsRes.error)) {
        console.warn("[Admin Dashboard Distribution] agent_applications query failed:", appsRes.error.message);
      }
      return { approvedAgentsCount: 0, orders: [] };
    }

    const approvedApps = (appsRes.data ?? []) as Array<{
      id?: string | null;
      user_id?: string | null;
      email?: string | null;
      status?: string | null;
      app_id?: string | null;
    }>;

    const approvedUserIds = new Set<string>();
    const approvedEmails = new Set<string>();
    let approvedAgentsCount = 0;

    for (const app of approvedApps) {
      if (String(app.status ?? "") !== "approved") continue;
      if (typeof app.app_id === "string" && app.app_id.trim()) {
        approvedAgentsCount += 1;
      }
      if (typeof app.user_id === "string" && app.user_id.trim()) {
        approvedUserIds.add(app.user_id.trim());
      }
      if (typeof app.email === "string" && app.email.trim()) {
        const raw = app.email.trim();
        const lower = raw.toLowerCase();
        approvedEmails.add(raw);
        if (lower !== raw) approvedEmails.add(lower);
      }
    }

    if (approvedUserIds.size === 0 && approvedEmails.size === 0) {
      return { approvedAgentsCount, orders: [] };
    }

    const ordersById = new Map<string, Record<string, unknown>>();
    const emailList = Array.from(approvedEmails);
    const userIdList = Array.from(approvedUserIds);

    const orderQueries: Array<Promise<void>> = [];

    for (const emailChunk of chunkArray(emailList, 100)) {
      orderQueries.push(
        selectAllPaginated<Record<string, unknown>>(
          (from, to) =>
            service
              .from("orders")
              .select("id,user_id,customer_email,total_amount,refunded_amount,status,payment_status,paid_at,created_at,order_items(id,product_id,sku_id,quantity)")
              .in("customer_email", emailChunk)
              .gte("created_at", queryStartIso)
              .in("payment_status", [...EFFECTIVE_PAID_PAYMENT_STATUSES])
              .not("status", "in", POSTGREST_CLOSED_ORDER_STATUS_LIST)
              .order("created_at", { ascending: false })
              .range(from, to) as unknown as PromiseLike<{
              data: Record<string, unknown>[] | null;
              error: { code?: string; message?: string } | null;
            }>,
          { pageSize: POSTGREST_PAGE_SIZE, maxRows: 5000 }
        ).then((res) => {
          if (!res.error) {
            for (const row of res.rows) {
              const id = String(row.id ?? "");
              if (id && !ordersById.has(id)) ordersById.set(id, row);
            }
          }
        })
      );
    }

    for (const userIdChunk of chunkArray(userIdList, 100)) {
      orderQueries.push(
        selectAllPaginated<Record<string, unknown>>(
          (from, to) =>
            service
              .from("orders")
              .select("id,user_id,customer_email,total_amount,refunded_amount,status,payment_status,paid_at,created_at,order_items(id,product_id,sku_id,quantity)")
              .in("user_id", userIdChunk)
              .gte("created_at", queryStartIso)
              .in("payment_status", [...EFFECTIVE_PAID_PAYMENT_STATUSES])
              .not("status", "in", POSTGREST_CLOSED_ORDER_STATUS_LIST)
              .order("created_at", { ascending: false })
              .range(from, to) as unknown as PromiseLike<{
              data: Record<string, unknown>[] | null;
              error: { code?: string; message?: string } | null;
            }>,
          { pageSize: POSTGREST_PAGE_SIZE, maxRows: 5000 }
        ).then((res) => {
          if (!res.error) {
            for (const row of res.rows) {
              const id = String(row.id ?? "");
              if (id && !ordersById.has(id)) ordersById.set(id, row);
            }
          }
        })
      );
    }

    await Promise.all(orderQueries);

    const rawOrders = Array.from(ordersById.values());
    if (rawOrders.length === 0) {
      return { approvedAgentsCount, orders: [] };
    }

    const orderIds = rawOrders.map((row) => String(row.id ?? "")).filter(Boolean);
    const refundRows: Array<{
      order_id?: string | null;
      status?: string | null;
      approved_amount?: number | string | null;
      requested_amount?: number | string | null;
    }> = [];

    if (orderIds.length > 0) {
      const refundChunks = await Promise.all(
        chunkArray(orderIds, 200).map((ids) =>
          service
            .from("refund_requests")
            .select("order_id,status,approved_amount,requested_amount")
            .eq("status", "succeeded")
            .in("order_id", ids)
        )
      );
      for (const res of refundChunks) {
        if (!res.error && Array.isArray(res.data)) {
          refundRows.push(...(res.data as typeof refundRows));
        }
      }
    }

    const refundByOrderId = summarizeSucceededRefundsByOrder(refundRows);
    const effectiveOrders = rawOrders.filter((row) =>
      isEffectivePaidOrder(
        {
          status: typeof row.status === "string" ? row.status : null,
          payment_status: typeof row.payment_status === "string" ? row.payment_status : null,
          total_amount: typeof row.total_amount === "number" || typeof row.total_amount === "string" ? row.total_amount : 0,
          refunded_amount: typeof row.refunded_amount === "number" || typeof row.refunded_amount === "string" ? row.refunded_amount : 0,
        },
        refundByOrderId.get(String(row.id ?? ""))
      )
    );

    if (effectiveOrders.length === 0) {
      return { approvedAgentsCount, orders: [] };
    }

    const itemIds: string[] = [];
    const skuIds = new Set<string>();
    const productIds = new Set<string>();
    for (const ord of effectiveOrders) {
      const items = Array.isArray(ord.order_items) ? (ord.order_items as Array<Record<string, unknown>>) : [];
      for (const it of items) {
        if (it.id) itemIds.push(String(it.id));
        if (it.sku_id) skuIds.add(String(it.sku_id));
        if (it.product_id) productIds.add(String(it.product_id));
      }
    }

    const [sfrChunks, skuChunks, prodChunks, liveUsdCnyRate] = await Promise.all([
      Promise.all(
        chunkArray(itemIds, 200).map((ids) =>
          service
            .from("supplier_fulfillment_requests")
            .select("order_item_id,supplier_total_price,supplier_unit_price")
            .in("order_item_id", ids)
        )
      ),
      Promise.all(
        chunkArray(Array.from(skuIds), 200).map((ids) =>
          service.from("product_skus").select("id,metadata").in("id", ids)
        )
      ),
      Promise.all(
        chunkArray(Array.from(productIds), 200).map((ids) =>
          service.from("products").select("id,metadata").in("id", ids)
        )
      ),
      resolveStorefrontUsdtRate({ service })
        .then((r) => (Number.isFinite(r?.rate) && r.rate >= 5 && r.rate <= 12 ? r.rate : DEFAULT_USD_CNY_RATE))
        .catch(() => DEFAULT_USD_CNY_RATE),
    ]);

    const sfrCostByItem = new Map<string, number>();
    for (const res of sfrChunks) {
      if (res.error) continue;
      for (const row of (res.data ?? []) as Array<Record<string, unknown>>) {
        if (!row.order_item_id) continue;
        const total = toFiniteNumber(row.supplier_total_price) ?? toFiniteNumber(row.supplier_unit_price);
        if (total !== null && total >= 0) sfrCostByItem.set(String(row.order_item_id), total);
      }
    }

    const skuCostById = new Map<string, number>();
    for (const res of skuChunks) {
      if (res.error) continue;
      for (const row of (res.data ?? []) as Array<Record<string, unknown>>) {
        const c = extractExplicitCostCny(row.metadata, liveUsdCnyRate);
        if (c !== null) skuCostById.set(String(row.id), c);
      }
    }

    const prodCostById = new Map<string, number>();
    for (const res of prodChunks) {
      if (res.error) continue;
      for (const row of (res.data ?? []) as Array<Record<string, unknown>>) {
        const c = extractExplicitCostCny(row.metadata, liveUsdCnyRate);
        if (c !== null) prodCostById.set(String(row.id), c);
      }
    }

    const orders: DashboardDistributionOrderPoint[] = effectiveOrders.map((row) => {
      const id = String(row.id ?? "");
      const items = Array.isArray(row.order_items) ? (row.order_items as Array<Record<string, unknown>>) : [];
      let totalCost = 0;
      let hasConfiguredCost = false;

      for (const it of items) {
        const qty = Math.max(1, Number(it.quantity ?? 1));
        const itemId = it.id ? String(it.id) : "";
        const skuId = it.sku_id ? String(it.sku_id) : "";
        const productId = it.product_id ? String(it.product_id) : "";
        if (itemId && sfrCostByItem.has(itemId)) {
          totalCost += sfrCostByItem.get(itemId)!;
          hasConfiguredCost = true;
        } else if (skuId && skuCostById.has(skuId)) {
          totalCost += skuCostById.get(skuId)! * qty;
          hasConfiguredCost = true;
        } else if (productId && prodCostById.has(productId)) {
          totalCost += prodCostById.get(productId)! * qty;
          hasConfiguredCost = true;
        }
      }

      const netAmount = roundMoney(
        getEffectiveOrderNetAmount(
          {
            status: typeof row.status === "string" ? row.status : null,
            payment_status: typeof row.payment_status === "string" ? row.payment_status : null,
            total_amount: typeof row.total_amount === "number" || typeof row.total_amount === "string" ? row.total_amount : 0,
            refunded_amount: typeof row.refunded_amount === "number" || typeof row.refunded_amount === "string" ? row.refunded_amount : 0,
          },
          refundByOrderId.get(id)
        )
      );
      const costAmount = hasConfiguredCost ? roundMoney(totalCost) : 0;
      const profitAmount = roundMoney(netAmount - costAmount);

      return {
        id,
        paidAt: typeof row.paid_at === "string" && row.paid_at ? row.paid_at : null,
        createdAt: String(row.created_at ?? ""),
        netAmount,
        costAmount,
        profitAmount,
        hasConfiguredCost,
      };
    });

    return { approvedAgentsCount, orders };
  } catch (err) {
    console.warn("[Admin Dashboard Distribution] unexpected error:", err instanceof Error ? err.message : String(err));
    return { approvedAgentsCount: 0, orders: [] };
  }
}
