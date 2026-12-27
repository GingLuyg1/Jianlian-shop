export const ALLOWED_TG_CODE_HOSTS: Set<string>;

export type ExtractedTgCodeUrl = {
  url: string;
  host: string;
  phoneHint: string | null;
};

export type ParsedTgUpstreamResult = {
  state: "ready" | "waiting" | "error";
  phone: string | null;
  code: string | null;
  twoFaPassword: string | null;
  message: string;
  cleanLines: string[];
};

export function isAllowlistedTgCodeUrl(rawUrl: unknown): boolean;
export function normalizeAllowlistedHost(rawUrl: unknown): string | null;
export function extractAllowlistedTgCodeUrls(rawContent: string | null | undefined): ExtractedTgCodeUrl[];
export function parseTgUpstreamResponse(input: {
  status?: number;
  contentType?: string;
  body?: string;
  fallbackPhone?: string | null;
}): ParsedTgUpstreamResult;
