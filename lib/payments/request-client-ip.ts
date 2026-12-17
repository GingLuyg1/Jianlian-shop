import "server-only";

import { getTrustedClientIp } from "@/lib/security/client-ip";

export function getPaymentClientIp(request: Request) {
  return getTrustedClientIp(request);
}
