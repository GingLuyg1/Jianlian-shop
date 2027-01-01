import type { SupabaseClient } from "@supabase/supabase-js";

import { fulfillSupplierOrderWithSupabase } from "@/lib/providers/core/supplier-router";
import { refreshSupplierStockForOrder } from "@/lib/providers/core/post-order-stock-refresh";
import { sendOrderDeliveryEmail } from "@/lib/email/order-delivery-email";
import { ensureTgCodeProxiesForOrder } from "@/lib/tg-code/proxy-service";
import { checkAndNotifyTelegramLowStockForOrder } from "@/lib/notifications/telegram";
import { enforceAutoDeliveryCircuitBreaker } from "@/lib/security/auto-delivery-circuit-breaker";
import { runLocalStockPriorityDelivery } from "./local-stock-priority.mjs";

export type DeliveryServiceResult = {
  ok: boolean;
  order_id?: string;
  delivered_count?: number;
  failed_count?: number;
  idempotent?: boolean;
  message?: string;
};

export type DeliveryInternalStage =
  | "LOCAL_RESERVATION_STARTED"
  | "LOCAL_RESERVATION_COMPLETED"
  | "LOCAL_RESERVATION_RPC_FAILED"
  | "LOCAL_RESERVATION_RESULT_INVALID"
  | "LOCAL_PRIORITY_BLOCKED"
  | "LOCAL_DELIVERY_STARTED"
  | "LOCAL_DELIVERY_COMPLETED"
  | "LOCAL_DELIVERY_RPC_FAILED"
  | "DAJU_FALLBACK_STARTED"
  | "DAJU_FALLBACK_COMPLETED"
  | "DAJU_FALLBACK_FAILED"
  | "AUTO_DELIVERY_CIRCUIT_BREAKER";

export type DeliveryInternalEvent = {
  stage: DeliveryInternalStage;
  error: unknown | null;
};

function stageError(code: DeliveryInternalStage) {
  const error = new Error(code) as Error & { code: string };
  error.code = code;
  return error;
}

function notifyStage(
  onStage: ((event: DeliveryInternalEvent) => void) | undefined,
  stage: DeliveryInternalStage,
  error: unknown = null
) {
  try {
    onStage?.({ stage, error });
  } catch {
    // Diagnostics must never change fulfillment behavior.
  }
}

function rawMessage(error: unknown) {
  return (
    (error as { message?: string } | null | undefined)?.message ??
    (typeof error === "string" ? error : "")
  );
}

export function getDeliveryErrorMessage(error: unknown, fallback = "自动发货处理失败") {
  const message = rawMessage(error);

  if (/^(?:LOCAL_|DAJU_FALLBACK_)/.test(message)) return fallback;

  if (
    message.includes("Could not find the function") ||
    message.includes("Could not find the table") ||
    message.includes("schema cache") ||
    message.includes("PGRST") ||
    message.includes("42P01") ||
    message.includes("42883")
  ) {
    return "数字发货功能尚未完成数据库初始化，请管理员执行数字发货 migration。";
  }

  if (message.includes("permission denied") || message.includes("requires service role") || message.includes("access denied")) {
    return "无权执行自动发货操作";
  }

  if (message.includes("not paid") || message.includes("未支付")) return "订单未支付，不能发货";
  if (message.includes("not found") || message.includes("不存在")) return "订单不存在或无权查看";
  if (message.includes("not allow delivery") || message.includes("取消") || message.includes("过期") || message.includes("退款")) {
    return "订单当前状态不能发货";
  }
  if (message.includes("reserved inventory is insufficient") || message.includes("库存不足")) {
    return "自动发货库存不足，请人工处理";
  }
  if (message.includes("state changed")) return "库存状态已变化，请稍后重试或人工处理";

  return message || fallback;
}

const CUSTOMER_DELIVERY_FALLBACK = "订单已支付成功，自动发货暂未完成，系统已安排客服人工为您处理，请稍候或联系在线客服";

