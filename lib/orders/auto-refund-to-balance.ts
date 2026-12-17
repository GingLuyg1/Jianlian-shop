import "server-only";

import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { closeUndeliveredRecordsForRefundedOrder } from "@/lib/orders/refund-closure";
import { notifyTelegramRefund } from "@/lib/notifications/telegram";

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
    msg.includes("could not find the function") ||
    msg.includes("system_auto_refund_order_to_balance")
  );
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

      if (!idempotent) {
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
          .select("refund_no,status")
          .eq("user_id", order.user_id)
          .eq("client_request_id", requestId)
          .maybeSingle();

        const existingReqStatus = String((existingRefundReq as { status?: unknown } | null)?.status ?? "");
        return {
          ok: false,
          idempotent: false,
          refundNo: existingRefundReq ? String((existingRefundReq as { refund_no?: unknown }).refund_no ?? "") || null : null,
          transactionNo: null,
          refundAmount: 0,
          fullRefund: false,
          error: existingReqStatus === "failed" ? "REFUND_PREVIOUSLY_FAILED" : "REFUND_UNCREDITED_CONFLICT",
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
      console.error("[AutoRefund] balance_transactions insert failed", {
        orderId: order.id,
        refundId: insertedRefund.id,
        code: txInsertErr.code,
        message: txInsertErr.message,
      });
      await service
        .from("refund_requests")
        .update({
          status: "failed",
          provider_status: "balance_ledger_insert_failed",
          completed_at: null,
          failed_at: ledgerFailedIso,
          updated_at: ledgerFailedIso,
        })
        .eq("id", insertedRefund.id)
        .eq("status", "processing");
      await service.from("refund_status_logs").insert({
        refund_id: insertedRefund.id,
        order_id: order.id,
        from_status: "processing",
        to_status: "failed",
        operator_id: null,
        operator_type: "system",
        note: `BALANCE_LEDGER_INSERT_FAILED: ${txInsertErr.message}`,
      });
      return {
        ok: false,
        idempotent: false,
        refundNo,
        transactionNo: null,
        refundAmount: 0,
        fullRefund: false,
        error: "BALANCE_LEDGER_INSERT_FAILED",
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

    const newRefunded = Number((alreadyRefunded + effectiveAmount).toFixed(6));
    const fullRefund = newRefunded + 1e-6 >= productCap;
    const prevNote = String(order.admin_note ?? "").trim();
    const nextAdminNote = prevNote ? `${prevNote}\n[自动退款] ${reason}` : `[自动退款] ${reason}`;

    await service
      .from("orders")
      .update({
        refunded_amount: newRefunded,
        refund_status: fullRefund ? "full" : "partial",
        status: fullRefund ? "refunded" : order.status,
        payment_status: fullRefund ? "refunded" : order.payment_status,
        admin_note: nextAdminNote,
        updated_at: nowIso,
      })
      .eq("id", order.id);

    if (fullRefund) {
      await closeUndeliveredRecordsForRefundedOrder(service, {
        orderId: order.id,
        operatorId: null,
        fromStatus: String(order.status ?? ""),
        reason,
      });
      await service
        .from("referral_commissions")
        .update({ status: "cancelled", updated_at: nowIso })
        .eq("order_id", order.id)
        .in("status", ["pending", "available"]);
    }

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
