export declare const GUEST_DRAFT_KEYS: {
  readonly API_OTP: "jianlian_guest_draft_api_otp_v1";
  readonly TEMP_PHONE: "jianlian_guest_draft_temp_phone_v1";
  readonly TICKET: "jianlian_guest_draft_ticket_v1";
};

export declare const DEFAULT_GUEST_DRAFT_TTL_MS: number;
export declare const MAX_GUEST_DRAFT_BYTES: number;

export declare function sanitizeInternalReturnPath(
  pathname: string | null | undefined,
  search?: string,
  extraParams?: Record<string, string>
): string;

export declare function buildGuestLoginUrl(
  pathname: string | null | undefined,
  search?: string,
  extraParams?: Record<string, string>
): string;

export declare function serializeGuestDraft<T extends Record<string, unknown>>(
  data: T,
  nowMs?: number,
  ttlMs?: number
): string | null;

export declare function parseGuestDraft<T extends Record<string, unknown>>(
  raw: string | null | undefined,
  nowMs?: number
): T | null;

export declare function saveGuestDraft<T extends Record<string, unknown>>(
  key: string,
  data: T,
  ttlMs?: number
): boolean;

export declare function loadGuestDraft<T extends Record<string, unknown>>(key: string): T | null;

export declare function clearGuestDraft(key: string): void;