const INTERNAL_DELIVERY_DETAIL_RE =
  /bitrefill|5sim|fivesim|fivemail|5mail|kuajingzy|didipifa|xingxuan|xiamuid|tigeracc|5ee\.ee|泰格|老虎网|下木|hanfolk|daju|simcardhome|snpay|liuhaoyi|上游|供应商|进价|成本风控|后台|人工停售|停售该规格|补充余额|账户余额不足|未启用|采购结果|migration|数据库初始化|service\s*role|schema\s*cache|pgrst|42p01|42883/i;

/**
 * Returns a strict white-label customer-safe delivery notice.
 * Never exposes upstream supplier names, upstream account balances, cost caps,
 * or internal admin/database diagnostics to buyer-facing API responses.
 */
export function sanitizeDeliveryErrorForCustomer(
  error: unknown,
  fallback = CUSTOMER_DELIVERY_FALLBACK
): string {
  const internalMsg = getDeliveryErrorMessage(error, fallback);
  if (!internalMsg) return fallback;

  if (internalMsg === "订单未支付，不能发货" || internalMsg === "订单当前状态不能发货") {
    return internalMsg;
  }

  if (
    /缺货|下架|库存不足|库存状态已变化/.test(internalMsg) &&
    !/余额不足/.test(internalMsg)
  ) {
    return "订单已支付成功，当前商品库存正在补充处理中，客服将尽快为您人工发货，请稍候或联系在线客服";
  }

  if (INTERNAL_DELIVERY_DETAIL_RE.test(internalMsg)) {
    return fallback;
  }

  return fallback;
}

