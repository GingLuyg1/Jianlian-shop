import { handlePaymentCallback } from "@/lib/payments/payment-callback-service";
import { checkRateLimit, checkRequestSize, getRequestSourceKey } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

const MAX_CALLBACK_BODY_BYTES = 32 * 1024;

export async function POST(request: Request) {
  const sizeError = checkRequestSize(request, MAX_CALLBACK_BODY_BYTES);
  if (sizeError) return sizeError;

  const limit = checkRateLimit("payment_callback", `callback:default:${getRequestSourceKey(request)}`);
  if (!limit.allowed) {
    return limit.response!;
  }
  return handlePaymentCallback(request);
}
