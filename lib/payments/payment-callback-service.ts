import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type {
  PaymentChannelCode,
  PaymentCurrency,
  PaymentProvider,
  PaymentProviderCode,
  ProviderCallbackContext,
  ProviderParsedCallback,
  ProviderQueryPaymentResult,
} from "@/lib/payments/channel-types";
import { callbackSessionIdentityMatches, callbackSessionNoCandidate } from "@/lib/payments/callback-session-bootstrap.mjs";
import {
  callbackObservationRecord,
  createCallbackObservation,
  type CallbackObservation,
} from "@/lib/payments/callback-observability.mjs";
import { completePayment } from "@/lib/payments/complete-payment-service";
import { getSafeErrorMessage } from "@/lib/payments/payment-errors";
import { assertPaymentStatusTransition } from "@/lib/payments/payment-status-machine";
import {
  isPaymentChannelCode,
  normalizeProviderPaymentStatus,
  resolveProviderForExistingSession,
} from "@/lib/payments/providers";
import { extractBuyerFingerprint } from "@/lib/risk/precision-fraud-monitor.mjs";
import { persistBuyerFingerprintAndCheckAnomalyBestEffort } from "@/lib/risk/precision-fraud-alerts";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

const MAX_CALLBACK_STREAM_BYTES = 32 * 1024;

async function readBoundedCallbackBody(
  request: Request,
  maxBytes = MAX_CALLBACK_STREAM_BYTES
): Promise<{ ok: true; text: string } | { ok: false }> {
  const reader = request.body?.getReader?.();
  if (!reader) {
    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) return { ok: false };
    return { ok: true, text };
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        void reader.cancel().catch(() => {});
        return { ok: false };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return { ok: true, text: Buffer.concat(chunks).toString("utf8") };
}

export const UNIFIED_CALLBACK_IMPLEMENTED = true;

type CallbackStatus =
  | "received"
  | "verified"
  | "signature_failed"
  | "parsed"
  | "amount_mismatch"
  | "currency_mismatch"
  | "duplicate"
  | "business_not_found"
  | "processing_failed"
  | "success";

