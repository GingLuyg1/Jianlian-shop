export const EMPTY_BODY_MD5: string;
export const XINGXUAN_CALLBACK_SIGN_PATH: string;
export const XINGXUAN_MAX_TIMESTAMP_SKEW_SECONDS: number;

export function signDujiaoNextRequest(input: {
  method: string;
  path: string;
  timestamp: string | number;
  rawBody?: string | Buffer;
  apiSecret: string;
}): {
  bodyMd5: string;
  signString: string;
  signature: string;
};

export function verifyDujiaoNextCallbackSignature(input: {
  apiKeyHeader: string | null | undefined;
  timestampHeader: string | null | undefined;
  signatureHeader: string | null | undefined;
  rawBody: string | Buffer;
  expectedApiKey: string;
  apiSecret: string;
  nowUnixSeconds?: number;
}): {
  ok: boolean;
  reason: string | null;
};
