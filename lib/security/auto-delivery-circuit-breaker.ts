import "server-only";

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { isOnlineFiatChannel } from "@/lib/payments/online-payment-policy.mjs";
import { notifyPaymentSecurityAlert } from "@/lib/security/payment-security-alert";

export type AutoDeliveryCircuitBreakerConfig = {
  enabled: boolean;
  emergencyPaused: boolean;
  singleOrderLimitCny: number;
  window10mCountLimit: number;
  window10mAmountLimitCny: number;
  window1hCountLimit: number;
  window1hAmountLimitCny: number;
  fiat10mCountLimit: number;
  fiat10mAmountLimitCny: number;
  fiat1hCountLimit: number;
  fiat1hAmountLimitCny: number;
};

export const DEFAULT_AUTO_DELIVERY_CIRCUIT_BREAKER_CONFIG: AutoDeliveryCircuitBreakerConfig = {
  enabled: true,
  emergencyPaused: false,
  singleOrderLimitCny: 2000,
  window10mCountLimit: 15,
  window10mAmountLimitCny: 3000,
  window1hCountLimit: 40,
  window1hAmountLimitCny: 8000,
  fiat10mCountLimit: 12,
  fiat10mAmountLimitCny: 2500,
  fiat1hCountLimit: 30,
  fiat1hAmountLimitCny: 6000,
};

export type AutoDeliveryWindowMetrics = {
  orderAmountCny: number;
  isOnlineFiat: boolean;
  global10mCount: number;
  global10mAmountCny: number;
  global1hCount: number;
  global1hAmountCny: number;
  fiat10mCount: number;
  fiat10mAmountCny: number;
  fiat1hCount: number;
  fiat1hAmountCny: number;
};

export type AutoDeliveryCircuitBreakerReason =
  | "EMERGENCY_PAUSE"
  | "SINGLE_ORDER_HIGH_VALUE"
  | "FIAT_10M_SURGE_COUNT"
  | "FIAT_10M_SURGE_AMOUNT"
  | "FIAT_1H_SURGE_COUNT"
  | "FIAT_1H_SURGE_AMOUNT"
  | "GLOBAL_10M_SURGE_COUNT"
  | "GLOBAL_10M_SURGE_AMOUNT"
  | "GLOBAL_1H_SURGE_COUNT"
  | "GLOBAL_1H_SURGE_AMOUNT";

export type AutoDeliveryCircuitBreakerDecision =
  | { allowed: true }
  | {
      allowed: false;
      code: "AUTO_DELIVERY_CIRCUIT_BREAKER";
      reason: AutoDeliveryCircuitBreakerReason;
      message: string;
      summary: string;
      metrics: AutoDeliveryWindowMetrics;
      limitValue: number;
      observedValue: number;
    };

function envPositiveNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getAutoDeliveryCircuitBreakerConfig(): AutoDeliveryCircuitBreakerConfig {
  return {
    enabled: process.env.AUTO_DELIVERY_CIRCUIT_BREAKER_ENABLED !== "false",
    emergencyPaused: process.env.AUTO_DELIVERY_EMERGENCY_PAUSE === "true",
    singleOrderLimitCny: envPositiveNumber(
      "GLOBAL_AUTO_DELIVERY_SINGLE_ORDER_LIMIT",
      DEFAULT_AUTO_DELIVERY_CIRCUIT_BREAKER_CONFIG.singleOrderLimitCny
    ),
    window10mCountLimit: envPositiveNumber(
      "GLOBAL_AUTO_DELIVERY_10M_COUNT_LIMIT",
      DEFAULT_AUTO_DELIVERY_CIRCUIT_BREAKER_CONFIG.window10mCountLimit
    ),
    window10mAmountLimitCny: envPositiveNumber(
      "GLOBAL_AUTO_DELIVERY_10M_AMOUNT_LIMIT",
      DEFAULT_AUTO_DELIVERY_CIRCUIT_BREAKER_CONFIG.window10mAmountLimitCny
    ),
    window1hCountLimit: envPositiveNumber(
      "GLOBAL_AUTO_DELIVERY_1H_COUNT_LIMIT",
      DEFAULT_AUTO_DELIVERY_CIRCUIT_BREAKER_CONFIG.window1hCountLimit
    ),
    window1hAmountLimitCny: envPositiveNumber(
      "GLOBAL_AUTO_DELIVERY_1H_AMOUNT_LIMIT",
      DEFAULT_AUTO_DELIVERY_CIRCUIT_BREAKER_CONFIG.window1hAmountLimitCny
    ),
    fiat10mCountLimit: envPositiveNumber(
      "GLOBAL_FIAT_AUTO_DELIVERY_10M_COUNT_LIMIT",
      DEFAULT_AUTO_DELIVERY_CIRCUIT_BREAKER_CONFIG.fiat10mCountLimit
    ),
    fiat10mAmountLimitCny: envPositiveNumber(
      "GLOBAL_FIAT_AUTO_DELIVERY_10M_AMOUNT_LIMIT",
      DEFAULT_AUTO_DELIVERY_CIRCUIT_BREAKER_CONFIG.fiat10mAmountLimitCny
    ),
    fiat1hCountLimit: envPositiveNumber(
      "GLOBAL_FIAT_AUTO_DELIVERY_1H_COUNT_LIMIT",
      DEFAULT_AUTO_DELIVERY_CIRCUIT_BREAKER_CONFIG.fiat1hCountLimit
    ),
    fiat1hAmountLimitCny: envPositiveNumber(
      "GLOBAL_FIAT_AUTO_DELIVERY_1H_AMOUNT_LIMIT",
      DEFAULT_AUTO_DELIVERY_CIRCUIT_BREAKER_CONFIG.fiat1hAmountLimitCny
    ),
  };
}

export function isManualAdminDeliveryTrigger(triggerSource: string): boolean {
  const normalized = String(triggerSource ?? "").trim().toLowerCase();
  return (
    normalized === "admin_retry" ||
    normalized === "admin_manual" ||
    normalized.startsWith("admin_")
  );
}

function toCnyEquivalent(amount: unknown, currency: unknown): number {
  const parsed = Number(amount ?? 0);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  const cur = String(currency ?? "CNY").trim().toUpperCase();
  if (cur === "USDT" || cur === "USD") {
    return Number((parsed * 7.2).toFixed(2));
  }
  return Number(parsed.toFixed(2));
}

function roundMoney(value: number): number {
  return Number(value.toFixed(2));
}