export async function handlePaymentCallback(request: Request, routeChannel?: string) {
  const url = new URL(request.url);
  const requestedChannel = String(
    routeChannel ?? url.searchParams.get("channel") ?? request.headers.get("x-payment-channel") ?? ""
  ).trim();
  const channelCode = requestedChannel === "wechat_pay" ? "wechat" : requestedChannel;
  const observation = createCallbackObservation({ headers: request.headers, channel: channelCode });
  const service = getSupabaseServiceRoleClient();
  if (!service) return observedResponse(response({ error: "服务端支付密钥未配置" }, 503), observation, {
    processResult: "processing_failed",
    httpStatus: 503,
  });

  let requestBody = "";
  if (request.method !== "GET") {
    const bodyRead = await readBoundedCallbackBody(request, MAX_CALLBACK_STREAM_BYTES);
    if (!bodyRead.ok) {
      return observedResponse(response({ error: "回调请求体过大" }, 413), observation, {
        processResult: "processing_failed",
        httpStatus: 413,
      });
    }
    requestBody = bodyRead.text;
  }
  // SNPAY sends browser-style GET notifications. Verify the exact query-string
  // form for GET; POST callbacks continue to use the untouched HTTP body.
  const providerRawInput = request.method === "GET" ? url.searchParams.toString() : requestBody;
  const payload = request.method === "GET" ? Object.fromEntries(url.searchParams.entries()) : safeJson(requestBody);
  let logId: string | null = null;
  let callbackProvider: PaymentProvider | null = null;
  let verifiedLogExtra: Record<string, unknown> = {};

  try {
    if (!isPaymentChannelCode(channelCode)) {
      console.warn("[PaymentCallback] rejected unsupported channel without DB log write", {
        channel: channelCode || "empty",
      });
      return observedResponse(response({ error: "支付渠道不支持" }, 400), observation, {
        processResult: "processing_failed",
        httpStatus: 400,
      });
    }

    logId = await createCallbackLog(service, {
      channel: channelCode,
      status: "received",
      payloadSummary: callbackPayloadSummary(observation, summarizePayload(payload)),
    });

    // Candidate extraction is deliberately untrusted. Form callbacks need the raw body
    // only to locate the persisted session/provider before provider-specific verification.
    const sessionNoCandidate = callbackSessionNoCandidate(payload ?? providerRawInput);
    if (!sessionNoCandidate) {
      await updateCallbackLog(service, logId, "business_not_found", "SESSION_ID_MISSING");
      return observedResponse(response({ error: "支付会话编号缺失" }, 400), observation, { processResult: "business_not_found", httpStatus: 400 });
    }
    observation.sessionNo = sessionNoCandidate;
    const session = await findCallbackSession(service, sessionNoCandidate);
    if (!session) {
      await updateCallbackLog(service, logId, "business_not_found", "SESSION_NOT_FOUND");
      return observedResponse(response({ error: "支付会话不存在" }, 404), observation, { processResult: "business_not_found", httpStatus: 404 });
    }
    if (session.channel_code !== channelCode) {
      await updateCallbackLog(service, logId, "processing_failed", "SESSION_CHANNEL_MISMATCH");
      return observedResponse(response({ error: "支付渠道不匹配" }, 400), observation, { processResult: "processing_failed", httpStatus: 400 });
    }
    const context: ProviderCallbackContext = {
      channelCode,
      provider: session.provider as PaymentProviderCode,
      rawBody: providerRawInput,
      headers: request.headers,
      requestUrl: request.url,
    };
    observation.provider = String(session.provider);
    callbackProvider = resolveProviderForExistingSession(session);
    const verified = await callbackProvider.verifyCallback(providerRawInput, context);
    if (!verified) {
      await updateCallbackLog(service, logId, "signature_failed", "回调验签失败或 Provider 未配置", {
        signature_result: "failed",
      });
      return observedResponse(providerResponse(callbackProvider, { ok: false, message: "回调验签失败" }, { error: "回调验签失败" }, 400), observation, {
        signatureResult: "failed",
        processResult: "signature_failed",
        httpStatus: 400,
      });
    }
    observation.signatureResult = "success";
    verifiedLogExtra = { signature_result: "success" };

    const parsedRaw = (await callbackProvider.parseCallback(payload ?? providerRawInput, context)) as ProviderParsedCallback;
    const parsed = { ...parsedRaw, status: normalizeProviderPaymentStatus(parsedRaw.status) };
    const buyerFingerprint = extractBuyerFingerprint(payload ?? providerRawInput);
    observation.sessionNo = parsed.sessionNo ?? null;
    verifiedLogExtra = {
      signature_result: "success",
      payment_no: parsed.businessNo,
      provider_trade_no: parsed.providerTransactionId || null,
      payload_summary: callbackPayloadSummary(observation, {
        ...summarizeParsed(parsed),
        ...(buyerFingerprint ? { buyerMask: buyerFingerprint.buyerMask } : {}),
      }),
    };

    if (!callbackSessionIdentityMatches({ session, parsed, channelCode })) {
      await updateCallbackLog(service, logId, "processing_failed", "SESSION_IDENTITY_MISMATCH", verifiedLogExtra);
      return observedResponse(providerResponse(callbackProvider, { ok: false, message: "支付会话身份不匹配" }, { error: "支付会话身份不匹配" }, 400), observation, { processResult: "processing_failed", httpStatus: 400 });
    }

    const persistedProviderOrderNo = typeof session.provider_order_no === "string" ? session.provider_order_no.trim() : "";
    const callbackTransactionId = typeof parsed.providerTransactionId === "string" ? parsed.providerTransactionId.trim() : "";
    if (persistedProviderOrderNo && callbackTransactionId && persistedProviderOrderNo !== callbackTransactionId) {
      const conflictMessage = "回调渠道交易号与建单时绑定的渠道单号不一致，已拒绝入账";
      await updateCallbackLog(service, logId, "processing_failed", conflictMessage, verifiedLogExtra);
      await recordCallbackReconciliationIssue(service, {
        session,
        parsed,
        result: "manual_review",
        differenceType: "transaction_id_conflict",
        errorCode: "CALLBACK_PROVIDER_ORDER_MISMATCH",
        errorMessage: conflictMessage,
      });
      notifyCallbackSecurityAlertBestEffort({
        type: "CALLBACK_PROVIDER_ORDER_CONFLICT",
        dedupeKey: `${session.provider}:${session.session_no}`,
        title: "检测到支付回调渠道单号冲突",
        summary: "收到的支付回调交易号与建单时上游返回的渠道单号不一致，疑似篡改或串单，系统已自动拒绝完成订单。",
        businessId: String(session.business_id ?? session.id),
        details: {
          支付通道: String(session.provider),
          支付方式: channelCode,
          支付会话号: String(session.session_no),
          建单绑定单号: persistedProviderOrderNo,
          回调传入单号: callbackTransactionId,
        },
      });
      return observedResponse(providerResponse(callbackProvider, { ok: false, message: conflictMessage }, { error: conflictMessage }, 400), observation, { processResult: "processing_failed", httpStatus: 400 });
    }

    const expiredRechargePayment = parsed.status === "paid"
      && String(session.business_type) === "recharge"
      && await expiredRechargePaymentRequiresManualReview(service, session, parsed.paidAt);
    const latePaymentMessage = "充值订单已过期且缺少有效期内的可信渠道付款时间，禁止自动入账，等待人工客服核对";
    if (expiredRechargePayment) {
      await preserveLateRechargePaymentEvidence(service, session, parsed, latePaymentMessage);
    }

    if (!amountEqual(session.payable_amount, parsed.amount, session.currency)) {
      await updateCallbackLog(service, logId, "amount_mismatch", "渠道金额与支付会话金额不一致", verifiedLogExtra);
      await recordCallbackReconciliationIssue(service, {
        session,
        parsed,
        result: "manual_review",
        differenceType: "amount_mismatch",
        errorCode: "CALLBACK_AMOUNT_MISMATCH",
        errorMessage: "支付回调金额与支付会话金额不一致",
      });
      return observedResponse(providerResponse(callbackProvider, { ok: false, message: "支付金额不一致" }, { error: "支付金额不一致" }, 400), observation, { processResult: "amount_mismatch", httpStatus: 400 });
    }
    if (String(session.currency).toUpperCase() !== String(parsed.currency).toUpperCase()) {
      await updateCallbackLog(service, logId, "currency_mismatch", "渠道币种与支付会话币种不一致", verifiedLogExtra);
      await recordCallbackReconciliationIssue(service, {
        session,
        parsed,
        result: "manual_review",
        differenceType: "currency_mismatch",
        errorCode: "CALLBACK_CURRENCY_MISMATCH",
        errorMessage: "支付回调币种与支付会话币种不一致",
      });
      return observedResponse(providerResponse(callbackProvider, { ok: false, message: "支付币种不一致" }, { error: "支付币种不一致" }, 400), observation, { processResult: "currency_mismatch", httpStatus: 400 });
    }

    if (parsed.status !== "paid") {
      const transition = assertPaymentStatusTransition(session.status, parsed.status);
      if (!transition.ok) {
        await updateCallbackLog(service, logId, "processing_failed", transition.message, verifiedLogExtra);
        await recordCallbackReconciliationIssue(service, {
          session,
          parsed,
          result: "manual_review",
          differenceType: "status_mismatch",
          errorCode: "CALLBACK_STATUS_TRANSITION_DENIED",
          errorMessage: transition.message,
        });
        return observedResponse(providerResponse(callbackProvider, { ok: false, message: transition.message }, { error: transition.message }, 409), observation, { processResult: "processing_failed", httpStatus: 409 });
      }
      await service
        .from("payment_sessions")
        .update({
          status: transition.storageStatus,
          provider_transaction_id: parsed.providerTransactionId || null,
          last_synced_at: new Date().toISOString(),
        })
        .eq("id", session.id)
        .neq("status", "paid");
      await updateCallbackLog(service, logId, "success", null, verifiedLogExtra);
      return observedResponse(providerResponse(callbackProvider, { ok: true }, { ok: true }), observation, { processResult: "success", httpStatus: 200 });
    }

    if (session.status === "paid") {
      await updateCallbackLog(service, logId, "duplicate", null, { ...verifiedLogExtra, is_duplicate: true });
      return observedResponse(providerResponse(callbackProvider, { ok: true, duplicate: true }, { ok: true, duplicate: true }), observation, { processResult: "duplicate", httpStatus: 200 });
    }

    if (expiredRechargePayment) {
      await recordCallbackReconciliationIssue(service, {
        session: { ...session, status: "expired" },
        parsed,
        result: "manual_review",
        differenceType: "provider_paid_local_unpaid",
        errorCode: "CALLBACK_RECHARGE_PAID_AFTER_EXPIRY",
        errorMessage: latePaymentMessage,
      });
      await updateCallbackLog(service, logId, "processing_failed", latePaymentMessage, verifiedLogExtra);
      return observedResponse(providerResponse(callbackProvider, { ok: true, message: latePaymentMessage }, { ok: true, manualReview: true }), observation, { processResult: "processing_failed", httpStatus: 200 });
    }

    const expiredOrderPayment = parsed.status === "paid"
      && String(session.business_type) === "order"
      && await expiredOrderPaymentRequiresManualReview(service, session, parsed.paidAt);
    if (expiredOrderPayment) {
      const lateOrderMessage = "订单支付会话已过期或订单已截止，禁止自动完成发货，已保存脱敏证据转人工复核";
      await preserveLateOrderPaymentEvidence(service, session, parsed, lateOrderMessage);
      await recordCallbackReconciliationIssue(service, {
        session,
        parsed,
        result: "manual_review",
        differenceType: "provider_paid_local_unpaid",
        errorCode: "CALLBACK_ORDER_PAID_AFTER_EXPIRY",
        errorMessage: lateOrderMessage,
      });
      await updateCallbackLog(service, logId, "processing_failed", lateOrderMessage, verifiedLogExtra);
      return observedResponse(
        providerResponse(callbackProvider, { ok: true, message: lateOrderMessage }, { ok: true, manualReview: true }),
        observation,
        { processResult: "processing_failed", httpStatus: 200 }
      );
    }

    const allowExpiredRechargeRecovery = parsed.status === "paid"
      && String(session.business_type) === "recharge"
      && String(session.status) === "expired"
      && !expiredRechargePayment;
    const transition = assertPaymentStatusTransition(session.status, "paid", {
      allowReconciliationRecovery: allowExpiredRechargeRecovery,
    });
    if (!transition.ok) {
      await updateCallbackLog(service, logId, "processing_failed", transition.message, verifiedLogExtra);
      await recordCallbackReconciliationIssue(service, {
        session,
        parsed,
        result: "manual_review",
        differenceType: "provider_paid_local_unpaid",
        errorCode: "CALLBACK_PAID_TRANSITION_DENIED",
        errorMessage: transition.message,
      });
      return observedResponse(providerResponse(callbackProvider, { ok: false, message: transition.message }, { error: transition.message }, 409), observation, { processResult: "processing_failed", httpStatus: 409 });
    }

    const requeryCheck = await verifyCallbackViaProviderRequery(
      callbackProvider,
      session,
      parsed,
      channelCode
    );
    if (!requeryCheck.ok) {
      await updateCallbackLog(service, logId, "processing_failed", requeryCheck.message, verifiedLogExtra);
      await recordCallbackReconciliationIssue(service, {
        session,
        parsed,
        result: requeryCheck.reconciliationResult,
        differenceType: requeryCheck.differenceType,
        errorCode: requeryCheck.errorCode,
        errorMessage: requeryCheck.message,
      });
      if (requeryCheck.alertAdmin) {
        notifyCallbackSecurityAlertBestEffort({
          type: "CALLBACK_REQUERY_MISMATCH",
          dedupeKey: `${session.provider}:${requeryCheck.errorCode}`,
          title: "异步支付回调反查不一致（已拦截未放款）",
          summary: `${requeryCheck.message}。系统已阻断该笔订单的自动入账与自动发货，请核查上游支付通道密钥安全及真实收款账单。`,
          businessId: String(session.business_id ?? session.id),
          details: {
            错误码: requeryCheck.errorCode,
            支付通道: String(session.provider),
            支付方式: channelCode,
            支付会话号: String(session.session_no),
            回调金额: `${parsed.amount} ${parsed.currency}`,
            回调单号: parsed.providerTransactionId || "缺失",
            反查结果: requeryCheck.querySummary,
          },
        });
      }
      return observedResponse(
        providerResponse(callbackProvider, { ok: false, message: requeryCheck.message }, { error: requeryCheck.message }, requeryCheck.httpStatus),
        observation,
        { processResult: "processing_failed", httpStatus: requeryCheck.httpStatus }
      );
    }

    const completion = await completePayment(
      {
        paymentSessionId: session.id,
        providerTransactionId: parsed.providerTransactionId,
        amount: parsed.amount,
        currency: parsed.currency,
        paidAt: parsed.paidAt,
        source: "callback",
      },
      service
    );
    await updateCallbackLog(service, logId, completion.idempotent ? "duplicate" : "success", completion.deliveryError ?? null, {
      ...verifiedLogExtra,
      is_duplicate: completion.idempotent,
      business_type: completion.businessType,
      business_id: completion.businessId,
    });
    if (!completion.idempotent && (channelCode === "wechat" || channelCode === "alipay")) {
      void persistBuyerFingerprintAndCheckAnomalyBestEffort(service, {
        session,
        rawPayload: payload ?? providerRawInput,
        amountCny: parsed.amount,
        channelCode,
      }).catch(() => undefined);
    }
    return observedResponse(providerResponse(callbackProvider, { ok: true, duplicate: completion.idempotent }, { ok: true, duplicate: completion.idempotent }), observation, {
      processResult: completion.idempotent ? "duplicate" : "success",
      httpStatus: 200,
    });
  } catch (error) {
    const message = getSafeErrorMessage(error, "支付回调处理失败");
    if (logId) await updateCallbackLog(service, logId, "processing_failed", message, verifiedLogExtra);
    return observedResponse(providerResponse(callbackProvider, { ok: false, message }, { error: message }, 400), observation, { processResult: "processing_failed", httpStatus: 400 });
  }
}

