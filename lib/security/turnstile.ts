import "server-only";

import {
  getTurnstileSecretKeyFromEnv,
  getTurnstileSiteKeyFromEnv,
  isTurnstileConfiguredFromEnv,
  verifyTurnstileTokenWithOptions,
  type TurnstileVerifyOptions,
  type TurnstileVerifyResult,
} from "./turnstile-verify.mjs";

export type { TurnstileVerifyOptions, TurnstileVerifyResult };

export function getTurnstileSiteKey(): string {
  // Read dynamically via index access so Next.js does not statically inline
  // an empty build-time value when keys are provisioned later on the server.
  return getTurnstileSiteKeyFromEnv(process.env);
}

export function getTurnstileSecretKey(): string {
  return getTurnstileSecretKeyFromEnv(process.env);
}

export function isTurnstileConfigured(): boolean {
  return isTurnstileConfiguredFromEnv(process.env);
}

export async function verifyTurnstileToken(
  token: string | null | undefined,
  remoteIp?: string | null,
  options?: Pick<TurnstileVerifyOptions, "requireWhenSecretPresent" | "missingTokenMessage" | "timeoutMs">
): Promise<TurnstileVerifyResult> {
  return verifyTurnstileTokenWithOptions(token, remoteIp, {
    ...options,
    env: process.env,
  });
}