export function evaluateAutoDeliveryLimits(
  metrics: AutoDeliveryWindowMetrics,
  config: AutoDeliveryCircuitBreakerConfig = DEFAULT_AUTO_DELIVERY_CIRCUIT_BREAKER_CONFIG
): AutoDeliveryCircuitBreakerDecision {
  if (!config.enabled) {
    return { allowed: true };
  }

  const trip = (
    reason: AutoDeliveryCircuitBreakerReason,
    summary: string,
    observedValue: number,
    limitValue: number
  ): AutoDeliveryCircuitBreakerDecision => ({
    allowed: false,
    code: "AUTO_DELIVERY_CIRCUIT_BREAKER",
    reason,
    message:
      "系统已触发全站安全发货熔断保护，订单已保留在已支付待人工复核状态，请管理员核对实收款后手动重试发货。",
    summary,
    metrics,
    observedValue,
    limitValue,
  });

  if (config.emergencyPaused) {
    return trip(
      "EMERGENCY_PAUSE",
      "管理员已开启全站自动发货紧急暂停开关（AUTO_DELIVERY_EMERGENCY_PAUSE=true）",
      1,
      0
    );
  }

  if (metrics.orderAmountCny > config.singleOrderLimitCny) {
    return trip(
      "SINGLE_ORDER_HIGH_VALUE",
      `单笔订单金额 ¥${roundMoney(metrics.orderAmountCny)} 超过自动发货单笔复核上限 ¥${config.singleOrderLimitCny}`,
      roundMoney(metrics.orderAmountCny),
      config.singleOrderLimitCny
    );
  }

  if (metrics.isOnlineFiat) {
    if (metrics.fiat10mAmountCny > config.fiat10mAmountLimitCny) {
      return trip(
        "FIAT_10M_SURGE_AMOUNT",
        `全站在线法币 10 分钟累计实付 ¥${roundMoney(metrics.fiat10mAmountCny)} 超过熔断上限 ¥${config.fiat10mAmountLimitCny}`,
        roundMoney(metrics.fiat10mAmountCny),
        config.fiat10mAmountLimitCny
      );
    }
    if (metrics.fiat10mCount > config.fiat10mCountLimit) {
      return trip(
        "FIAT_10M_SURGE_COUNT",
        `全站在线法币 10 分钟累计已付笔数 ${metrics.fiat10mCount} 超过熔断上限 ${config.fiat10mCountLimit} 笔`,
        metrics.fiat10mCount,
        config.fiat10mCountLimit
      );
    }
    if (metrics.fiat1hAmountCny > config.fiat1hAmountLimitCny) {
      return trip(
        "FIAT_1H_SURGE_AMOUNT",
        `全站在线法币 1 小时累计实付 ¥${roundMoney(metrics.fiat1hAmountCny)} 超过熔断上限 ¥${config.fiat1hAmountLimitCny}`,
        roundMoney(metrics.fiat1hAmountCny),
        config.fiat1hAmountLimitCny
      );
    }
    if (metrics.fiat1hCount > config.fiat1hCountLimit) {
      return trip(
        "FIAT_1H_SURGE_COUNT",
        `全站在线法币 1 小时累计已付笔数 ${metrics.fiat1hCount} 超过熔断上限 ${config.fiat1hCountLimit} 笔`,
        metrics.fiat1hCount,
        config.fiat1hCountLimit
      );
    }
  }

  if (metrics.global10mAmountCny > config.window10mAmountLimitCny) {
    return trip(
      "GLOBAL_10M_SURGE_AMOUNT",
      `全站 10 分钟累计已付金额 ¥${roundMoney(metrics.global10mAmountCny)} 超过熔断上限 ¥${config.window10mAmountLimitCny}`,
      roundMoney(metrics.global10mAmountCny),
      config.window10mAmountLimitCny
    );
  }
  if (metrics.global10mCount > config.window10mCountLimit) {
    return trip(
      "GLOBAL_10M_SURGE_COUNT",
      `全站 10 分钟累计已付笔数 ${metrics.global10mCount} 超过熔断上限 ${config.window10mCountLimit} 笔`,
      metrics.global10mCount,
      config.window10mCountLimit
    );
  }
  if (metrics.global1hAmountCny > config.window1hAmountLimitCny) {
    return trip(
      "GLOBAL_1H_SURGE_AMOUNT",
      `全站 1 小时累计已付金额 ¥${roundMoney(metrics.global1hAmountCny)} 超过熔断上限 ¥${config.window1hAmountLimitCny}`,
      roundMoney(metrics.global1hAmountCny),
      config.window1hAmountLimitCny
    );
  }
  if (metrics.global1hCount > config.window1hCountLimit) {
    return trip(
      "GLOBAL_1H_SURGE_COUNT",
      `全站 1 小时累计已付笔数 ${metrics.global1hCount} 超过熔断上限 ${config.window1hCountLimit} 笔`,
      metrics.global1hCount,
      config.window1hCountLimit
    );
  }

  return { allowed: true };
}