function callbackPayloadSummary(observation: CallbackObservation, summary: Record<string, unknown>) {
  return {
    requestId: observation.requestId,
    receivedAt: observation.receivedAt,
    provider: observation.provider,
    channel: observation.channel,
    sessionNo: observation.sessionNo,
    ...summary,
  };
}

function observedResponse(
  callbackResponse: Response,
  observation: CallbackObservation,
  update: Partial<CallbackObservation>,
) {
  const record = callbackObservationRecord(observation, update);
  callbackResponse.headers.set("x-request-id", record.requestId);
  console.info("[Payment callback]", record);
  return callbackResponse;
}

async function findCallbackSession(
  service: SupabaseClient,
  sessionNo: string,
) {
  const { data, error } = await service
    .from("payment_sessions")
    .select("id,session_no,business_type,business_id,business_no,status,payable_amount,currency,channel_code,provider,provider_order_no,provider_transaction_id,expires_at,created_at")
    .eq("session_no", sessionNo)
    .maybeSingle();
  if (error) throw error;
  return data;
}

type CallbackRequeryCheckResult =
  | { ok: true }
  | {
      ok: false;
      httpStatus: number;
      errorCode: string;
      message: string;
      reconciliationResult: "mismatched" | "manual_review" | "query_failed";
      differenceType:
        | "provider_paid_local_unpaid"
        | "local_paid_provider_unpaid"
        | "amount_mismatch"
        | "currency_mismatch"
        | "transaction_id_conflict"
        | "status_mismatch"
        | "provider_not_found";
      alertAdmin: boolean;
      querySummary: string;
    };

