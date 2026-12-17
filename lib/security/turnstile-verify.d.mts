export type TurnstileVerifyResult =
  | { ok: true; skipped?: boolean }
  | { ok: false; message: string; code: string };

export type TurnstileVerifyOptions = {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  requireWhenSecretPresent?: boolean;
  missingTokenMessage?: string;
  timeoutMs?: number;
};

export function getTurnstileSiteKeyFromEnv(env?: Record<string, string | undefined>): string;
export function getTurnstileSecretKeyFromEnv(env?: Record<string, string | undefined>): string;
export function isTurnstileConfiguredFromEnv(env?: Record<string, string | undefined>): boolean;
export function verifyTurnstileTokenWithOptions(
  token: string | null | undefined,
  remoteIp?: string | null,
  options?: TurnstileVerifyOptions
): Promise<TurnstileVerifyResult>;
