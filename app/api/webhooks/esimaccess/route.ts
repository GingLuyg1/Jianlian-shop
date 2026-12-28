import { NextResponse } from "next/server";

import { reconcileEsimaccessOrderWithSupabase } from "@/lib/providers/esimaccess/fulfillment";
import { verifyEsimaccessWebhookSignature } from "@/lib/providers/esimaccess/protocol.mjs";
import {
  checkRateLimit,
  getRequestSourceKey,
  readBoundedRawBytes,
} from "@/lib/security/rate-limit";
import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";

export const dynamic = "force-dynamic";

const MAX_WEBHOOK_BYTES = 64 * 1024;

function json(body: unknown, status: number) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export async function POST(request: Request) {
  const rateLimit = checkRateLimit(
    "payment_callback",
    `webhook_esimaccess:${getRequestSourceKey(request)}`,
  );
  if (!rateLimit.allowed) return rateLimit.response!;

  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (!/^application\/json(?:\s*;|$)/.test(contentType)) {
    return json({ ok: false, error: "invalid_content_type" }, 415);
  }

  const rawRead = await readBoundedRawBytes(request, MAX_WEBHOOK_BYTES);
  if (!rawRead.ok) {
    return rawRead.response;
  }
  const rawBody = Buffer.from(rawRead.bytes).toString("utf8");

  // Fail-closed: require configured webhook secret (or API secret key) and valid HMAC signature
  // to prevent anonymous requests from triggering upstream /esim/query calls.
  const webhookSecret = String(process.env.ESIMACCESS_WEBHOOK_SECRET ?? "").trim();
  const apiSecret = String(process.env.ESIMACCESS_SECRET_KEY ?? "").trim();
  const secretForVerify = webhookSecret || apiSecret;
  if (!secretForVerify) {
    return json({ ok: false, error: "webhook_not_configured" }, 503);
  }
  const providedSig =
    request.headers.get("rt-signature")
    ?? request.headers.get("x-esimaccess-signature")
    ?? "";
  if (!providedSig) {
    return json({ ok: false, error: "missing_signature" }, 401);
  }
  const verified = verifyEsimaccessWebhookSignature({
    providedSignature: providedSig,
    timestamp: request.headers.get("rt-timestamp"),
    requestId: request.headers.get("rt-requestid"),
    accessCode: request.headers.get("rt-accesscode") ?? process.env.ESIMACCESS_ACCESS_CODE ?? null,
    secretKey: secretForVerify,
    rawBody,
  });
  if (!verified) {
    return json({ ok: false, error: "invalid_signature" }, 401);
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = asRecord(JSON.parse(rawBody));
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  const content = asRecord(parsed.content ?? parsed.obj ?? parsed.data);
  const orderNo = String(content.orderNo ?? parsed.orderNo ?? "").trim();
  const transactionId = String(content.transactionId ?? parsed.transactionId ?? "").trim();

  if (!orderNo && !transactionId) {
    return json({ ok: true, accepted: true, reconciled: false, reason: "no_order_reference" }, 202);
  }

  // SECURITY: Never trust webhook payload delivery data directly.
  // Only use orderNo/transactionId as a wake-up hint and query the authoritative
  // eSIM Access /esim/query API server-side.
  const service = getSupabaseServiceRoleClient();
  if (!service) {
    return json({ ok: true, accepted: true, reconciled: false, reason: "service_unavailable" }, 202);
  }

  try {
    const result = await reconcileEsimaccessOrderWithSupabase(service, {
      orderNo: orderNo || null,
      transactionId: transactionId || null,
      limit: 5,
      triggerSource: "esimaccess_webhook",
    });
    return json({ ok: true, accepted: true, reconciled: true, ...result }, 200);
  } catch {
    return json({ ok: true, accepted: true, reconciled: false, reason: "reconcile_deferred" }, 202);
  }
}
