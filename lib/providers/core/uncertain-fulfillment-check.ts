import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { createDidipifaClient } from "@/lib/providers/didipifa/client";
import { createTigeraccClient } from "@/lib/providers/tigeracc/client";
import { createXiamuidClient } from "@/lib/providers/xiamuid/client";
import { createXingxuanClient } from "@/lib/providers/xingxuan/client";

export type UncertainSupplierRequestItem = {
  id: string;
  order_item_id: string;
  supplier: string;
  supplier_label: string;
  supplier_product_id: string | null;
  supplier_sku: string | null;
  request_id: string;
  status: string;
  provider_order_code: string | null;
  last_error_code: string | null;
  last_attempt_at: string | null;
  updated_at: string | null;
  attempt_count: number;
  live_balance: string | null;
  live_balance_currency: string | null;
  balance_check_error: string | null;
  upstream_auto_lookup_supported: boolean;
  upstream_order_found: boolean;
  can_force_retry: boolean;
  block_reason: string | null;
  notice: string;
};

export type UncertainInspectionResult = {
  items: UncertainSupplierRequestItem[];
  anyCanForceRetry: boolean;
  anyUpstreamOrderFound: boolean;
  checkedAt: string;
};

const SUPPLIER_LABELS: Record<string, string> = {
  didipifa: "滴滴批发网",
  tigeracc: "老虎网",
  xiamuid: "下木供应链",
  xingxuan: "星选供应链",
  fivemail: "Fivemail",
  esimaccess: "eSIM Access",
  bitrefill: "Bitrefill",
};

function getSupplierLabel(code: string): string {
  return SUPPLIER_LABELS[code] ?? code;
}

async function fetchSupplierLiveBalance(supplier: string): Promise<{
  balance: string | null;
  currency: string | null;
  error: string | null;
}> {
  try {
    if (supplier === "didipifa") {
      const b = await createDidipifaClient().getBalance();
      return { balance: b.balance, currency: b.currency || "CNY", error: null };
    }
    if (supplier === "tigeracc") {
      const b = await createTigeraccClient().getBalance();
      return { balance: String(b.balance ?? ""), currency: b.currency || "CNY", error: null };
    }
    if (supplier === "xiamuid") {
      const b = await createXiamuidClient().getBalance();
      return { balance: String(b.balance ?? ""), currency: b.currency || "CNY", error: null };
    }
    if (supplier === "xingxuan") {
      const b = await createXingxuanClient().getBalance();
      return { balance: String(b.balance ?? ""), currency: b.currency || "CNY", error: null };
    }
    return { balance: null, currency: null, error: "当前供应商暂不支持实时余额读取" };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "实时余额读取失败";
    return { balance: null, currency: null, error: msg.slice(0, 120) };
  }
}

async function checkUpstreamOrderByCode(
  supplier: string,
  orderCode: string
): Promise<{ found: boolean; statusText: string | null }> {
  try {
    if (supplier === "didipifa") {
      const o = await createDidipifaClient().getOrder(orderCode);
      return { found: Boolean(o.orderSn), statusText: o.status || null };
    }
    if (supplier === "tigeracc") {
      const o = await createTigeraccClient().getOrder(orderCode);
      return { found: Boolean(o), statusText: null };
    }
    if (supplier === "xiamuid") {
      const o = await createXiamuidClient().getOrder(orderCode);
      return { found: Boolean(o), statusText: null };
    }
    if (supplier === "xingxuan") {
      const o = await createXingxuanClient().getOrder(orderCode);
      return { found: Boolean(o), statusText: null };
    }
    return { found: true, statusText: "unknown" };
  } catch {
    // Fail-closed: if provider_order_code exists locally, assume upstream order may exist.
    return { found: true, statusText: null };
  }
}

