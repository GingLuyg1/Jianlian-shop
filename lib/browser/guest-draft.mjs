export const GUEST_DRAFT_KEYS = {
  API_OTP: "jianlian_guest_draft_api_otp_v1",
  TEMP_PHONE: "jianlian_guest_draft_temp_phone_v1",
  TICKET: "jianlian_guest_draft_ticket_v1",
};

export const DEFAULT_GUEST_DRAFT_TTL_MS = 30 * 60 * 1000;
export const MAX_GUEST_DRAFT_BYTES = 48 * 1024;

const INTERNAL_ORIGIN = "https://www.jianlian.shop";

/**
 * Normalize and validate an internal return path so guest login redirects
 * always stay same-origin (preserving /en prefixes and query params).
 */
export function sanitizeInternalReturnPath(pathname, search = "", extraParams) {
  const rawPath = typeof pathname === "string" && pathname.trim() ? pathname.trim() : "/";
  if (!rawPath.startsWith("/") || rawPath.startsWith("//") || rawPath.includes("\\")) {
    return "/";
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(rawPath)) {
    return "/";
  }
  const rawSearch = typeof search === "string" ? search.trim() : "";
  const normalizedSearch = rawSearch ? (rawSearch.startsWith("?") ? rawSearch : `?${rawSearch}`) : "";

  try {
    const url = new URL(`${rawPath}${normalizedSearch}`, INTERNAL_ORIGIN);
    if (url.origin !== INTERNAL_ORIGIN) return "/";
    if (
      url.pathname === "/api" ||
      url.pathname.startsWith("/api/") ||
      url.pathname === "/_next" ||
      url.pathname.startsWith("/_next/")
    ) {
      return "/";
    }
    if (extraParams && typeof extraParams === "object") {
      for (const [key, value] of Object.entries(extraParams)) {
        if (typeof value === "string" && value.length > 0) {
          url.searchParams.set(key, value);
        }
      }
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}

export function buildGuestLoginUrl(pathname, search = "", extraParams) {
  const safePath = sanitizeInternalReturnPath(pathname, search, extraParams);
  const loginPath = safePath === "/en" || safePath.startsWith("/en/") ? "/en/login" : "/login";
  return `${loginPath}?redirect=${encodeURIComponent(safePath)}`;
}

export function serializeGuestDraft(data, nowMs = Date.now(), ttlMs = DEFAULT_GUEST_DRAFT_TTL_MS) {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const safeTtl = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : DEFAULT_GUEST_DRAFT_TTL_MS;
  try {
    const payload = JSON.stringify({
      v: 1,
      savedAt: safeNow,
      expiresAt: safeNow + safeTtl,
      data,
    });
    if (payload.length > MAX_GUEST_DRAFT_BYTES) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function parseGuestDraft(raw, nowMs = Date.now()) {
  if (typeof raw !== "string" || !raw || raw.length > MAX_GUEST_DRAFT_BYTES) {
    return null;
  }
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || parsed.v !== 1) {
      return null;
    }
    if (typeof parsed.expiresAt !== "number" || !Number.isFinite(parsed.expiresAt)) {
      return null;
    }
    if (parsed.expiresAt < safeNow) {
      return null;
    }
    if (!("data" in parsed) || parsed.data === null || typeof parsed.data !== "object") {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export function saveGuestDraft(key, data, ttlMs = DEFAULT_GUEST_DRAFT_TTL_MS) {
  if (typeof window === "undefined") return false;
  const serialized = serializeGuestDraft(data, Date.now(), ttlMs);
  if (!serialized) return false;
  try {
    window.sessionStorage.setItem(key, serialized);
    return true;
  } catch {
    return false;
  }
}

export function loadGuestDraft(key) {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const data = parseGuestDraft(raw, Date.now());
    if (!data) {
      window.sessionStorage.removeItem(key);
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

export function clearGuestDraft(key) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Ignore storage errors (private mode / quota restrictions)
  }
}