function channelMatchesRequery(expectedChannel: PaymentChannelCode, providerChannel: string) {
  const normalized = providerChannel.trim().toLowerCase();
  if (expectedChannel === "alipay_invoice") {
    return normalized === "alipay" || normalized === "alipay_invoice";
  }
  return normalized === expectedChannel;
}

async function verifyCallbackViaProviderRequery(
  callbackProvider: PaymentProvider,
  session: Record<string, unknown>,
  parsed: ProviderParsedCallback,
  channelCode: PaymentChannelCode
): Promise<CallbackRequeryCheckResult> {
  const providerCode = String(session.provider ?? "");
  if (!["liuhaoyi", "snpay"].includes(providerCode)) {
    return { ok: true };
  }
  if (process.env.PAYMENT_CALLBACK_REQUIRE_REQUERY === "false") {
    return { ok: true };
  }
  if (typeof callbackProvider.queryPayment !== "function") {
    return { ok: true };
  }

  const sessionNo = String(session.session_no ?? "").trim();
  const persistedProviderOrderNo = typeof session.provider_order_no === "string" ? session.provider_order_no.trim() : "";
  const callbackTradeNo = String(parsed.providerTransactionId ?? "").trim();
  const queryLookupNo =
    providerCode === "snpay"
      ? persistedProviderOrderNo || callbackTradeNo || sessionNo
      : sessionNo;

  let rawQuery: { status: string } | ProviderQueryPaymentResult;
  try {
    rawQuery = await callbackProvider.queryPayment(queryLookupNo, {
      expectedSessionNo: sessionNo,
      expectedChannel: channelCode,
      expectedAmount: Number(session.payable_amount),
      expectedCurrency: String(session.currency).toUpperCase() as PaymentCurrency,
      expectedProviderOrderNo: persistedProviderOrderNo || callbackTradeNo || undefined,
      timeoutMs: 8_000,
    });
  } catch (error) {
    const safeMsg = getSafeErrorMessage(error, "支付回调服务端反查通道失败");
    return {
      ok: false,
      httpStatus: 503,
      errorCode: "CALLBACK_REQUERY_FAILED",
      message: `支付回调服务端反查失败，暂不放款：${safeMsg}`,
      reconciliationResult: "query_failed",
      differenceType: "status_mismatch",
      alertAdmin: false,
      querySummary: safeMsg,
    };
  }

  const query = rawQuery as ProviderQueryPaymentResult;
  const queryStatus = normalizeProviderPaymentStatus(String(query.status ?? "pending"));
  const isPaid = query.paid === true || queryStatus === "paid";

  if (query.found === false) {
    return {
      ok: false,
      httpStatus: 400,
      errorCode: "CALLBACK_REQUERY_NOT_FOUND",
      message: "服务端主动反查支付通道未找到该笔订单，疑似伪造回调，已拒绝入账",
      reconciliationResult: "mismatched",
      differenceType: "provider_not_found",
      alertAdmin: true,
      querySummary: "found=false",
    };
  }

  if (!isPaid) {
    return {
      ok: false,
      httpStatus: 400,
      errorCode: "CALLBACK_REQUERY_UNPAID",
      message: "服务端主动反查支付通道显示尚未付款，与回调状态矛盾，已拒绝入账",
      reconciliationResult: "mismatched",
      differenceType: "status_mismatch",
      alertAdmin: true,
      querySummary: `found=${String(query.found ?? true)},paid=false,status=${queryStatus}`,
    };
  }

  if (query.amount !== undefined && !amountEqual(session.payable_amount, query.amount, session.currency)) {
    return {
      ok: false,
      httpStatus: 400,
      errorCode: "CALLBACK_REQUERY_AMOUNT_MISMATCH",
      message: "服务端主动反查支付金额与订单应付金额不一致，已拒绝入账",
      reconciliationResult: "mismatched",
      differenceType: "amount_mismatch",
      alertAdmin: true,
      querySummary: `query_amount=${String(query.amount)},expected=${String(session.payable_amount)}`,
    };
  }

  if (query.currency && String(query.currency).toUpperCase() !== String(session.currency).toUpperCase()) {
    return {
      ok: false,
      httpStatus: 400,
      errorCode: "CALLBACK_REQUERY_CURRENCY_MISMATCH",
      message: "服务端主动反查支付币种与订单币种不一致，已拒绝入账",
      reconciliationResult: "mismatched",
      differenceType: "currency_mismatch",
      alertAdmin: true,
      querySummary: `query_currency=${String(query.currency)},expected=${String(session.currency)}`,
    };
  }

  const queryTradeNo = typeof query.providerTransactionId === "string" ? query.providerTransactionId.trim() : "";
  if (queryTradeNo && callbackTradeNo && queryTradeNo !== callbackTradeNo) {
    return {
      ok: false,
      httpStatus: 400,
      errorCode: "CALLBACK_REQUERY_TRADE_NO_MISMATCH",
      message: "服务端主动反查渠道交易号与回调不一致，已拒绝入账",
      reconciliationResult: "mismatched",
      differenceType: "transaction_id_conflict",
      alertAdmin: true,
      querySummary: `query_trade_no=${queryTradeNo},callback_trade_no=${callbackTradeNo}`,
    };
  }

  if (query.providerChannel && !channelMatchesRequery(channelCode, String(query.providerChannel))) {
    return {
      ok: false,
      httpStatus: 400,
      errorCode: "CALLBACK_REQUERY_CHANNEL_MISMATCH",
      message: "服务端主动反查支付方式与订单支付渠道不一致，已拒绝入账",
      reconciliationResult: "mismatched",
      differenceType: "status_mismatch",
      alertAdmin: true,
      querySummary: `query_channel=${String(query.providerChannel)},expected=${channelCode}`,
    };
  }

  return { ok: true };
}

