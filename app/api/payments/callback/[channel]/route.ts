import { handlePaymentCallback } from "@/lib/payments/payment-callback-service";
import { checkRateLimit, checkRequestSize, getRequestSourceKey } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ channel: string }> };

const MAX_CALLBACK_BODY_BYTES = 32 * 1024;

function enforceCallbackIngressGuard(request: Request, channel: string): Response | null {
  const sizeError = checkRequestSize(request, MAX_CALLBACK_BODY_BYTES);
  if (sizeError) return sizeError;

  const limit = checkRateLimit(
    "payment_callback",
    `callback:${channel}:${getRequestSourceKey(request)}`
  );
  if (!limit.allowed) {
    return limit.response!;
  }
  return null;
}

export async function POST(request: Request, context: RouteContext) {
  const channel = (await context.params).channel;
  const blocked = enforceCallbackIngressGuard(request, channel);
  if (blocked) return blocked;
  return handlePaymentCallback(request, channel);
}

export async function GET(request: Request, context: RouteContext) {
  const channel = (await context.params).channel;
  const blocked = enforceCallbackIngressGuard(request, channel);
  if (blocked) return blocked;
  return handlePaymentCallback(request, channel);
}
