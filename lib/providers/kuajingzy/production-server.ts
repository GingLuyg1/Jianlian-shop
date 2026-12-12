import "server-only";

import { createKuajingZyReadonlyClient } from "./readonly-client.mjs";

export function getKuajingZyReadonlyRuntime(timeoutMs = 12000) {
  const apiKey = process.env.KUAJINGZY_API_KEY;
  if (!apiKey || process.env.NODE_DEBUG || process.env.NODE_DEBUG_NATIVE) {
    throw new Error("KUAJINGZY_READONLY_NOT_CONFIGURED");
  }
  return createKuajingZyReadonlyClient({ apiKey, timeoutMs, fetchImpl: fetch, onDiagnostics: undefined });
}