function notifyCallbackSecurityAlertBestEffort(input: {
  type: "CALLBACK_REQUERY_MISMATCH" | "CALLBACK_PROVIDER_ORDER_CONFLICT";
  dedupeKey: string;
  title: string;
  summary: string;
  businessId: string;
  details: Record<string, string | number | boolean | null | undefined>;
}) {
  void import("@/lib/security/payment-security-alert")
    .then((mod) => mod.notifyPaymentSecurityAlert(input))
    .catch(() => undefined);
}

async function expiredRechargePaymentRequiresManualReview(
  service: SupabaseClient,
  session: Record<string, unknown>,
  providerPaidAt: string | undefined,
) {
  const { data, error } = await service
    .from("account_recharges")
    .select("status,expires_at,created_at")
    .eq("id", String(session.business_id ?? ""))
    .maybeSingle();
  if (error) throw error;
  const expired = String(session.status) === "expired" || isPastDue(session.expires_at)
    || data?.status === "expired" || isPastDue(data?.expires_at);
  if (!expired) return false;

  const paidAtMs = trustedProviderPaidAtMs(providerPaidAt);
  const sessionCreatedMs = Date.parse(String(session.created_at ?? ""));
  const rechargeCreatedMs = Date.parse(String(data?.created_at ?? ""));
  const sessionExpiryMs = Date.parse(String(session.expires_at ?? ""));
  const rechargeExpiryMs = Date.parse(String(data?.expires_at ?? ""));
  return !Number.isFinite(paidAtMs)
    || !Number.isFinite(sessionCreatedMs)
    || !Number.isFinite(rechargeCreatedMs)
    || !Number.isFinite(sessionExpiryMs)
    || !Number.isFinite(rechargeExpiryMs)
    || paidAtMs < sessionCreatedMs
    || paidAtMs < rechargeCreatedMs
    || paidAtMs > sessionExpiryMs
    || paidAtMs > rechargeExpiryMs;
}