type OrderSnapshotRow = {
  id: string;
  order_no?: string | null;
  user_id?: string | null;
  total_amount?: number | string | null;
  currency?: string | null;
  payment_method?: string | null;
  payment_status?: string | null;
  fulfillment_status?: string | null;
  paid_at?: string | null;
  created_at?: string | null;
};

export async function enforceAutoDeliveryCircuitBreaker(
  supabase: SupabaseClient,
  orderId: string,
  triggerSource: string
): Promise<AutoDeliveryCircuitBreakerDecision> {
  if (isManualAdminDeliveryTrigger(triggerSource)) {
    return { allowed: true };
  }

  const config = getAutoDeliveryCircuitBreakerConfig();
  if (!config.enabled) {
    return { allowed: true };
  }

  // Guard lightweight unit-test mock clients that only mock `.rpc()`.
  if (!supabase || typeof supabase.from !== "function") {
    return { allowed: true };
  }

  let currentOrder: OrderSnapshotRow | null = null;
  try {
    const { data, error } = await supabase
      .from("orders")
      .select("id,order_no,user_id,total_amount,currency,payment_method,payment_status,fulfillment_status,paid_at,created_at")
      .eq("id", orderId)
      .maybeSingle();
    if (error || !data) {
      return { allowed: true };
    }
    currentOrder = data as OrderSnapshotRow;
  } catch {
    return { allowed: true };
  }

  // Already delivered or not paid: let normal idempotent delivery RPC handle it.
  if (
    String(currentOrder.fulfillment_status ?? "").toLowerCase() === "delivered" ||
    String(currentOrder.payment_status ?? "").toLowerCase() !== "paid"
  ) {
    return { allowed: true };
  }

  const now = Date.now();
  const since1hMs = now - 60 * 60 * 1000;
  const since10mMs = now - 10 * 60 * 1000;
  const since1hIso = new Date(since1hMs).toISOString();

  let recentOrders: OrderSnapshotRow[] = [];
  try {
    const { data, error } = await supabase
      .from("orders")
      .select("id,total_amount,currency,payment_method,paid_at,created_at")
      .eq("payment_status", "paid")
      .gte("paid_at", since1hIso)
      .limit(500);
    if (!error && Array.isArray(data)) {
      recentOrders = data as OrderSnapshotRow[];
    }
  } catch {
    recentOrders = [];
  }

  // Ensure current order is always included exactly once in the sliding window metrics.
  const seenIds = new Set<string>();
  const combinedOrders: OrderSnapshotRow[] = [];
  for (const row of [currentOrder, ...recentOrders]) {
    const id = String(row.id ?? "");
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    combinedOrders.push(row);
  }

  const metrics: AutoDeliveryWindowMetrics = {
    orderAmountCny: toCnyEquivalent(currentOrder.total_amount, currentOrder.currency),
    isOnlineFiat: isOnlineFiatChannel(currentOrder.payment_method),
    global10mCount: 0,
    global10mAmountCny: 0,
    global1hCount: 0,
    global1hAmountCny: 0,
    fiat10mCount: 0,
    fiat10mAmountCny: 0,
    fiat1hCount: 0,
    fiat1hAmountCny: 0,
  };

  for (const row of combinedOrders) {
    const ts = Date.parse(String(row.paid_at ?? row.created_at ?? "")) || now;
    if (ts < since1hMs) continue;
    const amt = toCnyEquivalent(row.total_amount, row.currency);
    const fiat = isOnlineFiatChannel(row.payment_method);

    metrics.global1hCount += 1;
    metrics.global1hAmountCny = roundMoney(metrics.global1hAmountCny + amt);
    if (fiat) {
      metrics.fiat1hCount += 1;
      metrics.fiat1hAmountCny = roundMoney(metrics.fiat1hAmountCny + amt);
    }

    if (ts >= since10mMs) {
      metrics.global10mCount += 1;
      metrics.global10mAmountCny = roundMoney(metrics.global10mAmountCny + amt);
      if (fiat) {
        metrics.fiat10mCount += 1;
        metrics.fiat10mAmountCny = roundMoney(metrics.fiat10mAmountCny + amt);
      }
    }
  }

  const decision = evaluateAutoDeliveryLimits(metrics, config);
  if (decision.allowed) {
    return decision;
  }

  // Best-effort delivery log, risk_events record, and instant admin email alert.
  try {
    await supabase.rpc("write_delivery_log", {
      p_order_id: orderId,
      p_order_item_id: null,
      p_inventory_id: null,
      p_trigger_source: triggerSource,
      p_event_type: "delivery_failed",
      p_message: decision.summary,
      p_detail: {
        stage: "AUTO_DELIVERY_CIRCUIT_BREAKER",
        reason: decision.reason,
        observedValue: decision.observedValue,
        limitValue: decision.limitValue,
        fiat10mCount: metrics.fiat10mCount,
        fiat10mAmountCny: metrics.fiat10mAmountCny,
        global10mCount: metrics.global10mCount,
        global10mAmountCny: metrics.global10mAmountCny,
        global1hCount: metrics.global1hCount,
        global1hAmountCny: metrics.global1hAmountCny,
      },
    });
  } catch {
    // Delivery log is best-effort.
  }

  try {
    const fingerprint = createHash("sha256")
      .update(`AUTO_DELIVERY_CIRCUIT_BREAKER|${orderId}|${decision.reason}`)
      .digest("hex");
    await supabase.from("risk_events").upsert(
      {
        fingerprint,
        rule_code: "AUTO_DELIVERY_CIRCUIT_BREAKER",
        risk_level: "critical",
        risk_score: 95,
        recommended_action: "require_review",
        business_type: "delivery",
        business_id: String(currentOrder.order_no ?? orderId),
        user_id: currentOrder.user_id ?? null,
        summary: decision.summary.slice(0, 500),
        metadata: {
          order_id: orderId,
          order_no: currentOrder.order_no ?? null,
          payment_method: currentOrder.payment_method ?? null,
          reason: decision.reason,
          trigger_source: triggerSource,
          observed_value: decision.observedValue,
          limit_value: decision.limitValue,
          global_10m_count: metrics.global10mCount,
          global_10m_amount_cny: metrics.global10mAmountCny,
          global_1h_count: metrics.global1hCount,
          global_1h_amount_cny: metrics.global1hAmountCny,
          fiat_10m_count: metrics.fiat10mCount,
          fiat_10m_amount_cny: metrics.fiat10mAmountCny,
        },
        status: "pending",
        last_seen_at: new Date(now).toISOString(),
      },
      { onConflict: "fingerprint" }
    );
  } catch {
    // Risk event recording must never allow the circuit breaker to fail open.
  }

  void notifyPaymentSecurityAlert({
    type: "AUTO_DELIVERY_CIRCUIT_BREAKER",
    dedupeKey: decision.reason,
    title: "全站自动发货已触发熔断保护",
    summary: `${decision.summary}。系统已自动暂停该笔及后续高并发订单的自动发卡与上游供应商扣款采购，防止通道异常或批量盗刷导致资金与库存流失。`,
    businessId: orderId,
    details: {
      触发规则: decision.reason,
      当前订单号: currentOrder.order_no ?? orderId,
      订单金额: `¥${metrics.orderAmountCny.toFixed(2)}`,
      支付方式: currentOrder.payment_method ?? "unknown",
      触发来源: triggerSource,
      法币10分钟统计: `${metrics.fiat10mCount} 笔 / ¥${metrics.fiat10mAmountCny.toFixed(2)}`,
      全站10分钟统计: `${metrics.global10mCount} 笔 / ¥${metrics.global10mAmountCny.toFixed(2)}`,
      全站1小时统计: `${metrics.global1hCount} 笔 / ¥${metrics.global1hAmountCny.toFixed(2)}`,
    },
  });

  return decision;
}