export async function inspectUncertainSupplierRequests(
  service: SupabaseClient,
  orderId: string
): Promise<UncertainInspectionResult> {
  const checkedAt = new Date().toISOString();
  const { data: rows, error } = await service
    .from("supplier_fulfillment_requests")
    .select(
      "id,order_item_id,supplier,supplier_product_id,supplier_sku,request_id,status,provider_order_code,last_error_code,last_attempt_at,updated_at,attempt_count"
    )
    .eq("order_id", orderId)
    .in("status", ["UNCERTAIN", "RECONCILIATION"])
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error("SUPPLIER_UNCERTAIN_QUERY_FAILED");
  }

  const list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) {
    return {
      items: [],
      anyCanForceRetry: false,
      anyUpstreamOrderFound: false,
      checkedAt,
    };
  }

  // Deduplicate live balance queries per supplier
  const balanceCache = new Map<
    string,
    { balance: string | null; currency: string | null; error: string | null }
  >();
  const uniqueSuppliers = Array.from(
    new Set(list.map((r) => String(r.supplier ?? "").trim()).filter(Boolean))
  );
  await Promise.all(
    uniqueSuppliers.map(async (sup) => {
      balanceCache.set(sup, await fetchSupplierLiveBalance(sup));
    })
  );

  const items: UncertainSupplierRequestItem[] = [];
  for (const row of list) {
    const supplier = String(row.supplier ?? "").trim();
    const label = getSupplierLabel(supplier);
    const providerOrderCode =
      typeof row.provider_order_code === "string" && row.provider_order_code.trim()
        ? row.provider_order_code.trim()
        : null;
    const status = String(row.status ?? "").trim().toUpperCase();
    const bal = balanceCache.get(supplier) ?? { balance: null, currency: null, error: null };

    let upstreamOrderFound = false;
    let canForceRetry = false;
    let blockReason: string | null = null;
    let notice = "";

    if (providerOrderCode) {
      const lookup = await checkUpstreamOrderByCode(supplier, providerOrderCode);
      upstreamOrderFound = lookup.found;
      canForceRetry = false;
      blockReason = `上游已记录订单号（${providerOrderCode}），禁止重复采购，请直接点击「重试自动发货」走查单流程。`;
      notice = "该笔订单上游已生成单号，系统已硬拦截强制重购。";
    } else if (status !== "UNCERTAIN") {
      canForceRetry = false;
      blockReason = `当前状态为 ${status}，不在可解锁的 UNCERTAIN 范围，请人工核对处理。`;
      notice = "仅允许对无上游订单号的 UNCERTAIN 记录执行解锁重发。";
    } else {
      canForceRetry = true;
      notice = `${label}接口暂不支持按历史流水自动查单，请先人工核对${label}后台订单记录与上方实时余额，确认未扣款/未成单后再勾选并填写备注。`;
    }

    items.push({
      id: String(row.id),
      order_item_id: String(row.order_item_id),
      supplier,
      supplier_label: label,
      supplier_product_id: row.supplier_product_id ? String(row.supplier_product_id) : null,
      supplier_sku: row.supplier_sku ? String(row.supplier_sku) : null,
      request_id: String(row.request_id),
      status,
      provider_order_code: providerOrderCode,
      last_error_code: row.last_error_code ? String(row.last_error_code) : null,
      last_attempt_at: row.last_attempt_at ? String(row.last_attempt_at) : null,
      updated_at: row.updated_at ? String(row.updated_at) : null,
      attempt_count: Number(row.attempt_count ?? 0),
      live_balance: bal.balance,
      live_balance_currency: bal.currency,
      balance_check_error: bal.error,
      upstream_auto_lookup_supported: Boolean(providerOrderCode),
      upstream_order_found: upstreamOrderFound,
      can_force_retry: canForceRetry,
      block_reason: blockReason,
      notice,
    });
  }

  return {
    items,
    anyCanForceRetry: items.some((i) => i.can_force_retry),
    anyUpstreamOrderFound: items.some((i) => i.upstream_order_found),
    checkedAt,
  };
}
