import {
  createSafeUuid,
  safeLocalStorageGet,
  safeLocalStorageSet,
} from "@/lib/browser/safe-storage";

const VISITOR_KEY = "jianlian_analytics_visitor";
const SESSION_KEY = "jianlian_analytics_session";
const SESSION_TTL_MS = 30 * 60 * 1000;
function getOrCreateStorageValue(key: string) {
  const existing = safeLocalStorageGet(key);
  if (existing && uuid.test(existing)) return existing;
  const next = createSafeUuid();
  safeLocalStorageSet(key, next);
  return next;
}

function getOrCreateSessionKey() {
  const now = Date.now();
  const raw = safeLocalStorageGet(SESSION_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { id?: string; lastSeen?: number };
      if (
        typeof parsed.id === "string" &&
        uuid.test(parsed.id) &&
        parsed.lastSeen &&
        now - parsed.lastSeen < SESSION_TTL_MS
      ) {
        safeLocalStorageSet(
          SESSION_KEY,
          JSON.stringify({ id: parsed.id, lastSeen: now }),
        );
        return parsed.id;
      }
    } catch {
      // Fall through and create a new session key.
    }
  }

  const next = createSafeUuid();
  safeLocalStorageSet(SESSION_KEY, JSON.stringify({ id: next, lastSeen: now }));
  return next;
}

import { cleanPath, kinds, source, uuid } from "./privacy";
function keys() {
  return {
    visitorKey: getOrCreateStorageValue(VISITOR_KEY),
    sessionKey: getOrCreateSessionKey(),
  };
}
export function attributionHeaders(): Record<string, string> {
  try {
    const k = keys();
    return { "x-visit": k.visitorKey + "." + k.sessionKey };
  } catch {
    return {};
  }
}
export function track(
  kind: (typeof kinds)[number] | "page",
  product?: string,
  sku?: string | null,
) {
  try {
    const path = cleanPath(location.pathname);
    if (!path) return;
    const host =
      kind === "page" && document.referrer
        ? new URL(document.referrer).hostname
        : "";
    const referrer = !host || host === location.hostname ? "" : source(host);
    void fetch("/api/analytics/page-view", {
      method: "POST",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...keys(),
        kind,
        path,
        product: product && uuid.test(product) ? product : undefined,
        sku: sku && uuid.test(sku) ? sku : undefined,
        referrer,
      }),
    }).catch(() => {});
  } catch {
    /* optional telemetry */
  }
}
