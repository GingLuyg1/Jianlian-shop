export function encryptAgentSecret(plainText: string, masterKeyOverride?: string): string;
export function decryptAgentSecret(cipherText: string, masterKeyOverride?: string): string;
export function generateWebhookSecret(): { raw: string; prefix: string };
export function signAgentWebhookPayload(
  timestamp: string | number,
  rawBody: string,
  webhookSecret: string
): string;
export function verifyAgentWebhookSignature(input: {
  timestamp: string | number;
  rawBody: string;
  signatureHeader: string;
  webhookSecret: string;
  nowUnixSeconds?: number;
  maxSkewSeconds?: number;
}): { ok: boolean; reason: string | null };
