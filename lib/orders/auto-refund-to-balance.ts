import "server-only";

import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { closeUndeliveredRecordsForRefundedOrder } from "@/lib/orders/refund-closure";
import { notifyTelegramAdminAlert, notifyTelegramRefund } from "@/lib/notifications/telegram";

export type AutoRefundOrderResult = {
  ok: boolean;
  idempotent: boolean;
  refundNo: string | null;
  transactionNo: string | null;
  refundAmount: number;
  fullRefund: boolean;
  error?: string;
};

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

const GUEST_EMAIL_SUFFIX = "@guest.jianlian.shop";

function isGuestEmailAddress(email: unknown): boolean {
  return typeof email === "string" && email.trim().toLowerCase().endsWith(GUEST_EMAIL_SUFFIX);
}

function isMissingRpcError(err: { code?: string; message?: string } | null | undefined): boolean {
  const code = String(err?.code ?? "");
  const msg = String(err?.message ?? "").toLowerCase();
  return (
    code === "42883" ||
    code === "PGRST202" ||
    msg.includes("could not find the function")
  );
}

function sanitizeAlertText(raw: unknown, maxLen = 140): string {
  const cleaned = String(raw ?? "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, maxLen) || "—";
}

function maskOrderRef(orderNo: string | null | undefined, orderId: string): string {
  const cleanNo = String(orderNo ?? "").trim();
  if (cleanNo) return cleanNo;
  const cleanId = String(orderId ?? "").trim();
  return cleanId.length > 12 ? `${cleanId.slice(0, 8)}…${cleanId.slice(-4)}` : cleanId || "unknown";
}

function dispatchGuestAutoRefundBlockedAlert(
  service: SupabaseClient,
  input: {
    orderId: string;
    orderNo?: string | null;
    amount: number;
    currency?: string | null;
    reason: string;
  }
) {
  void (async () => {
    let resolvedOrderNo = input.orderNo ? String(input.orderNo).trim() : "";
    let resolvedCurrency = String(input.currency || "CNY").trim() || "CNY";
    if (!resolvedOrderNo) {
      try {
        const { data: orderRow } = await service
          .from("orders")
          .select("order_no,currency")
          .eq("id", input.orderId)
          .maybeSingle();
        if (orderRow && typeof orderRow === "object") {
          resolvedOrderNo = String((orderRow as { order_no?: unknown }).order_no ?? "").trim();
          const rowCurrency = String((orderRow as { currency?: unknown }).currency ?? "").trim();
          if (rowCurrency) resolvedCurrency = rowCurrency;
        }
      } catch {
        // Fallback to masked orderId below
      }
    }
    const orderRef = maskOrderRef(resolvedOrderNo, input.orderId);
    await notifyTelegramAdminAlert(
      {
        severity: "warning",
        category: "游客订单自动退余额拦截 / REFUND_GUEST_USER_NOT_ALLOWED",
        title: `游客订单 ${orderRef} 无法自动退回余额，需人工原路退款`,
        summary: "系统拦截了游客池账号的自动退余额操作，请客服核实支付渠道并联系客户人工原路退款。",
        details: [
          { label: "订单号", value: orderRef },
          { label: "待退金额", value: `${resolvedCurrency} ${input.amount.toFixed(2)}` },
          { label: "拦截原因", value: "REFUND_GUEST_USER_NOT_ALLOWED（游客池账号禁止退站内余额）" },
          { label: "触发原因", value: sanitizeAlertText(input.reason, 120) },
        ],
        actionHint: "请在运营后台「订单管理」查验原支付通道，执行原路退款并在订单备注中登记退款凭证。",
      },
      service
    );
  })().catch(() => undefined);
}

/**
 * Atomic, idempotent system auto-refund to customer's site balance.
 * Used when an upstream supplier deterministically rejects a request BEFORE charging
 * (e.g. 5mail FIVEMAIL_OUT_OF_STOCK / FIVEMAIL_PROJECT_DISABLED) or for undelivered
 * units of a batch partial allocation.
 *
 * - Prefers Postgres RPC `system_auto_refund_order_to_balance` when installed.
 * - Falls back to a DB-unique-locked (`refund_requests(user_id, client_request_id)`) +
 *   optimistic CAS (`profiles.balance`) flow so it works immediately with zero double-refund risk.
 */
export async function autoRefundOrderToBalance(
  service: SupabaseClient,
  input: {
    orderId: string;
    amount: number;
    requestId: string;
    reason: string;
    userVisibleNote?: string;
    suppressTelegramNotify?: boolean;
  }
): Promise<AutoRefundOrderResult> {
  const amount = roundMoney(Number(input.amount));
  if (!input.orderId || !Number.isFinite(amount) || amount <= 0) {
    return { ok: false, idempotent: false, refundNo: null, transactionNo: null, refundAmount: 0, fullRefund: false, error: "INVALID_AMOUNT" };
  }

  const requestId = input.requestId.trim().slice(0, 80);
  const reason = input.reason.trim() || "上游通道暂时缺货，系统自动退回站内余额";
  const userVisibleNote =
    input.userVisibleNote?.trim() ||
    `上游通道暂时缺货，系统已自动将 ¥${amount.toFixed(2)} 退回至您的站内余额`;

  // 1. Try canonical Postgres RPC first
  try {
    const { data: rpcData, error: rpcErr } = await service.rpc("system_auto_refund_order_to_balance", {
      p_order_id: input.orderId,
      p_refund_amount: amount,
      p_reason: reason,
      p_request_id: requestId,
      p_user_visible_note: userVisibleNote,
    });

    if (!rpcErr && rpcData && typeof rpcData === "object") {
      const rec = rpcData as Record<string, unknown>;
      const fullRefund = rec.fully_refunded === true || rec.full_refund === true;
      const idempotent = rec.idempotent === true;
      const refundNo = typeof rec.refund_no === "string" ? rec.refund_no : null;
      const transactionNo = typeof rec.transaction_no === "string" ? rec.transaction_no : null;
      const refundedAmt = Number(rec.refund_amount ?? rec.refunded_amount ?? amount) || amount;

      if (fullRefund) {
        await closeUndeliveredRecordsForRefundedOrder(service, {
          orderId: input.orderId,
          operatorId: null,
          reason,
        });
      }

      if (!idempotent && !input.suppressTelegramNotify) {
        void notifyTelegramRefund(
          {
            refundNo,
            orderNo: typeof rec.order_no === "string" ? rec.order_no : input.orderId,
            actionLabel: fullRefund ? "缺货自动秒退（全额退余额）" : "部分缺货自动退差价（退余额）",
            amount: refundedAmt,
            currency: "CNY",
            refundMethod: "balance",
            reason,
            operatorEmail: "system-auto-refund",
          },
          service
        ).catch(() => undefined);
      }

      return {
        ok: true,
        idempotent,
        refundNo,
        transactionNo,
        refundAmount: refundedAmt,
        fullRefund,
      };
    }

    if (rpcErr && !isMissingRpcError(rpcErr)) {
      console.error("[AutoRefund] RPC failed", { orderId: input.orderId, message: rpcErr.message });
      if (String(rpcErr.message ?? "").includes("REFUND_GUEST_USER_NOT_ALLOWED")) {
        dispatchGuestAutoRefundBlockedAlert(service, {
          orderId: input.orderId,
          amount,
          reason,
        });
      }
      return {
        ok: false,
        idempotent: false,
        refundNo: null,
        transactionNo: null,
        refundAmount: 0,
        fullRefund: false,
        error: rpcErr.message,
      };
    }
  } catch (err) {
    console.warn("[AutoRefund] RPC exception, trying fallback", {
      orderId: input.orderId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  // 2. Fallback: DB-unique-locked (`refund_requests.user_id + client_request_id`) + CAS balance credit
  try {
    const { data: order, error: orderErr } = await service
      .from("orders")
      .select("id,order_no,user_id,status,payment_status,total_amount,addon_amount,refunded_amount,refund_status,currency,admin_note")
      .eq("id", input.orderId)
      .maybeSingle();

    if (orderErr || !order) {
      return { ok: false, idempotent: false, refundNo: null, transactionNo: null, refundAmount: 0, fullRefund: false, error: "ORDER_NOT_FOUND" };
    }
    if (!order.user_id) {
      return { ok: false, idempotent: false, refundNo: null, transactionNo: null, refundAmount: 0, fullRefund: false, error: "NO_USER_ACCOUNT" };
    }

    const { data: initialProfile, error: initialProfileErr } = await service
      .from("profiles")
      .select("id,email,balance")
      .eq("id", order.user_id)
      .maybeSingle();

    if (initialProfileErr || !initialProfile) {
      return { ok: false, idempotent: false, refundNo: null, transactionNo: null, refundAmount: 0, fullRefund: false, error: "USER_PROFILE_NOT_FOUND" };
    }
    if (isGuestEmailAddress((initialProfile as { email?: unknown }).email)) {
      dispatchGuestAutoRefundBlockedAlert(service, {
        orderId: String(order.id),
        orderNo: order.order_no ? String(order.order_no) : null,
        amount,
        currency: order.currency ? String(order.currency) : "CNY",
        reason,
      });
      return {
        ok: false,
        idempotent: false,
        refundNo: null,
        transactionNo: null,
        refundAmount: 0,
        fullRefund: false,
        error: "REFUND_GUEST_USER_NOT_ALLOWED",
      };
    }

    const { data: existingTx } = await service
      .from("balance_transactions")
      .select("user_id,transaction_no,amount,metadata")
      .eq("business_type", "refund")
      .eq("business_id", requestId)
      .eq("status", "completed")
      .maybeSingle();

    if (existingTx) {
      const existingOrderId =
        existingTx.metadata && typeof existingTx.metadata === "object"
          ? String((existingTx.metadata as Record<string, unknown>).order_id ?? "")
          : "";
      if (
        String((existingTx as { user_id?: unknown }).user_id ?? "") !== String(order.user_id) ||
        (existingOrderId && existingOrderId !== String(order.id))
      ) {
        return {
          ok: false,
          idempotent: false,
          refundNo: null,
          transactionNo: null,
          refundAmount: 0,
          fullRefund: false,
          error: "REFUND_REQUEST_ID_CONFLICT",
        };
      }
      return {
        ok: true,
        idempotent: true,
        refundNo:
          existingTx.metadata && typeof existingTx.metadata === "object"
            ? String((existingTx.metadata as Record<string, unknown>).refund_no ?? "") || null
            : null,
        transactionNo: String(existingTx.transaction_no ?? "") || null,
        refundAmount: Number(existingTx.amount ?? amount) || amount,
        fullRefund: String(order.refund_status ?? "") === "full",
      };
    }

    if (!["paid", "partially_refunded"].includes(String(order.payment_status ?? ""))) {
      return { ok: false, idempotent: false, refundNo: null, transactionNo: null, refundAmount: 0, fullRefund: false, error: "ORDER_NOT_PAID" };
    }

    const totalAmount = Number(order.total_amount ?? 0);
    const addonAmount = Math.max(0, Number(order.addon_amount ?? 0) || 0);
    const productCap = roundMoney(Math.max(0, totalAmount - addonAmount));
    const alreadyRefunded = Number(order.refunded_amount ?? 0);
    const refundable = roundMoney(Math.max(0, productCap - alreadyRefunded));
    const effectiveAmount = roundMoney(Math.min(refundable, amount));
    if (effectiveAmount <= 0) {
      return { ok: false, idempotent: false, refundNo: null, transactionNo: null, refundAmount: 0, fullRefund: false, error: "ALREADY_REFUNDED" };
    }

    const nowIso = new Date().toISOString();
    const stamp = nowIso.replace(/[-:TZ.]/g, "").slice(0, 14);
    const refundNo = `RF${stamp}${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const txNo = `BT${stamp}${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

    // Acquire atomic idempotency lock via unique index refund_requests_user_client_request_unique.
    // Always start in status='processing' and NEVER mark 'succeeded' until balance credit and ledger insert succeed.
    const { data: insertedRefund, error: refundInsertErr } = await service
      .from("refund_requests")
      .insert({
        refund_no: refundNo,
        order_id: order.id,
        user_id: order.user_id,
        request_type: "refund",
        reason_code: "auto_out_of_stock_refund",
        reason_detail: reason,
        requested_amount: effectiveAmount,
        approved_amount: effectiveAmount,
        currency: order.currency || "CNY",
        status: "processing",
        refund_method: "balance",
        provider_status: "system_balance_refund_processing",
        review_note: reason,
        user_visible_note: userVisibleNote,
        reviewed_by: null,
        reviewed_at: nowIso,
        completed_at: null,
        client_request_id: requestId,
      })
      .select("id,refund_no")
      .single();

    if (refundInsertErr) {
      if (refundInsertErr.code === "23505") {
        // Must verify balance_transactions actually recorded the credit before claiming idempotent success.
        const { data: conflictTx, error: conflictTxErr } = await service
          .from("balance_transactions")
          .select("user_id,transaction_no,amount,metadata")
          .eq("business_type", "refund")
          .eq("business_id", requestId)
          .eq("status", "completed")
          .maybeSingle();

        if (!conflictTxErr && conflictTx) {
          const conflictOrderId =
            conflictTx.metadata && typeof conflictTx.metadata === "object"
              ? String((conflictTx.metadata as Record<string, unknown>).order_id ?? "")
              : "";
          if (
            String((conflictTx as { user_id?: unknown }).user_id ?? "") !== String(order.user_id) ||
            (conflictOrderId && conflictOrderId !== String(order.id))
          ) {
            return {
              ok: false,
              idempotent: false,
              refundNo: null,
              transactionNo: null,
              refundAmount: 0,
              fullRefund: false,
              error: "REFUND_REQUEST_ID_CONFLICT",
            };
          }
          return {
            ok: true,
            idempotent: true,
            refundNo:
              conflictTx.metadata && typeof conflictTx.metadata === "object"
                ? String((conflictTx.metadata as Record<string, unknown>).refund_no ?? "") || null
                : null,
            transactionNo: String(conflictTx.transaction_no ?? "") || null,
            refundAmount: Number(conflictTx.amount ?? effectiveAmount) || effectiveAmount,
            fullRefund: String(order.refund_status ?? "") === "full",
          };
        }

        const { data: existingRefundReq } = await service
          .from("refund_requests")
          .select("refund_no,status,provider_status")
          .eq("user_id", order.user_id)
          .eq("client_request_id", requestId)
          .maybeSingle();

        const existingReqStatus = String((existingRefundReq as { status?: unknown } | null)?.status ?? "");
        const existingProviderStatus = String(
          (existingRefundReq as { provider_status?: unknown } | null)?.provider_status ?? ""
        );
        return {
          ok: false,
          idempotent: false,
          refundNo: existingRefundReq ? String((existingRefundReq as { refund_no?: unknown }).refund_no ?? "") || null : null,
          transactionNo: null,
          refundAmount: 0,
          fullRefund: false,
          error:
            existingProviderStatus === "balance_credited_ledger_pending"
              ? "BALANCE_CREDITED_LEDGER_PENDING"
              : existingReqStatus === "failed"
                ? "REFUND_PREVIOUSLY_FAILED"
                : "REFUND_UNCREDITED_CONFLICT",
        };
      }
      console.error("[AutoRefund] refund_requests insert failed", refundInsertErr.message);
      return { ok: false, idempotent: false, refundNo: null, transactionNo: null, refundAmount: 0, fullRefund: false, error: refundInsertErr.message };
    }

    // Optimistic CAS loop to credit profiles.balance without losing concurrent balance changes
    let balanceBefore = 0;
    let balanceAfter = 0;
    let credited = false;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { data: prof, error: profErr } = await service
        .from("profiles")
        .select("id,balance")
        .eq("id", order.user_id)
        .maybeSingle();
      if (profErr || !prof) break;
      balanceBefore = Number(prof.balance ?? 0);
      balanceAfter = Number((balanceBefore + effectiveAmount).toFixed(6));
      const { data: updatedRows, error: casUpdateErr } = await service
        .from("profiles")
        .update({ balance: balanceAfter, updated_at: new Date().toISOString() })
        .eq("id", order.user_id)
        .eq("balance", prof.balance)
        .select("id");
      if (!casUpdateErr && Array.isArray(updatedRows) && updatedRows.length === 1) {
        credited = true;
        break;
      }
    }

    if (!credited) {
      const failedAtIso = new Date().toISOString();
      const { error: failMarkErr } = await service
        .from("refund_requests")
        .update({
          status: "failed",
          provider_status: "balance_cas_failed",
          completed_at: null,
          failed_at: failedAtIso,
          updated_at: failedAtIso,
        })
        .eq("id", insertedRefund.id)
        .eq("status", "processing");
      if (failMarkErr) {
        console.error("[AutoRefund] failed to mark refund_request failed after CAS failure", {
          orderId: order.id,
          refundId: insertedRefund.id,
          message: failMarkErr.message,
        });
      }
      await service.from("refund_status_logs").insert({
        refund_id: insertedRefund.id,
        order_id: order.id,
        from_status: "processing",
        to_status: "failed",
        operator_id: null,
        operator_type: "system",
        note: "BALANCE_CAS_FAILED",
      });
      console.error("[AutoRefund] CAS balance credit failed", { orderId: order.id, userId: order.user_id });
      return { ok: false, idempotent: false, refundNo, transactionNo: null, refundAmount: 0, fullRefund: false, error: "BALANCE_CAS_FAILED" };
    }

    const { error: txInsertErr } = await service.from("balance_transactions").insert({
      user_id: order.user_id,
      transaction_no: txNo,
      business_type: "refund",
      business_id: requestId,
      direction: "credit",
      amount: effectiveAmount,
      balance_before: balanceBefore,
      balance_after: balanceAfter,
      currency: order.currency || "CNY",
      status: "completed",
      remark: `订单退款：${order.order_no}（${reason}）`,
      metadata: {
        refund_id: insertedRefund.id,
        refund_no: refundNo,
        order_id: order.id,
        order_no: order.order_no,
        request_id: requestId,
        source: "auto_out_of_stock_refund",
      },
    });

    if (txInsertErr) {
      const ledgerFailedIso = new Date().toISOString();
      console.error("[AutoRefund] balance_transactions insert failed after CAS balance credit", {
        orderId: order.id,
        refundId: insertedRefund.id,
        code: txInsertErr.code,
        message: txInsertErr.message,
      });
      // CRITICAL: profiles.balance has ALREADY been credited by CAS above.
      // NEVER flip status to 'failed' (which would invite manual/automated double refunds).
      // Keep status='processing' and mark provider_status='balance_credited_ledger_pending'.
      await service
        .from("refund_requests")
        .update({
          provider_status: "balance_credited_ledger_pending",
          updated_at: ledgerFailedIso,
        })
        .eq("id", insertedRefund.id)
        .eq("status", "processing");
      await service.from("refund_status_logs").insert({
        refund_id: insertedRefund.id,
        order_id: order.id,
        from_status: "processing",
        to_status: "processing",
        operator_id: null,
        operator_type: "system",
        note: `BALANCE_CREDITED_LEDGER_PENDING: ${txInsertErr.message}`,
      });
      void notifyTelegramAdminAlert(
        {
          severity: "critical",
          category: "P0 资金账本一致性告警 / BALANCE_CREDITED_LEDGER_PENDING",
          title: `自动退款余额已入账但流水写入失败（订单 ${maskOrderRef(order.order_no ? String(order.order_no) : null, String(order.id))}）`,
          summary:
            "profiles.balance 已通过 CAS 成功加款，但 balance_transactions 流水写入失败。退款单已锁定为 processing / balance_credited_ledger_pending，严禁重试双退！",
          details: [
            { label: "订单号", value: maskOrderRef(order.order_no ? String(order.order_no) : null, String(order.id)) },
            { label: "退款单号", value: refundNo },
            { label: "已入账金额", value: `${String(order.currency || "CNY")} ${effectiveAmount.toFixed(2)}` },
            { label: "错误码", value: String(txInsertErr.code ?? "UNKNOWN") },
            { label: "错误摘要", value: sanitizeAlertText(txInsertErr.message, 120) },
          ],
          actionHint: "严禁重新触发退款！请立即核对用户余额与 balance_transactions 流水，按退款单号人工补齐流水记录并核销退款单状态。",
        },
        service
      ).catch(() => undefined);
      return {
        ok: false,
        idempotent: false,
        refundNo,
        transactionNo: null,
        refundAmount: 0,
        fullRefund: false,
        error: "BALANCE_CREDITED_LEDGER_PENDING",
      };
    }

    const completedAtIso = new Date().toISOString();
    const { error: finalizeRefundErr } = await service
      .from("refund_requests")
      .update({
        status: "succeeded",
        provider_status: "system_balance_refunded",
        completed_at: completedAtIso,
        updated_at: completedAtIso,
      })
      .eq("id", insertedRefund.id)
      .eq("status", "processing");
    if (finalizeRefundErr) {
      console.error("[AutoRefund] failed to finalize refund_request status to succeeded", {
        orderId: order.id,
        refundId: insertedRefund.id,
        message: finalizeRefundErr.message,
      });
    }

    await service.from("refund_status_logs").insert({
      refund_id: insertedRefund.id,
      order_id: order.id,
      from_status: "processing",
      to_status: "succeeded",
      operator_id: null,
      operator_type: "system",
      note: reason,
    });

    let fullRefund = roundMoney(alreadyRefunded + effectiveAmount) + 1e-6 >= productCap;
    const prevNote = String(order.admin_note ?? "").trim();
    const nextAdminNote = prevNote ? `${prevNote}\n[自动退款] ${reason}` : `[自动退款] ${reason}`;

    // Optimistic CAS loop to accumulate orders.refunded_amount without losing concurrent refunds
    let orderUpdated = false;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { data: latestOrder, error: latestOrderErr } = await service
        .from("orders")
        .select("id,status,payment_status,total_amount,addon_amount,refunded_amount,admin_note")
        .eq("id", order.id)
        .maybeSingle();
      if (latestOrderErr || !latestOrder) break;

      const latestTotal = Number(latestOrder.total_amount ?? totalAmount);
      const latestAddon = Math.max(0, Number(latestOrder.addon_amount ?? addonAmount) || 0);
      const latestProductCap = roundMoney(Math.max(0, latestTotal - latestAddon));
      const currentRefunded = Number(latestOrder.refunded_amount ?? 0);
      const newRefunded = Number((currentRefunded + effectiveAmount).toFixed(6));
      fullRefund = newRefunded + 1e-6 >= latestProductCap;
      const latestPrevNote = String(latestOrder.admin_note ?? "").trim();
      const latestNextAdminNote = latestPrevNote
        ? `${latestPrevNote}\n[自动退款] ${reason}`
        : `[自动退款] ${reason}`;

      const { data: updatedOrderRows, error: orderCasErr } = await service
        .from("orders")
        .update({
          refunded_amount: newRefunded,
          refund_status: fullRefund ? "full" : "partial",
          status: fullRefund ? "refunded" : latestOrder.status,
          payment_status: fullRefund ? "refunded" : "partially_refunded",
          admin_note: latestNextAdminNote,
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id)
        .eq("refunded_amount", latestOrder.refunded_amount ?? 0)
        .select("id");

      if (!orderCasErr && Array.isArray(updatedOrderRows) && updatedOrderRows.length === 1) {
        orderUpdated = true;
        break;
      }
    }

    if (!orderUpdated) {
      console.error("[AutoRefund] orders.refunded_amount CAS update failed after balance credit", {
        orderId: order.id,
        refundNo,
        effectiveAmount,
        nextAdminNote,
      });
    }

    if (fullRefund) {
      await closeUndeliveredRecordsForRefundedOrder(service, {
        orderId: order.id,
        operatorId: null,
        fromStatus: String(order.status ?? ""),
        reason,
      });
      const { data: cancelledCommissions } = await service
        .from("referral_commissions")
        .update({ status: "cancelled", updated_at: nowIso })
        .eq("order_id", order.id)
        .in("status", ["pending", "available"])
        .select("referrer_id");

      const affectedReferrerIds = Array.from(
        new Set(
          (Array.isArray(cancelledCommissions) ? cancelledCommissions : [])
            .map((row) => String((row as { referrer_id?: unknown }).referrer_id ?? "").trim())
            .filter(Boolean)
        )
      );

      for (const referrerId of affectedReferrerIds) {
        try {
          const { data: availableRows, error: availErr } = await service
            .from("referral_commissions")
            .select("commission_amount")
            .eq("referrer_id", referrerId)
            .eq("status", "available");
          if (availErr) continue;
          const recomputedPromotionBalance = roundMoney(
            (Array.isArray(availableRows) ? availableRows : []).reduce(
              (sum, row) => sum + (Number((row as { commission_amount?: unknown }).commission_amount ?? 0) || 0),
              0
            )
          );
          await service
            .from("profiles")
            .update({
              promotion_balance: recomputedPromotionBalance,
              updated_at: new Date().toISOString(),
            })
            .eq("id", referrerId);
        } catch (promoErr) {
          console.error("[AutoRefund] failed to recompute referrer promotion_balance", {
            orderId: order.id,
            referrerId,
            error: promoErr instanceof Error ? promoErr.message : String(promoErr),
          });
        }
      }
    }

    if (!input.suppressTelegramNotify) {
      void notifyTelegramRefund(
        {
          refundNo,
          orderNo: String(order.order_no ?? order.id),
          actionLabel: fullRefund ? "缺货自动秒退（全额退余额）" : "部分缺货自动退差价（退余额）",
          amount: effectiveAmount,
          currency: String(order.currency || "CNY"),
          refundMethod: "balance",
          reason,
          operatorEmail: "system-auto-refund",
        },
        service
      ).catch(() => undefined);
    }

    return {
      ok: true,
      idempotent: false,
      refundNo,
      transactionNo: txNo,
      refundAmount: effectiveAmount,
      fullRefund,
    };
  } catch (err) {
    console.error("[AutoRefund] fallback error", {
      orderId: input.orderId,
      error: err instanceof Error ? err.message : String(err),
    });
    return {
      ok: false,
      idempotent: false,
      refundNo: null,
      transactionNo: null,
      refundAmount: 0,
      fullRefund: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
