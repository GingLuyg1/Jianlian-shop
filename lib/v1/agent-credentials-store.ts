import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptAgentSecret, encryptAgentSecret } from "@/lib/v1/agent-secret-crypto.mjs";

export function isMissingAgentCredentialsTableError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const code = String(error.code ?? "").toUpperCase();
  if (code === "42P01" || code === "PGRST205") return true;
  return /agent_api_credentials|agent_webhook_deliveries|schema cache/i.test(
    String(error.message ?? "")
  );
}

export async function syncAgentHmacSecret(
  service: SupabaseClient,
  input: {
    applicationId: string;
    userId: string;
    appId: string;
    rawSecret: string;
  }
): Promise<{ ok: boolean; schemaReady: boolean; error?: string }> {
  let hmacSecretEnc: string;
  try {
    hmacSecretEnc = encryptAgentSecret(input.rawSecret);
  } catch {
    return { ok: false, schemaReady: true, error: "HMAC 密钥加密失败" };
  }

  const { error } = await service.from("agent_api_credentials").upsert(
    {
      application_id: input.applicationId,
      user_id: input.userId,
      app_id: input.appId,
      hmac_secret_enc: hmacSecretEnc,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "application_id" }
  );

  if (error) {
    if (isMissingAgentCredentialsTableError(error)) {
      return { ok: false, schemaReady: false, error: "凭证扩展表尚未初始化" };
    }
    console.warn("[AgentCredentials] sync hmac secret failed:", error.message);
    return { ok: false, schemaReady: true, error: "HMAC 密钥同步失败" };
  }

  return { ok: true, schemaReady: true };
}

export async function clearAgentHmacSecret(
  service: SupabaseClient,
  applicationId: string
): Promise<void> {
  try {
    const { error } = await service
      .from("agent_api_credentials")
      .update({
        hmac_secret_enc: null,
        webhook_enabled: false,
        updated_at: new Date().toISOString(),
      })
      .eq("application_id", applicationId);
    if (error && !isMissingAgentCredentialsTableError(error)) {
      console.warn("[AgentCredentials] clear hmac secret failed:", error.message);
    }
  } catch {
    // Best-effort cleanup
  }
}

export async function loadAgentHmacSecret(
  service: SupabaseClient,
  applicationId: string
): Promise<{ ok: true; secret: string } | { ok: false; code: "SCHEMA_MISSING" | "NOT_SYNCED" | "DECRYPT_FAILED" }> {
  const { data, error } = await service
    .from("agent_api_credentials")
    .select("hmac_secret_enc")
    .eq("application_id", applicationId)
    .maybeSingle();

  if (error) {
    if (isMissingAgentCredentialsTableError(error)) {
      return { ok: false, code: "SCHEMA_MISSING" };
    }
    return { ok: false, code: "NOT_SYNCED" };
  }

  const enc = typeof (data as { hmac_secret_enc?: unknown } | null)?.hmac_secret_enc === "string"
    ? String((data as { hmac_secret_enc: string }).hmac_secret_enc).trim()
    : "";
  if (!enc) {
    return { ok: false, code: "NOT_SYNCED" };
  }

  try {
    const secret = decryptAgentSecret(enc);
    return { ok: true, secret };
  } catch {
    return { ok: false, code: "DECRYPT_FAILED" };
  }
}
