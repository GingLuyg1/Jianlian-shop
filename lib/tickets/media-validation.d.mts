export declare const TICKET_MAX_DATA_URL_LENGTH: number;
export declare const TICKET_MAX_DECODED_BYTES: number;
export declare const SAFE_TICKET_IMAGE_DATA_PREFIX: RegExp;
export declare const SAFE_TICKET_HTTPS_URL: RegExp;
export declare const SAFE_TICKET_MEDIA_PROXY_URL: RegExp;
export declare const SAFE_TICKET_ATTACHMENT_DATA_PREFIX: RegExp;

export declare function isValidBase64PayloadFast(payload: string): boolean;
export declare function detectTicketImageMimeFromMagicBytes(buf: Buffer): string | null;
export declare function containsActiveWebPayload(buf: Buffer): boolean;
export declare function isSafeTicketAttachmentFilename(name: string): boolean;

export declare function validateTicketImageDataUrl(
  value: string
): { ok: true; mime: string; byteLength: number } | { ok: false; reason: string };

export declare function validateTicketAttachmentDataUrl(
  value: string,
  filename?: string
): { ok: true; mime: string; byteLength: number } | { ok: false; reason: string };

export declare function isSafeTicketImageUrl(
  value: string,
  options?: { allowExternalHttps?: boolean }
): boolean;

export declare function isSafeTicketAttachmentUrl(
  value: string,
  options?: { allowExternalHttps?: boolean; filename?: string }
): boolean;
