import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { deliverDigitalOrder, getDeliveryErrorMessage } from "@/lib/delivery/delivery-service";
import { notifyTelegramPaymentSuccessByBusiness } from "@/lib/notifications/telegram";
import {
  syncOrderReferralCommissionSafe,
  syncRechargeReferralCommissionSafe,
} from "@/lib/promotion/referral-commission-service";
import type { PaymentCurrency } from "@/lib/payments/channel-types";
import { getSafeErrorMessage } from "@/lib/payments/payment-errors";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const COMPLETE_PAYMENT_SERVICE_IMPLEMENTED = true;

export type CompletePaymentInput = {
  paymentSessionId: string;
  providerTransactionId: string;
  amount: string | number;
  currency: PaymentCurrency | string;
  paidAt?: string | null;
  source: "callback" | "reconciliation";
};

export type CompletePaymentResult = {
  ok: true;
  idempotent: boolean;
  businessType: "order" | "recharge";
  businessId: string;
  businessNo: string | null;
  deliveryError?: string;
};

export async function completePayment(
  input: CompletePaymentInput,
  client?: SupabaseClient
): Promise<CompletePaymentResult> {
  const service = client ?? getSupabaseServiceRoleClient();
  if (!service) throw new Error("服务端支付密钥未配置，无法完成可信支付处理。");
  if (!input.providerTransactionId.trim()) throw new Error("渠道交易号为空，不能确认支付。");

  const { data, error } = await service.rpc("complete_payment_session", {
    p_session_id: input.paymentSessionId,
    p_provider_transaction_id: input.providerTransactionId.trim(),
    p_paid_amount: input.amount,
    p_currency: input.currency,
    p_paid_at: input.paidAt ?? new Date().toISOString(),
  });
  if (error) throw error;

  const result = normalizeResult(data);
  if (!result.idempotent) {
    // Lock the effective channel fee schedule onto payment_sessions.metadata.fee_snapshot
    // (write-once) so future fee rate adjustments never retroactively distort historical profit.
    void import("@/lib/finance/channel-fee-config")
      .then((mod) => mod.lockPaymentSessionFeeSnapshot(service, input.paymentSessionId, "payment_completed"))
      .catch(() => undefined);
  }
  if (result.businessType === "recharge") {
    void syncRechargeReferralCommissionSafe(service, result.businessId);
    if (!result.idempotent) {
      void notifyTelegramPaymentSuccessByBusiness(
        {
          businessType: "recharge",
          businessId: result.businessId,
          businessNo: result.businessNo,
          amount: input.amount,
          currency: String(input.currency ?? "CNY"),
          source: input.source,
        },
        service
      ).catch(() => undefined);
    }
  }
  if (result.businessType === "order") {
    void syncOrderReferralCommissionSafe(service, result.businessId);
    let deliveryErrorMessage: string | null = null;
    try {
      await deliverDigitalOrder(service, result.businessId, input.source);
    } catch (deliveryError) {
      const deliveryMessage = getDeliveryErrorMessage(deliveryError, "自动发货失败，等待人工处理");
      deliveryErrorMessage = deliveryMessage;
      await service
        .from("payment_sessions")
        .update({ last_error: deliveryMessage })
        .eq("id", input.paymentSessionId);
      if (!result.idempotent) {
        void notifyTelegramPaymentSuccessByBusiness(
          {
            businessType: "order",
            businessId: result.businessId,
            businessNo: result.businessNo,
            amount: input.amount,
            currency: String(input.currency ?? "CNY"),
            source: input.source,
            deliveryError: deliveryErrorMessage,
          },
          service
        ).catch(() => undefined);
      }
      return { ...result, deliveryError: deliveryMessage };
    }
    if (!result.idempotent) {
      void notifyTelegramPaymentSuccessByBusiness(
        {
          businessType: "order",
          businessId: result.businessId,
          businessNo: result.businessNo,
          amount: input.amount,
          currency: String(input.currency ?? "CNY"),
          source: input.source,
        },
        service
      ).catch(() => undefined);
    }
  }
  return result;
}

function normalizeResult(value: unknown): CompletePaymentResult {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const businessType = row.businessType === "order" ? "order" : "recharge";
  const businessId = String(row.businessId ?? "");
  if (!businessId) throw new Error("支付完成服务未返回业务 ID");
  return {
    ok: true,
    idempotent: row.idempotent === true,
    businessType,
    businessId,
    businessNo: typeof row.businessNo === "string" ? row.businessNo : null,
  };
}

export function getCompletePaymentErrorMessage(error: unknown) {
  return getSafeErrorMessage(error, "支付成功业务处理失败");
}
