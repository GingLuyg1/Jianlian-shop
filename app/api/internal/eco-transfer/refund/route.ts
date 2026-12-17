import { NextResponse } from "next/server";

import { getEcoTransferConfig } from "@/lib/eco-transfer/config";
import { assertEcoInternalCallbackSource } from "@/lib/eco-transfer/internal-source";
import {
  ECO_ALLOWED_HUB_CALLERS,
  ECO_ALLOWED_REFUND_REASONS,
  ECO_ERROR_CODES,
  ECO_INTERNAL_REFUND_PATH,
  isValidTransferId,
  isValidUnixSeconds,
  verifyIncomingEcoHttpRequest,
  type EcoRefundReason,
} from "@/lib/eco-transfer/protocol.mjs";
import {
  consumePersistentInternalNonce,
  refundEcoTransferOutFromHub,
} from "@/lib/eco-transfer/service";
import { checkRateLimit, hashRateLimitValue, readBoundedRawBytes } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const sourceCheck = assertEcoInternalCallbackSource(request);
  if (!sourceCheck.ok) return sourceCheck.response;

  // Pre-verification flood guard keyed strictly by verified source IP (never unverified x-eco-caller headers).
  const ipRateLimit = checkRateLimit(
    "eco_internal_callback",
    `eco_internal_refund:ip:${hashRateLimitValue(sourceCheck.sourceIp)}`,
  );
  if (!ipRateLimit.allowed) return ipRateLimit.response!;

  const config = getEcoTransferConfig();
  if (!config.hubPublicKeyPem) {
    return NextResponse.json(
      { ok: false, code: ECO_ERROR_CODES.SIGNATURE_INVALID, error: "HUB_PUBLIC_KEY_NOT_CONFIGURED" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  // Spec v1.2 Section 3.2: MUST hash raw request body bytes without JSON re-serialization,
  // using a streaming 32KB ceiling so chunked payloads cannot bypass Content-Length.
  const rawBodyRead = await readBoundedRawBytes(request, 32 * 1024);
  if (!rawBodyRead.ok) return rawBodyRead.response;
  const rawBodyBytes = rawBodyRead.bytes;
  const url = new URL(request.url);
  const pathWithQuery = `${url.pathname}${url.search}`;

  if (url.pathname !== ECO_INTERNAL_REFUND_PATH) {
    return NextResponse.json(
      { ok: false, code: ECO_ERROR_CODES.SIGNATURE_INVALID },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const verified = await verifyIncomingEcoHttpRequest({
    method: "POST",
    pathWithQuery,
    headers: request.headers,
    rawBodyBytes,
    allowedCallers: ECO_ALLOWED_HUB_CALLERS,
    publicKeyByCaller: { hub: config.hubPublicKeyPem },
    consumeNonce: consumePersistentInternalNonce,
  });

  if (!verified.ok) {
    return NextResponse.json(
      { ok: false, code: ECO_ERROR_CODES.SIGNATURE_INVALID },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  // Post-Ed25519 caller rate limit so forged unsigned x-eco-caller headers can never DoS the real Hub bucket.
  const callerRateLimit = checkRateLimit(
    "eco_internal_callback",
    `eco_internal_refund:caller:${verified.caller}:${verified.keyId}`,
  );
  if (!callerRateLimit.allowed) return callerRateLimit.response!;

  let body: Record<string, unknown> | null = null;
  try {
    const parsed = JSON.parse(rawBodyBytes.toString("utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    body = null;
  }

  if (!body) {
    return NextResponse.json(
      { ok: false, code: "INVALID_JSON", error: "Malformed JSON body" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const transferId = typeof body.transfer_id === "string" ? body.transfer_id.trim() : "";
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  const refundedAt = body.refunded_at;

  if (
    !isValidTransferId(transferId) ||
    !ECO_ALLOWED_REFUND_REASONS.includes(reason as EcoRefundReason) ||
    !isValidUnixSeconds(refundedAt)
  ) {
    return NextResponse.json(
      { ok: false, code: "INVALID_PAYLOAD", error: "Invalid refund payload" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const res = await refundEcoTransferOutFromHub({
    transferId,
    reason: reason as EcoRefundReason,
    refundedAtUnix: refundedAt,
  });

  if (!res.ok) {
    return NextResponse.json(
      { ok: false, code: res.code, error: res.message },
      { status: res.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      idempotent: res.data.idempotent === true,
      transfer_id: transferId,
      status: res.data.status,
      refund_reason: res.data.refund_reason,
      refund_transaction_no: res.data.refund_transaction_no,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