async function expiredOrderPaymentRequiresManualReview(
  service: SupabaseClient,
  session: Record<string, unknown>,
  providerPaidAt: string | undefined,
) {
  const { data, error } = await service
    .from("orders")
    .select("status,payment_status,payment_expires_at,created_at,reservation_released_at")
    .eq("id", String(session.business_id ?? ""))
    .maybeSingle();
  if (error) throw error;

  const sessionExpired = String(session.status) === "expired" || isPastDue(session.expires_at);
  const orderExpired =
    !data ||
    ["cancelled", "expired", "refunded", "failed"].includes(String(data.status ?? "").toLowerCase()) ||
    data.reservation_released_at != null ||
    isPastDue(data.payment_expires_at);

  if (sessionExpired || orderExpired) {
    return true;
  }

  // Even if clock has not crossed yet, reject provider paidAt strictly after persisted expiry
  const paidAtMs = trustedProviderPaidAtMs(providerPaidAt);
  const sessionExpiryMs = Date.parse(String(session.expires_at ?? ""));
  const orderExpiryMs = Date.parse(String(data.payment_expires_at ?? ""));
  if (Number.isFinite(paidAtMs)) {
    if (Number.isFinite(sessionExpiryMs) && paidAtMs > sessionExpiryMs) return true;
    if (Number.isFinite(orderExpiryMs) && paidAtMs > orderExpiryMs) return true;
  }
  return false;
}