export async function deliverDigitalOrder(
  supabase: SupabaseClient,
  orderId: string,
  triggerSource = "server",
  onStage?: (event: DeliveryInternalEvent) => void,
  localBitrefill?: Parameters<typeof fulfillSupplierOrderWithSupabase>[3]
): Promise<DeliveryServiceResult> {
  const breaker = await enforceAutoDeliveryCircuitBreaker(supabase, orderId, triggerSource);
  if (!breaker.allowed) {
    const breakerError = new Error(breaker.message) as Error & { code?: string };
    breakerError.code = breaker.code;
    notifyStage(onStage, "AUTO_DELIVERY_CIRCUIT_BREAKER", breakerError);
    throw breakerError;
  }

  const priority = await runLocalStockPriorityDelivery({
    reserveLocal: async () => {
      notifyStage(onStage, "LOCAL_RESERVATION_STARTED");
      const { data, error } = await supabase.rpc("reserve_local_inventory_for_daju_order", {
        p_order_id: orderId,
        p_trigger_source: triggerSource,
      });
      if (error) {
        const safeError = stageError("LOCAL_RESERVATION_RPC_FAILED");
        notifyStage(onStage, "LOCAL_RESERVATION_RPC_FAILED", safeError);
        throw safeError;
      }
      notifyStage(onStage, "LOCAL_RESERVATION_COMPLETED");
      return data;
    },
    deliverLocal: async () => {
      notifyStage(onStage, "LOCAL_DELIVERY_STARTED");
      const { data, error } = await supabase.rpc("deliver_digital_order", {
        p_order_id: orderId,
        p_trigger_source: triggerSource,
      });
      if (error) {
        try {
          await supabase.rpc("write_delivery_log", {
            p_order_id: orderId,
            p_order_item_id: null,
            p_inventory_id: null,
            p_trigger_source: triggerSource,
            p_event_type: "delivery_failed",
            p_message: getDeliveryErrorMessage(error),
            p_detail: {},
          });
        } catch {
          // Delivery logging is best-effort; the original delivery error is reported below.
        }
        const safeError = stageError("LOCAL_DELIVERY_RPC_FAILED");
        notifyStage(onStage, "LOCAL_DELIVERY_RPC_FAILED", safeError);
        const rawErrMsg = rawMessage(error);
        if (rawErrMsg.includes("reserved inventory is insufficient") || rawErrMsg.includes("库存不足")) {
          void checkAndNotifyTelegramLowStockForOrder(supabase, orderId, getDeliveryErrorMessage(error)).catch(() => undefined);
        }
        throw safeError;
      }
      notifyStage(onStage, "LOCAL_DELIVERY_COMPLETED");
      return data;
    },
    deliverSupplier: async () => {
      notifyStage(onStage, "DAJU_FALLBACK_STARTED");
      try {
        const result = await fulfillSupplierOrderWithSupabase(supabase, orderId, triggerSource, localBitrefill);
        notifyStage(onStage, "DAJU_FALLBACK_COMPLETED");
        return result;
      } catch (error) {
        try {
          const safeDetail = rawMessage(error).replace(/[^\w\s:.,\-/()[\]中文\u4e00-\u9fff]/g, "").slice(0, 240);
          await supabase.rpc("write_delivery_log", {
            p_order_id: orderId,
            p_order_item_id: null,
            p_inventory_id: null,
            p_trigger_source: triggerSource,
            p_event_type: "delivery_failed",
            p_message: getDeliveryErrorMessage(error, "供应商自动发货失败"),
            p_detail: safeDetail ? { stage: "DAJU_FALLBACK_FAILED", reason: safeDetail } : { stage: "DAJU_FALLBACK_FAILED" },
          });
        } catch {
          // Delivery logging is best-effort; the original delivery error is reported below.
        }
        const safeError = stageError("DAJU_FALLBACK_FAILED");
        notifyStage(onStage, "DAJU_FALLBACK_FAILED", safeError);
        throw safeError;
      }
    },
    onStage: ({ stage, error }) => notifyStage(onStage, stage, error),
  });
  const supplier = priority.supplier;
  if (supplier.uncertain > 0) {
    throw new Error("供应商采购结果不明确，禁止自动重试，请人工核对");
  }
  if (supplier.failed > 0 || supplier.needsInput > 0) {
    const code = String(supplier.lastErrorCode ?? "").trim().toUpperCase();
    const codePrefix = code.split(":")[0]?.trim() ?? "";
    if (codePrefix === "BITREFILL_PACKAGE_UNAVAILABLE") {
      throw new Error("上游该面值当前暂时缺货或已下架，请在后台停售该规格，或人工改发其他面值 / 退款");
    }
    if (codePrefix === "BITREFILL_PRODUCT_OUT_OF_STOCK") {
      throw new Error("上游该商品当前暂时缺货，请稍后重试或在后台人工处理");
    }
    if (
      codePrefix === "BITREFILL_INSUFFICIENT_BALANCE" ||
      codePrefix === "BITREFILL_BALANCE_INSUFFICIENT"
    ) {
      throw new Error("Bitrefill 上游账户余额不足，请补充余额后重试自动发货");
    }
    if (code.includes("COST_EXCEEDED") || code.includes("CAP_EXCEEDED")) {
      throw new Error("上游实时进价超出成本风控上限，已自动拦截防亏损，请核对最新报价后人工处理");
    }
    throw new Error("供应商自动发货未完成，请在后台人工处理");
  }
  if (
    priority.reservation.supplierFallbackCount > 0 &&
    supplier.handled === 0 &&
    supplier.fulfilled === 0
  ) {
    throw new Error("供应商自动采购当前未启用，订单已收款并转入后台人工发货");
  }

  const result = (priority.local ?? { ok: true, delivered_count: 0, idempotent: true }) as DeliveryServiceResult;
  if (result.ok === false) {
    throw new Error(result.message || "自动发货处理失败，等待人工处理");
  }

  const totalDelivered = Number(result.delivered_count ?? 0) + supplier.fulfilled;
  if (totalDelivered > 0) {
    await ensureTgCodeProxiesForOrder(supabase, orderId).catch(() => undefined);
    void sendOrderDeliveryEmail(supabase, orderId).catch(() => undefined);
    void refreshSupplierStockForOrder(supabase, orderId)
      .then((refreshedStocks) =>
        checkAndNotifyTelegramLowStockForOrder(supabase, orderId, null, refreshedStocks)
      )
      .catch(() => checkAndNotifyTelegramLowStockForOrder(supabase, orderId))
      .catch(() => undefined);
  }

  return {
    ...result,
    delivered_count: totalDelivered,
  };
}