async function preserveLateOrderPaymentEvidence(
  service: SupabaseClient,
  session: Record<string, unknown>,
  parsed: ProviderParsedCallback,
  message: string,
) {
  const providerTransactionId = parsed.providerTransactionId || null;
  const checkedAt = new Date().toISOString();
  const { error: sessionError } = await service
    .from("payment_sessions")
    .update({
      reconcile_status: "provider_paid_local_unpaid",
      provider_transaction_id: providerTransactionId,
      last_synced_at: checkedAt,
      last_error: message,
    })
    .eq("id", String(session.id ?? ""))
    .neq("status", "paid");
  if (sessionError) {
    throw new Error(getSafeErrorMessage(sessionError, "late order payment session evidence could not be saved"));
  }
}

async function preserveLateRechargePaymentEvidence(
  service: SupabaseClient,
  session: Record<string, unknown>,
  parsed: ProviderParsedCallback,
  message: string,
) {
  const providerTransactionId = parsed.providerTransactionId || null;
  const checkedAt = new Date().toISOString();
  const { error: sessionError } = await service
    .from("payment_sessions")
    .update({
      status: "expired",
      provider_transaction_id: providerTransactionId,
      last_synced_at: checkedAt,
      reconcile_status: "provider_paid_local_unpaid",
      last_error: message,
    })
    .eq("id", String(session.id ?? ""))
    .in("status", ["pending", "processing", "failed", "expired", "closed"]);
  if (sessionError) {
    throw new Error(getSafeErrorMessage(sessionError, "late payment session evidence could not be saved"));
  }

  const { error: rechargeError } = await service
    .from("account_recharges")
    .update({
      status: "expired",
      provider_trade_no: providerTransactionId,
      callback_status: "manual_review",
      exception_type: "provider_paid_local_unpaid",
      error_summary: message,
    })
    .eq("id", String(session.business_id ?? ""))
    .in("status", ["pending", "waiting_payment", "processing", "failed", "expired", "closed"]);
  if (rechargeError) {
    throw new Error(getSafeErrorMessage(rechargeError, "late recharge evidence could not be saved"));
  }
}

function isPastDue(value: unknown) {
  const expiresAt = Date.parse(String(value ?? ""));
  return Number.isFinite(expiresAt) && expiresAt <= Date.now();
}

function trustedProviderPaidAtMs(value: unknown) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(text)) {
    return Number.NaN;
  }
  return Date.parse(text);
}

async function createCallbackLog(
  service: SupabaseClient,
  input: { channel: string | null; status: CallbackStatus; payloadSummary: Record<string, unknown> }
) {
  const { data, error } = await service
    .from("payment_callback_logs")
    .insert({
      channel: input.channel,
      signature_result: "pending",
      process_result: input.status,
      http_status: 202,
      payload_summary: input.payloadSummary,
    })
    .select("id")
    .single();
  if (error) {
    console.error("[Payment callback] log insert failed", getSafeErrorMessage(error, "callback log error"));
    return null;
  }
  return String(data.id);
}

async function updateCallbackLog(
  service: SupabaseClient,
  logId: string | null,
  status: CallbackStatus,
  errorSummary: string | null,
  extra: Record<string, unknown> = {}
) {
  if (!logId) return;
  const { error } = await service
    .from("payment_callback_logs")
    .update({
      process_result: status,
      http_status: ["success", "duplicate"].includes(status) ? 200 : ["received", "verified", "parsed"].includes(status) ? 202 : 400,
      error_summary: errorSummary,
      ...extra,
    })
    .eq("id", logId);
  if (error) console.error("[Payment callback] log update failed", getSafeErrorMessage(error, "callback log error"));
}

async function recordCallbackReconciliationIssue(
  service: SupabaseClient,
  input: {
    session: Record<string, unknown>;
    parsed: ProviderParsedCallback;
    result: "mismatched" | "manual_review" | "query_failed";
    differenceType:
      | "provider_paid_local_unpaid"
      | "local_paid_provider_unpaid"
      | "amount_mismatch"
      | "currency_mismatch"
      | "transaction_id_conflict"
      | "status_mismatch"
      | "provider_not_found";
    errorCode: string;
    errorMessage: string;
  }
) {
  const sessionId = String(input.session.id ?? "");
  if (!sessionId) return;

  const checkedAt = new Date().toISOString();
  const providerTransactionId = input.parsed.providerTransactionId || null;
  const dedupeKey = [
    "callback",
    sessionId,
    input.differenceType,
    providerTransactionId ?? "no-provider-transaction",
    input.parsed.amount,
    input.parsed.currency,
  ].join(":");

  const { error } = await service.from("payment_reconciliations").upsert(
    {
      reconciliation_no: `RCB${Date.now()}${Math.floor(Math.random() * 1000)}`,
      payment_session_id: sessionId,
      business_type: input.session.business_type,
      business_id: String(input.session.business_id ?? input.session.business_no ?? ""),
      channel_code: input.session.channel_code,
      provider: input.session.provider,
      local_status: input.session.status,
      provider_status: input.parsed.status,
      local_amount: input.session.payable_amount,
      provider_amount: input.parsed.amount,
      currency: input.session.currency,
      result: input.result,
      difference_type: input.differenceType,
      risk_level: "high",
      local_trade_no: input.session.provider_transaction_id ?? null,
      provider_trade_no: providerTransactionId,
      error_code: input.errorCode,
      error_message: input.errorMessage,
      provider_summary: summarizeParsed(input.parsed),
      checked_at: checkedAt,
      dedupe_key: dedupeKey,
      updated_at: checkedAt,
    },
    { onConflict: "dedupe_key" }
  );

  if (error) {
    console.error("[Payment callback] reconciliation issue record failed", getSafeErrorMessage(error, "reconciliation log error"));
  }
}

function response(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function providerResponse(
  provider: PaymentProvider | null,
  result: { ok: boolean; duplicate?: boolean; message?: string },
  fallbackBody: Record<string, unknown>,
  fallbackStatus = 200
) {
  const formatted = provider?.formatCallbackResponse?.(result);
  if (formatted instanceof Response) return formatted;
  if (typeof formatted === "string") {
    return new Response(formatted, {
      status: fallbackStatus,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
  return response(fallbackBody, fallbackStatus);
}

function amountEqual(local: unknown, provider: unknown, currency: unknown) {
  const scale = String(currency).toUpperCase() === "USDT" ? 6 : 2;
  const left = decimalToMinorUnits(local, scale);
  const right = decimalToMinorUnits(provider, scale);
  return left !== null && right !== null && left === right;
}

function decimalToMinorUnits(value: unknown, scale: number) {
  const normalized = typeof value === "number"
    ? (Number.isFinite(value) ? value.toFixed(scale) : "")
    : String(value ?? "").trim();
  const match = new RegExp(`^(0|[1-9]\\d*)(?:\\.(\\d{1,${scale}}))?$`).exec(normalized);
  if (!match) return null;
  let multiplier = BigInt(1);
  for (let index = 0; index < scale; index += 1) multiplier *= BigInt(10);
  return BigInt(match[1]) * multiplier + BigInt((match[2] ?? "").padEnd(scale, "0"));
}

function safeJson(rawBody: string) {
  try {
    return rawBody ? JSON.parse(rawBody) : null;
  } catch {
    return null;
  }
}

function summarizePayload(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== "object") return { type: typeof payload };
  return Object.fromEntries(
    Object.entries(payload as Record<string, unknown>)
      .filter(([key]) => !/key|secret|sign|token|password|private|credential/i.test(key))
      .slice(0, 20)
      .map(([key, value]) => [key, summarizeValue(value)])
  );
}

function summarizeParsed(parsed: ProviderParsedCallback): Record<string, unknown> {
  return {
    businessNo: parsed.businessNo,
    sessionNo: parsed.sessionNo ?? null,
    providerOrderNo: parsed.providerOrderNo ?? null,
    providerTransactionIdPresent: Boolean(parsed.providerTransactionId),
    status: parsed.status,
    amount: parsed.amount,
    currency: parsed.currency,
  };
}

function summarizeValue(value: unknown) {
  if (typeof value === "string") return value.length > 120 ? `${value.slice(0, 120)}...` : value;
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  return "[已脱敏]";
}
